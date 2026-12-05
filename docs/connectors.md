# Connectors

Each connector has a typed contract (zod validation), transforms input into a destination request, supports dry-run, and is exercised against a local test server/fixture in automated tests. The demo does not send real external messages or charges.

## WhatsApp (Cloud API) — `whatsapp`

Builds a template message payload for the WhatsApp Cloud API.

**Does not do:**

- Does not send real WhatsApp messages in demo.
- Does not manage WABA templates or approvals.
- Does not receive inbound messages.

## Pix — `pix`

Generates a static Pix BR Code (copy-paste) with CRC16 and a generated charge payload.

**Does not do:**

- Does not create real Pix charges at a PSP.
- Does not confirm payment or reconciliation.
- Static BR Code only (no dynamic Cob).

## Mercado Pago — `mercadopago`

Builds a preference payload and verifies `x-signature` webhooks (HMAC manifest).

**Does not do:**

- Does not create real charges in production.
- Does not handle OAuth or account onboarding.
- No payment confirmation UI.

## Stripe — `stripe`

Builds/verifies Stripe-style webhook signatures (`t=...,v1=...`) and routes known event types.

**Does not do:**

- Does not create charges or refunds.
- Does not manage Stripe products or customers.
- Signature verification is local; no Stripe API calls.

## Google Sheets — `googlesheets`

Builds a Sheets API append-row request body (`values`, `majorDimension=ROWS`).

**Does not do:**

- Does not create spreadsheets.
- Does not manage OAuth tokens.
- No formula evaluation beyond what Sheets does.

## n8n — `n8n`

Posts an event payload to an n8n webhook URL with optional shared header.

**Does not do:**

- Does not create or manage n8n workflows.
- Does not authenticate with n8n beyond an optional shared header.

## Email — `email`

Builds a MIME message and delivers via SMTP or log transport. Demo uses log transport.

**Does not do:**

- Does not send real email in demo (log transport only).
- No attachments.
- No templating engine.

## Bling — `bling`

Transforms an order event into a Bling order payload.

**Does not do:**

- Does not call real Bling in demo.
- Does not sync stock or invoices.
- No OAuth flow.
