import React, { useEffect, useRef, useState } from "react";
import {
  Waves, ScanEye, Sparkles, Layers3, Download, Trash2, Eye,
  Activity, ShieldCheck, Plus, FileImage, Video, UploadCloud,
  RefreshCw, Check, ArrowRight, ArrowUpRight, AlertTriangle,
  Settings, Search, Image as ImageIcon, CheckCircle2, FileText, X,
  SlidersHorizontal, Lock, LogOut, Crosshair, Monitor
} from "lucide-react";
import RealCompareViewer from "./RealCompareViewer.jsx";
import { getPasswordChecks, validateConfirmPassword, validateFullName, validatePassword } from "../lib/validation.js";

const DEFAULT_PRESETS = [
  {
    id: "balanced",
    label: "Balanced clarity",
    description:
      "UDCP backscatter dehazing, Ancuti red-channel recovery, 2D CLAHE contrast, and anti-ringing Gaussian deconvolution.",
    colorRecover: true,
    sharpen: true,
    redBoost: 1.05,
    saturation: 1.04,
    sharpenSigma: 1.15,
  },
  {
    id: "deep_reef",
    label: "Deep reef (red recovery)",
    description:
      "Stronger red-channel attenuation compensation and color cast removal for deeper blue-green water.",
    colorRecover: true,
    sharpen: true,
    redBoost: 1.34,
    saturation: 1.16,
    sharpenSigma: 1.25,
  },
  {
    id: "turbid_haze",
    label: "Turbid / low visibility",
    description:
      "Stronger backscatter haze removal, higher CLAHE contrast, and adaptive edge recovery for murky water.",
    colorRecover: true,
    sharpen: true,
    redBoost: 1.22,
    saturation: 1.08,
    sharpenSigma: 1.45,
  },
  {
    id: "natural",
    label: "Natural preserve",
    description:
      "Gentle luminance dehazing, noise-safe CLAHE contrast, and deringed edge clarity while preserving native underwater hues.",
    colorRecover: false,
    sharpen: true,
    redBoost: 1.0,
    saturation: 1.02,
    sharpenSigma: 0.85,
  },
];

export function NavItem({ icon, label, active, onClick, tag }) {
  return (
    <button type="button" className={`nav-item ${active ? "active" : ""}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
      {tag && <em>{tag}</em>}
    </button>
  );
}

export function PageHeading({ eyebrow = "OVERVIEW", title, subtitle, action }) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {action}
    </div>
  );
}

export function StatCard({ icon, label, value, suffix, trend, sub, tone }) {
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span className={`stat-icon ${tone}`}>{icon}</span>
        <span className={`trend ${tone === "amber" ? "trend-neutral" : ""}`}>{trend}</span>
      </div>
      <div className="stat-value">
        {value}
        {suffix && <small>{suffix}</small>}
      </div>
      <div className="stat-label">{label}</div>
      <div className="stat-sub">{sub}</div>
    </div>
  );
}

export function Status({ status }) {
  const lower = String(status || "").toLowerCase();
  const review = lower.includes("review needed") || lower.includes("· review");
  const demo = lower.includes("demo") || lower.includes("local");
  return (
    <span className={`status-pill ${review ? "status-review" : demo ? "status-demo" : ""}`}>
      <span />
      {status}
    </span>
  );
}

export function AnalysisTable({
  analyses,
  loading,
  onInspect,
  onReport,
  onDelete,
  emptyTitle = "No analyses found",
  emptySubtitle = "Upload an underwater image or video to save your first analysis.",
  emptyAction,
}) {
  if (loading) {
    return <div className="empty-state"><span>Loading analyses from database...</span></div>;
  }

  if (!analyses.length) {
    return (
      <div className="empty-state">
        <Search size={24} />
        <strong>{emptyTitle}</strong>
        <span>{emptySubtitle}</span>
        {emptyAction}
      </div>
    );
  }

  return (
    <div className="table-wrap">
      <table className="analysis-table">
        <thead>
          <tr>
            <th>FILE</th>
            <th>TYPE</th>
            <th>STATUS</th>
            <th>NOTES / TAGS</th>
            <th style={{ textAlign: "right" }}>ACTIONS</th>
          </tr>
        </thead>
        <tbody>
          {analyses.map((item) => (
            <tr key={item.id}>
              <td>
                <div className="file-cell">
                  <span className={`file-icon ${item.kind === "Video" ? "video-file" : ""}`}>
                    {item.kind === "Video" ? <Video size={17} /> : <FileImage size={17} />}
                  </span>
                  <div>
                    <strong>{item.name}</strong>
                    <span>
                      {item.activityType || item.kind} · {item.id} · {item.date}
                      {item.metrics?.contrastDelta ? ` · Contrast +${item.metrics.contrastDelta}` : ""}
                    </span>
                  </div>
                </div>
              </td>
              <td>
                <span className="type-pill">{item.kind}</span>
              </td>
              <td>
                <Status status={item.status} />
              </td>
              <td>
                <strong className="object-count">{item.annotationsCount ?? item.objects ?? 0}</strong>
              </td>
              <td>
                <div className="row-actions-group">
                  <button
                    type="button"
                    className="row-action"
                    title="Inspect & compare"
                    onClick={() => onInspect(item)}
                  >
                    <Eye size={15} />
                  </button>
                  <button
                    type="button"
                    className="row-action"
                    title="Export report"
                    onClick={() => onReport(item)}
                  >
                    <Download size={15} />
                  </button>
                  <button
                    type="button"
                    className="row-action danger"
                    title="Delete analysis"
                    onClick={() => onDelete(item.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Dashboard({
  user,
  analyses,
  summary,
  loading,
  onAnalyze,
  onHistory,
  onInspect,
  onReport,
  onDelete,
}) {
  const latest = analyses.slice(0, 5);
  const firstName = (user?.fullName || "Researcher").split(" ")[0];
  const todayLabel = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).toUpperCase();

  const total = summary.total || 0;
  const enhancedImages = summary.enhanced || 0;
  const originalImages = Math.max(0, (summary.images || 0) - enhancedImages);
  const videos = summary.videos || 0;

  const pEnh = total ? Math.round((enhancedImages / total) * 100) : 0;
  const pOrig = total ? Math.round((originalImages / total) * 100) : 0;
  const pVid = total ? Math.max(0, 100 - pEnh - pOrig) : 0;
  const donutBg = total
    ? `conic-gradient(#4bd9c6 0 ${pEnh}%, #6aaafa ${pEnh}% ${pEnh + pOrig}%, #a994f5 ${pEnh + pOrig}% 100%)`
    : "conic-gradient(#1b3744 0 100%)";

  return (
    <>
      <PageHeading
        eyebrow={todayLabel}
        title={<>Good to see you, <span className="gradient-text">{firstName}</span></>}
        subtitle="Here is your live underwater analysis workspace backed by persistent SQLite storage."
        action={
          <button type="button" className="button button-primary" onClick={onAnalyze}>
            <Plus size={17} /> New analysis
          </button>
        }
      />

      <section className="hero-banner">
        <div className="hero-copy">
          <div className="hero-chip"><Sparkles size={13} /> YOUR FIELD WORKSPACE</div>
          <h2>See beneath the surface.</h2>
          <p>
            Enhance low-visibility underwater imagery with tunable red-channel recovery, compare
            results side-by-side, and log bounding-box observations in your station archive.
          </p>
          <button type="button" className="button button-light" onClick={onAnalyze}>
            Start an analysis <ArrowUpRight size={16} />
          </button>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="hero-bubble bubble-one" />
          <div className="hero-bubble bubble-two" />
          <div className="hero-wave"><Waves size={94} /></div>
          <div className="hero-scan"><ScanEye size={40} /><span>ENHANCE · LOG</span></div>
        </div>
        <div className="hero-glow" />
      </section>

      <div className="section-heading">
        <div>
          <h2>Workspace overview</h2>
          <p>Computed directly from your saved scans and observations</p>
        </div>
        <span className="updated-label"><span className="footer-dot" /> Synced with SQLite</span>
      </div>

      <div className="stats-grid">
        <StatCard
          icon={<Layers3 size={18} />}
          label="Total analyses"
          value={loading ? "—" : total}
          trend={`${summary.images ?? 0} img`}
          sub={`${summary.videos ?? 0} video uploads`}
          tone="teal"
        />
        <StatCard
          icon={<Sparkles size={18} />}
          label="Enhanced images"
          value={loading ? "—" : enhancedImages}
          trend={total ? `${pEnh}%` : "0%"}
          sub="Sharp contrast & clarity"
          tone="blue"
        />
        <StatCard
          icon={<ScanEye size={18} />}
          label="Field annotations"
          value={loading ? "—" : summary.totalAnnotations ?? 0}
          trend="Logged"
          sub="Researcher & AI boxes"
          tone="purple"
        />
        <StatCard
          icon={<ShieldCheck size={18} />}
          label="Need review"
          value={loading ? "—" : summary.needsReview ?? 0}
          trend={summary.needsReview ? "Action" : "Clear"}
          sub={`${summary.reviewed ?? 0} signed off`}
          tone="amber"
        />
      </div>

      <div className="dashboard-grid">
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <h3>Recent analyses</h3>
              <p>Your latest persisted underwater uploads</p>
            </div>
            <button type="button" className="text-button" onClick={onHistory}>
              View all <ArrowRight size={14} />
            </button>
          </div>
          <AnalysisTable
            analyses={latest}
            loading={loading}
            onInspect={onInspect}
            onReport={onReport}
            onDelete={onDelete}
            emptyTitle="No scans recorded yet"
            emptySubtitle="Upload an underwater photo or video to start building your archive."
            emptyAction={
              <button type="button" className="button button-primary button-small" onClick={onAnalyze}>
                <Plus size={14} /> Upload first scan
              </button>
            }
          />
        </section>

        <section className="panel breakdown-panel">
          <div className="panel-heading">
            <div>
              <h3>Media breakdown</h3>
              <p>Distribution across your saved records</p>
            </div>
            <button
              type="button"
              className="icon-button subtle-button"
              aria-label="Go to history"
              onClick={onHistory}
            >
              <SlidersHorizontal size={16} />
            </button>
          </div>
          <div className="donut-wrap">
            <div className="donut" style={{ background: donutBg }}>
              <div>
                <strong>{total}</strong>
                <span>{total === 1 ? "record" : "records"}</span>
              </div>
            </div>
          </div>
          <div className="legend-list">
            <div className="legend-row">
              <span className="legend-dot mint" />
              <span className="legend-label">Enhanced images</span>
              <span className="legend-count">{enhancedImages}</span>
              <span className="legend-value">{pEnh}%</span>
            </div>
            <div className="legend-row">
              <span className="legend-dot blue" />
              <span className="legend-label">Original / unenhanced</span>
              <span className="legend-count">{originalImages}</span>
              <span className="legend-value">{pOrig}%</span>
            </div>
            <div className="legend-row">
              <span className="legend-dot purple" />
              <span className="legend-label">Video uploads</span>
              <span className="legend-count">{videos}</span>
              <span className="legend-value">{pVid}%</span>
            </div>
          </div>
          <div className="panel-footnote">
            <Activity size={13} />
            <span>All counts and telemetry reflect real persisted records in SQLite.</span>
          </div>
        </section>
      </div>
    </>
  );
}

export function AnalyzePage({
  mediaTab,
  setMediaTab,
  file,
  preview,
  settings,
  setSettings,
  presets,
  detectionConfigured,
  submitting,
  latestResult,
  onFile,
  onChoose,
  onAnalyze,
  onReset,
  onInspect,
  onExportReport,
  imageInput,
  videoInput,
}) {
  const presetList = presets?.length ? presets : DEFAULT_PRESETS;

  const toggleSetting = (key) => {
    setSettings((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const applyPreset = (preset) => {
    setSettings((prev) => ({
      ...prev,
      preset: preset.id,
      enhance: true,
      colorRecover: preset.colorRecover,
      sharpen: preset.sharpen,
      redBoost: preset.redBoost,
      saturation: preset.saturation,
      sharpenSigma: preset.sharpenSigma,
    }));
  };

  const metrics = latestResult?.metrics || {};

  return (
    <>
      <PageHeading
        eyebrow="ENHANCEMENT PIPELINE"
        title="Analyze your media"
        subtitle="Enhance underwater images and videos with contrast, color recovery, denoising, and clarity controls."
      />

      <div className="media-tabs">
        <button
          type="button"
          className={mediaTab === "Image" ? "selected" : ""}
          onClick={() => setMediaTab("Image")}
        >
          <ImageIcon size={17} /> Image analysis
        </button>
        <button
          type="button"
          className={mediaTab === "Video" ? "selected" : ""}
          onClick={() => setMediaTab("Video")}
        >
          <Video size={17} /> Video enhancement
        </button>
      </div>

      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      <input
        ref={videoInput}
        type="file"
        accept="video/*"
        hidden
        onChange={(e) => onFile(e.target.files?.[0])}
      />

      <div className="analyze-layout">
        <section className="panel upload-panel">
          <div className="panel-heading">
            <div>
              <h3>{mediaTab === "Image" ? "Upload an image" : "Upload a video"}</h3>
              <p>
                {mediaTab === "Image"
                  ? "Choose an underwater photo to normalize contrast, recover red spectrum, and measure clarity."
                  : "Enhance underwater video frames, preserve audio, and save an enhanced MP4 alongside the original."}
              </p>
            </div>
            <span className="step-indicator">STEP 01</span>
          </div>

          {!file ? (
            <button
              type="button"
              className="dropzone"
              onClick={onChoose}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) onFile(f);
              }}
            >
              <span className="upload-icon"><UploadCloud size={25} /></span>
              <strong>Drag and drop your {mediaTab.toLowerCase()}</strong>
              <span>or <b>browse files</b> from your device</span>
              <small>
                {mediaTab === "Image"
                  ? "JPG, PNG, WEBP · Up to 100 MB"
                  : "MP4, MOV, WEBM · Up to 100 MB"}
              </small>
            </button>
          ) : (
            <div className="selected-file">
              <div className="selected-file-preview">
                {mediaTab === "Image" ? (
                  <img src={preview} alt="Selected underwater media" />
                ) : (
                  <video src={preview} controls muted />
                )}
              </div>
              <div className="selected-file-meta">
                <span className="success-check"><Check size={13} /></span>
                <div>
                  <strong>{file.name}</strong>
                  <span>{(file.size / (1024 * 1024)).toFixed(2)} MB · Ready to upload</span>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  onClick={onReset}
                  aria-label="Remove selected file"
                  disabled={submitting}
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <button
                type="button"
                className="button button-secondary full-width"
                onClick={onChoose}
                disabled={submitting}
              >
                <RefreshCw size={15} /> Replace file
              </button>
            </div>
          )}

          <div className="upload-footer">
            <ShieldCheck size={15} />
            <span>Files are stored privately under your authenticated account on the AquaSentinel server.</span>
          </div>
        </section>

        <section className="panel settings-panel">
          <div className="panel-heading">
            <div>
              <h3>Pipeline settings</h3>
              <p>Choose an underwater preset for image or video enhancement.</p>
            </div>
            <span className="settings-icon"><Settings size={17} /></span>
          </div>

          {mediaTab === "Image" && (
            <div className="preset-grid" role="group" aria-label="Enhancement presets">
              {presetList.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`preset-chip ${settings.preset === preset.id ? "active" : ""}`}
                  onClick={() => applyPreset(preset)}
                  disabled={submitting}
                  title={preset.description}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          <div className="setting-row">
            <div className="setting-icon"><Sparkles size={17} /></div>
            <div className="setting-copy">
              <strong>CLAHE adaptive contrast &amp; shadow lift</strong>
              <span>Bilinear local contrast enhancement with highlight protection</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.enhance}
              aria-label="Toggle contrast and haze normalization"
              className={`toggle-btn ${settings.enhance ? "on" : ""}`}
              onClick={() => toggleSetting("enhance")}
              disabled={mediaTab === "Video" || submitting}
            >
              <i />
            </button>
          </div>

          <div className="setting-row">
            <div className="setting-icon"><Layers3 size={17} /></div>
            <div className="setting-copy">
              <strong>Underwater color &amp; red recovery</strong>
              <span>Ancuti red-channel compensation + gray-world color balance</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.colorRecover}
              aria-label="Toggle underwater color balance"
              className={`toggle-btn ${settings.colorRecover && settings.enhance ? "on" : ""}`}
              onClick={() => toggleSetting("colorRecover")}
              disabled={mediaTab === "Video" || !settings.enhance || submitting}
            >
              <i />
            </button>
          </div>

          <div className="setting-row">
            <div className="setting-icon"><ScanEye size={17} /></div>
            <div className="setting-copy">
              <strong>Deblurring &amp; edge sharpening</strong>
              <span>Noise-gated guided denoise + Gaussian RL deblurring (σ = {settings.sharpenSigma})</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.sharpen}
              aria-label="Toggle edge sharpening"
              className={`toggle-btn ${settings.sharpen && settings.enhance ? "on" : ""}`}
              onClick={() => toggleSetting("sharpen")}
              disabled={mediaTab === "Video" || !settings.enhance || submitting}
            >
              <i />
            </button>
          </div>

          {mediaTab === "Image" && settings.enhance && (
            <div className="tuning-sliders">
              <label className="tuning-row">
                <div>
                  <span>Red channel gain</span>
                  <strong>{Number(settings.redBoost).toFixed(2)}×</strong>
                </div>
                <input
                  type="range"
                  min="0.90"
                  max="1.55"
                  step="0.02"
                  value={settings.redBoost}
                  onChange={(e) => setSettings((prev) => ({ ...prev, redBoost: Number(e.target.value) }))}
                  disabled={!settings.colorRecover || submitting}
                />
              </label>
              <label className="tuning-row">
                <div>
                  <span>Saturation</span>
                  <strong>{Number(settings.saturation).toFixed(2)}×</strong>
                </div>
                <input
                  type="range"
                  min="0.85"
                  max="1.60"
                  step="0.02"
                  value={settings.saturation}
                  onChange={(e) => setSettings((prev) => ({ ...prev, saturation: Number(e.target.value) }))}
                  disabled={!settings.colorRecover || submitting}
                />
              </label>
              <label className="tuning-row">
                <div>
                  <span>Sharpen sigma (σ)</span>
                  <strong>{Number(settings.sharpenSigma).toFixed(2)}</strong>
                </div>
                <input
                  type="range"
                  min="0.35"
                  max="2.20"
                  step="0.05"
                  value={settings.sharpenSigma}
                  onChange={(e) => setSettings((prev) => ({ ...prev, sharpenSigma: Number(e.target.value) }))}
                  disabled={!settings.sharpen || submitting}
                />
              </label>
            </div>
          )}

          <div className="setting-row">
            <div className="setting-icon"><Eye size={17} /></div>
            <div className="setting-copy">
              <strong>Side-by-side comparison</strong>
              <span>Display interactive Original vs. Enhanced slider</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.compareResults}
              aria-label="Toggle side-by-side comparison"
              className={`toggle-btn ${settings.compareResults ? "on" : ""}`}
              onClick={() => toggleSetting("compareResults")}
              disabled={submitting}
            >
              <i />
            </button>
          </div>

          <div className="model-info">
            <div className="model-badge"><Waves size={16} /></div>
            <div>
              <strong>AI object detection endpoint</strong>
              <span>
                {detectionConfigured
                  ? "External vision API configured · Ready in Object Detection"
                  : "Not configured on server · Bounding-box observations enabled"}
              </span>
            </div>
            <span className="model-status">{detectionConfigured ? "Ready" : "Unconfigured"}</span>
          </div>

          <button
            type="button"
            className="button button-primary full-width analyze-button"
            onClick={onAnalyze}
            disabled={submitting}
          >
            <Sparkles size={16} />
            {submitting
              ? "Processing & saving..."
              : mediaTab === "Image"
                ? "Run enhancement & save"
                : "Enhance video & save"}
            <ArrowRight size={16} />
          </button>

          <p className="demo-note">
            <AlertTriangle size={13} />
            <span>
              Images use the Sharp enhancement pipeline. Videos use FFmpeg filters for contrast, red-channel recovery, denoising, and sharpening. FFmpeg must be installed on the server.
            </span>
          </p>
        </section>
      </div>

      {latestResult && (
        <section className="panel result-panel">
          <div className="panel-heading">
            <div>
              <h3>Saved scan result · {latestResult.name}</h3>
              <p>Record {latestResult.id} persisted to SQLite</p>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <Status status={latestResult.status} />
              <a
                className="button button-secondary button-small"
                href={`/api/analyses/${encodeURIComponent(latestResult.id)}/download/original`}
                download
              >
                <Download size={14} /> Original
              </a>
              {latestResult.enhancedUrl && (
                <a
                  className="button button-secondary button-small"
                  href={`/api/analyses/${encodeURIComponent(latestResult.id)}/download/enhanced`}
                  download
                >
                  <Download size={14} /> Enhanced
                </a>
              )}
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => onInspect(latestResult)}
              >
                <Eye size={14} /> Open inspector
              </button>
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => onExportReport(latestResult)}
              >
                <Download size={14} /> Report
              </button>
            </div>
          </div>

          {latestResult.kind === "Image" ? (
            settings.compareResults ? (
              <RealCompareViewer
                originalUrl={latestResult.originalUrl}
                enhancedUrl={latestResult.enhancedUrl}
                name={latestResult.name}
              />
            ) : (
              <div className="real-compare-wrap">
                <div className="real-compare-stage">
                  <div className="real-compare-layer">
                    <img
                      src={latestResult.enhancedUrl || latestResult.originalUrl}
                      alt={latestResult.name}
                    />
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="real-compare-wrap">
              <div className="real-compare-stage">
                <video
                  src={latestResult.enhancedUrl || latestResult.originalUrl}
                  controls
                  style={{ width: "100%", height: "100%", objectFit: "contain" }}
                />
              </div>
            </div>
          )}

          <div className="result-metrics">
            <div className="mini-metric">
              <span>Contrast (RGB σ̄)</span>
              <strong>
                {metrics.before
                  ? `${metrics.before.contrastScore}${metrics.after ? ` → ${metrics.after.contrastScore}` : ""}`
                  : latestResult.enhancement}
              </strong>
            </div>
            <div className="mini-metric">
              <span>Red balance ratio</span>
              <strong>
                {metrics.before
                  ? `${metrics.before.redBalanceRatio}${metrics.after ? ` → ${metrics.after.redBalanceRatio}` : ""}`
                  : latestResult.width && latestResult.height
                    ? `${latestResult.width} × ${latestResult.height}`
                    : latestResult.kind}
              </strong>
            </div>
            <div className="mini-metric">
              <span>Processing time</span>
              <strong>
                {metrics.processingMs !== undefined ? `${metrics.processingMs} ms` : "Saved"}
              </strong>
            </div>
          </div>

          {metrics.before?.edgeSharpness !== undefined && (
            <div className="result-metrics" style={{ paddingTop: 10 }}>
              <div className="mini-metric">
                <span>Edge clarity (Tenengrad)</span>
                <strong>
                  {metrics.before.edgeSharpness}
                  {metrics.after?.edgeSharpness !== undefined ? ` → ${metrics.after.edgeSharpness}` : ""}
                </strong>
              </div>
              <div className="mini-metric">
                <span>Local contrast (CLAHE)</span>
                <strong>
                  {metrics.before.localContrast}
                  {metrics.after?.localContrast !== undefined ? ` → ${metrics.after.localContrast}` : ""}
                </strong>
              </div>
              <div className="mini-metric">
                <span>Color cast / Noise σ</span>
                <strong>
                  {metrics.after?.colorCastIndex !== undefined
                    ? `${metrics.before.colorCastIndex}→${metrics.after.colorCastIndex} · ${metrics.after.noiseEstimate}`
                    : `${metrics.before.colorCastIndex ?? "—"} · ${metrics.before.noiseEstimate ?? "—"}`}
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
        </section>
      )}
    </>
  );
}

export function DetectionPage({
  analyses,
  selectedAnalysisId,
  onSelectAnalysis,
  annotations,
  loadingAnnotations,
  capabilities,
  runningDetection,
  latestDetectionResult,
  onRunDetection,
  onAddAnnotation,
  onDeleteAnnotation,
  onAnalyze,
  onUploadDetection,
  onClearDetection,
  uploadingDetection = false,
}) {
  const [drawMode, setDrawMode] = useState(false);
  const [dragStart, setDragStart] = useState(null);
  const [draftBox, setDraftBox] = useState(null);
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState("Marine debris");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [detectionFile, setDetectionFile] = useState(null);
  const [detectionPreview, setDetectionPreview] = useState("");
  const [detectionError, setDetectionError] = useState("");
  const [draggingDetectionFile, setDraggingDetectionFile] = useState(false);
  const [viewMode, setViewMode] = useState("detection");
  const stageRef = useRef(null);
  const detectionFileInput = useRef(null);
  const detectionSelectionRef = useRef(0);

  useEffect(() => {
    return () => {
      if (detectionPreview) URL.revokeObjectURL(detectionPreview);
    };
  }, [detectionPreview]);

  function chooseDetectionFile(file) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setDetectionError("Please choose an image file for object detection.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setDetectionError("Choose an image smaller than 20 MB.");
      return;
    }
    detectionSelectionRef.current += 1;
    onClearDetection?.();
    setDetectionFile(file);
    setDetectionPreview(URL.createObjectURL(file));
    setDetectionError("");
  }

  async function submitDetectionScan(e) {
    e.preventDefault();
    if (!detectionFile) {
      setDetectionError("Choose an underwater image to start a scan.");
      return;
    }
    const selection = detectionSelectionRef.current;
    setDetectionError("");
    try {
      const result = await onUploadDetection(
        detectionFile,
        () => detectionSelectionRef.current === selection,
      );
      if (detectionSelectionRef.current === selection && !result?.success) {
        setDetectionError(result?.message || "Detection could not be completed. Please try again.");
      }
    } catch (error) {
      if (detectionSelectionRef.current === selection) {
        setDetectionError(error.message || "Detection could not be completed. Please try again.");
      }
    }
  }

  function removeDetectionFile() {
    detectionSelectionRef.current += 1;
    onClearDetection?.();
    setDetectionFile(null);
    setDetectionPreview("");
    setDetectionError("");
    if (detectionFileInput.current) detectionFileInput.current.value = "";
  }

  const selectedAnalysis = analyses.find((a) => a.id === selectedAnalysisId) || analyses[0] || null;
  const aiConfigured = Boolean(capabilities?.detection?.configured);
  const detectionInProgress = uploadingDetection || runningDetection;

  function toPercentCoords(clientX, clientY) {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  }

  function handlePointerDown(e) {
    if (!drawMode || selectedAnalysis?.kind !== "Image") return;
    e.preventDefault();
    const pt = toPercentCoords(e.clientX, e.clientY);
    setDragStart(pt);
    setDraftBox({ bboxX: pt.x, bboxY: pt.y, bboxW: 0.5, bboxH: 0.5 });
  }

  function handlePointerMove(e) {
    if (!dragStart) return;
    const pt = toPercentCoords(e.clientX, e.clientY);
    const bboxX = Number(Math.min(dragStart.x, pt.x).toFixed(2));
    const bboxY = Number(Math.min(dragStart.y, pt.y).toFixed(2));
    const bboxW = Number(Math.max(0.5, Math.abs(pt.x - dragStart.x)).toFixed(2));
    const bboxH = Number(Math.max(0.5, Math.abs(pt.y - dragStart.y)).toFixed(2));
    setDraftBox({ bboxX, bboxY, bboxW, bboxH });
  }

  function handlePointerUp() {
    if (!dragStart) return;
    setDragStart(null);
    if (draftBox && (draftBox.bboxW < 1.5 || draftBox.bboxH < 1.5)) {
      setDraftBox(null);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError("");
    if (!selectedAnalysis) {
      setFormError("Upload an analysis first before adding field observations.");
      return;
    }
    if (label.trim().length < 2) {
      setFormError("Observation label must be at least 2 characters.");
      return;
    }

    setSubmitting(true);
    try {
      await onAddAnnotation(selectedAnalysis.id, {
        label: label.trim(),
        category,
        notes: notes.trim(),
        ...(draftBox
          ? {
              bboxX: draftBox.bboxX,
              bboxY: draftBox.bboxY,
              bboxW: draftBox.bboxW,
              bboxH: draftBox.bboxH,
            }
          : {}),
      });
      setLabel("");
      setNotes("");
      setDraftBox(null);
      setDrawMode(false);
    } catch (err) {
      setFormError(err.message || "Could not save observation.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="DETECTION & SPATIAL ANNOTATIONS"
        title="Object detection & observations"
        subtitle="Upload an underwater image, run the connected detection model, and review its annotated results and confidence scores."
      />

      <section className="panel detection-upload-panel detection-workbench">
        <div className="detection-workbench-heading">
          <div>
            <h2>Image to inspect</h2>
            <p>Your original image is sent to the configured detection model without enhancement.</p>
          </div>
          <span className={`detection-readiness ${aiConfigured ? "is-ready" : "is-offline"}`}>
            <span /> {aiConfigured ? "Model ready" : "Model unavailable"}
          </span>
        </div>
        <form onSubmit={submitDetectionScan}>
          <input
            ref={detectionFileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              chooseDetectionFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div
            className={`detection-dropzone${draggingDetectionFile ? " is-dragging" : ""}${detectionPreview ? " has-image" : ""}`}
            role="button"
            tabIndex={0}
            aria-label={detectionFile ? "Selected image preview. Drop or click to choose another image." : "Choose or drop an image for object detection."}
            onClick={() => detectionFileInput.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                detectionFileInput.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingDetectionFile(true);
            }}
            onDragLeave={() => setDraggingDetectionFile(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingDetectionFile(false);
              chooseDetectionFile(e.dataTransfer.files?.[0]);
            }}
          >
            {detectionPreview ? (
              <>
                <img src={detectionPreview} alt={`Preview of ${detectionFile?.name || "selected image"}`} />
                <span className="detection-preview-hint">Drop or click to replace image</span>
              </>
            ) : (
              <div className="detection-dropzone-empty">
                <span className="detection-upload-icon"><UploadCloud size={25} /></span>
                <strong>Drag an image here, or browse files</strong>
                <span>JPG, PNG, or WEBP · maximum 20 MB</span>
              </div>
            )}
          </div>
          {detectionFile && (
            <div className="detection-file-meta">
              <div>
                <strong>{detectionFile.name}</strong>
                <span>{(detectionFile.size / (1024 * 1024)).toFixed(2)} MB · Ready to detect</span>
              </div>
            </div>
          )}
          {detectionError && (
            <div className="detection-inline-error" role="alert">
              <AlertTriangle size={17} />
              <span>{detectionError}</span>
            </div>
          )}
          {detectionInProgress && (
            <div className="detection-loading" role="status" aria-live="polite">
              <span className="detection-spinner" />
              <span><strong>Analyzing image</strong><small>Sending the selected image to the detection service…</small></span>
            </div>
          )}
          <div className="detection-actions">
            <button type="button" className="button button-secondary" onClick={() => detectionFileInput.current?.click()}>
              <ImageIcon size={16} /> Change Image
            </button>
            <button type="button" className="button button-secondary detection-remove-button" onClick={removeDetectionFile} disabled={!detectionFile}>
              <Trash2 size={15} /> Remove Image
            </button>
            <button type="submit" className="button button-primary" disabled={!detectionFile || detectionInProgress}>
              <ScanEye size={16} /> {detectionInProgress ? "Detecting…" : "Detect Objects"}
            </button>
          </div>
        </form>
      </section>

      {latestDetectionResult && (
        <section className="panel detection-results-panel" aria-live="polite">
          <div className="detection-results-heading">
            <div>
              <span className="eyebrow">MODEL OUTPUT</span>
              <h2>Detection results</h2>
              <p>{latestDetectionResult.analysis?.name || detectionFile?.name || "Uploaded image"}</p>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              {latestDetectionResult.analysis?.id && (
                <a
                  className="button button-secondary button-small"
                  href={`/api/analyses/${encodeURIComponent(latestDetectionResult.analysis.id)}/download/annotated`}
                  download
                >
                  <Download size={14} /> Annotated image
                </a>
              )}
              <div className="detection-total"><strong>{latestDetectionResult.detectedCount}</strong><span>Total objects</span></div>
            </div>
          </div>
          {latestDetectionResult.annotatedImage && (
            <div className="detection-annotated-image">
              <img
                src={latestDetectionResult.annotatedImage}
                alt="Detection output annotated with object boxes and labels"
              />
            </div>
          )}
          {latestDetectionResult.detections?.length ? (
            <div className="detection-object-list">
              <h3>Detected objects <span>{latestDetectionResult.detections.length} labels</span></h3>
              <div className="detection-object-grid">
                {latestDetectionResult.detections.map((detection, index) => (
                  <div className="detection-object-card" key={`${detection.label}-${index}`}>
                    <span className="detection-object-index">{index + 1}</span>
                    <div className="object-name">
                      <strong>{detection.label}</strong>
                      <span>{detection.objectCategory || detection.category || "Detected object"}</span>
                    </div>
                    <span className="detection-confidence">
                      {detection.confidence === null ? "—" : `${detection.confidence}%`}
                      <small>confidence</small>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="detection-no-objects">
              <CheckCircle2 size={19} />
              <strong>No objects detected</strong>
              <span>The model completed successfully but found no objects in this image. You can try another image.</span>
            </div>
          )}
        </section>
      )}

      <div className="detection-summary-grid">
        <StatCard
          icon={<ScanEye size={18} />}
          label="AI object detection"
          value={aiConfigured ? "Ready" : "Not connected"}
          trend={aiConfigured ? "Model connected" : "Setup required"}
          sub={aiConfigured ? (capabilities.detection.modelName || capabilities.detection.provider) : "Connect a trained underwater model"}
          tone={aiConfigured ? "teal" : "amber"}
        />
        <StatCard
          icon={<CheckCircle2 size={18} />}
          label="Selected scan tags"
          value={selectedAnalysis ? annotations.length : 0}
          trend="SQLite"
          sub={selectedAnalysis ? selectedAnalysis.name : "No scan selected"}
          tone="teal"
        />
        <StatCard
          icon={<Layers3 size={18} />}
          label="Available scans"
          value={analyses.length}
          trend="Active"
          sub="Ready for annotation"
          tone="blue"
        />
      </div>

      {!aiConfigured && (
        <section className="panel" style={{ marginBottom: 16, padding: 18 }}>
          <div className="panel-heading" style={{ padding: 0, marginBottom: 10 }}>
            <div>
              <h3>Detection service unavailable</h3>
              <p>The existing FastAPI/Roboflow service is not configured for this backend.</p>
            </div>
            <span className="review-tag">Setup required</span>
          </div>
          <ol style={{ margin: "8px 0 14px 20px", padding: 0, lineHeight: 1.8, color: "var(--muted, #9fb2bd)" }}>
            <li>Start the project's detection service on <code>http://127.0.0.1:8001</code>.</li>
            <li>Set <code>DETECTION_SERVICE_URL</code> in <code>backend/.env</code> only if the service uses a different URL.</li>
            <li>Restart the backend, return here, select an image, and click <strong>Detect Objects</strong>.</li>
          </ol>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", margin: 0, padding: 12, borderRadius: 8, background: "rgba(5, 22, 31, .72)", color: "#b9eee5", fontSize: 12 }}>DETECTION_SERVICE_URL=http://127.0.0.1:8001/detect</pre>
          <p style={{ margin: "10px 0 0", fontSize: 12, color: "var(--muted, #9fb2bd)" }}>The service uses the existing Roboflow model. Manual bounding-box annotations remain available when inference is offline.</p>
        </section>
      )}

      <section className="panel detection-detail-panel" style={{ marginBottom: 16 }}>
        <div className="panel-heading">
          <div>
            <h3>Interactive spatial annotation canvas</h3>
            <p>Select an image scan to detect multiple object classes with AI or add a field observation manually.</p>
          </div>
          {analyses.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select
                className="inline-input"
                style={{ width: "auto", minWidth: 210 }}
                value={selectedAnalysis?.id || ""}
                onChange={(e) => {
                  onSelectAnalysis(e.target.value);
                  setDraftBox(null);
                }}
                aria-label="Select analysis to annotate"
              >
                {analyses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.id} · {a.name}
                  </option>
                ))}
              </select>
              {selectedAnalysis?.kind === "Image" && (
                <div className="detection-view-modes" role="group" aria-label="Image viewing mode">
                  <button
                    type="button"
                    className={viewMode === "original" ? "active" : ""}
                    onClick={() => setViewMode("original")}
                  >
                    Original
                  </button>
                  {selectedAnalysis.enhancedUrl && (
                    <button
                      type="button"
                      className={viewMode === "enhanced" ? "active" : ""}
                      onClick={() => setViewMode("enhanced")}
                    >
                      Enhanced
                    </button>
                  )}
                  {selectedAnalysis.annotatedUrl && (
                    <button
                      type="button"
                      className={viewMode === "detection" ? "active" : ""}
                      onClick={() => setViewMode("detection")}
                    >
                      Detection Overlay
                    </button>
                  )}
                </div>
              )}
              {selectedAnalysis?.kind === "Image" && (
                <>
                  <button
                    type="button"
                    className={`button button-small ${drawMode ? "button-primary" : "button-secondary"}`}
                    onClick={() => setDrawMode((prev) => !prev)}
                  >
                    <Crosshair size={14} /> {drawMode ? "Drawing box..." : "Draw bounding box"}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => onRunDetection(selectedAnalysis.id)}
                    disabled={runningDetection}
                    title={aiConfigured ? "Run the connected underwater detection model" : "Connect a Roboflow or compatible inference endpoint in backend/.env first"}
                  >
                    <ScanEye size={14} /> {runningDetection ? "Detecting objects..." : "Run AI detection"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {!selectedAnalysis ? (
          <div className="empty-state">
            <ScanEye size={24} />
            <strong>No saved analyses to annotate</strong>
            <span>Start a new detection scan to upload an image directly into this workspace.</span>
            <button type="button" className="button button-primary button-small" onClick={() => setShowNewScan(true)}>
              <Plus size={14} /> New detection scan
            </button>
          </div>
        ) : (
          <>
            {selectedAnalysis.kind === "Image" ? (
              <div className="real-compare-wrap">
                <div
                  ref={stageRef}
                  className={`annotation-canvas-stage ${drawMode ? "is-drawing" : ""}`}
                  onMouseDown={handlePointerDown}
                  onMouseMove={handlePointerMove}
                  onMouseUp={handlePointerUp}
                  onMouseLeave={handlePointerUp}
                >
                  <img
                    src={
                      viewMode === "enhanced"
                        ? selectedAnalysis.enhancedUrl
                        : viewMode === "detection"
                          ? selectedAnalysis.annotatedUrl || selectedAnalysis.originalUrl
                          : selectedAnalysis.originalUrl
                    }
                    alt={selectedAnalysis.name}
                    draggable={false}
                  />

                  {annotations
                    .filter((a) => a.bboxX !== null && a.bboxY !== null)
                    .map((ann) => (
                      <div
                        key={ann.id}
                        className={`detect-box ${ann.source === "ai" ? "detect-blue" : ""}`}
                        style={{
                          left: `${ann.bboxX}%`,
                          top: `${ann.bboxY}%`,
                          width: `${ann.bboxW}%`,
                          height: `${ann.bboxH}%`,
                        }}
                      >
                        <span>
                          {ann.label}
                          {ann.confidence !== null ? ` · ${ann.confidence}%` : ""}
                        </span>
                      </div>
                    ))}

                  {draftBox && (
                    <div
                      className="detect-box detect-draft"
                      style={{
                        left: `${draftBox.bboxX}%`,
                        top: `${draftBox.bboxY}%`,
                        width: `${draftBox.bboxW}%`,
                        height: `${draftBox.bboxH}%`,
                      }}
                    >
                      <span>New box ({draftBox.bboxW}% × {draftBox.bboxH}%)</span>
                    </div>
                  )}

                  <div className="canvas-top-label">
                    <span className="live-dot" />
                    {drawMode
                      ? "DRAG ON IMAGE TO MARK BOUNDING BOX"
                      : viewMode === "enhanced"
                        ? "ENHANCED VIEW"
                        : viewMode === "detection"
                          ? "DETECTION OVERLAY"
                          : "ORIGINAL VIEW"}
                  </div>
                </div>
              </div>
            ) : (
              <div className="real-compare-wrap">
                <div className="real-compare-stage">
                  <video
                    src={selectedAnalysis.originalUrl}
                    controls
                    style={{ width: "100%", height: "100%", objectFit: "contain" }}
                  />
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} style={{ marginTop: 18 }}>
              <div className="annotation-form-grid">
                <input
                  className="inline-input"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Observation label (e.g., Coral bleaching patch, Fishing line)"
                  disabled={submitting}
                />
                <select
                  className="inline-input"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  disabled={submitting}
                >
                  <option value="Marine debris">Marine debris</option>
                  <option value="Infrastructure">Infrastructure</option>
                  <option value="Marine life">Marine life</option>
                  <option value="Water clarity">Water clarity</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div style={{ padding: "0 18px 12px", display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  className="inline-input"
                  style={{ flex: 1, minWidth: 200 }}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional location/visibility notes..."
                  disabled={submitting}
                />
                {draftBox && (
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => setDraftBox(null)}
                  >
                    Clear box ({draftBox.bboxW}% × {draftBox.bboxH}%)
                  </button>
                )}
                <button type="submit" className="button button-primary button-small" disabled={submitting}>
                  <Plus size={14} /> {submitting ? "Saving..." : draftBox ? "Save observation + box" : "Log observation"}
                </button>
              </div>
              {formError && (
                <p className="field-error-text" style={{ padding: "0 18px", margin: "0 0 10px" }}>
                  {formError}
                </p>
              )}
            </form>

            <div className="object-list-heading">
              <h3>Recorded observations &amp; detections</h3>
              <span className="type-pill">{annotations.length} saved</span>
            </div>
            <div className="object-list">
              {loadingAnnotations ? (
                <div className="empty-state"><span>Loading annotations...</span></div>
              ) : annotations.length === 0 ? (
                <div className="empty-state">
                  <strong>No observations yet</strong>
                  <span>Enable “Draw bounding box” above or log a text observation for {selectedAnalysis.name}.</span>
                </div>
              ) : (
                annotations.map((ann, idx) => (
                  <div className="object-row" key={ann.id}>
                    <div className={`object-swatch ${ann.source === "ai" ? "blue" : "mint"}`}>{idx + 1}</div>
                    <div className="object-name">
                      <strong>{ann.label}</strong>
                      <span>
                        {ann.category}
                        {ann.bboxX !== null ? ` · Box (${ann.bboxX}%, ${ann.bboxY}%, ${ann.bboxW}%×${ann.bboxH}%)` : ""}
                        {ann.notes ? ` · ${ann.notes}` : ""}
                      </span>
                    </div>
                    <span className="review-tag">
                      {ann.source === "ai"
                        ? `AI${ann.confidence !== null ? ` ${ann.confidence}%` : ""}`
                        : "Manual tag"}
                    </span>
                    <button
                      type="button"
                      className="row-action danger"
                      title="Delete observation"
                      onClick={() => onDeleteAnnotation(selectedAnalysis.id, ann.id)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </section>
    </>
  );
}

export function HistoryPage({
  analyses,
  summary,
  loading,
  searchTerm,
  kindFilter,
  setKindFilter,
  statusFilter,
  setStatusFilter,
  sortBy,
  setSortBy,
  categoryFilter,
  setCategoryFilter,
  dateFrom,
  setDateFrom,
  dateTo,
  setDateTo,
  processingStatusFilter,
  setProcessingStatusFilter,
  onClearFilters,
  onExportBatch,
  onInspect,
  onReport,
  onDelete,
  onAnalyze,
}) {
  const [page, setPage] = useState(0);
  const pageSize = 10;

  useEffect(() => {
    setPage(0);
  }, [searchTerm, kindFilter, statusFilter, sortBy, categoryFilter, dateFrom, dateTo, processingStatusFilter]);

  const totalPages = Math.max(1, Math.ceil(analyses.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const visibleAnalyses = analyses.slice(safePage * pageSize, safePage * pageSize + pageSize);

  return (
    <>
      <PageHeading
        eyebrow="PERSISTENT ARCHIVE"
        title="History & reports"
        subtitle="Filter and sort saved scans, export CSV/JSON archives or individual field reports, and inspect imagery."
        action={
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => onExportBatch("csv")}
              disabled={!analyses.length}
            >
              <Download size={15} /> Export CSV
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => onExportBatch("json")}
              disabled={!analyses.length}
            >
              <Download size={15} /> Export JSON
            </button>
            <button type="button" className="button button-primary" onClick={onAnalyze}>
              <Plus size={16} /> New scan
            </button>
          </div>
        }
      />

      <div className="history-stats">
        <div>
          <span>Total Activities</span>
          <strong>{loading ? "—" : summary.total}</strong>
        </div>
        <div>
          <span>Image Analyses</span>
          <strong>{loading ? "—" : summary.imageAnalyses ?? 0}</strong>
        </div>
        <div>
          <span>Image Enhancements</span>
          <strong>{loading ? "—" : summary.imageEnhancements ?? 0}</strong>
        </div>
        <div>
          <span>Object Detections</span>
          <strong>{loading ? "—" : summary.objectDetections ?? 0}</strong>
        </div>
        <div>
          <span>Video Analyses</span>
          <strong>{loading ? "—" : summary.videoAnalyses ?? summary.videos ?? 0}</strong>
        </div>
      </div>

      <section className="panel history-panel">
        <div className="panel-heading">
          <div>
            <h3>Analysis history</h3>
            <p>{searchTerm ? `Filtered by “${searchTerm}”` : "Your saved SQLite analysis records"}</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <select
              className="inline-input"
              style={{ width: "auto" }}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort analyses"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name (A–Z)</option>
              <option value="size">Largest file</option>
            </select>
            <span className="type-pill">{analyses.length} shown</span>
          </div>
        </div>

        <div className="filter-bar history-category-tabs" role="tablist" aria-label="Activity category">
          {["All Activities", "Image Analysis", "Image Enhancement", "Object Detection", "Video Analysis"].map((category) => (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={categoryFilter === category}
              className={`filter-chip ${categoryFilter === category ? "active" : ""}`}
              onClick={() => setCategoryFilter(category)}
            >
              {category}
            </button>
          ))}
        </div>

        <div className="filter-bar history-filter-bar">
          {["All", "Image", "Video"].map((k) => (
            <button
              key={k}
              type="button"
              className={`filter-chip ${kindFilter === k ? "active" : ""}`}
              onClick={() => setKindFilter(k)}
            >
              {k === "All" ? "All media" : `${k}s`}
            </button>
          ))}
          {["All", "Review", "Reviewed"].map((s) => (
            <button
              key={s}
              type="button"
              className={`filter-chip ${statusFilter === s ? "active" : ""}`}
              onClick={() => setStatusFilter(s)}
            >
              {s === "All" ? "Any status" : s === "Review" ? "Needs review" : "Reviewed"}
            </button>
          ))}
          <select
            className="inline-input"
            value={processingStatusFilter}
            onChange={(e) => setProcessingStatusFilter(e.target.value)}
            aria-label="Processing status"
          >
            <option value="All">All processing statuses</option>
            <option value="completed">Completed</option>
            <option value="completed_with_warning">Completed with warning</option>
            <option value="processing">Processing</option>
            <option value="failed">Failed</option>
          </select>
          <label className="history-date-filter">
            <span>From</span>
            <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </label>
          <label className="history-date-filter">
            <span>To</span>
            <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </label>
          <button type="button" className="button button-secondary button-small" onClick={onClearFilters}>
            <X size={14} /> Clear filters
          </button>
        </div>

        <AnalysisTable
          analyses={visibleAnalyses}
          loading={loading}
          onInspect={onInspect}
          onReport={onReport}
          onDelete={onDelete}
          emptyTitle={
            searchTerm || kindFilter !== "All" || statusFilter !== "All" || categoryFilter !== "All Activities" || dateFrom || dateTo || processingStatusFilter !== "All"
              ? "No matching records"
              : `No ${categoryFilter === "All Activities" ? "activity" : categoryFilter.toLowerCase()} history yet`
          }
          emptySubtitle={
            searchTerm || kindFilter !== "All" || statusFilter !== "All" || categoryFilter !== "All Activities" || dateFrom || dateTo || processingStatusFilter !== "All"
              ? "Adjust or clear filters to show applicable saved records."
              : "Upload underwater imagery in Analyze to start your workspace history."
          }
        />

        {totalPages > 1 && (
          <div className="pagination-bar">
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              Previous
            </button>
            <span>Page {safePage + 1} of {totalPages}</span>
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              Next
            </button>
          </div>
        )}

        <div className="history-footnote">
          <FileText size={15} />
          <span>Reports &amp; batch exports are generated directly from `/api/analyses/:id/report` and `/api/analyses/export`.</span>
        </div>
      </section>
    </>
  );
}

export function AccountPage({
  user,
  accountStats,
  sessions = [],
  onSaveProfile,
  onChangePassword,
  onRevokeSession,
  onLogout,
}) {
  const [fullName, setFullName] = useState(user?.fullName || "");
  const [role, setRole] = useState(user?.role || "Marine Researcher");
  const [station, setStation] = useState(user?.station || "FIELD STATION 07");
  const [prefs, setPrefs] = useState(
    user?.preferences || { enhance: true, colorRecover: true, sharpen: true, compare: true },
  );
  const [profileErrors, setProfileErrors] = useState({});
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [passErrors, setPassErrors] = useState({});
  const [savingPass, setSavingPass] = useState(false);

  useEffect(() => {
    if (user) {
      setFullName(user.fullName || "");
      setRole(user.role || "Marine Researcher");
      setStation(user.station || "FIELD STATION 07");
      if (user.preferences) {
        setPrefs(user.preferences);
      }
    }
  }, [user]);

  const passwordChecks = getPasswordChecks(newPassword);

  const initials = (fullName || user?.fullName || "AS")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");

  async function submitProfileAndPrefs() {
    const errs = {};
    const nameErr = validateFullName(fullName);
    if (nameErr) errs.fullName = nameErr;
    if (role.trim().length > 80) errs.role = "Role must be 80 characters or fewer.";
    if (station.trim().length > 60) errs.station = "Station must be 60 characters or fewer.";
    setProfileErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingProfile(true);
    try {
      await onSaveProfile({
        fullName: fullName.trim(),
        role: role.trim(),
        station: station.trim(),
        preferences: prefs,
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleProfileSubmit(e) {
    e.preventDefault();
    await submitProfileAndPrefs();
  }

  async function handlePasswordSubmit(e) {
    e.preventDefault();
    const errs = {};
    if (!currentPassword) errs.currentPassword = "Current password is required.";
    const newErr = validatePassword(newPassword);
    if (newErr) errs.newPassword = newErr;
    const confErr = validateConfirmPassword(newPassword, confirmNewPassword);
    if (confErr) errs.confirmNewPassword = confErr;
    setPassErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingPass(true);
    try {
      const ok = await onChangePassword({
        currentPassword,
        newPassword,
        confirmNewPassword,
      });
      if (ok) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmNewPassword("");
      }
    } finally {
      setSavingPass(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="PERSONAL SETTINGS"
        title="Account & security"
        subtitle="Manage your researcher profile, default pipeline settings, active sessions, and credentials."
        action={
          <button type="button" className="button button-secondary" onClick={onLogout}>
            <LogOut size={15} /> Log out
          </button>
        }
      />

      <div className="account-layout">
        <div style={{ display: "grid", gap: 15 }}>
          <section className="panel account-panel">
            <div className="panel-heading">
              <div>
                <h3>Profile information</h3>
                <p>Persisted to your SQLite account record.</p>
              </div>
            </div>

            <div className="profile-banner">
              <div className="profile-avatar">{initials}</div>
              <div>
                <strong>{fullName || user?.fullName}</strong>
                <span>{user?.email}</span>
              </div>
              <span className="verified-pill">
                <CheckCircle2 size={13} /> Authenticated
              </span>
            </div>

            <form onSubmit={handleProfileSubmit} noValidate>
              <label className="field-label">
                Full name
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  disabled={savingProfile}
                />
                {profileErrors.fullName && (
                  <span className="field-error-text">{profileErrors.fullName}</span>
                )}
              </label>

              <label className="field-label">
                Email address
                <input type="email" value={user?.email || ""} disabled />
              </label>

              <label className="field-label">
                Role
                <input
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="Marine Researcher"
                  disabled={savingProfile}
                />
                {profileErrors.role && (
                  <span className="field-error-text">{profileErrors.role}</span>
                )}
              </label>

              <label className="field-label">
                Field station
                <input
                  value={station}
                  onChange={(e) => setStation(e.target.value)}
                  placeholder="FIELD STATION 07"
                  disabled={savingProfile}
                />
                {profileErrors.station && (
                  <span className="field-error-text">{profileErrors.station}</span>
                )}
              </label>

              <div className="form-actions">
                <button type="submit" className="button button-primary" disabled={savingProfile}>
                  {savingProfile ? "Saving..." : "Save changes"} <Check size={15} />
                </button>
              </div>
            </form>
          </section>

          <section className="panel account-panel">
            <div className="panel-heading">
              <div>
                <h3>Active sessions</h3>
                <p>Revoke other browser sessions signed into your account.</p>
              </div>
              <span className="type-pill">{accountStats?.activeSessions ?? sessions.length} active</span>
            </div>

            <div className="object-list">
              {sessions.length === 0 ? (
                <div className="empty-state" style={{ padding: 20 }}>
                  <span>Loading active sessions...</span>
                </div>
              ) : (
                sessions.map((sess) => (
                  <div className="object-row" key={sess.id}>
                    <div className="object-swatch blue"><Monitor size={14} /></div>
                    <div className="object-name">
                      <strong>{sess.userAgent.slice(0, 68)}</strong>
                      <span>
                        IP: {sess.ipAddress} · Signed in {new Date(sess.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {sess.isCurrent ? (
                      <span className="review-tag">Current</span>
                    ) : (
                      <button
                        type="button"
                        className="button button-danger button-small"
                        onClick={() => onRevokeSession(sess.id)}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        <div style={{ display: "grid", gap: 15 }}>
          <section className="panel preferences-panel">
            <div className="panel-heading">
              <div>
                <h3>Default enhancement preferences</h3>
                <p>Applied when opening the Analyze workspace</p>
              </div>
            </div>

            {[
              ["enhance", "Contrast & haze normalization", "Run Sharp normalization on uploads"],
              ["colorRecover", "Underwater color balance", "Apply red recovery & saturation"],
              ["sharpen", "Edge sharpening", "Apply detail sharpening filter"],
              ["compare", "Side-by-side comparison", "Show interactive slider by default"],
            ].map(([key, title, desc]) => (
              <div className="preference-row" key={key}>
                <div>
                  <strong>{title}</strong>
                  <span>{desc}</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(prefs[key])}
                  className={`toggle-btn ${prefs[key] ? "on" : ""}`}
                  onClick={() => setPrefs((prev) => ({ ...prev, [key]: !prev[key] }))}
                >
                  <i />
                </button>
              </div>
            ))}

            <div className="form-actions" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={submitProfileAndPrefs}
                disabled={savingProfile}
              >
                <Check size={14} /> {savingProfile ? "Saving..." : "Save preferences"}
              </button>
            </div>
          </section>

          <section className="panel account-panel">
            <div className="panel-heading">
              <div>
                <h3>Change password</h3>
                <p>Updating your password signs out other active sessions.</p>
              </div>
              <span className="settings-icon"><Lock size={16} /></span>
            </div>

            <form onSubmit={handlePasswordSubmit} noValidate>
              <label className="field-label">
                Current password
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  autoComplete="current-password"
                  disabled={savingPass}
                />
                {passErrors.currentPassword && (
                  <span className="field-error-text">{passErrors.currentPassword}</span>
                )}
              </label>

              <label className="field-label">
                New password
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 chars, upper, lower, number"
                  autoComplete="new-password"
                  disabled={savingPass}
                />
                {passErrors.newPassword && (
                  <span className="field-error-text">{passErrors.newPassword}</span>
                )}
              </label>

              <div style={{ margin: "0 18px 14px", fontSize: 10, color: "#88a4b2", display: "grid", gap: 4 }}>
                {passwordChecks.map((rule) => (
                  <span key={rule.id} style={{ color: rule.met ? "#70e8d7" : "#7893a2" }}>
                    {rule.met ? "✓" : "•"} {rule.label}
                  </span>
                ))}
              </div>

              <label className="field-label">
                Confirm new password
                <input
                  type="password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  autoComplete="new-password"
                  disabled={savingPass}
                />
                {passErrors.confirmNewPassword && (
                  <span className="field-error-text">{passErrors.confirmNewPassword}</span>
                )}
              </label>

              <div className="form-actions">
                <button type="submit" className="button button-secondary" disabled={savingPass}>
                  {savingPass ? "Updating..." : "Update password"}
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
