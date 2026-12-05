import { describe, it, expect } from "vitest";
import http from "node:http";
import { buildConnectorRequest, validateConnectorInput } from "../registry.js";

interface RecordedRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function startTestServer(
  handler: (req: http.IncomingMessage, body: string) => { status: number; body?: string },
): Promise<{ server: http.Server; requests: RecordedRequest[]; url: string }> {
  const requests: RecordedRequest[] = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString("utf8");
    requests.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
    const out = handler(req, body);
    res.writeHead(out.status, { "content-type": "application/json" });
    res.end(out.body ?? '{"ok":true}');
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as { port: number };
      resolve({ server, requests, url: `http://127.0.0.1:${address.port}` });
    });
  });
}

describe("n8n connector", () => {
  it("posts to the webhook with the optional secret header", () => {
    const request = buildConnectorRequest(
      "n8n",
      { event: "invoice.paid", data: { id: 1 } },
      { secretHeader: "x-hookline-secret", secretValue: "s" },
      { dryRun: false, now: new Date(), destinationUrl: "https://n8n.test/webhook/abc" },
    );
    expect(request.url).toBe("https://n8n.test/webhook/abc");
    expect(request.headers["x-hookline-secret"]).toBe("s");
    expect(JSON.parse(request.body)).toMatchObject({ event: "invoice.paid", source: "hookline" });
  });

  it("rejects an empty event name", () => {
    expect(() => validateConnectorInput("n8n", { event: "" })).toThrow();
  });

  it("executes against a real local HTTP server", async () => {
    const sink = await startTestServer((_req, body) => {
      const parsed = JSON.parse(body) as { event: string };
      return parsed.event === "ok" ? { status: 200 } : { status: 500 };
    });
    try {
      const request = buildConnectorRequest(
        "n8n",
        { event: "ok", data: {} },
        { secretHeader: "x-hookline-secret", secretValue: "" },
        { dryRun: false, now: new Date(), destinationUrl: `${sink.url}/hook` },
      );
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body,
      });
      expect(response.status).toBe(200);
      expect(sink.requests).toHaveLength(1);
    } finally {
      await new Promise<void>((resolve) => sink.server.close(() => resolve()));
    }
  });
});
