import type { FastifyInstance } from "fastify";
import { requireApiKey } from "./auth.js";
import { applicationSchema, newApplicationUid } from "./schemas.js";

export function registerApplicationRoutes(app: FastifyInstance): void {
  const db = app.deps.db;

  app.get("/v1/applications", async (req) => {
    const key = requireApiKey(app, req, "read");
    const rows = db
      .prepare("SELECT uid, name, created_at FROM applications WHERE organization_id=? ORDER BY id DESC")
      .all(key.organization_id) as Array<Record<string, unknown>>;
    return { data: rows.map((row) => ({ id: row.uid, name: row.name, created_at: row.created_at })) };
  });

  app.post("/v1/applications", async (req, reply) => {
    const key = requireApiKey(app, req, "ingest");
    const body = applicationSchema.parse(req.body);
    const uid = newApplicationUid();
    db.prepare("INSERT INTO applications (organization_id, name, uid, created_at) VALUES (?, ?, ?, ?)").run(
      key.organization_id,
      body.name.trim(),
      uid,
      new Date().toISOString(),
    );
    return reply.status(201).send({ id: uid, name: body.name.trim() });
  });
}
