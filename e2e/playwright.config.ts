import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dbPath = path.join(root, "data", "e2e.sqlite");

export default defineConfig({
  testDir: ".",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:18060",
    headless: true,
    channel: "chrome",
    locale: "en-US",
    trace: "off",
  },
  webServer: {
    command: "node --import tsx src/server/main.ts",
    url: "http://127.0.0.1:18060/api/health",
    reuseExistingServer: false,
    timeout: 120_000,
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: "18060",
      HOST: "127.0.0.1",
      HOOKLINE_DB_PATH: dbPath,
      HOOKLINE_BASE_URL: "http://127.0.0.1:18060",
      HOOKLINE_MAIL_MODE: "log",
      HOOKLINE_SESSION_SECRET: "e2e-secret-hookline-not-for-production",
      HOOKLINE_AUTH_RATE_LIMIT: "1000",
      HOOKLINE_INGEST_RATE_LIMIT: "1000",
      HOOKLINE_RESET_DB: "1",
      HOOKLINE_SEED: "0",
      HOOKLINE_ALLOW_PRIVATE_NETWORKS: "1",
      HOOKLINE_WORKER_POLL_MS: "250",
      HOOKLINE_WORKER_BATCH: "10",
    },
  },
  projects: [
    { name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } },
  ],
});
