import { expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";

export const root = path.resolve(import.meta.dirname, "..");
export const shotsDir = path.join(root, "docs", "screenshots");
export const mailDir = path.join(root, "data", "mail");

export async function ensureShotsDir() {
  fs.mkdirSync(shotsDir, { recursive: true });
}

export async function saveShot(page: Page, name: string) {
  await ensureShotsDir();
  await page.screenshot({ path: path.join(shotsDir, name), fullPage: true });
}

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const el = document.documentElement;
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, diff: el.scrollWidth - el.clientWidth };
  });
  expect(overflow.diff, `horizontal overflow: ${JSON.stringify(overflow)}`).toBeLessThanOrEqual(2);
}

export async function runAxe(page: Page, contextName: string) {
  // Never disable color-contrast.
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(
    serious,
    `Axe ${contextName}: ${JSON.stringify(serious.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help })))}`,
  ).toEqual([]);
}

export async function register(page: Page, data: { name: string; org: string; email: string; password: string }) {
  await page.goto("/register");
  await page.getByLabel("Name", { exact: true }).fill(data.name);
  await page.getByLabel("Organization name").fill(data.org);
  await page.getByLabel("Email").fill(data.email);
  await page.getByLabel("Password").fill(data.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(/\/app/);
}

export async function login(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/app/);
}

function decodeQuotedPrintable(input: string): string {
  return input.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

export function readLatestMail(to: string): string {
  const files = fs
    .readdirSync(mailDir)
    .filter((f) => f.endsWith(".eml.txt"))
    .sort();
  const matches = files
    .map((f) => ({ f, content: fs.readFileSync(path.join(mailDir, f), "utf8") }))
    .filter((m) => m.content.includes(`To: ${to}`) || m.content.includes(`Para: ${to}`));
  if (matches.length === 0) throw new Error(`Mail not found for ${to}`);
  return matches[matches.length - 1]!.content;
}

export function extractResetLink(mailContent: string): string {
  const candidates = [mailContent];
  if (/quoted-printable/i.test(mailContent)) {
    candidates.unshift(decodeQuotedPrintable(mailContent));
  } else {
    candidates.push(decodeQuotedPrintable(mailContent));
  }
  for (const source of candidates) {
    const match = source.match(/http:\/\/127\.0\.0\.1:18060\/reset-password\?token=[A-Za-z0-9_-]+/);
    if (match) return match[0]!;
  }
  throw new Error(`Reset link not found in mail:\n${mailContent.slice(0, 500)}`);
}
