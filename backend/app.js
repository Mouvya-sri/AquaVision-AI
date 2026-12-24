import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import multer from "multer";
import { loadConfig } from "./config.js";
import { initDatabase } from "./db.js";
import { attachSession, requireAuth } from "./middleware/auth.js";
import { createAuthRouter } from "./routes/auth.js";
import { createAccountRouter } from "./routes/account.js";
import { createAnalysesRouter } from "./routes/analyses.js";
import { createAlertsRouter } from "./routes/alerts.js";
import { createMailService } from "./services/mail.js";
import { ENHANCEMENT_PRESETS } from "./services/enhancement.js";
import { getDetectionCapabilities } from "./services/detection.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Construct the configured Express application and SQLite database handle.
 */
export function createApp(overrides = {}) {
  const config = loadConfig(overrides);
  fs.mkdirSync(config.uploadDir, { recursive: true });

  const db = overrides.db ?? initDatabase(config.databasePath);
  const mailService = overrides.mailService ?? createMailService(config);

  const app = express();
  app.set("trust proxy", 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );

  app.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin && origin === config.clientOrigin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    }
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    return next();
  });

  app.use(express.json({ limit: "64kb" }));
  app.use(cookieParser());
  app.use(attachSession(db, config));

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      ok: true,
      status: "ok",
      service: "AquaSentinel API",
      time: new Date().toISOString(),
    });
  });

  app.get("/api/system/capabilities", requireAuth, (_req, res) => {
    res.status(200).json({
      sharpActive: true,
      maxUploadMb: 100,
      presets: Object.values(ENHANCEMENT_PRESETS),
      detection: getDetectionCapabilities(config),
      smtpConfigured: Boolean(config.smtp?.host),
    });
  });

  app.use("/api/auth", createAuthRouter({ db, config, mailService }));
  app.use("/api/account", createAccountRouter({ db, config }));
  app.use("/api", createAnalysesRouter({ db, config }));
  app.use("/api/alerts", createAlertsRouter({ db }));

  // Protected media endpoint: only serves files belonging to an analysis owned by req.user.
  const findOwnedFileStmt = db.prepare(`
    SELECT id FROM analyses
    WHERE user_id = ? AND (original_filename = ? OR enhanced_filename = ?)
    LIMIT 1
  `);

  app.get("/uploads/:filename", requireAuth, (req, res) => {
    const safeName = path.basename(String(req.params.filename || ""));
    if (!safeName) {
      return res.status(400).json({ error: "Invalid filename." });
    }
    const owned = findOwnedFileStmt.get(req.user.id, safeName, safeName);
    if (!owned) {
      return res.status(404).json({ error: "Media file not found." });
    }
    const filePath = path.join(config.uploadDir, safeName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Media file missing on disk." });
    }
    return res.sendFile(filePath);
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  const distDir = path.resolve(__dirname, "..", "dist");
  if (config.isProd && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api|\/uploads).*/, (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.use((err, _req, res, _next) => {
    if (config.nodeEnv !== "test") {
      console.error("[AquaSentinel API Error]", err);
    }
    const status = err.status || (err instanceof multer.MulterError ? 400 : 500);
    const message =
      status < 500
        ? err.message
        : "An unexpected server error occurred. Please try again.";
    res.status(status).json({ error: message });
  });

  return { app, db, config };
}
