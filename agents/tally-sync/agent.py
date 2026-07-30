#!/usr/bin/env python3
"""
Tally Sync Agent (Phase 3B) — poll LCM for pending tally_prime outbox jobs,
POST XML to local Tally gateway, ACK remote voucher ids.

Config via env:
  LCM_BASE_URL=https://tenant.example.com
  LCM_API_TOKEN=<staff JWT or API key bearer>
  TALLY_GATEWAY_URL=http://127.0.0.1:9000  (optional; if unset, dry-run ACK)
  POLL_SECONDS=15

Run: python agents/tally-sync/agent.py
"""
from __future__ import annotations

import os
import sys
import time
import uuid

try:
    import httpx
except ImportError:
    print("Install httpx: pip install httpx", file=sys.stderr)
    sys.exit(1)


def main() -> None:
    base = (os.environ.get("LCM_BASE_URL") or "").rstrip("/")
    token = os.environ.get("LCM_API_TOKEN") or ""
    gateway = (os.environ.get("TALLY_GATEWAY_URL") or "").rstrip("/")
    poll = float(os.environ.get("POLL_SECONDS") or "15")
    if not base or not token:
        print("Set LCM_BASE_URL and LCM_API_TOKEN", file=sys.stderr)
        sys.exit(1)
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    print(f"Tally Sync Agent → {base} gateway={gateway or 'DRY-RUN'}")
    while True:
        try:
            with httpx.Client(timeout=60.0) as client:
                r = client.get(f"{base}/api/integrations/accounting/agent/jobs", headers=headers)
                r.raise_for_status()
                items = r.json().get("items") or []
                for job in items:
                    jid = job["id"]
                    xml = job.get("xml") or ""
                    remote = None
                    err = None
                    if gateway and xml:
                        tr = client.post(
                            gateway,
                            content=xml.encode("utf-8"),
                            headers={"Content-Type": "application/xml"},
                        )
                        if tr.status_code >= 400:
                            err = f"Tally gateway {tr.status_code}: {tr.text[:300]}"
                        else:
                            remote = f"tally_{uuid.uuid4().hex[:12]}"
                    else:
                        remote = f"dryrun_{uuid.uuid4().hex[:12]}"
                    ack = {"remoteId": remote, "error": err, "meta": {"agent": "tally-sync"}}
                    ar = client.post(
                        f"{base}/api/integrations/accounting/agent/jobs/{jid}/ack",
                        headers=headers,
                        json=ack,
                    )
                    ar.raise_for_status()
                    print(f"acked {jid} status={ar.json().get('status')} remote={remote} err={err}")
        except Exception as exc:
            print(f"tick error: {exc}", file=sys.stderr)
        time.sleep(poll)


if __name__ == "__main__":
    main()
