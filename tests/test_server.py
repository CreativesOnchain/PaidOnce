import http.client
import json
import sys
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fiber
import serve

HASH = "0x" + "7" * 64


def response(changes=None):
    inv = dict(
        currency="Fibd",
        amount="0x5",
        data=dict(payment_hash=HASH, attrs=[{"Description": "order"}]),
    )
    inv.update(changes or {})
    return {"invoice": inv, "invoice_address": "redacted", "status": "Paid", "private": "no"}


class Receiver(unittest.TestCase):
    def test_allowlist(self):
        with patch.object(fiber, "rpc", return_value=response()) as mock:
            result = fiber.lookup(1234, HASH)
            self.assertEqual(result["amount"], "5")
            self.assertEqual(set(result), {"amount", "hash", "state", "network", "checked"})
            mock.assert_called_once_with(1234, "get_invoice", {"payment_hash": HASH})

    def test_wrong_network_hash_and_asset(self):
        for fields in [
            dict(currency="Fibt"),
            dict(data=dict(payment_hash="other", attrs=[])),
            dict(data=dict(payment_hash=HASH, attrs=[{"UdtScript": {}}])),
            dict(amount="0x0"),
        ]:
            with patch.object(fiber, "rpc", return_value=response(fields)):
                with self.assertRaises(ValueError):
                    fiber.lookup(1234, HASH)


class LocalServer(unittest.TestCase):
    def setUp(self):
        self.server = serve.ThreadingHTTPServer(("127.0.0.1", 0), serve.Handler)
        self.server.opts = SimpleNamespace(node_port=1234, network="Fibd")
        self.server.lab = "disabled"
        self.port = self.server.server_port
        self.headers = {
            "Origin": "http://127.0.0.1:" + str(self.port),
            "X-PaidOnce": serve.SESSION,
            "Content-Type": "application/json",
        }
        self.worker = threading.Thread(
            target=self.server.serve_forever, kwargs=dict(poll_interval=0.02), daemon=True
        )
        self.worker.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.worker.join()

    def call(self, path, body=None, extra=None):
        client = http.client.HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            client.request(
                "GET" if body is None else "POST",
                path,
                None if body is None else json.dumps(body),
                dict(self.headers, **(extra or {})),
            )
            r = client.getresponse()
            return r.status, r.read()
        finally:
            client.close()

    def test_serve_web_only(self):
        self.assertEqual(self.call("/")[0], 200)
        for path in [
            "/serve.py",
            "/../serve.py",
            "/assets/../../serve.py",
            "/%2E%2E/devnet.py",
            "/.git/config",
        ]:
            self.assertEqual(self.call(path)[0], 404)

    def test_no_external_or_untrusted_post(self):
        self.assertEqual(self.call("/api/config", extra={"Host": "unrelated.test"})[0], 403)
        self.assertEqual(
            self.call("/api/evidence", {}, dict(Origin="https://external.test"))[0], 403
        )
        self.assertEqual(self.call("/api/evidence", {}, {"X-PaidOnce": "wrong"})[0], 403)

    def test_reader_cannot_send_or_redirect(self):
        with patch.object(fiber, "rpc", return_value=response()) as mock:
            self.assertEqual(self.call("/api/sale", {})[0], 404)
            params = dict(
                source="import", network="Fibd", hashes=[HASH], method="send_payment", port=1235
            )
            status, body = self.call("/api/evidence", params)
            self.assertEqual(status, 200)
            self.assertNotIn(b"private", body)
            mock.assert_called_once_with(1234, "get_invoice", {"payment_hash": HASH})

    def test_invalid_input_never_reaches_node(self):
        with patch.object(fiber, "rpc") as mock:
            for network, hashes in [
                ("Fibb", [HASH]),
                ("Fibd", ["broken"]),
                ("Fibd", []),
                ("Fibd", [HASH] * 81),
            ]:
                self.assertEqual(
                    self.call(
                        "/api/evidence", dict(source="import", network=network, hashes=hashes)
                    )[0],
                    409,
                )
            mock.assert_not_called()


if __name__ == "__main__":
    unittest.main()
