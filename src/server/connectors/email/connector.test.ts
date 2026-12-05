import { describe, it, expect } from "vitest";
import { validateConnectorInput } from "../registry.js";
import { buildMimeMessage, emailConnector } from "./connector.js";
import type { Mailer, MailMessage } from "../../lib/mailer.js";

const input = { to: "person@example.com", subject: "Hi", text: "Hello" };
const config = { from: "Hookline <noreply@test.local>", useLogTransport: true };
const ctx = { dryRun: true, now: new Date(), destinationUrl: "http://localhost/sink" };

function recordingMailer(sent: MailMessage[]): Mailer {
  return {
    async send(message) {
      sent.push(message);
    },
    sent: () => sent,
  };
}

describe("email connector", () => {
  it("builds a multipart MIME message", () => {
    const mime = buildMimeMessage({ ...input, text: "a < b" }, config);
    expect(mime).toContain("multipart/alternative");
    expect(mime).toContain("To: person@example.com");
    expect(mime).toContain("&lt;");
  });

  it("rejects an invalid recipient", () => {
    expect(() => validateConnectorInput("email", { to: "bad", subject: "x", text: "y" })).toThrow();
  });

  it("produces a dry-run preview", () => {
    const result = emailConnector.dryRunResult?.(input, config, ctx);
    expect(result?.output).toMatchObject({ to: "person@example.com", subject: "Hi" });
  });

  it("sends through the log transport mailer", async () => {
    const sent: MailMessage[] = [];
    const execution = await emailConnector.execute?.(
      input,
      config,
      { ...ctx, dryRun: false },
      {
        mailer: recordingMailer(sent),
        sendHttp: async () => {
          throw new Error("email must not use HTTP in log mode");
        },
      },
    );
    expect(execution?.ok).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("fails clearly when log mode has no mailer", async () => {
    const execution = await emailConnector.execute?.(
      input,
      config,
      { ...ctx, dryRun: false },
      {
        sendHttp: async () => {
          throw new Error("email must not use HTTP in log mode");
        },
      },
    );
    expect(execution?.ok).toBe(false);
    expect(execution?.error).toContain("mailer");
  });
});
