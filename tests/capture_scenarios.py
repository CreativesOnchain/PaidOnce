"""Record three repeatable training batches using only the dedicated offckb test channel.

Run explicitly, never on app startup. All shop entries and customer names are fictional.
Keep original node observations separate from intentional defects in the shop's export.
"""

import argparse
import json
import sys
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from checkout import channel
from fiber import UNIT, create

FIRST = "Kemi Isaac Vera Arun Mae Jun Fola Leila Ellis Nia Joel Mina Dami Rosa Amir Niko Bianca Zuri Tobi Ana Tomas Enzo Aya Remi".split()
LAST = "Adebayo Ito Grant Shah Alves Baker Adeyemi Cruz Hall Jones Kim Costa Mensah Rai Chen Vidal Okoro Brooks Zhao Martin Bell Dubois Ng Vega".split()
CASES = [
    (
        "market",
        "Market day",
        48,
        {
            0: "missing",
            2: "held",
            3: "twice",
            6: "short",
            8: "retry",
            10: "wait",
            13: "missing",
            17: "over",
            21: "race",
            25: "closed",
            27: "unbacked",
            29: "shared",
            30: "shared",
            33: "conflict",
            35: "unknown",
            39: "wait",
            44: "retry",
            47: "missing",
        },
    ),
    (
        "ticket",
        "Ticket sales",
        32,
        {
            1: "twice",
            3: "missing",
            4: "race",
            6: "retry",
            8: "retry",
            10: "wait",
            13: "closed",
            14: "retry",
            19: "short",
            21: "held",
            26: "missing",
            30: "retry",
        },
    ),
    (
        "edition",
        "Print release",
        16,
        {
            0: "missing",
            2: "retry",
            5: "over",
            8: "closed",
            9: "unknown",
            10: "retry",
            12: "short",
            14: "wait",
        },
    ),
]


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def capture(folder):
    folder.mkdir(parents=True, exist_ok=True)
    initial = channel()  # Requires offckb-fnn-1 / offckb-fnn-2, native test CKB.
    batches, evidence, expected = [], [], {}
    for j, (key, name, count, variants) in enumerate(CASES):
        orders = []
        for i in range(count):
            case = variants.get(i, "ok")
            price = [125, 80, 240, 190, 120, 75, 64, 220, 145, 350, 45, 150][(i + 3 * j) % 12]
            if j == 2:
                price = 125
            if case == "shared" and variants.get(i - 1) == "shared":
                price = int(orders[-1]["due"]) // UNIT
            due = price * UNIT
            oid = "PO-" + str((j + 2) * 1000 + count - i)
            customer = (
                FIRST[(i + j * 5) % len(FIRST)] + " " + LAST[(i * 7 + i // 24 + j * 3) % len(LAST)]
            )
            attempts = []

            def issue(mode="paid", value=due, *, batch_id=key, order_id=oid):
                a = create(value, mode)
                evidence.append(dict(batch=batch_id, order=order_id, observation=deepcopy(a)))
                return a

            if case == "shared" and variants.get(i - 1) == "shared":
                attempts = deepcopy(orders[-1]["attempts"])
            elif case == "unknown":
                attempts = [
                    dict(
                        hash="",
                        state="Unknown",
                        amount="",
                        network="Fibd",
                        checked="",
                        sender="",
                        fee="",
                    )
                ]
            else:
                if case == "retry":
                    attempts.append(issue("cancelled"))
                if case == "twice":
                    attempts.append(issue())
                mode = {
                    "closed": "cancelled",
                    "held": "held",
                    "wait": "open",
                    "unbacked": "open",
                }.get(case, "paid")
                attempts.append(issue(mode, due - 25 * UNIT if case == "short" else due))
                if case == "race":
                    attempts.append(issue("open"))
                if case == "conflict":
                    attempts[0]["sender"] = "Failed"
            credits = 2 if case == "over" else int(case in ("ok", "retry", "twice", "unbacked"))
            orders.append(
                dict(id=oid, customer=customer, due=str(due), credits=credits, attempts=attempts)
            )
            expected[oid] = "ok" if case == "retry" else case
            if (i + 1) % 8 == 0:
                print(name, i + 1, flush=True)
        batches.append(
            dict(
                id=key,
                name=name,
                kind="simulation",
                network="Fibd",
                created=now(),
                orders=orders,
                log=[],
            )
        )
    final = channel()
    hashes = [r["observation"]["hash"] for r in evidence]
    assert len(hashes) == len(set(hashes))
    paid = [r["observation"] for r in evidence if r["observation"]["state"] == "Paid"]
    assert all(a["network"] == "Fibd" and a["sender"] == "Success" for a in paid)
    assert final - initial == sum(int(a["amount"]) for a in paid), (
        "Use an isolated channel with no other payments"
    )
    archive = dict(
        network="Fibd",
        created=now(),
        before=str(initial),
        after=str(final),
        note="Original private devnet observations. Fictional shop and customers. In the exercise one sender report is changed to Failed, two orders share a hash and two are missing all proof.",
        expected=expected,
        invoices=evidence,
    )
    for name, data in [("scenarios.json", batches), ("observations.json", archive)]:
        (folder / name).write_text(
            json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
        )
    print(
        len(expected),
        "orders,",
        len(hashes),
        "invoices,",
        len(paid),
        "settled, delta",
        (final - initial) // UNIT,
        "test CKB",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--use-isolated-devnet", action="store_true", required=True)
    capture(parser.parse_args().directory)
