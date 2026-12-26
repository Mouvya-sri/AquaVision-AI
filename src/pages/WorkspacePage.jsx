import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Waves, LayoutDashboard, ScanSearch, History, UserRound,
  Bell, Search, ChevronDown, ScanEye,
  AlertTriangle, X, Menu, LogOut, CheckCircle2,
  Trash2
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import AnalysisDetailModal from "../components/AnalysisDetailModal.jsx";
import {
  NavItem,
  Dashboard,
  AnalyzePage,
  DetectionPage,
  HistoryPage,
  AccountPage,
} from "../components/WorkspaceComponents.jsx";

const TAB_BY_PATH = {
  "/dashboard": "Dashboard",
  "/dashboard/analyze": "Analyze",
  "/dashboard/detection": "Object Detection",
  "/dashboard/history": "History & Reports",
  "/dashboard/account": "Account",
};

const PATH_BY_TAB = {
  Dashboard: "/dashboard",
  Analyze: "/dashboard/analyze",
  "Object Detection": "/dashboard/detection",
  "History & Reports": "/dashboard/history",
  Account: "/dashboard/account",
};

export default function WorkspacePage() {
  const { user, setUser, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const active = TAB_BY_PATH[location.pathname] || "Dashboard";

  const [mobileNav, setMobileNav] = useState(false);
  const [backendStatus, setBackendStatus] = useState("connecting");
  const [notice, setNotice] = useState(null);

  const [analyses, setAnalyses] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    images: 0,
    videos: 0,
    imageAnalyses: 0,
    imageEnhancements: 0,
    objectDetections: 0,
    videoAnalyses: 0,
    enhanced: 0,
    needsReview: 0,
    reviewed: 0,
    totalAnnotations: 0,
    unreadAlerts: 0,
  });
  const [loadingAnalyses, setLoadingAnalyses] = useState(true);

  const [searchTerm, setSearchTerm] = useState("");
  const [kindFilter, setKindFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [sortBy, setSortBy] = useState("newest");
  const [categoryFilter, setCategoryFilter] = useState("All Activities");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [processingStatusFilter, setProcessingStatusFilter] = useState("All");

  // Upload & Analyze state
  const [mediaTab, setMediaTab] = useState("Image");
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [submittingUpload, setSubmittingUpload] = useState(false);
  const [latestResult, setLatestResult] = useState(null);
  const [settings, setSettings] = useState(() => ({
    preset: "balanced",
    enhance: user?.preferences?.enhance ?? true,
    colorRecover: user?.preferences?.colorRecover ?? true,
    sharpen: user?.preferences?.sharpen ?? true,
    compareResults: user?.preferences?.compare ?? true,
    redBoost: 1.05,
    saturation: 1.04,
    sharpenSigma: 1.15,
  }));

  // Inspection Modal state
  const [inspectedAnalysis, setInspectedAnalysis] = useState(null);
  const [inspectedAnnotations, setInspectedAnnotations] = useState([]);
  const [savingMeta, setSavingMeta] = useState(false);
  const [reenhancing, setReenhancing] = useState(false);

  // In-app delete confirmation for table row deletions
  const [pendingDeleteId, setPendingDeleteId] = useState("");

  // Annotations & Detection state
  const [selectedAnalysisId, setSelectedAnalysisId] = useState("");
  const [annotations, setAnnotations] = useState([]);
  const [loadingAnnotations, setLoadingAnnotations] = useState(false);
  const [runningDetection, setRunningDetection] = useState(false);
  const [latestDetectionResult, setLatestDetectionResult] = useState(null);
  const detectionRequestRef = useRef(0);
  const [capabilities, setCapabilities] = useState({
    sharpActive: true,
    maxUploadMb: 100,
    presets: [],
    detection: { configured: false, mode: "model_not_configured", modelName: null },
  });

  // Alerts popover state
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [unreadAlertsCount, setUnreadAlertsCount] = useState(0);

  // Account stats & sessions
  const [accountStats, setAccountStats] = useState({ activeSessions: 1, totalAnalyses: 0 });
  const [sessions, setSessions] = useState([]);

  const imageInput = useRef(null);
  const videoInput = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    if (user?.preferences) {
      setSettings((prev) => ({
        ...prev,
        enhance: user.preferences.enhance,
        colorRecover: user.preferences.colorRecover,
        sharpen: user.preferences.sharpen,
        compareResults: user.preferences.compare,
      }));
    }
  }, [user?.preferences]);

  useEffect(() => {
    function onKeyDown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const loadHealth = useCallback(async () => {
    try {
      await apiRequest("/api/health");
      setBackendStatus("online");
    } catch {
      setBackendStatus("offline");
    }
  }, []);

  const loadCapabilities = useCallback(async () => {
    try {
      const data = await apiRequest("/api/system/capabilities");
      setCapabilities(data);
    } catch {
      // Handled gracefully with defaults.
    }
  }, []);

  const loadAnalyses = useCallback(async () => {
    setLoadingAnalyses(true);
    try {
      const data = await apiRequest("/api/analyses");
      setAnalyses(data.analyses || []);
      if (data.summary) setSummary(data.summary);
      setBackendStatus("online");
      if (data.analyses?.length) {
        setSelectedAnalysisId((prev) => prev || data.analyses[0].id);
      }
    } catch (err) {
      if (err.status !== 401) {
        setNotice({ tone: "error", text: err.message || "Failed to load analyses." });
      }
    } finally {
      setLoadingAnalyses(false);
    }
  }, []);

  const loadAlerts = useCallback(async () => {
    try {
      const data = await apiRequest("/api/alerts");
      setAlerts(data.alerts || []);
      setUnreadAlertsCount(data.unreadCount ?? 0);
    } catch {
      // Ignore if offline or unauthorized (handled globally)
    }
  }, []);

  const loadAccountData = useCallback(async () => {
    try {
      const [accountData, sessionsData] = await Promise.all([
        apiRequest("/api/account"),
        apiRequest("/api/account/sessions"),
      ]);
      if (accountData.stats) setAccountStats(accountData.stats);
      if (sessionsData.sessions) setSessions(sessionsData.sessions);
    } catch {
      // Handled globally
    }
  }, []);

  useEffect(() => {
    loadHealth();
    loadCapabilities();
    loadAnalyses();
    loadAlerts();
    loadAccountData();
  }, [loadHealth, loadCapabilities, loadAnalyses, loadAlerts, loadAccountData]);

  // Load annotations when selected analysis changes in Detection tab
  useEffect(() => {
    let activeFlag = true;
    const targetId = selectedAnalysisId || analyses[0]?.id;
    if (!targetId) {
      setAnnotations([]);
      return undefined;
    }

    async function fetchDetail() {
      setLoadingAnnotations(true);
      try {
        const data = await apiRequest(`/api/analyses/${encodeURIComponent(targetId)}`);
        if (activeFlag) {
          setAnnotations(data.annotations || []);
        }
      } catch {
        if (activeFlag) setAnnotations([]);
      } finally {
        if (activeFlag) setLoadingAnnotations(false);
      }
    }

    fetchDetail();
    return () => {
      activeFlag = false;
    };
  }, [selectedAnalysisId, analyses]);

  // Load annotations for inspected modal analysis
  useEffect(() => {
    let activeFlag = true;
    if (!inspectedAnalysis?.id) {
      setInspectedAnnotations([]);
      return undefined;
    }
    apiRequest(`/api/analyses/${encodeURIComponent(inspectedAnalysis.id)}`)
      .then((data) => {
        if (activeFlag) setInspectedAnnotations(data.annotations || []);
      })
      .catch(() => {
        if (activeFlag) setInspectedAnnotations([]);
      });
    return () => {
      activeFlag = false;
    };
  }, [inspectedAnalysis?.id]);

  const filteredAnalyses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = analyses.filter((item) => {
      const activityType =
        item.activityType ||
        (item.kind === "Video"
          ? "Video Analysis"
          : item.detectionStatus && item.detectionStatus !== "model_not_configured"
            ? "Object Detection"
            : item.enhancement === "processed"
              ? "Image Enhancement"
              : "Image Analysis");
      if (categoryFilter !== "All Activities" && activityType !== categoryFilter) return false;
      if (kindFilter !== "All" && item.kind !== kindFilter) return false;
      if (statusFilter === "Review" && !item.status.toLowerCase().includes("review")) return false;
      if (statusFilter === "Reviewed" && item.status !== "Reviewed") return false;
      if (processingStatusFilter !== "All" && (item.processingStatus || "completed") !== processingStatusFilter) return false;
      if (dateFrom && item.createdAt.slice(0, 10) < dateFrom) return false;
      if (dateTo && item.createdAt.slice(0, 10) > dateTo) return false;
      if (q) {
        const hay = `${item.id} ${item.name} ${item.kind} ${activityType} ${item.status} ${item.notes || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "oldest") {
      return [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    if (sortBy === "name") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sortBy === "size") {
      return [...list].sort((a, b) => (b.fileSize || 0) - (a.fileSize || 0));
    }
    return list;
  }, [analyses, searchTerm, kindFilter, statusFilter, sortBy, categoryFilter, dateFrom, dateTo, processingStatusFilter]);

  const choosePage = (tab) => {
    const targetPath = PATH_BY_TAB[tab] || "/dashboard";
    navigate(targetPath);
    setMobileNav(false);
    setAlertsOpen(false);
  };

  const resetUpload = () => {
    if (preview) URL.revokeObjectURL(preview);
    setFile(null);
    setPreview("");
    if (imageInput.current) imageInput.current.value = "";
    if (videoInput.current) videoInput.current.value = "";
  };

  const handleFile = (selected) => {
    if (!selected) return;
    const isVideo = selected.type.startsWith("video/");
    const isImage = selected.type.startsWith("image/");
    if ((mediaTab === "Image" && !isImage) || (mediaTab === "Video" && !isVideo)) {
      setNotice({
        tone: "error",
        text: `Please choose a ${mediaTab.toLowerCase()} file for the selected tab.`,
      });
      return;
    }
    if (selected.size > 100 * 1024 * 1024) {
      setNotice({ tone: "error", text: "Please choose a file smaller than 100 MB." });
      return;
    }
    setNotice(null);
    if (preview) URL.revokeObjectURL(preview);
    setFile(selected);
    setPreview(URL.createObjectURL(selected));
  };

  const handleRunAnalysis = async () => {
    if (!file) {
      setNotice({
        tone: "error",
        text: `Upload an ${mediaTab.toLowerCase()} first to run analysis.`,
      });
      return;
    }

    setSubmittingUpload(true);
    setNotice(null);
    const body = new FormData();
    body.append("media", file);
    body.append("kind", mediaTab);
    body.append("preset", settings.preset || "balanced");
    body.append("enhance", String(settings.enhance));
    body.append("colorRecover", String(settings.colorRecover));
    body.append("sharpen", String(settings.sharpen));
    body.append("compareResults", String(settings.compareResults));
    body.append("redBoost", String(settings.redBoost));
    body.append("saturation", String(settings.saturation));
    body.append("sharpenSigma", String(settings.sharpenSigma));

    try {
      const data = await apiRequest("/api/analyze", { method: "POST", body });
      setLatestResult(data.analysis);
      setSelectedAnalysisId(data.analysis.id);
      setNotice({ tone: "success", text: data.message });
      await Promise.all([loadAnalyses(), loadAlerts(), loadAccountData()]);
    } catch (err) {
      setNotice({
        tone: "error",
        text: err.message || "Upload failed. Check that the backend server is running.",
      });
    } finally {
      setSubmittingUpload(false);
    }
  };

  const handleReenhance = async (id, payload) => {
    setReenhancing(true);
    try {
      const data = await apiRequest(`/api/analyses/${encodeURIComponent(id)}/enhance`, {
        method: "POST",
        body: payload,
      });
      setInspectedAnalysis(data.analysis);
      if (latestResult?.id === id) setLatestResult(data.analysis);
      setNotice({ tone: "success", text: data.message || "Re-enhancement complete." });
      await Promise.all([loadAnalyses(), loadAlerts()]);
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Could not re-enhance image." });
    } finally {
      setReenhancing(false);
    }
  };

  const [uploadingDetection, setUploadingDetection] = useState(false);

  const clearDetectionSelection = () => {
    detectionRequestRef.current += 1;
    setLatestDetectionResult(null);
    setAnnotations([]);
    setNotice(null);
    setUploadingDetection(false);
    setRunningDetection(false);
  };

  // Detection scans are uploaded directly to the detection workspace and never
  // pass through the image-enhancement workflow.
  const handleDetectionUpload = async (selectedFile, isCurrentSelection = () => true) => {
    if (!selectedFile || !selectedFile.type.startsWith("image/")) {
      return { success: false, message: "Choose an image file for object detection." };
    }
    if (selectedFile.size > 20 * 1024 * 1024) {
      return { success: false, message: "Choose an image smaller than 20 MB." };
    }

    const requestId = detectionRequestRef.current;
    const isCurrentRequest = () => requestId === detectionRequestRef.current && isCurrentSelection();
    setUploadingDetection(true);
    setLatestDetectionResult(null);
    setNotice(null);
    const body = new FormData();
    body.append("media", selectedFile);
    body.append("kind", "Image");
    body.append("enhance", "false");
    body.append("colorRecover", "false");
    body.append("sharpen", "false");
    body.append("compareResults", "false");

    try {
      const data = await apiRequest("/api/analyze", { method: "POST", body });
      if (!isCurrentRequest()) return { success: false };
      const scan = data.analysis;
      setSelectedAnalysisId(scan.id);
      setAnnotations([]);
      setNotice({ tone: "success", text: "Image added to Object Detection without enhancement." });
      await Promise.all([loadAnalyses(), loadAlerts(), loadAccountData()]);
      if (!isCurrentRequest()) return { success: false };
      const result = await handleRunDetection(scan.id, isCurrentRequest);
      if (result?.error) {
        return { success: false, message: result.error };
      }
      return result ? { success: true } : { success: false };
    } catch (err) {
      if (!isCurrentRequest()) return { success: false };
      const message = err.message || "Could not create detection scan.";
      setNotice({ tone: "error", text: message });
      return { success: false, message };
    } finally {
      if (isCurrentRequest()) setUploadingDetection(false);
    }
  };

  const handleRunDetection = async (id, isCurrentRequest) => {
    const requestId = detectionRequestRef.current;
    const isCurrent = isCurrentRequest || (() => requestId === detectionRequestRef.current);
    if (!isCurrent()) return null;
    setRunningDetection(true);
    try {
      const data = await apiRequest(`/api/analyses/${encodeURIComponent(id)}/detect`, {
        method: "POST",
      });
      if (!isCurrent()) return null;
      setAnnotations(data.annotations || []);
      setLatestDetectionResult(data);
      setNotice({ tone: "success", text: data.message });
      await loadAnalyses();
      return data;
    } catch (err) {
      if (!isCurrent()) return null;
      setLatestDetectionResult(null);
      setNotice({
        tone: "error",
        text: err.message || "Detection could not be completed.",
      });
      return { error: err.message || "Detection could not be completed." };
    } finally {
      if (isCurrent()) setRunningDetection(false);
    }
  };

  const handleExportReport = async (item) => {
    try {
      const data = await apiRequest(`/api/analyses/${encodeURIComponent(item.id)}/report`);
      const r = data.report;
      const a = r.analysis;
      const lines = [
        "====================================================",
        "AQUASENTINEL FIELD INTELLIGENCE — ANALYSIS REPORT",
        "====================================================",
        `Generated At:     ${r.generatedAt}`,
        `Operator:         ${r.operator.fullName} (${r.operator.email})`,
        `Station:          ${r.operator.station}`,
        "",
        `Analysis ID:      ${a.id}`,
        `File Name:        ${a.name}`,
        `Media Type:       ${a.kind} (${a.mimeType})`,
        `File Size:        ${(a.fileSize / 1024).toFixed(1)} KB`,
        a.width && a.height ? `Dimensions:       ${a.width} x ${a.height} px` : "Dimensions:       N/A",
        `Uploaded At:      ${a.createdAt}`,
        `Status:           ${a.status}`,
        `Enhancement:      ${a.enhancement} (${a.settings?.preset || "balanced"})`,
        `Detection Status: ${a.detectionStatus}`,
        ...(a.metrics?.before
          ? [
              `Contrast Score:   ${a.metrics.before.contrastScore}${a.metrics.after ? ` -> ${a.metrics.after.contrastScore}` : ""}`,
              `Red Balance:      ${a.metrics.before.redBalanceRatio}${a.metrics.after ? ` -> ${a.metrics.after.redBalanceRatio}` : ""}`,
              ...(a.metrics.before.edgeSharpness !== undefined
                ? [
                    `Edge Clarity:     ${a.metrics.before.edgeSharpness}${a.metrics.after?.edgeSharpness !== undefined ? ` -> ${a.metrics.after.edgeSharpness}` : ""}`,
                    `Local Contrast:   ${a.metrics.before.localContrast}${a.metrics.after?.localContrast !== undefined ? ` -> ${a.metrics.after.localContrast}` : ""}`,
                    `Color Cast Index: ${a.metrics.before.colorCastIndex}${a.metrics.after?.colorCastIndex !== undefined ? ` -> ${a.metrics.after.colorCastIndex}` : ""}`,
                    `Noise Estimate:   ${a.metrics.before.noiseEstimate}${a.metrics.after?.noiseEstimate !== undefined ? ` -> ${a.metrics.after.noiseEstimate}` : ""}`,
                  ]
                : []),
              ...(a.metrics.recoverabilityNote ? [`Limitation Note:  ${a.metrics.recoverabilityNote}`] : []),
            ]
          : []),
        "",
        "Field Notes:",
        a.notes ? a.notes : "(No field notes recorded)",
        "",
        `Observations & Detections (${r.annotations.length}):`,
        ...(r.annotations.length
          ? r.annotations.map((ann, idx) => {
              const box =
                ann.bboxX !== null
                  ? ` [bbox: x=${ann.bboxX}%, y=${ann.bboxY}%, w=${ann.bboxW}%, h=${ann.bboxH}%]`
                  : "";
              const conf = ann.confidence !== null ? ` (${ann.confidence}%)` : "";
              return `  ${idx + 1}. [${ann.source?.toUpperCase() || "MANUAL"} · ${ann.category}] ${ann.label}${conf}${box}${ann.notes ? ` — ${ann.notes}` : ""}`;
            })
          : ["  (No observations logged)"]),
      ];

      const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${a.id}-report.txt`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice({ tone: "success", text: `Exported field report for ${a.id}.` });
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Could not generate report." });
    }
  };

  const handleExportBatch = async (format) => {
    try {
      const params = new URLSearchParams({
        format,
        search: searchTerm,
        kind: kindFilter,
        status: statusFilter,
        sort: sortBy,
        module: categoryFilter,
        dateFrom,
        dateTo,
        processingStatus: processingStatusFilter,
      });
      const response = await fetch(`/api/analyses/export?${params.toString()}`, {
        credentials: "include",
      });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || "Batch export failed.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `aquasentinel-analyses.${format}`;
      link.click();
      URL.revokeObjectURL(url);
      setNotice({ tone: "success", text: `Exported matching analyses as ${format.toUpperCase()}.` });
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Batch export failed." });
    }
  };

  const handleSaveMeta = async (id, payload) => {
    setSavingMeta(true);
    try {
      const data = await apiRequest(`/api/analyses/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: payload,
      });
      setInspectedAnalysis(data.analysis);
      if (latestResult?.id === id) setLatestResult(data.analysis);
      setNotice({ tone: "success", text: "Analysis status and notes saved." });
      await loadAnalyses();
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Could not update analysis." });
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDeleteAnalysis = async (id) => {
    try {
      await apiRequest(`/api/analyses/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (inspectedAnalysis?.id === id) setInspectedAnalysis(null);
      if (latestResult?.id === id) setLatestResult(null);
      if (selectedAnalysisId === id) setSelectedAnalysisId("");
      setPendingDeleteId("");
      setNotice({ tone: "success", text: `Deleted analysis ${id}.` });
      await Promise.all([loadAnalyses(), loadAlerts(), loadAccountData()]);
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Failed to delete analysis." });
    }
  };

  const handleAddAnnotation = async (analysisId, payload) => {
    const data = await apiRequest(`/api/analyses/${encodeURIComponent(analysisId)}/annotations`, {
      method: "POST",
      body: payload,
    });
    setAnnotations(data.annotations || []);
    setNotice({ tone: "success", text: "Field observation saved to SQLite." });
    await loadAnalyses();
  };

  const handleDeleteAnnotation = async (analysisId, annotationId) => {
    try {
      const data = await apiRequest(
        `/api/analyses/${encodeURIComponent(analysisId)}/annotations/${annotationId}`,
        { method: "DELETE" },
      );
      setAnnotations(data.annotations || []);
      setNotice({ tone: "success", text: "Observation removed." });
      await loadAnalyses();
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Failed to delete observation." });
    }
  };

  const handleMarkAlertRead = async (alertId) => {
    try {
      await apiRequest(`/api/alerts/${alertId}/read`, { method: "PATCH" });
      await loadAlerts();
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Could not mark alert as read." });
    }
  };

  const handleMarkAllAlertsRead = async () => {
    try {
      await apiRequest("/api/alerts/read-all", { method: "POST" });
      await loadAlerts();
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Could not mark all alerts read." });
    }
  };

  const handleDeleteAlert = async (alertId) => {
    try {
      await apiRequest(`/api/alerts/${alertId}`, { method: "DELETE" });
      await loadAlerts();
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Could not delete alert." });
    }
  };

  const handleSaveProfile = async (payload) => {
    try {
      const data = await apiRequest("/api/account", { method: "PATCH", body: payload });
      setUser(data.user);
      setNotice({ tone: "success", text: data.message || "Profile saved." });
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Could not update profile." });
    }
  };

  const handleChangePassword = async (payload) => {
    try {
      const data = await apiRequest("/api/account/password", { method: "POST", body: payload });
      setNotice({ tone: "success", text: data.message });
      await loadAccountData();
      return true;
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Could not update password." });
      return false;
    }
  };

  const handleRevokeSession = async (sessionId) => {
    try {
      await apiRequest(`/api/account/sessions/${sessionId}`, { method: "DELETE" });
      setNotice({ tone: "success", text: "Session revoked." });
      await loadAccountData();
    } catch (err) {
      setNotice({ tone: "error", text: err.message || "Could not revoke session." });
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/", { replace: true });
  };

  const initials = (user?.fullName || "AS")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");

  const pageTitle =
    active === "Analyze"
      ? "Analyze media"
      : active === "Object Detection"
        ? "Object detection"
        : active === "History & Reports"
          ? "History & reports"
          : active;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand">
          <Link to="/dashboard" className="brand-mark" aria-label="AquaSentinel Workspace">
            <Waves size={22} strokeWidth={2.2} />
          </Link>
          <div>
            <div className="brand-name">AquaSentinel<span> AI</span></div>
            <div className="brand-caption">UNDERWATER INTELLIGENCE</div>
          </div>
          <button
            type="button"
            className="icon-button sidebar-close"
            onClick={() => setMobileNav(false)}
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <button
          type="button"
          className="workspace-pill"
          onClick={() => choosePage("Account")}
          title="Manage station & account settings"
        >
          <span className="live-dot" />
          <span>{user?.station || "FIELD STATION 07"}</span>
          <ChevronDown size={14} />
        </button>

        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav">
          <NavItem
            icon={<LayoutDashboard size={18} />}
            label="Dashboard"
            active={active === "Dashboard"}
            onClick={() => choosePage("Dashboard")}
          />
          <NavItem
            icon={<ScanSearch size={18} />}
            label="Analyze"
            active={active === "Analyze"}
            onClick={() => choosePage("Analyze")}
            tag="ENHANCE"
          />
          <NavItem
            icon={<ScanEye size={18} />}
            label="Object Detection"
            active={active === "Object Detection"}
            onClick={() => choosePage("Object Detection")}
          />
          <NavItem
            icon={<History size={18} />}
            label="History & Reports"
            active={active === "History & Reports"}
            onClick={() => choosePage("History & Reports")}
          />
        </nav>

        <div className="sidebar-bottom">
          <button
            type="button"
            className={`nav-item ${active === "Account" ? "active" : ""}`}
            onClick={() => choosePage("Account")}
          >
            <UserRound size={18} />
            <span>Account</span>
          </button>

          <button type="button" className="nav-item" onClick={handleLogout}>
            <LogOut size={17} />
            <span>Log out</span>
          </button>

          <div className="sidebar-user">
            <div className="avatar">{initials}</div>
            <div className="user-meta">
              <strong>{user?.fullName}</strong>
              <span>{user?.role || "Marine Researcher"}</span>
            </div>
            <button
              type="button"
              className="more-button"
              onClick={() => choosePage("Account")}
              aria-label="Account settings"
            >
              •••
            </button>
          </div>
        </div>
      </aside>

      {mobileNav && (
        <button
          type="button"
          className="mobile-scrim"
          onClick={() => setMobileNav(false)}
          aria-label="Close navigation"
        />
      )}

      <main className="main-area">
        <header className="topbar">
          <button
            type="button"
            className="icon-button mobile-menu"
            onClick={() => setMobileNav(true)}
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>

          <div className="breadcrumbs">
            <span>{user?.station || "FIELD STATION 07"}</span>
            <span className="crumb-slash">/</span>
            <strong>{pageTitle}</strong>
          </div>

          <div className="top-actions">
            <label className="search-box">
              <Search size={16} />
              <input
                ref={searchInputRef}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search analyses..."
                aria-label="Search analyses"
              />
              <kbd>⌘ K</kbd>
            </label>

            <button
              type="button"
              className="icon-button notification-button"
              onClick={() => setAlertsOpen((prev) => !prev)}
              aria-label="Toggle alerts"
              aria-expanded={alertsOpen}
            >
              <Bell size={18} />
              {unreadAlertsCount > 0 && <span className="unread-badge">{unreadAlertsCount}</span>}
            </button>

            <div className={`system-status ${backendStatus}`} title={`API ${backendStatus}`}>
              <i />
              <span>
                {backendStatus === "online"
                  ? "API CONNECTED"
                  : backendStatus === "connecting"
                    ? "CONNECTING"
                    : "API OFFLINE"}
              </span>
            </div>

            <button
              type="button"
              className="top-avatar"
              onClick={() => choosePage("Account")}
              title="Account settings"
              style={{ border: 0, cursor: "pointer" }}
            >
              {initials}
            </button>

            {alertsOpen && (
              <div className="alerts-popover" role="region" aria-label="Workspace alerts">
                <div className="alerts-popover-header">
                  <strong>Alerts ({unreadAlertsCount} unread)</strong>
                  {unreadAlertsCount > 0 && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={handleMarkAllAlertsRead}
                    >
                      Mark all read
                    </button>
                  )}
                </div>
                {alerts.length === 0 ? (
                  <div className="empty-state" style={{ padding: 24 }}>
                    <span>No alerts recorded.</span>
                  </div>
                ) : (
                  alerts.map((alert) => (
                    <div key={alert.id} className={`alert-item ${alert.isRead ? "" : "unread"}`}>
                      <div className="alert-item-top">
                        <strong>{alert.title}</strong>
                        <span className="type-pill">{alert.severity}</span>
                      </div>
                      <p>{alert.message}</p>
                      <div className="alert-item-actions">
                        <span>{new Date(alert.createdAt).toLocaleString()}</span>
                        <div style={{ display: "flex", gap: 6 }}>
                          {!alert.isRead && (
                            <button
                              type="button"
                              className="text-button"
                              onClick={() => handleMarkAlertRead(alert.id)}
                            >
                              Mark read
                            </button>
                          )}
                          <button
                            type="button"
                            className="row-action danger"
                            onClick={() => handleDeleteAlert(alert.id)}
                            aria-label="Delete alert"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </header>

        <div className="page-content">
          {notice && (
            <div className={`notice ${notice.tone ? `notice-${notice.tone}` : ""}`} role="status">
              <div>
                {notice.tone === "success" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
                <span>{notice.text}</span>
              </div>
              <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
                <X size={16} />
              </button>
            </div>
          )}

          {pendingDeleteId && (
            <div className="confirm-delete-bar" role="alert" style={{ margin: "0 0 16px" }}>
              <span>Permanently delete analysis {pendingDeleteId} and its stored media files?</span>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() => setPendingDeleteId("")}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="button button-danger button-small"
                  onClick={() => handleDeleteAnalysis(pendingDeleteId)}
                >
                  Confirm delete
                </button>
              </div>
            </div>
          )}

          {active === "Dashboard" && (
            <Dashboard
              user={user}
              analyses={filteredAnalyses}
              summary={summary}
              loading={loadingAnalyses}
              onAnalyze={() => choosePage("Analyze")}
              onHistory={() => choosePage("History & Reports")}
              onInspect={(item) => setInspectedAnalysis(item)}
              onReport={handleExportReport}
              onDelete={(id) => setPendingDeleteId(id)}
            />
          )}

          {active === "Analyze" && (
            <AnalyzePage
              mediaTab={mediaTab}
              setMediaTab={(v) => {
                setMediaTab(v);
                resetUpload();
                setNotice(null);
              }}
              file={file}
              preview={preview}
              settings={settings}
              setSettings={setSettings}
              presets={capabilities.presets}
              detectionConfigured={capabilities.detection?.configured}
              submitting={submittingUpload}
              latestResult={latestResult}
              onFile={handleFile}
              onChoose={() => (mediaTab === "Image" ? imageInput.current : videoInput.current)?.click()}
              onAnalyze={handleRunAnalysis}
              onReset={resetUpload}
              onInspect={(item) => setInspectedAnalysis(item)}
              onExportReport={handleExportReport}
              imageInput={imageInput}
              videoInput={videoInput}
            />
          )}

          {active === "Object Detection" && (
            <DetectionPage
              analyses={analyses}
              selectedAnalysisId={selectedAnalysisId}
              onSelectAnalysis={setSelectedAnalysisId}
              annotations={annotations}
              loadingAnnotations={loadingAnnotations}
              capabilities={capabilities}
              runningDetection={runningDetection}
              latestDetectionResult={latestDetectionResult}
              onRunDetection={handleRunDetection}
              onAddAnnotation={handleAddAnnotation}
              onDeleteAnnotation={handleDeleteAnnotation}
              onAnalyze={() => choosePage("Analyze")}
              onUploadDetection={handleDetectionUpload}
              onClearDetection={clearDetectionSelection}
              uploadingDetection={uploadingDetection}
            />
          )}

          {active === "History & Reports" && (
            <HistoryPage
              analyses={filteredAnalyses}
              summary={summary}
              loading={loadingAnalyses}
              searchTerm={searchTerm}
              kindFilter={kindFilter}
              setKindFilter={setKindFilter}
              statusFilter={statusFilter}
              setStatusFilter={setStatusFilter}
              sortBy={sortBy}
              setSortBy={setSortBy}
              categoryFilter={categoryFilter}
              setCategoryFilter={setCategoryFilter}
              dateFrom={dateFrom}
              setDateFrom={setDateFrom}
              dateTo={dateTo}
              setDateTo={setDateTo}
              processingStatusFilter={processingStatusFilter}
              setProcessingStatusFilter={setProcessingStatusFilter}
              onClearFilters={() => {
                setSearchTerm("");
                setKindFilter("All");
                setStatusFilter("All");
                setSortBy("newest");
                setCategoryFilter("All Activities");
                setDateFrom("");
                setDateTo("");
                setProcessingStatusFilter("All");
              }}
              onExportBatch={handleExportBatch}
              onInspect={(item) => setInspectedAnalysis(item)}
              onReport={handleExportReport}
              onDelete={(id) => setPendingDeleteId(id)}
              onAnalyze={() => choosePage("Analyze")}
            />
          )}

          {active === "Account" && (
            <AccountPage
              user={user}
              accountStats={accountStats}
              sessions={sessions}
              onSaveProfile={handleSaveProfile}
              onChangePassword={handleChangePassword}
              onRevokeSession={handleRevokeSession}
              onLogout={handleLogout}
            />
          )}

          <footer className="footer">
            <span>© {new Date().getFullYear()} AquaSentinel AI</span>
            <span>
              <span className="footer-dot" /> {user?.station || "FIELD STATION 07"}
              <span className="footer-sep">·</span>
              Sharp enhancement active · {capabilities.detection?.configured ? `Detection: ${capabilities.detection.modelName}` : "Manual & bounding-box logging active"}
            </span>
          </footer>
        </div>
      </main>

      <AnalysisDetailModal
        analysis={inspectedAnalysis}
        annotations={inspectedAnnotations}
        onClose={() => setInspectedAnalysis(null)}
        onSaveMeta={handleSaveMeta}
        onReenhance={handleReenhance}
        onExportReport={handleExportReport}
        onDelete={handleDeleteAnalysis}
        saving={savingMeta}
        reenhancing={reenhancing}
      />
    </div>
  );
}
