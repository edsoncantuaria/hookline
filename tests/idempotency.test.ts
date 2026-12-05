import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { openDatabase, migrate } from "../src/server/db/database.js";
import { createMessageAndDeliveriesSafe } from "../src/server/lib/service.js";
import type { Db } from "../src/server/db/database.js";

function tmpDb(): { db: Db; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hookline-idem-"));
  const db = openDatabase(path.join(dir, "test.sqlite"));
  migrate(db, path.resolve(process.cwd(), "migrations"));
  return { db, dir };
}

describe("idempotency", () => {
  let db: Db;
  let dir: string;
  beforeEach(() => {
    ({ db, dir } = tmpDb());
  });
  afterEach(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("50 simultaneous sends with same Idempotency-Key create one message", async () => {
    const now = new Date().toISOString();
    const orgId = Number(
      db.prepare("INSERT INTO organizations (name, slug, created_at) VALUES ('Org','org',?)").run(now).lastInsertRowid,
    );
    const appId = Number(
      db
        .prepare("INSERT INTO applications (organization_id, name, uid, created_at) VALUES (?, 'App', 'app_test', ?)")
        .run(orgId, now).lastInsertRowid,
    );
    db.prepare(
      `INSERT INTO endpoints (organization_id, application_id, uid, description, url, secret, status, event_types_json, created_at, updated_at)
      VALUES (?, ?, 'ep1', '', 'http://127.0.0.1:9999/h', 'whsec_c2VjcmV0', 'active', '["*"]', ?, ?)`,
    ).run(orgId, appId, now, now);

    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        Promise.resolve().then(() =>
          createMessageAndDeliveriesSafe(db, {
            organizationId: orgId,
            applicationId: appId,
            eventType: "order.created",
            payload: { n: 1 },
            idempotencyKey: "same-key-123",
          }),
        ),
      ),
    );

    const ids = new Set(results.map((r) => r.messageId));
    expect(ids.size).toBe(1);
    expect(results.filter((r) => r.deduped).length).toBe(49);
    expect(results.filter((r) => !r.deduped).length).toBe(1);

    const msgCount = (db.prepare("SELECT COUNT(*) as n FROM messages").get() as { n: number }).n;
    expect(msgCount).toBe(1);
    const delCount = (db.prepare("SELECT COUNT(*) as n FROM deliveries").get() as { n: number }).n;
    expect(delCount).toBe(1);
  });

  it("different idempotency keys create different messages", () => {
    const now = new Date().toISOString();
    const orgId = Number(
      db.prepare("INSERT INTO organizations (name, slug, created_at) VALUES ('Org','org',?)").run(now).lastInsertRowid,
    );
    const appId = Number(
      db
        .prepare("INSERT INTO applications (organization_id, name, uid, created_at) VALUES (?, 'App', 'app_test', ?)")
        .run(orgId, now).lastInsertRowid,
    );

    const a = createMessageAndDeliveriesSafe(db, {
      organizationId: orgId,
      applicationId: appId,
      eventType: "e",
      payload: {},
      idempotencyKey: "k1",
    });
    const b = createMessageAndDeliveriesSafe(db, {
      organizationId: orgId,
      applicationId: appId,
      eventType: "e",
      payload: {},
      idempotencyKey: "k2",
    });
    expect(a.messageId).not.toBe(b.messageId);
  });
});
