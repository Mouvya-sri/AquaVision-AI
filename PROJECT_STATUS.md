# AquaSentinel — Project Status

**Last Updated:** 2026-12-12  
**Current Phase:** Phase 2 — Database, Backend Completion & Core Workspace Integration (Completed)  
**Overall Verified Completion:** ~82%

> Completion percentage reflects only verified, working, and tested functionality in `aquasentinel-work`.

---

## 1. Completed & Verified Functionalities

- **Database Schema & Migrations** (`backend/db.js`)
  - Versioned `schema_migrations` runner safely upgrades pre-existing SQLite databases without data loss (`001_phase2_metrics_and_bounding_boxes`).
  - `analyses` stores `metrics_json`, `thumbnail_filename`, `duration_seconds`; `analysis_annotations` stores `bbox_x`, `bbox_y`, `bbox_w`, `bbox_h`, `confidence`, `source`.
  - Automatic cleanup of expired `sessions` and expired/used `password_reset_tokens` on DB initialization (`pruneExpiredAuthRecords`).
- **Tunable Underwater Image Enhancement & Telemetry** (`backend/services/enhancement.js`, `backend/routes/analyses.js`)
  - Four presets (`balanced`, `deep_reef`, `turbid_haze`, `natural`) plus tunable `redBoost` (red-channel matrix gain via Sharp `recomb`), `saturation`, `brightness`, and `sharpenSigma`.
  - Real before/after Sharp pixel statistics (`contrastScore`, `redBalanceRatio`, `luminanceMean`, `contrastDelta`, `redBalanceDelta`, `processingMs`) persisted to SQLite.
  - Re-enhancement on existing image analyses via `POST /api/analyses/:id/enhance` and authenticated downloads via `GET /api/analyses/:id/download/:variant`.
- **Spatial Bounding-Box Annotations & Pluggable Detection Adapter** (`backend/services/detection.js`, `DetectionPage`)
  - Interactive bounding-box drawing directly over uploaded images in `Object Detection` (`DetectionPage`), saved with percentage coordinates (`bboxX`, `bboxY`, `bboxW`, `bboxH`) via `POST/PATCH/DELETE /api/analyses/:id/annotations`.
  - Pluggable external Vision Inference API adapter (`DETECTION_API_URL`, `DETECTION_API_KEY`, `DETECTION_MODEL_NAME`) powering `POST /api/analyses/:id/detect` and `GET /api/system/capabilities` (honest `503` when unconfigured; zero synthetic detections).
- **History, Server Filtering, Sorting & Batch Export** (`backend/routes/analyses.js`, `HistoryPage`)
  - Server-side search/filter/sort (`newest`, `oldest`, `name`, `size`) and pagination support (`limit`, `offset`) on `GET /api/analyses`.
  - Full batch exports via `GET /api/analyses/export?format=csv|json` plus per-scan `.txt` field reports.
- **Account, Preferences & Active Session Management** (`backend/routes/account.js`, `AccountPage`)
  - Profile, station, default pipeline preferences (with dedicated Save Preferences action and `useEffect` state sync), password change, active sessions list (`GET /api/account/sessions`), and individual session revocation (`DELETE /api/account/sessions/:id`).
- **Workspace UX & Bug Fixes** (`WorkspacePage.jsx`, `AnalysisDetailModal.jsx`)
  - `try/catch` error handling on all alert actions; `Escape`/backdrop modal closing; in-app delete confirmation bars (replacing `window.confirm`); interactive station pill.
- **Tests & Live Verification**
  - `npm test`: **10/10** backend integration tests passing (including migration, re-enhancement, bounding boxes, detection adapter, CSV/JSON exports, and session revocation).
  - `npm run build`: Clean Vite production build (`dist/`).
  - Live browser verification at `http://localhost:5174/` (with API at `http://localhost:4001`): verified homepage, signup, upload/enhance of `reef_transect.png`, Sharp metrics, interactive bounding-box drawing, history/modal, and active sessions with zero console errors.

---

## 2. Remaining / Pending Functionalities

- **Video Frame & Thumbnail Extraction:** Videos currently upload, store, and play in `<video controls>`, but lack server-side thumbnail/keyframe extraction (`thumbnail_filename`, `duration_seconds` columns are ready in SQLite).
- **Inline Annotation Editing & Creation in Modal:** `AnalysisDetailModal` displays saved observation chips, while adding/editing annotations still lives on the `Object Detection` tab.
- **Frontend Automated Test Suite:** No Vitest / React Testing Library tests exist yet for React components and validation.
- **Live External Vision Model Deployment:** `DETECTION_API_URL` adapter is built and tested against a real HTTP test server, awaiting connection to a deployed YOLO/ONNX/Roboflow inference service if automated AI detections are desired in production.
- **Production Hardening:** Explicit Helmet CSP directives for production, magic-byte file signature checks, and printable HTML report view.

---

## 3. Known Notes

- On Windows, `node --watch server.js` can trigger spurious file-change restarts inside `node_modules` during startup; use `npm start` (`node server.js`) or `--watch-path` scoped strictly to source subdirectories (`routes`, `middleware`, `services`, `utils`).
- Ports `4000` / `5173` may be occupied on the local machine if an earlier process is running; `vite.config.js` supports `VITE_API_TARGET` so the frontend can cleanly target an alternate backend port (e.g. `:4001` / `:5174`).


## Object detection implementation update (December 2026)

- The detection workspace supports real inference through Roboflow Hosted Inference or a compatible HTTP vision endpoint.
- Roboflow responses are normalized into saved AI annotations with category, confidence, and percentage bounding boxes.
- Marine-life, marine-debris, and infrastructure labels receive AquaSentinel categories.
- Re-running detection replaces previous AI-generated annotations for that scan and preserves manual observations.
- A trained underwater model URL and private API key must be configured in `backend/.env` before live automated detection can run. Manual observations and drawn boxes remain available without those credentials.
- Backend service unit tests cover unconfigured mode, Roboflow inference normalization, and generic endpoint normalization.
