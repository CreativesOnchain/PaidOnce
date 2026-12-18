"""Capture a new set of devnet invoice facts. Customer and ledger data are fictional."""

import json
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from fiber import PAYER, STORE, UNIT, create, lookup, rpc, setup

# amount due, count of credits in the simulated shop ledger, optional scenario
SALES = [
    ("Maya Chen", "1250", 0),
    ("Noah Williams", "860.50", 1),
    ("Amara Okafor", "2400", 0, "held"),
    ("Ethan Brooks", "675", 1, "twice"),
    ("Sofia Rossi", "3200", 1),
    ("Liam Carter", "1440", 1),
    ("Yuki Sato", "950.25", 0),
    ("Owen Clarke", "780", 1, "retry"),
    ("Chloe Park", "1800", 0, "open"),
    ("Daniel Reyes", "1100", 1),
    ("Ada Mensah", "550", 0, "short"),
    ("Rowan West", "4200", 1),
    ("Iris Santos", "500", 1),
    ("Jules Martin", "1650", 1),
    ("Freya Lind", "1120", 1),
    ("Zara Khan", "2840.75", 1),
    ("André Silva", "700", 1),
    ("Marcus Evans", "365", 1),
    ("Mia Patel", "1750", 1),
    ("Luca Bell", "225", 1),
    ("Tayo Bello", "3980", 1),
    ("Robin Tan", "640", 1),
    ("Emma Foster", "945", 1),
    ("Ravi Kumar", "1500", 1),
]


def capture():
    setup()
    orders = []
    for i, sale in enumerate(SALES):
        name, price, credits, *sc = sale
        scenario = sc[0] if sc else "paid"
        due = int(Decimal(price) * UNIT)
        attempts = []
        if scenario == "retry":
            attempts.append(create(due, "cancelled"))
        if scenario == "twice":
            attempts.append(create(due))
        value = due - 50 * UNIT if scenario == "short" else due
        attempts.append(create(value, scenario if scenario in ["held", "open"] else "paid"))
        print(i + 1, [x["state"] for x in attempts], flush=True)
        orders.append(
            dict(
                id="PO-" + str(1084 - i),
                customer=name,
                due=str(due),
                credits=credits,
                attempts=attempts,
            )
        )
    for order in orders:
        for a in order["attempts"]:
            a.update(lookup(STORE, a["hash"]))
            if a["sender"]:
                a["sender"] = rpc(PAYER, "get_payment", {"payment_hash": a["hash"]})["status"]
    report = dict(
        id="sample",
        name="Store checkout",
        kind="sample",
        created=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        network="Fibd",
        orders=orders,
        log=[],
    )
    dst = Path(__file__).parent / "web" / "sample.json"
    dst.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Saved", dst)


if __name__ == "__main__":
    capture()
