# PaidOnce

A buyer pays 125 CKB for a digital print. The payment settles on Nervos Fiber, but the shop misses the notification. The download stays locked.

PaidOnce lets the shop check the original invoice and give the buyer the print they paid for. The buyer pays once, even if the notification arrives again later.

**[Try the live checkout](https://paidonce-fiber.netlify.app/app#lab)** · [Watch the 95-second demo](https://paidonce-fiber.netlify.app/assets/checkout.mp4) · [Review 96 practice orders](https://paidonce-fiber.netlify.app/app?demo=1)

[![A paid Fiber invoice next to a failed delivery notification and zero store credits](docs/missed-payment.jpg)](https://paidonce-fiber.netlify.app/app#lab)

## Recover your first order

The demo supplies two Fiber nodes and test CKB on a private development network. You need a browser with cookies enabled. No wallet, sign-in or installation is required.

1. Open [Test checkout](https://paidonce-fiber.netlify.app/app#lab). Leave **Interrupt the payment notification** on and select **Pay 125 test CKB** once.
2. Look for **Paid**, **Failed · 503** and **0 credits**. The payment reached the shop. The shop deliberately rejected the first notification.
3. Select **Check payment**. PaidOnce looks up the invoice using the payment hash the shop saved before checkout.
4. Select **Credit order**, review the evidence, tick the box and select **Confirm credit**. Download your numbered print.
5. Reload the page and choose **Replay notification**. Check that the edition number stays the same and the store still shows **1 credit**.

A credit is the shop’s record that an order was paid. Recording one never transfers CKB. For comparison, turn the interruption off on a fresh checkout. The print unlocks automatically.

If you lose the page, return to **Checkout → Recent checkouts** in the same browser on the same site. A guest gets six checkouts and a seven-day session. If the channel is starting, the payment button will turn on automatically. You can [practice](https://paidonce-fiber.netlify.app/app?demo=1) while it connects.

## When should a shop credit an order?

A balance change tells the shop how much arrived. The invoice hash ties a payment to a specific order. PaidOnce compares the invoice amount and status with the order total, the other attempts and the credits already recorded.

| Try this in [Market day](https://paidonce-fiber.netlify.app/app?demo=1) | What happened | What to do |
| --- | --- | --- |
| **PO-2048** · Kemi | One paid invoice, no credit | Record a credit and check the receipt. |
| **PO-2046** · Vera | The receiving node says `Received` | Wait for settlement. |
| **PO-2045** · Arun | Two different invoices settled | Investigate both payments before acting. |
| **PO-2019** and **PO-2018** | Two orders share a hash | Find the original order. Neither can be credited here. |

The practice ledger pairs recorded devnet invoices with fictional store records. **Reset practice** restores the examples. [See all 13 outcomes](DEMO.md).

## Run locally

Use Python 3.11 or newer. The local sample uses the standard library and SQLite.

```sh
git clone https://github.com/CreativesOnchain/PaidOnce.git
cd PaidOnce
python -B serve.py
```

Open [localhost on port 8726](http://127.0.0.1:8726/) and choose **Open app**. Try order **PO-1084** in the 24-order sample. Stop the server with Ctrl+C. Use `python3` if that is your Python 3 command.

This command runs the ledger with recorded invoices. To send a new test payment, use the [hosted shop](https://paidonce-fiber.netlify.app/app#lab) or [start a local devnet](docs/local.md).

## Find your way around

| I want to… | Start here |
| --- | --- |
| Understand which part of checkout failed | [Payment flow and recovery rules](HACKATHON.md) |
| Check my own order export | [CSV format and read-only node setup](docs/csv.md) |
| Reproduce an order after a restart | [Tests and recorded results](docs/testing.md) |
| Follow a payment in the code | [Fiber calls](fiber.py) → [Checkout and delivery](checkout.py) → [Store transactions](store.py) |
| Inspect a decision in the browser | [Review rules](web/ledger.mjs) · [Checkout screen](web/shop.mjs) |
| Run the guest service or stop scheduled checks | [Hosting guide](hosting/README.md) |

**Scope.** The live demo updates the built-in Offset Press shop. Imported statements are separate working copies. A merchant must apply approved changes in their own store. PaidOnce cannot issue refunds or reconstruct a missing order-to-invoice link. All payments shown here use test funds.
