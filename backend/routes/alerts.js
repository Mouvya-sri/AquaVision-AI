import express from "express";
import { requireAuth } from "../middleware/auth.js";

/**
 * Create Express router for user-scoped alerts and workspace notifications.
 */
export function createAlertsRouter({ db }) {
  const router = express.Router();

  const listAlertsStmt = db.prepare(`
    SELECT id, analysis_id, severity, title, message, is_read, created_at
    FROM alerts
    WHERE user_id = ?
    ORDER BY created_at DESC, id DESC
    LIMIT 50
  `);

  const markReadStmt = db.prepare(
    "UPDATE alerts SET is_read = 1 WHERE id = ? AND user_id = ?",
  );

  const markAllReadStmt = db.prepare(
    "UPDATE alerts SET is_read = 1 WHERE user_id = ? AND is_read = 0",
  );

  const deleteAlertStmt = db.prepare(
    "DELETE FROM alerts WHERE id = ? AND user_id = ?",
  );

  function serializeAlert(row) {
    return {
      id: row.id,
      analysisId: row.analysis_id,
      severity: row.severity,
      title: row.title,
      message: row.message,
      isRead: Boolean(row.is_read),
      createdAt: row.created_at,
    };
  }

  router.get("/", requireAuth, (req, res) => {
    const rows = listAlertsStmt.all(req.user.id);
    const alerts = rows.map(serializeAlert);
    const unreadCount = alerts.filter((a) => !a.isRead).length;
    return res.status(200).json({ alerts, unreadCount });
  });

  router.patch("/:id/read", requireAuth, (req, res) => {
    const alertId = Number(req.params.id);
    if (!Number.isInteger(alertId) || alertId <= 0) {
      return res.status(400).json({ error: "Invalid alert ID." });
    }
    const result = markReadStmt.run(alertId, req.user.id);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Alert not found." });
    }
    return res.status(200).json({ updated: true, id: alertId });
  });

  router.post("/read-all", requireAuth, (req, res) => {
    markAllReadStmt.run(req.user.id);
    return res.status(200).json({ updated: true });
  });

  router.delete("/:id", requireAuth, (req, res) => {
    const alertId = Number(req.params.id);
    if (!Number.isInteger(alertId) || alertId <= 0) {
      return res.status(400).json({ error: "Invalid alert ID." });
    }
    const result = deleteAlertStmt.run(alertId, req.user.id);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Alert not found." });
    }
    return res.status(200).json({ deleted: true, id: alertId });
  });

  return router;
}
