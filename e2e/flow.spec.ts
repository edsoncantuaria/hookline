import { test, expect } from "@playwright/test";
import http from "node:http";
import { ensureShotsDir, saveShot, register, login, readLatestMail, extractResetLink } from "./helpers";

test("full flow: create endpoint, send event, inspect, retry countdown, replay to success, password recovery", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await ensureShotsDir();

  // Sink server: fails until allowSuccess is enabled
  let hits = 0;
  let allowSuccess = false;
  const requests: Array<{ body: string; headers: http.IncomingHttpHeaders }> = [];
  const sink = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    requests.push({ body: Buffer.concat(chunks).toString("utf8"), headers: req.headers });
    hits++;
    if (!allowSuccess) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end('{"error":"temporary"}');
    } else {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"ok":true}');
    }
  });
  await new Promise<void>((resolve) => sink.listen(0, "127.0.0.1", resolve));
  const addr = sink.address() as { port: number };
  const sinkUrl = `http://127.0.0.1:${addr.port}/webhook`;

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  const page = await context.newPage();

  const stamp = Date.now().toString(36);
  const email = `owner-${stamp}@example.test`;
  const password = "password123";

  await register(page, { name: "Owner", org: `Org ${stamp}`, email, password });
  await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();

  // Create endpoint via UI
  await page.getByRole("link", { name: "Endpoints" }).click();
  await expect(page.getByRole("heading", { name: "Endpoints" })).toBeVisible();
  await page.getByRole("button", { name: "New endpoint" }).click();
  await page.getByLabel("Description").fill("Test sink");
  await page.getByLabel("URL").fill(sinkUrl);
  await page.getByLabel("Event types").fill("*");
  await page.getByRole("button", { name: "Create endpoint" }).click();
  await expect(page.getByText("whsec_")).toBeVisible();
  await saveShot(page, "panel-endpoints-1440.png");

  // Create API key and app via API (faster, still real)
  const cookies = await context.cookies();
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const keyRes = await page.request.post(`${baseURL}/api/panel/keys`, {
    headers: { cookie: cookieHeader },
    data: { name: "e2e", scopes: ["ingest", "read"] },
  });
  expect(keyRes.ok()).toBeTruthy();
  const keyJson = (await keyRes.json()) as { token: string };
  const appRes = await page.request.post(`${baseURL}/api/panel/applications`, {
    headers: { cookie: cookieHeader },
    data: { name: "Billing" },
  });
  expect(appRes.ok()).toBeTruthy();
  const appJson = (await appRes.json()) as { uid: string };

  // Send event via API
  const sendRes = await page.request.post(`${baseURL}/v1/messages`, {
    headers: { authorization: `Bearer ${keyJson.token}`, "idempotency-key": `idem-${stamp}` },
    data: {
      application_uid: appJson.uid,
      event_type: "invoice.paid",
      payload: { invoiceId: "inv_1001", amount: 4900 },
    },
  });
  expect(sendRes.ok()).toBeTruthy();

  // Go to Events and see delivery
  await page.getByRole("link", { name: "Events" }).click();
  await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();
  await expect(page.getByText("invoice.paid").first()).toBeVisible({ timeout: 15_000 });
  await saveShot(page, "panel-events-1440.png");

  // Open inspector
  await page.getByText("invoice.paid").first().click();
  await expect(page.getByText("Inspector")).toBeVisible();
  await expect(page.getByText("inv_1001")).toBeVisible();
  await saveShot(page, "panel-inspector-1440.png");

  // Wait for failure + retry countdown to appear (worker will attempt and fail)
  await expect(page.getByText(/retrying|retry in/i).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".stat", { hasText: "Retrying" }).locator(".stat-value")).toHaveText("1", {
    timeout: 15_000,
  });
  await saveShot(page, "panel-retrying-1440.png");

  // Wait until we have at least 1 failed attempt recorded
  await expect.poll(() => hits, { timeout: 20_000 }).toBeGreaterThanOrEqual(1);

  // Allow success then replay manually
  allowSuccess = true;
  await page.getByRole("button", { name: "Replay" }).click();
  // After replay the worker should pick it up and succeed
  await expect(page.locator(".badge-ok", { hasText: "delivered" }).first()).toBeVisible({ timeout: 30_000 });
  await saveShot(page, "panel-delivered-1440.png");

  // Password recovery with own user
  const recoverEmail = `recover-${stamp}@example.test`;
  const recoverPass = "password123";
  const recoverNew = "newpass456";
  // Register a second user in a fresh context
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  const page2 = await ctx2.newPage();
  await register(page2, { name: "Recover User", org: `Org R ${stamp}`, email: recoverEmail, password: recoverPass });
  await page2.getByRole("button", { name: "Sign out" }).click();
  await page2.waitForURL(/\/login/);
  await page2.goto("/forgot-password");
  await page2.getByLabel("Email").fill(recoverEmail);
  await page2.getByRole("button", { name: "Send reset link" }).click();
  await expect(page2.getByText("If the email is registered")).toBeVisible();

  // Read mail and reset
  const mail = readLatestMail(recoverEmail);
  const link = extractResetLink(mail);
  await page2.goto(link);
  await page2.getByLabel("New password").fill(recoverNew);
  await page2.getByRole("button", { name: "Reset password" }).click();
  await expect(page2.getByText("Password reset.")).toBeVisible();
  await page2.getByRole("link", { name: "Sign in" }).click();
  await login(page2, recoverEmail, recoverNew);
  await expect(page2.getByRole("heading", { name: "Events" })).toBeVisible();
  await saveShot(page2, "panel-reset-success-1440.png");

  await ctx2.close();
  await context.close();
  await new Promise<void>((resolve) => sink.close(() => resolve()));
});
