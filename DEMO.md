# Practice orders

[Open Market day](https://paidonce-fiber.netlify.app/app?demo=1) · [Live checkout](https://paidonce-fiber.netlify.app/app#lab) · [Back to PaidOnce](README.md)

The practice ledger contains three fictional shops. The invoices came from a private Fiber devnet. Some store entries are missing or duplicated on purpose. **Reset practice** clears only the changes you made to these examples in this browser.

## Three orders worth opening first

1. Search **PO-2046**. Vera’s payment is on hold. The receiving node reports `Received`. Wait for a final invoice state.
2. Open **PO-2045**. Arun has two settled invoices for one order. Check both hashes. The shop needs to investigate the extra payment.
3. Open **PO-2048**. Kemi paid 125 test CKB and has no credit. Choose **Record credit**, tick the confirmation box and select **Confirm credit**. Open the receipt.

Market day now has **12 orders to review**, down from 13. Total received stays at **6,422 test CKB**. Correcting the store’s record did not send a second payment.

## All 13 outcomes in Market day

| Order | Finding | Next step |
| --- | --- | --- |
| PO-2048 | Missing credit | Review the evidence and record one credit. |
| PO-2047 | Reconciled | Open the existing receipt. |
| PO-2046 | Payment held | Wait for the receiving node to settle or close the invoice. |
| PO-2045 | Multiple payments | Compare the two settled invoices with the buyer. |
| PO-2042 | Amount mismatch | Compare the amount paid with the amount due. |
| PO-2038 | Awaiting payment | Check the open invoice again before issuing another. |
| PO-2031 | Duplicate credit | Check why the shop recorded two credits. |
| PO-2027 | Another attempt is open | One invoice settled. The other can still settle. Check both. |
| PO-2023 | No settled payment | Check whether the closed attempts cover the full history. |
| PO-2021 | Unconfirmed credit | Investigate the store credit with no confirmed payment. |
| PO-2019 and PO-2018 | Reused payment hash | Find the order that originally owned the payment. |
| PO-2015 | Conflicting evidence | Check the sender report against the receiving node. |
| PO-2013 | Incomplete evidence | Recover the missing invoice record. |

## Starting totals

| Shop | Orders | Matched | Review | Pending | Settled invoices | Test CKB received |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Market day](examples/market.csv) | 48 | 32 | 13 | 3 | 42 | 6,422 |
| [Ticket sales](examples/ticket.csv) | 32 | 24 | 6 | 2 | 30 | 4,587 |
| [Print release](examples/edition.csv) | 16 | 10 | 5 | 1 | 13 | 1,600 |
| **Total** | **96** | **66** | **24** | **6** | **85** | **12,609** |

Six of the 24 review orders qualify for a credit. The [original observations](examples/observations.json) contain 105 distinct invoices. The exercise changes one sender report, repeats one payment hash across two orders and omits evidence from two others. The settled total agrees with the change in the receiving channel’s balance.

To create a fresh payment, go to [Test checkout](https://paidonce-fiber.netlify.app/app#lab). The practice ledger never submits a payment.
