import path from "node:path";

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: string;
  dbPath: string;
  baseUrl: string;
  sessionSecret: string;
  rateLimitAuthPerMinute: number;
  rateLimitIngestPerMinute: number;
  mailMode: "smtp" | "log";
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  resetDb: boolean;
  seed: boolean;
  allowPrivateNetworks: boolean;
  workerPollMs: number;
  workerBatch: number;
  timezone: string;
  /** Confia em X-Forwarded-* (atrás de proxy reverso); padrão false. */
  trustProxy?: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const root = process.cwd();
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? "127.0.0.1",
    nodeEnv: env.NODE_ENV ?? "development",
    dbPath: env.HOOKLINE_DB_PATH ? path.resolve(env.HOOKLINE_DB_PATH) : path.resolve(root, "data", "hookline.sqlite"),
    baseUrl: env.HOOKLINE_BASE_URL ?? `http://127.0.0.1:${env.PORT ?? 3000}`,
    sessionSecret: env.HOOKLINE_SESSION_SECRET ?? "dev-secret-hookline-trocar-em-producao",
    rateLimitAuthPerMinute: Number(env.HOOKLINE_AUTH_RATE_LIMIT ?? 20),
    rateLimitIngestPerMinute: Number(env.HOOKLINE_INGEST_RATE_LIMIT ?? 120),
    mailMode: (env.HOOKLINE_MAIL_MODE as "smtp" | "log") ?? (env.SMTP_HOST ? "smtp" : "log"),
    smtpHost: env.SMTP_HOST ?? "",
    smtpPort: Number(env.SMTP_PORT ?? 587),
    smtpUser: env.SMTP_USER ?? "",
    smtpPass: env.SMTP_PASS ?? "",
    smtpFrom: env.SMTP_FROM ?? "Hookline <nao-responda@hookline.local>",
    resetDb: env.HOOKLINE_RESET_DB === "1",
    seed: env.HOOKLINE_SEED === "1",
    allowPrivateNetworks: env.HOOKLINE_ALLOW_PRIVATE_NETWORKS === "1" || env.NODE_ENV === "test",
    workerPollMs: Number(env.HOOKLINE_WORKER_POLL_MS ?? 500),
    workerBatch: Number(env.HOOKLINE_WORKER_BATCH ?? 10),
    timezone: env.HOOKLINE_TIMEZONE ?? "America/Sao_Paulo",
    trustProxy: env.HOOKLINE_TRUST_PROXY === "1",
  };
}
