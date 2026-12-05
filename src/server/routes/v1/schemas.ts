import crypto from "node:crypto";
import { z } from "zod";

export const messageSchema = z.object({
  application_id: z.string().min(1).optional(),
  application_uid: z.string().min(1).optional(),
  event_type: z.string().min(1).max(128),
  payload: z.unknown().default({}),
});

export const endpointSchema = z.object({
  application_uid: z.string().min(1).optional().nullable(),
  description: z.string().max(200).default(""),
  url: z.string().url(),
  event_types: z.array(z.string().min(1).max(128)).default(["*"]),
  connector_type: z.string().min(1).optional().nullable(),
  connector_config: z.unknown().optional(),
});

export const endpointPatchSchema = z.object({
  description: z.string().max(200).optional(),
  status: z.enum(["active", "paused"]).optional(),
  url: z.string().url().optional(),
  event_types: z.array(z.string().min(1).max(128)).optional(),
});

export const recoverSchema = z.object({ since: z.string().min(1) });

export const applicationSchema = z.object({ name: z.string().min(1).max(120) });

export function newApplicationUid(): string {
  return `app_${crypto.randomBytes(10).toString("base64url")}`;
}
