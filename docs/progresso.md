# Progresso

## Etapa A — Núcleo e API (concluída)

- Scaffolding (Fastify 5, TypeScript estrito, ESLint, Vitest, Vite).
- SQLite com migração versionada.
- Assinatura Standard Webhooks (vetor oficial reproduzido em testes).
- Fila de entrega com claim atômico/lease e worker no processo.
- Retry com jitter e relógio injetável.
- Idempotência com concorrência real.
- SSRF completo (DNS privado, redirect não seguido).
- Desativação por 410 e por janela de falhas.
- Reentrega manual e recuperação.
- API /v1 com Bearer, escopos, OpenAPI 3.1.
- Conectores com contrato zod e execução real em fixture/servidor local.
- Auth do painel, sessões, reset de senha, rate limit só em rotas sensíveis.

## Etapa B — SDKs (concluída)

- `packages/sdk-ts`: cliente, verificação de assinatura, tipos, testes (vetor oficial), exemplos.
- `packages/sdk-py`: cliente, verificação de assinatura, testes pytest (vetor oficial), exemplos.

## Etapa C — Painel e oferta (concluída)

- Painel React 19 + Vite + Tailwind 4.
- Telas: eventos/timeline, inspetor, endpoints, conectores, chaves, membros, ajustes, auth.
- Oferta ("folha de dados") com demo interativa.
- Tema escuro padrão + claro, i18n EN/pt-BR/es.
- Logo SVG, favicon, PWA, OG.
- E2E Playwright + axe (sem desativar color-contrast), 1440/768/360, ambos temas.

## Etapa D — Docs (concluída)

- READMEs (EN/pt-BR/es), SECURITY, LEGAL, CHANGELOG, LICENSE.
- docs/webhooks.md, docs/connectors.md, docs/revisao.md.
- Screenshots reais em docs/screenshots.
