"""Produce the two Render build settings from the versioned source files."""

import base64
import gzip
import hashlib
import io
import json
import sys
import tarfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from judges import ASSETS

buf = io.BytesIO()
with tarfile.open(fileobj=buf, mode="w") as tar:
    for item in (
        "cloud.py",
        "cloud_build.py",
        "serve.py",
        "judges.py",
        "fiber.py",
        "store.py",
        "print_art.py",
        "checkout.py",
        "web/sample.json",
        "web/index.html",
        "web/app.html",
    ):
        p = root / item
        if p.suffix == ".py":
            compile(p.read_bytes(), item, "exec")
        obj = tarfile.TarInfo(item)
        b = p.read_bytes()
        obj.size = len(b)
        tar.addfile(obj, io.BytesIO(b))
    manifest = {
        name: hashlib.sha256((root / "web" / name[1:]).read_bytes()).hexdigest()
        for name in sorted(ASSETS)
        if name != "/"
    }
    payload = json.dumps(manifest).encode()
    obj = tarfile.TarInfo("web_manifest.json")
    obj.size = len(payload)
    tar.addfile(obj, io.BytesIO(payload))
data = gzip.compress(buf.getvalue(), mtime=0)
print(
    json.dumps(
        dict(
            PAIDONCE_SOURCE=base64.b64encode(data).decode(),
            PAIDONCE_SHA=hashlib.sha256(data).hexdigest(),
        )
    )
)
