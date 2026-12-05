# Hookline

Webhook delivery and connectors for developers and agencies.

Hookline receives events from your application and delivers them to customer endpoints with HMAC signatures, retries with backoff, idempotency, full delivery logs, payload inspection, and manual replay. It also includes first-class connectors (WhatsApp, Pix, Mercado Pago, Stripe, Google Sheets, n8n, email, Bling) with typed contracts and dry-run mode.

## What it is

- Webhook delivery service with signed requests, retry queue, dead-letter visibility, and replay.
- Public API (`/v1`) with Bearer keys and OpenAPI 3.1 (`/api/openapi.json`).
- Panel for timeline, inspector, endpoints, connectors, keys, members, and settings.
- TypeScript and Python SDKs for sending events and verifying signatures.
- Demo/offer page.

## What it is not

- Not a chatbot or support inbox.
- Not an embedded workflow builder (n8n is a connector target).
- Not a checkout or billing product.
- Not a Pix PSP (Pix is a connector that generates a static BR Code payload).
- Not an official partner/certified integration of Meta, Stripe, Google, Mercado Pago, or Bling.

The demo does not send real WhatsApp messages, real email, or real charges. No real customer data or real keys belong in this repository.

## Stack

- Node 24, TypeScript (strict), Fastify 5
- SQLite via `node:sqlite` (WAL, versioned SQL migrations)
- Zod, OpenAPI 3.1
- Delivery queue in SQLite table with in-process workers (atomic claim + lease, no Redis)
- React 19 + Vite + Tailwind 4
- Vitest, Playwright + axe-core

## Run

```bash
npm install
npm run dev      # server (tsx watch)
npm run dev:web  # vite dev server (proxies /api and /v1)
```

Build and start:

```bash
npm run build
npm run start
```

Default local URL: `http://127.0.0.1:3000`

## Tests

```bash
npm run typecheck
npm run lint
npm run test
npm run e2e
```

Python SDK tests:

```bash
cd packages/sdk-py
python3 -m venv .venv
.venv/bin/pip install pytest
.venv/bin/python -m pytest -q
```

## API (summary)

- `POST /v1/messages` (Idempotency-Key supported) — send event
- `GET /v1/messages`, `GET /v1/messages/:uid`, `GET /v1/messages/:uid/attempts`
- `GET/POST/PATCH/DELETE /v1/endpoints`
- `POST /v1/deliveries/:id/replay`
- `POST /v1/recover`
- `GET/POST /v1/applications`
- `GET /v1/connectors`

Auth: `Authorization: Bearer <api_key>`. Panel auth uses HttpOnly session cookie.

## Webhook signing

Hookline follows Standard Webhooks signing discipline:

- Headers: `webhook-id`, `webhook-timestamp`, `webhook-signature`
- Signature: `v1,<base64 HMAC-SHA256>` of `id.timestamp.payload`
- Secret format: `whsec_<base64>`
- Timestamp tolerance: 5 minutes
- Constant-time comparison

See [docs/webhooks.md](docs/webhooks.md).

## SDKs

- TypeScript: [`packages/sdk-ts`](packages/sdk-ts) — send events, verify signatures.
- Python: [`packages/sdk-py`](packages/sdk-py) — send events, verify signatures.

Examples:

```bash
npx tsx packages/sdk-ts/examples/verify.ts
PYTHONPATH=packages/sdk-py python3 packages/sdk-py/examples/verify.py
```

## Docs

- [docs/webhooks.md](docs/webhooks.md)
- [docs/connectors.md](docs/connectors.md)
- [docs/revisao.md](docs/revisao.md)
- [docs/progresso.md](docs/progresso.md)
- [SECURITY.md](SECURITY.md)
- [LEGAL.md](LEGAL.md)

## Screenshots

See [docs/screenshots](docs/screenshots/).

## License

MIT — see [LICENSE](LICENSE).
