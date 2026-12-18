"""Cross-check the browser's credit decisions and the server's eligibility rule.

This is a finite model of supplied records. It does not issue any network calls.
"""

import json
import subprocess
import sys
from itertools import product
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from store import PRICE, STATES, Conflict, candidate


def matrix():
    grid = list(
        product(
            STATES,
            ("", "Success", "Failed", "Created", "Inflight"),
            (PRICE, str(int(PRICE) - 1), str(int(PRICE) + 1), ""),
            (True, False),
        )
    )

    def make(i):
        return [
            dict(
                state=s,
                sender=b,
                amount=a,
                hash=("0x" + i * 64 if known else ""),
                network="Fibd",
                fee="",
            )
            for s, b, a, known in grid
        ]

    left, right = make("1"), [None, *make("2")]
    allowed = []
    n = 0
    for first, second, credits in product(left, right, range(3)):
        order = dict(
            id="PO-1", due=PRICE, credits=credits, attempts=[first, second] if second else [first]
        )
        try:
            candidate(order)
            allowed.append(n)
        except Conflict:
            pass
        n += 1
    raw = subprocess.run(
        [
            "node",
            "--input-type=module",
            "-e",
            """
import fs from 'node:fs'
import {reconcile,markCredit} from './web/ledger.mjs'
const {left,right,due}=JSON.parse(fs.readFileSync(0,'utf8'))
const allowed=[],codes={}
let n=0
for(const a of left)for(const b of right)for(const credits of [0,1,2]){
 const o={id:'PO-1',due,credits,attempts:b?[a,b]:[a]}
 const batch={network:'Fibd',orders:[o],log:[]}
 const code=reconcile(batch).rows[0].code
 codes[code]=(codes[code]||0)+1
 if(code==='missing'){
  allowed.push(n)
  markCredit(batch,'PO-1','2026-12-17T00:00:00Z')
  if(o.credits!==1||reconcile(batch).rows[0].code!=='ok')throw Error('Postcondition failed')
 }
 n++
}
console.log(JSON.stringify({n,allowed,codes}))
""",
        ],
        cwd=ROOT,
        input=json.dumps(dict(left=left, right=right, due=PRICE)),
        text=True,
        capture_output=True,
        check=True,
        timeout=80,
    )
    client = json.loads(raw.stdout)
    assert client["n"] == n == 173520
    assert len(allowed) == 50
    assert set(client["allowed"]) == set(allowed), list(set(client["allowed"]) ^ set(allowed))[:20]
    return dict(
        combinations=n,
        eligible=len(allowed),
        blocked=n - len(allowed),
        disagreements=0,
        decisions=client["codes"],
        scope="One or two invoice attempts, 6 states, 5 sender reports, 4 amounts, hash present or missing and 0, 1 or 2 credits. All observations are synthetic. Cross-order overlap is tested separately.",
    )


if __name__ == "__main__":
    print(json.dumps(matrix(), indent=2))
