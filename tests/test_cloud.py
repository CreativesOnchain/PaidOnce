"""Verify direct and gateway entry points without external traffic or credentials."""

import http.client
import json
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import cloud
from judges import GuestServer

PUBLIC = "paidonce-test.onrender.com"
SITE = "paidonce-test.example"
KEY = "temporary-test-credential"


class DirectSite(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        cfg = patch.multiple(cloud, ORIGIN=SITE, GATE=KEY)
        cfg.start()
        self.addCleanup(cfg.stop)
        s = GuestServer(0, Path(temp.name), PUBLIC, handler=cloud.CloudGuest)
        s.cloud = True
        s.status = lambda: "ready"
        self.s = s
        self.addCleanup(s.server_close)
        worker = threading.Thread(target=s.serve_forever, args=(0.025,), daemon=True)
        worker.start()
        self.addCleanup(s.shutdown)

    def request(self, path, headers=None, payload=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.s.server_port, timeout=4)
        try:
            conn.request(
                "GET" if payload is None else "POST",
                path,
                json.dumps(payload) if payload is not None else None,
                {"Host": PUBLIC, "Content-Type": "application/json", **(headers or {})},
            )
            resp = conn.getresponse()
            return resp.status, dict(resp.getheaders()), resp.read()
        finally:
            conn.close()

    def test_direct_site(self):
        for path in ["/", "/app.html", "/assets/wordmark.svg", "/app.mjs", "/assets/checkout.mp4"]:
            code, meta, body = self.request(path)
            self.assertEqual(code, 200)
            self.assertNotIn("Location", meta)
            self.assertNotIn(b"chatgpt.site", body)
            self.assertNotIn(b"trycloudflare.com", body)
            self.assertNotIn(b"dashboard.render.com", body)
        for path in ["/cloud.py", "/web_manifest.json", "/vault/ready", "/.env", "/api/evidence"]:
            self.assertIn(self.request(path)[0], (403, 404))

    def test_health_probes_distinguish_startup_from_failure(self):
        with patch.object(self.s, "workspace") as workspace:
            for status, expected in [("starting", 200), ("ready", 200), ("offline", 503)]:
                with self.subTest(status=status):
                    self.s.status = lambda state=status: state
                    code, headers, body = self.request("/healthz")
                    self.assertEqual(code, expected)
                    self.assertEqual(json.loads(body), {"status": status})
                    self.assertNotIn("Set-Cookie", headers)
                    self.assertEqual(headers["CDN-Cache-Control"], "no-store")
            workspace.assert_not_called()

    def test_fiber_probe_logs_only_the_public_status(self):
        with patch("builtins.print") as log:
            code, _, _ = self.request("/healthz", {"User-Agent": "PaidOnce-Readiness/1.0"})
            self.assertEqual(code, 200)
            log.assert_called_once_with("Scheduled Fiber check:", "ready", flush=True)

    def test_unavailable_checkout_does_not_touch_a_guest_ledger(self):
        with patch.object(self.s, "workspace") as workspace:
            for state in ("starting", "offline"):
                self.s.status = lambda value=state: value
                code, _, data = self.request("/api/sale", payload={"interrupt": True})
                self.assertEqual(code, 503)
                self.assertIn("Fiber", json.loads(data)["error"])
            workspace.assert_not_called()

    @patch.object(cloud, "FRONTEND", "demo.netlify.app")
    def test_static_frontend_exact_origin_and_no_shared_cache(self):
        code, h, body = self.request("/api/config")
        self.assertEqual(code, 200)
        self.assertEqual(h["Netlify-CDN-Cache-Control"], "no-store")
        self.assertIn("HttpOnly", h["Set-Cookie"])
        headers = {
            "Cookie": h["Set-Cookie"].split(";")[0],
            "X-PaidOnce": json.loads(body)["session"],
        }
        batch = json.loads(self.request("/api/workspace", headers)[2])["batches"][0]
        cmd = dict(
            op="note",
            batch="sample",
            rev=batch["rev"],
            order=batch["orders"][0]["id"],
            text="Follow up",
        )
        for origin in (
            "https://other.netlify.app",
            "https://demo.netlify.app.example",
            "http://demo.netlify.app",
            "null",
        ):
            self.assertEqual(self.request("/api/action", dict(headers, Origin=origin), cmd)[0], 403)
        headers["Origin"] = "https://demo.netlify.app"
        self.assertEqual(self.request("/api/action", dict(headers, Cookie=""), cmd)[0], 403)
        self.assertEqual(self.request("/api/action", headers, cmd)[0], 200)
        self.assertEqual(self.request("/api/action", headers, cmd)[0], 409)

    def test_explicit_hosts_and_trusted_gateway(self):
        for hdrs in [
            {"Host": "elsewhere.example"},
            {"X-Shop-Site": SITE},
            {"X-Shop-Key": KEY},
            {"X-Shop-Site": SITE, "X-Shop-Key": "invalid"},
        ]:
            self.assertEqual(self.request("/api/config", hdrs)[0], 403)
        for gateway in (True, False):
            headers = {"X-Shop-Site": SITE, "X-Shop-Key": KEY} if gateway else {}
            code, meta, body = self.request("/api/config", headers)
            self.assertEqual(code, 200)
            conf = json.loads(body)
            self.assertTrue(conf["cloud"] and conf["hosted"])
            headers["X-PaidOnce"] = conf["session"]
            headers["Cookie"] = meta["Set-Cookie"].split(";")[0]
            b = json.loads(self.request("/api/workspace", headers)[2])["batches"][0]
            cmd = dict(
                op="note",
                batch="sample",
                rev=b["rev"],
                order=b["orders"][0]["id"],
                text="Guest note",
            )
            headers["Origin"] = "https://" + (PUBLIC if gateway else SITE)
            self.assertEqual(self.request("/api/action", headers, cmd)[0], 403)
            headers["Origin"] = "https://" + (SITE if gateway else PUBLIC)
            self.assertEqual(self.request("/api/action", headers, cmd)[0], 200)
