import { z } from "zod";
import type { ConnectorDefinition, ConnectorExecution } from "../types.js";
import { withHttpResponse } from "../types.js";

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

export function buildMimeMessage(input: EmailInput, config: Pick<EmailConfig, "from">): string {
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendViaSmtp(input: EmailInput, config: EmailConfig): Promise<void> {
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.default.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpPort === 465,
    auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPass } : undefined,
  });
  await transport.sendMail({
    from: config.from,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html,
  });
}

export const emailConnector: ConnectorDefinition = {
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
  buildRequest(rawInput, rawConfig, ctx) {
    const input = emailInputSchema.parse(rawInput);
    const config = emailConfigSchema.parse(rawConfig);
    return {
      url: ctx.destinationUrl,
      method: "POST",
      headers: { "content-type": "message/rfc822" },
      body: buildMimeMessage(input, config),
    };
  },
  dryRunResult(rawInput, rawConfig, ctx) {
    const input = emailInputSchema.parse(rawInput);
    const config = emailConfigSchema.parse(rawConfig);
    return {
      ok: true,
      dryRun: true,
      request: emailConnector.buildRequest(rawInput, rawConfig, ctx),
      output: {
        to: input.to,
        subject: input.subject,
        mimePreview: buildMimeMessage(input, config).slice(0, 500),
      },
    };
  },
  async execute(rawInput, rawConfig, ctx, deps): Promise<ConnectorExecution> {
    const input = emailInputSchema.parse(rawInput);
    const config = emailConfigSchema.parse(rawConfig);
    const request = emailConnector.buildRequest(input, config, ctx);
    const started = Date.now();
    try {
      if (config.useLogTransport) {
        if (!deps.mailer) {
          return withHttpResponse(request, {
            ok: false,
            httpStatus: null,
            responseBody: "",
            error: "email connector requires mailer",
            latencyMs: 0,
          });
        }
        await deps.mailer.send({
          to: input.to,
          subject: input.subject,
          text: input.text,
          html: input.html ?? `<p>${escapeHtml(input.text)}</p>`,
        });
        return withHttpResponse(request, {
          ok: true,
          httpStatus: 200,
          responseBody: "logged",
          error: null,
          latencyMs: Date.now() - started,
        });
      }
      await sendViaSmtp(input, config);
      return withHttpResponse(request, {
        ok: true,
        httpStatus: 200,
        responseBody: "sent",
        error: null,
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      return withHttpResponse(request, {
        ok: false,
        httpStatus: null,
        responseBody: "",
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - started,
      });
    }
  },
};
