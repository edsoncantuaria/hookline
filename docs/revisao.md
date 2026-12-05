# Revisão

## Números reais (medidos neste ambiente)

### Testes automatizados

- Vitest (root, `npm run test`): **49 passed**, 10 test files.
- Vitest (SDK TS, `packages/sdk-ts`): **3 passed**, 1 test file.
- Pytest (SDK Python, `packages/sdk-py`): **3 passed**.
- Playwright e2e: **4 passed** (`contrast`, `flow`, `inspector-layout`, `screens`).
- Typecheck (`npm run typecheck`): passou.
- Lint (`npm run lint`): passou.

Total: **59 testes** automatizados passando (55 Vitest/pytest + 4 Playwright).

Comandos executados (um por vez, com `systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0`):

- `npm run typecheck`
- `npm run lint`
- `npm run test`
- `cd packages/sdk-py && .venv/bin/python -m pytest -q`
- `cd packages/sdk-ts && npm test`
- `npm run build`
- `npx playwright test --config=e2e/playwright.config.ts`

### Throughput/latência local (medição real)

Medição anterior (não repetida nesta rodada; código de entrega inalterado):

- 200 mensagens enfileiradas: **30 ms**
- 200 entregas processadas: **223 ms**
- Throughput local: **896.9 entregas/s**
- Latência por entrega (handler loopback): **p50 = 1 ms, p95 = 1 ms**

Observação honesta: isso é um limite superior local de loopback, sem rede real, sem TLS, sem latência de destino externo e sem contenção entre múltiplos processos. Em produção, a latência real é dominada pelo destino e pela rede.

### Bundle web (build real)

`npm run build`:

- JS: `319.92 kB` (gzip `96.87 kB`)
- CSS: `48.97 kB` (gzip `20.19 kB`)

## Correções desta rodada (confirmadas)

- Oferta (tema claro/escuro): o botão primário do hero ficava com texto escuro sobre fundo escuro por causa de `.offer a { color: inherit; }` com especificidade maior que `.offer-btn-primary`. Corrigido com seletores `.offer a.offer-btn-primary`/`.offer .offer-btn-primary` (e hover). O teste `e2e/contrast.spec.ts` percorre botões/links/inputs/selects/textarea/badges visíveis em oferta (1440/360) e painel (eventos/endpoints/conectores/chaves/membros/ajustes + auth) em tema claro e escuro e falha se a razão de contraste for < 4.5 (ou < 3 para texto grande). Axe com `color-contrast` ativo.
- Painel com inspetor aberto: a coluna STATUS era cortada quando o inspetor espremia a tabela. A tabela agora tem largura mínima/colunas ajustadas e rolagem horizontal dentro do próprio `table-wrap`; ao abrir o inspetor o layout empilha (`split-open`) para não espremer a lista. `e2e/inspector-layout.spec.ts` abre o inspetor em 1440/1280/768 e verifica que nenhuma célula fica fora do contêiner rolável e que não há overflow horizontal da página.
- Contadores: o cartão "Retrying" não contava `delivering` e os cartões eram calculados só das linhas carregadas. A visão geral (`/api/panel/overview`) conta `retrying + pending + delivering` como em andamento; a tela de Eventos usa a visão geral para os cartões e mantém fallback consistente. `tests/overview.test.ts` confirma contagens por status (inclui `delivering`). `e2e/flow.spec.ts` confirma que após falha o cartão "Retrying" mostra 1.
- "Recover from date": campo com rótulo e dica no idioma da interface, `datetime-local`, validação de data inválida e aria-labels i18n. Datas formatadas com `Intl.DateTimeFormat` usando o idioma da interface. Navegador de teste das capturas fixado em `en-US` com idioma de interface EN (coerente).
- Capturas regeneradas em `docs/screenshots/` (oferta clara/escura 1440/360, painel claro/escuro 1440/360, inspetor, retry com contagem, delivered, endpoints, conectores, chaves, settings, auth, reset). Conferência manual das imagens geradas: botão primário da oferta claro visível (texto claro sobre fundo escuro), contador RETRYING=1 na captura de retry, coluna STATUS visível no inspetor, telas de auth presentes.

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
- Acessibilidade/visual: contraste de controles verificado por teste e2e dedicado (além do axe com color-contrast ativo) e layout do inspetor verificado em 1440/1280/768.

## Limitações honestas

- Não há entrega por rede pública verificada neste ambiente; a medição de throughput é local e anterior a esta rodada.
- O worker roda no mesmo processo (sem Redis/fila externa). Escala horizontal exigiria coordenação adicional.
- O conector de e-mail usa transporte de log na demo; SMTP real depende de configuração.
- Pix gera BR Code estático (sem cobrança real/PSP/confirmação).
- WhatsApp/Stripe/Mercado Pago/Google Sheets/Bling são conectores com contrato e execução de fixture/teste local; não há chamadas reais a provedores na demo.
- Ordenação de entrega não é garantida (por design).
- O bundle web inclui fontes auto-hospedadas (Inter/JetBrains Mono), o que aumenta o tamanho total de assets.
- A conferência visual das capturas foi feita por inspeção automatizada (pixels/ocr) e pelos testes de contraste/layout; não houve inspeção humana manual fora deste ambiente.

## Validação externa

- Rodado por revisor: Vitest 49 testes (10 arquivos), Playwright 4 testes (contraste de controles, fluxo completo com recuperação de senha, layout do inspetor em 1440/1280/768, todas as telas em 1440/768/360 nos dois temas com axe e color-contrast ativo). ESLint limpo.
- Defeitos achados nas capturas e corrigidos nesta rodada: CTA primário da oferta no tema claro sem texto visível (o axe não detectou; criado teste próprio de contraste por estilo calculado), coluna de status cortada com o inspetor aberto, cartões de resumo zerados com entrega em retry.
- Restam: o campo de recuperação por data usa o controle nativo do navegador (formato segue o idioma do navegador, não o da interface) e o rótulo aparece duplicado; throughput medido só em loopback; conectores exercitados por contrato/fixture, sem provedor real; sem push/deploy, sem CI executado, sem Docker build.
- Nota: 8,6.


## Padronização de vitrine (revisão externa)
- A execução automática foi interrompida por cota gratuita com o trabalho parcial sem commit (53 arquivos). Concluída manualmente: e2e de landing e contraste corrigidos (link primário herdava a cor escura do painel: 3,32:1; rótulos das métricas em cinza claro sobre papel: 2,34:1), seletor do teste de contraste atualizado para a nova landing, README com switcher, "What it validates" e "How to test", CONTRIBUTING, CODE_OF_CONDUCT, templates de issue/PR, repositório inteiro formatado com Prettier, `npm run check` (lint, typecheck, format, vitest, OpenAPI) passando.
- Bug real achado numa captura: os contadores da landing mostravam "-3 KB" (o `requestAnimationFrame` entrega um carimbo de tempo anterior ao `performance.now()` do início, o progresso ficava negativo); corrigido com clamp e teste de regressão. As capturas agora esperam os contadores terminarem (8 conectores, 8 tentativas, 256 KB, 5 min).
- Gates rodados: vitest 86, e2e 12 (11 + regressão do contador) com axe e contraste ativos.
- Limites: conectores só em fixture; sem provedores reais; sem push/deploy.
