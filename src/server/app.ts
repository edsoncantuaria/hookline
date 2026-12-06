import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import websocket from "@fastify/websocket";
import path from "node:path";
import fs from "node:fs";
import { ZodError } from "zod";
import type { AppConfig } from "./config.js";
import { openDatabase, migrate, resetDatabaseFile, type Db } from "./db/database.js";
import { createMailer, type Mailer } from "./lib/mailer.js";
import { AppError } from "./lib/errors.js";
import { registerAuthRoutes } from "./routes/auth.js";
import { registerPanelRoutes } from "./routes/panel.js";
import { registerV1Routes } from "./routes/v1/index.js";
import { buildOpenApiSpec } from "./openapi.js";
import { DeliveryWorker } from "./lib/worker.js";
import { systemClock } from "./lib/retry.js";
import { seedDev } from "./db/seed.js";

export interface AppDeps {
  config: AppConfig;
  db: Db;
  mailer: Mailer;
  worker: DeliveryWorker;
}

declare module "fastify" {
  interface FastifyInstance {
    deps: AppDeps;
  }
}

export async function buildApp(config: AppConfig): Promise<FastifyInstance> {
  if (config.resetDb) {
    resetDatabaseFile(config.dbPath);
  }
  const db = openDatabase(config.dbPath);
  const migrationsDir = path.resolve(process.cwd(), "migrations");
  migrate(db, migrationsDir);
  const mailer = createMailer(config);

  if (config.seed) {
    seedDev(db, config);
  }

  const worker = new DeliveryWorker({
    db,
    clock: systemClock,
    pollMs: config.workerPollMs,
    batch: config.workerBatch,
    allowPrivateNetworks: config.allowPrivateNetworks,
    mailer,
  });

  const app = Fastify({
    logger: config.nodeEnv !== "test",
    bodyLimit: 300 * 1024, // 300KB (payload limit enforced at route level too)
    trustProxy: config.trustProxy ?? false,
  });

  app.decorate("deps", { config, db, mailer, worker } as AppDeps);

  await app.register(cookie, {
    secret: config.sessionSecret,
    hook: "onRequest",
  });

  // Rate limit only on sensitive routes (declared per-route). Never global.
  await app.register(rateLimit, {
    global: false,
    max: config.rateLimitAuthPerMinute,
    timeWindow: "1 minute",
    errorResponseBuilder: () => ({
      error: "rate_limited",
      message: "Too many requests. Try again shortly.",
    }),
  });

  await app.register(websocket);

  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    reply.header("Cross-Origin-Resource-Policy", "same-site");
    const isDev = config.nodeEnv === "development";
    const scriptSrc = isDev ? "'self' 'unsafe-inline'" : "'self'";
    const styleSrc = "'self' 'unsafe-inline'";
    const connectSrc = isDev
      ? "'self' ws://127.0.0.1:* ws://localhost:* http://127.0.0.1:* http://localhost:*"
      : "'self'";
    reply.header(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        `script-src ${scriptSrc}`,
        `style-src ${styleSrc}`,
        "font-src 'self' data:",
        "img-src 'self' data: blob:",
        `connect-src ${connectSrc}`,
        "worker-src 'self'",
        "manifest-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
      ].join("; "),
    );
    return payload;
  });

  // Origin check for mutations (browser sessions)
  app.addHook("preHandler", async (req) => {
    const method = req.method.toUpperCase();
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) return;
    // Skip origin check for Bearer-authenticated v1 API calls
    const auth = req.headers.authorization;
    if (auth?.startsWith("Bearer ")) return;

    const origin = req.headers.origin;
    const host = req.headers.host;
    if (!origin) {
      if (config.nodeEnv === "test") return;
      const sfs = req.headers["sec-fetch-site"];
      if (sfs === "same-origin" || sfs === "same-site" || sfs === "none") return;
      throw new AppError(403, "invalid_origin", "Invalid request origin.");
    }
    let allowed = false;
    try {
      const o = new URL(origin);
      const base = new URL(config.baseUrl);
      allowed = o.host === base.host;
      if (!allowed && host) allowed = o.host === host;
      if (!allowed && (config.nodeEnv === "development" || config.nodeEnv === "test")) {
        const oHost = o.hostname;
        const bHost = new URL(config.baseUrl).hostname;
        const reqHost = host?.split(":")[0] ?? "";
        allowed =
          (oHost === "localhost" || oHost === "127.0.0.1") &&
          (bHost === "localhost" || bHost === "127.0.0.1" || reqHost === "localhost" || reqHost === "127.0.0.1");
      }
    } catch {
      allowed = false;
    }
    if (!allowed) {
      throw new AppError(403, "invalid_origin", "Invalid request origin.");
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      const message = err.issues[0]?.message ?? "Invalid input.";
      return reply.status(400).send({ error: "validation_error", message, issues: err.issues });
    }
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: err.code, message: err.message });
    }
    const statusCode = (err as { statusCode?: number }).statusCode;
    const errorCode = (err as { code?: string; error?: string }).code ?? (err as { error?: string }).error;
    if (statusCode === 429 || errorCode === "rate_limited" || errorCode === "FST_ERR_RATE_LIMITED") {
      return reply.status(429).send({ error: "rate_limited", message: "Too many requests. Try again shortly." });
    }
    req.log.error(err);
    return reply.status(500).send({ error: "internal_error", message: "Internal error." });
  });

  app.get("/api/health", async () => ({ ok: true }));
  app.get("/api/openapi.json", async () => buildOpenApiSpec(config.baseUrl));

  registerAuthRoutes(app);
  registerPanelRoutes(app);
  registerV1Routes(app);

  // Serve built web
  const webDist = path.resolve(process.cwd(), "dist", "web");
  if (fs.existsSync(webDist)) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: "/",
      wildcard: false,
      decorateReply: false,
    });
    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith("/api") || req.url.startsWith("/v1") || req.url.startsWith("/ws")) {
        return reply.status(404).send({ error: "not_found", message: "Not found." });
      }
      return reply.type("text/html").send(fs.readFileSync(path.join(webDist, "index.html")));
    });
  } else {
    app.setNotFoundHandler(async (req, reply) => {
      if (req.url.startsWith("/api") || req.url.startsWith("/v1") || req.url.startsWith("/ws")) {
        return reply.status(404).send({ error: "not_found", message: "Not found." });
      }
      return reply.status(404).send({ error: "not_found", message: "Web build not found. Run npm run build." });
    });
  }

  app.addHook("onReady", async () => {
    worker.start();
  });
  app.addHook("onClose", async () => {
    worker.stop();
    db.close();
  });

  return app;
}
