"""Prove recovery survives application restarts against an already running offckb lab.
Uses one 125 CKB test payment and an isolated, temporary SQLite store.
"""

import argparse
import hashlib
import http.client
import json
import secrets
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

PORT = 8745
ROOT = Path(__file__).resolve().parents[1]


def request(path, payload=None, session="", status=200):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=40)
    try:
        c.request(
            "POST" if payload is not None else "GET",
            "/api/" + path,
            json.dumps(payload) if payload is not None else None,
            {
                "X-PaidOnce": session,
                "Origin": f"http://127.0.0.1:{PORT}",
                "Content-Type": "application/json",
            },
        )
        res = c.getresponse()
        body = res.read()
        assert res.status == status, (res.status, body[:200])
        return body if path.startswith("print/") else json.loads(body)
    finally:
        c.close()


@contextmanager
def running(file):
    proc = subprocess.Popen(
        [
            sys.executable,
            "-B",
            str(ROOT / "serve.py"),
            "--port",
            str(PORT),
            "--db",
            str(file),
            "--attach-lab",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        for _ in range(50):
            time.sleep(0.15)
            if proc.poll() is not None:
                raise RuntimeError("Start the local offckb lab and free port 8745 first.")
            try:
                cfg = request("config")
                if cfg.get("lab") == "ready":
                    assert proc.poll() is None
                    yield_session = cfg["session"]
                    break
            except OSError:
                pass
        else:
            raise TimeoutError("Test server did not start")
        yield yield_session
    finally:
        if proc.poll() is None:
            proc.terminate()
        proc.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        file = Path(temp) / "demo.sqlite3"
        key = secrets.token_hex(16)
        payload = dict(key=key, interrupt=True)
        with running(file) as token:
            sale = request("sale", payload, token)
            assert sale["id"] == key and sale["shop"]["delivery"] == "failed"
            order = sale["orders"][0]
            assert order["credits"] == 0
            assert (
                order["attempts"][0]["state"] == "Paid"
                and order["attempts"][0]["sender"] == "Success"
            )
            assert int(sale["balances"]["after"]) - int(sale["balances"]["before"]) == 12500000000
            request("print/" + key, status=403)
            print("Payment settled. Store returned 503. Print locked.", flush=True)
        with running(file) as token:
            assert request("workspace", session=token)["batches"][0] == sale
            # Replay the exact same checkout request after a hard server stop.
            assert request("sale", payload, token) == sale
            action = dict(op="check", order=order["id"], batch=key, rev=sale["rev"])
            verified = request("action", action, token)["batch"]
            action.update(op="credit", rev=verified["rev"], confirmed=True)
            result = request("action", action, token)["batch"]
            request("action", action, token, status=409)
            edition = result["shop"]["edition"]
            art = request("print/" + key)
            assert edition.encode() in art
            print(
                "Restart 1. Verified and credited once. Duplicate correction blocked.", flush=True
            )
        with running(file) as token:
            assert request("workspace", session=token)["batches"][0] == result
            final = request("redeliver", {"batch": key}, token)
            assert final["shop"]["delivery"] == "duplicate" and final["shop"]["edition"] == edition
            assert request("print/" + key) == art
            assert final["orders"][0]["credits"] == 1
            assert len([e for e in final["log"] if e["type"] == "credit"]) == 1
            assert final["balances"] == sale["balances"]
            print("Restart 2. Replayed notification. Same file, one credit.", flush=True)
            if args.report:
                args.report.write_text(
                    json.dumps(
                        dict(
                            scenario="Local Fiber devnet. One payment. First callback rejected by the shop.",
                            application_processes=3,
                            locked_download_http=403,
                            duplicate_correction_http=409,
                            print_sha256=hashlib.sha256(art).hexdigest(),
                            original=sale,
                            recovered=final,
                        ),
                        indent=2,
                    ),
                    encoding="utf8",
                )


if __name__ == "__main__":
    main()
