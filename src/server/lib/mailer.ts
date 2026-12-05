import nodemailer from "nodemailer";
import fs from "node:fs";
import path from "node:path";
import type { AppConfig } from "../config.js";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
  sent(): MailMessage[];
}

export function createMailer(config: AppConfig): Mailer {
  if (config.mailMode === "smtp") {
    const transport = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpPort === 465,
      auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPass } : undefined,
    });
    const sent: MailMessage[] = [];
    return {
      async send(message) {
        await transport.sendMail({ from: config.smtpFrom, ...message });
        sent.push(message);
      },
      sent: () => sent,
    };
  }

  const sent: MailMessage[] = [];
  const logDir = path.resolve(path.dirname(config.dbPath), "mail");
  fs.mkdirSync(logDir, { recursive: true });
  return {
    async send(message) {
      sent.push(message);
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const name = `${stamp}-${Math.random().toString(16).slice(2)}.eml.txt`;
      const body = [
        `From: ${config.smtpFrom}`,
        `To: ${message.to}`,
        `Subject: ${message.subject}`,
        `Date: ${new Date().toISOString()}`,
        "Content-Transfer-Encoding: 8bit",
        "",
        message.text,
        "",
        "--- HTML ---",
        message.html,
        "",
      ].join("\n");
      const file = path.join(logDir, name);
      fs.writeFileSync(file, body, "utf8");
      console.log(`[mail] ${message.to} — ${message.subject} (${file})`);
    },
    sent: () => sent,
  };
}

export function buildPasswordResetEmail(params: {
  name: string;
  resetUrl: string;
  expiresMinutes: number;
}): Pick<MailMessage, "subject" | "text" | "html"> {
  const subject = "Reset your Hookline password";
  const text = `Hello, ${params.name}.\n\nWe received a request to reset your Hookline password.\n\nUse this link (valid for ${params.expiresMinutes} minutes, single use):\n${params.resetUrl}\n\nIf you did not request this, ignore this message.`;
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#16181B;background:#F4F4F1;padding:24px;">
  <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #D6D6CF;border-radius:8px;padding:24px;">
    <h1 style="font-size:22px;margin:0 0 12px;">Reset your password</h1>
    <p>Hello, ${escapeHtml(params.name)}.</p>
    <p>We received a request to reset your Hookline password.</p>
    <p><a href="${escapeHtml(params.resetUrl)}" style="display:inline-block;background:#0B7A55;color:#fff;padding:12px 18px;border-radius:4px;text-decoration:none;font-weight:600;">Reset password</a></p>
    <p style="color:#565B63;font-size:14px;">The link is valid for ${params.expiresMinutes} minutes and can be used once. If you did not request this, ignore this message.</p>
    <p style="color:#565B63;font-size:12px;word-break:break-all;">${escapeHtml(params.resetUrl)}</p>
  </div></body></html>`;
  return { subject, text, html };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
