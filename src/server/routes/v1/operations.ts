import type { FastifyInstance } from "fastify";
import { badRequest, notFound } from "../../lib/errors.js";
import { recoverDeliveriesSince, replayDelivery } from "../../lib/delivery.js";
import { listConnectors } from "../../connectors/index.js";
import { requireApiKey } from "./auth.js";
import { recoverSchema } from "./schemas.js";

export function registerOperationRoutes(app: FastifyInstance): void {
  const db = app.deps.db;

  app.post("/v1/deliveries/:id/replay", async (req) => {
    const key = requireApiKey(app, req, "ingest");
    const { id } = req.params as { id: string };
    const deliveryId = Number(id);
    const row = db
      .prepare("SELECT id, organization_id FROM deliveries WHERE id=?")
      .get(deliveryId) as { id: number; organization_id: number } | undefined;
    if (!row || row.organization_id !== key.organization_id) throw notFound("Delivery not found.");
    replayDelivery(db, deliveryId, new Date());
    return { ok: true, id: deliveryId, status: "pending" };
  });

  app.post("/v1/recover", async (req) => {
    const key = requireApiKey(app, req, "ingest");
    const body = recoverSchema.parse(req.body);
    const since = new Date(body.since);
    if (Number.isNaN(since.getTime())) throw badRequest("Invalid since date.");
    const count = recoverDeliveriesSince(db, key.organization_id, since.toISOString(), new Date());
    return { ok: true, recovered: count };
  });

  app.get("/v1/connectors", async (req) => {
    requireApiKey(app, req, "read");
    return { data: listConnectors() };
  });
}
