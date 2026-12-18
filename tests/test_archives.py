"""Exercise the same signed guest snapshots used by the cloud deployment, offline."""

import sys
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import cloud
from store import PRICE, Conflict, now

KEY = "b" * 32
SID = "c" * 32
HASH = "0x" + "1" * 64


def command(b, op="credit"):
    return dict(op=op, order=b["orders"][0]["id"], batch=b["id"], rev=b["rev"], confirmed=True)


class SnapshotTests(TestCase):
    def setUp(self):
        self.objects = {}

        def request(vault, method="GET", payload=None, extra=None):
            old = self.objects.get(vault.path)
            if method == "GET":
                return (200, *old) if old else (404, None, b'{"empty":true}')
            if (
                old
                and old[0] != extra.get("If-Match")
                or not old
                and extra.get("If-None-Match") != "*"
            ):
                return 412, None, b""
            tag = cloud.hashlib.sha256(payload).hexdigest()
            self.objects[vault.path] = (tag, payload)
            return 204, tag, b""

        for p in [
            patch.object(cloud.Vault, "request", request),
            patch.object(cloud, "SECRET", b"local-fixture"),
            patch.object(cloud, "EPOCH", "test-channel-1"),
        ]:
            p.start()
            self.addCleanup(p.stop)

    def order(self, settled=True):
        s = cloud.CloudStore(SID)
        s.reserve(KEY, HASH, 0, True)
        if settled:
            s.observe(
                KEY,
                dict(
                    hash=HASH,
                    amount=PRICE,
                    state="Paid",
                    sender="Success",
                    fee="0",
                    network="Fibd",
                    checked=now(),
                ),
                int(PRICE),
            )
            self.assertEqual(s.notify(KEY, HASH), 503)
        else:
            s.unavailable(KEY)
        return s

    def test_both_peer_confirmations_survive_archival(self):
        self.order()
        with (
            patch.object(cloud, "EPOCH", "test-channel-2"),
            patch.object(cloud.fiber, "lookup") as lookup,
        ):
            s = cloud.CloudStore(SID)
            b = s.workspace()["batches"][0]
            self.assertTrue(b["shop"]["archived"])
            verified = s.update(command(b, "check"), live=True)
            self.assertTrue(verified["log"][0]["archived"])
            issued = s.update(command(verified), live=True)
            lookup.assert_not_called()
            reopened = cloud.CloudStore(SID)
            reopened.notify(KEY, HASH)
            self.assertEqual(issued["shop"]["edition"], reopened.download(KEY)[2])
            self.assertEqual(sum(e["type"] == "credit" for e in reopened.read(KEY)["log"]), 1)

    def test_incomplete_archive_cannot_issue_a_credit(self):
        self.order(False)
        with patch.object(cloud, "EPOCH", "new"), patch.object(cloud.fiber, "lookup") as lookup:
            s = cloud.CloudStore(SID)
            b = s.read(KEY)
            for op in ["check", "credit"]:
                with self.assertRaises(Conflict):
                    s.update(command(b, op), live=True)
            lookup.assert_not_called()
            with self.assertRaises(Conflict):
                s.download(KEY)
            self.assertEqual(s.read(KEY)["orders"][0]["credits"], 0)

    def test_wrong_amount_missing_settlement_or_failed_sender_blocks_recovery(self):
        s = self.order()
        for defect in ["amount", "sender", "checked", "network", "log"]:
            b = s.read(KEY)
            if defect == "log":
                b["log"] = []
            else:
                b["orders"][0]["attempts"][0][defect] = ""
            with patch.object(cloud, "EPOCH", "new"), self.assertRaises(Conflict):
                cloud.CloudStore.verify(b, b["orders"], cloud.fiber.STORE)

    def test_competing_store_snapshot_cannot_overwrite_a_credit(self):
        self.order()
        with patch.object(cloud, "EPOCH", "next"):
            first = cloud.CloudStore(SID)
            second = cloud.CloudStore(SID)
            action = command(first.read(KEY))
            issued = first.update(action, live=True)
            with self.assertRaises(Conflict):
                second.update(action, live=True)
            current = cloud.CloudStore(SID)
            self.assertEqual(current.download(KEY)[2], issued["shop"]["edition"])
            self.assertEqual(current.read(KEY)["orders"][0]["credits"], 1)

    def test_guest_separation_and_corrupt_snapshot(self):
        original = self.order()
        path = original.vault.path
        tag, data = self.objects[path]
        other = cloud.Vault("d" * 32)
        self.objects[other.path] = (tag, data)
        with self.assertRaises(OSError):
            other.load()
        self.objects[path] = (tag, data[:-1] + bytes([data[-1] ^ 1]))
        with self.assertRaises(OSError):
            cloud.CloudStore(SID)

    def test_unavailable_storage_does_not_acknowledge_correction(self):
        self.order()
        with patch.object(cloud, "EPOCH", "next"):
            s = cloud.CloudStore(SID)
            with (
                patch.object(s.vault, "put", side_effect=OSError("temporary outage")),
                self.assertRaises(OSError),
            ):
                s.update(command(s.read(KEY)), live=True)
            self.assertEqual(s.read(KEY)["orders"][0]["credits"], 0)
            with self.assertRaises(Conflict):
                cloud.CloudStore(SID).download(KEY)
