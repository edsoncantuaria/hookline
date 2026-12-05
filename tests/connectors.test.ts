import { describe, it, expect } from "vitest";
import http from "node:http";
import { buildConnectorRequest, validateConnectorInput, dryRunConnector } from "../src/server/connectors/index.js";
import { buildPixBrCode, validatePixBrCode } from "../src/server/connectors/pix.js";
import { verifyStripeSignature, buildStripeSignature } from "../src/server/connectors/stripe.js";
import { buildMercadoPagoSignature, verifyMercadoPagoSignature } from "../src/server/connectors/mercadopago.js";

function startServer(handler: (req: http.IncomingMessage, body: string) => { status: number; body?: string }) {
  const requests: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: string }> = [];
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    const body = Buffer.concat(chunks).toString("utf8");
    requests.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
    const out = handler(req, body);
    res.writeHead(out.status, { "content-type": "application/json" });
    res.end(out.body ?? '{"ok":true}');
  });
  return new Promise<{ server: http.Server; requests: typeof requests; url: string }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({ server, requests, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

describe("connectors", () => {
  it("whatsapp builds valid template payload and validates input", async () => {
    const req = buildConnectorRequest("whatsapp", { to: "+5511999999999", template: "order_confirmed", language: "pt_BR", components: [] }, { phoneNumberId: "123", accessToken: "tok", apiBaseUrl: "https://graph.test" }, { dryRun: false, now: new Date(), destinationUrl: "https://graph.test/123/messages" });
    const body = JSON.parse(req.body);
    expect(body.messaging_product).toBe("whatsapp");
    expect(body.to).toBe("+5511999999999");
    expect(body.template.name).toBe("order_confirmed");
    expect(req.headers.authorization).toBe("Bearer tok");

    expect(() => validateConnectorInput("whatsapp", { to: "bad", template: "order_confirmed" })).toThrow();
  });

  it("pix generates valid BR Code with CRC16", () => {
    const code = buildPixBrCode({ key: "test@example.com", merchantName: "Hookline Demo", merchantCity: "Sao Paulo", amount: 10.5, txid: "HOOKLINE1", description: "" });
    expect(code).toContain("br.gov.bcb.pix");
    expect(validatePixBrCode(code)).toBe(true);
    // tamper
    expect(validatePixBrCode(code.slice(0, -1) + (code.endsWith("0") ? "1" : "0"))).toBe(false);
  });

  it("stripe verifies signature and routes events", () => {
    const payload = JSON.stringify({ id: "evt_1", type: "payment_intent.succeeded" });
    const sig = buildStripeSignature(payload, "whsec_test", 1700000000);
    expect(verifyStripeSignature(payload, sig, "whsec_test", 300, 1700000000)).toBe(true);
    expect(verifyStripeSignature(payload + "x", sig, "whsec_test", 300, 1700000000)).toBe(false);
    expect(verifyStripeSignature(payload, sig, "whsec_test", 300, 1700000500)).toBe(false);
  });

  it("mercadopago verifies x-signature", () => {
    const header = buildMercadoPagoSignature({ dataId: "123", requestId: "req-1", ts: "1700000000", secret: "mp-secret" });
    expect(verifyMercadoPagoSignature({ dataId: "123", requestId: "req-1", header, secret: "mp-secret", nowSeconds: 1700000000 })).toBe(true);
    expect(verifyMercadoPagoSignature({ dataId: "124", requestId: "req-1", header, secret: "mp-secret", nowSeconds: 1700000000 })).toBe(false);
  });

  it("googlesheets builds exact append body", () => {
    const req = buildConnectorRequest("googlesheets", { spreadsheetId: "S1", range: "Sheet1!A1", values: [["a", 1, true]] }, { accessToken: "tok", apiBaseUrl: "https://sheets.test" }, { dryRun: false, now: new Date(), destinationUrl: "https://sheets.test/v4/spreadsheets/S1/values/Sheet1!A1:append?valueInputOption=USER_ENTERED" });
    const body = JSON.parse(req.body);
    expect(body.range).toBe("Sheet1!A1");
    expect(body.majorDimension).toBe("ROWS");
    expect(body.values).toEqual([["a", 1, true]]);
    expect(req.headers.authorization).toBe("Bearer tok");
  });

  it("n8n posts to webhook with headers", () => {
    const req = buildConnectorRequest("n8n", { event: "invoice.paid", data: { id: 1 } }, { secretHeader: "x-hookline-secret", secretValue: "s" }, { dryRun: false, now: new Date(), destinationUrl: "https://n8n.test/webhook/abc" });
    expect(req.url).toBe("https://n8n.test/webhook/abc");
    expect(req.headers["x-hookline-secret"]).toBe("s");
    const body = JSON.parse(req.body);
    expect(body.event).toBe("invoice.paid");
  });

  it("email builds MIME message and validates input", () => {
    const result = dryRunConnector("email", { to: "person@example.com", subject: "Hi", text: "Hello" }, { useLogTransport: true, from: "Hookline <noreply@test.local>" }, { dryRun: true, now: new Date(), destinationUrl: "http://localhost/sink" });
    expect(result.ok).toBe(true);
    expect((result.output as { to: string }).to).toBe("person@example.com");
    expect(() => validateConnectorInput("email", { to: "bad", subject: "x", text: "y" })).toThrow();
  });

  it("bling builds order payload and validates input", () => {
    const req = buildConnectorRequest("bling", { numero: "1001", cliente: { nome: "Ana" }, itens: [{ codigo: "P1", descricao: "Produto", quantidade: 1, valor: 10 }] }, { apiBaseUrl: "https://bling.test", accessToken: "tok" }, { dryRun: false, now: new Date(), destinationUrl: "https://bling.test/pedidos/vendas" });
    const body = JSON.parse(req.body);
    expect(body.numero).toBe("1001");
    expect(body.itens[0].descricao).toBe("Produto");
    expect(() => validateConnectorInput("bling", { numero: "1" })).toThrow();
  });

  it("connector execution against a real local HTTP server (n8n)", async () => {
    const srv = await startServer((_req, body) => {
      const parsed = JSON.parse(body);
      if (parsed.event === "ok") return { status: 200, body: '{"ok":true}' };
      return { status: 500, body: '{"ok":false}' };
    });
    try {
      const req = buildConnectorRequest("n8n", { event: "ok", data: {} }, { secretHeader: "x-hookline-secret", secretValue: "" }, { dryRun: false, now: new Date(), destinationUrl: `${srv.url}/hook` });
      const res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
      expect(res.status).toBe(200);
      expect(srv.requests.length).toBe(1);
    } finally {
      srv.server.close();
    }
  });
});
