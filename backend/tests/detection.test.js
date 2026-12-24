import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { getDetectionCapabilities, runFastApiDetection, runObjectDetection } from "../services/detection.js";

async function withImage(run) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "aquasentinel-detect-"));
  const filePath = path.join(dir, "sample.jpg");
  await fs.writeFile(filePath, Buffer.from("test-image-bytes"));
  try { await run(filePath); } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

const baseConfig = (overrides = {}) => ({
  detection: {
    apiUrl: "https://detect.roboflow.com/underwater-objects/1",
    apiKey: "test-secret",
    modelName: "Underwater Test Model",
    timeoutMs: 5000,
    ...overrides,
  },
});

test("reports object detection as unconfigured when no inference URL is set", async () => {
  const config = baseConfig({ apiUrl: "" });
  assert.equal(getDetectionCapabilities(config).configured, false);
  await withImage(async (filePath) => {
    await assert.rejects(
      runObjectDetection({ filePath, mimeType: "image/jpeg", width: 100, height: 100, config }),
      (err) => err.code === "DETECTION_MODEL_NOT_CONFIGURED" && err.status === 503,
    );
  });
});

test("calls Roboflow hosted inference and normalizes marine-debris predictions", async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = "";
  let uploadedField = "";
  globalThis.fetch = async (url, options) => {
    requestedUrl = String(url);
    uploadedField = [...options.body.keys()][0];
    return new Response(JSON.stringify({ predictions: [
      { class: "plastic bottle", confidence: 0.91, x: 50, y: 40, width: 20, height: 10 },
    ] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    await withImage(async (filePath) => {
      const results = await runObjectDetection({
        filePath, mimeType: "image/jpeg", width: 100, height: 100, config: baseConfig(),
      });
      assert.match(requestedUrl, /api_key=test-secret/);
      assert.equal(uploadedField, "file");
      assert.equal(results.length, 1);
      assert.equal(results[0].label, "plastic bottle");
      assert.equal(results[0].category, "Marine debris");
      assert.equal(results[0].confidence, 91);
      assert.deepEqual(
        [results[0].bboxX, results[0].bboxY, results[0].bboxW, results[0].bboxH],
        [40, 35, 20, 10],
      );
      assert.equal(results[0].source, "ai");
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("supports generic inference responses and marine-life category mapping", async () => {
  const originalFetch = globalThis.fetch;
  let uploadedField = "";
  globalThis.fetch = async (_url, options) => {
    uploadedField = [...options.body.keys()][0];
    return new Response(JSON.stringify({ detections: [
      { name: "green sea turtle", score: 0.82, bboxX: 12, bboxY: 18, bboxW: 24, bboxH: 30 },
    ] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    await withImage(async (filePath) => {
      const config = baseConfig({ apiUrl: "https://example.test/infer" });
      const results = await runObjectDetection({ filePath, mimeType: "image/jpeg", width: 100, height: 100, config });
      assert.equal(uploadedField, "image");
      assert.equal(results[0].category, "Marine life");
      assert.equal(results[0].confidence, 82);
      assert.equal(results[0].bboxX, 12);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("keeps many detections across general object classes without marine-only filtering", async () => {
  const originalFetch = globalThis.fetch;
  const labels = ["person", "bicycle", "car", "backpack", "chair", "laptop", "bottle", "dog", "traffic light", "unknown tool"];
  const predictions = Array.from({ length: 75 }, (_, i) => ({
    class: labels[i % labels.length], confidence: 0.8, x: 50, y: 50, width: 10, height: 10,
  }));
  globalThis.fetch = async () => new Response(JSON.stringify({ predictions }), { status: 200 });
  try {
    await withImage(async (filePath) => {
      const results = await runObjectDetection({ filePath, mimeType: "image/jpeg", width: 100, height: 100, config: baseConfig() });
      assert.equal(results.length, 75);
      assert.equal(results[0].label, "person");
      assert.equal(results[1].label, "bicycle");
      assert.equal(results[9].label, "unknown tool");
      assert.equal(results[9].category, "Other");
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("respects the configurable detection cap", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ predictions: Array.from({ length: 40 }, (_, i) => ({ class: `object-${i}`, confidence: 0.7, x: 50, y: 50, width: 10, height: 10 })) }), { status: 200 });
  try {
    await withImage(async (filePath) => {
      const results = await runObjectDetection({ filePath, mimeType: "image/jpeg", width: 100, height: 100, config: baseConfig({ maxDetections: 12 }) });
      assert.equal(results.length, 12);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("forwards the saved image to FastAPI and normalizes its annotated response", async () => {
  const originalFetch = globalThis.fetch;
  let uploadedField = "";
  globalThis.fetch = async (_url, options) => {
    uploadedField = [...options.body.keys()][0];
    return new Response(JSON.stringify({
      detections: [
        { label: "turtle", type: "animal_or_plant", confidence: 0.876, bbox: { x1: 10, y1: 20, x2: 40, y2: 60 } },
      ],
      image_base64: "YW5ub3RhdGVk",
      image_width: 100,
      image_height: 100,
      total_detections: 1,
    }), { status: 200 });
  };
  try {
    await withImage(async (filePath) => {
      const result = await runFastApiDetection({
        filePath,
        mimeType: "image/jpeg",
        width: 100,
        height: 100,
        config: { detection: { serviceUrl: "http://127.0.0.1:8001/detect", timeoutMs: 5000 } },
      });
      assert.equal(uploadedField, "file");
      assert.equal(result.detections[0].label, "turtle");
      assert.equal(result.detections[0].category, "Marine life");
      assert.equal(result.detections[0].objectCategory, "Animal/plant");
      assert.equal(result.detections[0].confidence, 87.6);
      assert.deepEqual(
        [result.detections[0].bboxX, result.detections[0].bboxY, result.detections[0].bboxW, result.detections[0].bboxH],
        [10, 20, 30, 40],
      );
      assert.equal(result.annotatedImage, "data:image/jpeg;base64,YW5ub3RhdGVk");
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
