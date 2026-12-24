# AquaSentinel Database & Application Setup

## Requirements
- **Node.js 24+** (uses built-in `node:sqlite` — no external database server or native build tools required)

## Environment Variables
1. Copy `.env.example` to `backend/.env` if `backend/.env` does not already exist:
   ```powershell
   Copy-Item .env.example backend\.env
   ```
2. Set a strong random `SESSION_SECRET`:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Optional: Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` to send password reset emails over SMTP. In development without SMTP, reset links are logged only to the backend terminal.

## Database Schema
SQLite (`DATABASE_PATH`, default `backend/data/aquasentinel.db`) is automatically initialized on server startup by `backend/db.js`:
- `users`: researcher accounts, bcrypt password hashes, station, role, and default pipeline preferences
- `sessions`: HMAC-SHA256 hashed session tokens with expiration timestamps
- `password_reset_tokens`: single-use, time-limited HMAC-SHA256 reset tokens
- `analyses`: user-scoped image/video uploads, Sharp enhancement metadata, dimensions, status, and field notes
- `analysis_annotations`: manual field observations attached to user analyses
- `alerts`: persistent workspace alerts and unread state

## Running Locally
```powershell
npm run dev:full
```
- Frontend (Vite): `http://localhost:5173`
- Backend API (Express): `http://localhost:4000`

## Production Build & Start
```powershell
npm run build
npm start
```

## Automated Tests
```powershell
npm test
```
