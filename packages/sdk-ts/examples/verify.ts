import { verifyWebhookSignature } from "../src/index.js";

// Example: verify a webhook received by your endpoint
const secret = process.env.HOOKLINE_ENDPOINT_SECRET ?? "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const payload = '{"test": 2432232314}';
const ok = verifyWebhookSignature(
  [secret],
  {
    msgId: "msg_p5jXN8AQM9LWM0D4loKWxJek",
    timestamp: 1614265330,
    payload,
  },
  "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
  { nowSeconds: 1614265330 },
);
console.log({ ok });
