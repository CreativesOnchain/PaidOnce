# Run PaidOnce on your computer

[Back to the README](../README.md) · [CSV imports](csv.md) · [Tests](testing.md)

## Start with the sample

Run these commands from the repository root with Python 3.11 or newer.

```sh
python -B serve.py
```

Open [PaidOnce](http://127.0.0.1:8726/app.html). Search for **PO-1084**, open the order and choose **Record credit**. After confirming, reload the page. The receipt and activity entry should still be there. Try **PO-1081** to see why two paid invoices require review.

The local server binds to loopback. It creates `../paidonce-store/store.sqlite3` beside the repository. All browsers on this computer using this server see the same database. Use a separate file for each store. Keep databases and node profiles outside the repository. To use a different port or database, run the following command.

```sh
python -B serve.py --port 8731 --db ../another-store/orders.sqlite3
```

Stop with Ctrl+C. Back up the database with the server stopped. The local server has no account system. Keep it on a trusted machine.

## Start an isolated Fiber checkout on Windows

The [public checkout](https://paidonce-fiber.netlify.app/app#lab) works without these tools. Use this setup to run the buyer, shop and CKB chain yourself. Use only disposable devnet funds.

The Windows launcher checks the exact binaries in [devnet.py](../devnet.py). Use Windows x64, Python 3.11 or newer and Node.js 24 with npm.

1. Stop the sample server. Open PowerShell at the repository root.
2. Install the pinned [offckb CLI](https://www.npmjs.com/package/@offckb/cli/v/0.5.1) in a sibling directory.

```powershell
npm install --prefix ../tools --save-exact @offckb/cli@0.5.1
```

3. Download the Windows x64 releases of [CKB 0.208.0](https://github.com/nervosnetwork/ckb/releases/tag/v0.208.0) and [FNN 0.9.0](https://github.com/nervosnetwork/fiber/releases/tag/v0.9.0). Extract the executables into the following layout.

```text
parent/
├── PaidOnce/
│   └── serve.py
└── tools/
    ├── ckb.exe
    ├── fnn.exe
    └── node_modules/@offckb/cli/
```

4. Start the lab from the directory that contains `serve.py`. Choose an empty directory for the new node profile.

```powershell
python -B serve.py --lab ../tools --profile ../paidonce-lab --db ../paidonce-store/lab.sqlite3
```

5. Wait for **Devnet checkout ready**. Open [the local test checkout](http://127.0.0.1:8726/app.html#lab). Follow the [recovery steps](../README.md#recover-your-first-order).

The launcher starts three local peers. The buyer uses port 32101 and the receiving node uses port 32102. The hosted demo runs only the two peers it needs.

## If something goes wrong

| Symptom | Check |
| --- | --- |
| Port in use | Change the HTTP port with `--port`. The lab itself needs ports 19444, 19445, 29444, 39444, 19261–19263 and 32101–32103. |
| Lab fails to start | Read `../paidonce-lab/launcher.log`. Check the tool paths, release hashes and profile directory. |
| Only recorded invoices appear | The default server uses sample records. Start with `--lab` for new payments or `--node-port` to check imported hashes. |
| Checkout closes before a response | Reopen **Batches** and check the existing order before starting another payment. |
| A credit is blocked | Review the original payment hash, amount and other attempts. [See example outcomes](../DEMO.md). |

To attach a second test server to an already running, dedicated offckb lab, use `--attach-lab` with its own port and database. Keep your normal wallet and any public network separate.
