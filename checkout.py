"""Local-only lab. No recipient, invoice, amount, RPC address or method comes from the browser."""

import hmac
import http.client
import json
import re
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import fiber
from store import PRICE, require


def channel():
    merchant = fiber.rpc(fiber.STORE, "node_info")
    buyer = fiber.rpc(fiber.PAYER, "node_info")
    require(
        merchant.get("node_name") == "offckb-fnn-2" and buyer.get("node_name") == "offckb-fnn-1",
        "Only the isolated offckb network can send test payments.",
    )
    channels = fiber.rpc(fiber.STORE, "list_channels", {"pubkey": buyer["pubkey"]})["channels"]
    ready = [
        c
        for c in channels
        if not c.get("funding_udt_type_script") and c["state"]["state_name"] == "ChannelReady"
    ]
    require(ready, "Wait for the test channel to open.")
    return sum(int(c["local_balance"], 16) for c in ready)


class Merchant(BaseHTTPRequestHandler):
    """An independently listening shop. Verify the private sender and the stored hash."""

    def do_POST(self):
        code = 403
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if self.path == "/invoice-paid" and 0 < n < 512:
                payload = self.rfile.read(n)
                expected = hmac.digest(self.server.key, payload, "sha256").hex()
                if secrets.compare_digest(expected, self.headers.get("X-Shop-Signature", "")):
                    msg = json.loads(payload)
                    code = self.server.store.notify(msg["order"], msg["hash"])
        except (TypeError, KeyError, OSError, ValueError, http.client.HTTPException):
            code = 409
        self.send_response(code)
        self.send_header("Content-Length", "0")
        self.end_headers()


class Checkout:
    def __init__(self, store):
        self.store = store
        self.shop = ThreadingHTTPServer(("127.0.0.1", 0), Merchant)
        self.shop.key = secrets.token_bytes(32)
        self.shop.store = store
        threading.Thread(
            target=self.shop.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True
        ).start()
        self.lock = threading.Lock()
        self.count = 0
        self.last = -100

    def close(self):
        self.shop.shutdown()
        self.shop.server_close()

    def deliver(self, key, retry=False):
        b = self.store.read(key)
        require(b["kind"] == "lab")
        order = b["orders"][0]
        a = order["attempts"][0]
        require(a["state"] == "Paid", "Wait for a confirmed invoice before sending a notification.")
        if retry:
            require(order["credits"] == 1, "Recover the order before testing a late notification.")
        payload = json.dumps(dict(order=key, hash=a["hash"])).encode()
        signature = hmac.digest(self.shop.key, payload, "sha256").hex()
        conn = http.client.HTTPConnection("127.0.0.1", self.shop.server_port, timeout=15)
        try:
            conn.request(
                "POST",
                "/invoice-paid",
                payload,
                {"X-Shop-Signature": signature, "Content-Type": "application/json"},
            )
            status = conn.getresponse().status
            require(
                status in (200, 503),
                "The store could not accept the notification. Check the original order.",
            )
        finally:
            conn.close()
        return self.store.read(key)

    def start(self, key, interrupt):
        require(
            isinstance(key, str) and re.fullmatch("[0-9a-f]{32}", key) and type(interrupt) is bool
        )
        require(self.lock.acquire(False), "Another checkout is running. Wait for it to finish.")
        try:
            with self.store.transaction(False) as db:
                if db.execute("SELECT 1 FROM batches WHERE id=?", (key,)).fetchone():
                    b = self.store.fetch(db, key)
                    require(b["kind"] == "lab")
                    return b
            require(
                self.count < 80 and time.monotonic() - self.last >= 1.5,
                "Please wait before starting another test checkout.",
            )
            self.last = time.monotonic()
            before = channel()
            inv = fiber.rpc(
                fiber.STORE,
                "new_invoice",
                dict(
                    amount=hex(int(PRICE)),
                    currency="Fibd",
                    description="Tidal Study / " + key[:8].upper(),
                    expiry="0x15180",
                ),
            )
            h = fiber.check_hash(inv["invoice"]["data"]["payment_hash"])
            a = fiber.lookup(fiber.STORE, h)
            require(
                a["state"] == "Open"
                and a["amount"] == PRICE
                and inv["invoice_address"].startswith("fibd")
            )
            self.store.reserve(key, h, before, interrupt)
            self.count += 1
            try:
                result = fiber.rpc(
                    fiber.PAYER, "send_payment", dict(invoice=inv["invoice_address"])
                )
                require(result["payment_hash"] == h)

                def paid():
                    invoice = fiber.lookup(fiber.STORE, h)
                    sender = fiber.rpc(fiber.PAYER, "get_payment", dict(payment_hash=h))
                    require(sender.get("payment_hash") == h and sender["status"] != "Failed")
                    if invoice["state"] == "Paid" and sender["status"] == "Success":
                        return dict(
                            **invoice,
                            sender="Success",
                            fee=str(int(sender["fee"], 16)) if "fee" in sender else "",
                        )

                receipt = fiber.poll(paid)
                self.store.observe(key, receipt, channel())
            except (TypeError, KeyError, OSError, ValueError, http.client.HTTPException):
                # The payer might have sent successfully. Never submit a second payment.
                self.store.unavailable(key)
                return self.store.read(key)
            return self.deliver(key)
        finally:
            self.lock.release()
