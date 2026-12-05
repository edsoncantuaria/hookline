import { z } from "zod";
import type { ConnectorDefinition } from "./types.js";

export const emailInputSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(1).max(200),
  text: z.string().min(1).max(10000),
  html: z.string().max(20000).optional(),
});

export const emailConfigSchema = z.object({
  from: z.string().min(1).default("Hookline <no-reply@hookline.local>"),
  smtpHost: z.string().default(""),
  smtpPort: z.number().int().positive().default(587),
  smtpUser: z.string().default(""),
  smtpPass: z.string().default(""),
  useLogTransport: z.boolean().default(true),
});

export type EmailInput = z.infer<typeof emailInputSchema>;
export type EmailConfig = z.infer<typeof emailConfigSchema>;

export function buildMimeMessage(input: EmailInput, config: EmailConfig): string {
  const boundary = `hookline-${Date.now().toString(16)}`;
  const html = input.html ?? `<p>${escapeHtml(input.text)}</p>`;
  return [
    `From: ${config.from}`,
    `To: ${input.to}`,
    `Subject: ${input.subject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    input.text,
    "",
    `--${boundary}`,
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    html,
    "",
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const emailConnector: ConnectorDefinition<EmailInput, EmailConfig> = {
  type: "email",
  name: "Email",
  description: "Builds a MIME message and delivers via SMTP or log transport.",
  notSupported: [
    "Does not send real email in demo (log transport only).",
    "No attachments.",
    "No templating engine.",
  ],
  inputSchema: emailInputSchema,
  configSchema: emailConfigSchema,
  buildRequest(input, config, ctx) {
    // For HTTP-based execution path we POST the MIME payload to a sink (tests).
    // Real SMTP send is handled by the connector executor when useLogTransport/smtp configured.
    return {
      url: ctx.destinationUrl,
      method: "POST",
      headers: { "content-type": "message/rfc822" },
      body: buildMimeMessage(input, config),
    };
  },
  dryRunResult(input, config) {
    return {
      ok: true,
      dryRun: true,
      output: { to: input.to, subject: input.subject, mimePreview: buildMimeMessage(input, config).slice(0, 500) },
    };
  },
};
