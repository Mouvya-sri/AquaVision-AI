import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { createApp } from "../app.js";

function extractCookie(response) {
  const setCookie = response.headers.get("set-cookie");
  if (!setCookie) return "";
  return setCookie.split(";")[0];
}

async function startTestServer(extraConfig = {}) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aquasentinel-test-"));
  const uploadDir = extraConfig.uploadDir ?? path.join(tempRoot, "uploads");
  const databasePath = extraConfig.databasePath ?? path.join(tempRoot, "test.db");
  const capturedEmails = [];

  const { app, db, config } = createApp({
    nodeEnv: "test",
    databasePath,
    uploadDir,
    sessionSecret: "test-secret-0123456789abcdef0123456789abcdef",
    bcryptRounds: 4,
    disableRateLimit: true,
    detectionServiceUrl: "",
    detectionApiUrl: "",
    onResetEmailPreview: (payload) => capturedEmails.push(payload),
    ...extraConfig,
  });

  const server = await new Promise((resolve) => {
    const srv = app.listen(0, "127.0.0.1", () => resolve(srv));
  });
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    db,
    config,
    tempRoot,
    uploadDir,
    databasePath,
    capturedEmails,
    async close(removeTemp = true) {
      await new Promise((resolve) => server.close(resolve));
      try {
        db.close();
      } catch {
        // Ignore if already closed.
      }
      if (removeTemp) {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      }
    },
  };
}

test("Authentication, session expiration, and password reset lifecycle", async (t) => {
  const ctx = await startTestServer();
  t.after(() => ctx.close());

  const userPayload = {
    fullName: "Dr. Elena Vance",
    email: "Elena@AquaSentinel.org",
    password: "DeepWater99",
    confirmPassword: "DeepWater99",
  };

  await t.test("rejects invalid registration input", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "A",
        email: "not-an-email",
        password: "weak",
        confirmPassword: "mismatch",
      }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.ok(body.fieldErrors.fullName);
    assert.ok(body.fieldErrors.email);
    assert.ok(body.fieldErrors.password);
    assert.ok(body.fieldErrors.confirmPassword);
  });

  let sessionCookie = "";

  await t.test("registers user, hashes password with bcrypt, creates welcome alert, and sets HttpOnly cookie", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(userPayload),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.user.fullName, "Dr. Elena Vance");
    assert.equal(body.user.email, "elena@aquasentinel.org");
    assert.equal(body.user.password_hash, undefined);

    const setCookieHeader = res.headers.get("set-cookie") || "";
    assert.match(setCookieHeader, /aquasentinel_session=/);
    assert.match(setCookieHeader, /HttpOnly/i);
    sessionCookie = extractCookie(res);

    const dbUser = ctx.db
      .prepare("SELECT email, password_hash FROM users WHERE email = ?")
      .get("elena@aquasentinel.org");
    assert.ok(dbUser);
    assert.notEqual(dbUser.password_hash, userPayload.password);
    assert.match(dbUser.password_hash, /^\$2[aby]\$/);
  });

  await t.test("prevents duplicate email registration (case-insensitive)", async () => {
    const res = await fetch(`${ctx.baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...userPayload, email: "ELENA@aquasentinel.org" }),
    });
    assert.equal(res.status, 409);
  });

  await t.test("blocks unauthenticated requests to all protected endpoints", async () => {
    for (const url of ["/api/auth/me", "/api/account", "/api/analyses", "/api/alerts", "/uploads/missing.jpg"]) {
      const res = await fetch(`${ctx.baseUrl}${url}`);
      assert.equal(res.status, 401, `Expected 401 for ${url}`);
    }
  });

  await t.test("persists session across requests and rejects expired sessions", async () => {
    const meOk = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(meOk.status, 200);

    // Expire the session in SQLite
    ctx.db.prepare("UPDATE sessions SET expires_at = ?").run(new Date(Date.now() - 60_000).toISOString());

    const meExpired = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(meExpired.status, 401);
  });

  await t.test("rejects wrong credentials, accepts valid login, and logs out cleanly", async () => {
    const badLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "elena@aquasentinel.org", password: "WrongPassword1" }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await fetch(`${ctx.baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "elena@aquasentinel.org", password: userPayload.password }),
    });
    assert.equal(goodLogin.status, 200);
    sessionCookie = extractCookie(goodLogin);

    const logoutRes = await fetch(`${ctx.baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await fetch(`${ctx.baseUrl}/api/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(afterLogout.status, 401);
  });

  await t.test("supports forgot-password and single-use password reset", async () => {
    const forgotRes = await fetch(`${ctx.baseUrl}/api/auth/forgot-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "elena@aquasentinel.org" }),
    });
    assert.equal(forgotRes.status, 200);
    assert.equal(ctx.capturedEmails.length, 1);

    const token = ctx.capturedEmails[0].token;
    const validateRes = await fetch(
      `${ctx.baseUrl}/api/auth/reset-password/validate?token=${encodeURIComponent(token)}`,
    );
    assert.equal(validateRes.status, 200);

    const resetRes = await fetch(`${ctx.baseUrl}/api/auth/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        password: "NewOceanPassword42",
        confirmPassword: "NewOceanPassword42",
      }),
    });
    assert.equal(resetRes.status, 200);

    const reuseRes = await fetch(`${ctx.baseUrl}/api/auth/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        password: "AnotherPassword42",
        confirmPassword: "AnotherPassword42",
      }),
    });
    assert.equal(reuseRes.status, 400);
  });
});

test("Full AquaSentinel workspace: upload, Sharp enhancement, user isolation, annotations, alerts, account, and DB persistence across restart", async (t) => {
  const ctx = await startTestServer();
  const persistedDbPath = ctx.databasePath;
  const persistedUploadDir = ctx.uploadDir;

  // Register User A
  const regA = await fetch(`${ctx.baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fullName: "Mouvya Sri",
      email: "mouvya@aquasentinel.org",
      password: "OceanPass123",
      confirmPassword: "OceanPass123",
    }),
  });
  assert.equal(regA.status, 201);
  const cookieA = extractCookie(regA);

  // Register User B
  const regB = await fetch(`${ctx.baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fullName: "Other Diver",
      email: "diver@aquasentinel.org",
      password: "OceanPass123",
      confirmPassword: "OceanPass123",
    }),
  });
  assert.equal(regB.status, 201);
  const cookieB = extractCookie(regB);

  // Create a real PNG image using sharp
  const samplePng = await sharp({
    create: {
      width: 120,
      height: 80,
      channels: 3,
      background: { r: 22, g: 85, b: 105 },
    },
  })
    .png()
    .toBuffer();

  // Upload & enhance image as User A
  const form = new FormData();
  form.append("media", new Blob([samplePng], { type: "image/png" }), "reef_sample.png");
  form.append("kind", "Image");
  form.append("enhance", "true");
  form.append("colorRecover", "true");
  form.append("sharpen", "true");

  const uploadRes = await fetch(`${ctx.baseUrl}/api/analyze`, {
    method: "POST",
    headers: { Cookie: cookieA },
    body: form,
  });
  assert.equal(uploadRes.status, 201);
  const uploadBody = await uploadRes.json();
  const analysisId = uploadBody.analysis.id;
  assert.equal(uploadBody.analysis.enhancement, "processed");
  assert.equal(uploadBody.analysis.detectionStatus, "model_not_configured");
  assert.equal(uploadBody.analysis.width, 120);
  assert.equal(uploadBody.analysis.height, 80);
  assert.ok(uploadBody.analysis.enhancedUrl);

  // Verify User A can fetch both original and enhanced media files
  const origMediaRes = await fetch(`${ctx.baseUrl}${uploadBody.analysis.originalUrl}`, {
    headers: { Cookie: cookieA },
  });
  assert.equal(origMediaRes.status, 200);
  const enhMediaRes = await fetch(`${ctx.baseUrl}${uploadBody.analysis.enhancedUrl}`, {
    headers: { Cookie: cookieA },
  });
  assert.equal(enhMediaRes.status, 200);

  // Verify User B cannot access User A's analysis or media files
  const bList = await fetch(`${ctx.baseUrl}/api/analyses`, { headers: { Cookie: cookieB } });
  assert.equal((await bList.json()).analyses.length, 0);
  const bDetail = await fetch(`${ctx.baseUrl}/api/analyses/${analysisId}`, {
    headers: { Cookie: cookieB },
  });
  assert.equal(bDetail.status, 404);
  const bMedia = await fetch(`${ctx.baseUrl}${uploadBody.analysis.originalUrl}`, {
    headers: { Cookie: cookieB },
  });
  assert.equal(bMedia.status, 404);

  // Add manual field observation annotation
  const annRes = await fetch(`${ctx.baseUrl}/api/analyses/${analysisId}/annotations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieA },
    body: JSON.stringify({
      label: "Staghorn coral cluster",
      category: "Marine life",
      notes: "Clear contrast after normalization",
    }),
  });
  assert.equal(annRes.status, 201);
  const annBody = await annRes.json();
  assert.equal(annBody.annotations.length, 1);

  // Update review status and notes
  const patchRes = await fetch(`${ctx.baseUrl}/api/analyses/${analysisId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: cookieA },
    body: JSON.stringify({ status: "Reviewed", notes: "Verified reef transect 04" }),
  });
  assert.equal(patchRes.status, 200);
  assert.equal((await patchRes.json()).analysis.status, "Reviewed");

  // Fetch report
  const reportRes = await fetch(`${ctx.baseUrl}/api/analyses/${analysisId}/report`, {
    headers: { Cookie: cookieA },
  });
  assert.equal(reportRes.status, 200);
  const reportBody = await reportRes.json();
  assert.equal(reportBody.report.annotations.length, 1);
  assert.equal(reportBody.report.analysis.notes, "Verified reef transect 04");

  // Alerts: should have welcome alert + enhancement success alert
  const alertsRes = await fetch(`${ctx.baseUrl}/api/alerts`, { headers: { Cookie: cookieA } });
  const alertsBody = await alertsRes.json();
  assert.equal(alertsBody.alerts.length, 2);
  assert.equal(alertsBody.unreadCount, 2);

  const readAllRes = await fetch(`${ctx.baseUrl}/api/alerts/read-all`, {
    method: "POST",
    headers: { Cookie: cookieA },
  });
  assert.equal(readAllRes.status, 200);
  const alertsAfter = await (await fetch(`${ctx.baseUrl}/api/alerts`, { headers: { Cookie: cookieA } })).json();
  assert.equal(alertsAfter.unreadCount, 0);

  // Update profile & preferences
  const profileRes = await fetch(`${ctx.baseUrl}/api/account`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: cookieA },
    body: JSON.stringify({
      fullName: "Mouvya S.",
      role: "Lead Marine Analyst",
      station: "FIELD STATION 09",
      preferences: { enhance: true, colorRecover: false, sharpen: true, compare: true },
    }),
  });
  assert.equal(profileRes.status, 200);
  const profileBody = await profileRes.json();
  assert.equal(profileBody.user.station, "FIELD STATION 09");
  assert.equal(profileBody.user.preferences.colorRecover, false);

  // Simulate server restart against the same SQLite database and uploads directory
  await ctx.close(false);
  const restarted = await startTestServer({
    databasePath: persistedDbPath,
    uploadDir: persistedUploadDir,
  });
  t.after(() => restarted.close(true));

  const meAfterRestart = await fetch(`${restarted.baseUrl}/api/auth/me`, {
    headers: { Cookie: cookieA },
  });
  assert.equal(meAfterRestart.status, 200);
  const meRestartBody = await meAfterRestart.json();
  assert.equal(meRestartBody.user.fullName, "Mouvya S.");
  assert.equal(meRestartBody.user.station, "FIELD STATION 09");

  const listAfterRestart = await fetch(`${restarted.baseUrl}/api/analyses`, {
    headers: { Cookie: cookieA },
  });
  const listBody = await listAfterRestart.json();
  assert.equal(listBody.analyses.length, 1);
  assert.equal(listBody.analyses[0].id, analysisId);
  assert.equal(listBody.analyses[0].annotationsCount, 1);

  // Delete analysis and verify files removed
  const delRes = await fetch(`${restarted.baseUrl}/api/analyses/${analysisId}`, {
    method: "DELETE",
    headers: { Cookie: cookieA },
  });
  assert.equal(delRes.status, 200);

  const listAfterDelete = await fetch(`${restarted.baseUrl}/api/analyses`, {
    headers: { Cookie: cookieA },
  });
  assert.equal((await listAfterDelete.json()).analyses.length, 0);
});

test("Phase 2 capabilities: migrations, tunable Sharp re-enhancement, bounding boxes, detection adapter, exports, and session revocation", async (t) => {
  const http = await import("node:http");
  const { DatabaseSync } = await import("node:sqlite");

  // 1. Test non-destructive migration on a pre-Phase-2 database
  const tempMigrationDir = fs.mkdtempSync(path.join(os.tmpdir(), "aquasentinel-mig-"));
  const legacyDbPath = path.join(tempMigrationDir, "legacy.db");
  const legacyDb = new DatabaseSync(legacyDbPath);
  legacyDb.exec(`
    CREATE TABLE users (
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
    CREATE TABLE analyses (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      enhancement TEXT NOT NULL,
      detection_status TEXT NOT NULL,
      quality_label TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      enhanced_filename TEXT,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      width INTEGER,
      height INTEGER,
      settings_json TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE analysis_annotations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      analysis_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      category TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    INSERT INTO users (full_name, email, password_hash, created_at, updated_at)
    VALUES ('Legacy User', 'legacy@aquasentinel.org', 'hash', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
  `);
  legacyDb.close();

  const ctx = await startTestServer({ databasePath: legacyDbPath });
  t.after(async () => {
    await ctx.close(true);
    fs.rmSync(tempMigrationDir, { recursive: true, force: true });
  });

  const legacyCount = ctx.db.prepare("SELECT COUNT(*) AS c FROM users WHERE email = 'legacy@aquasentinel.org'").get();
  assert.equal(legacyCount.c, 1);
  const migRows = ctx.db.prepare("SELECT version, name FROM schema_migrations").all();
  assert.ok(migRows.some((m) => m.version === 1));

  // Register user with two sessions to test session listing & revocation
  const reg = await fetch(`${ctx.baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "TestBrowser-1" },
    body: JSON.stringify({
      fullName: "Phase Two Tester",
      email: "phase2@aquasentinel.org",
      password: "OceanPass123",
      confirmPassword: "OceanPass123",
    }),
  });
  assert.equal(reg.status, 201);
  const cookie1 = extractCookie(reg);

  const login2 = await fetch(`${ctx.baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": "TestBrowser-2" },
    body: JSON.stringify({ email: "phase2@aquasentinel.org", password: "OceanPass123" }),
  });
  assert.equal(login2.status, 200);
  const cookie2 = extractCookie(login2);

  // List sessions and revoke session 1 from session 2
  const sessRes = await fetch(`${ctx.baseUrl}/api/account/sessions`, { headers: { Cookie: cookie2 } });
  assert.equal(sessRes.status, 200);
  const sessBody = await sessRes.json();
  assert.equal(sessBody.sessions.length, 2);
  const otherSess = sessBody.sessions.find((s) => !s.isCurrent);
  assert.ok(otherSess);

  const revokeRes = await fetch(`${ctx.baseUrl}/api/account/sessions/${otherSess.id}`, {
    method: "DELETE",
    headers: { Cookie: cookie2 },
  });
  assert.equal(revokeRes.status, 200);

  const cookie1Check = await fetch(`${ctx.baseUrl}/api/auth/me`, { headers: { Cookie: cookie1 } });
  assert.equal(cookie1Check.status, 401);

  // Capabilities check (unconfigured by default)
  const capRes = await fetch(`${ctx.baseUrl}/api/system/capabilities`, { headers: { Cookie: cookie2 } });
  assert.equal(capRes.status, 200);
  const capBody = await capRes.json();
  assert.equal(capBody.sharpActive, true);
  assert.equal(capBody.detection.configured, false);
  assert.ok(capBody.presets.length >= 4);

  // Upload image with deep_reef preset and verify real Sharp metrics
  const samplePng = await sharp({
    create: { width: 160, height: 100, channels: 3, background: { r: 15, g: 75, b: 110 } },
  })
    .png()
    .toBuffer();

  const form = new FormData();
  form.append("media", new Blob([samplePng], { type: "image/png" }), "deep_reef_test.png");
  form.append("kind", "Image");
  form.append("preset", "deep_reef");

  const uploadRes = await fetch(`${ctx.baseUrl}/api/analyze`, {
    method: "POST",
    headers: { Cookie: cookie2 },
    body: form,
  });
  assert.equal(uploadRes.status, 201);
  const uploadBody = await uploadRes.json();
  const id = uploadBody.analysis.id;
  assert.equal(uploadBody.analysis.settings.preset, "deep_reef");
  assert.ok(uploadBody.analysis.metrics.before);
  assert.ok(uploadBody.analysis.metrics.after);
  assert.equal(typeof uploadBody.analysis.metrics.processingMs, "number");

  // Re-enhance with turbid_haze preset, then switch to natural preset and verify preset defaults apply
  const reenhRes = await fetch(`${ctx.baseUrl}/api/analyses/${id}/enhance`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie2 },
    body: JSON.stringify({ preset: "turbid_haze", sharpenSigma: 1.4 }),
  });
  assert.equal(reenhRes.status, 200);
  const reenhBody = await reenhRes.json();
  assert.equal(reenhBody.analysis.settings.preset, "turbid_haze");
  assert.equal(reenhBody.analysis.settings.sharpenSigma, 1.4);

  const naturalRes = await fetch(`${ctx.baseUrl}/api/analyses/${id}/enhance`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie2 },
    body: JSON.stringify({ preset: "natural", enhance: true }),
  });
  assert.equal(naturalRes.status, 200);
  const naturalBody = await naturalRes.json();
  assert.equal(naturalBody.analysis.settings.preset, "natural");
  assert.equal(naturalBody.analysis.settings.colorRecover, false);
  assert.equal(naturalBody.analysis.settings.redBoost, 1);

  // Download enhanced and original images and verify exact file bytes match disk
  const dlRes = await fetch(`${ctx.baseUrl}/api/analyses/${id}/download/enhanced`, {
    headers: { Cookie: cookie2 },
  });
  assert.equal(dlRes.status, 200);
  assert.match(dlRes.headers.get("content-disposition") || "", /attachment/);
  const dlEnhancedBytes = Buffer.from(await dlRes.arrayBuffer());
  const diskEnhancedName = path.basename(naturalBody.analysis.enhancedUrl);
  assert.deepEqual(dlEnhancedBytes, fs.readFileSync(path.join(ctx.uploadDir, diskEnhancedName)));

  const dlOrigRes = await fetch(`${ctx.baseUrl}/api/analyses/${id}/download/original`, {
    headers: { Cookie: cookie2 },
  });
  assert.equal(dlOrigRes.status, 200);
  const dlOrigBytes = Buffer.from(await dlOrigRes.arrayBuffer());
  assert.deepEqual(dlOrigBytes, samplePng);

  // Bounding-box annotation create & patch
  const boxRes = await fetch(`${ctx.baseUrl}/api/analyses/${id}/annotations`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie2 },
    body: JSON.stringify({
      label: "Ghost net fragment",
      category: "Marine debris",
      bboxX: 12.5,
      bboxY: 20.0,
      bboxW: 30.5,
      bboxH: 25.0,
    }),
  });
  assert.equal(boxRes.status, 201);
  const boxBody = await boxRes.json();
  assert.equal(boxBody.annotation.bboxX, 12.5);
  assert.equal(boxBody.annotation.source, "manual");

  const patchAnnRes = await fetch(`${ctx.baseUrl}/api/analyses/${id}/annotations/${boxBody.annotation.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: cookie2 },
    body: JSON.stringify({ label: "Verified ghost net" }),
  });
  assert.equal(patchAnnRes.status, 200);
  assert.equal((await patchAnnRes.json()).annotation.label, "Verified ghost net");

  // Detection endpoint returns 503 when unconfigured
  const detectUnconf = await fetch(`${ctx.baseUrl}/api/analyses/${id}/detect`, {
    method: "POST",
    headers: { Cookie: cookie2 },
  });
  assert.equal(detectUnconf.status, 503);

  // Batch CSV & JSON exports
  const csvRes = await fetch(`${ctx.baseUrl}/api/analyses/export?format=csv`, {
    headers: { Cookie: cookie2 },
  });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.match(csvText, /deep_reef_test\.png/);

  const jsonRes = await fetch(`${ctx.baseUrl}/api/analyses/export?format=json`, {
    headers: { Cookie: cookie2 },
  });
  assert.equal(jsonRes.status, 200);
  const jsonBody = await jsonRes.json();
  assert.equal(jsonBody.count, 1);
  assert.equal(jsonBody.analyses[0].annotations.length, 1);

  // FastAPI detection-service integration test using a real local HTTP server
  const mockInferenceSrv = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        detections: [
          { label: "Plastic Bottle", class_name: "bottle", type: "trash", confidence: 0.94, bbox: { x1: 16, y1: 15, x2: 48, y2: 40 } },
        ],
        image_base64: "YW5ub3RhdGVk",
        image_width: 160,
        image_height: 100,
        total_detections: 1,
      }),
    );
  });
  await new Promise((resolve) => mockInferenceSrv.listen(0, "127.0.0.1", resolve));
  const infPort = mockInferenceSrv.address().port;

  const ctxWithAi = await startTestServer({
    detectionServiceUrl: `http://127.0.0.1:${infPort}/detect`,
    detectionModelName: "AquaVision-Test",
  });
  t.after(async () => {
    await new Promise((resolve) => mockInferenceSrv.close(resolve));
    await ctxWithAi.close(true);
  });

  const aiReg = await fetch(`${ctxWithAi.baseUrl}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fullName: "AI Tester",
      email: "ai@aquasentinel.org",
      password: "OceanPass123",
      confirmPassword: "OceanPass123",
    }),
  });
  const aiCookie = extractCookie(aiReg);

  const aiForm = new FormData();
  aiForm.append("media", new Blob([samplePng], { type: "image/png" }), "ai_scan.png");
  const aiUp = await fetch(`${ctxWithAi.baseUrl}/api/analyze`, {
    method: "POST",
    headers: { Cookie: aiCookie },
    body: aiForm,
  });
  const aiId = (await aiUp.json()).analysis.id;

  const aiDetect = await fetch(`${ctxWithAi.baseUrl}/api/analyses/${aiId}/detect`, {
    method: "POST",
    headers: { Cookie: aiCookie },
  });
  assert.equal(aiDetect.status, 200);
  const aiDetectBody = await aiDetect.json();
  assert.equal(aiDetectBody.detectedCount, 1);
  assert.equal(aiDetectBody.analysis.detectionStatus, "detected");
  assert.equal(aiDetectBody.annotations[0].source, "ai");
  assert.equal(aiDetectBody.annotations[0].confidence, 94);
  assert.equal(aiDetectBody.detections[0].objectCategory, "Trash");
  assert.equal(aiDetectBody.detections[0].bboxX, 10);
  assert.equal(aiDetectBody.annotatedImage, "data:image/jpeg;base64,YW5ub3RhdGVk");
});

test("Underwater CV enhancement pipeline: dehazing, color recovery, CLAHE, denoising, deblurring, honest blur limits, and original preservation", async (t) => {
  const { enhanceImageFile, resolveEnhancementSettings } = await import("../services/enhancement.js");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "aquasentinel-enh-"));
  t.after(() => fs.rmSync(tempDir, { recursive: true, force: true }));

  // Construct a synthetic blurred + hazy turquoise underwater scene with dark rocks and bright coral patch
  const w = 320;
  const h = 200;
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 3;
      let r = 30;
      let g = 130 + Math.round((1 - y / h) * 30);
      let b = 145 + Math.round((1 - y / h) * 35);
      if (y > 125 && ((x > 40 && x < 110) || (x > 180 && x < 270))) {
        r = 18;
        g = 62;
        b = 68;
      }
      if (y > 140 && x >= 110 && x <= 180) {
        r = 65;
        g = 155;
        b = 140;
      }
      // Fine coral striations on seabed for realistic edge texture
      if (y > 90 && ((x % 6 < 2) || (y % 6 < 2))) {
        r = Math.min(255, r + 14);
        g = Math.min(255, g + 26);
        b = Math.min(255, b + 22);
      }
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
    }
  }

  // 1. Severely blurred scene -> honest recoverabilityNote + macro clarity + color/haze improvement
  const severePath = path.join(tempDir, "severe_blurred_underwater.png");
  const severeOut = path.join(tempDir, "severe_enhanced.jpg");
  await sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .blur(4.2)
    .png()
    .toFile(severePath);

  const originalBytesBefore = fs.readFileSync(severePath);
  const settings = resolveEnhancementSettings({ preset: "balanced" });
  const severeRes = await enhanceImageFile({ inputPath: severePath, outputPath: severeOut, settings });

  assert.equal(severeRes.enhanced, true);
  assert.ok(fs.existsSync(severeOut));
  assert.deepEqual(fs.readFileSync(severePath), originalBytesBefore);
  assert.ok(severeRes.metrics.before.edgeSharpness < 2.8);
  assert.ok(severeRes.metrics.recoverabilityNote, "Expected honest recoverabilityNote for severe blur");
  assert.ok(severeRes.metrics.after.redBalanceRatio > severeRes.metrics.before.redBalanceRatio);
  assert.ok(severeRes.metrics.after.colorCastIndex < severeRes.metrics.before.colorCastIndex);
  assert.ok(severeRes.metrics.after.localContrast > severeRes.metrics.before.localContrast);
  assert.ok(severeRes.metrics.after.edgeSharpness > severeRes.metrics.before.edgeSharpness);
  assert.ok(severeRes.metrics.after.clippedPixelsPct < 5.0);
  assert.deepEqual(severeRes.metrics.pipelineStages, [
    "udcp_dehaze_and_color_recovery",
    "clahe_adaptive_contrast",
    "gaussian_rl_deblur_and_deringed_clarity",
  ]);

  // 2. Mildly blurred scene -> sharp edge recovery without recoverabilityNote
  const softPath = path.join(tempDir, "soft_underwater.png");
  const softOut = path.join(tempDir, "soft_enhanced.jpg");
  await sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .blur(1.4)
    .png()
    .toFile(softPath);
  const softRes = await enhanceImageFile({ inputPath: softPath, outputPath: softOut, settings });
  assert.equal(softRes.metrics.recoverabilityNote, null);
  assert.ok(softRes.metrics.after.edgeSharpness > softRes.metrics.before.edgeSharpness * 1.4);

  // 3. Noisy underwater scene -> pre-denoise + chroma denoise + noise reduction
  const noisyBuf = Buffer.from(raw);
  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < noisyBuf.length; i++) {
    const jitter = ((nextRand() + nextRand() - 1.0) * 26) | 0;
    noisyBuf[i] = Math.max(0, Math.min(255, noisyBuf[i] + jitter));
  }
  const noisyPath = path.join(tempDir, "noisy_underwater.png");
  const noisyOut = path.join(tempDir, "noisy_enhanced.jpg");
  await sharp(noisyBuf, { raw: { width: w, height: h, channels: 3 } }).png().toFile(noisyPath);
  const noisyRes = await enhanceImageFile({ inputPath: noisyPath, outputPath: noisyOut, settings });
  assert.ok(noisyRes.metrics.pipelineStages.includes("fast_guided_pre_denoise"));
  assert.ok(
    noisyRes.metrics.after.noiseEstimate < noisyRes.metrics.before.noiseEstimate,
    `Expected noiseEstimate to drop (${noisyRes.metrics.before.noiseEstimate} -> ${noisyRes.metrics.after.noiseEstimate})`,
  );
});
