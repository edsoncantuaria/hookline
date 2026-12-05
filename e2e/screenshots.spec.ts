import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { ensureShotsDir, register, root, shotsDir } from "./helpers";

const LANGS = ["en", "pt-BR", "es"] as const;
const THEMES = ["dark", "light"] as const;
const FORBIDDEN = /lorem ipsum|undefined|\bNaN\b|\[object Object\]/i;

const surfaces = [
  { name: "landing", path: "/" },
  { name: "auth", path: "/login" },
  { name: "events", path: "/app" },
  { name: "endpoints", path: "/app/endpoints" },
  { name: "connectors", path: "/app/connectors" },
  { name: "keys", path: "/app/keys" },
  { name: "members", path: "/app/members" },
  { name: "settings", path: "/app/settings" },
] as const;

test("screenshots and sales assets @screenshots", async ({ browser, baseURL }) => {
  test.setTimeout(300_000);
  await ensureShotsDir();
  const assetsDir = path.join(root, "docs", "assets");
  fs.mkdirSync(assetsDir, { recursive: true });

  const uploads: Array<{ path: string; headers: http.IncomingHttpHeaders; body: string }> = [];
  const sink = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    uploads.push({ path: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"ok":true}');
  });
  await new Promise<void>((resolve) => sink.listen(19100, "127.0.0.1", resolve));

  const email = `shots-${Date.now().toString(36)}@example.test`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  const page = await context.newPage();

  try {
    await register(page, { name: "Demo Operator", org: "Acme Studio", email, password: "password123" });
    const cookies = await context.cookies();
    const cookieHeader = cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
    const appResponse = await page.request.post(`${baseURL}/api/panel/applications`, {
      headers: { cookie: cookieHeader },
      data: { name: "Atlas" },
    });
    const application = (await appResponse.json()) as { uid: string };
    await page.request.post(`${baseURL}/api/panel/endpoints`, {
      headers: { cookie: cookieHeader },
      data: {
        url: "http://127.0.0.1:19100/sink",
        description: "Atlas orders sink",
        eventTypes: ["*"],
        applicationUid: application.uid,
      },
    });
    const keyResponse = await page.request.post(`${baseURL}/api/panel/keys`, {
      headers: { cookie: cookieHeader },
      data: { name: "Atlas ingest", scopes: ["ingest", "read"] },
    });
    const key = (await keyResponse.json()) as { token: string };
    const events = [
      { event_type: "order.paid", payload: { order_id: "ord_1042", amount: "49.90", currency: "BRL" } },
      { event_type: "invoice.created", payload: { invoice_id: "inv_88", amount: "120.00", currency: "BRL" } },
      { event_type: "order.refunded", payload: { order_id: "ord_1042", amount: "49.90", currency: "BRL" } },
    ];
    for (const event of events) {
      const response = await page.request.post(`${baseURL}/v1/messages`, {
        headers: { authorization: `Bearer ${key.token}` },
        data: { application_uid: application.uid, ...event },
      });
      expect(response.status()).toBe(201);
    }

    await page.goto("/app");
    await expect(page.getByText("order.paid").first()).toBeVisible({ timeout: 15_000 });

    for (const lang of LANGS) {
      for (const theme of THEMES) {
        await page.addInitScript(
          ({ langValue, themeValue }) => {
            localStorage.setItem("hookline.lang", langValue);
            localStorage.setItem("hookline.theme", themeValue);
          },
          { langValue: lang, themeValue: theme },
        );
        for (const surface of surfaces) {
          await page.goto(surface.path);
          await expect(page.locator("#root")).toBeVisible();
          if (surface.name === "events") {
            await expect(page.getByText("order.paid").first()).toBeVisible({ timeout: 15_000 });
          }
          if (surface.name === "landing") {
            // os contadores animam de 0 até o valor real: capturar só depois que terminam
            await page.waitForFunction(
              () =>
                [...document.querySelectorAll(".stat-value")].every(
                  (el) => Number.parseFloat(el.textContent ?? "0") > 0,
                ),
              null,
              { timeout: 5_000 },
            );
            await page.waitForTimeout(1_200);
          }
          const text = await page.locator("body").innerText();
          expect(FORBIDDEN.test(text), `forbidden text on ${surface.name} ${lang} ${theme}`).toBe(false);
          await page.screenshot({
            path: path.join(shotsDir, `${surface.name}-${lang}-${theme}.png`),
            fullPage: surface.name !== "landing",
          });
        }
      }
    }

    const assetPage = await context.newPage();
    await assetPage.setViewportSize({ width: 1440, height: 900 });
    await assetPage.goto("/");
    await expect(assetPage.locator("#landing-title")).toBeVisible();
    await assetPage.waitForTimeout(1_500);
    await assetPage.locator(".landing-hero").screenshot({ path: path.join(shotsDir, "hero.png") });
    execFileSync("/usr/bin/ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-i",
      path.join(shotsDir, "hero.png"),
      path.join(shotsDir, "hero.webp"),
    ]);

    const ogPage = await context.newPage();
    await ogPage.setViewportSize({ width: 1280, height: 640 });
    await ogPage.goto("/");
    await expect(ogPage.locator("#landing-title")).toBeVisible();
    await ogPage.screenshot({ path: path.join(root, "src", "web", "public", "og.png") });
    fs.copyFileSync(path.join(root, "src", "web", "public", "og.png"), path.join(shotsDir, "og.png"));

    const framesDir = path.join(root, "data", "frames");
    fs.rmSync(framesDir, { recursive: true, force: true });
    fs.mkdirSync(framesDir, { recursive: true });
    await assetPage.goto("/");
    const hero = await assetPage.locator(".landing-hero-visual").boundingBox();
    if (!hero) throw new Error("hero visual not found");
    for (let frame = 0; frame < 18; frame++) {
      await assetPage.screenshot({
        path: path.join(framesDir, `frame-${String(frame).padStart(3, "0")}.png`),
        clip: { x: hero.x, y: hero.y, width: hero.width, height: hero.height },
      });
      await assetPage.waitForTimeout(250);
    }
    const gifPath = path.join(assetsDir, "preview.gif");
    execFileSync("/usr/bin/ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-framerate",
      "3",
      "-i",
      path.join(framesDir, "frame-%03d.png"),
      "-vf",
      "scale=880:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=160[p];[s1][p]paletteuse=dither=bayer",
      "-loop",
      "0",
      gifPath,
    ]);
    fs.rmSync(framesDir, { recursive: true, force: true });

    const size = fs.statSync(gifPath).size;
    expect(size, "preview.gif must stay under 8 MB").toBeLessThan(8 * 1024 * 1024);
    const probe = execFileSync("/usr/bin/ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=nw=1:nk=1",
      gifPath,
    ])
      .toString()
      .trim();
    const duration = Number.parseFloat(probe);
    expect(duration).toBeGreaterThanOrEqual(5);
    expect(duration).toBeLessThanOrEqual(15);
    expect(uploads.length).toBeGreaterThan(0);
  } finally {
    await context.close();
    await new Promise<void>((resolve) => sink.close(() => resolve()));
  }
});
