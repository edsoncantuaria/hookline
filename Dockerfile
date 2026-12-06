# syntax=docker/dockerfile:1
# Imagem de produção do Hookline: build do front e do servidor, runtime só com dependências de produção.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# react, react-dom e react-router entram só no bundle do front; o servidor não importa.
# Tipos, sourcemaps e docs dos pacotes também não servem em produção.
RUN npm ci --omit=dev --no-audit --no-fund \
    && rm -rf node_modules/react node_modules/react-dom node_modules/react-router node_modules/react-router-dom \
    && find node_modules -type f \( -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.map' -o -name '*.md' -o -name '*.markdown' \) -delete \
    && npm cache clean --force

# Runtime: Alpine com o Node 24 dos pacotes (bem menor que node:24-alpine).
FROM alpine:3.24
ENV NODE_ENV=production \
    PORT=3000
RUN apk add --no-cache nodejs \
    && addgroup -g 1000 node && adduser -u 1000 -G node -s /bin/sh -D node
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/dist dist
COPY --from=build --chown=node:node /app/docs docs
COPY --chown=node:node migrations migrations
COPY --from=deps --chown=node:node /app/node_modules node_modules
COPY --chown=node:node docker/entrypoint.sh docker/entrypoint.sh
RUN mkdir -p /data \
    && chown node:node /data \
    && chmod +x docker/entrypoint.sh
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
ENTRYPOINT ["docker/entrypoint.sh"]
