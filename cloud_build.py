"""Build the Render app with checksum-pinned web assets and devnet binaries."""

import hashlib
import json
import os
import re
import shutil
import subprocess
import tarfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

base = Path(__file__).resolve().parent
bin_dir = base / "runtime"

ASSETS = {
    "ckb": (
        "https://github.com/nervosnetwork/ckb/releases/download/v0.208.0/ckb_v0.208.0_x86_64-unknown-linux-gnu-portable.tar.gz",
        "24cefaa62c26ed2210dcff70f92c2372e86a9fa03a6985911c709d9cb9758985",
    ),
    "fnn": (
        "https://github.com/nervosnetwork/fiber/releases/download/v0.9.0/fnn_v0.9.0-x86_64-linux-portable.tar.gz",
        "4085453de9a3f7ca0f0aeb7db9e34c0af4d34feb84566be554a5c70557cecbea",
    ),
    "cli": (
        "https://registry.npmjs.org/@offckb/cli/-/cli-0.5.1.tgz",
        "de3e335de28ce4d0af944f9eb6fcdde954e9579fb794f251cec0030a1e400616",
    ),
}


def fetch(name):
    url, sha = ASSETS[name]
    path = bin_dir / (name + ".tgz")
    subprocess.run(
        [
            "curl",
            "--fail",
            "--silent",
            "--show-error",
            "--location",
            "--retry",
            "3",
            "--max-time",
            "130",
            "--proto",
            "=https",
            url,
            "--output",
            str(path),
        ],
        check=True,
    )
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        raise ValueError("Release digest mismatch for " + name)
    if name != "cli":
        with tarfile.open(path) as tf:
            (binary,) = [x for x in tf if x.isfile() and Path(x.name).name == name]
            target = bin_dir / name
            with tf.extractfile(binary) as source, target.open("wb") as out:
                shutil.copyfileobj(source, out)
            target.chmod(0o755)
        path.unlink()
    print("Checked", name, flush=True)


def install_web(destination, site, manifest):
    if not re.fullmatch(r"https://[a-z0-9.-]+\.chatgpt\.site", site):
        raise ValueError("Invalid asset host")

    def install(item):
        path, expected = item
        if not re.fullmatch(r"/(?:assets/)?[A-Za-z0-9_-]+\.[A-Za-z0-9]+", path):
            raise ValueError("Unexpected web asset path")
        target = destination / path[1:]
        target.parent.mkdir(exist_ok=True, parents=True)
        if target.is_file() and hashlib.sha256(target.read_bytes()).hexdigest() == expected:
            return
        subprocess.run(
            [
                "curl",
                "--fail",
                "--silent",
                "--show-error",
                "--retry",
                "3",
                "--max-time",
                "75",
                "--proto",
                "=https",
                site + path,
                "--output",
                str(target),
            ],
            check=True,
        )
        if hashlib.sha256(target.read_bytes()).hexdigest() != expected:
            raise ValueError("Web asset digest mismatch for " + path)

    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(install, manifest.items()))
    print("Verified", len(manifest), "web assets for direct serving.", flush=True)


def main():
    os.chdir(base)
    bin_dir.mkdir(exist_ok=True)
    install_web(
        base / "web",
        os.environ["PAIDONCE_SITE"],
        json.loads((base / "web_manifest.json").read_text()),
    )
    for name in ASSETS:
        fetch(name)
    clean = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "TMPDIR", "LANG")}
    subprocess.run(
        [
            "npm",
            "install",
            "--no-fund",
            "--no-audit",
            "--ignore-scripts",
            "--prefix",
            str(bin_dir),
            str(bin_dir / "cli.tgz"),
        ],
        check=True,
        env=clean,
    )
    if not (bin_dir / "node_modules/@offckb/cli/build/index.js").is_file():
        raise RuntimeError("Missing offckb")
    subprocess.run([str(bin_dir / "ckb"), "--version"], check=True, env=clean)
    subprocess.run([str(bin_dir / "fnn"), "--version"], check=True, env=clean)


if __name__ == "__main__":
    main()
