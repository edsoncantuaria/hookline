import { HooklineClient, verifyWebhookSignature } from "../src/index.js";

const client = new HooklineClient({
  baseUrl: process.env.HOOKLINE_URL ?? "http://127.0.0.1:3000",
  apiKey: process.env.HOOKLINE_API_KEY ?? "hk_your_key_here",
});

async function main() {
  const result = await client.sendMessage({
    applicationUid: process.env.HOOKLINE_APP_UID ?? "app_demo_billing",
    eventType: "invoice.paid",
    payload: { invoiceId: "inv_1001", amount: 4900, currency: "BRL" },
    idempotencyKey: `example-${Date.now()}`,
  });
  console.log(result);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
