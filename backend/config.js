import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendEnvPath = path.join(__dirname, ".env");
const rootEnvPath = path.resolve(__dirname, "..", ".env");

if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath });
} else if (fs.existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}

/**
 * Resolve a configured filesystem path relative to the backend directory when not absolute.
 */
function resolveBackendPath(targetPath, fallbackRelative) {
  const chosen = targetPath || fallbackRelative;
  if (chosen === ":memory:") return chosen;
  return path.isAbsolute(chosen) ? chosen : path.resolve(__dirname, chosen);
}

/**
 * Build runtime configuration from environment variables and optional test overrides.
 */
export function loadConfig(overrides = {}) {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? "development";
  const isProd = nodeEnv === "production";

  let sessionSecret = overrides.sessionSecret ?? process.env.SESSION_SECRET ?? "";
  if (!sessionSecret || sessionSecret === "replace-with-a-strong-random-64-char-secret") {
    if (isProd) {
      throw new Error("SESSION_SECRET must be set to a strong secret in production.");
    }
    sessionSecret = crypto.createHash("sha256").update("aquasentinel-dev-fallback-key").digest("hex");
  }

  return {
    nodeEnv,
    isProd,
    port: Number(overrides.port ?? process.env.PORT ?? 4000),
    clientOrigin: overrides.clientOrigin ?? process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
    databasePath: resolveBackendPath(
      overrides.databasePath ?? process.env.DATABASE_PATH,
      "./data/aquasentinel.db",
    ),
    uploadDir: resolveBackendPath(
      overrides.uploadDir ?? process.env.UPLOAD_DIR,
      "./uploads",
    ),
    sessionSecret,
    ffmpegPath: overrides.ffmpegPath ?? process.env.FFMPEG_PATH ?? "ffmpeg",
    sessionTtlHours: Number(overrides.sessionTtlHours ?? process.env.SESSION_TTL_HOURS ?? 168),
    resetTokenTtlMinutes: Number(
      overrides.resetTokenTtlMinutes ?? process.env.RESET_TOKEN_TTL_MINUTES ?? 15,
    ),
    bcryptRounds: Number(overrides.bcryptRounds ?? process.env.BCRYPT_ROUNDS ?? 12),
    smtp: {
      host: overrides.smtpHost ?? process.env.SMTP_HOST ?? "",
      port: Number(overrides.smtpPort ?? process.env.SMTP_PORT ?? 587),
      secure: (overrides.smtpSecure ?? process.env.SMTP_SECURE ?? "false") === "true",
      user: overrides.smtpUser ?? process.env.SMTP_USER ?? "",
      pass: overrides.smtpPass ?? process.env.SMTP_PASS ?? "",
      from: overrides.smtpFrom ?? process.env.SMTP_FROM ?? "AquaSentinel <no-reply@aquasentinel.local>",
    },
    detection: {
      serviceUrl: overrides.detectionServiceUrl ?? process.env.DETECTION_SERVICE_URL ?? "http://127.0.0.1:8001/detect",
      apiUrl: overrides.detectionApiUrl ?? process.env.DETECTION_API_URL ?? "",
      apiKey: overrides.detectionApiKey ?? process.env.DETECTION_API_KEY ?? "",
      modelName: overrides.detectionModelName ?? process.env.DETECTION_MODEL_NAME ?? "Underwater Object Detection Model",
      timeoutMs: Number(overrides.detectionTimeoutMs ?? process.env.DETECTION_TIMEOUT_MS ?? 30000),
      maxDetections: Number(overrides.detectionMaxDetections ?? process.env.DETECTION_MAX_DETECTIONS ?? 300),
    },
    disableRateLimit: Boolean(overrides.disableRateLimit ?? false),
    onResetEmailPreview: overrides.onResetEmailPreview ?? null,
  };
}
