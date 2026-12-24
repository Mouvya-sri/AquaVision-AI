import express from "express";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import { generateOpaqueToken, hashToken, normalizeEmail, sanitizeUser } from "../utils/crypto.js";
import {
  validateEmail,
  validateLoginPayload,
  validateRegistrationPayload,
  validateResetPayload,
} from "../utils/validation.js";
import { getSessionCookieOptions, requireAuth, SESSION_COOKIE_NAME } from "../middleware/auth.js";

// Precomputed dummy hash so failed email lookups still execute bcrypt.compare.
const DUMMY_BCRYPT_HASH = bcrypt.hashSync("AquaSentinelDummyComparison!9", 10);

/**
 * Create Express router for authentication and password reset endpoints.
 */
export function createAuthRouter({ db, config, mailService }) {
  const router = express.Router();

  const authLimiter = config.disableRateLimit
    ? (_req, _res, next) => next()
    : rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 30,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: "Too many authentication attempts. Please wait a few minutes and try again." },
      });

  const resetLimiter = config.disableRateLimit
    ? (_req, _res, next) => next()
    : rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 12,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: "Too many password reset requests. Please try again later." },
      });

  const findUserByEmailStmt = db.prepare(`
    SELECT
      id, full_name, email, password_hash, role, station,
      default_enhance, default_color_recover, default_sharpen, default_compare,
      created_at, updated_at
    FROM users
    WHERE email = ?
  `);
  const insertUserStmt = db.prepare(`
    INSERT INTO users (full_name, email, password_hash, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `);
  const insertWelcomeAlertStmt = db.prepare(`
    INSERT INTO alerts (user_id, analysis_id, severity, title, message, is_read, created_at)
    VALUES (?, NULL, 'info', ?, ?, 0, ?)
  `);
  const insertSessionStmt = db.prepare(`
    INSERT INTO sessions (token_hash, user_id, expires_at, created_at, user_agent, ip_address)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const deleteSessionByHashStmt = db.prepare("DELETE FROM sessions WHERE token_hash = ?");
  const deleteUserSessionsStmt = db.prepare("DELETE FROM sessions WHERE user_id = ?");
  const invalidateResetTokensStmt = db.prepare(
    "UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
  );
  const insertResetTokenStmt = db.prepare(
    "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
  );
  const findResetTokenStmt = db.prepare(
    "SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?",
  );
  const markResetTokenUsedStmt = db.prepare(
    "UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL",
  );
  const updateUserPasswordStmt = db.prepare(
    "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
  );

  function issueSessionCookie(res, req, userId) {
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashToken(rawToken, config.sessionSecret);
    const now = new Date();
    const ttlMs = config.sessionTtlHours * 60 * 60 * 1000;
    const expiresAt = new Date(now.getTime() + ttlMs).toISOString();

    insertSessionStmt.run(
      tokenHash,
      userId,
      expiresAt,
      now.toISOString(),
      String(req.get("user-agent") ?? "").slice(0, 255),
      String(req.ip ?? "").slice(0, 64),
    );

    res.cookie(SESSION_COOKIE_NAME, rawToken, getSessionCookieOptions(config, ttlMs));
  }

  router.post("/register", authLimiter, async (req, res, next) => {
    try {
      const validation = validateRegistrationPayload(req.body);
      if (!validation.valid) {
        const firstError = Object.values(validation.fieldErrors)[0];
        return res.status(400).json({ error: firstError, fieldErrors: validation.fieldErrors });
      }

      const fullName = String(req.body.fullName).trim();
      const email = normalizeEmail(req.body.email);

      const existing = findUserByEmailStmt.get(email);
      if (existing) {
        return res.status(409).json({
          error: "An account with this email already exists.",
          fieldErrors: { email: "An account with this email already exists." },
        });
      }

      const passwordHash = await bcrypt.hash(String(req.body.password), config.bcryptRounds);
      const nowIso = new Date().toISOString();

      let result;
      try {
        result = insertUserStmt.run(fullName, email, passwordHash, nowIso, nowIso);
      } catch (err) {
        if (String(err?.message).includes("UNIQUE")) {
          return res.status(409).json({
            error: "An account with this email already exists.",
            fieldErrors: { email: "An account with this email already exists." },
          });
        }
        throw err;
      }

      const userId = Number(result.lastInsertRowid);
      insertWelcomeAlertStmt.run(
        userId,
        "Workspace initialized",
        "Upload an underwater image or video in Analyze to run enhancement and save field records.",
        nowIso,
      );

      const createdUser = {
        id: userId,
        full_name: fullName,
        email,
        role: "Marine Researcher",
        station: "FIELD STATION 07",
        default_enhance: 1,
        default_color_recover: 1,
        default_sharpen: 1,
        default_compare: 1,
        created_at: nowIso,
        updated_at: nowIso,
      };

      issueSessionCookie(res, req, userId);
      return res.status(201).json({ user: sanitizeUser(createdUser) });
    } catch (err) {
      return next(err);
    }
  });

  router.post("/login", authLimiter, async (req, res, next) => {
    try {
      const validation = validateLoginPayload(req.body);
      if (!validation.valid) {
        const firstError = Object.values(validation.fieldErrors)[0];
        return res.status(400).json({ error: firstError, fieldErrors: validation.fieldErrors });
      }

      const email = normalizeEmail(req.body.email);
      const password = String(req.body.password);
      const userRow = findUserByEmailStmt.get(email);

      const hashToCheck = userRow ? userRow.password_hash : DUMMY_BCRYPT_HASH;
      const passwordMatches = await bcrypt.compare(password, hashToCheck);

      if (!userRow || !passwordMatches) {
        return res.status(401).json({ error: "Invalid email or password." });
      }

      issueSessionCookie(res, req, userRow.id);
      return res.status(200).json({ user: sanitizeUser(userRow) });
    } catch (err) {
      return next(err);
    }
  });

  router.post("/logout", (req, res) => {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (rawToken && typeof rawToken === "string") {
      deleteSessionByHashStmt.run(hashToken(rawToken, config.sessionSecret));
    }
    res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions(config));
    return res.status(200).json({ message: "Logged out successfully." });
  });

  router.get("/me", requireAuth, (req, res) => {
    return res.status(200).json({ user: req.user });
  });

  router.post("/forgot-password", resetLimiter, async (req, res, next) => {
    try {
      const emailErr = validateEmail(req.body?.email);
      if (emailErr) {
        return res.status(400).json({ error: emailErr, fieldErrors: { email: emailErr } });
      }

      const email = normalizeEmail(req.body.email);
      const userRow = findUserByEmailStmt.get(email);

      if (userRow) {
        const now = new Date();
        const nowIso = now.toISOString();
        const rawToken = generateOpaqueToken(32);
        const tokenHash = hashToken(rawToken, config.sessionSecret);
        const expiresAt = new Date(
          now.getTime() + config.resetTokenTtlMinutes * 60 * 1000,
        ).toISOString();

        db.exec("BEGIN IMMEDIATE");
        try {
          invalidateResetTokensStmt.run(nowIso, userRow.id);
          insertResetTokenStmt.run(tokenHash, userRow.id, expiresAt, nowIso);
          db.exec("COMMIT");
        } catch (err) {
          db.exec("ROLLBACK");
          throw err;
        }

        const baseOrigin = config.clientOrigin.replace(/\/$/, "");
        const resetUrl = `${baseOrigin}/reset-password?token=${encodeURIComponent(rawToken)}`;

        await mailService.sendPasswordResetEmail({
          to: userRow.email,
          fullName: userRow.full_name,
          resetUrl,
          token: rawToken,
          expiresMinutes: config.resetTokenTtlMinutes,
        });
      }

      return res.status(200).json({
        message: "If an account with that email exists, a password reset link has been sent.",
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get("/reset-password/validate", (req, res) => {
    const rawToken = String(req.query?.token ?? "").trim();
    if (!rawToken) {
      return res.status(400).json({ valid: false, error: "Reset token is missing." });
    }

    const tokenHash = hashToken(rawToken, config.sessionSecret);
    const tokenRow = findResetTokenStmt.get(tokenHash);
    if (!tokenRow || tokenRow.used_at !== null || tokenRow.expires_at <= new Date().toISOString()) {
      return res.status(400).json({
        valid: false,
        error: "This password reset link is invalid or has expired.",
      });
    }

    return res.status(200).json({ valid: true });
  });

  router.post("/reset-password", resetLimiter, async (req, res, next) => {
    try {
      const validation = validateResetPayload(req.body);
      if (!validation.valid) {
        const firstError = Object.values(validation.fieldErrors)[0];
        return res.status(400).json({ error: firstError, fieldErrors: validation.fieldErrors });
      }

      const tokenHash = hashToken(String(req.body.token).trim(), config.sessionSecret);
      const tokenRow = findResetTokenStmt.get(tokenHash);
      const nowIso = new Date().toISOString();

      if (!tokenRow || tokenRow.used_at !== null || tokenRow.expires_at <= nowIso) {
        return res.status(400).json({
          error: "This password reset link is invalid or has expired.",
        });
      }

      const newPasswordHash = await bcrypt.hash(String(req.body.password), config.bcryptRounds);

      db.exec("BEGIN IMMEDIATE");
      try {
        const markResult = markResetTokenUsedStmt.run(nowIso, tokenRow.id);
        if (markResult.changes !== 1) {
          db.exec("ROLLBACK");
          return res.status(400).json({
            error: "This password reset link has already been used.",
          });
        }
        updateUserPasswordStmt.run(newPasswordHash, nowIso, tokenRow.user_id);
        deleteUserSessionsStmt.run(tokenRow.user_id);
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }

      res.clearCookie(SESSION_COOKIE_NAME, getSessionCookieOptions(config));
      return res.status(200).json({
        message: "Your password has been reset. You can now log in with your new password.",
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
