"""Launch a disposable Windows offckb 0.5.1 lab in a separate data directory."""

import argparse
import hashlib
import os
import shutil
import socket
import subprocess
from pathlib import Path

# Keep every daemon, including P2P, on this machine. offckb embeds its ports.
REMAP = {
    "0.0.0.0/tcp/8115": "127.0.0.1/tcp/19445",
    "127.0.0.1:8114": "127.0.0.1:19444",
    "127.0.0.1:18114": "127.0.0.1:29444",
    "127.0.0.1:28114": "127.0.0.1:39444",
    "rpcProxyPort: 28114": "rpcProxyPort: 39444",
    "FIBER_RPC_PORT_BASE = 21713": "FIBER_RPC_PORT_BASE = 32100",
    "FIBER_P2P_PORT_BASE = 8343": "FIBER_P2P_PORT_BASE = 19260",
}


def launch():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument(
        "binaries",
        type=Path,
        help="folder containing ckb.exe, fnn.exe and node_modules/@offckb/cli",
    )
    args.add_argument("profile", type=Path, help="a private lab folder outside web/")
    opt = args.parse_args()
    source = opt.binaries.resolve()
    base = opt.profile.resolve()
    cli = source / "node_modules/@offckb/cli"
    entry = Path("build/index.js")
    hashes = {
        cli / entry: "c60c2fbb800063d280f8d76d6f98479e21df58c556974d4b9d253aa0aca6d662",
        source / "fnn.exe": "6949de110029fefb06e9489fe7a79674c8cc28949290422277c1497688401769",
        source / "ckb.exe": "9a0c8294191c6b122d71a6851e8ccd70938f2e65fda8137d95deefcbeeb1cf14",
    }
    for path, digest in hashes.items():
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise SystemExit("Use the documented Windows build for " + path.name)
    for port in [19444, 19445, 29444, 39444, 32101, 32102, 32103, 19261, 19262, 19263]:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", port))
    if (Path(__file__).resolve().parent / "web") in [base, *base.parents]:
        raise SystemExit("Choose a profile outside the public folder.")
    if base.exists() and any(base.iterdir()) and not (base / ".paidonce").is_file():
        raise SystemExit("Pick an empty folder for the lab.")
    base.mkdir(exist_ok=True, parents=True)
    (base / ".paidonce").touch()
    for sub in ["local", "roaming"]:
        (base / sub).mkdir(exist_ok=True)
    tools = base / "offckb"
    shutil.copytree(cli, tools, dirs_exist_ok=True)
    for f in [tools / entry, *(tools / "ckb/devnet").glob("*.toml")]:
        data = f.read_text(encoding="utf-8")
        for a, b in REMAP.items():
            data = data.replace(a, b)
        f.write_text(data, encoding="utf-8", newline="\n")
    cache = base / "local/offckb-nodejs/Data/bins/0.208.0"
    cache.mkdir(exist_ok=True, parents=True)
    shutil.copyfile(source / "ckb.exe", cache / "ckb.exe")
    env = dict(
        os.environ,
        HOME=str(base),
        USERPROFILE=str(base),
        APPDATA=str(base / "roaming"),
        LOCALAPPDATA=str(base / "local"),
        NODE_PATH=str(source / "node_modules"),
        RAYON_NUM_THREADS="2",
        TOKIO_WORKER_THREADS="2",
        NO_COLOR="1",
    )
    subprocess.run(
        [
            "node",
            str(tools / entry),
            "node",
            "--binary-path",
            str(source / "ckb.exe"),
            "--fiber",
            "--fnn-binary-path",
            str(source / "fnn.exe"),
            "--fiber-nodes",
            "3",
        ],
        env=env,
        cwd=base,
        check=True,
    )


if __name__ == "__main__":
    launch()
