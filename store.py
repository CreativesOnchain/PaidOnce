"""One local store per database. Only the server can issue a print or post a credit."""

import json
import re
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

import fiber

SAMPLE = Path(__file__).resolve().parent / "web" / "sample.json"
PRICE = str(125 * fiber.UNIT)
STATES = ("Paid", "Open", "Received", "Cancelled", "Expired", "Unknown")


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


class Conflict(ValueError):
    """Safe explanation to return directly to the user."""


def require(condition, reason="Check the supplied order details."):
    if not condition:
        raise Conflict(reason)


def label(value, limit, empty=False):
    require(isinstance(value, str) and (empty or value.strip()) and len(value) <= limit)
    require(not re.search(r"[\x00-\x1f\x7f\ud800-\udfff]", value))
    return value.strip()


def amount(v, zero=False):
    require(isinstance(v, str) and re.fullmatch(r"(0|[1-9][0-9]{0,19})", v) and (zero or v != "0"))
    return v


def imported(data):
    # Rebuild the accepted fields. A client cannot import a live sale, node
    # verification, pass, version counter, or pre-existing review history.
    network = data["network"]
    require(network in ("Fibd", "Fibt", "Fibb"))
    rows = data["orders"]
    require(isinstance(rows, list) and 1 <= len(rows) <= 2000)
    result = []
    order_ids = set()
    count = 0
    for row in rows:
        key = label(row["id"], 48)
        customer = label(row["customer"], 80, True)
        for text in (key, customer):
            require(not text or text[0] not in "=+@-＝＋－＠")
        require(key not in order_ids)
        order_ids.add(key)
        credits = row["credits"]
        require(type(credits) is int and 0 <= credits <= 99999)
        attempts = []
        hashes = set()
        for a in row["attempts"]:
            count += 1
            require(count <= 2000 and a["network"] == network)
            h = a["hash"]
            if h != "":
                fiber.check_hash(h)
                require(h not in hashes)
                hashes.add(h)
            require(
                a["state"] in STATES
                and a["sender"] in ("", "Success", "Failed", "Inflight", "Created")
            )
            checked = label(a["checked"], 48, True)
            if checked:
                require(datetime.fromisoformat(checked).tzinfo is not None)
            attempts.append(
                dict(
                    hash=h,
                    amount=amount(a["amount"]) if a["amount"] != "" else "",
                    fee=amount(a["fee"], True) if a["fee"] != "" else "",
                    network=network,
                    checked=checked,
                    state=a["state"],
                    sender=a["sender"],
                )
            )
        require(attempts)
        result.append(
            dict(
                id=key,
                customer=customer,
                credits=credits,
                due=amount(row["due"]),
                attempts=attempts,
            )
        )
    return dict(
        id=secrets.token_hex(12),
        kind="import",
        created=now(),
        name=label(data["name"], 52),
        network=network,
        orders=result,
        log=[],
    )


def event(batch, kind, order=None, **extra):
    batch["log"].insert(0, dict(type=kind, time=now(), order=order, **extra))


def find_order(b, oid):
    for order in b["orders"]:
        if order["id"] == oid:
            return order
    raise Conflict("This order is no longer available. Reopen the batch.")


def closed(a):
    return a["state"] in ("Cancelled", "Expired") and a["sender"] in ("", "Failed")


def candidate(order):
    msg = "The store needs one paid invoice for this exact amount and no outstanding retries."
    require(order["credits"] == 0, "This order already has a credit.")
    paid = [a for a in order["attempts"] if a["state"] == "Paid"]
    require(
        len(paid) == 1
        and paid[0]["amount"] == order["due"]
        and paid[0]["sender"] in ("", "Success"),
        msg,
    )
    for a in order["attempts"]:
        require(a["hash"] and a["amount"] and (a is paid[0] or closed(a)), msg)
    return paid[0]["hash"]


class Store:
    def __init__(self, path):
        self.path = Path(path).resolve()
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with self.transaction() as db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS batches(id TEXT PRIMARY KEY, body TEXT NOT NULL)"
            )
            db.execute("""CREATE TABLE IF NOT EXISTS credits(
                network TEXT NOT NULL, order_id TEXT NOT NULL, payment_hash TEXT NOT NULL,
                batch TEXT NOT NULL, amount TEXT NOT NULL, source TEXT NOT NULL, posted TEXT NOT NULL,
                edition TEXT UNIQUE, PRIMARY KEY(network,order_id), UNIQUE(network,payment_hash))""")
            if db.execute("SELECT 1 FROM batches WHERE id='sample'").fetchone() is None:
                self.save(db, self.seed())

    @staticmethod
    def seed():
        return json.loads(SAMPLE.read_text(encoding="utf-8"))

    @contextmanager
    def transaction(self, write=True):
        db = sqlite3.connect(self.path, timeout=12)
        try:
            db.execute("PRAGMA synchronous=FULL")
            db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    @staticmethod
    def save(db, b):
        b["rev"] = secrets.token_hex(10)
        db.execute(
            "INSERT INTO batches VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
            (b["id"], json.dumps(b, separators=(",", ":"))),
        )

    @staticmethod
    def fetch(db, key, rev=None):
        record = db.execute("SELECT body FROM batches WHERE id=?", (key,)).fetchone()
        require(record, "Batch not found. Refresh the dashboard.")
        b = json.loads(record[0])
        require(
            rev is None or b["rev"] == rev,
            "The store changed while you were reviewing. Open the latest order and check it again.",
        )
        return b

    def read(self, key):
        with self.transaction(False) as db:
            return self.fetch(db, key)

    def workspace(self):
        with self.transaction(False) as db:
            return dict(
                batches=[
                    json.loads(r[0])
                    for r in db.execute("SELECT body FROM batches ORDER BY rowid DESC")
                ]
            )

    def reserve(self, key, h, before, interrupt):
        # The order + payment hash commit BEFORE the payer is allowed to send.
        with self.transaction() as db:
            require(
                not db.execute("SELECT 1 FROM batches WHERE id=?", (key,)).fetchone(),
                "Checkout already started.",
            )
            oid = "PO-" + key[:8].upper()
            a = dict(
                hash=h, amount=PRICE, network="Fibd", state="Open", sender="", fee="", checked=now()
            )
            o = dict(id=oid, customer="Nova Reed", due=PRICE, credits=0, attempts=[a])
            b = dict(
                id=key,
                kind="lab",
                name="Print " + oid[3:],
                network="Fibd",
                created=now(),
                orders=[o],
                log=[],
                balances=dict(before=str(before), after=""),
                shop=dict(
                    interrupt=interrupt,
                    delivery="waiting",
                    attempts=0,
                    edition=None,
                    product="Tidal Study",
                ),
            )
            event(
                b,
                "opened",
                oid,
                text="The shop saved the order and its Fiber invoice before payment.",
            )
            self.save(db, b)
            return b

    def observe(self, key, receipt, after):
        with self.transaction() as db:
            b = self.fetch(db, key)
            o = b["orders"][0]
            require(o["attempts"][0]["hash"] == receipt["hash"] and receipt["network"] == "Fibd")
            require(
                receipt["amount"] == o["due"]
                and receipt["state"] == "Paid"
                and receipt["sender"] == "Success"
            )
            o["attempts"] = [receipt]
            b["balances"]["after"] = str(after)
            event(
                b,
                "settled",
                o["id"],
                text="The buyer sent 125 test CKB. The receiving node marked this invoice Paid.",
            )
            self.save(db, b)

    def unavailable(self, key):
        with self.transaction() as db:
            b = self.fetch(db, key)
            event(
                b,
                "uncertain",
                b["orders"][0]["id"],
                text="Checkout stopped before confirmation. Check this invoice before taking any action.",
            )
            self.save(db, b)

    @staticmethod
    def verify(b, orders, port):
        for o in orders:
            before = o["attempts"]
            after = []
            for a in before:
                fresh = fiber.lookup(port, a["hash"], b["network"])
                require(
                    fresh["state"] in STATES
                    and fresh["hash"] == a["hash"]
                    and fresh["network"] == b["network"]
                )
                after.append({**a, **fresh})
            o["attempts"] = after
            event(b, "lookup", o["id"], before=before, after=after)

    def post(self, db, b, o, source):
        h = candidate(o)
        hashes = {a["hash"] for a in o["attempts"]}
        msg = "Another order or batch also uses this payment. Compare the records before posting a credit."
        for (record,) in db.execute("SELECT body FROM batches"):
            other = json.loads(record)
            if b["network"] != other["network"]:
                continue
            for x in other["orders"]:
                if x["id"] != o["id"]:
                    require(not any(a["hash"] in hashes for a in x["attempts"]), msg)
                elif b["id"] != other["id"]:
                    require(
                        not x["credits"]
                        and x["due"] == o["due"]
                        and x["customer"] == o["customer"]
                        and all(a["hash"] in hashes or closed(a) for a in x["attempts"]),
                        msg,
                    )
                    require(
                        not (b["kind"] == "import" and other["kind"] == "lab"),
                        "Open the original live order to issue this print.",
                    )
        edition = secrets.token_hex(6).upper() if b["kind"] == "lab" else None
        if b["kind"] != "sample":
            try:
                db.execute(
                    "INSERT INTO credits VALUES (?,?,?,?,?,?,?,?)",
                    (b["network"], o["id"], h, b["id"], o["due"], source, now(), edition),
                )
            except sqlite3.IntegrityError as error:
                raise Conflict(
                    "A credit already exists for this order or payment in the store ledger."
                ) from error
        if edition:
            b["shop"]["edition"] = edition
        o["credits"] = 1
        event(
            b,
            "credit",
            o["id"],
            hash=h,
            amount=o["due"],
            source=source,
            edition=edition,
            **{"from": 0, "to": 1},
        )

    def notify(self, key, h):
        """Merchant callback endpoint. Fault injection here produces a real 503."""
        with self.transaction() as db:
            b = self.fetch(db, key)
            o = b["orders"][0]
            require(b["kind"] == "lab" and o["attempts"][0]["hash"] == h)
            shop = b["shop"]
            shop["attempts"] += 1
            if shop["interrupt"] and shop["attempts"] == 1:
                shop["delivery"] = "failed"
                event(
                    b,
                    "failed",
                    o["id"],
                    text="HTTP 503. The shop rejected the first payment notification during the test outage.",
                )
                status = 503
            elif o["credits"]:
                shop["delivery"] = "duplicate"
                event(
                    b,
                    "duplicate",
                    o["id"],
                    text="HTTP 200. This order already had a print. The shop kept the same edition.",
                )
                status = 200
            else:
                self.verify(b, [o], fiber.STORE)
                self.post(db, b, o, "notification")
                shop["delivery"] = "delivered"
                event(
                    b,
                    "delivered",
                    o["id"],
                    text="HTTP 200. The shop accepted the notification and issued the print.",
                )
                status = 200
            self.save(db, b)
            return status

    def download(self, key):
        with self.transaction(False) as db:
            r = db.execute(
                "SELECT order_id,payment_hash,edition FROM credits WHERE batch=? AND edition IS NOT NULL",
                (key,),
            ).fetchone()
            require(r, "This print is locked until the shop records the payment.")
            return r

    def update(self, d, reader=None, network="Fibd", live=False):
        op = d["op"]
        if op == "import":
            b = imported(d["data"])
            with self.transaction() as db:
                self.save(db, b)
            return b
        require(isinstance(d.get("rev"), str), "Refresh the order before saving.")
        b = self.read(d["batch"])
        require(b["rev"] == d["rev"], "This batch has changed. Check the latest store record.")
        order = d.get("order")
        port = (
            fiber.STORE
            if b["kind"] == "lab" and live
            else reader
            if b["kind"] == "import" and network == b["network"]
            else None
        )
        if op in ("check", "credit"):
            o = find_order(b, order) if order else None
            if op == "credit":
                require(o and d.get("confirmed") is True, "Confirm the store record first.")
                require(
                    b["kind"] != "lab" or port,
                    "Reconnect the devnet before crediting a live order.",
                )
                require(
                    b["kind"] != "import" or not reader or port,
                    "This reader is on another network.",
                )
            else:
                require(port, "A receiving node is required for this check.")
            # Never accept invoice evidence from a write request. A second
            # revision check inside the transaction invalidates stale reads.
            if port:
                self.verify(b, [o] if o else b["orders"], port)
        with self.transaction() as db:
            self.fetch(db, b["id"], d["rev"])
            if op == "credit":
                self.post(db, b, o, "recovery" if port else "statement")
            elif op == "check":
                pass
            elif op == "note":
                find_order(b, order)
                text = d["text"]
                require(
                    isinstance(text, str)
                    and text.strip()
                    and len(text) <= 800
                    and not re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]", text)
                )
                event(b, "note", order, text=text.strip())
            elif op == "rename":
                name = label(d["text"], 52)
                event(b, "rename", text=b["name"] + " → " + name)
                b["name"] = name
            elif op == "export":
                event(b, "export", text=label(d["text"], 90))
            elif op == "delete" and b["kind"] == "sample":
                b = self.seed()
            elif op == "delete" and b["kind"] == "import":
                db.execute("DELETE FROM batches WHERE id=?", (b["id"],))
                return None
            else:
                raise Conflict("This action is unavailable for this batch.")
            self.save(db, b)
            return b
