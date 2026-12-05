import type { Db } from "./database.js";
import { transaction } from "./database.js";
import { hashPassword } from "../lib/auth.js";
import { makeWebhookSecret } from "../lib/webhook-signature.js";
import type { AppConfig } from "../config.js";

export function seedDev(db: Db, _config: AppConfig): void {
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get("demo@hookline.local") as
    { id: number } | undefined;
  if (existing) return;

  const now = new Date();
  const iso = now.toISOString();
  const earlier = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const later = new Date(now.getTime() - 5 * 60 * 1000).toISOString();

  transaction(db, () => {
    const userId = Number(
      db
        .prepare("INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)")
        .run("Demo Owner", "demo@hookline.local", hashPassword("hookline123"), iso).lastInsertRowid,
    );
    const orgId = Number(
      db.prepare("INSERT INTO organizations (name, slug, created_at) VALUES (?, ?, ?)").run("Acme Dev", "acme-dev", iso)
        .lastInsertRowid,
    );
    db.prepare("INSERT INTO memberships (organization_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)").run(
      orgId,
      userId,
      iso,
    );

    const appId = Number(
      db
        .prepare("INSERT INTO applications (organization_id, name, uid, created_at) VALUES (?, ?, ?, ?)")
        .run(orgId, "Billing", "app_demo_billing", iso).lastInsertRowid,
    );

    const endpointId = Number(
      db
        .prepare(
          `INSERT INTO endpoints (organization_id, application_id, uid, description, url, secret, status, event_types_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
        )
        .run(
          orgId,
          appId,
          "ep_demo_sink",
          "Local sink",
          "http://127.0.0.1:9999/sink",
          makeWebhookSecret(),
          JSON.stringify(["*"]),
          iso,
          iso,
        ).lastInsertRowid,
    );

    const msgId = Number(
      db
        .prepare(
          `INSERT INTO messages (organization_id, application_id, uid, event_type, payload_json, idempotency_key, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          orgId,
          appId,
          "msg_demo_1",
          "invoice.paid",
          JSON.stringify({ invoiceId: "inv_1001", amount: 4900, currency: "BRL" }),
          null,
          earlier,
        ).lastInsertRowid,
    );

    const deliveryId = Number(
      db
        .prepare(
          `INSERT INTO deliveries (organization_id, message_id, endpoint_id, status, attempt_count, max_attempts, next_attempt_at, last_attempt_at, last_http_status, last_error, last_latency_ms, created_at, updated_at)
         VALUES (?, ?, ?, 'succeeded', 1, 8, NULL, ?, 200, NULL, 42, ?, ?)`,
        )
        .run(orgId, msgId, endpointId, later, earlier, later).lastInsertRowid,
    );

    db.prepare(
      `INSERT INTO attempts (delivery_id, attempt_number, status, http_status, latency_ms, response_body, error, request_headers_json, request_body, created_at)
       VALUES (?, 1, 'succeeded', 200, 42, '{"ok":true}', NULL, '{}', ?, ?)`,
    ).run(deliveryId, JSON.stringify({ invoiceId: "inv_1001", amount: 4900, currency: "BRL" }), later);
  });
}
