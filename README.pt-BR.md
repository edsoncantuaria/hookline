# Hookline

<p align="center"><a href="README.md">English</a> · <b>Português</b> · <a href="README.es.md">Español</a></p>

Entrega de webhooks e conectores para desenvolvedores e agências.

O Hookline recebe eventos da sua aplicação e entrega nos endpoints dos clientes com assinatura HMAC, retries com backoff, idempotência, log completo de entregas, inspeção de payload e reentrega manual. Inclui conectores de primeira classe (WhatsApp, Pix, Mercado Pago, Stripe, Google Sheets, n8n, e-mail, Bling) com contrato tipado e modo dry-run.

## O que é

- Serviço de entrega de webhooks com assinatura, fila de retry, DLQ visível e reentrega.
- API pública (`/v1`) com chaves Bearer e OpenAPI 3.1 (`/api/openapi.json`).
- Painel com linha do tempo, inspetor, endpoints, conectores, chaves, membros e ajustes.
- SDKs em TypeScript e Python para enviar eventos e verificar assinaturas.
- Página de oferta/demo.

## O que não é

- Não é chatbot nem caixa de atendimento.
- Não é construtor de fluxos embutido (n8n é um destino/conector).
- Não é checkout nem produto de cobrança.
- Não é PSP de Pix (Pix aqui é conector que gera payload BR Code estático).
- Não é parceria oficial nem integração certificada de Meta, Stripe, Google, Mercado Pago ou Bling.

A demo não envia WhatsApp real, e-mail real nem cobrança real. Sem dados de cliente nem chaves reais no repositório.

## Rodar

```bash
npm install
npm run dev
npm run dev:web
```

Build e start:

```bash
npm run build
npm run start
```

URL local padrão: `http://127.0.0.1:3000`

## Testes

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

## Licença

MIT — veja [LICENSE](LICENSE).

## O que valida

Vetor oficial do Standard Webhooks, retry com jitter em relógio injetado, 50 envios simultâneos com a mesma `Idempotency-Key` gerando uma mensagem, claim atômico sem entrega dupla, bloqueio de SSRF (IPs privados, IPv6, DNS que resolve para IP privado), axe com contraste ativo em todas as telas e teste de contraste por estilo calculado. Detalhes em [docs/revisao.md](docs/revisao.md).
