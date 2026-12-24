import fs from "node:fs/promises";
import path from "node:path";

const ALLOWED_CATEGORIES = new Set([
  "Marine debris",
  "Infrastructure",
  "Marine life",
  "Water clarity",
  "Other",
]);

const MARINE_DEBRIS_TERMS = /plastic|bottle|bag|can|trash|debris|garbage|net|rope|line|fishing|litter|foam|packaging|tire|glass|metal|pollution/i;
const MARINE_LIFE_TERMS = /fish|shark|turtle|coral|jellyfish|ray|manta|dolphin|whale|crab|lobster|octopus|squid|starfish|urchin|seahorse|eel|stingray|seal|clam|shellfish|marine animal/i;
const INFRASTRUCTURE_TERMS = /pipe|cable|anchor|shipwreck|wreck|boat|ship|platform|structure|pier|dock|submarine|equipment/i;

/** Report whether a real inference endpoint is configured. */
export function getDetectionCapabilities(config) {
  const serviceUrl = config?.detection?.serviceUrl;
  const configured = Boolean(serviceUrl || config?.detection?.apiUrl);
  const isRoboflow = /(^|\.)roboflow\.com\//i.test(config?.detection?.apiUrl || "");
  return {
    configured,
    mode: serviceUrl ? "local_fastapi" : configured ? (isRoboflow ? "roboflow_hosted" : "external_api") : "model_not_configured",
    provider: serviceUrl ? "AquaSentinel FastAPI detection service" : configured ? (isRoboflow ? "Roboflow Hosted Inference" : "External vision API") : null,
    modelName: configured ? config.detection.modelName : null,
  };
}

function percentage(value, dimension) {
  const result = Number(value);
  if (!Number.isFinite(result) || !Number.isFinite(dimension) || dimension <= 0) return null;
  return Number(Math.max(0, Math.min(100, (result / dimension) * 100)).toFixed(2));
}

function normalizeFastApiDetection(item, imageWidth, imageHeight, modelName) {
  const box = item.bbox || {};
  const x1 = Number(box.x1);
  const y1 = Number(box.y1);
  const x2 = Number(box.x2);
  const y2 = Number(box.y2);
  const bboxX = percentage(x1, imageWidth);
  const bboxY = percentage(y1, imageHeight);
  const bboxRight = percentage(x2, imageWidth);
  const bboxBottom = percentage(y2, imageHeight);
  const confidenceValue = Number(item.confidence);
  const confidence = Number.isFinite(confidenceValue)
    ? Number(Math.max(0, Math.min(100, confidenceValue <= 1 ? confidenceValue * 100 : confidenceValue)).toFixed(1))
    : null;
  const animalOrPlant = item.type === "animal_or_plant";
  const objectCategory = animalOrPlant ? "Animal/plant" : item.type === "trash" ? "Trash" : "Other";
  const category = animalOrPlant ? "Marine life" : item.type === "trash" ? "Marine debris" : "Other";
  const label = String(item.label || item.class_name || "Detected object").trim().slice(0, 80);

  return {
    label,
    category,
    objectCategory,
    confidence,
    notes: `Detected by ${modelName || "AquaSentinel Roboflow model"}`,
    source: "ai",
    bboxX,
    bboxY,
    bboxW: bboxRight !== null && bboxX !== null ? Math.max(0.5, Number((bboxRight - bboxX).toFixed(2))) : null,
    bboxH: bboxBottom !== null && bboxY !== null ? Math.max(0.5, Number((bboxBottom - bboxY).toFixed(2))) : null,
  };
}

/** Forward a saved image to the project's local FastAPI/Roboflow detection service. */
export async function runFastApiDetection({ filePath, mimeType, width, height, config }) {
  const serviceUrl = config?.detection?.serviceUrl;
  if (!serviceUrl) {
    const err = new Error("The AquaSentinel FastAPI detection service is not configured.");
    err.status = 503;
    err.code = "DETECTION_SERVICE_NOT_CONFIGURED";
    throw err;
  }

  const buffer = await fs.readFile(filePath);
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: mimeType || "image/jpeg" }), path.basename(filePath));

  let response;
  try {
    response = await fetch(serviceUrl, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(config.detection.timeoutMs || 30000),
    });
  } catch (cause) {
    const err = new Error(`Could not reach the AquaSentinel detection service at ${serviceUrl}: ${cause.message}`);
    err.status = 502;
    err.code = "DETECTION_SERVICE_ERROR";
    err.cause = cause;
    throw err;
  }

  let payload;
  try {
    payload = await response.json();
  } catch (cause) {
    const err = new Error(`The AquaSentinel detection service returned an invalid response (HTTP ${response.status}).`);
    err.status = 502;
    err.code = "DETECTION_SERVICE_ERROR";
    err.cause = cause;
    throw err;
  }
  if (!response.ok) {
    const detail = payload?.detail || payload?.error || `HTTP ${response.status}`;
    const err = new Error(`AquaSentinel detection service error: ${detail}`);
    err.status = response.status >= 400 && response.status < 500 ? response.status : 502;
    err.code = "DETECTION_SERVICE_ERROR";
    throw err;
  }
  if (!Array.isArray(payload?.detections) || typeof payload?.image_base64 !== "string") {
    const err = new Error("The AquaSentinel detection service response is missing detections or its annotated image.");
    err.status = 502;
    err.code = "DETECTION_SERVICE_ERROR";
    throw err;
  }

  const imageWidth = Number(payload.image_width) || width;
  const imageHeight = Number(payload.image_height) || height;
  const requestedLimit = Number(config?.detection?.maxDetections ?? 300);
  const maxDetections = Number.isFinite(requestedLimit)
    ? Math.max(1, Math.min(500, Math.floor(requestedLimit)))
    : 300;
  const detections = payload.detections
    .slice(0, maxDetections)
    .map((item) => normalizeFastApiDetection(item, imageWidth, imageHeight, config.detection.modelName));

  return {
    detections,
    annotatedImage: `data:image/jpeg;base64,${payload.image_base64}`,
    imageWidth,
    imageHeight,
    imageQuality: payload.image_quality || null,
    totalDetections: Number(payload.total_detections) || payload.detections.length,
  };
}

function inferCategory(label, suppliedCategory) {
  const raw = String(suppliedCategory || "").trim();
  if (ALLOWED_CATEGORIES.has(raw)) return raw;
  if (MARINE_DEBRIS_TERMS.test(label)) return "Marine debris";
  if (MARINE_LIFE_TERMS.test(label)) return "Marine life";
  if (INFRASTRUCTURE_TERMS.test(label)) return "Infrastructure";
  return "Other";
}

function normalizeBoundingBox(pred, imageWidth, imageHeight) {
  if ([pred.bboxX, pred.bboxY, pred.bboxW, pred.bboxH].every((v) => v !== undefined && v !== null)) {
    return {
      bboxX: Math.max(0, Math.min(100, Number(pred.bboxX))),
      bboxY: Math.max(0, Math.min(100, Number(pred.bboxY))),
      bboxW: Math.max(0.5, Math.min(100, Number(pred.bboxW))),
      bboxH: Math.max(0.5, Math.min(100, Number(pred.bboxH))),
    };
  }

  if ([pred.x, pred.y, pred.width, pred.height].every((v) => v !== undefined && v !== null)) {
    const x = Number(pred.x);
    const y = Number(pred.y);
    const width = Number(pred.width);
    const height = Number(pred.height);
    if (![x, y, width, height].every(Number.isFinite)) {
      return { bboxX: null, bboxY: null, bboxW: null, bboxH: null };
    }
    const normalized = [x, y, width, height].every((v) => v >= 0 && v <= 1);
    const wDenom = imageWidth || 100;
    const hDenom = imageHeight || 100;
    const values = normalized
      ? [x * 100, y * 100, width * 100, height * 100]
      : [((x - width / 2) / wDenom) * 100, ((y - height / 2) / hDenom) * 100, (width / wDenom) * 100, (height / hDenom) * 100];
    return {
      bboxX: Math.max(0, Math.min(100, Number(values[0].toFixed(2)))),
      bboxY: Math.max(0, Math.min(100, Number(values[1].toFixed(2)))),
      bboxW: Math.max(0.5, Math.min(100, Number(values[2].toFixed(2)))),
      bboxH: Math.max(0.5, Math.min(100, Number(values[3].toFixed(2)))),
    };
  }

  return { bboxX: null, bboxY: null, bboxW: null, bboxH: null };
}

function extractPredictions(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.predictions)) return payload.predictions;
  if (Array.isArray(payload?.detections)) return payload.detections;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

/**
 * Run inference against a configured vision endpoint. Roboflow's hosted inference
 * format is supported directly; other endpoints receive an `image` multipart field.
 */
export async function runObjectDetection({ filePath, mimeType, width, height, config }) {
  const apiUrl = config?.detection?.apiUrl;
  if (!apiUrl) {
    const err = new Error(
      "Object detection is not connected yet. Configure a trained underwater model using DETECTION_API_URL and DETECTION_API_KEY in backend/.env.",
    );
    err.status = 503;
    err.code = "DETECTION_MODEL_NOT_CONFIGURED";
    throw err;
  }

  const buffer = await fs.readFile(filePath);
  const isRoboflow = /(^|\.)roboflow\.com\//i.test(apiUrl);
  const form = new FormData();
  const fileBlob = new Blob([buffer], { type: mimeType || "image/jpeg" });
  form.append(isRoboflow ? "file" : "image", fileBlob, path.basename(filePath));

  const headers = {};
  let requestUrl = apiUrl;
  if (isRoboflow) {
    const url = new URL(apiUrl);
    if (config.detection.apiKey && !url.searchParams.has("api_key")) {
      url.searchParams.set("api_key", config.detection.apiKey);
    }
    requestUrl = url.toString();
  } else if (config.detection.apiKey) {
    headers.Authorization = `Bearer ${config.detection.apiKey}`;
    headers["x-api-key"] = config.detection.apiKey;
  }

  let response;
  try {
    response = await fetch(requestUrl, {
      method: "POST",
      headers,
      body: form,
      signal: AbortSignal.timeout(config.detection.timeoutMs || 30000),
    });
  } catch (cause) {
    const err = new Error(`Could not reach the object detection provider: ${cause.message}`);
    err.status = 502;
    err.cause = cause;
    throw err;
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 240);
    const err = new Error(`Object detection provider returned HTTP ${response.status}${detail ? `: ${detail}` : ""}. Check the model URL, API key, and provider usage limits.`);
    err.status = response.status === 401 || response.status === 403 ? 502 : 502;
    throw err;
  }

  const payload = await response.json();
  const rawList = extractPredictions(payload);
  // Preserve multi-object scenes: do not restrict detections to a marine-only label list.
  // The configured model decides which classes it can recognize; this limit only
  // protects the API/database from unexpectedly huge responses.
  const requestedLimit = Number(config?.detection?.maxDetections ?? 300);
  const maxDetections = Number.isFinite(requestedLimit)
    ? Math.max(1, Math.min(500, Math.floor(requestedLimit)))
    : 300;
  return rawList.slice(0, maxDetections).map((item) => {
    const label = String(item.label || item.class || item.name || item.class_name || "Detected object").trim().slice(0, 80);
    const rawConf = item.confidence ?? item.score;
    const numericConfidence = rawConf !== undefined && rawConf !== null ? Number(rawConf) : NaN;
    const confidence = Number.isFinite(numericConfidence)
      ? Number(Math.max(0, Math.min(100, numericConfidence <= 1 ? numericConfidence * 100 : numericConfidence)).toFixed(1))
      : null;
    const box = normalizeBoundingBox(item, width, height);
    return {
      label,
      category: inferCategory(label, item.category),
      confidence,
      notes: `Detected by ${config.detection.modelName || "configured underwater model"}`,
      source: "ai",
      ...box,
    };
  });
}
