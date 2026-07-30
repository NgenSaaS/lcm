# Tally Sync Agent — support matrix

| Item | Supported (v1) |
|------|----------------|
| TallyPrime | 2.x / 3.x (XML Import Data vouchers) |
| Company mode | Exclusive recommended while importing |
| GST | Party GSTIN on LCM client; duty ledgers via mapping later |
| Auth to LCM | Staff Bearer JWT or API session cookie equivalent |
| Tally gateway | HTTP POST XML to local Tally (configure `TALLY_GATEWAY_URL`) |
| mTLS | Not required in v1 |

## Run

```bash
export LCM_BASE_URL=https://alpha.exphosted.com:8443
export LCM_API_TOKEN=...
export TALLY_GATEWAY_URL=http://127.0.0.1:9000
python agents/tally-sync/agent.py
```

Dry-run: omit `TALLY_GATEWAY_URL` — jobs ACK with `dryrun_*` remote ids.
