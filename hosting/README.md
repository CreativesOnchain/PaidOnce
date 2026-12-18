# Running the hosted test shop

[PaidOnce](https://paidonce-fiber.netlify.app/) · [Checkout](https://paidonce-fiber.netlify.app/app#lab) · [Verification](../docs/testing.md) · [Back to the README](../README.md)

## What runs where

| Component | Responsibility |
| --- | --- |
| Netlify | Serves the pages, local fonts, walkthrough and practice records. [Routing rules](../netlify.toml) forward the health check and six shop routes to Render. |
| Render | Runs [the guest server](../cloud.py), two Fiber nodes and the private CKB development chain. Node RPC endpoints listen on loopback. |
| Storage gateway | Writes signed, compressed SQLite snapshots to a private R2 bucket. The [gateway](gateway.mjs) rejects stale writes and also serves the original frontend. |

Each browser gets a signed, HTTP-only cookie for seven days. A different browser or hostname has its own guest ledger. Reopen an existing order at the address that created it. The public demo allows six orders per guest and rate-limits new purchases. Keep personal information out of guest notes.

The browser’s practice records and CSV workspace stay separate from the server ledger. Changing a practice record does not modify a live test order.

## Keeping the channel available

A [Netlify scheduled function](../netlify/functions/check-fiber.mjs) requests the Render service’s `/healthz` endpoint every ten minutes. It runs on the published Netlify site, even when the presenter’s computer is off. It sends no cookies or payment data. A site-name check stops a copied deployment from polling this shop.

| Health response | Meaning |
| --- | --- |
| HTTP 200, `starting` | The web server is up. Wait for the two nodes to open their channel. |
| HTTP 200, `ready` | Checkout can accept a test payment. |
| HTTP 503, `offline` | A node stopped or the shop cannot confirm the channel. Persistent failures signal Render to restart the service. |

The browser enables payment only when the shop reports `ready`. For an independent check, open [the public status endpoint](https://paidonce-fiber.netlify.app/healthz). The Netlify function log shows each check. Render’s application log records the channel state for scheduled requests.

[Render Free](https://render.com/docs/free) can sleep after 15 minutes without inbound traffic. [Keeping a service active](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts) for a full 31-day month consumes 744 of the workspace’s 750 free hours. Another free web service shares this allowance. Netlify also meters deployments, requests and compute. Scheduled checks reduce idle starts. Delayed jobs, restarts, outages and exhausted allowances can still interrupt checkout.

**To stop the checks**, remove `netlify/functions/check-fiber.mjs` from the next production deploy and publish that deploy. Confirm that `check-fiber` no longer appears in the published functions. The browser will still ask the shop to start when a visitor opens the page. Removing the file in a local checkout alone has no effect on the running site.

## Updating this deployment

The current hosts use manual releases. A GitHub push runs the repository checks. It does not replace the live services.

1. Run the [test suite](../docs/testing.md). Verify the public files under `web/` and leave databases, node profiles and credentials outside the project.
2. For a change to web assets, update the gateway’s asset copy first. Its build uses [build.mjs](build.mjs), [gateway.mjs](gateway.mjs), `web/` and a deployment-specific hosting manifest. The manifest supplies the project ID and a private bucket binding called `BUCKET`.
3. For a Render update, run `python -B hosting/release.py` from the repository root. The script produces a compressed source archive and a SHA-256 digest. Update `PAIDONCE_SOURCE` and `PAIDONCE_SHA` together in the existing service, preserve the other settings and deploy. [cloud_build.py](../cloud_build.py) verifies the public assets and the pinned Linux releases of CKB 0.208.0, FNN 0.9.0 and offckb 0.5.1. This build uses Python 3.12. The service starts with `python -B -u paidonce/cloud.py`. Its [health check](https://render.com/docs/health-checks) is `/healthz`.
4. For Netlify, deploy the project with `netlify.toml`, `web/` and `netlify/functions/`. Only `web/` belongs in the public directory. Confirm the [schedule](https://docs.netlify.com/build/functions/scheduled-functions/) on the production deploy.
5. Test a missed notification and a normal checkout from separate browser sessions. Refresh and replay the original notice. Confirm that the same print still downloads.

## Configuration

The gateway needs `SHOP_ORIGIN`, `SHOP_KEY` and `STORE_KEY`. Render needs the same two independent server secrets, the gateway HTTPS origin in `PAIDONCE_SITE` and the exact Netlify hostname in `PAIDONCE_FRONTEND`. The public hostname on Render comes from `RENDER_EXTERNAL_HOSTNAME`.

Keep credentials in the hosting platforms’ secret settings. Changing the signing key affects access to existing guest snapshots. The repository contains no live credentials, guest databases or node profiles. For a standalone installation, follow the [local guide](../docs/local.md).
