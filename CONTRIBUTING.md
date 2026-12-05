# Contributing

Thanks for looking at Hookline. This is a small, opinionated codebase; changes that keep it small are the easiest to review.

## Setup

```bash
npm install
npm run dev        # server with reload
npm run dev:web    # panel dev server
```

Node 24 or newer is required (`node:sqlite` is built in). The Python SDK tests need a virtualenv with `pytest` (see the README).

## Before opening a pull request

```bash
npm run check      # lint, typecheck, format check, unit tests, OpenAPI check
npm run e2e        # Playwright + axe against the built app
```

CI runs the same commands. A change that touches delivery, signatures or connectors needs a test that fails without it. Never disable the axe `color-contrast` rule: fix the color instead.

## Style

- TypeScript strict, no `any`. Small modules with one responsibility; connectors live in `src/server/connectors/<name>/` and register themselves in the registry.
- User-visible text lives in the i18n catalog for all three languages (en, pt-BR, es); a test fails if a key is missing.
- Commits: short imperative subject; explain the why in the body when it is not obvious.

## Security

Do not report vulnerabilities in public issues. See [SECURITY.md](SECURITY.md).
