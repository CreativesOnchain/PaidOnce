# Check a merchant export

[Open the browser workspace](https://paidonce-fiber.netlify.app/app.html?offline=1) · [Sample CSV](../examples/store.csv) · [Corrected CSV](../examples/corrected.csv) · [Back to PaidOnce](../README.md)

Start with the sample or a redacted export. Choose **New batch**, select the CSV and review the preview. The hosted CSV workspace keeps your file in this browser. A local server stores imported orders and notes in its SQLite database.

## Prepare the file

Use one row per payment attempt. Repeat the order ID, customer, amount due and existing credit count when the buyer retries. Include cancelled and open attempts. Use one store and one network per workspace.

Save as UTF-8 CSV. The limit is 2 MB and 2,000 attempts. The six required columns can appear in any order.

| Header | Value |
| --- | --- |
| `order_id` | Stable, case-sensitive order reference, up to 48 characters. |
| `customer` | Name or alias, up to 80 characters. The cell may be empty. |
| `expected_ckb` | Positive order total with up to eight decimal places. Omit thousands separators. |
| `credit_count` | Number of credits already recorded, from 0 to 99999. |
| `payment_hash` | `0x` followed by 64 hexadecimal digits. A blank hash leaves the attempt unresolved. |
| `network` | `Fibd` for devnet, `Fibt` for testnet or `Fibb` for mainnet. |

Optional fields are `invoice_ckb`, `invoice_status`, `sender_status`, `fee_ckb` and `checked_utc`. For the timestamp, include a timezone, for example `2026-12-17T21:46:08Z`.

- Invoice states are `Paid`, `Received`, `Open`, `Cancelled`, `Expired` and `Unknown`.
- Sender states are `Success`, `Failed`, `Inflight` and `Created`. Leave the sender field blank when unavailable.
- The app needs an invoice amount and status to confirm a match. A CSV can be edited, so check the original source before applying any correction to a real shop.

## Look up hashes on a local receiving node

If your FNN node already accepts local RPC requests, point the reader at its port. This example uses the devnet receiving node on port 32102.

```sh
python -B serve.py --port 8727 --node-port 32102 --network Fibd --db ../paidonce-reader/orders.sqlite3
```

Use [the local reader](http://127.0.0.1:8727/app.html) to import the file. Choose **Check batch** or open an individual order and choose **Check node**. The reader calls `get_invoice` for the supplied hashes. It checks the returned network, currency, amount and hash. The reader cannot send a payment.

Keep RPC private. The adapter supports local HTTP on loopback. Keep existing TLS and authentication controls in place if your node requires them.

## Finish the review

Open **Review** to step through flagged orders. A second settled invoice, an active retry, a reused payment hash or a mismatch blocks a new credit. Export the corrected CSV and audit JSON. Verify the changes against your order system before applying them there. PaidOnce does not write to an outside shop.
