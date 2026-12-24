# AquaSentinel — Underwater Image Intelligence

A full-stack web application combining the AquaSentinel public landing page, SQLite-backed email/password authentication, and the AquaSentinel Field Station Workspace with tunable server-side Sharp underwater image enhancement, pixel telemetry, spatial bounding-box annotations, pluggable AI object detection, active session management, alerts, and CSV/JSON/TXT field reports.

---

## Technology Stack

- **Frontend:** React 18 (`^18.3.1`), React Router 7 (`^7.18.7`), Vite 6 (`^6.0.5`), Lucide React (`^0.468.0`), custom CSS (`src/styles/base.css`, `landing.css`, `workspace.css`)
- **Backend:** Node.js 24+ (ESM), Express 4 (`^4.21.2`), Multer (`^1.4.5-lts.1`), Sharp (`^0.33.5`), bcryptjs (`^3.0.3`), cookie-parser, helmet, express-rate-limit, nodemailer, dotenv
- **Database:** Built-in SQLite (`node:sqlite` `DatabaseSync` in WAL mode with foreign keys enabled and versioned `schema_migrations`)
- **Testing:** Node.js native test runner (`node --test tests/*.test.js`)

---

## Prerequisites

- **Node.js 24+** (verified on `v24.20.0`; required for built-in `node:sqlite`)
- **npm** (bundled with Node.js)

---

## Installation Instructions

Run from the project folder (`aquasentinel-work`):

```powershell
cd c:\Users\mouvy\Downloads\aquasentinel-enhanced-fullstack\aquasentinel-work
npm install
npm --prefix backend install
```

---

## Environment Configuration

1. Copy `.env.example` to `backend\.env` if it does not already exist:
   ```powershell
   Copy-Item .env.example backend\.env
   ```
2. Update `SESSION_SECRET` in `backend\.env` with a strong random 64+ character hex string:
   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
3. **Optional SMTP (Password Reset Emails):** Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. Without `SMTP_HOST` in development, reset links print to the backend console.
4. **Optional External Object Detection API:** Set `DETECTION_API_URL`, `DETECTION_API_KEY`, `DETECTION_MODEL_NAME`, and `DETECTION_TIMEOUT_MS` to enable `POST /api/analyses/:id/detect` against a live vision inference endpoint.

---

## Database Setup

SQLite (`DATABASE_PATH`, default `./data/aquasentinel.db` relative to `backend/`) is initialized and migrated automatically on server startup by `backend/db.js`.

Core tables:
- `schema_migrations`: tracks applied database migrations
- `users`: researcher accounts, bcrypt password hashes, station, role, and default pipeline preferences
- `sessions`: HMAC-SHA256 hashed session tokens with user-agent, IP, and expiration timestamps
- `password_reset_tokens`: single-use, time-limited HMAC-SHA256 reset tokens
- `analyses`: user-scoped image/video uploads, Sharp enhancement settings & telemetry (`metrics_json`), dimensions, status, and field notes
- `analysis_annotations`: manual and AI observations with optional spatial bounding-box percentages (`bbox_x`, `bbox_y`, `bbox_w`, `bbox_h`), confidence, and source
- `alerts`: persistent workspace alerts and unread state

See [DATABASE_SETUP.md](./DATABASE_SETUP.md) for additional details.

---

## Running the Project

### Run Complete Project in Development
Starts both the Express API (`http://localhost:4000`) and Vite frontend (`http://localhost:5173`, proxying `/api` and `/uploads` to `:4000`):
```powershell
npm run dev:full
```

> **Windows Tip:** If `node --watch` experiences watcher restarts or ports `4000`/`5173` are occupied, run the backend with `npm start` and optionally override ports:
> ```powershell
> # Terminal 1 (Backend)
> $env:PORT="4001"; $env:CLIENT_ORIGIN="http://localhost:5174"; npm start
> # Terminal 2 (Frontend)
> $env:VITE_API_TARGET="http://localhost:4001"; npm run dev -- --port 5174
> ```

### Production Build & Start
Builds `dist/` via Vite and serves the compiled frontend + API from Express:
```powershell
npm run build
$env:NODE_ENV="production"
npm start
```

### Run Automated Tests
```powershell
npm test
```

---

## Project Progress Documentation

- [PROJECT_STATUS.md](./PROJECT_STATUS.md) — Verified completion status, implemented/partial/pending features, and known notes
- [PROJECT_ROADMAP.md](./PROJECT_ROADMAP.md) — Phased development roadmap and task breakdown
- [DEVELOPMENT_LOG.md](./DEVELOPMENT_LOG.md) — Chronological session work log and test results
- [NEXT_SESSION.md](./NEXT_SESSION.md) — Exact stopping point and continuation instructions

## Video enhancement (FFmpeg)

AquaSentinel supports both image enhancement and video enhancement. Video uploads are processed server-side with FFmpeg: contrast and saturation adjustment, underwater red-channel recovery, temporal/spatial denoising, and sharpening. The original video is retained, and the enhanced result is saved as an MP4 with audio preserved where present. The Analyze result player opens the enhanced MP4 when processing succeeds; the Original and Enhanced download actions remain available.

**Server requirement:** install FFmpeg and ensure `ffmpeg` is available on the backend server's PATH. Alternatively set `FFMPEG_PATH` in the backend `.env` to the full executable path. If FFmpeg is missing, the original upload is retained and the UI/API reports that enhancement could not run; it does not silently claim success.

## AI object detection setup

The Object Detection workspace supports Roboflow Hosted Inference directly, as well as compatible custom HTTP inference endpoints. A real model endpoint is required; the application does not fabricate detections when a model is unavailable.

1. Train or select an underwater object-detection model in Roboflow. Use a dataset with the classes relevant to the project (for example marine life, plastic waste, fishing nets, and underwater infrastructure).
2. Copy the model's Hosted Inference URL and API key.
3. Add these values to `backend/.env` (copy `.env.example` first if needed):

   ```env
   DETECTION_API_URL=https://detect.roboflow.com/YOUR_PROJECT/YOUR_VERSION
   DETECTION_API_KEY=YOUR_ROBOFLOW_API_KEY
   DETECTION_MODEL_NAME=Underwater Marine Object Detector
   DETECTION_TIMEOUT_MS=30000
   ```

4. Restart the backend. Open Object Detection, select an image analysis, and choose **Run AI detection**. Predictions are stored as AI annotations with confidence values and bounding boxes. Re-running detection replaces previous AI-generated boxes for that scan while preserving manual observations.

Keep `backend/.env` private and do not commit API keys. Without a configured model endpoint, manual observations and user-drawn bounding boxes remain available, but automated detection is not active.


## General-purpose object detection

The detection adapter accepts predictions from any configured inference endpoint and preserves class names returned by the model; it does not restrict detections to marine-life or marine-debris labels. It supports multiple detections in one image and retains up to `DETECTION_MAX_DETECTIONS` results per image (default 300, maximum 500). Unrecognized labels are grouped under the existing `Other` category while their original object label is retained.

Important: object detection is limited by the classes the selected model has learned. For broad everyday objects, connect a general-purpose detector (for example, a COCO-pretrained YOLO detector, which recognizes 80 classes). For user-defined/open-vocabulary labels, connect an open-vocabulary model such as YOLO-World. No detector can guarantee recognition of literally every possible object. See the [Ultralytics detection documentation](https://docs.ultralytics.com/tasks/detect) and [YOLO-World documentation](https://docs.ultralytics.com/models/yolo-world).
