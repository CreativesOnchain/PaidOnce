# What happens to a missed payment?

[Try the checkout](https://paidonce-fiber.netlify.app/app#lab) · [Read the recorded order](examples/hosted-checkout.json) · [Back to PaidOnce](README.md)

Order **PO-43EBA77E** is the one in the [walkthrough](https://paidonce-fiber.netlify.app/assets/checkout.mp4). Offset Press sells a numbered digital print for 125 test CKB. The buyer pays, the receiving node confirms the invoice and the shop rejects the delivery notice. The print remains locked.

## Follow this order

| Step | Fiber | Shop |
| --- | --- | --- |
| Create the order | The receiving node returns an open invoice. | Save the order and payment hash before sending any funds. |
| Pay | The buyer reports `Success`. The receiving node reports `Paid`. | Save the two observations and channel balances. |
| Miss the notification | The invoice stays paid. | The shop answers HTTP 503. No credit or download is issued. |
| Verify and credit | Look up the original hash on the receiving node. | Check the amount and other attempts, ask the operator to confirm, then commit one credit. |
| Deliver the late notice | No further payment is sent. | Recognize the same order and hash. Keep edition **63C708E45AAA**. |

### Where Fiber fits

The checkout calls `new_invoice` on the merchant’s node, then `send_payment` on the buyer’s node. It checks `get_payment` and `get_invoice` against the same hash. The channel balance from `list_channels` helps explain the transfer, but a balance alone cannot identify the buyer.

[The adapter](checkout.py) sends a signed HTTP notification to the test shop on loopback. This is where the demo injects the first delivery failure. Fiber settles the payment independently of that notification. See the [FNN 0.9.0 RPC reference](https://github.com/nervosnetwork/fiber/blob/v0.9.0/crates/fiber-lib/src/rpc/README.md).

### What prevents a duplicate?

The server checks the current order revision, the invoice and the existing credits again when the operator confirms. [SQLite](store.py) enforces one credit per order and one per payment hash within a network. The credit, audit entry and print edition commit together. A repeated checkout key reopens the original order.

For guests, the server saves a signed snapshot of each ledger in private object storage. A write based on a stale snapshot fails. In the [concurrent correction test](examples/hosted-proof.json), two operators submitted the same correction. One received HTTP 200 and the other received HTTP 409. Three later notifications produced the same file.

### What happens if the channel disappears?

A new development channel has no record of an old invoice. The app labels these orders **Check saved payment**. The stored record must include the correct network, hash, amount, settlement entry and confirmations from both nodes. Without that evidence the shop blocks the correction. The [archive tests](tests/test_archives.py) cover missing evidence and concurrent writes.

## Boundaries

The shop, customer and outage are part of the demonstration. The Fiber transfers use a private development network. The downloadable file is a numbered SVG. The receipt is a statement from the demo merchant. The project has no production merchant integration or custody of user funds.

AI tools assisted with research, implementation, testing and documentation. The linked records come from runs of the application.
