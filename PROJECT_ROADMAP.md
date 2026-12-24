# AquaSentinel — Project Roadmap

This roadmap is tailored to the actual `aquasentinel-work` codebase (React 18 + Vite 6 + Express 4 + Node.js 24 `node:sqlite` + Sharp + Multer).

---

## Phase 1 — Existing Project Analysis & Architecture
**Status:** Completed  
**Dependencies:** None

- [x] Inspect directory layout, frontend, backend, database schema, and config files
- [x] Verify existing automated backend tests & Vite production build
- [x] Catalog implemented features, partial features, missing capabilities, and bugs
- [x] Create progress documentation (`PROJECT_STATUS.md`, `DEVELOPMENT_LOG.md`, `NEXT_SESSION.md`, `PROJECT_ROADMAP.md`, `README.md`)
- [x] Package verified Phase 1 checkpoint archive (`AquaSentinel_Phase1_Completed.zip`)

---

## Phase 2 — Database, Backend Completion & Core Workspace Integration
**Status:** Completed  
**Dependencies:** Phase 1

- [x] **Task 2.1:** Versioned SQLite migration runner (`schema_migrations`) in `backend/db.js`, adding `metrics_json`, `thumbnail_filename`, `duration_seconds` to `analyses` and bounding-box/provenance columns (`bbox_x`, `bbox_y`, `bbox_w`, `bbox_h`, `confidence`, `source`) to `analysis_annotations`, plus `pruneExpiredAuthRecords(db)`
- [x] **Task 2.2:** Dedicated `backend/services/enhancement.js` (4 underwater presets, tunable red-channel gain / saturation / brightness / sharpen sigma, real pre/post Sharp pixel statistics) and `backend/services/detection.js` (pluggable external Vision Inference API adapter)
- [x] **Task 2.3:** Completed backend endpoints: `POST /api/analyses/:id/enhance`, `GET /api/analyses/:id/download/:variant`, `POST /api/analyses/:id/detect`, `PATCH /api/analyses/:id/annotations/:annotationId`, `GET /api/analyses/export` (`csv` & `json`), pagination/sorting on `GET /api/analyses`, `GET /api/system/capabilities`, `GET/DELETE /api/account/sessions`
- [x] **Task 2.4:** Frontend integration & bug fixes: alert `try/catch` error handling, `AccountPage` state sync + dedicated Save Preferences + Active Sessions panel, interactive station pill, `Escape`/backdrop modal close + in-app delete confirmation, presets/sliders + Sharp metrics in `AnalyzePage`, re-enhance & downloads in `AnalysisDetailModal`, interactive bounding-box drawing canvas in `DetectionPage`, sorting/pagination/CSV+JSON export in `HistoryPage`
- [x] **Task 2.5:** Expanded backend test suite (`10/10` tests passing), clean `vite build`, and full live browser verification at `http://localhost:5174/`

---

## Phase 3 — Video Processing, Inline Modal Annotations & Frontend Tests
**Status:** Pending (Next Implementation Phase)  
**Dependencies:** Phase 2

- [ ] **Task 3.1:** Video thumbnail & keyframe extraction service (`ffmpeg` / optional `ffmpeg-static` with graceful fallback) storing `thumbnail_filename` and `duration_seconds`
- [ ] **Task 3.2:** Inline annotation editing (`PATCH`) & quick-add observation form directly inside `AnalysisDetailModal`
- [ ] **Task 3.3:** Dedicated printable / HTML field report view alongside `.txt`, `.csv`, and `.json` exports
- [ ] **Task 3.4:** Add frontend unit/component tests (Vitest + React Testing Library) for auth validation, `RealCompareViewer`, `AnalysisDetailModal`, and bounding-box canvas
- [ ] **Task 3.5:** Fix `backend/package.json` `"dev"` script (`node --watch-path=...`) to prevent Windows `node_modules` watch loops cleanly on all setups

---

## Phase 4 — Live Vision Model Integration & Production Hardening
**Status:** Pending  
**Dependencies:** Phase 3

- [ ] **Task 4.1:** Configure and validate a live external Vision Inference service (e.g., ONNX Runtime / YOLO microservice or Roboflow endpoint) via `DETECTION_API_URL`
- [ ] **Task 4.2:** Security audit: Helmet CSP policy for production, upload MIME magic-byte verification, session cleanup schedule, and rate-limit tuning
- [ ] **Task 4.3:** Production single-origin deployment verification (`npm run build` + `NODE_ENV=production npm start`) and final release ZIP packaging
