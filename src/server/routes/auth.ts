import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  hashPassword,
  verifyPassword,
  normalizeEmail,
  isValidEmail,
  validatePassword,
  createToken,
  hashToken,
  slugify,
} from "../lib/auth.js";
import {
  createSession,
  setSessionCookie,
  clearSessionCookie,
  getSessionUser,
  getCookieName,
  deleteSession,
} from "../lib/session.js";
import { nowIso, transaction } from "../db/database.js";
import { badRequest, conflict, unauthorized } from "../lib/errors.js";
import { buildPasswordResetEmail } from "../lib/mailer.js";

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
  organizationName: z.string().trim().min(2).max(80),
});

const loginSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
});

const forgotSchema = z.object({ email: z.string().trim().min(1).max(254) });
const resetSchema = z.object({ token: z.string().min(1).max(500), password: z.string().min(1).max(200) });

function safeUser(row: { id: number; name: string; email: string; created_at: string }) {
  return { id: row.id, name: row.name, email: row.email, createdAt: row.created_at };
}

const authLimit = (app: FastifyInstance) => ({
  config: { rateLimit: { max: app.deps.config.rateLimitAuthPerMinute, timeWindow: "1 minute" } },
});

export function registerAuthRoutes(app: FastifyInstance): void {
  const db = app.deps.db;

  app.post("/api/auth/register", authLimit(app), async (req, reply) => {
    const body = registerSchema.parse(req.body);
    const email = normalizeEmail(body.email);
    if (!isValidEmail(email)) throw badRequest("Invalid email.");
    const pwErr = validatePassword(body.password);
    if (pwErr) throw badRequest(pwErr);
    const name = body.name.trim();
    const orgName = body.organizationName.trim();
    if (name.length < 2) throw badRequest("Name is required.");
    if (orgName.length < 2) throw badRequest("Organization name is required.");

    const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: number } | undefined;
    if (existing) throw conflict("This email is already registered.", "email_exists");

    const baseSlug = slugify(orgName) || "org";
    let slug = baseSlug;
    for (let i = 2; i < 100; i++) {
      const hit = db.prepare("SELECT id FROM organizations WHERE slug = ?").get(slug) as { id: number } | undefined;
      if (!hit) break;
      slug = `${baseSlug}-${i}`;
    }

    const passwordHash = hashPassword(body.password);
    const now = nowIso();
    const userId = transaction(db, () => {
      const userRes = db
        .prepare("INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)")
        .run(name, email, passwordHash, now);
      const userId = Number(userRes.lastInsertRowid);
      const orgRes = db
        .prepare("INSERT INTO organizations (name, slug, created_at) VALUES (?, ?, ?)")
        .run(orgName, slug, now);
      const orgId = Number(orgRes.lastInsertRowid);
      db.prepare("INSERT INTO memberships (organization_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)").run(
        orgId,
        userId,
        now,
      );
      return userId;
    });

    const token = createSession(db, userId);
    setSessionCookie(reply, token);
    const user = db.prepare("SELECT id, name, email, created_at FROM users WHERE id = ?").get(userId) as {
      id: number;
      name: string;
      email: string;
      created_at: string;
    };
    return reply.status(201).send({ user: safeUser(user) });
  });

  app.post("/api/auth/login", authLimit(app), async (req, reply) => {
    const body = loginSchema.parse(req.body);
    const email = normalizeEmail(body.email);
    const row = db
      .prepare("SELECT id, name, email, password_hash, created_at FROM users WHERE email = ?")
      .get(email) as { id: number; name: string; email: string; password_hash: string; created_at: string } | undefined;
    if (!row || !verifyPassword(body.password, row.password_hash)) {
      throw unauthorized("Invalid email or password.");
    }
    const token = createSession(db, row.id);
    setSessionCookie(reply, token);
    return reply.send({ user: safeUser(row) });
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const token = req.cookies[getCookieName()];
    deleteSession(db, token);
    clearSessionCookie(reply);
    return reply.send({ ok: true });
  });

  app.get("/api/auth/me", async (req, reply) => {
    const session = getSessionUser(db, req.cookies[getCookieName()]);
    if (!session) return reply.send({ user: null, organization: null, membership: null });
    const user = db.prepare("SELECT id, name, email, created_at FROM users WHERE id = ?").get(session.userId) as
      { id: number; name: string; email: string; created_at: string } | undefined;
    if (!user) {
      clearSessionCookie(reply);
      return reply.send({ user: null, organization: null, membership: null });
    }
    const membership = db
      .prepare(
        `SELECT m.role, m.organization_id, o.name as organization_name, o.slug as organization_slug
       FROM memberships m JOIN organizations o ON o.id = m.organization_id
       WHERE m.user_id = ? ORDER BY m.id ASC LIMIT 1`,
      )
      .get(user.id) as
      { role: string; organization_id: number; organization_name: string; organization_slug: string } | undefined;
    return reply.send({
      user: safeUser(user),
      organization: membership
        ? { id: membership.organization_id, name: membership.organization_name, slug: membership.organization_slug }
        : null,
      membership: membership ? { role: membership.role } : null,
    });
  });

  app.post("/api/auth/forgot-password", authLimit(app), async (req, reply) => {
    const body = forgotSchema.parse(req.body);
    const email = normalizeEmail(body.email);
    const user = db.prepare("SELECT id, name, email FROM users WHERE email = ?").get(email) as
      { id: number; name: string; email: string } | undefined;
    if (user) {
      const rawToken = createToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      db.prepare("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL").run(user.id);
      db.prepare(
        "INSERT INTO password_resets (user_id, token_hash, expires_at, used_at, created_at) VALUES (?, ?, ?, NULL, ?)",
      ).run(user.id, tokenHash, expiresAt, nowIso());
      const resetUrl = `${app.deps.config.baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const mail = buildPasswordResetEmail({ name: user.name, resetUrl, expiresMinutes: 60 });
      await app.deps.mailer.send({ to: user.email, ...mail });
    }
    return reply.send({ ok: true, message: "If the email is registered, you will receive a reset link." });
  });

  app.post("/api/auth/reset-password", authLimit(app), async (req, reply) => {
    const body = resetSchema.parse(req.body);
    const pwErr = validatePassword(body.password);
    if (pwErr) throw badRequest(pwErr);
    const tokenHash = hashToken(body.token);
    const row = db
      .prepare(`SELECT pr.id, pr.user_id, pr.expires_at, pr.used_at FROM password_resets pr WHERE pr.token_hash = ?`)
      .get(tokenHash) as { id: number; user_id: number; expires_at: string; used_at: string | null } | undefined;
    if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
      throw badRequest("This reset link is invalid or expired.", "reset_invalid");
    }
    const passwordHash = hashPassword(body.password);
    transaction(db, () => {
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, row.user_id);
      db.prepare("UPDATE password_resets SET used_at = ? WHERE id = ?").run(nowIso(), row.id);
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(row.user_id);
    });
    return reply.send({ ok: true, message: "Password reset. Sign in with your new password." });
  });
}
