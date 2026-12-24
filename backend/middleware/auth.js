import { hashToken, sanitizeUser } from "../utils/crypto.js";

export const SESSION_COOKIE_NAME = "aquasentinel_session";

/**
 * Shared cookie attributes for setting and clearing the session cookie.
 */
export function getSessionCookieOptions(config, maxAgeMs) {
  const isLocalHttp = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(config.clientOrigin || "");
  const options = {
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProd && !isLocalHttp,
    path: "/",
  };
  if (typeof maxAgeMs === "number") {
    options.maxAge = maxAgeMs;
  }
  return options;
}

/**
 * Middleware that resolves the active session cookie against SQLite and populates req.user.
 */
export function attachSession(db, config) {
  const lookupStmt = db.prepare(`
    SELECT
      s.id AS session_id,
      s.expires_at AS session_expires_at,
      u.id AS id,
      u.full_name AS full_name,
      u.email AS email,
      u.role AS role,
      u.station AS station,
      u.default_enhance AS default_enhance,
      u.default_color_recover AS default_color_recover,
      u.default_sharpen AS default_sharpen,
      u.default_compare AS default_compare,
      u.created_at AS created_at,
      u.updated_at AS updated_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `);

  const deleteSessionStmt = db.prepare("DELETE FROM sessions WHERE id = ?");

  return function sessionMiddleware(req, res, next) {
    req.user = null;
    req.sessionId = null;

    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (!rawToken || typeof rawToken !== "string") {
      return next();
    }

    const tokenHash = hashToken(rawToken, config.sessionSecret);
    const row = lookupStmt.get(tokenHash);

    if (!row) {
      res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions(config));
      return next();
    }

    if (row.session_expires_at <= new Date().toISOString()) {
      deleteSessionStmt.run(row.session_id);
      res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions(config));
      return next();
    }

    req.user = sanitizeUser(row);
    req.sessionId = row.session_id;
    return next();
  };
}

/**
 * Route guard rejecting unauthenticated requests with 401.
 */
export function requireAuth(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      error: "Authentication required. Please log in to continue.",
    });
  }
  return next();
}
