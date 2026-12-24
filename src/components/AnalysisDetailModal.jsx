import React, { useEffect, useState } from "react";
import { Download, Trash2, X, Check, AlertTriangle, Sparkles, Tag } from "lucide-react";
import RealCompareViewer from "./RealCompareViewer.jsx";

const STATUS_OPTIONS = [
  "Enhanced · review",
  "Uploaded · review",
  "Reviewed",
  "Review needed",
];

const PRESET_OPTIONS = [
  { id: "balanced", label: "Balanced clarity" },
  { id: "deep_reef", label: "Deep reef (red recovery)" },
  { id: "turbid_haze", label: "Turbid / low visibility" },
  { id: "natural", label: "Natural preserve" },
];

/**
 * Modal for inspecting an analysis's real media, Sharp telemetry, re-enhancement, annotations, and review status.
 */
export default function AnalysisDetailModal({
  analysis,
  annotations = [],
  onClose,
  onSaveMeta,
  onReenhance,
  onExportReport,
  onDelete,
  saving,
  reenhancing,
}) {
  const [status, setStatus] = useState(analysis?.status || "Uploaded · review");
  const [notes, setNotes] = useState(analysis?.notes || "");
  const [preset, setPreset] = useState(analysis?.settings?.preset || "balanced");
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    if (analysis) {
      setStatus(analysis.status);
      setNotes(analysis.notes || "");
      setPreset(analysis.settings?.preset || "balanced");
      setConfirmingDelete(false);
    }
  }, [analysis]);

  useEffect(() => {
    if (!analysis) return undefined;
    function onKeyDown(e) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [analysis, onClose]);

  if (!analysis) return null;

  const metrics = analysis.metrics || {};
  const before = metrics.before;
  const after = metrics.after;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-analysis-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="panel-heading">
          <div>
            <h3 id="modal-analysis-title">{analysis.name}</h3>
            <p>{analysis.id} · {analysis.date}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close inspection modal">
            <X size={18} />
          </button>
        </div>

        {analysis.kind === "Image" ? (
          <RealCompareViewer
            originalUrl={analysis.originalUrl}
            enhancedUrl={analysis.enhancedUrl}
            name={analysis.name}
          />
        ) : (
          <div className="real-compare-wrap">
            <div className="real-compare-stage">
              <video
                src={analysis.originalUrl}
                controls
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
              />
            </div>
          </div>
        )}

        <div className="result-metrics">
          <div className="mini-metric">
            <span>Resolution / Format</span>
            <strong>
              {analysis.width && analysis.height
                ? `${analysis.width} × ${analysis.height}`
                : analysis.mimeType}
            </strong>
          </div>
          <div className="mini-metric">
            <span>File size</span>
            <strong>{(analysis.fileSize / (1024 * 1024)).toFixed(2)} MB</strong>
          </div>
          <div className="mini-metric">
            <span>AI detection model</span>
            <strong>
              {analysis.detectionStatus === "detected"
                ? "AI detections saved"
                : analysis.detectionStatus === "model_not_configured"
                  ? "Not configured"
                  : analysis.detectionStatus}
            </strong>
          </div>
        </div>

        {before && (
          <>
            <div className="result-metrics" style={{ paddingTop: 10 }}>
              <div className="mini-metric">
                <span>Contrast (RGB σ̄)</span>
                <strong>
                  {after ? `${before.contrastScore} → ${after.contrastScore}` : before.contrastScore}
                  {metrics.contrastDelta ? ` (${metrics.contrastDelta > 0 ? "+" : ""}${metrics.contrastDelta})` : ""}
                </strong>
              </div>
              <div className="mini-metric">
                <span>Red balance ratio</span>
                <strong>
                  {after ? `${before.redBalanceRatio} → ${after.redBalanceRatio}` : before.redBalanceRatio}
                </strong>
              </div>
              <div className="mini-metric">
                <span>Pipeline runtime</span>
                <strong>{metrics.processingMs !== undefined ? `${metrics.processingMs} ms` : "—"}</strong>
              </div>
            </div>

            {before.edgeSharpness !== undefined && (
              <div className="result-metrics" style={{ paddingTop: 10 }}>
                <div className="mini-metric">
                  <span>Edge clarity (Tenengrad)</span>
                  <strong>
                    {after?.edgeSharpness !== undefined
                      ? `${before.edgeSharpness} → ${after.edgeSharpness}`
                      : before.edgeSharpness}
                  </strong>
                </div>
                <div className="mini-metric">
                  <span>Local contrast (CLAHE)</span>
                  <strong>
                    {after?.localContrast !== undefined
                      ? `${before.localContrast} → ${after.localContrast}`
                      : before.localContrast}
                  </strong>
                </div>
                <div className="mini-metric">
                  <span>Color cast / Noise σ</span>
                  <strong>
                    {after?.colorCastIndex !== undefined
                      ? `${before.colorCastIndex}→${after.colorCastIndex} · ${after.noiseEstimate}`
                      : `${before.colorCastIndex ?? "—"} · ${before.noiseEstimate ?? "—"}`}
                  </strong>
                </div>
              </div>
            )}

            {metrics.recoverabilityNote && (
              <p className="demo-note recoverability-note" style={{ marginTop: 12 }}>
                <AlertTriangle size={13} />
                <span>{metrics.recoverabilityNote}</span>
              </p>
            )}
          </>
        )}

        {analysis.kind === "Image" && onReenhance && (
          <div className="modal-reenhance-bar">
            <div className="modal-reenhance-copy">
              <strong>Re-run Sharp enhancement</strong>
              <span>Apply a different underwater correction preset to the original upload.</span>
            </div>
            <div className="modal-reenhance-controls">
              <select
                className="inline-input"
                value={preset}
                onChange={(e) => setPreset(e.target.value)}
                disabled={reenhancing || saving}
                aria-label="Enhancement preset"
              >
                {PRESET_OPTIONS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => onReenhance(analysis.id, { preset, enhance: true })}
                disabled={reenhancing || saving}
              >
                <Sparkles size={14} /> {reenhancing ? "Processing..." : "Re-enhance"}
              </button>
            </div>
          </div>
        )}

        <p className="demo-note" style={{ marginTop: 14 }}>
          <AlertTriangle size={13} />
          <span>{analysis.note}</span>
        </p>

        {annotations.length > 0 && (
          <div className="modal-annotations-box">
            <div className="modal-annotations-head">
              <Tag size={13} />
              <strong>Observations ({annotations.length})</strong>
            </div>
            <div className="modal-annotations-chips">
              {annotations.map((ann) => (
                <span key={ann.id} className="type-pill">
                  {ann.label} · {ann.category}
                  {ann.bboxX !== null ? " [box]" : ""}
                </span>
              ))}
            </div>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveMeta(analysis.id, { status, notes });
          }}
          style={{ marginTop: 16 }}
        >
          <label className="field-label">
            Review status
            <select value={status} onChange={(e) => setStatus(e.target.value)} disabled={saving}>
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Field researcher notes
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Record visibility conditions, depth context, or visual observations..."
              disabled={saving}
            />
          </label>

          {confirmingDelete && (
            <div className="confirm-delete-bar" role="alert">
              <span>Permanently delete {analysis.id} and its stored media files?</span>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="button button-danger button-small"
                  onClick={() => onDelete(analysis.id)}
                  disabled={saving}
                >
                  Confirm delete
                </button>
              </div>
            </div>
          )}

          <div className="form-actions" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a
                className="button button-secondary button-small"
                href={`/api/analyses/${encodeURIComponent(analysis.id)}/download/original`}
                download
              >
                <Download size={14} /> Original
              </a>
              {analysis.enhancedUrl && (
                <a
                  className="button button-secondary button-small"
                  href={`/api/analyses/${encodeURIComponent(analysis.id)}/download/enhanced`}
                  download
                >
                  <Download size={14} /> Enhanced
                </a>
              )}
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => onExportReport(analysis)}
              >
                <Download size={14} /> Report
              </button>
              {!confirmingDelete && (
                <button
                  type="button"
                  className="button button-danger button-small"
                  onClick={() => setConfirmingDelete(true)}
                  disabled={saving}
                >
                  <Trash2 size={14} /> Delete
                </button>
              )}
            </div>
            <button type="submit" className="button button-primary button-small" disabled={saving}>
              <Check size={14} /> {saving ? "Saving..." : "Save review"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
