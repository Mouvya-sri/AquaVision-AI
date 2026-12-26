import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import express from "express";
import multer from "multer";
import sharp from "sharp";
import { requireAuth } from "../middleware/auth.js";
import { validateAnnotationPayload } from "../utils/validation.js";
import {
  enhanceImageFile,
  resolveEnhancementSettings,
} from "../services/enhancement.js";
import { runFastApiDetection } from "../services/detection.js";
import { enhanceVideoFile } from "../services/videoEnhancement.js";

const ALLOWED_STATUSES = new Set([
  "Enhanced · review",
  "Uploaded · review",
  "Reviewed",
  "Review needed",
]);

function parseJsonSafe(raw, fallback = {}) {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return fallback;
  }
}

function csvEscape(value) {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function serializeAnnotation(row) {
  return {
    id: row.id,
    analysisId: row.analysis_id,
    label: row.label,
    category: row.category,
    notes: row.notes || "",
    bboxX: row.bbox_x ?? null,
    bboxY: row.bbox_y ?? null,
    bboxW: row.bbox_w ?? null,
    bboxH: row.bbox_h ?? null,
    confidence: row.confidence ?? null,
    source: row.source || "manual",
    createdAt: row.created_at,
  };
}

function serializeAnalysis(row, annotationsCount = 0) {
  const settings = parseJsonSafe(row.settings_json, {});
  const metrics = parseJsonSafe(row.metrics_json, {});
  const activityType = row.activity_type ||
    (row.kind === "Video"
      ? "Video Analysis"
      : row.detection_status !== "model_not_configured"
        ? "Object Detection"
        : row.enhancement === "processed"
          ? "Image Enhancement"
          : "Image Analysis");

  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    activityType,
    processingStatus: row.processing_status || "completed",
    date: new Date(row.created_at).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: row.status,
    enhancement: row.enhancement,
    detectionStatus: row.detection_status,
    quality: row.quality_label,
    objects: annotationsCount,
    annotationsCount,
    originalUrl: `/uploads/${row.original_filename}`,
    enhancedUrl: row.enhanced_filename ? `/uploads/${row.enhanced_filename}` : null,
    annotatedUrl: row.annotated_filename ? `/uploads/${row.annotated_filename}` : null,
    thumbnailUrl: row.thumbnail_filename ? `/uploads/${row.thumbnail_filename}` : null,
    mimeType: row.mime_type,
    fileSize: row.file_size,
    width: row.width,
    height: row.height,
    durationSeconds: row.duration_seconds ?? null,
    settings,
    metrics,
    notes: row.notes || "",
    note:
      row.kind === "Image" && row.enhancement === "processed"
        ? "Image enhancement uses an underwater CV pipeline (noise-gated fast guided denoising, UDCP backscatter dehazing, Ancuti red-channel recovery, highlight-safe color balance, 2D CLAHE adaptive contrast, and anti-ringing Gaussian Richardson-Lucy deblurring). Metrics are computed directly from the original and saved output images."
        : "Media stored persistently in SQLite. Automated object detection requires a configured vision endpoint; manual observations are persisted with optional bounding boxes.",
  };
}

/**
 * Create Express router for user-scoped underwater media uploads, enhancement, annotations, detection, and reports.
 */
export function createAnalysesRouter({ db, config }) {
  const router = express.Router();

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, config.uploadDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 100 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      const ok = file.mimetype.startsWith("image/") || file.mimetype.startsWith("video/");
      if (!ok) {
        const err = new Error("Only image and video uploads are supported.");
        err.status = 400;
        return cb(err, false);
      }
      return cb(null, true);
    },
  });

  const listAnalysesStmt = db.prepare(`
    SELECT
      a.*,
      (SELECT COUNT(*) FROM analysis_annotations aa WHERE aa.analysis_id = a.id) AS annotations_count
    FROM analyses a
    WHERE a.user_id = ?
    ORDER BY a.created_at DESC
  `);

  const findAnalysisStmt = db.prepare(`
    SELECT
      a.*,
      (SELECT COUNT(*) FROM analysis_annotations aa WHERE aa.analysis_id = a.id) AS annotations_count
    FROM analyses a
    WHERE a.id = ? AND a.user_id = ?
  `);

  const insertAnalysisStmt = db.prepare(`
    INSERT INTO analyses (
      id, user_id, name, kind, status, enhancement, detection_status, quality_label,
      original_filename, enhanced_filename, annotated_filename, activity_type, processing_status,
      mime_type, file_size, width, height, settings_json, metrics_json, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const updateAnalysisMetaStmt = db.prepare(`
    UPDATE analyses SET status = ?, notes = ?, updated_at = ? WHERE id = ? AND user_id = ?
  `);

  const updateAnalysisEnhancementStmt = db.prepare(`
    UPDATE analyses
    SET status = ?, enhancement = ?, quality_label = ?, enhanced_filename = ?,
        width = COALESCE(?, width), height = COALESCE(?, height),
        settings_json = ?, metrics_json = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `);

  const updateDetectionStatusStmt = db.prepare(`
    UPDATE analyses
    SET detection_status = ?, annotated_filename = ?, activity_type = 'Object Detection',
        processing_status = ?, metrics_json = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `);

  const deleteAnalysisStmt = db.prepare(
    "DELETE FROM analyses WHERE id = ? AND user_id = ?",
  );

  const listAnnotationsStmt = db.prepare(`
    SELECT id, analysis_id, label, category, notes, bbox_x, bbox_y, bbox_w, bbox_h, confidence, source, created_at
    FROM analysis_annotations
    WHERE analysis_id = ? AND user_id = ?
    ORDER BY created_at DESC, id DESC
  `);

  const findAnnotationStmt = db.prepare(`
    SELECT id, analysis_id, label, category, notes, bbox_x, bbox_y, bbox_w, bbox_h, confidence, source, created_at
    FROM analysis_annotations
    WHERE id = ? AND analysis_id = ? AND user_id = ?
  `);

  const insertAnnotationStmt = db.prepare(`
    INSERT INTO analysis_annotations (
      analysis_id, user_id, label, category, notes,
      bbox_x, bbox_y, bbox_w, bbox_h, confidence, source, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const updateAnnotationStmt = db.prepare(`
    UPDATE analysis_annotations
    SET label = ?, category = ?, notes = ?, bbox_x = ?, bbox_y = ?, bbox_w = ?, bbox_h = ?
    WHERE id = ? AND analysis_id = ? AND user_id = ?
  `);

  const deleteAnnotationStmt = db.prepare(
    "DELETE FROM analysis_annotations WHERE id = ? AND analysis_id = ? AND user_id = ?",
  );
  const deleteAiAnnotationsStmt = db.prepare(
    "DELETE FROM analysis_annotations WHERE analysis_id = ? AND user_id = ? AND source = 'ai'",
  );

  const insertAlertStmt = db.prepare(`
    INSERT INTO alerts (user_id, analysis_id, severity, title, message, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?)
  `);

  const unreadAlertsCountStmt = db.prepare(
    "SELECT COUNT(*) AS count FROM alerts WHERE user_id = ? AND is_read = 0",
  );

  function filterAndSortAnalyses(userId, query) {
    const search = String(query.search ?? "").trim().toLowerCase();
    const kindFilter = String(query.kind ?? "All");
    const statusFilter = String(query.status ?? "All");
    const moduleFilter = String(query.module ?? "All Activities");
    const dateFrom = String(query.dateFrom ?? "").trim();
    const dateTo = String(query.dateTo ?? "").trim();
    const processingFilter = String(query.processingStatus ?? "All");
    const sort = String(query.sort ?? "newest");

    const allRows = listAnalysesStmt.all(userId);
    const allAnalyses = allRows.map((row) => serializeAnalysis(row, row.annotations_count ?? 0));

    const filtered = allAnalyses.filter((item) => {
      if (moduleFilter !== "All Activities" && item.activityType !== moduleFilter) return false;
      if (kindFilter !== "All" && item.kind !== kindFilter) return false;
      if (statusFilter === "Review" && !item.status.toLowerCase().includes("review")) return false;
      if (statusFilter === "Reviewed" && item.status !== "Reviewed") return false;
      if (processingFilter !== "All" && item.processingStatus !== processingFilter) return false;
      if (dateFrom && item.createdAt.slice(0, 10) < dateFrom) return false;
      if (dateTo && item.createdAt.slice(0, 10) > dateTo) return false;
      if (search) {
        const hay = `${item.id} ${item.name} ${item.kind} ${item.activityType} ${item.status} ${item.notes}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    if (sort === "oldest") {
      filtered.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } else if (sort === "name") {
      filtered.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sort === "size") {
      filtered.sort((a, b) => (b.fileSize || 0) - (a.fileSize || 0));
    }

    return { allAnalyses, filtered };
  }

  router.get("/analyses", requireAuth, (req, res, next) => {
    try {
      const { allAnalyses, filtered } = filterAndSortAnalyses(req.user.id, req.query);
      const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : null;
      const rawOffset = req.query.offset !== undefined ? Number(req.query.offset) : 0;

      const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
      const limit =
        rawLimit !== null && Number.isFinite(rawLimit) && rawLimit > 0
          ? Math.min(100, Math.floor(rawLimit))
          : null;

      const paginated = limit !== null ? filtered.slice(offset, offset + limit) : filtered.slice(offset);
      const unreadAlerts = unreadAlertsCountStmt.get(req.user.id)?.count ?? 0;

      const summary = {
        total: allAnalyses.length,
        images: allAnalyses.filter((a) => a.kind === "Image").length,
        videos: allAnalyses.filter((a) => a.kind === "Video").length,
        imageAnalyses: allAnalyses.filter((a) => a.activityType === "Image Analysis").length,
        imageEnhancements: allAnalyses.filter((a) => a.activityType === "Image Enhancement").length,
        objectDetections: allAnalyses.filter((a) => a.activityType === "Object Detection").length,
        videoAnalyses: allAnalyses.filter((a) => a.activityType === "Video Analysis").length,
        enhanced: allAnalyses.filter((a) => a.enhancement === "processed").length,
        needsReview: allAnalyses.filter((a) => a.status.toLowerCase().includes("review")).length,
        reviewed: allAnalyses.filter((a) => a.status === "Reviewed").length,
        totalAnnotations: allAnalyses.reduce((sum, a) => sum + (a.annotationsCount || 0), 0),
        unreadAlerts,
      };

      return res.status(200).json({
        analyses: paginated,
        summary,
        pagination: {
          total: allAnalyses.length,
          filteredTotal: filtered.length,
          limit: limit ?? filtered.length,
          offset,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get("/analyses/export", requireAuth, (req, res, next) => {
    try {
      const format = String(req.query.format ?? "csv").toLowerCase();
      if (format !== "csv" && format !== "json") {
        return res.status(400).json({ error: "Export format must be 'csv' or 'json'." });
      }

      const { filtered } = filterAndSortAnalyses(req.user.id, req.query);

      if (format === "json") {
        const exportRows = filtered.map((item) => ({
          ...item,
          annotations: listAnnotationsStmt.all(item.id, req.user.id).map(serializeAnnotation),
        }));
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Disposition", 'attachment; filename="aquasentinel-analyses.json"');
        return res.status(200).send(
          JSON.stringify(
            {
              exportedAt: new Date().toISOString(),
              operator: {
                fullName: req.user.fullName,
                email: req.user.email,
                station: req.user.station,
              },
              count: exportRows.length,
              analyses: exportRows,
            },
            null,
            2,
          ),
        );
      }

      const header = [
        "id",
        "name",
        "kind",
        "status",
        "enhancement",
        "detection_status",
        "annotations_count",
        "width",
        "height",
        "file_size_bytes",
        "preset",
        "contrast_delta",
        "red_balance_delta",
        "notes",
        "created_at",
      ];

      const lines = [header.join(",")];
      for (const item of filtered) {
        lines.push(
          [
            item.id,
            item.name,
            item.kind,
            item.status,
            item.enhancement,
            item.detectionStatus,
            item.annotationsCount,
            item.width ?? "",
            item.height ?? "",
            item.fileSize,
            item.settings?.preset ?? "",
            item.metrics?.contrastDelta ?? "",
            item.metrics?.redBalanceDelta ?? "",
            item.notes,
            item.createdAt,
          ]
            .map(csvEscape)
            .join(","),
        );
      }

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="aquasentinel-analyses.csv"');
      return res.status(200).send(lines.join("\n"));
    } catch (err) {
      return next(err);
    }
  });

  router.get("/analyses/:id", requireAuth, (req, res, next) => {
    try {
      const row = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!row) {
        return res.status(404).json({ error: "Analysis not found." });
      }
      const annotations = listAnnotationsStmt.all(row.id, req.user.id).map(serializeAnnotation);
      return res.status(200).json({
        analysis: serializeAnalysis(row, annotations.length),
        annotations,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get("/analyses/:id/download/:variant", requireAuth, async (req, res, next) => {
    try {
      const row = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!row) {
        return res.status(404).json({ error: "Analysis not found." });
      }

      const variant = String(req.params.variant || "original").toLowerCase();
      if (variant !== "original" && variant !== "enhanced" && variant !== "annotated") {
        return res.status(400).json({ error: "Variant must be 'original', 'enhanced', or 'annotated'." });
      }

      const targetFilename =
        variant === "enhanced"
          ? row.enhanced_filename
          : variant === "annotated"
            ? row.annotated_filename
            : row.original_filename;
      if (!targetFilename) {
        return res.status(404).json({ error: `${variant === "annotated" ? "Annotated" : variant === "enhanced" ? "Enhanced" : "Original"} file is not available for this analysis.` });
      }

      const filePath = path.join(config.uploadDir, path.basename(targetFilename));
      try {
        await fs.access(filePath);
      } catch {
        return res.status(404).json({ error: "Media file missing on disk." });
      }

      const base = path.parse(row.name).name || row.id;
      const downloadExt = path.extname(targetFilename) || path.extname(row.name);
      const downloadName =
        variant === "enhanced"
          ? `${base}-enhanced${downloadExt}`
          : variant === "annotated"
            ? `${base}-detection${downloadExt}`
            : row.name;

      return res.download(filePath, downloadName);
    } catch (err) {
      return next(err);
    }
  });

  router.post("/analyze", requireAuth, upload.single("media"), async (req, res, next) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Choose an image or video file first." });
      }

      const kind =
        req.body.kind === "Video" || req.file.mimetype.startsWith("video/") ? "Video" : "Image";

      const settings = resolveEnhancementSettings(req.body, req.user.preferences);

      const id = `AS-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
      let enhancedFilename = null;
      let enhancement = "not_applicable";
      let width = null;
      let height = null;
      let metrics = {};

      if (kind === "Image" && settings.enhance === false) {
        // Detection-only uploads still need source dimensions for correctly
        // scaling model bounding boxes onto the original image.
        try {
          const metadata = await sharp(req.file.path).metadata();
          width = metadata.width || null;
          height = metadata.height || null;
        } catch {
          // Keep the upload available; inference can still return normalized boxes.
        }
      }

      if (kind === "Image" && settings.enhance !== false) {
        try {
          const outputName = `${path.parse(req.file.filename).name}-enhanced.jpg`;
          const result = await enhanceImageFile({
            inputPath: req.file.path,
            outputPath: path.join(config.uploadDir, outputName),
            settings,
          });
          width = result.width;
          height = result.height;
          metrics = result.metrics || {};

          if (result.enhanced) {
            enhancedFilename = outputName;
            enhancement = "processed";
          } else {
            enhancement = "skipped";
          }
        } catch {
          enhancement = "unsupported_or_failed";
        }
      } else if (kind === "Video" && settings.enhance !== false) {
        const outputExt = ".mp4";
        const outputName = `${path.parse(req.file.filename).name}-enhanced${outputExt}`;
        try {
          const result = await enhanceVideoFile({
            inputPath: req.file.path,
            outputPath: path.join(config.uploadDir, outputName),
            settings,
          });
          enhancedFilename = outputName;
          enhancement = "processed";
          metrics = { processingMs: result.processingMs, outputBytes: result.outputBytes, method: "FFmpeg underwater video enhancement", preset: result.preset };
        } catch (error) {
          enhancement = "unsupported_or_failed";
          metrics = { error: error.message };
        }
      }

      const nowIso = new Date().toISOString();
      const status =
        enhancement === "processed" ? "Enhanced · review" : "Uploaded · review";
      const qualityLabel =
        enhancement === "processed" ? "Enhanced" : enhancement === "skipped" ? "Original" : "—";

      insertAnalysisStmt.run(
        id,
        req.user.id,
        req.file.originalname,
        kind,
        status,
        enhancement,
        "model_not_configured",
        qualityLabel,
        req.file.filename,
        enhancedFilename,
        null,
        kind === "Video" ? "Video Analysis" : enhancement === "processed" ? "Image Enhancement" : "Image Analysis",
        enhancement === "unsupported_or_failed" ? "completed_with_warning" : "completed",
        req.file.mimetype,
        req.file.size,
        width,
        height,
        JSON.stringify(settings),
        JSON.stringify(metrics),
        "",
        nowIso,
        nowIso,
      );

      if (enhancement === "processed") {
        insertAlertStmt.run(
          req.user.id,
          id,
          "success",
          kind === "Video" ? "Video enhancement completed" : "Image enhancement completed",
          `Enhanced "${req.file.originalname}" using ${settings.preset} preset with ${kind === "Video" ? "FFmpeg video filters" : "the image enhancement pipeline"}.`,
          nowIso,
        );
      } else if (enhancement === "unsupported_or_failed") {
        insertAlertStmt.run(
          req.user.id,
          id,
          "warning",
          "Enhancement could not run on file",
          `Saved "${req.file.originalname}" as original media. ${metrics.error || "The media stream could not be processed."}`,
          nowIso,
        );
      } else {
        insertAlertStmt.run(
          req.user.id,
          id,
          "info",
          kind === "Video" ? "Video uploaded for review" : "Image saved without enhancement",
          `Saved "${req.file.originalname}". Automated object detection awaits a configured vision model.`,
          nowIso,
        );
      }

      const savedRow = findAnalysisStmt.get(id, req.user.id);
      const analysis = serializeAnalysis(savedRow, 0);

      const message =
        enhancement === "processed"
          ? kind === "Video" ? "Video enhancement complete. The enhanced MP4 and original video are saved." : "Image enhancement complete and scan saved with real Sharp telemetry."
          : enhancement === "skipped"
            ? "Original image saved (enhancement toggle was off)."
            : enhancement === "unsupported_or_failed"
              ? "Original image saved, though enhancement could not process this file format."
              : kind === "Video" ? (enhancement === "unsupported_or_failed" ? `Video saved, but enhancement failed: ${metrics.error || "unknown error"}` : "Video uploaded and saved without enhancement.") : "Media uploaded and saved.";

      return res.status(201).json({ analysis, message });
    } catch (err) {
      return next(err);
    }
  });

  router.post("/analyses/:id/enhance", requireAuth, async (req, res, next) => {
    try {
      const existing = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!existing) {
        return res.status(404).json({ error: "Analysis not found." });
      }
      if (existing.kind !== "Image") {
        return res.status(400).json({ error: "Sharp image re-enhancement applies only to image analyses." });
      }

      const origPath = path.join(config.uploadDir, path.basename(existing.original_filename));
      try {
        await fs.access(origPath);
      } catch {
        return res.status(404).json({ error: "Original image file is missing on disk." });
      }

      const prevSettings = parseJsonSafe(existing.settings_json, {});
      const presetChanged = Boolean(req.body?.preset && req.body.preset !== prevSettings.preset);
      const baseSettings = presetChanged
        ? { compareResults: prevSettings.compareResults }
        : prevSettings;
      const settings = resolveEnhancementSettings(
        { ...baseSettings, ...req.body, enhance: req.body?.enhance ?? true },
        req.user.preferences,
      );

      const outputName = `${path.parse(existing.original_filename).name}-enhanced-${Date.now()}.jpg`;
      const result = await enhanceImageFile({
        inputPath: origPath,
        outputPath: path.join(config.uploadDir, outputName),
        settings,
      });

      if (existing.enhanced_filename) {
        await fs.rm(path.join(config.uploadDir, path.basename(existing.enhanced_filename)), {
          force: true,
        });
      }

      const nextEnhancement = result.enhanced ? "processed" : "skipped";
      const nextStatus = result.enhanced
        ? existing.status === "Reviewed"
          ? "Reviewed"
          : "Enhanced · review"
        : "Uploaded · review";
      const nextQuality = result.enhanced ? "Enhanced" : "Original";
      const nowIso = new Date().toISOString();

      updateAnalysisEnhancementStmt.run(
        nextStatus,
        nextEnhancement,
        nextQuality,
        result.enhanced ? outputName : null,
        result.width,
        result.height,
        JSON.stringify(settings),
        JSON.stringify(result.metrics || {}),
        nowIso,
        existing.id,
        req.user.id,
      );

      insertAlertStmt.run(
        req.user.id,
        existing.id,
        "success",
        "Image re-enhanced",
        `Re-processed "${existing.name}" with preset "${settings.preset}".`,
        nowIso,
      );

      const updated = findAnalysisStmt.get(existing.id, req.user.id);
      return res.status(200).json({
        analysis: serializeAnalysis(updated, updated.annotations_count ?? 0),
        message: "Enhancement updated with new pipeline parameters.",
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post("/analyses/:id/detect", requireAuth, async (req, res, next) => {
    try {
      const existing = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!existing) {
        return res.status(404).json({ error: "Analysis not found." });
      }
      if (existing.kind !== "Image") {
        return res.status(400).json({ error: "Object detection is currently supported only for image analyses." });
      }

      const targetFile = existing.enhanced_filename || existing.original_filename;
      const targetPath = path.join(config.uploadDir, path.basename(targetFile));

      let result;
      try {
        result = await runFastApiDetection({
          filePath: targetPath,
          mimeType: existing.enhanced_filename ? "image/jpeg" : existing.mime_type,
          width: existing.width,
          height: existing.height,
          config,
        });
      } catch (err) {
        if (err.code === "DETECTION_SERVICE_NOT_CONFIGURED" || err.code === "DETECTION_SERVICE_ERROR") {
          return res.status(err.status || 502).json({ error: err.message, code: err.code });
        }
        throw err;
      }
      const predictions = result.detections;

      const nowIso = new Date().toISOString();
      let annotatedFilename = existing.annotated_filename || null;
      if (result.annotatedImage) {
        const match = /^data:image\/(?:jpeg|png);base64,(.+)$/s.exec(result.annotatedImage);
        if (match) {
          annotatedFilename = `${path.parse(existing.original_filename).name}-detection-${Date.now()}.jpg`;
          await fs.writeFile(
            path.join(config.uploadDir, annotatedFilename),
            Buffer.from(match[1], "base64"),
          );
        }
      }
      const detectionMetrics = {
        totalDetections: result.totalDetections,
        imageWidth: result.imageWidth,
        imageHeight: result.imageHeight,
        imageQuality: result.imageQuality,
        detections: predictions,
      };
      db.exec("BEGIN IMMEDIATE");
      try {
        // A rerun replaces prior AI predictions instead of accumulating duplicate boxes.
        deleteAiAnnotationsStmt.run(existing.id, req.user.id);
        for (const p of predictions) {
          insertAnnotationStmt.run(
            existing.id,
            req.user.id,
            p.label,
            p.category,
            p.notes,
            p.bboxX,
            p.bboxY,
            p.bboxW,
            p.bboxH,
            p.confidence,
            "ai",
            nowIso,
          );
        }
        updateDetectionStatusStmt.run(
          "detected",
          annotatedFilename,
          "completed",
          JSON.stringify(detectionMetrics),
          nowIso,
          existing.id,
          req.user.id,
        );
        db.exec("COMMIT");
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }

      const annotations = listAnnotationsStmt.all(existing.id, req.user.id).map(serializeAnnotation);
      const updated = findAnalysisStmt.get(existing.id, req.user.id);
      const detectedCount = result.totalDetections;

      return res.status(200).json({
        detectedCount,
        annotations,
        detections: predictions,
        annotatedImage: result.annotatedImage,
        imageWidth: result.imageWidth,
        imageHeight: result.imageHeight,
        imageQuality: result.imageQuality,
        analysis: serializeAnalysis(updated, annotations.length),
        message: detectedCount
          ? `Object detection complete (${detectedCount} ${detectedCount === 1 ? "object" : "objects"} detected).`
          : "Object detection complete. No objects were detected.",
      });
    } catch (err) {
      return next(err);
    }
  });

  router.patch("/analyses/:id", requireAuth, (req, res, next) => {
    try {
      const existing = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!existing) {
        return res.status(404).json({ error: "Analysis not found." });
      }

      const nextStatus =
        req.body.status !== undefined ? String(req.body.status).trim() : existing.status;
      if (!ALLOWED_STATUSES.has(nextStatus)) {
        return res.status(400).json({ error: "Invalid analysis status." });
      }

      const nextNotes =
        req.body.notes !== undefined ? String(req.body.notes).trim().slice(0, 1000) : existing.notes;
      const nowIso = new Date().toISOString();

      updateAnalysisMetaStmt.run(nextStatus, nextNotes, nowIso, existing.id, req.user.id);
      const updated = findAnalysisStmt.get(existing.id, req.user.id);

      return res.status(200).json({
        analysis: serializeAnalysis(updated, updated.annotations_count ?? 0),
        message: "Analysis record updated.",
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post("/analyses/:id/annotations", requireAuth, (req, res, next) => {
    try {
      const existing = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!existing) {
        return res.status(404).json({ error: "Analysis not found." });
      }

      const validation = validateAnnotationPayload(req.body);
      if (!validation.valid) {
        const firstError = Object.values(validation.fieldErrors)[0];
        return res.status(400).json({ error: firstError, fieldErrors: validation.fieldErrors });
      }

      const hasBox =
        req.body.bboxX !== undefined &&
        req.body.bboxX !== null &&
        req.body.bboxX !== "";
      const bboxX = hasBox ? Number(Number(req.body.bboxX).toFixed(2)) : null;
      const bboxY = hasBox ? Number(Number(req.body.bboxY).toFixed(2)) : null;
      const bboxW = hasBox ? Number(Number(req.body.bboxW).toFixed(2)) : null;
      const bboxH = hasBox ? Number(Number(req.body.bboxH).toFixed(2)) : null;
      const confidence =
        req.body.confidence !== undefined && req.body.confidence !== null && req.body.confidence !== ""
          ? Number(Number(req.body.confidence).toFixed(1))
          : null;
      const source = req.body.source === "ai" ? "ai" : "manual";

      const nowIso = new Date().toISOString();
      const result = insertAnnotationStmt.run(
        existing.id,
        req.user.id,
        String(req.body.label).trim(),
        String(req.body.category).trim(),
        String(req.body.notes ?? "").trim(),
        bboxX,
        bboxY,
        bboxW,
        bboxH,
        confidence,
        source,
        nowIso,
      );

      const annotations = listAnnotationsStmt.all(existing.id, req.user.id).map(serializeAnnotation);
      const updated = findAnalysisStmt.get(existing.id, req.user.id);

      return res.status(201).json({
        annotation: annotations.find((a) => a.id === Number(result.lastInsertRowid)),
        annotations,
        analysis: serializeAnalysis(updated, annotations.length),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.patch("/analyses/:id/annotations/:annotationId", requireAuth, (req, res, next) => {
    try {
      const existing = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!existing) {
        return res.status(404).json({ error: "Analysis not found." });
      }

      const annotationId = Number(req.params.annotationId);
      if (!Number.isInteger(annotationId) || annotationId <= 0) {
        return res.status(400).json({ error: "Invalid annotation ID." });
      }

      const current = findAnnotationStmt.get(annotationId, existing.id, req.user.id);
      if (!current) {
        return res.status(404).json({ error: "Annotation not found." });
      }

      const validation = validateAnnotationPayload(req.body, { partial: true });
      if (!validation.valid) {
        const firstError = Object.values(validation.fieldErrors)[0];
        return res.status(400).json({ error: firstError, fieldErrors: validation.fieldErrors });
      }

      const nextLabel = req.body.label !== undefined ? String(req.body.label).trim() : current.label;
      const nextCategory = req.body.category !== undefined ? String(req.body.category).trim() : current.category;
      const nextNotes = req.body.notes !== undefined ? String(req.body.notes).trim() : current.notes;

      const hasNewBox = req.body.bboxX !== undefined;
      const clearBox = req.body.bboxX === null;
      const bboxX = clearBox ? null : hasNewBox ? Number(Number(req.body.bboxX).toFixed(2)) : current.bbox_x;
      const bboxY = clearBox ? null : hasNewBox ? Number(Number(req.body.bboxY).toFixed(2)) : current.bbox_y;
      const bboxW = clearBox ? null : hasNewBox ? Number(Number(req.body.bboxW).toFixed(2)) : current.bbox_w;
      const bboxH = clearBox ? null : hasNewBox ? Number(Number(req.body.bboxH).toFixed(2)) : current.bbox_h;

      updateAnnotationStmt.run(
        nextLabel,
        nextCategory,
        nextNotes,
        bboxX,
        bboxY,
        bboxW,
        bboxH,
        annotationId,
        existing.id,
        req.user.id,
      );

      const annotations = listAnnotationsStmt.all(existing.id, req.user.id).map(serializeAnnotation);
      const updated = findAnalysisStmt.get(existing.id, req.user.id);
      return res.status(200).json({
        annotation: annotations.find((a) => a.id === annotationId),
        annotations,
        analysis: serializeAnalysis(updated, annotations.length),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.delete("/analyses/:id/annotations/:annotationId", requireAuth, (req, res, next) => {
    try {
      const existing = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!existing) {
        return res.status(404).json({ error: "Analysis not found." });
      }

      const annotationId = Number(req.params.annotationId);
      const result = deleteAnnotationStmt.run(annotationId, existing.id, req.user.id);
      if (result.changes === 0) {
        return res.status(404).json({ error: "Annotation not found." });
      }

      const annotations = listAnnotationsStmt.all(existing.id, req.user.id).map(serializeAnnotation);
      const updated = findAnalysisStmt.get(existing.id, req.user.id);
      return res.status(200).json({
        deleted: true,
        annotations,
        analysis: serializeAnalysis(updated, annotations.length),
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get("/analyses/:id/report", requireAuth, (req, res, next) => {
    try {
      const row = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!row) {
        return res.status(404).json({ error: "Analysis not found." });
      }

      const annotations = listAnnotationsStmt.all(row.id, req.user.id).map(serializeAnnotation);
      const analysis = serializeAnalysis(row, annotations.length);

      return res.status(200).json({
        report: {
          title: "AquaSentinel Field Report",
          generatedAt: new Date().toISOString(),
          operator: {
            fullName: req.user.fullName,
            email: req.user.email,
            station: req.user.station,
          },
          analysis,
          annotations,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.delete("/analyses/:id", requireAuth, async (req, res, next) => {
    try {
      const row = findAnalysisStmt.get(req.params.id, req.user.id);
      if (!row) {
        return res.status(404).json({ error: "Analysis not found." });
      }

      deleteAnalysisStmt.run(row.id, req.user.id);

      for (const fileName of [row.original_filename, row.enhanced_filename, row.annotated_filename, row.thumbnail_filename]) {
        if (fileName) {
          await fs.rm(path.join(config.uploadDir, path.basename(fileName)), { force: true });
        }
      }

      return res.status(200).json({ deleted: true, id: row.id });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
