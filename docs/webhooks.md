# Webhook signing

Hookline signs outgoing deliveries using the Standard Webhooks signing discipline.

## Headers

Each delivery includes:

- `webhook-id`: unique message identifier (stable per message)
- `webhook-timestamp`: Unix timestamp (seconds)
- `webhook-signature`: `v1,<base64 HMAC-SHA256>`

## Signature

The signature is computed over:

```text
${webhook-id}.${webhook-timestamp}.${payload}
```

- HMAC algorithm: SHA-256
- Secret format: `whsec_<base64>`
- Signature format: `v1,<base64 signature>`

## Verification rules

- Timestamp tolerance: 5 minutes (rejects too old / too far in future).
- Comparison: constant-time.
- Secret rotation: verification accepts a current and a previous secret when both are configured.

## Verification example (TypeScript)

```ts
import { verifyWebhookSignature } from "@hookline/sdk";

const ok = verifyWebhookSignature(
  [process.env.HOOKLINE_ENDPOINT_SECRET!],
  { msgId, timestamp, payload: rawBody },
  signatureHeader,
  { toleranceSeconds: 300 },
);
```

## Notes

- The raw request body must be verified exactly as received (byte-for-byte string).
- Hookline does not follow redirects and uses a fixed `User-Agent: Hookline/0.1.0`.
- Delivery success is any 2xx response.
