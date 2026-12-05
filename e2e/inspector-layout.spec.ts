import { test, expect } from "@playwright/test";
import { ensureShotsDir, saveShot, register, expectNoHorizontalOverflow } from "./helpers";

test("inspector does not hide delivery columns at 1440/1280/768", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  await ensureShotsDir();

  const viewports = [
    { name: "1440", width: 1440, height: 900 },
    { name: "1280", width: 1280, height: 800 },
    { name: "768", width: 768, height: 1024 },
  ];

  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: "en-US" });
    await context.addInitScript(() => {
      localStorage.setItem("hookline.theme", "dark");
      localStorage.setItem("hookline.lang", "en");
    });
    const page = await context.newPage();
    const stamp = `layout-${vp.name}-${Date.now().toString(36)}`;
    await register(page, {
      name: "Layout",
      org: `Org ${stamp}`,
      email: `layout-${stamp}@example.test`,
      password: "password123",
    });

    const cookies = await context.cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    const appRes = await page.request.post(`${baseURL}/api/panel/applications`, {
      headers: { cookie: cookieHeader },
      data: { name: "Billing" },
    });
    const appJson = (await appRes.json()) as { uid: string };
    await page.request.post(`${baseURL}/api/panel/endpoints`, {
      headers: { cookie: cookieHeader },
      data: {
        url: "http://127.0.0.1:9999/sink",
        description: "Sink endpoint",
        eventTypes: ["*"],
        applicationUid: appJson.uid,
      },
    });
    const keyRes = await page.request.post(`${baseURL}/api/panel/keys`, {
      headers: { cookie: cookieHeader },
      data: { name: "k", scopes: ["ingest", "read"] },
    });
    const keyJson = (await keyRes.json()) as { token: string };
    await page.request.post(`${baseURL}/v1/messages`, {
      headers: { authorization: `Bearer ${keyJson.token}` },
      data: {
        application_uid: appJson.uid,
        event_type: "invoice.paid",
        payload: { invoiceId: "inv_1001", amount: 4900 },
      },
    });

    await page.goto("/app");
    await expect(page.getByText("invoice.paid").first()).toBeVisible({ timeout: 15_000 });
    // Open inspector
    await page.getByText("invoice.paid").first().click();
    await expect(page.getByText("Inspector")).toBeVisible();
    await expect(page.getByText("inv_1001")).toBeVisible();

    await expectNoHorizontalOverflow(page);

    // Check that no timeline cell is hidden: each visible cell must be within its scrollable container
    // or the container must allow horizontal scrolling to reach it.
    const result = await page.evaluate(() => {
      function isVisible(el: Element): boolean {
        const s = getComputedStyle(el);
        if (s.display === "none" || s.visibility === "hidden") return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      }
      // find the scroll container (table-wrap)
      const wrap = document.querySelector(".table-wrap") as HTMLElement | null;
      const rows = Array.from(document.querySelectorAll(".timeline-row"));
      const bad: string[] = [];
      for (const row of rows) {
        if (!isVisible(row)) continue;
        const cells = Array.from(row.children).filter(isVisible);
        for (const cell of cells) {
          const r = (cell as HTMLElement).getBoundingClientRect();
          if (!wrap) {
            bad.push("no-wrap");
            continue;
          }
          const w = wrap.getBoundingClientRect();
          // Cell is acceptable if fully inside wrap horizontally, OR wrap can scroll horizontally to it.
          const inside = r.left >= w.left - 2 && r.right <= w.right + 2;
          const canScroll = wrap.scrollWidth > wrap.clientWidth + 2;
          const reachable = canScroll && r.left < wrap.scrollWidth + w.left && r.right > w.left;
          if (!inside && !reachable) {
            bad.push(
              `${(cell.textContent || "").trim().slice(0, 30)} left=${r.left.toFixed(0)} right=${r.right.toFixed(0)} wrapLeft=${w.left.toFixed(0)} wrapRight=${w.right.toFixed(0)} scrollW=${wrap.scrollWidth} clientW=${wrap.clientWidth}`,
            );
          }
          // Also fail if clipped by the row's own overflow in a way that hides content (text-overflow is ok for text cells,
          // but status badges must not be clipped): check status cell specifically.
          if (cell.classList.contains("timeline-cell-status")) {
            // badge should be fully visible within wrap when scrolled into view; at minimum its rect must not extend beyond wrap when wrap has no scroll
            if (!canScroll && (r.left < w.left - 2 || r.right > w.right + 2)) {
              bad.push(
                `status-clipped:${(cell.textContent || "").trim().slice(0, 30)} right=${r.right.toFixed(0)} wrapRight=${w.right.toFixed(0)}`,
              );
            }
          }
        }
      }
      return { bad, scrollWidth: wrap?.scrollWidth ?? 0, clientWidth: wrap?.clientWidth ?? 0 };
    });

    expect(result.bad, `Hidden/clipped cells at ${vp.name}: ${JSON.stringify(result)}`).toEqual([]);
    // The page itself must not overflow horizontally
    await expectNoHorizontalOverflow(page);

    if (vp.name === "1440") await saveShot(page, "panel-inspector-1440.png");
    await context.close();
  }
});
