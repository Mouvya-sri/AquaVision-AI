import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Check whether a column already exists on a SQLite table.
 */
function hasColumn(db, tableName, columnName) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
  return cols.some((col) => col.name === columnName);
}

/**
 * Safely add a column to a table only if it does not already exist.
 */
function addColumnIfMissing(db, tableName, columnName, definition) {
  if (!hasColumn(db, tableName, columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition};`);
  }
}

const MIGRATIONS = [
  {
    version: 1,
    name: "001_phase2_metrics_and_bounding_boxes",
    up(db) {
      addColumnIfMissing(db, "analyses", "metrics_json", "TEXT NOT NULL DEFAULT '{}'");
      addColumnIfMissing(db, "analyses", "thumbnail_filename", "TEXT");
      addColumnIfMissing(db, "analyses", "duration_seconds", "REAL");

      addColumnIfMissing(db, "analysis_annotations", "bbox_x", "REAL");
      addColumnIfMissing(db, "analysis_annotations", "bbox_y", "REAL");
      addColumnIfMissing(db, "analysis_annotations", "bbox_w", "REAL");
      addColumnIfMissing(db, "analysis_annotations", "bbox_h", "REAL");
      addColumnIfMissing(db, "analysis_annotations", "confidence", "REAL");
      addColumnIfMissing(db, "analysis_annotations", "source", "TEXT NOT NULL DEFAULT 'manual'");

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_annotations_analysis_source
        ON analysis_annotations(analysis_id, source);
      `);
    },
  },
  {
    version: 2,
    name: "002_activity_types_and_detection_images",
    up(db) {
        addColumnIfMissing(db, "analyses", "activity_type", "TEXT NOT NULL DEFAULT 'Image Analysis'");
        addColumnIfMissing(db, "analyses", "annotated_filename", "TEXT");
        addColumnIfMissing(db, "analyses", "processing_status", "TEXT NOT NULL DEFAULT 'completed'");
        db.exec(`
          CREATE INDEX IF NOT EXISTS idx_analyses_activity_type
          ON analyses(user_id, activity_type, created_at DESC);
        `);

        db.exec(`
          UPDATE analyses
          SET activity_type = CASE
            WHEN kind = 'Video' THEN 'Video Analysis'
            WHEN detection_status != 'model_not_configured' THEN 'Object Detection'
            WHEN enhancement = 'processed' THEN 'Image Enhancement'
            ELSE 'Image Analysis'
          END
          WHERE activity_type IS NULL OR activity_type = '' OR activity_type = 'Image Analysis';
        `);
    },
  },
];

/**
 * Apply pending schema migrations inside an immediate transaction.
 */
export function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare("SELECT version FROM schema_migrations").all();
  const applied = new Set(appliedRows.map((row) => row.version));
  const recordStmt = db.prepare(
    "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)",
  );

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      continue;
    }

    db.exec("BEGIN IMMEDIATE");
    try {
      migration.up(db);
      recordStmt.run(migration.version, migration.name, new Date().toISOString());
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
}

/**
 * Remove expired sessions and expired/old used password reset tokens.
 */
export function pruneExpiredAuthRecords(db, now = new Date()) {
  const nowIso = now.toISOString();
  const expiredSessions = db
    .prepare("DELETE FROM sessions WHERE expires_at <= ?")
    .run(nowIso);
  const expiredTokens = db
    .prepare("DELETE FROM password_reset_tokens WHERE expires_at <= ? OR used_at IS NOT NULL")
    .run(nowIso);

  return {
    sessionsRemoved: Number(expiredSessions.changes ?? 0),
    resetTokensRemoved: Number(expiredTokens.changes ?? 0),
  };
}

/**
 * Initialize the SQLite database, create base tables/indexes, run migrations, and prune expired tokens.
 */
export function initDatabase(databasePath) {
  if (databasePath !== ":memory:") {
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  }

  const db = new DatabaseSync(databasePath);
  db.exec("PRAGMA foreign_keys = ON;");
  if (databasePath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Marine Researcher',
      station TEXT NOT NULL DEFAULT 'FIELD STATION 07',
      default_enhance INTEGER NOT NULL DEFAULT 1,
      default_color_recover INTEGER NOT NULL DEFAULT 1,
      default_sharpen INTEGER NOT NULL DEFAULT 1,
      default_compare INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      user_agent TEXT,
      ip_address TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_reset_tokens_user_id ON password_reset_tokens(user_id);

    CREATE TABLE IF NOT EXISTS analyses (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('Image', 'Video')),
      status TEXT NOT NULL,
      enhancement TEXT NOT NULL,
      detection_status TEXT NOT NULL,
      quality_label TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      enhanced_filename TEXT,
      annotated_filename TEXT,
      activity_type TEXT NOT NULL DEFAULT 'Image Analysis',
      processing_status TEXT NOT NULL DEFAULT 'completed',
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      width INTEGER,
      height INTEGER,
      settings_json TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_analyses_user_created ON analyses(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_analyses_orig_file ON analyses(original_filename);
    CREATE INDEX IF NOT EXISTS idx_analyses_enh_file ON analyses(enhanced_filename);

    CREATE TABLE IF NOT EXISTS analysis_annotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      analysis_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      category TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (analysis_id) REFERENCES analyses(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_annotations_analysis ON analysis_annotations(analysis_id);

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      analysis_id TEXT,
      severity TEXT NOT NULL CHECK(severity IN ('info', 'success', 'warning')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (analysis_id) REFERENCES analyses(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_alerts_user_read ON alerts(user_id, is_read, created_at DESC);
  `);

  runMigrations(db);
  pruneExpiredAuthRecords(db);

  return db;
}
