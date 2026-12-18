import concurrent.futures
import http.client
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import checkout
import fiber
from store import PRICE, Conflict, Store, now

KEY = "7" * 32
H = "0x" + "8" * 64


def received(*args, **kwargs):
    return dict(hash=H, amount=PRICE, network="Fibd", state="Paid", checked=now())


def operation(b, op="credit", **kw):
    return dict(
        batch=b["id"], rev=b["rev"], order=b["orders"][0]["id"], op=op, confirmed=True, **kw
    )


class Ledger(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.file = Path(tmp.name) / "store.db"
        self.store = Store(self.file)
        self.check = patch.object(fiber, "lookup", side_effect=received)
        self.mock = self.check.start()
        self.addCleanup(self.check.stop)

    def sale(self, outage=True):
        self.store.reserve(KEY, H, 0, outage)
        self.store.observe(KEY, dict(**received(), sender="Success", fee="0"), int(PRICE))
        return self.store.read(KEY)

    def test_no_print_before_credit_or_on_failed_http_delivery(self):
        b = self.sale()
        with self.assertRaises(Conflict):
            self.store.download(KEY)
        c = checkout.Checkout(self.store)
        self.addCleanup(c.close)
        interrupted = c.deliver(KEY)
        self.assertEqual(interrupted["shop"]["delivery"], "failed")
        self.assertEqual(interrupted["orders"][0]["credits"], 0)
        with self.assertRaises(Conflict):
            self.store.download(KEY)
        with self.assertRaises(Conflict):
            c.deliver(KEY, True)
        with self.assertRaises(Conflict):
            self.store.update(operation(b), live=True)

    def test_bad_notification_signature_is_rejected(self):
        self.sale(False)
        c = checkout.Checkout(self.store)
        self.addCleanup(c.close)
        conn = http.client.HTTPConnection("127.0.0.1", c.shop.server_port)
        self.addCleanup(conn.close)
        conn.request("POST", "/invoice-paid", "{}", {"X-Shop-Signature": "untrusted"})
        self.assertEqual(conn.getresponse().status, 403)
        self.assertEqual(self.store.read(KEY)["shop"]["attempts"], 0)
        self.assertEqual(self.store.read(KEY)["orders"][0]["credits"], 0)

    def test_normal_delivery_and_late_replay(self):
        self.sale(False)
        self.assertEqual(self.store.notify(KEY, H), 200)
        self.assertEqual(self.store.notify(KEY, H), 200)
        b = self.store.read(KEY)
        self.assertEqual(b["shop"]["delivery"], "duplicate")
        self.assertEqual(b["orders"][0]["credits"], 1)
        self.assertEqual(sum(e["type"] == "credit" for e in b["log"]), 1)
        self.assertTrue(self.store.download(KEY)[2])

    def test_restart_and_sqlite_uniqueness(self):
        self.sale()
        self.assertEqual(self.store.notify(KEY, H), 503)
        s = Store(self.file)
        b = s.update(operation(s.read(KEY)), live=True)
        self.assertEqual(b["orders"][0]["credits"], 1)
        with self.assertRaises(Conflict):
            s.update(operation(b), live=True)
        after = Store(self.file)
        after.notify(KEY, H)
        self.assertEqual(after.download(KEY)[2], b["shop"]["edition"])
        self.assertEqual(len([e for e in after.read(KEY)["log"] if e["type"] == "credit"]), 1)

    def test_simultaneous_recovery_and_webhook(self):
        self.sale()
        self.store.notify(KEY, H)
        op = operation(self.store.read(KEY))

        def try_write(i):
            if i % 2:
                self.store.notify(KEY, H)
            else:
                try:
                    self.store.update(op, live=True)
                except Conflict:
                    pass

        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            list(pool.map(try_write, range(10)))
        b = self.store.read(KEY)
        self.assertEqual(b["orders"][0]["credits"], 1)
        self.assertEqual(sum(e["type"] == "credit" for e in b["log"]), 1)
        with self.store.transaction(False) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM credits").fetchone()[0], 1)

    def test_block_unpaid_wrong_amount_wrong_network_or_missing_node(self):
        b = self.sale()
        for changes in (
            {"state": "Received"},
            {"state": "Open"},
            {"amount": "123"},
            {"network": "Fibb"},
            {"hash": "0x" + "2" * 64},
        ):
            self.mock.side_effect = lambda *args, values=changes: {**received(), **values}
            with self.assertRaises(Conflict):
                self.store.update(operation(b), live=True)
        with self.assertRaises(Conflict):
            self.store.update(operation(b))
        with self.assertRaises(Conflict):
            self.store.notify(KEY, "0x" + "3" * 64)
        with self.assertRaises(Conflict):
            self.store.update(operation(b, "delete"))
        self.assertEqual(self.store.read(KEY), b)

    def test_reservation_before_send_and_timeout(self):
        c = checkout.Checkout(self.store)
        self.addCleanup(c.close)
        self.mock.side_effect = lambda *a: {**received(), "state": "Open"}

        def rpc(port, method, params):
            if method == "new_invoice":
                return {"invoice": {"data": {"payment_hash": H}}, "invoice_address": "fibd1test"}
            self.assertEqual(method, "send_payment")
            self.assertEqual(Store(self.file).read(KEY)["orders"][0]["attempts"][0]["hash"], H)
            raise TimeoutError("No response")

        with (
            patch.object(checkout, "channel", return_value=0),
            patch.object(fiber, "rpc", side_effect=rpc) as m,
        ):
            b = c.start(KEY, True)
            self.assertEqual(b["orders"][0]["credits"], 0)
            self.assertEqual(b["log"][0]["type"], "uncertain")
            self.assertEqual(c.start(KEY, True), b)
            self.assertEqual(m.call_count, 2)
        self.mock.side_effect = received
        recovered = self.store.update(operation(b), live=True)
        self.assertEqual(recovered["orders"][0]["credits"], 1)

    def test_import_cannot_spoof_live_data_or_get_print(self):
        a = dict(**received(), fee="", sender="")
        raw = dict(
            kind="lab",
            shop={"edition": "fake"},
            network="Fibd",
            name="My batch",
            orders=[dict(id="sample-other", customer="Mo", attempts=[a], due=PRICE, credits=0)],
        )
        b = self.store.update({"op": "import", "data": raw})
        self.assertNotIn("shop", b)
        self.assertEqual(b["kind"], "import")
        applied = self.store.update(operation(b))
        with self.assertRaises(Conflict):
            self.store.download(b["id"])
        self.store.update(operation(applied, "delete"))
        raw["orders"][0]["id"] = "different-id"
        other = self.store.update({"op": "import", "data": raw})
        with self.assertRaises(Conflict):
            self.store.update(operation(other))

    def test_notes_and_sample_recovery_across_store_connections(self):
        seed = self.store.read("sample")
        updated = self.store.update(operation(seed, "note", text="Called the store"))
        with self.assertRaises(Conflict):
            self.store.update(operation(seed))
        self.store.update(operation(updated))
        b = Store(self.file).read("sample")
        self.assertEqual(b["log"][1]["text"], "Called the store")
        self.assertEqual(b["orders"][0]["credits"], 1)
        self.store.update(operation(b, "delete"))
        self.assertEqual(self.store.read("sample")["orders"][0]["credits"], 0)


if __name__ == "__main__":
    unittest.main()
