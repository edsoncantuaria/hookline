<a id="readme-top"></a>

<p align="center">
  <img src="docs/screenshots/hero.png" alt="Hookline panel: delivery timeline with the inspector open showing signed headers and a retry countdown" width="760">
</p>

<h1 align="center">Hookline</h1>

<p align="center">
  Signed webhook delivery, retries and connectors for developers and agencies.<br>
  <a href="#quickstart">Quickstart</a> · <a href="docs/webhooks.md">Webhook contract</a> · <a href="docs/connectors.md">Connectors</a> · <a href="SECURITY.md">Security</a>
</p>

<p align="center">
  <b>English</b> · <a href="README.pt-BR.md">Português</a> · <a href="README.es.md">Español</a>
</p>

> [!IMPORTANT]
> This is a demo-grade product: the connectors run against fixtures and local test servers, nothing is sent to WhatsApp, email or payment providers, and the repository contains no real keys or customer data. It is not an official partner of Meta, Stripe, Google, Mercado Pago or Bling.

<p align="center"><img src="docs/assets/preview.gif" alt="Sending an event, watching a failed delivery count down to a retry and replaying it to success" width="760"></p>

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

## Quickstart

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

Default local URL: `http://127.0.0.1:3000`. The seed creates a demo organization; credentials live only in the seed file.

## Run as a demo (Docker)

Production image, port 3000, SQLite in a volume at `/data`:

```sh
docker build -t edsondev-demo-hookline .
docker run -d --name edsondev-demo-hookline -p 3000:3000 \
  -e HOOKLINE_BASE_URL=https://hookline.edsondev.com.br -e HOOKLINE_TRUST_PROXY=1 \
  -e DEMO_RESET_HOURS=6 -m 192m -v hookline_data:/data edsondev-demo-hookline
```

On the first boot the entrypoint generates a random session secret persisted in the volume
(`/data/session_secret.txt`, never committed), serves on `0.0.0.0:3000`, runs the existing seed (`HOOKLINE_SEED=1`)
and keeps e-mail in `log` mode. Every `DEMO_RESET_HOURS` hours (default 6; `0` disables it) the app process restarts
with a fresh database (`HOOKLINE_RESET_DB=1`); the container stays up. `HOOKLINE_TRUST_PROXY=1` makes the rate limits
use the client IP from `X-Forwarded-For` behind a reverse proxy. Health check: `GET /api/health`.

## What it validates

- **Signature**: reproduces the official Standard Webhooks test vector (secret, id, timestamp, payload and the expected `v1,` signature), rejects altered payloads, altered ids and timestamps outside the 5-minute tolerance, and accepts two valid secrets during rotation (`tests/signature-vectors.test.ts`, SDK tests in both languages).
- **Delivery**: retry with jitter on an injected clock, 410 disables the endpoint, a 5-day failure streak disables it, no redirects, 2 KB response capture, payloads above 256 KB refused.
- **Concurrency**: 50 simultaneous sends with the same `Idempotency-Key` create one message; two workers never claim the same attempt; stale leases recover after a crash.
- **SSRF**: private, loopback, link-local and metadata addresses (IPv4 and IPv6), hostnames that resolve to private IPs and DNS-rebinding simulations are blocked at delivery time.
- **Connectors**: each connector validates its input schema and is executed against fixtures or a local HTTP server; the registry test fails if a connector is missing its contract.
- **Panel**: axe with `color-contrast` enabled on every screen in two themes and three widths, plus a computed-style contrast test for every button, link and badge, no horizontal page overflow, and the full flow from creating an endpoint to a replayed delivery.
- **Landing page**: reduced-motion support, real counters, internal links and Open Graph metadata checked in `e2e/landing.spec.ts`.

## How to test

```bash
npm run check      # lint, typecheck, format check, unit tests, OpenAPI check (same as CI)
npm run e2e        # Playwright + axe against the built app
npm run screenshots   # regenerates docs/screenshots, hero and preview.gif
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
