import type { FastifyReply, FastifyRequest } from "fastify";
import type { Db } from "../db/database.js";
import { createToken, hashToken } from "./auth.js";
import { nowIso } from "../db/database.js";
import { unauthorized } from "./errors.js";

const COOKIE_NAME = "hookline_session";
const SESSION_DAYS = 14;

export function getCookieName(): string {
  return COOKIE_NAME;
}

export function createSession(db: Db, userId: number): string {
  const token = createToken(32);
  const tokenHash = hashToken(token);
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)").run(
    userId,
    tokenHash,
    expires,
    nowIso(),
  );
  return token;
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: false,
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(COOKIE_NAME, { path: "/" });
}

export function getSessionUser(db: Db, token: string | undefined): { userId: number; sessionId: number } | null {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.id as session_id, s.user_id, s.expires_at
       FROM sessions s
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as { session_id: number; user_id: number; expires_at: string } | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(row.session_id);
    return null;
  }
  return { userId: row.user_id, sessionId: row.session_id };
}

export function requireAuth(db: Db, req: FastifyRequest): { userId: number; sessionId: number } {
  const session = getSessionUser(db, req.cookies[COOKIE_NAME]);
  if (!session) throw unauthorized();
  return session;
}

export function deleteSession(db: Db, token: string | undefined): void {
  if (!token) return;
  const tokenHash = hashToken(token);
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}
