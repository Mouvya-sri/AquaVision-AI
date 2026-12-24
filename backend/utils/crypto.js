import crypto from "node:crypto";

/**
 * Generate a cryptographically secure random hex token.
 */
export function generateOpaqueToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("hex");
}

/**
 * Derive a deterministic HMAC-SHA256 digest so raw session/reset tokens are never persisted.
 */
export function hashToken(token, secret) {
  return crypto.createHmac("sha256", secret).update(String(token)).digest("hex");
}

/**
 * Normalize email addresses for case-insensitive lookup and uniqueness.
 */
export function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

/**
 * Strip sensitive columns (such as password_hash) before serializing a user record.
 */
export function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role || "Marine Researcher",
    station: row.station || "FIELD STATION 07",
    preferences: {
      enhance: Boolean(row.default_enhance ?? 1),
      colorRecover: Boolean(row.default_color_recover ?? 1),
      sharpen: Boolean(row.default_sharpen ?? 1),
      compare: Boolean(row.default_compare ?? 1),
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
