# Revisão

## Números reais (medidos neste ambiente)

### Testes automatizados

- Vitest (root, `npm run test`): **48 passed**, 9 test files.
- Vitest (SDK TS, `packages/sdk-ts`): **3 passed**, 1 test file.
- Pytest (SDK Python, `packages/sdk-py`): **3 passed**.
- Playwright e2e: **2 passed** (flow + screens/axe).
- Typecheck (`npm run typecheck`): passou.
- Lint (`npm run lint`): passou.

Total: **56 testes** automatizados passando (54 Vitest/pytest + 2 Playwright).

### Throughput/latência local (medição real)

Medição local com servidor HTTP de destino em loopback (`127.0.0.1`), SQLite local, fila + entrega síncrona no mesmo processo (script temporário usando os módulos reais de fila/entrega):

- 200 mensagens enfileiradas: **30 ms**
- 200 entregas processadas: **223 ms**
- Throughput local: **896.9 entregas/s**
- Latência por entrega (handler loopback): **p50 = 1 ms, p95 = 1 ms**

Observação honesta: isso é um limite superior local de loopback, sem rede real, sem TLS, sem latência de destino externo e sem contenção entre múltiplos processos. Em produção, a latência real é dominada pelo destino e pela rede.

### Bundle web (build real)

`npm run build`:

- JS: `317.26 kB` (gzip `96.24 kB`)
- CSS: `48.53 kB` (gzip `20.10 kB`)

## Cobertura funcional verificada

- Assinatura Standard Webhooks: vetor oficial reproduzido, tolerância de timestamp, rotação de segredo, payload alterado e id repetido.
- Retry/backoff/jitter com relógio injetado.
- Idempotência: 50 envios simultâneos com mesma `Idempotency-Key` => 1 mensagem.
- Claim atômico: dois workers não entregam a mesma tentativa.
- Recuperação após queda (lease stale).
- SSRF: 127.0.0.1, 10/8, 172.16/12, 192.168/16, 169.254.169.254, IPv6 loopback/ULA, DNS que resolve para IP privado, redirect para IP privado (não seguido), DNS rebinding simulado.
- Desativação por 410 e por falhas consecutivas por 5 dias.
- Reentrega manual e recuperação por data.
- Limites: payload 256 KB, resposta truncada em 2 KB.
- Conectores (contrato/validação/execução): WhatsApp, Pix, Mercado Pago, Stripe, Google Sheets, n8n, email, Bling.
- API: auth, escopos, isolamento por organização (IDOR).
- E2E real contra servidor HTTP local que falha e depois aceita.
- UI: fluxo completo (criar endpoint, enviar evento, ver entrega/inspetor, retry com contagem, reentregar, sucesso) e recuperação de senha com usuário próprio.

## Limitações honestas

- Não há entrega por rede pública verificada neste ambiente; a medição é local.
- O worker roda no mesmo processo (sem Redis/fila externa). Escala horizontal exigiria coordenação adicional.
- O conector de e-mail usa transporte de log na demo; SMTP real depende de configuração.
- Pix gera BR Code estático (sem cobrança real/PSP/confirmação).
- WhatsApp/Stripe/Mercado Pago/Google Sheets/Bling são conectores com contrato e execução de fixture/teste local; não há chamadas reais a provedores na demo.
- Ordenação de entrega não é garantida (por design).
- O bundle web inclui fontes auto-hospedadas (Inter/JetBrains Mono), o que aumenta o tamanho total de assets.
