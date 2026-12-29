"""Local gate, run in place of GitHub Actions. Exits non-zero at the first failing step.

Tests run under the `gate` profile: release optimisation without LTO, so each of
the ~20 test binaries links in parallel. The shipped `osw` binary is then built
once with full LTO and loads every region. `--full` runs all tests under LTO.
"""
import os
import subprocess
import sys

MANIFEST = "engine/Cargo.toml"
OSW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "engine", "target", "release", "osw.exe" if os.name == "nt" else "osw")
PROFILE = "release" if "--full" in sys.argv[1:] else "gate"
STEPS = [
    ["node", "node_modules/eslint/bin/eslint.js", "."],
    ["node", "--test", "tests/*.test.mjs"],
    [sys.executable, "-m", "unittest", "discover", "-s", "scripts", "-p", "test_*.py"],
    ["node", "node_modules/next/dist/bin/next", "build"],
    ["cargo", "fmt", "--check", "--manifest-path", MANIFEST],
    ["cargo", "clippy", "--profile", PROFILE, "--manifest-path", MANIFEST, "--all-targets", "--", "-D", "warnings"],
    ["cargo", "test", "--profile", PROFILE, "--manifest-path", MANIFEST],
    ["cargo", "build", "--release", "--manifest-path", MANIFEST, "--bin", "osw"],
    # The LTO binary parses every region and must reproduce the committed region table.
    [OSW, "regions"],
    ["git", "-c", "safe.directory=*", "diff", "--exit-code", "--", "src/lib/conflicts/generated.ts"],
]

for s in STEPS:
    print("gate:", " ".join(s), flush=True)
    if subprocess.run(s, check=False).returncode:
        sys.exit(f"gate failed: {' '.join(s)}")
print("gate passed")
