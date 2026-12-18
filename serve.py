"""PaidOnce localhost server. SQLite store, optional Fiber devnet and read-only node adapter."""

import http.client
import json
import os
import re
import secrets
import sqlite3
import subprocess
import sys
import threading
import time
from argparse import ArgumentParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import fiber
from checkout import Checkout, channel
from print_art import artwork
from store import Conflict, Store, require

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
TYPES = {
    ".mp4": "video/mp4",
    ".html": "text/html; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json",
}
SESSION = secrets.token_urlsafe(24)


class Handler(BaseHTTPRequestHandler):
    def reject_post(self, status, message):
        """Finish an early rejection without resetting a client still sending its body."""
        self.close_connection = True
        self.respond(status, {"error": message})
        # Windows can discard the response when we close with unread data.
        # Drain at most one small buffer. Never parse an unauthorized request.
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if 0 < size <= 16384 and "Transfer-Encoding" not in self.headers:
                self.connection.settimeout(0.25)
                self.rfile.read1(size)
        except (ValueError, OSError):
            pass

    def respond(self, status, body, kind="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        )
        self.end_headers()
        self.wfile.write(data)

    def local(self):
        return self.headers.get("Host", "") in [
            "127.0.0.1:" + str(self.server.server_port),
            "localhost:" + str(self.server.server_port),
        ]

    def do_GET(self):
        if not self.local():
            return self.respond(403, {"error": "Local access only."})
        path = urlsplit(self.path).path
        if path == "/api/config":
            return self.respond(
                200,
                dict(
                    lab=self.server.lab,
                    network=self.server.opts.network,
                    reader=bool(self.server.opts.node_port),
                    session=SESSION,
                    ledger=True,
                ),
            )
        if path == "/api/workspace" and hasattr(self.server, "store"):
            if self.headers.get("X-PaidOnce") != SESSION:
                return self.respond(403, {"error": "Reload the dashboard."})
            return self.respond(200, self.server.store.workspace())
        if re.fullmatch(r"/api/print/[a-f0-9]{32}", path) and hasattr(self.server, "store"):
            try:
                args = self.server.store.download(path.rsplit("/", 1)[1])
            except Conflict as err:
                return self.respond(403, {"error": str(err)})
            content = artwork(*args).encode("utf8")
            self.send_response(200)
            self.send_header("Content-Length", str(len(content)))
            self.send_header("Content-Type", "image/svg+xml")
            self.send_header("Cache-Control", "private, no-store")
            self.send_header(
                "Content-Disposition", 'attachment; filename="Tidal-Study-' + args[2] + '.svg"'
            )
            self.send_header("Content-Security-Policy", "default-src 'none'; sandbox")
            self.end_headers()
            self.wfile.write(content)
            return
        rel = "index.html" if path == "/" else path[1:]
        if re.fullmatch(r"(?:assets/)?[A-Za-z0-9._-]+", rel):
            file = (WEB / rel).resolve()
            if WEB in file.parents and file.is_file() and file.suffix in TYPES:
                if file.suffix == ".mp4":
                    return self.movie(file)
                return self.respond(200, file.read_bytes(), TYPES[file.suffix])
        self.respond(404, {"error": "File not found."})

    def movie(self, file):
        size = file.stat().st_size
        requested = self.headers.get("Range", "")
        match = re.fullmatch(r"bytes=([0-9]{1,16})-([0-9]{0,16})", requested)
        start = int(match[1]) if match else 0
        end = min(int(match[2]), size - 1) if match and match[2] else size - 1
        if not 0 <= start <= end:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.end_headers()
            return
        self.send_response(206 if match else 200)
        self.send_header("Content-Type", "video/mp4")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        if match:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        with file.open("rb") as media:
            media.seek(start)
            try:
                self.wfile.write(media.read(end - start + 1))
            except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                pass

    def do_POST(self):
        if (
            not self.local()
            or self.headers.get("Origin") != "http://" + self.headers["Host"]
            or self.headers.get("X-PaidOnce") != SESSION
        ):
            return self.reject_post(403, "Reload your local workspace.")
        try:
            size = int(self.headers["Content-Length"] or "0")
            if (
                not 0 < size <= (4 * 1024 * 1024 if self.path == "/api/action" else 16384)
                or self.headers.get_content_type() != "application/json"
            ):
                return self.reject_post(400, "Invalid request.")
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError()
        except (ValueError, TypeError):
            return self.respond(400, {"error": "Invalid request."})
        try:
            if self.path == "/api/action" and hasattr(self.server, "store"):
                batch = self.server.store.update(
                    data,
                    reader=self.server.opts.node_port,
                    network=self.server.opts.network,
                    live=self.server.lab == "ready",
                )
                return self.respond(200, dict(batch=batch))
            if self.path == "/api/sale" and self.server.lab == "ready":
                require(set(data) == {"key", "interrupt"}, "Open the checkout again.")
                return self.respond(200, self.server.checkout.start(data["key"], data["interrupt"]))
            if self.path == "/api/redeliver" and self.server.lab == "ready":
                return self.respond(200, self.server.checkout.deliver(data["batch"], retry=True))
            if self.path == "/api/evidence":
                hashes = data.get("hashes", [])
                if not isinstance(hashes, list) or not 1 <= len(hashes) <= 80:
                    raise ValueError("Check 1–80 invoice hashes at a time.")
                results = []
                for h in hashes:
                    fiber.check_hash(h)
                    if (
                        data.get("source") == "import"
                        and self.server.opts.node_port
                        and data.get("network") == self.server.opts.network
                    ):
                        results.append(
                            fiber.lookup(self.server.opts.node_port, h, self.server.opts.network)
                        )
                    else:
                        raise ValueError("This batch is not linked to the configured node.")
                return self.respond(200, dict(attempts=results))
            return self.respond(404, {"error": "This feature needs a local devnet lab."})
        except Conflict as err:
            return self.respond(409, {"error": str(err)})
        except sqlite3.Error:
            return self.respond(
                503,
                {
                    "error": "The store database is unavailable. Refresh to check the order before continuing."
                },
            )
        except (
            ValueError,
            OSError,
            KeyError,
            TypeError,
            IndexError,
            OverflowError,
            AttributeError,
            http.client.HTTPException,
        ) as err:
            print(type(err).__name__, "during local Fiber operation", flush=True)
            if self.path == "/api/sale":
                msg = "No checkout confirmation. Open Batches and check the original order before trying another sale."
            else:
                msg = "Could not confirm every native CKB invoice on this node. Verify the network and hashes. Your records are unchanged."
            self.respond(409, {"error": msg})


def start_lab(server):
    log = server.opts.profile.resolve() / "launcher.log"
    try:
        if (
            server.opts.profile.exists()
            and any(server.opts.profile.iterdir())
            and not (server.opts.profile / ".paidonce").exists()
        ):
            raise ValueError("Use an empty private directory for the devnet.")
        if WEB in [log, *log.parents]:
            raise ValueError("Keep your lab outside web/.")
        log.parent.mkdir(exist_ok=True, parents=True)
        (log.parent / ".paidonce").touch()
        cmd = [sys.executable, "-B", str(ROOT / "devnet.py"), str(server.opts.lab), str(log.parent)]
        with log.open("a", encoding="utf8") as out:
            server.child = subprocess.Popen(
                cmd,
                stdout=out,
                stderr=subprocess.STDOUT,
                creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0,
            )
            time.sleep(2)
            if server.child.poll() is not None:
                raise RuntimeError()
            fiber.setup()
            if server.child.poll() is not None:
                raise RuntimeError()
            channel()
            server.lab = "ready"
            print("Devnet checkout ready.", flush=True)
            server.child.wait()
            server.lab = "offline"
    except Exception as err:
        server.lab = "offline"
        print("Devnet unavailable.", type(err).__name__, "See", log, flush=True)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8726)
    opt = parser.add_mutually_exclusive_group()
    opt.add_argument("--lab", type=Path, help="Path to isolated Windows offckb toolchain")
    opt.add_argument(
        "--attach-lab",
        action="store_true",
        help="Use existing dedicated offckb nodes on the fixed devnet ports",
    )
    parser.add_argument(
        "--db",
        type=Path,
        default=ROOT.parent / "paidonce-store" / "store.sqlite3",
        help="Private SQLite ledger outside web/",
    )
    opt.add_argument("--node-port", type=int, help="Read-only invoice lookup on 127.0.0.1")
    parser.add_argument("--network", choices=["Fibd", "Fibt", "Fibb"], default="Fibd")
    parser.add_argument("--profile", type=Path, default=Path.home() / ".paidonce-devnet")
    args = parser.parse_args()
    if (args.lab or args.attach_lab) and args.network != "Fibd":
        parser.error("Lab only runs on devnet.")
    if WEB in args.db.resolve().parents:
        parser.error("Keep the store database outside web/.")
    if args.node_port and args.node_port == args.port:
        parser.error("Use separate ports for Fiber and PaidOnce.")
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    server.opts = args
    server.lab = "starting" if args.lab else "disabled"
    server.child = None
    server.store = Store(args.db)
    server.checkout = Checkout(server.store) if args.lab or args.attach_lab else None
    if args.attach_lab:
        channel()
        server.lab = "ready"
        print("Connected to existing offckb test nodes.", flush=True)
    print("Store ledger:", server.store.path, flush=True)
    if args.lab:
        threading.Thread(target=start_lab, args=(server,), daemon=True).start()
    print("PaidOnce is at http://127.0.0.1:" + str(server.server_port), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        if server.checkout:
            server.checkout.close()
        if server.child and server.child.poll() is None:
            if os.name == "nt":
                subprocess.run(
                    ["taskkill.exe", "/T", "/F", "/PID", str(server.child.pid)], capture_output=True
                )
            else:
                server.child.terminate()


if __name__ == "__main__":
    main()
