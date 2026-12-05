import { test, expect } from "@playwright/test";
import { ensureShotsDir, saveShot, expectNoHorizontalOverflow, runAxe, register } from "./helpers";

test("all screens at 1440/768/360 in dark and light without overflow and with axe", async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  await ensureShotsDir();

  const viewports = [
    { name: "1440", width: 1440, height: 900 },
    { name: "768", width: 768, height: 1024 },
    { name: "360", width: 360, height: 800 },
  ] as const;
  const themes = ["dark", "light"] as const;

  for (const vp of viewports) {
    for (const theme of themes) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: "en-US" });
      await context.addInitScript((t) => { localStorage.setItem("hookline.theme", t); localStorage.setItem("hookline.lang", "en"); }, theme);
      const page = await context.newPage();

      // Offer
      await page.goto("/");
      await expect(page.getByRole("heading", { name: /patch panel/i })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await runAxe(page, `offer ${vp.name} ${theme}`);
      if (vp.name === "1440" || vp.name === "360") await saveShot(page, `offer-${vp.name}-${theme}.png`);

      // Auth screens
      await page.goto("/login");
      await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await runAxe(page, `login ${vp.name} ${theme}`);
      if (vp.name === "1440" && theme === "light") await saveShot(page, "panel-auth-1440-light.png");

      await page.goto("/register");
      await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await runAxe(page, `register ${vp.name} ${theme}`);

      await page.goto("/forgot-password");
      await expect(page.getByRole("heading", { name: "Reset password" })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await runAxe(page, `forgot ${vp.name} ${theme}`);

      await page.goto("/reset-password?token=dummy");
      await expect(page.getByRole("heading", { name: "Reset password" })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await runAxe(page, `reset ${vp.name} ${theme}`);

      // Register unique user per viewport/theme to avoid dependencies
      const stamp = `${vp.name}-${theme}-${Date.now().toString(36)}`;
      await register(page, { name: "Axe User", org: `Org ${stamp}`, email: `axe-${stamp}@example.test`, password: "password123" });
      await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await runAxe(page, `events ${vp.name} ${theme}`);
      if (vp.name === "1440" || vp.name === "360") await saveShot(page, `panel-events-${vp.name}-${theme}.png`);

      // Create one app/endpoint/key/member so screens aren't empty-only
      // via API using page.request with cookies
      const cookies = await context.cookies();
      const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
      const appRes = await page.request.post(`${baseURL}/api/panel/applications`, { headers: { cookie: cookieHeader }, data: { name: "Demo" } });
      const appJson = await appRes.json() as { uid: string };
      await page.request.post(`${baseURL}/api/panel/endpoints`, { headers: { cookie: cookieHeader }, data: { url: "http://127.0.0.1:9999/sink", description: "Sink", eventTypes: ["*"], applicationUid: appJson.uid } });
      await page.request.post(`${baseURL}/api/panel/keys`, { headers: { cookie: cookieHeader }, data: { name: "CI key", scopes: ["ingest", "read"] } });
      await page.request.post(`${baseURL}/api/panel/members`, { headers: { cookie: cookieHeader }, data: { name: "Dev", email: `dev-${stamp}@example.test`, password: "password123", role: "dev" } });
      // send event to have a delivery row
      const keyRes = await page.request.post(`${baseURL}/api/panel/keys`, { headers: { cookie: cookieHeader }, data: { name: "CI ingest", scopes: ["ingest", "read"] } });
      const keyJson = await keyRes.json() as { token: string };
      await page.request.post(`${baseURL}/v1/messages`, { headers: { authorization: `Bearer ${keyJson.token}` }, data: { application_uid: appJson.uid, event_type: "demo.event", payload: { ok: true } } });

      const screens = [
        { link: "Endpoints", heading: "Endpoints", name: "endpoints" },
        { link: "Connectors", heading: "Connectors", name: "connectors" },
        { link: "Keys", heading: "Keys", name: "keys" },
        { link: "Members", heading: "Members", name: "members" },
        { link: "Settings", heading: "Settings", name: "settings" },
      ];
      for (const s of screens) {
        await page.getByRole("link", { name: s.link }).click();
        await expect(page.getByRole("heading", { name: s.heading })).toBeVisible();
        await expectNoHorizontalOverflow(page);
        await runAxe(page, `${s.name} ${vp.name} ${theme}`);
        if (vp.name === "1440" && (s.name === "connectors" || s.name === "keys" || s.name === "settings")) {
          await saveShot(page, `panel-${s.name}-${vp.name}-${theme}.png`);
        }
      }

      // back to events to see row
      await page.getByRole("link", { name: "Events" }).click();
      await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();
      await expectNoHorizontalOverflow(page);

      await context.close();
    }
  }
});
