"""Build an isolated local preview and promote it only after snapshot verification."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import shutil
import ssl
import subprocess
import sys
import time
from urllib.request import urlopen
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
HOME = ROOT / "build" / "previews"
OSW = ROOT / "engine" / "target" / "release" / ("osw.exe" if os.name == "nt" else "osw")
NEXT = ROOT / "node_modules/next/dist/bin/next"
# ArcGIS Hub bulk export of the PortWatch daily chokepoints layer. Served apart from
# the query API, whose shared per-minute quota is often exhausted by other users.
HUB = "https://hub.arcgis.com/api/download/v1/items/3da2b9ca97684916b75c4013f95d18ab/csv?layers=0"
ENV = dict(os.environ, NEXT_TELEMETRY_DISABLED="1", OSW_SNAPSHOT_STRICT="1",
           ENGINE_URL="http://127.0.0.1:8793")
for key in ("NEXT_PUBLIC_SNAPSHOT", "NEXT_PUBLIC_BASE_PATH", "OSW_PORTWATCH_BACKFILL"):
    ENV.pop(key, None)


def run(*args, cwd=ROOT, **env):
    subprocess.run(args, check=True, cwd=cwd, env=ENV | env)


@contextmanager
def server(url, *cmd):
    child = subprocess.Popen(cmd, env=ENV)
    try:
        for _ in range(90):
            if child.poll() is not None:
                raise RuntimeError(f"Could not start {cmd[0]}")
            try:
                with urlopen(url, timeout=3):
                    break
            except OSError:
                time.sleep(1)
        else:
            raise TimeoutError(url)
        yield
    finally:
        child.terminate()
        child.wait()


def check(folder):
    m = json.loads((folder / "api/snapshot-manifest.json").read_text())
    if not m["accepted"] or not m["generation"] or len(m["required"]) < 113 or (
        sorted(m["required"]) != sorted(row["path"] for row in m["routes"])
    ):
        raise ValueError("Incomplete snapshot")
    for row in m["routes"]:
        if hashlib.sha256((folder / row["path"]).read_bytes()).hexdigest() != row["sha256"]:
            raise ValueError("Checksum mismatch in " + row["path"])
    return m


def stage():
    folder = HOME / datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    folder.mkdir(parents=True)
    base = "http://127.0.0.1:3093"
    run(OSW, "rebuild")
    with server(ENV["ENGINE_URL"] + "/api/sources?conflict=red-sea", OSW, "serve", "--no-collect", "--port", "8793"), server(
        base, "node", NEXT, "start", "-H", "127.0.0.1", "-p", "3093"
    ):
        run("node", "scripts/snapshot.mjs", base, folder / "recorded")
    manifest = check(folder / "recorded")
    # Export from a disposable source copy. Never move the live API routes.
    web = folder / "web"
    shutil.copytree(ROOT / "src", web / "src", ignore=lambda path, _names:
                    ["api"] if Path(path) == ROOT / "src/app" else [])
    shutil.copytree(ROOT / "public", web / "public", ignore=shutil.ignore_patterns("api"))
    shutil.copytree(ROOT / "regions", web / "regions")  # src imports regions/global.json
    shutil.copytree(folder / "recorded/api", web / "public/api")
    for name in ("package.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs", "tailwind.config.ts"):
        shutil.copy(ROOT / name, web)
    run("node", NEXT, "build", "--webpack", cwd=web, NEXT_PUBLIC_SNAPSHOT=manifest["fetched_at"])
    check(web / "out")
    retry(lambda: (web / "out").rename(folder / "site"))
    check(folder / "site")
    pointer = folder / "accepted.txt"
    pointer.write_text(folder.name)
    retry(lambda: pointer.replace(HOME / "current.txt"))
    print("Accepted", folder)
    # Only this script's source copy and the snapshot's empty staging folders are disposable.
    for path in [web, *folder.glob("recorded.snapshot-*")]:
        try:
            retry(lambda: shutil.rmtree(path))
        except OSError as e:
            print("Left disposable folder", path, e)


def download_hub():
    """Keep the original bytes, one file per day, beside the store."""
    folder = Path(os.environ.get("OSW_DATA", ROOT / "data")) / "portwatch"
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / datetime.now(timezone.utc).strftime("chokepoints-%Y%m%d.csv")
    if not path.exists():
        # Verify against the system store, but accept certificates without a Subject Key
        # Identifier (common on inspecting proxies), which Python 3.13+ rejects by default.
        tls = ssl.create_default_context()
        tls.verify_flags &= ~ssl.VERIFY_X509_STRICT
        with urlopen(HUB, timeout=300, context=tls) as res:
            body = res.read()
        head = body.removeprefix(b"\xef\xbb\xbf")[:500]  # the Hub adds a UTF-8 byte-order mark
        if not head.startswith(b"date,") or b"portid" not in head:
            raise ValueError("Unexpected PortWatch export")
        path.write_bytes(body)
    return path


def retry(step):
    """Windows virus scanners and file watchers briefly lock new files."""
    for attempt in range(20):
        try:
            return step()
        except PermissionError:
            if attempt == 19:
                raise
            time.sleep(0.25 * (attempt + 1))



class Preview(ThreadingHTTPServer):
    # The default backlog of 5 refuses connections when a page opens several feeds at once.
    request_queue_size = 128


def serve(site):
    print(f"Serving {site} on http://127.0.0.1:8093/", flush=True)
    with Preview(("127.0.0.1", 8093), partial(SimpleHTTPRequestHandler, directory=str(site))) as httpd:
        httpd.serve_forever()

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--portwatch", type=Path, help="import the official ArcGIS Hub daily CSV before staging")
    parser.add_argument("--refresh", action="store_true", help="collect, rebuild and stage")
    parser.add_argument("--stage", action="store_true", help="use already collected data and built binaries")
    parser.add_argument("--serve", action="store_true", help="serve the accepted export on localhost")
    args = parser.parse_args()
    if args.refresh:
        run("cargo", "build", "--release", "--manifest-path", "engine/Cargo.toml")
        run("node", NEXT, "build")
        run(OSW, "collect", "--adapter", "context")
        run(OSW, "collect", "--adapter", "context", OSW_PORTWATCH_BACKFILL="1")
        # Labelled as revised history; it never stands in for a failed rolling poll.
        run(OSW, "import-portwatch", download_hub())
    if args.portwatch:
        run(OSW, "import-portwatch", args.portwatch)
    if args.refresh or args.stage:
        stage()
    if args.serve:
        site = HOME / (HOME / "current.txt").read_text().strip() / "site"
        check(site)
        serve(site)
    elif not (args.refresh or args.stage):
        parser.print_help()


if __name__ == "__main__":
    main()
