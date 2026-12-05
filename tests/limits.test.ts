import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { openDatabase, migrate } from "../src/server/db/database.js";
import { createMessageAndDeliveriesSafe } from "../src/server/lib/service.js";
import type { Db } from "../src/server/db/database.js";

describe("limits", () => {
  let db: Db;
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "hookline-lim-"));
    db = openDatabase(path.join(dir, "t.sqlite"));
    migrate(db, path.resolve(process.cwd(), "migrations"));
  });
  afterEach(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("rejects payload larger than 256KB", () => {
    const now = new Date().toISOString();
    const orgId = Number(
      db.prepare("INSERT INTO organizations (name, slug, created_at) VALUES ('Org','org',?)").run(now).lastInsertRowid,
    );
    const appId = Number(
      db
        .prepare("INSERT INTO applications (organization_id, name, uid, created_at) VALUES (?, 'App', 'app_test', ?)")
        .run(orgId, now).lastInsertRowid,
    );
    const big = "a".repeat(300 * 1024);
    expect(() =>
      createMessageAndDeliveriesSafe(db, {
        organizationId: orgId,
        applicationId: appId,
        eventType: "big",
        payload: { big },
      }),
    ).toThrow(/exceeds/i);
  });
});
