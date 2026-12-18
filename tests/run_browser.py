"""Run the UI suite with two disposable ledgers and the dedicated local offckb lab."""

import json
import os
import subprocess
import sys
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]


def run():
    with tempfile.TemporaryDirectory() as d, ExitStack() as cleanup:
        env = dict(os.environ, PAIDONCE_TEST_DATABASE="1")
        for key, port, flags in [
            ("PAIDONCE_URL", 8791, ["--attach-lab"]),
            ("READER_URL", 8792, ["--node-port", "32102"]),
        ]:
            p = subprocess.Popen(
                [
                    sys.executable,
                    "-B",
                    str(ROOT / "serve.py"),
                    "--port",
                    str(port),
                    "--db",
                    str(Path(d) / (key + ".sqlite3")),
                    *flags,
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            cleanup.callback(p.wait, 5)
            cleanup.callback(p.terminate)
            env[key] = f"http://127.0.0.1:{port}/"
            for _ in range(30):
                time.sleep(0.15)
                if p.poll() is not None:
                    raise RuntimeError("Use a dedicated offckb channel and free ports 8791-8792.")
                try:
                    with urlopen(env[key] + "api/config", timeout=2) as s:
                        cfg = json.load(s)
                    assert cfg["ledger"] and cfg["network"] == "Fibd" and not cfg.get("hosted")
                    assert cfg["reader"] if key == "READER_URL" else cfg["lab"] == "ready"
                    break
                except OSError:
                    pass
            else:
                raise TimeoutError("Test server unavailable.")
        subprocess.run(["node", str(ROOT / "tests/browser.cjs"), "--lab"], env=env, check=True)


if __name__ == "__main__":
    run()
