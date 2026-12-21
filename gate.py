"""Local gate, run by the pre-push hook in place of GitHub Actions. Exits non-zero at the first failing step."""
import subprocess
import sys

MANIFEST = "engine/Cargo.toml"
STEPS = [
    ["node", "node_modules/eslint/bin/eslint.js", "."],
    ["node", "--test", "tests/*.test.mjs"],
    ["node", "node_modules/next/dist/bin/next", "build"],
    ["cargo", "fmt", "--check", "--manifest-path", MANIFEST],
    ["cargo", "clippy", "--release", "--manifest-path", MANIFEST, "--all-targets", "--", "-D", "warnings"],
    ["cargo", "test", "--release", "--manifest-path", MANIFEST],
]

for s in STEPS:
    print("gate:", " ".join(s), flush=True)
    if subprocess.run(s, check=False).returncode:
        sys.exit(f"gate failed: {' '.join(s)}")
print("gate passed")
