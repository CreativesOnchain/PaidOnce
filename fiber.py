"""Narrow local Fiber RPC adapters. Only the isolated simulator can send."""

import http.client
import json
import re
import secrets
import time
from datetime import datetime, timezone

PAYER, STORE = 32101, 32102
UNIT = 100_000_000


def rpc(port, method, args=None):
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=6)
    try:
        payload = {
            "id": 1,
            "jsonrpc": "2.0",
            "method": method,
            "params": [] if args is None else [args],
        }
        client.request("POST", "/", json.dumps(payload), {"Content-Type": "application/json"})
        result = json.loads(client.getresponse().read(1024 * 1024))
        if result.get("error"):
            raise ValueError(
                method
                + " failed. "
                + str(result["error"].get("message", "Node rejected request."))[:140]
            )
        return result["result"]
    finally:
        client.close()


def poll(fn, seconds=25):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        result = fn()
        if result:
            return result
        time.sleep(0.25)
    raise TimeoutError("The node did not report the expected state in time.")


def check_hash(h):
    if not isinstance(h, str) or not re.fullmatch("0x[a-f0-9]{64}", h):
        raise ValueError("Malformed payment hash.")
    return h


def lookup(port, h, network="Fibd"):
    data = rpc(port, "get_invoice", {"payment_hash": check_hash(h)})
    inv = data["invoice"]
    if inv["currency"] != network or inv["data"]["payment_hash"] != h:
        raise ValueError("Invoice network or hash mismatch.")
    if any("udt" in str(k).lower() for attr in inv["data"]["attrs"] for k in attr):
        raise ValueError("Only native CKB invoices are supported.")
    amount = int(inv["amount"], 16)
    if amount < 1:
        raise ValueError("Invoice amount is missing.")
    return dict(
        hash=h,
        amount=str(amount),
        state=data["status"],
        network=network,
        checked=datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )


def setup(peer_count=2, timeout=90):
    def ready():
        try:
            return len(rpc(PAYER, "list_peers")["peers"]) >= peer_count
        except (OSError, ValueError, http.client.HTTPException):
            return False

    poll(ready, timeout)
    merchant = rpc(STORE, "node_info")["pubkey"]

    def channels():
        return rpc(PAYER, "list_channels", {"pubkey": merchant})["channels"]

    if not channels():
        rpc(
            PAYER,
            "open_channel",
            dict(pubkey=merchant, funding_amount=hex(200000 * UNIT), public=True),
        )
    poll(
        lambda: any(x["state"]["state_name"] == "ChannelReady" for x in channels()),
        max(80, timeout),
    )
    time.sleep(2)


def create(amount, mode="paid"):
    params = dict(
        amount=hex(amount), currency="Fibd", description="PaidOnce checkout", expiry="0x15180"
    )
    if mode == "held":
        params["payment_hash"] = "0x" + secrets.token_hex(32)
    inv = rpc(STORE, "new_invoice", params)
    payhash = inv["invoice"]["data"]["payment_hash"]
    key = {"payment_hash": payhash}
    if mode == "cancelled":
        rpc(STORE, "cancel_invoice", key)
    if mode in ("paid", "held"):
        result = rpc(PAYER, "send_payment", dict(invoice=inv["invoice_address"]))
        if result["payment_hash"] != payhash:
            raise ValueError("Payment did not match the invoice.")

    def sample():
        current = lookup(STORE, payhash)
        sender = rpc(PAYER, "get_payment", key) if mode in ("paid", "held") else {}
        if (
            current["state"]
            != dict(paid="Paid", held="Received", cancelled="Cancelled", open="Open")[mode]
        ):
            return None
        if mode == "paid" and sender["status"] != "Success":
            if sender["status"] == "Failed":
                raise ValueError("Payment failed. Check devnet liquidity.")
            return None
        return dict(
            **current,
            sender=sender.get("status", ""),
            fee=str(int(sender["fee"], 16)) if "fee" in sender else "",
        )

    return poll(sample)
