import type { FastifyInstance, FastifyRequest } from "fastify";
import { hashToken } from "../../lib/auth.js";
import { forbidden, unauthorized } from "../../lib/errors.js";

export interface ApiKeyRow {
  id: number;
  organization_id: number;
  name: string;
  prefix: string;
  scopes: string;
  revoked_at: string | null;
}

function parseScopes(json: string): string[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function requireApiKey(app: FastifyInstance, req: FastifyRequest, neededScope?: string): ApiKeyRow {
  const auth = req.headers.authorization;
  if (!auth?.startsWith("Bearer ")) throw unauthorized("Missing Bearer token.");
  const token = auth.slice("Bearer ".length).trim();
  if (!token) throw unauthorized("Missing Bearer token.");
  const row = app.deps.db.prepare("SELECT * FROM api_keys WHERE key_hash = ?").get(hashToken(token)) as
    ApiKeyRow | undefined;
  if (!row || row.revoked_at) throw unauthorized("Invalid API key.");
  if (neededScope && !hasScope(row.scopes, neededScope)) throw forbidden("Missing scope: " + neededScope);
  app.deps.db.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").run(new Date().toISOString(), row.id);
  return row;
}

function hasScope(scopesJson: string, needed: string): boolean {
  const scopes = parseScopes(scopesJson);
  return scopes.includes(needed) || scopes.includes("*");
}
