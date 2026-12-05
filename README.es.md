# Hookline

<p align="center"><a href="README.md">English</a> · <a href="README.pt-BR.md">Português</a> · <b>Español</b></p>

Entrega de webhooks y conectores para desarrolladores y agencias.

Hookline recibe eventos de tu aplicación y los entrega a los endpoints de tus clientes con firma HMAC, reintentos con backoff, idempotencia, registro completo de entregas, inspección de payload y reentrega manual. Incluye conectores de primera clase (WhatsApp, Pix, Mercado Pago, Stripe, Google Sheets, n8n, correo, Bling) con contrato tipado y modo dry-run.

## Qué es

- Servicio de entrega de webhooks con firma, cola de reintentos, DLQ visible y reentrega.
- API pública (`/v1`) con claves Bearer y OpenAPI 3.1 (`/api/openapi.json`).
- Panel con línea de tiempo, inspector, endpoints, conectores, claves, miembros y ajustes.
- SDKs en TypeScript y Python para enviar eventos y verificar firmas.
- Página de oferta/demo.

## Qué no es

- No es un chatbot ni una bandeja de soporte.
- No es un constructor de flujos embebido (n8n es un destino/conector).
- No es un checkout ni un producto de cobros.
- No es un PSP de Pix (Pix aquí es un conector que genera un payload BR Code estático).
- No es una asociación oficial ni una integración certificada de Meta, Stripe, Google, Mercado Pago o Bling.

La demo no envía WhatsApp real, correo real ni cobros reales. Sin datos reales de clientes ni claves reales en el repositorio.

## Ejecutar

```bash
npm install
npm run dev
npm run dev:web
```

Build y start:

```bash
npm run build
npm run start
```

URL local por defecto: `http://127.0.0.1:3000`

## Pruebas

```bash
npm run typecheck
npm run lint
npm run test
npm run e2e
```

## SDKs

- TypeScript: [`packages/sdk-ts`](packages/sdk-ts)
- Python: [`packages/sdk-py`](packages/sdk-py)

## Docs

- [docs/webhooks.md](docs/webhooks.md)
- [docs/connectors.md](docs/connectors.md)
- [docs/revisao.md](docs/revisao.md)
- [SECURITY.md](SECURITY.md)
- [LEGAL.md](LEGAL.md)

## Licencia

MIT — ver [LICENSE](LICENSE).

## Qué valida

Vector oficial de Standard Webhooks, reintentos con jitter con reloj inyectado, 50 envíos simultáneos con la misma `Idempotency-Key` generan un mensaje, reclamo atómico sin doble entrega, bloqueo de SSRF, axe con contraste activo en todas las pantallas y prueba de contraste por estilo calculado. Detalles en [docs/revisao.md](docs/revisao.md).
