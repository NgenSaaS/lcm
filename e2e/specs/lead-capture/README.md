# Lead auto-capture — Playwright journeys and demo videos

`lead-capture-demo.spec.js` runs the whole multichannel lead-capture flow end to end, against the
real CRM API and the real `lead-ingest` service. It doubles as a product demo: each chapter is
recorded as its own video at presentation speed, with a visible cursor, highlight rings, chapter
title cards, captions, and a mock phone / mail card that shows each client message as it arrives.

| # | Chapter | What it proves |
|---|---------|----------------|
| 01 | Connect your sales channels | A sales member registers an e-mail address and a WhatsApp number; each is verified by sending a one-time code to it, then shows **Monitoring**. |
| 02 | Register the client contacts | Client contact e-mail / WhatsApp are added on the client record; only these senders can create drafts. |
| 03 | E-mail enquiry becomes a reviewed enquiry | An RFQ e-mail becomes a draft with route, containers, weight, Incoterms and per-field confidence; the reviewer adds ports, approves, and opens the new enquiry. |
| 04 | WhatsApp enquiry | A one-line WhatsApp air-freight request becomes a draft and is approved. |
| 05 | SMS with details missing | An incomplete SMS lands in **Missing details**; the reviewer records a note and parks it in **Needs clarification**. Nothing is guessed. |
| 06 | Same enquiry sent twice | The re-sent e-mail is flagged as a duplicate of the approved draft and rejected — still one enquiry. |
| 07 | Follow-up lands on the right enquiry | A reply in the same thread is linked to the existing enquiry, raises a notification, and creates no draft. |
| 08 | Strangers and tricks are kept out | A message from an unknown sender is ignored; a message containing instructions to the AI is capped at low confidence and rejected by a person. |
| 09 | Managers stay in control | Admin sees the team inbox and creates a rule-based auto-approval policy, saved **switched off**; the demo policy is deleted afterwards. |

Every chapter also asserts the outcome through the API (draft status, counts, notifications), so a
green run is a real end-to-end test, not only a recording.

## What has to be running

1. **CRM API** (`crm-api`) with migrations applied and the demo tenants seeded (`lcm-seed`).
2. **lead-ingest** with the same `INTERNAL_API_SECRET` as the API, `CRM_INTERNAL_URL` pointing at
   it and, for repeatable demos, `LLM_PROVIDER=fake` (deterministic, offline, free). With
   `claude` or `openai` the flow is the same, but wording-dependent checks may vary.
3. **Web app in API mode** — locally:
   `VITE_USE_BACKEND_API=true VITE_API_BASE_URL= VITE_DEV_TENANT_SLUG=alpha npx vite --port 5173`

The suite talks to lead-ingest's provider webhooks directly (the same requests Brevo and Exotel
send), so no real mailbox, WhatsApp or SMS account is needed.

## Run it

```bash
E2E_BASE_URL=http://127.0.0.1:5173 \
E2E_TENANT_SLUG=alpha \
E2E_LEAD_INGEST_URL=http://127.0.0.1:8090 \
E2E_LEAD_INGEST_TOKEN=<LEAD_INGEST_WEBHOOK_TOKEN> \
npm run test:e2e:lead-capture
```

Windows PowerShell: set each variable with `$env:NAME = "value"` first, then run the npm script.

| Variable | Default | Purpose |
|----------|---------|---------|
| `E2E_BASE_URL` | — (required) | Web app. `/api` is called on the same origin unless `E2E_API_URL` is set. |
| `E2E_API_URL` | `E2E_BASE_URL` | CRM API origin when it is not served under the web app. |
| `E2E_LEAD_INGEST_URL` | `http://127.0.0.1:8090` | lead-ingest service. |
| `E2E_LEAD_INGEST_TOKEN` | empty | Its `LEAD_INGEST_WEBHOOK_TOKEN` (required whenever the service has one). |
| `E2E_TENANT_SLUG` | from the host | Tenant; sent as `X-Tenant-Slug` to local APIs. |
| `E2E_SALES_EMAIL` / `_PASSWORD`, `E2E_ADMIN_EMAIL` / `_PASSWORD` | demo seed users | Who signs in. |
| `E2E_DEMO_PACE` | `1` | `1` presentation speed (~12 min), `0.5` brisk, `0` no pauses (CI, ~2 min). |
| `E2E_DEMO_VIEWPORT` | `1600x900` | Browser and video size. |
| `E2E_LEAD_DEMO_TAG` | a new tag per run | Suffix that keeps addresses and phone numbers unique per run (duplicate detection is per sender and client). Set it **empty** for clean addresses when recording on a fresh tenant. |
| `E2E_REPORTS_DIR` | `D:/E2E-Reports` | Report root. |

Sign-ins: the API allows 5 per IP every 15 minutes. The suite signs in **once per role** (sales and
admin) and hands that session to the recorded browser, so one run uses 2.

## Output

- Videos: `<E2E_REPORTS_DIR>/lead-capture/videos/NN-<chapter>.webm` (one per chapter, also attached
  to the HTML report: `npm run test:e2e:lead-capture:report`).
- To share outside the browser (PowerPoint, WhatsApp, e-mail), convert to MP4:
  `ffmpeg -i 03-e-mail-enquiry-becomes-a-reviewed-enquiry.webm -c:v libx264 -pix_fmt yuv420p -crf 20 -preset veryfast out.mp4`

## Recording a clean prospect demo

1. Use a fresh demo tenant (or a freshly seeded local database), so the inbox holds only this story.
2. `E2E_LEAD_DEMO_TAG=` (empty) and `E2E_DEMO_PACE=1`.
3. Run once. Re-running on the same tenant within 72 hours flags the e-mails as duplicates of the
   first run — that is the product working; use a tag or a fresh tenant for another take.

## Files

- `e2e/helpers/leadCapture.js` — API harness: sign-in, channels, clients, contacts, provider webhooks, draft polling.
- `e2e/helpers/presenter.js` — on-screen cursor, highlight ring, captions, title cards, inbound-message card, paced typing.
