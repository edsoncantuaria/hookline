import { test, expect } from "@playwright/test";
import { ensureShotsDir, register } from "./helpers";

async function assertContrast(page: import("@playwright/test").Page, contextName: string) {
  const failures = await page.evaluate(() => {
    function parse(s: string): { r: number; g: number; b: number; a: number } | null {
      const m = s.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const p = m[1]!.split(",").map((x) => x.trim());
      if (p.length < 3) return null;
      const r = Number.parseFloat(p[0]!);
      const g = Number.parseFloat(p[1]!);
      const b = Number.parseFloat(p[2]!);
      const a = p.length >= 4 ? Number.parseFloat(p[3]!) : 1;
      if ([r, g, b, a].some((n) => Number.isNaN(n))) return null;
      return { r, g, b, a };
    }
    function composite(
      fg: { r: number; g: number; b: number; a: number },
      bg: { r: number; g: number; b: number; a: number },
    ) {
      const a = fg.a + bg.a * (1 - fg.a);
      if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 };
      return {
        r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
        g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
        b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
        a,
      };
    }
    function lin(c: number) {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }
    function lum(c: { r: number; g: number; b: number }) {
      return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    }
    function ratio(fg: { r: number; g: number; b: number }, bg: { r: number; g: number; b: number }) {
      const l1 = lum(fg),
        l2 = lum(bg);
      const L = Math.max(l1, l2),
        D = Math.min(l1, l2);
      return (L + 0.05) / (D + 0.05);
    }
    function effectiveBg(el: Element): { r: number; g: number; b: number; a: number } {
      // Walk up the tree collecting layers, then composite from root down.
      const layers: Array<{ r: number; g: number; b: number; a: number }> = [];
      let cur: Element | null = el;
      while (cur) {
        const bg = parse(getComputedStyle(cur).backgroundColor);
        if (bg) {
          layers.push(bg);
          if (bg.a >= 0.99) break;
        }
        cur = cur.parentElement;
      }
      // default canvas
      let acc = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) {
        acc = composite(layers[i]!, acc);
      }
      return acc;
    }
    function isVisible(el: Element): boolean {
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden" || Number.parseFloat(s.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      return true;
    }
    function visibleText(el: Element): string {
      // direct text or aria-label; for inputs use value/placeholder
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        return (el.value || el.placeholder || el.getAttribute("aria-label") || "").trim();
      }
      const aria = el.getAttribute("aria-label");
      if (aria && aria.trim()) return aria.trim();
      // collect visible text nodes
      let text = "";
      for (const node of el.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? "";
        else if (node.nodeType === Node.ELEMENT_NODE) {
          const child = node as Element;
          const cs = getComputedStyle(child);
          if (cs.display === "none" || cs.visibility === "hidden") continue;
          // skip nested interactive with own text check? no, include
          text += child.textContent ?? "";
        }
      }
      return text.replace(/\s+/g, " ").trim();
    }

    const selectors = ["a[href]", "button", "input", "select", "textarea", ".badge", "[role='button']"];
    const nodes = Array.from(document.querySelectorAll(selectors.join(",")));
    const seen = new Set<Element>();
    const bad: Array<{
      tag: string;
      text: string;
      color: string;
      bg: string;
      ratio: number;
      min: number;
      fontSize: string;
      fontWeight: string;
      selector: string;
    }> = [];
    for (const el of nodes) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (!isVisible(el)) continue;
      const s = getComputedStyle(el);
      const text = visibleText(el);
      if (!text) continue;
      // skip elements that only contain images/svg and no text (like logo link with img alt empty)
      if (el.querySelector("img,svg") && text.length === 0) continue;
      const fg = parse(s.color);
      if (!fg) continue;
      const bg = effectiveBg(el);
      const r = ratio(composite(fg, bg), bg);
      const fontSize = Number.parseFloat(s.fontSize);
      const weight = Number.parseInt(s.fontWeight, 10) || 400;
      const large = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
      const min = large ? 3 : 4.5;
      if (r + 0.05 < min) {
        // small epsilon for rounding
        const classes = (el.getAttribute("class") || "").trim().slice(0, 80);
        bad.push({
          tag: el.tagName.toLowerCase(),
          text: text.slice(0, 60),
          color: s.color,
          bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(bg.b)})`,
          ratio: Math.round(r * 100) / 100,
          min,
          fontSize: s.fontSize,
          fontWeight: s.fontWeight,
          selector: `${el.tagName.toLowerCase()}${classes ? "." + classes.split(/\s+/).join(".") : ""}`.slice(0, 120),
        });
      }
    }
    return bad;
  });
  expect(failures, `Contrast failures on ${contextName}:\n${JSON.stringify(failures, null, 2)}`).toEqual([]);
}

test("contrast of visible controls on offer and panel screens in both themes", async ({ browser, baseURL }) => {
  test.setTimeout(180_000);
  await ensureShotsDir();

  const themes = ["dark", "light"] as const;
  for (const theme of themes) {
    // Offer (public)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
    await context.addInitScript((t) => {
      localStorage.setItem("hookline.theme", t);
      localStorage.setItem("hookline.lang", "en");
    }, theme);
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("#landing-title")).toBeVisible();
    await assertContrast(page, `offer 1440 ${theme}`);

    // Offer mobile too
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/");
    await expect(page.locator("#landing-title")).toBeVisible();
    await assertContrast(page, `offer 360 ${theme}`);

    // Auth screens
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const p of ["/login", "/register", "/forgot-password", "/reset-password?token=dummy"]) {
      await page.goto(p);
      await assertContrast(page, `auth ${p} 1440 ${theme}`);
    }

    // Panel screens
    const stamp = `contrast-${theme}-${Date.now().toString(36)}`;
    await register(page, {
      name: "Contrast",
      org: `Org ${stamp}`,
      email: `contrast-${stamp}@example.test`,
      password: "password123",
    });
    await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();

    // seed data
    const cookies = await context.cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    const appRes = await page.request.post(`${baseURL}/api/panel/applications`, {
      headers: { cookie: cookieHeader },
      data: { name: "Demo" },
    });
    const appJson = (await appRes.json()) as { uid: string };
    await page.request.post(`${baseURL}/api/panel/endpoints`, {
      headers: { cookie: cookieHeader },
      data: { url: "http://127.0.0.1:9999/sink", description: "Sink", eventTypes: ["*"], applicationUid: appJson.uid },
    });
    const keyRes = await page.request.post(`${baseURL}/api/panel/keys`, {
      headers: { cookie: cookieHeader },
      data: { name: "CI", scopes: ["ingest", "read"] },
    });
    const keyJson = (await keyRes.json()) as { token: string };
    await page.request.post(`${baseURL}/v1/messages`, {
      headers: { authorization: `Bearer ${keyJson.token}` },
      data: { application_uid: appJson.uid, event_type: "demo.event", payload: { ok: true } },
    });
    await page.goto("/app");
    await expect(page.getByText("demo.event").first()).toBeVisible({ timeout: 15_000 });
    await assertContrast(page, `panel events 1440 ${theme}`);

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
      await assertContrast(page, `panel ${s.name} 1440 ${theme}`);
    }

    await context.close();
  }
});
