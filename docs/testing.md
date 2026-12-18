# Verify a recovery

[Back to PaidOnce](../README.md) · [Local setup](local.md) · [Practice orders](../DEMO.md)

## Run the checks without a node

From the repository root, use Python 3.11 or newer and Node.js 24. These commands require no package installation, wallet or network access. Python starts temporary loopback servers.

```sh
python -B -m unittest discover -s tests
node --test tests/ledger.test.mjs tests/scenarios.test.mjs tests/monitor.test.mjs
python -B tests/decision_matrix.py
```

The [comparison](../examples/matrix.json) covers 173,520 combinations of invoice states, sender reports, amounts, missing hashes and existing credits. The browser and the server allowed the same 50 combinations. These are synthetic inputs. The [practice tests](../tests/scenarios.test.mjs) separately check each of the 96 fictional orders against the recorded invoices.

## Inspect an actual test run

| Record | What to check |
| --- | --- |
| [Checkout from the video](../examples/hosted-checkout.json) | Compare `atFailure` and `afterReplay`. The hash stays the same, credits change from zero to one, and the print gets an edition number. |
| [Interrupted browser request](../examples/hosted-proof.json) | The browser sent one payment request. Reopening the order used the existing hash. Two concurrent corrections returned 200 and 409. Three late notices left one credit. |
| [Local restart](../examples/restart-proof.json) | Three server processes use one database. The download starts locked. The final print stays byte-identical after replay. |

## Browser tests

Use Node.js 24 and npm. The following installs Playwright for local tests only. If Chromium is already installed, set `CHROME` to its executable path and skip the browser download.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/practice.cjs
```

Leave `PAIDONCE_URL` unset for the practice test above. It simulates a sleeping server, delayed startup, blocked cookies and recovery. It also opens all 13 findings, issues a practice receipt and resets the ledger.

### Exercise a disposable local store

In one terminal, start the server with a new database. The test edits the sample, imports a batch and removes the imported batch.

```sh
python -B serve.py --port 8738 --db ../test-paidonce/disposable.sqlite3
```

In a second PowerShell window, run the following from the repository root.

```powershell
$env:PAIDONCE_URL = 'http://127.0.0.1:8738/'
$env:PAIDONCE_TEST_DATABASE = 'yes'
node tests/browser.cjs
```

### Use the dedicated local devnet

[Start the lab](local.md) first. These commands use disposable test CKB. Run each separately.

```sh
python -B tests/run_browser.py
python -B tests/restart_demo.py --report ../restart-proof.json
```

The browser suite runs a test store and a read-only receiver on ports 8791 and 8792. The restart test uses port 8745. To record a fresh set of practice invoices, run `python -B tests/capture_scenarios.py --use-isolated-devnet ../local-recording` on a quiet, dedicated test channel. Concurrent payments change the channel balance and invalidate the comparison.

### Check a hosted demo you operate

```powershell
$env:PAIDONCE_URL = 'https://paidonce-fiber.netlify.app/'
node tests/practice.cjs
node tests/guests.cjs
node tests/resilience.cjs
```

The practice check makes no purchases. The guest suite creates two payments in separate desktop and mobile sessions. The resilience check deliberately drops a response and races two corrections on a third order. Each checkout transfers 125 test CKB.

To verify a planned server replacement, start `node tests/guest_restart.cjs` before the deploy. Wait for **PAID AND LOCKED**. After replacement, the script checks the original order, confirms one credit and replays the notice.

The optional `--idle` flag on `tests/resilience.cjs` adds a second order and a 16-minute pause. A [scheduled check](../hosting/README.md) or another visitor can keep the service awake. Inspect `archived` to see whether the channel actually changed. The historical idle measurement in the linked report predates the scheduled check.
