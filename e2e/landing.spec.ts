import { test, expect } from "@playwright/test";
import { expectNoHorizontalOverflow, runAxe } from "./helpers";

const LANGS = ["en", "pt-BR", "es"] as const;

test.describe("landing page", () => {
  test("axe has no serious or critical violations in every language", async ({ page }) => {
    for (const lang of LANGS) {
      await page.addInitScript((value) => localStorage.setItem("hookline.lang", value), lang);
      await page.goto("/");
      await expect(page.locator("#landing-title")).toBeVisible();
      await runAxe(page, `landing ${lang}`);
    }
  });

  test("every button, link and select meets computed contrast", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("#landing-title")).toBeVisible();
    const failures = await page.evaluate(() => {
      const parse = (value: string): [number, number, number] => {
        const match = value.match(/rgba?\(([^)]+)\)/);
        if (!match) return [0, 0, 0];
        const parts = match[1]!.split(",").map((part) => Number.parseFloat(part.trim()));
        return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
      };
      const lum = ([r, g, b]: [number, number, number]) => {
        const channel = (v: number) => {
          const scaled = v / 255;
          return scaled <= 0.03928 ? scaled / 12.92 : Math.pow((scaled + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      };
      const contrast = (a: [number, number, number], b: [number, number, number]) => {
        const l1 = lum(a);
        const l2 = lum(b);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const background = (element: Element): [number, number, number] => {
        let node: Element | null = element;
        while (node) {
          const style = getComputedStyle(node);
          if (
            style.backgroundColor &&
            !style.backgroundColor.endsWith(", 0)") &&
            style.backgroundColor !== "transparent"
          ) {
            return parse(style.backgroundColor);
          }
          node = node.parentElement;
        }
        return [255, 255, 255];
      };
      const results: string[] = [];
      for (const element of document.querySelectorAll("a, button, select, summary")) {
        const style = getComputedStyle(element);
        const size = Number.parseFloat(style.fontSize);
        const weight = Number.parseInt(style.fontWeight, 10) || 400;
        const large = size >= 24 || (size >= 18.66 && weight >= 700);
        const required = large ? 3 : 4.5;
        const value = contrast(parse(style.color), background(element));
        if (value + 0.01 < required) {
          results.push(
            `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 40)}" ${value.toFixed(2)} < ${required}`,
          );
        }
      }
      return results;
    });
    expect(failures).toEqual([]);
  });

  test("no horizontal overflow at 360, 768 and 1440", async ({ page }) => {
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      await expect(page.locator("#landing-title")).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
  });

  test("reduced motion disables the signature animation; normal mode animates it", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const reduced = await page.locator(".signal-path").evaluate((element) => getComputedStyle(element).animationName);
    expect(reduced).toBe("none");
    const transition = await page
      .locator(".reveal")
      .first()
      .evaluate((element) => getComputedStyle(element).transitionDuration);
    // padrão de movimento reduzido: duração praticamente nula (0.01ms), não necessariamente "0s"
    expect(Number.parseFloat(transition)).toBeLessThanOrEqual(0.001);

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    const normal = await page.locator(".signal-path").evaluate((element) => getComputedStyle(element).animationName);
    expect(normal).not.toBe("none");
  });

  test("counters reach their real values when scrolled into view", async ({ page }) => {
    await page.goto("/");
    await page.locator(".landing-stats").scrollIntoViewIfNeeded();
    const values = page.locator(".stat-value");
    await expect(values.nth(0)).toHaveText(/^8/, { timeout: 5000 });
    await expect(values.nth(1)).toHaveText(/^8/, { timeout: 5000 });
    await expect(values.nth(2)).toHaveText(/^256/, { timeout: 5000 });
    await expect(values.nth(3)).toHaveText(/^5/, { timeout: 5000 });
  });

  test("internal links resolve and the external contact link is explicit", async ({ page, baseURL }) => {
    await page.goto("/");
    const hrefs = await page
      .locator("a[href]")
      .evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
    const internal = [...new Set(hrefs.filter((href) => href.startsWith("/")))]
      .map((href) => href.split("#")[0] ?? "/")
      .filter((href) => href !== "");
    for (const path of [...new Set(internal)]) {
      const response = await page.request.get(`${baseURL}${path}`);
      expect(response.status(), `GET ${path}`).toBe(200);
    }
    const external = hrefs.filter((href) => href.startsWith("http"));
    expect(external).toContain("https://edsondev.com.br");
  });

  test("meta, canonical and Open Graph image are present", async ({ page, baseURL }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/Hookline/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /^https:\/\//);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", "/og.png");
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
    const og = await page.request.get(`${baseURL}/og.png`);
    expect(og.status()).toBe(200);
    expect(og.headers()["content-type"]).toContain("image/png");
    const robots = await page.request.get(`${baseURL}/robots.txt`);
    expect(robots.status()).toBe(200);
    const sitemap = await page.request.get(`${baseURL}/sitemap.xml`);
    expect(sitemap.status()).toBe(200);
  });

  test("counters never show negative values while animating", async ({ page }) => {
    await page.goto("/");
    const samples = await page.evaluate(async () => {
      const out: number[] = [];
      for (let i = 0; i < 30; i += 1) {
        for (const el of document.querySelectorAll(".stat-value")) out.push(Number.parseFloat(el.textContent ?? "0"));
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      return out;
    });
    expect(samples.length).toBeGreaterThan(0);
    expect(Math.min(...samples)).toBeGreaterThanOrEqual(0);
  });
});
