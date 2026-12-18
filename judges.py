"""A bounded guest checkout for a dedicated PaidOnce devnet. Never expose serve.py."""

import hmac
import json
import re
import secrets
import sqlite3
import subprocess
import threading
import time
from argparse import ArgumentParser
from collections import deque
from contextlib import closing
from http.cookies import CookieError, SimpleCookie
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from checkout import Checkout, channel
from print_art import artwork
from serve import WEB, Handler
from store import Conflict, Store, require

COOKIE = "__Host-paidonce"
KEY = re.compile("[0-9a-f]{32}")
ASSETS = frozenset(
    (
        "/",
        "/index.html",
        "/app.html",
        "/sample.json",
        "/scenarios.json",
        "/app.mjs",
        "/art.mjs",
        "/brand.mjs",
        "/home.mjs",
        "/ledger.mjs",
        "/shop.mjs",
        "/counter.css",
        "/style.css",
        "/home.css",
        "/receipt.css",
        "/assets/mark.svg",
        "/assets/tidal.svg",
        "/assets/wordmark.svg",
        "/assets/checkout.mp4",
        "/assets/DMSans.woff2",
        "/assets/Inter.woff2",
        "/assets/PlexMono.woff2",
        "/assets/DMSans-OFL.txt",
        "/assets/Inter-OFL.txt",
        "/assets/PlexMono-OFL.txt",
    )
)
ACTIONS = {"note", "export", "check", "credit", "rename", "delete"}


class GuestServer(ThreadingHTTPServer):
    request_queue_size = 64

    def __init__(self, port, folder, host="", *, handler=None, bind="127.0.0.1"):
        self.host = host
        self.folder = folder.resolve()
        if WEB in (self.folder, *self.folder.parents):
            raise ValueError("Guest data must be outside web/.")
        self.folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        keyfile = self.folder / "cookie.key"
        if not keyfile.exists():
            with keyfile.open("xb") as out:
                out.write(secrets.token_bytes(32))
        self.secret = keyfile.read_bytes()
        if len(self.secret) != 32:
            raise ValueError("Invalid session key.")
        self.guard = threading.Lock()
        self.checkouts = threading.Lock()
        self.slots = threading.BoundedSemaphore(48)
        self.sales = deque()
        self.requests = deque()
        self.last_check = -100
        self.ready = False
        self.total = sum(1 for _ in self.folder.glob("*.sqlite3"))
        super().__init__((bind, port), handler or Guest)

    def process_request(self, sock, address):
        if not self.slots.acquire(False):
            self.shutdown_request(sock)
            return
        sock.settimeout(12)
        super().process_request(sock, address)

    def process_request_thread(self, *args):
        try:
            super().process_request_thread(*args)
        finally:
            self.slots.release()

    def sign(self, purpose, sid):
        return hmac.digest(self.secret, (purpose + ":" + sid).encode(), "sha256").hex()

    def status(self):
        if time.monotonic() - self.last_check > 10:
            self.last_check = time.monotonic()
            try:
                channel()
                self.ready = True
            except Exception:
                self.ready = False
        return "ready" if self.ready else "offline"

    def workspace(self, sid):
        path = self.folder / (sid + ".sqlite3")
        with self.guard:
            if not path.exists():
                require(self.total < 1500, "This demo has reached its guest limit.")
                self.total += 1
                return Store(path)
        return Store(path)

    def allow(self, sid, sale=False):
        with self.guard:
            log = self.sales if sale else self.requests
            now = time.monotonic()
            while log and now - log[0][0] >= 60:
                log.popleft()
            require(
                len(log) < (20 if sale else 600)
                and sum(1 for _, who in log if who == sid) < (4 if sale else 60),
                "Please wait a minute before trying again.",
            )
            log.append((now, sid))

    def purchase(self, store, sid, data):
        require(set(data) == {"key", "interrupt"} and type(data["interrupt"]) is bool)
        key = data["key"]
        require(isinstance(key, str) and KEY.fullmatch(key))
        require(
            self.checkouts.acquire(timeout=12), "Checkout is busy. Please try again in a moment."
        )
        try:
            with store.transaction(False) as db:
                if db.execute("SELECT 1 FROM batches WHERE id=?", (key,)).fetchone():
                    return store.fetch(db, key)
                require(
                    db.execute("SELECT count(*) FROM batches").fetchone()[0] <= 6,
                    "You’ve used all six checkouts. Open a previous order to review the payment.",
                )
            self.allow(sid, True)
            with closing(Checkout(store)) as checkout:
                return checkout.start(key, data["interrupt"])
        finally:
            self.checkouts.release()


class Guest(Handler):
    server_version = "PaidOnce"
    sys_version = ""
    pending_cookie = None

    def log_message(self, *args):
        pass

    def end_headers(self):
        if self.pending_cookie:
            self.send_header("Set-Cookie", self.pending_cookie)
        self.send_header("X-Robots-Tag", "noindex, nofollow")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        super().end_headers()

    def local(self):
        return bool(self.server.host) and self.headers.get("Host", "").lower() == self.server.host

    def origin_host(self):
        return self.server.host

    def session(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            sid, signature = cookie[COOKIE].value.split(".")
            if KEY.fullmatch(sid) and secrets.compare_digest(
                signature, self.server.sign("cookie", sid)
            ):
                return sid
        except (KeyError, ValueError, TypeError, CookieError):
            pass
        return None

    def authenticated(self, sid):
        return sid and secrets.compare_digest(
            self.headers.get("X-PaidOnce", "").encode(), self.server.sign("request", sid).encode()
        )

    def do_HEAD(self):
        if self.local() and self.path in ASSETS:
            self.send_response(200)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
        else:
            self.send_error(404)

    def do_GET(self):
        if not self.local():
            return self.respond(403, dict(error="Use the public demo address."))
        path = self.path.split("?", 1)[0]
        if path in ASSETS:
            return super().do_GET()
        sid = self.session()
        if path == "/api/config":
            if not sid:
                sid = secrets.token_hex(16)
                token = sid + "." + self.server.sign("cookie", sid)
                self.pending_cookie = (
                    f"{COOKIE}={token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800"
                )
            return self.respond(
                200,
                dict(
                    ledger=True,
                    hosted=True,
                    reader=False,
                    network="Fibd",
                    cloud=getattr(self.server, "cloud", False),
                    session=self.server.sign("request", sid),
                    lab=self.server.status(),
                ),
            )
        try:
            if path == "/api/workspace" and self.authenticated(sid):
                self.server.allow(sid)
                return self.respond(200, self.server.workspace(sid).workspace())
            if sid and re.fullmatch(r"/api/print/[0-9a-f]{32}", path):
                self.server.allow(sid)
                args = self.server.workspace(sid).download(path.rsplit("/", 1)[1])
                content = artwork(*args).encode("utf8")
                self.send_response(200)
                self.send_header("Content-Length", str(len(content)))
                self.send_header("Content-Type", "image/svg+xml")
                self.send_header("Cache-Control", "private, no-store")
                self.send_header(
                    "Content-Disposition", f'attachment; filename="Tidal-Study-{args[2]}.svg"'
                )
                self.send_header("Content-Security-Policy", "default-src 'none'; sandbox")
                self.end_headers()
                self.wfile.write(content)
                return
            return self.respond(
                403 if path.startswith("/api/") else 404,
                dict(error="Open the demo in the original browser."),
            )
        except Conflict as err:
            return self.respond(403, dict(error=str(err)))
        except (sqlite3.Error, OSError):
            return self.respond(503, dict(error="Cannot open this guest ledger. Please refresh."))

    def do_POST(self):
        sid = self.session()
        if not (
            self.local()
            and self.headers.get("Origin") == "https://" + self.origin_host()
            and self.authenticated(sid)
        ):
            return self.reject_post(403, "Open the demo directly and allow its session cookie.")
        if self.path not in ("/api/action", "/api/sale", "/api/redeliver"):
            return self.reject_post(404, "Unavailable in the guest shop.")
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if (
                not 0 < n <= 8192
                or self.headers.get_content_type() != "application/json"
                or "Transfer-Encoding" in self.headers
            ):
                return self.reject_post(400, "Invalid request.")
            data = json.loads(self.rfile.read(n))
            if not isinstance(data, dict):
                raise ValueError()
        except (TypeError, ValueError, RecursionError):
            return self.respond(400, dict(error="Invalid request."))
        try:
            self.server.allow(sid)
            store = self.server.workspace(sid)
            if self.path == "/api/sale":
                result = self.server.purchase(store, sid, data)
            else:
                key = data["batch"]
                require(isinstance(key, str) and (key == "sample" or KEY.fullmatch(key)))
                current = store.read(key)
                require(
                    len(current["log"]) < 300, "This demo order has reached its activity limit."
                )
                if self.path == "/api/redeliver":
                    require(set(data) == {"batch"} and current.get("shop"))
                    with closing(Checkout(store)) as checkout:
                        result = checkout.deliver(key, retry=True)
                else:
                    require(data["op"] in ACTIONS, "Use browser-only mode to review CSV files.")
                    result = dict(batch=store.update(data, live=True))
            return self.respond(200, result)
        except Conflict as err:
            return self.respond(409, dict(error=str(err)))
        except (KeyError, TypeError, AttributeError, IndexError):
            return self.respond(400, dict(error="Invalid order details."))
        except Exception as err:
            print(type(err).__name__, "during guest checkout", flush=True)
            return self.respond(
                503,
                dict(
                    error="Couldn’t confirm the result. Reload and check Recent checkouts before paying again."
                ),
            )


def publish(server, binary):
    cmd = [
        str(binary.resolve()),
        "tunnel",
        "--no-autoupdate",
        "--protocol",
        "http2",
        "--edge-ip-version",
        "4",
        "--url",
        "http://127.0.0.1:" + str(server.server_port),
    ]
    child = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        errors="replace",
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    try:
        for line in child.stdout:
            match = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com\b", line)
            if match and not server.host:
                url = match[0]
                server.host = urlsplit(url).hostname
                (server.folder / "public-url.txt").write_text(url, encoding="ascii")
                print("Guest URL", url, flush=True)
            elif "Registered tunnel connection" in line:
                print("HTTPS connector ready.", flush=True)
            elif "ERR" in line or "failed" in line.lower():
                print(
                    re.sub(r"(?i)(token|secret|accounttag)=[^\s]+", r"\1=[private]", line.strip())[
                        :300
                    ],
                    flush=True,
                )
        raise SystemExit("HTTPS connector exited with status " + str(child.wait()))
    finally:
        child.terminate()
        child.wait(timeout=10)


def main():
    cli = ArgumentParser(description=__doc__)
    cli.add_argument("--data", required=True, type=Path)
    cli.add_argument("--port", type=int, default=8737)
    public = cli.add_mutually_exclusive_group(required=True)
    public.add_argument("--tunnel", type=Path, help="Path to the cloudflared executable")
    public.add_argument(
        "--host", help="Public hostname behind a trusted HTTPS reverse proxy preserving Host"
    )
    args = cli.parse_args()
    if args.host and not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,251}[a-z0-9]", args.host):
        cli.error("Provide only the public DNS hostname.")
    with GuestServer(args.port, args.data, args.host or "") as server:
        if server.status() != "ready":
            cli.error("Start the dedicated offckb devnet first.")
        print("Guest checkout attached to the test channel.", flush=True)
        if args.tunnel:
            worker = threading.Thread(target=server.serve_forever, daemon=True)
            worker.start()
            try:
                publish(server, args.tunnel)
            finally:
                server.shutdown()
        else:
            server.serve_forever()


if __name__ == "__main__":
    main()
