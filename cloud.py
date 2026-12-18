"""Guest-only cloud host serving the public app and the original site gateway."""

import hashlib
import hmac
import http.client
import os
import re
import secrets
import shutil
import signal
import sqlite3
import subprocess
import tempfile
import threading
import zlib
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

import fiber
from checkout import channel
from judges import Guest, GuestServer
from store import PRICE, Conflict, Store, event, require

ROOT = Path(__file__).resolve().parent
EPOCH = secrets.token_hex(16)
SECRET = b""
ORIGIN = ""
GATE = ""
BACKUP = ""
FRONTEND = ""


class Vault:
    """One signed database per guest. Conditional writes prevent lost updates."""

    def __init__(self, sid):
        self.sid = sid
        self.path = "/vault/" + hmac.digest(SECRET, ("store:" + sid).encode(), "sha256").hex()

    def request(self, method="GET", payload=None, extra=None):
        conn = http.client.HTTPSConnection(ORIGIN, timeout=12)
        try:
            conn.request(
                method, self.path, payload, {"Authorization": "Bearer " + BACKUP, **(extra or {})}
            )
            res = conn.getresponse()
            return res.status, res.getheader("ETag"), res.read(1572865)
        except http.client.HTTPException as exc:
            raise OSError("Store unavailable") from exc
        finally:
            conn.close()

    def load(self):
        status, etag, blob = self.request()
        if status == 404 and blob == b'{"empty":true}':
            return None, None
        if status != 200 or not etag or len(blob) > 1572864:
            raise OSError("Store unavailable")
        digest = hmac.digest(SECRET, self.sid.encode() + blob[32:], "sha256")
        if not hmac.compare_digest(digest, blob[:32]):
            raise OSError("Store verification failed")
        return etag, zlib.decompress(blob[32:])

    def put(self, etag, content):
        raw = zlib.compress(content, 3)
        msg = hmac.digest(SECRET, self.sid.encode() + raw, "sha256") + raw
        headers = {"If-Match": etag} if etag else {"If-None-Match": "*"}
        status, version, _ = self.request("PUT", msg, headers)
        if status == 412:
            raise Conflict("The shop record changed. Reload the order before continuing.")
        if status != 204 or not version:
            raise OSError("Could not save the order")
        return version


class CloudStore(Store):
    def __init__(self, sid):
        self.vault = Vault(sid)
        self.lock = threading.RLock()
        self.version, self.image = self.vault.load()
        if not self.image:
            super().__init__(Path(tempfile.gettempdir()) / "paidonce" / "unused.sqlite3")

    @contextmanager
    def transaction(self, write=True):
        with self.lock:
            db = sqlite3.connect(":memory:")
            try:
                if self.image:
                    db.deserialize(self.image)
                db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
                yield db
                db.commit()
                if write:
                    candidate = db.serialize()
                    version = self.vault.put(self.version, candidate)
                    self.image = candidate
                    self.version = version
            finally:
                db.close()

    @staticmethod
    def save(db, b):
        if b.get("shop"):
            b["shop"].setdefault("channelSession", EPOCH)
        Store.save(db, b)

    @staticmethod
    def verify(b, orders, port):
        if not b.get("shop") or b["shop"].get("channelSession") == EPOCH:
            return Store.verify(b, orders, port)
        # A sleeping free container loses its native node DB. Only a receipt
        # observed on BOTH peers before sleep may be checked from the archive.
        for order in orders:
            (a,) = order["attempts"]
            require(
                a["state"] == "Paid"
                and a["sender"] == "Success"
                and a["amount"] == order["due"] == PRICE
                and a["network"] == "Fibd"
                and a["checked"]
                and fiber.check_hash(a["hash"])
                and any(e["type"] == "settled" and e["order"] == order["id"] for e in b["log"]),
                "This test network restarted before both nodes confirmed payment. No credit was issued.",
            )
            b["shop"]["archived"] = True
            event(
                b,
                "lookup",
                order["id"],
                before=order["attempts"],
                after=order["attempts"],
                archived=True,
            )

    def read(self, key):
        b = super().read(key)
        if b.get("shop") and b["shop"].get("channelSession") != EPOCH:
            b["shop"]["archived"] = True
        return b

    def workspace(self):
        result = super().workspace()
        for b in result["batches"]:
            if b.get("shop") and b["shop"].get("channelSession") != EPOCH:
                b["shop"]["archived"] = True
        return result


class CloudGuest(Guest):
    def end_headers(self):
        if self.path.startswith("/api/") or self.path == "/healthz":
            self.send_header("CDN-Cache-Control", "no-store")
            self.send_header("Netlify-CDN-Cache-Control", "no-store")
            self.send_header("Vary", "Cookie, X-PaidOnce")
        super().end_headers()

    def via_gateway(self):
        return "X-Shop-Site" in self.headers or "X-Shop-Key" in self.headers

    def local(self):
        if not super().local():
            return False
        if self.via_gateway():
            return (
                self.path.startswith("/api/")
                and self.headers.get("X-Shop-Site") == ORIGIN
                and bool(GATE)
                and hmac.compare_digest(self.headers.get("X-Shop-Key", "").encode(), GATE.encode())
            )
        return True

    def origin_host(self):
        if self.via_gateway():
            return ORIGIN
        if FRONTEND and self.headers.get("Origin") == "https://" + FRONTEND:
            return FRONTEND
        return self.server.host

    def do_GET(self):
        if self.path == "/healthz":
            # Channel negotiation can take longer than the host's failure
            # threshold. Let it finish, but flag a stopped node for restart.
            status = self.server.status()
            if self.headers.get("User-Agent") == "PaidOnce-Readiness/1.0":
                print("Scheduled Fiber check:", status, flush=True)
            code = 200 if status in ("starting", "ready") else 503
            return self.respond(code, dict(status=status))
        return super().do_GET()

    def do_POST(self):
        if self.path == "/api/sale" and self.server.status() != "ready":
            return self.reject_post(503, "Wait for the test shop to connect to Fiber.")
        return super().do_POST()


class Service(GuestServer):
    cloud = True

    def workspace(self, sid):
        return CloudStore(sid)

    def status(self):
        if self.state != "ready":
            return self.state
        return super().status()


def create_profile(tools, home, port=32100, ckb_port=19444, peer_port=19260):
    """Only ever copy the verified public npm distribution, never any user's profile."""
    cli = tools / "node_modules/@offckb/cli"
    if (
        hashlib.sha256((cli / "build/index.js").read_bytes()).hexdigest()
        != "c60c2fbb800063d280f8d76d6f98479e21df58c556974d4b9d253aa0aca6d662"
    ):
        raise ValueError("Unexpected offckb release")
    copy = home / "offckb"
    shutil.copytree(cli, copy, dirs_exist_ok=True)
    changes = {
        "0.0.0.0/tcp/8115": f"127.0.0.1/tcp/{ckb_port + 1}",
        "127.0.0.1:8114": f"127.0.0.1:{ckb_port}",
        "127.0.0.1:18114": f"127.0.0.1:{ckb_port + 10000}",
        "127.0.0.1:28114": f"127.0.0.1:{ckb_port + 20000}",
        "rpcProxyPort: 28114": f"rpcProxyPort: {ckb_port + 20000}",
        "return server.listen(port, () => {": "return server.listen(port, '127.0.0.1', () => {",
        # Keep both FNN startup memory peaks from coinciding on a 512 MiB host.
        "handles.push(spawnFnn(node, manifest.fnn.binary_path, settings));": "handles.push(spawnFnn(node, manifest.fnn.binary_path, settings)); "
        "if (handles.length === 1) yield waitForAllNodeInfo(handles, 90000);",
        "FIBER_RPC_PORT_BASE = 21713": f"FIBER_RPC_PORT_BASE = {port}",
        "FIBER_P2P_PORT_BASE = 8343": f"FIBER_P2P_PORT_BASE = {peer_port}",
        "cache_size = 268435456": "cache_size = 12582912",
        "max_tx_pool_size = 180_000_000": "max_tx_pool_size = 8_000_000",
        "max_background_jobs=6": "max_background_jobs=2",
        "write_buffer_size=8388608": "write_buffer_size=1048576",
        'filter = "info,ckb-script=debug"': 'filter = "warn"',
        "value = 5000": "value = 1800",
    }
    for f in [
        copy / "build/index.js",
        copy / "ckb/devnet/default.db-options",
        *(copy / "ckb/devnet").glob("*.toml"),
    ]:
        data = f.read_text(encoding="utf8")
        for a, b in changes.items():
            data = data.replace(a, b)
        if f.name == "index.js" and (
            "return server.listen(port, '127.0.0.1'" not in data
            or "if (handles.length === 1) yield waitForAllNodeInfo" not in data
        ):
            raise ValueError("Check the offckb listener and startup settings")
        f.write_text(data, encoding="utf8", newline="\n")
    env = {
        k: os.environ[k]
        for k in (
            "PATH",
            "SystemRoot",
            "COMSPEC",
            "PATHEXT",
            "TEMP",
            "TMP",
            "LANG",
            "LD_LIBRARY_PATH",
        )
        if k in os.environ
    }
    env.update(
        HOME=str(home),
        USERPROFILE=str(home),
        APPDATA=str(home / "roaming"),
        LOCALAPPDATA=str(home / "local"),
        XDG_DATA_HOME=str(home / "local"),
        XDG_CONFIG_HOME=str(home / "cfg"),
        XDG_CACHE_HOME=str(home / "cache"),
        NODE_PATH=str(tools / "node_modules"),
        RAYON_NUM_THREADS="2",
        TOKIO_WORKER_THREADS="2",
        RUST_LOG="warn",
        MALLOC_ARENA_MAX="2",
        NO_COLOR="1",
        NODE_OPTIONS="--max-old-space-size=100",
        MALLOC_CONF="dirty_decay_ms:1500,muzzy_decay_ms:1500,narenas:2",
    )
    ext = ".exe" if os.name == "nt" else ""
    binary = tools / ("ckb" + ext)
    cached = home / "local/offckb-nodejs/Data/bins/0.208.0"
    cached.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(binary, cached / binary.name)
    return [
        "node",
        str(copy / "build/index.js"),
        "node",
        "--binary-path",
        str(binary),
        "--fiber",
        "--fnn-binary-path",
        str(tools / ("fnn" + ext)),
        "--fiber-nodes",
        "2",
    ], env


def boot(server, home):
    process = None
    try:
        command, env = create_profile(ROOT / "runtime", home)
        print("Launching private two-peer devnet.", flush=True)
        with (home / "node.log").open("w", encoding="utf8") as log:
            process = subprocess.Popen(
                command,
                env=env,
                cwd=home,
                start_new_session=True,
                stdout=log,
                stderr=subprocess.STDOUT,
            )
            server.child = process

            def awake():
                if process.poll() is not None:
                    raise RuntimeError("node startup")
                try:
                    return len(fiber.rpc(fiber.PAYER, "list_peers")["peers"]) == 1
                except (OSError, ValueError, http.client.HTTPException):
                    return False

            fiber.poll(awake, 190)
            print("Peers connected. Opening payment channel.", flush=True)
            fiber.setup(peer_count=1, timeout=150)
            channel()
            server.state = "ready"
            print("Guest channel ready.", flush=True)
            process.wait()
    except Exception as exc:
        print("Devnet stopped", type(exc).__name__, flush=True)
        if (home / "node.log").is_file():
            for line in (home / "node.log").read_text("utf8", errors="replace").splitlines()[-16:]:
                if any(
                    s in line.lower()
                    for s in (
                        "error",
                        "failed",
                        "missing",
                        "cannot",
                        "not found",
                        "timeout",
                        "invalid",
                        "exited",
                        "warning",
                        "unknown",
                        "unable",
                        "denied",
                        "unsupported",
                    )
                ):
                    if not re.search(r"priv|password|token|secret|key|account", line, re.I):
                        print(re.sub(r"[\w/+.-]{25,}", "...", line)[:200], flush=True)
    finally:
        server.state = "offline"


def main():
    global SECRET, ORIGIN, GATE, BACKUP, FRONTEND
    FRONTEND = os.environ.get("PAIDONCE_FRONTEND", "").lower()
    if FRONTEND and not re.fullmatch(r"[a-z0-9-]+\.netlify\.app", FRONTEND):
        raise ValueError("Use the production Netlify hostname only.")
    site = os.environ["PAIDONCE_SITE"]
    if not re.fullmatch(r"https://[a-z0-9.-]+\.chatgpt\.site", site):
        raise ValueError("Invalid site origin")
    ORIGIN = urlsplit(site).hostname
    BACKUP = os.environ["STORE_KEY"]
    GATE = os.environ["SHOP_KEY"]
    if min(len(GATE), len(BACKUP)) < 40:
        raise ValueError("Missing authentication")
    SECRET = hmac.digest(GATE.encode(), b"paidonce-guests-v1", "sha256")
    home = Path(tempfile.mkdtemp(prefix="guest-devnet-"))
    public_host = os.environ["RENDER_EXTERNAL_HOSTNAME"].lower()
    if not re.fullmatch(r"[a-z0-9-]+\.onrender\.com", public_host):
        raise ValueError("Expected the public Render service hostname.")
    with Service(
        int(os.environ["PORT"]), home / "sessions", public_host, handler=CloudGuest, bind="0.0.0.0"
    ) as server:
        server.state = "starting"
        server.secret = SECRET
        server.child = None
        threading.Thread(target=boot, args=(server, home), daemon=True).start()
        try:
            server.serve_forever()
        finally:
            if server.child and server.child.poll() is None:
                os.killpg(server.child.pid, signal.SIGTERM)


if __name__ == "__main__":
    main()
