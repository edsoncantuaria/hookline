import type { FastifyInstance } from "fastify";
import { badRequest, notFound } from "../../lib/errors.js";
import { createEndpoint, endpointBelongsToOrg } from "../../lib/service.js";
import { resolveAndValidateUrl } from "../../lib/ssrf.js";
import { listConnectors, validateConnectorConfig } from "../../connectors/index.js";
import { requireApiKey } from "./auth.js";
import { endpointPatchSchema, endpointSchema } from "./schemas.js";

export function registerEndpointRoutes(app: FastifyInstance): void {
  const db = app.deps.db;
  const ssrfOptions = () => ({
    allowPrivateNetworks: app.deps.config.allowPrivateNetworks,
    allowHttp: app.deps.config.allowPrivateNetworks,
  });

  app.get("/v1/endpoints", async (req) => {
    const key = requireApiKey(app, req, "read");
    const rows = db
      .prepare(
        `SELECT uid, description, url, status, disabled_reason, consecutive_failures, event_types_json, connector_type, created_at, updated_at
         FROM endpoints WHERE organization_id=? ORDER BY id DESC`,
      )
      .all(key.organization_id) as Array<Record<string, unknown>>;
    return { data: rows.map(serializeEndpointRow) };
  });

  app.post("/v1/endpoints", async (req, reply) => {
    const key = requireApiKey(app, req, "ingest");
    const body = endpointSchema.parse(req.body);
    await resolveAndValidateUrl(body.url, ssrfOptions());

    const applicationId = resolveApplicationId(app, key.organization_id, body.application_uid);
    if (body.connector_type) {
      if (!listConnectors().some((connector) => connector.type === body.connector_type)) {
        throw badRequest("Unknown connector type.");
      }
      if (body.connector_config !== undefined) validateConnectorConfig(body.connector_type, body.connector_config);
    }

    const created = createEndpoint(db, {
      organizationId: key.organization_id,
      applicationId,
      description: body.description,
      url: body.url,
      eventTypes: body.event_types,
      connectorType: body.connector_type ?? null,
      connectorConfig: body.connector_config ?? {},
    });
    return reply.status(201).send({ id: created.uid, secret: created.secret, url: body.url });
  });

  app.get("/v1/endpoints/:uid", async (req) => {
    const key = requireApiKey(app, req, "read");
    const { uid } = req.params as { uid: string };
    const endpoint = endpointBelongsToOrg(db, key.organization_id, uid);
    if (!endpoint) throw notFound("Endpoint not found.");
    return serializeEndpointRow(endpoint as unknown as Record<string, unknown>);
  });

  app.patch("/v1/endpoints/:uid", async (req) => {
    const key = requireApiKey(app, req, "ingest");
    const { uid } = req.params as { uid: string };
    const endpoint = endpointBelongsToOrg(db, key.organization_id, uid);
    if (!endpoint) throw notFound("Endpoint not found.");
    const body = endpointPatchSchema.parse(req.body);
    if (body.url) await resolveAndValidateUrl(body.url, ssrfOptions());

    db.prepare(
      `UPDATE endpoints SET description=COALESCE(?, description), status=COALESCE(?, status), url=COALESCE(?, url),
       event_types_json=COALESCE(?, event_types_json), updated_at=? WHERE id=?`,
    ).run(
      body.description ?? null,
      body.status ?? null,
      body.url ?? null,
      body.event_types ? JSON.stringify(body.event_types) : null,
      new Date().toISOString(),
      endpoint.id,
    );
    const updated = endpointBelongsToOrg(db, key.organization_id, uid);
    return { id: updated!.uid, status: updated!.status };
  });

  app.delete("/v1/endpoints/:uid", async (req, reply) => {
    const key = requireApiKey(app, req, "ingest");
    const { uid } = req.params as { uid: string };
    const endpoint = endpointBelongsToOrg(db, key.organization_id, uid);
    if (!endpoint) throw notFound("Endpoint not found.");
    const now = new Date().toISOString();
    db.prepare(
      "UPDATE endpoints SET status='disabled', disabled_reason='deleted', disabled_at=?, updated_at=? WHERE id=?",
    ).run(now, now, endpoint.id);
    return reply.status(204).send();
  });
}

function resolveApplicationId(
  app: FastifyInstance,
  organizationId: number,
  applicationUid?: string | null,
): number | null {
  if (!applicationUid) return null;
  const row = app.deps.db
    .prepare("SELECT id FROM applications WHERE organization_id=? AND uid=?")
    .get(organizationId, applicationUid) as { id: number } | undefined;
  if (!row) throw notFound("Application not found.");
  return row.id;
}

function serializeEndpointRow(row: Record<string, unknown>) {
  return {
    id: row.uid,
    description: row.description,
    url: row.url,
    status: row.status,
    disabled_reason: row.disabled_reason ?? null,
    consecutive_failures: row.consecutive_failures,
    event_types: JSON.parse(String(row.event_types_json)),
    connector_type: row.connector_type ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
