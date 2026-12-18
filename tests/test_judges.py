"""Loopback-only guest tests. No active node, tunnel or browser is required."""

import json
import sys
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import judges

HOST = "paidonce.example"
SALE = {"key": "b" * 32, "interrupt": True}


class Guests(unittest.TestCase):
    def setUp(self):
        self.private = TemporaryDirectory()
        self.addCleanup(self.private.cleanup)
        self.path = Path(self.private.name)
        self.start()

    def start(self):
        self.server = judges.GuestServer(0, self.path, HOST)
        self.worker = threading.Thread(
            target=self.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True
        )
        self.worker.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.worker.join()

    def send(self, path, headers=None, body=None):
        c = HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        try:
            c.request(
                "POST" if body is not None else "GET",
                path,
                json.dumps(body) if body is not None else None,
                {"Host": HOST, **(headers or {})},
            )
            r = c.getresponse()
            content = r.read()
            return (
                r.status,
                dict(r.getheaders()),
                json.loads(content)
                if r.getheader("Content-Type") == "application/json"
                else content,
            )
        finally:
            c.close()

    def session(self):
        with patch.object(judges, "channel", return_value=1):
            status, meta, config = self.send("/api/config")
        self.assertEqual(status, 200)
        cookie = meta["Set-Cookie"]
        self.assertTrue(all(x in cookie for x in ("Secure", "HttpOnly", "SameSite=Lax", "Path=/")))
        self.assertEqual(config["network"], "Fibd")
        self.assertFalse(config["reader"])
        self.assertTrue(config["hosted"])
        return {
            "Cookie": cookie.split(";")[0],
            "X-PaidOnce": config["session"],
            "Origin": "https://" + HOST,
            "Content-Type": "application/json",
        }

    def test_host_and_guest_assets(self):
        self.assertEqual(self.send("/", {"Host": "other.example"})[0], 403)
        for file in judges.ASSETS:
            self.assertEqual(self.send(file)[0], 200, file)
        for file in (
            "/judges.py",
            "/store.py",
            "/cookie.key",
            "/../serve.py",
            "/assets/../../store.py",
            "/public-url.txt",
            "/.git/config",
        ):
            self.assertEqual(self.send(file)[0], 404)
        self.session()
        self.assertFalse(list(self.path.glob("*.sqlite3")))

    def test_bound_cookie_and_origin(self):
        first, second = self.session(), self.session()
        for changes in (
            {"Cookie": second["Cookie"]},
            {"Origin": "https://other.example"},
            {"Cookie": first["Cookie"] + "x"},
            {"X-PaidOnce": ""},
            {"Host": "untrusted.example"},
        ):
            self.assertEqual(self.send("/api/sale", {**first, **changes}, SALE)[0], 403)
        self.assertEqual(
            self.send(
                "/api/workspace", {"Cookie": second["Cookie"], "X-PaidOnce": first["X-PaidOnce"]}
            )[0],
            403,
        )

    def test_no_custom_payment_or_uploads(self):
        h = self.session()
        with patch.object(judges, "Checkout") as checkout:
            for sale in (
                {**SALE, "amount": "250"},
                {**SALE, "recipient": "x"},
                {**SALE, "interrupt": 1},
                {**SALE, "key": "../../db"},
            ):
                self.assertEqual(self.send("/api/sale", h, sale)[0], 409)
            self.assertEqual(self.send("/api/action", h, dict(batch="sample", op="import"))[0], 409)
            self.assertEqual(self.send("/api/evidence", h, {})[0], 404)
            self.assertEqual(self.send("/api/sale", h, dict(large="x" * 8200))[0], 400)
            checkout.assert_not_called()

    def test_early_rejection_drains_only_small_requests(self):
        with patch.object(self.server, "workspace") as workspace:
            for _ in range(20):
                code, _, body = self.send("/api/action", {}, {"op": "test"})
                self.assertEqual(code, 403)
                self.assertIn("error", body)
            workspace.assert_not_called()

    def test_isolation_and_restart(self):
        a, b = self.session(), self.session()
        initial = self.send("/api/workspace", a)[2]["batches"][0]
        note = dict(
            op="note",
            batch="sample",
            rev=initial["rev"],
            order=initial["orders"][0]["id"],
            text="Only guest A",
        )
        self.assertEqual(self.send("/api/action", a, note)[0], 200)
        self.tearDown()
        self.start()
        self.assertEqual(
            self.send("/api/workspace", a)[2]["batches"][0]["log"][0]["text"], "Only guest A"
        )
        self.assertNotIn("Only guest A", str(self.send("/api/workspace", b)[2]))
        self.assertEqual(self.send("/api/action", a, note)[0], 409)

    def test_same_order_reopens_once(self):
        h = self.session()
        sid = h["Cookie"].split("=")[1].split(".")[0]
        store = self.server.workspace(sid)
        store.reserve(SALE["key"], "0x" + "a" * 64, 0, True)
        with patch.object(judges, "Checkout") as checkout:
            status, _, order = self.send("/api/sale", h, SALE)
            self.assertEqual(status, 200)
            self.assertEqual(order["id"], SALE["key"])
            checkout.assert_not_called()
        for i in range(5):
            store.reserve(str(i) * 32, "0x" + str(i) * 64, 0, True)
        self.assertEqual(self.send("/api/sale", h, {**SALE, "key": "f" * 32})[0], 409)

    def test_sale_rate_limit(self):
        for _ in range(4):
            self.server.allow("guest", True)
        with self.assertRaises(judges.Conflict):
            self.server.allow("guest", True)
        self.server.allow("someone-else", True)


if __name__ == "__main__":
    unittest.main()
