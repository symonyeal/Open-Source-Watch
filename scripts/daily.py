"""Daily refresh: collect, stage, export for GitHub Pages and publish; weekly rollover first.

usage: python scripts/daily.py <gh-pages checkout> [--no-push]

The live store is data/live (OSW_DATA). The first run of a new ISO week (UTC) condenses
the past week's daily previews into data/weekly/<week>.json, then zips that week's store
and previews into data/archive/<week>.zip and starts an empty store. Nothing is deleted
before its zip is written and read back. Publishing adds the export as the next commit of
the gh-pages checkout (no Actions, no force push) and compares the live files with it.

Under pythonw (Task Scheduler) the script relaunches itself under python with all output
in data/logs/<stamp>.log. It refuses to run while src/, public/, regions/ or scripts/ have
uncommitted changes, because the export is built from the working tree.
"""
from datetime import datetime, timezone
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
LIVE, WEEKLY, ARCHIVE, LOGS = DATA / "live", DATA / "weekly", DATA / "archive", DATA / "logs"
SITE_URL = "https://symonyeal.github.io/Open-Source-Watch/"
BASE_PATH = "/Open-Source-Watch"
TRAILER = "\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
GIT = ["git", "-c", "safe.directory=*", "-c", "http.sslBackend=openssl", "-c", "core.autocrlf=false"]

sys.path.insert(0, str(ROOT / "scripts"))
import weekly  # noqa: E402


def relaunch() -> int:
    """Run this script under python.exe, without a window, logging to data/logs."""
    LOGS.mkdir(parents=True, exist_ok=True)
    log = LOGS / datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ.log")
    exe = Path(sys.executable).with_name("python.exe")
    with open(log, "ab") as f:
        return subprocess.run([str(exe), __file__, *sys.argv[1:], "--child"], stdout=f,
                              stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, cwd=ROOT,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).returncode


def preview_week(name: str) -> str:
    return weekly.iso_week(datetime.strptime(name[:8], "%Y%m%d").date())


def rollover(lp, week: str) -> None:
    """Close every past week still held in data/live or build/previews; summarize the week the job ran."""
    marker = LIVE / "WEEK"
    old = marker.read_text().strip() if marker.exists() else None
    current = (lp.HOME / "current.txt").read_text().strip() if (lp.HOME / "current.txt").exists() else ""
    previews = [p for p in lp.HOME.iterdir() if p.is_dir() and p.name[:8].isdigit()] if lp.HOME.exists() else []
    stale = {}
    for p in previews:
        if p.name != current and preview_week(p.name) != week:
            stale.setdefault(preview_week(p.name), []).append(p)
    if old and old != week:
        stale.setdefault(old, [])
    for w, folders in sorted(stale.items()):
        days = {}
        for p in sorted(folders, key=lambda p: p.name):
            if (p / "site" / "api" / "snapshot-manifest.json").exists():
                days[datetime.strptime(p.name[:8], "%Y%m%d").date().isoformat()] = p / "site"
        if days and w == old:  # only weeks this job ran; older previews are archived as they are
            s = weekly.summarize([(d, weekly.load_day(site)) for d, site in sorted(days.items())], w)
            WEEKLY.mkdir(parents=True, exist_ok=True)
            (WEEKLY / f"{w}.json").write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf-8")
            print("summary", w, len(days), "days", flush=True)
        store = LIVE if w == old else None
        if store and (csvs := sorted(store.glob("portwatch/chokepoints-*.csv"))):
            # keep the newest Hub export outside the zip: the fallback when the Hub refuses
            (DATA / "portwatch").mkdir(exist_ok=True)
            shutil.copy2(csvs[-1], DATA / "portwatch" / csvs[-1].name)
        archive(w, folders, store)
    if old != week:
        LIVE.mkdir(parents=True, exist_ok=True)
        marker.write_text(week)
        print("live store", LIVE, "week", week, flush=True)


def archive(week: str, folders: list[Path], store: Path | None) -> None:
    """Zip a week's previews (and store), check the zip, then remove the originals."""
    ARCHIVE.mkdir(parents=True, exist_ok=True)
    dest = ARCHIVE / f"{week}.zip"
    roots = [(p, f"previews/{p.name}") for p in folders] + ([(store, "store")] if store else [])
    files = [(f, f"{arc}/{f.relative_to(src).as_posix()}") for src, arc in roots for f in src.rglob("*") if f.is_file()]
    with zipfile.ZipFile(dest, "a", zipfile.ZIP_DEFLATED) as z:
        have = set(z.namelist())
        for f, name in files:
            if name not in have:
                z.write(f, name)
    with zipfile.ZipFile(dest) as z:
        if z.testzip() is not None or not {n for _, n in files} <= set(z.namelist()):
            raise RuntimeError(f"archive {dest} incomplete; originals kept")
    for src, _ in roots:
        shutil.rmtree(src)
    print("archived", week, len(files), "files to", dest, flush=True)


def hub_csv(lp) -> Path:
    try:
        return lp.download_hub()
    except OSError as e:  # the Hub shares PortWatch's quota at times (429)
        csv = max(DATA.rglob("chokepoints-*.csv"), key=lambda p: p.name)
        print("hub download failed:", e, "- importing the newest stored export", csv, flush=True)
        return csv


def export_pages(lp, out: Path) -> dict:
    """The accepted preview's recorded API, rebuilt under the Pages base path, plus weekly pages."""
    name = (lp.HOME / "current.txt").read_text().strip()
    manifest = lp.check(lp.HOME / name / "site")
    web = ROOT / "build" / "pages-web"  # inside the repository so node resolves node_modules
    for p in (web, out):
        shutil.rmtree(p, ignore_errors=True)
    shutil.copytree(ROOT / "src", web / "src", ignore=lambda p, _: ["api"] if Path(p) == ROOT / "src/app" else [])
    shutil.copytree(ROOT / "public", web / "public", ignore=shutil.ignore_patterns("api"))
    shutil.copytree(ROOT / "regions", web / "regions")
    shutil.copytree(lp.HOME / name / "site" / "api", web / "public/api")
    for f in ("package.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs", "tailwind.config.ts"):
        shutil.copy(ROOT / f, web)
    lp.run("node", lp.NEXT, "build", "--webpack", cwd=web,
           NEXT_PUBLIC_SNAPSHOT=manifest["fetched_at"], NEXT_PUBLIC_BASE_PATH=BASE_PATH)
    lp.check(web / "out")
    lp.retry(lambda: (web / "out").rename(out))
    shutil.rmtree(web, ignore_errors=True)
    (out / ".nojekyll").write_text("")
    weeks = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(WEEKLY.glob("*.json"))]
    (out / "weekly").mkdir()
    for s in weeks:
        (out / "weekly" / f"{s['week']}.json").write_text(json.dumps(s, ensure_ascii=False), encoding="utf-8")
        (out / "weekly" / f"{s['week']}.html").write_text(weekly.render(s, "../"), encoding="utf-8")
    (out / "weekly" / "index.html").write_text(weekly.index(weeks, "../"), encoding="utf-8")
    print("pages export", out, "from", name, "snapshot", manifest["fetched_at"], flush=True)
    return manifest


def publish(site: Path, repo: Path, label: str) -> bool:
    """Commit the export as the next gh-pages commit and push it; False if nothing changed."""
    git = lambda *a: subprocess.run([*GIT, *a], cwd=repo, check=True, capture_output=True, text=True).stdout
    git("fetch", "-q", "origin", "gh-pages")
    if git("rev-list", "--left-right", "--count", "HEAD...origin/gh-pages").split() != ["0", "0"]:
        raise RuntimeError("gh-pages checkout differs from origin/gh-pages")
    for p in repo.iterdir():
        if p.name != ".git":
            shutil.rmtree(p) if p.is_dir() else p.unlink()
    shutil.copytree(site, repo, dirs_exist_ok=True)
    git("add", "-A")
    if not git("status", "--porcelain"):
        return False
    git("commit", "-q", "-m", label + TRAILER)
    git("push", "-q", "origin", "gh-pages")
    print("pushed", git("rev-parse", "--short", "HEAD").strip(), flush=True)
    return True


def verify_live(site: Path, fetched_at: str, wait_s: int = 1200) -> int:
    """Wait for Pages to serve this snapshot, then compare every api file and index.html."""
    get = lambda rel: urllib.request.urlopen(f"{SITE_URL}{rel}?t={time.time_ns()}", timeout=30).read()
    end = time.time() + wait_s
    while json.loads(get("api/snapshot-manifest.json"))["fetched_at"] != fetched_at:
        if time.time() > end:
            raise TimeoutError("Pages still serves an older snapshot")
        time.sleep(30)
    files = sorted(p for p in (site / "api").rglob("*") if p.is_file()) + [site / "index.html"]
    bad = [p for p in files if hashlib.sha256(get(p.relative_to(site).as_posix())).digest()
           != hashlib.sha256(p.read_bytes()).digest()]
    print("live check:", len(files), "files,", len(bad), "differ", flush=True)
    return len(bad)


def main() -> int:
    pages = Path(sys.argv[1]).resolve()
    dirty = subprocess.run([*GIT, "status", "--porcelain", "--", "src", "public", "regions", "scripts",
                            "package.json", "next.config.ts"], cwd=ROOT, capture_output=True, text=True).stdout
    if dirty:
        print("refused: uncommitted changes would be published:\n" + dirty, flush=True)
        return 2
    lock = DATA / "daily.lock"
    if lock.exists() and time.time() - lock.stat().st_mtime < 4 * 3600:
        print("refused: another run holds", lock, flush=True)
        return 3
    DATA.mkdir(exist_ok=True)
    lock.write_text(str(os.getpid()))
    record: dict[str, object] = {"started": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    try:
        os.environ["OSW_DATA"] = str(LIVE)  # read when local-preview builds its environment
        spec = importlib.util.spec_from_file_location("preview", ROOT / "scripts" / "local-preview.py")
        assert spec and spec.loader
        lp = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(lp)
        week = weekly.iso_week(datetime.now(timezone.utc).date())
        record["week"] = week
        rollover(lp, week)
        lp.run(lp.OSW, "collect", "--runner", "cron")
        lp.run(lp.OSW, "import-portwatch", hub_csv(lp))
        lp.run("node", lp.NEXT, "build")
        lp.stage()
        record["preview"] = (lp.HOME / "current.txt").read_text().strip()
        site = ROOT / "build" / "pages-site"
        m = export_pages(lp, site)
        record["snapshot"] = m["fetched_at"]
        if "--no-push" not in sys.argv:
            label = f"Pages export: snapshot {m['fetched_at'][:19]}Z, preview {record['preview']}"
            record["pushed"] = publish(site, pages, label)
            record["live_mismatches"] = verify_live(site, m["fetched_at"]) if record["pushed"] else None
        record["ok"] = not record.get("live_mismatches")
    except Exception as e:  # recorded, then re-raised so the task reports failure
        record["ok"], record["error"] = False, f"{type(e).__name__}: {e}"
        raise
    finally:
        record["finished"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
        with open(DATA / "daily-runs.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps(record) + "\n")
        lock.unlink(missing_ok=True)
    return 0 if record["ok"] else 1


if __name__ == "__main__":
    if Path(sys.executable).name.lower() == "pythonw.exe" and "--child" not in sys.argv:
        sys.exit(relaunch())
    sys.exit(main())
