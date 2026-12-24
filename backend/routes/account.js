import express from "express";
import bcrypt from "bcryptjs";
import { requireAuth } from "../middleware/auth.js";
import { sanitizeUser } from "../utils/crypto.js";
import {
  validatePasswordChangePayload,
  validateProfileUpdatePayload,
} from "../utils/validation.js";

/**
 * Create Express router for authenticated account profile, preferences, and password updates.
 */
export function createAccountRouter({ db, config }) {
  const router = express.Router();

  const findUserByIdStmt = db.prepare(`
    SELECT
      id, full_name, email, password_hash, role, station,
      default_enhance, default_color_recover, default_sharpen, default_compare,
      created_at, updated_at
    FROM users
    WHERE id = ?
  `);

  const activeSessionCountStmt = db.prepare(
    "SELECT COUNT(*) AS count FROM sessions WHERE user_id = ? AND expires_at > ?",
  );

  const analysisCountStmt = db.prepare(
    "SELECT COUNT(*) AS count FROM analyses WHERE user_id = ?",
  );

  const updateProfileStmt = db.prepare(`
    UPDATE users
    SET
      full_name = ?,
      role = ?,
      station = ?,
      default_enhance = ?,
      default_color_recover = ?,
      default_sharpen = ?,
      default_compare = ?,
      updated_at = ?
    WHERE id = ?
  `);

  const updatePasswordStmt = db.prepare(
    "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
  );

  const deleteOtherSessionsStmt = db.prepare(
    "DELETE FROM sessions WHERE user_id = ? AND id != ?",
  );

  const listSessionsStmt = db.prepare(`
    SELECT id, user_agent, ip_address, created_at, expires_at
    FROM sessions
    WHERE user_id = ? AND expires_at > ?
    ORDER BY created_at DESC, id DESC
  `);

  const deleteSingleSessionStmt = db.prepare(
    "DELETE FROM sessions WHERE id = ? AND user_id = ?",
  );

  router.get("/sessions", requireAuth, (req, res) => {
    const rows = listSessionsStmt.all(req.user.id, new Date().toISOString());
    const sessions = rows.map((row) => ({
      id: row.id,
      userAgent: row.user_agent || "Unknown client",
      ipAddress: row.ip_address || "Unknown IP",
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      isCurrent: row.id === req.sessionId,
    }));
    return res.status(200).json({ sessions });
  });

  router.delete("/sessions/:id", requireAuth, (req, res) => {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: "Invalid session ID." });
    }
    if (targetId === req.sessionId) {
      return res.status(400).json({
        error: "Use log out to end your current session.",
      });
    }
    const result = deleteSingleSessionStmt.run(targetId, req.user.id);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Session not found." });
    }
    return res.status(200).json({ revoked: true, id: targetId });
  });

  router.get("/", requireAuth, (req, res) => {
    const sessionStats = activeSessionCountStmt.get(req.user.id, new Date().toISOString());
    const analysisStats = analysisCountStmt.get(req.user.id);
    return res.status(200).json({
      user: req.user,
      stats: {
        activeSessions: sessionStats?.count ?? 1,
        totalAnalyses: analysisStats?.count ?? 0,
      },
    });
  });

  router.patch("/", requireAuth, (req, res, next) => {
    try {
      const validation = validateProfileUpdatePayload(req.body);
      if (!validation.valid) {
        const firstError = Object.values(validation.fieldErrors)[0];
        return res.status(400).json({ error: firstError, fieldErrors: validation.fieldErrors });
      }

      const fullName = String(req.body.fullName).trim();
      const role = String(req.body.role ?? "").trim() || "Marine Researcher";
      const station = String(req.body.station ?? "").trim() || "FIELD STATION 07";
      const prefs = req.body.preferences ?? {};
      const defaultEnhance = prefs.enhance === undefined ? (req.user.preferences.enhance ? 1 : 0) : prefs.enhance ? 1 : 0;
      const defaultColorRecover =
        prefs.colorRecover === undefined ? (req.user.preferences.colorRecover ? 1 : 0) : prefs.colorRecover ? 1 : 0;
      const defaultSharpen = prefs.sharpen === undefined ? (req.user.preferences.sharpen ? 1 : 0) : prefs.sharpen ? 1 : 0;
      const defaultCompare = prefs.compare === undefined ? (req.user.preferences.compare ? 1 : 0) : prefs.compare ? 1 : 0;

      const nowIso = new Date().toISOString();
      updateProfileStmt.run(
        fullName,
        role,
        station,
        defaultEnhance,
        defaultColorRecover,
        defaultSharpen,
        defaultCompare,
        nowIso,
        req.user.id,
      );

      const updatedRow = findUserByIdStmt.get(req.user.id);
      return res.status(200).json({
        user: sanitizeUser(updatedRow),
        message: "Profile and workspace preferences saved.",
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post("/password", requireAuth, async (req, res, next) => {
    try {
      const validation = validatePasswordChangePayload(req.body);
      if (!validation.valid) {
        const firstError = Object.values(validation.fieldErrors)[0];
        return res.status(400).json({ error: firstError, fieldErrors: validation.fieldErrors });
      }

      const userRow = findUserByIdStmt.get(req.user.id);
      if (!userRow) {
        return res.status(404).json({ error: "Account not found." });
      }

      const matches = await bcrypt.compare(String(req.body.currentPassword), userRow.password_hash);
      if (!matches) {
        return res.status(400).json({
          error: "Current password is incorrect.",
          fieldErrors: { currentPassword: "Current password is incorrect." },
        });
      }

      const newHash = await bcrypt.hash(String(req.body.newPassword), config.bcryptRounds);
      const nowIso = new Date().toISOString();
      updatePasswordStmt.run(newHash, nowIso, req.user.id);
      if (req.sessionId) {
        deleteOtherSessionsStmt.run(req.user.id, req.sessionId);
      }

      return res.status(200).json({
        message: "Password updated successfully. Other sessions have been signed out.",
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
