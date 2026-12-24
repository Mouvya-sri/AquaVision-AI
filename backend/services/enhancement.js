import fs from "node:fs/promises";
import sharp from "sharp";

export const ENHANCEMENT_PRESETS = {
  balanced: {
    id: "balanced",
    label: "Balanced clarity",
    description:
      "UDCP backscatter dehazing, Ancuti red-channel recovery, 2D CLAHE contrast, and anti-ringing Gaussian deconvolution.",
    contrastBoost: true,
    colorRecover: true,
    sharpen: true,
    redBoost: 1.05,
    saturation: 1.04,
    brightness: 1.01,
    sharpenSigma: 1.15,
    claheClip: 2.0,
    claheBlend: 0.58,
    wbStrength: 0.38,
    dehazeStrength: 0.62,
  },
  deep_reef: {
    id: "deep_reef",
    label: "Deep reef (red recovery)",
    description:
      "Stronger red-channel attenuation compensation and color cast removal for deeper blue-green water.",
    contrastBoost: true,
    colorRecover: true,
    sharpen: true,
    redBoost: 1.34,
    saturation: 1.16,
    brightness: 1.04,
    sharpenSigma: 1.25,
    claheClip: 2.2,
    claheBlend: 0.64,
    wbStrength: 0.74,
    dehazeStrength: 0.72,
  },
  turbid_haze: {
    id: "turbid_haze",
    label: "Turbid / low visibility",
    description:
      "Stronger backscatter haze removal, higher CLAHE contrast, and adaptive edge recovery for murky water.",
    contrastBoost: true,
    colorRecover: true,
    sharpen: true,
    redBoost: 1.22,
    saturation: 1.08,
    brightness: 1.04,
    sharpenSigma: 1.45,
    claheClip: 2.45,
    claheBlend: 0.72,
    wbStrength: 0.68,
    dehazeStrength: 0.85,
  },
  natural: {
    id: "natural",
    label: "Natural preserve",
    description:
      "Gentle luminance dehazing, noise-safe CLAHE contrast, and deringed edge clarity while preserving native underwater hues.",
    contrastBoost: true,
    colorRecover: false,
    sharpen: true,
    redBoost: 1.0,
    saturation: 1.02,
    brightness: 1.0,
    sharpenSigma: 0.85,
    claheClip: 1.65,
    claheBlend: 0.42,
    wbStrength: 0.28,
    dehazeStrength: 0.32,
  },
};

function parseBool(value, fallback = true) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  return String(value).toLowerCase() === "true" || String(value) === "1";
}

function clampNum(value, min, max, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Number(num.toFixed(2))));
}

function clamp01(v) {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/**
 * Resolve enhancement settings from request parameters, preset defaults, and user preferences.
 */
export function resolveEnhancementSettings(raw = {}, userPrefs = {}) {
  const hasExplicitPreset = Boolean(raw.preset && Object.hasOwn(ENHANCEMENT_PRESETS, raw.preset));
  const presetKey = hasExplicitPreset ? raw.preset : "balanced";
  const preset = ENHANCEMENT_PRESETS[presetKey];

  return {
    preset: presetKey,
    enhance: parseBool(raw.enhance, userPrefs.enhance ?? true),
    contrastBoost: parseBool(raw.contrastBoost, preset.contrastBoost),
    colorRecover: parseBool(
      raw.colorRecover,
      hasExplicitPreset ? preset.colorRecover : (userPrefs.colorRecover ?? preset.colorRecover),
    ),
    sharpen: parseBool(
      raw.sharpen,
      hasExplicitPreset ? preset.sharpen : (userPrefs.sharpen ?? preset.sharpen),
    ),
    compareResults: parseBool(raw.compareResults, userPrefs.compare ?? true),
    redBoost: clampNum(raw.redBoost, 0.85, 1.6, preset.redBoost),
    saturation: clampNum(raw.saturation, 0.8, 1.8, preset.saturation),
    brightness: clampNum(raw.brightness, 0.8, 1.35, preset.brightness),
    sharpenSigma: clampNum(raw.sharpenSigma, 0.3, 2.5, preset.sharpenSigma),
  };
}

/**
 * Extract legacy Sharp channel statistics summary (kept for compatibility).
 */
export function summarizeSharpStats(stats) {
  const channels = stats?.channels || [];
  const r = channels[0] || { mean: 0, stdev: 0 };
  const g = channels[1] || r;
  const b = channels[2] || g;

  const luminanceMean = Number((0.299 * r.mean + 0.587 * g.mean + 0.114 * b.mean).toFixed(1));
  const contrastScore = Number(((r.stdev + g.stdev + b.stdev) / 3).toFixed(1));
  const bgMean = Math.max(1, (g.mean + b.mean) / 2);
  const redBalanceRatio = Number((r.mean / bgMean).toFixed(2));

  return {
    redMean: Number(r.mean.toFixed(1)),
    greenMean: Number(g.mean.toFixed(1)),
    blueMean: Number(b.mean.toFixed(1)),
    luminanceMean,
    contrastScore,
    redBalanceRatio,
    isOpaque: Boolean(stats?.isOpaque ?? true),
  };
}

/**
 * Compute deterministic pixel-level color, contrast, edge sharpness, and noise metrics from an RGB float buffer.
 */
export function computeImageMetrics(rgb, w, h, isOpaque = true) {
  const n = w * h;
  if (n === 0) {
    return {
      redMean: 0,
      greenMean: 0,
      blueMean: 0,
      luminanceMean: 0,
      contrastScore: 0,
      localContrast: 0,
      edgeSharpness: 0,
      noiseEstimate: 0,
      redBalanceRatio: 0,
      colorCastIndex: 0,
      clippedPixelsPct: 0,
      isOpaque,
    };
  }

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let rSq = 0;
  let gSq = 0;
  let bSq = 0;
  let clipped = 0;
  const lum = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    const r = rgb[idx] * 255;
    const g = rgb[idx + 1] * 255;
    const b = rgb[idx + 2] * 255;
    rSum += r;
    gSum += g;
    bSum += b;
    rSq += r * r;
    gSq += g * g;
    bSq += b * b;
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    if (r <= 1 || g <= 1 || b <= 1 || r >= 254 || g >= 254 || b >= 254) {
      clipped++;
    }
  }

  const rMean = rSum / n;
  const gMean = gSum / n;
  const bMean = bSum / n;
  const rStd = Math.sqrt(Math.max(0, rSq / n - rMean * rMean));
  const gStd = Math.sqrt(Math.max(0, gSq / n - gMean * gMean));
  const bStd = Math.sqrt(Math.max(0, bSq / n - bMean * bMean));

  // Tenengrad Sobel gradient magnitude + Immerkaer 3x3 noise estimation
  let gradSum = 0;
  let lapAbsSum = 0;
  let interiorCount = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const p00 = lum[row - w + x - 1];
      const p01 = lum[row - w + x];
      const p02 = lum[row - w + x + 1];
      const p10 = lum[row + x - 1];
      const p11 = lum[row + x];
      const p12 = lum[row + x + 1];
      const p20 = lum[row + w + x - 1];
      const p21 = lum[row + w + x];
      const p22 = lum[row + w + x + 1];

      const gx = -p00 + p02 - 2 * p10 + 2 * p12 - p20 + p22;
      const gy = -p00 - 2 * p01 - p02 + p20 + 2 * p21 + p22;
      gradSum += Math.sqrt(gx * gx + gy * gy) * 0.25;

      lapAbsSum += Math.abs(
        p00 - 2 * p01 + p02 - 2 * p10 + 4 * p11 - 2 * p12 + p20 - 2 * p21 + p22,
      );
      interiorCount++;
    }
  }

  // Local RMS contrast averaged across non-overlapping patches
  const patch = Math.max(2, Math.min(16, w, h));
  let localStdSum = 0;
  let patchCount = 0;
  for (let py = 0; py + patch <= h; py += patch) {
    for (let px = 0; px + patch <= w; px += patch) {
      let s = 0;
      let sq = 0;
      for (let dy = 0; dy < patch; dy++) {
        const row = (py + dy) * w + px;
        for (let dx = 0; dx < patch; dx++) {
          const v = lum[row + dx];
          s += v;
          sq += v * v;
        }
      }
      const area = patch * patch;
      const mean = s / area;
      localStdSum += Math.sqrt(Math.max(0, sq / area - mean * mean));
      patchCount++;
    }
  }

  const noiseSigma = interiorCount > 0 ? ((lapAbsSum / interiorCount) * Math.sqrt(Math.PI / 2)) / 6 : 0;
  const maxC = Math.max(rMean, gMean, bMean);
  const minC = Math.min(rMean, gMean, bMean);
  const meanRGB = Math.max(1, (rMean + gMean + bMean) / 3);

  return {
    redMean: Number(rMean.toFixed(1)),
    greenMean: Number(gMean.toFixed(1)),
    blueMean: Number(bMean.toFixed(1)),
    luminanceMean: Number((0.299 * rMean + 0.587 * gMean + 0.114 * bMean).toFixed(1)),
    contrastScore: Number(((rStd + gStd + bStd) / 3).toFixed(1)),
    localContrast: Number((localStdSum / Math.max(1, patchCount)).toFixed(2)),
    edgeSharpness: Number((gradSum / Math.max(1, interiorCount)).toFixed(2)),
    noiseEstimate: Number(noiseSigma.toFixed(2)),
    redBalanceRatio: Number((rMean / Math.max(1, (gMean + bMean) / 2)).toFixed(2)),
    colorCastIndex: Number(((maxC - minC) / meanRGB).toFixed(2)),
    clippedPixelsPct: Number(((clipped / n) * 100).toFixed(2)),
    isOpaque,
  };
}

/**
 * O(N) separable sliding-window box filter with replicate boundary padding.
 */
function boxFilter(src, w, h, r, tmpBuf, dstBuf, colSumBuf) {
  const n = w * h;
  const tmp = tmpBuf || new Float32Array(n);
  const dst = dstBuf || new Float32Array(n);
  const colSum = colSumBuf || new Float32Array(w);
  const maxDim = Math.max(1, Math.min(w, h) - 1);
  const radius = Math.max(1, Math.min(r, maxDim));
  const win = 2 * radius + 1;
  const invWin = 1 / win;

  const xEndLeft = Math.min(w, radius + 1);
  const xStartRight = Math.max(xEndLeft, w - radius);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = src[row] * (radius + 1);
    const rightInit = Math.min(w - 1, radius);
    for (let dx = 1; dx <= rightInit; dx++) sum += src[row + dx];
    if (radius > w - 1) sum += src[row + w - 1] * (radius - (w - 1));
    tmp[row] = sum * invWin;

    for (let x = 1; x < xEndLeft; x++) {
      const addIdx = x + radius < w ? x + radius : w - 1;
      sum += src[row + addIdx] - src[row];
      tmp[row + x] = sum * invWin;
    }
    for (let x = xEndLeft; x < xStartRight; x++) {
      sum += src[row + x + radius] - src[row + x - radius - 1];
      tmp[row + x] = sum * invWin;
    }
    for (let x = xStartRight; x < w; x++) {
      const subIdx = x - radius - 1 >= 0 ? x - radius - 1 : 0;
      sum += src[row + w - 1] - src[row + subIdx];
      tmp[row + x] = sum * invWin;
    }
  }

  for (let x = 0; x < w; x++) colSum[x] = tmp[x] * (radius + 1);
  const botInit = Math.min(h - 1, radius);
  for (let dy = 1; dy <= botInit; dy++) {
    const row = dy * w;
    for (let x = 0; x < w; x++) colSum[x] += tmp[row + x];
  }
  if (radius > h - 1) {
    const lastRow = (h - 1) * w;
    const mult = radius - (h - 1);
    for (let x = 0; x < w; x++) colSum[x] += tmp[lastRow + x] * mult;
  }
  for (let x = 0; x < w; x++) dst[x] = colSum[x] * invWin;

  const yEndTop = Math.min(h, radius + 1);
  const yStartBot = Math.max(yEndTop, h - radius);
  for (let y = 1; y < yEndTop; y++) {
    const addRow = (y + radius < h ? y + radius : h - 1) * w;
    const dstRow = y * w;
    for (let x = 0; x < w; x++) {
      colSum[x] += tmp[addRow + x] - tmp[x];
      dst[dstRow + x] = colSum[x] * invWin;
    }
  }
  for (let y = yEndTop; y < yStartBot; y++) {
    const addRow = (y + radius) * w;
    const subRow = (y - radius - 1) * w;
    const dstRow = y * w;
    for (let x = 0; x < w; x++) {
      colSum[x] += tmp[addRow + x] - tmp[subRow + x];
      dst[dstRow + x] = colSum[x] * invWin;
    }
  }
  const lastRow = (h - 1) * w;
  for (let y = yStartBot; y < h; y++) {
    const subRow = (y - radius - 1 >= 0 ? y - radius - 1 : 0) * w;
    const dstRow = y * w;
    for (let x = 0; x < w; x++) {
      colSum[x] += tmp[lastRow + x] - tmp[subRow + x];
      dst[dstRow + x] = colSum[x] * invWin;
    }
  }
  return dst;
}

/**
 * Separable O(N * k) true Gaussian blur with zero-allocation buffer reuse (eliminates box-filter sinc ringing).
 */
function gaussianBlurSeparable(src, w, h, sigma, tmpBuf, dstBuf) {
  const s = Math.max(0.35, sigma);
  const radius = Math.max(1, Math.min(5, Math.ceil(2.25 * s), Math.min(w, h) - 1));
  const kernel = new Float32Array(radius + 1);
  let sumW = 1.0;
  kernel[0] = 1.0;
  const inv2s2 = 1 / (2 * s * s);
  for (let k = 1; k <= radius; k++) {
    const wgt = Math.exp(-(k * k) * inv2s2);
    kernel[k] = wgt;
    sumW += 2 * wgt;
  }
  for (let k = 0; k <= radius; k++) kernel[k] /= sumW;

  const w0 = kernel[0];
  // Horizontal pass
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = src[row + x] * w0;
      for (let k = 1; k <= radius; k++) {
        const xl = x - k >= 0 ? x - k : 0;
        const xr = x + k < w ? x + k : w - 1;
        acc += (src[row + xl] + src[row + xr]) * kernel[k];
      }
      tmpBuf[row + x] = acc;
    }
  }

  // Vertical pass
  const yStart = Math.min(h, radius);
  const yEnd = Math.max(yStart, h - radius);
  for (let y = 0; y < yStart; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = tmpBuf[row + x] * w0;
      for (let k = 1; k <= radius; k++) {
        const yu = y - k >= 0 ? y - k : 0;
        const yd = y + k < h ? y + k : h - 1;
        acc += (tmpBuf[yu * w + x] + tmpBuf[yd * w + x]) * kernel[k];
      }
      dstBuf[row + x] = acc;
    }
  }
  for (let y = yStart; y < yEnd; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = tmpBuf[row + x] * w0;
      for (let k = 1; k <= radius; k++) {
        acc += (tmpBuf[(y - k) * w + x] + tmpBuf[(y + k) * w + x]) * kernel[k];
      }
      dstBuf[row + x] = acc;
    }
  }
  for (let y = yEnd; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let acc = tmpBuf[row + x] * w0;
      for (let k = 1; k <= radius; k++) {
        const yu = y - k >= 0 ? y - k : 0;
        const yd = y + k < h ? y + k : h - 1;
        acc += (tmpBuf[yu * w + x] + tmpBuf[yd * w + x]) * kernel[k];
      }
      dstBuf[row + x] = acc;
    }
  }
  return dstBuf;
}

function downsampleGray(src, w, h, dstW, dstH) {
  if (dstW === w && dstH === h) return new Float32Array(src);
  const dst = new Float32Array(dstW * dstH);
  const scaleX = w / dstW;
  const scaleY = h / dstH;
  for (let y = 0; y < dstH; y++) {
    const y0 = Math.min(h - 1, Math.floor(y * scaleY));
    const y1 = Math.min(h, Math.max(y0 + 1, Math.floor((y + 1) * scaleY)));
    const drow = y * dstW;
    for (let x = 0; x < dstW; x++) {
      const x0 = Math.min(w - 1, Math.floor(x * scaleX));
      const x1 = Math.min(w, Math.max(x0 + 1, Math.floor((x + 1) * scaleX)));
      let sum = 0;
      let cnt = 0;
      for (let sy = y0; sy < y1; sy++) {
        const srow = sy * w;
        for (let sx = x0; sx < x1; sx++) {
          sum += src[srow + sx];
          cnt++;
        }
      }
      dst[drow + x] = sum / Math.max(1, cnt);
    }
  }
  return dst;
}

function upsampleBilinearInto(src, sw, sh, dst, dw, dh) {
  if (sw === dw && sh === dh) {
    dst.set(src);
    return dst;
  }
  const rx = sw / dw;
  const ry = sh / dh;
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.max(0, (y + 0.5) * ry - 0.5));
    const y0 = sy | 0;
    const y1 = y0 + 1 < sh ? y0 + 1 : y0;
    const fy = sy - y0;
    const fy1 = 1 - fy;
    const drow = y * dw;
    const r0 = y0 * sw;
    const r1 = y1 * sw;
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.max(0, (x + 0.5) * rx - 0.5));
      const x0 = sx | 0;
      const x1 = x0 + 1 < sw ? x0 + 1 : x0;
      const fx = sx - x0;
      const v0 = src[r0 + x0] * (1 - fx) + src[r0 + x1] * fx;
      const v1 = src[r1 + x0] * (1 - fx) + src[r1 + x1] * fx;
      dst[drow + x] = v0 * fy1 + v1 * fy;
    }
  }
  return dst;
}

/**
 * Fast Guided Filter (He & Sun 2015): computes linear coefficients (a, b) on a downsampled guide,
 * then applies bilinearly upsampled coefficients to the full-resolution guide for crisp edges in O(N/s^2) time.
 */
function fastGuidedFilter(guide, src, w, h, r, eps, sub = 2) {
  const useSub = w >= 128 && h >= 128 ? sub : 1;
  const sw = Math.max(8, Math.floor(w / useSub));
  const sh = Math.max(8, Math.floor(h / useSub));
  const sr = Math.max(1, Math.round(r / useSub));
  const sn = sw * sh;

  const subI = downsampleGray(guide, w, h, sw, sh);
  const subP = src === guide ? subI : downsampleGray(src, w, h, sw, sh);
  const tmp = new Float32Array(sn);
  const col = new Float32Array(sw);

  const meanI = boxFilter(subI, sw, sh, sr, tmp, new Float32Array(sn), col);
  const meanP = src === guide ? meanI : boxFilter(subP, sw, sh, sr, tmp, new Float32Array(sn), col);

  const II = new Float32Array(sn);
  const IP = new Float32Array(sn);
  for (let i = 0; i < sn; i++) {
    II[i] = subI[i] * subI[i];
    IP[i] = subI[i] * subP[i];
  }
  const corrI = boxFilter(II, sw, sh, sr, tmp, new Float32Array(sn), col);
  const corrIP = src === guide ? corrI : boxFilter(IP, sw, sh, sr, tmp, new Float32Array(sn), col);

  const a = II;
  const b = IP;
  for (let i = 0; i < sn; i++) {
    const varI = Math.max(0, corrI[i] - meanI[i] * meanI[i]);
    const covIP = corrIP[i] - meanI[i] * meanP[i];
    const ai = covIP / (varI + eps);
    a[i] = ai;
    b[i] = meanP[i] - ai * meanI[i];
  }

  const meanA = boxFilter(a, sw, sh, sr, tmp, new Float32Array(sn), col);
  const meanB = boxFilter(b, sw, sh, sr, tmp, new Float32Array(sn), col);

  if (useSub === 1 && sw === w && sh === h) {
    const out = new Float32Array(w * h);
    for (let i = 0; i < out.length; i++) out[i] = meanA[i] * guide[i] + meanB[i];
    return out;
  }

  const fullA = upsampleBilinearInto(meanA, sw, sh, new Float32Array(w * h), w, h);
  const fullB = upsampleBilinearInto(meanB, sw, sh, new Float32Array(w * h), w, h);
  for (let i = 0; i < fullA.length; i++) {
    fullA[i] = fullA[i] * guide[i] + fullB[i];
  }
  return fullA;
}

/**
 * Separable sliding minimum filter for Underwater Dark Channel Prior patch minimum.
 */
function minFilter2D(src, w, h, radius, tmpBuf, dstBuf) {
  const r = Math.max(1, Math.min(radius, Math.min(w, h) - 1));
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let m = src[row + x];
      const x0 = x - r >= 0 ? x - r : 0;
      const x1 = x + r < w ? x + r : w - 1;
      for (let xx = x0; xx <= x1; xx++) {
        const v = src[row + xx];
        if (v < m) m = v;
      }
      tmpBuf[row + x] = m;
    }
  }
  for (let y = 0; y < h; y++) {
    const y0 = y - r >= 0 ? y - r : 0;
    const y1 = y + r < h ? y + r : h - 1;
    const drow = y * w;
    for (let x = 0; x < w; x++) {
      let m = tmpBuf[drow + x];
      for (let yy = y0; yy <= y1; yy++) {
        const v = tmpBuf[yy * w + x];
        if (v < m) m = v;
      }
      dstBuf[drow + x] = m;
    }
  }
  return dstBuf;
}

function extractLuminance(rgb, lum, n) {
  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    lum[i] = 0.299 * rgb[idx] + 0.587 * rgb[idx + 1] + 0.114 * rgb[idx + 2];
  }
}

function applyLuminanceRatioToRgb(rgb, lumIn, lumOut, n, minRatio = 0.55, maxRatio = 1.65) {
  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    const lIn = Math.max(0.004, lumIn[i]);
    const ratio = Math.max(minRatio, Math.min(maxRatio, lumOut[i] / lIn));
    rgb[idx] = clamp01(rgb[idx] * ratio);
    rgb[idx + 1] = clamp01(rgb[idx + 1] * ratio);
    rgb[idx + 2] = clamp01(rgb[idx + 2] * ratio);
  }
}

/**
 * Estimate spatially-varying Underwater Dark Channel Prior (UDCP) transmission map & veiling light
 * on a fast proxy grid, then remove wavelength-dependent backscatter haze and recover red/color balance.
 */
function applyUnderwaterDehazeAndColorCorrection(rgb, w, h, n, settings, preset, pool) {
  const dehazeStrength = preset.dehazeStrength ?? 0.65;

  // 1. Estimate backscatter veiling light B and transmission map t(x) on <= 256px proxy
  const maxDim = Math.max(w, h);
  const scale = maxDim > 256 ? 256 / maxDim : 1;
  const pw = Math.max(8, Math.round(w * scale));
  const ph = Math.max(8, Math.round(h * scale));
  const pn = pw * ph;

  const pR = new Float32Array(pn);
  const pG = new Float32Array(pn);
  const pB = new Float32Array(pn);
  const pLum = new Float32Array(pn);
  const pDarkGB = new Float32Array(pn);

  const sxStep = w / pw;
  const syStep = h / ph;
  for (let py = 0; py < ph; py++) {
    const y0 = Math.min(h - 1, Math.floor(py * syStep));
    const y1 = Math.min(h, Math.max(y0 + 1, Math.floor((py + 1) * syStep)));
    for (let px = 0; px < pw; px++) {
      const x0 = Math.min(w - 1, Math.floor(px * sxStep));
      const x1 = Math.min(w, Math.max(x0 + 1, Math.floor((px + 1) * sxStep)));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let cnt = 0;
      for (let sy = y0; sy < y1; sy++) {
        const row = sy * w;
        for (let sx = x0; sx < x1; sx++) {
          const idx = (row + sx) * 3;
          sr += rgb[idx];
          sg += rgb[idx + 1];
          sb += rgb[idx + 2];
          cnt++;
        }
      }
      const pIdx = py * pw + px;
      const r = sr / cnt;
      const g = sg / cnt;
      const b = sb / cnt;
      pR[pIdx] = r;
      pG[pIdx] = g;
      pB[pIdx] = b;
      pLum[pIdx] = 0.299 * r + 0.587 * g + 0.114 * b;
      pDarkGB[pIdx] = g < b ? g : b;
    }
  }

  const pTmp = new Float32Array(pn);
  const pMinGB = minFilter2D(pDarkGB, pw, ph, 3, pTmp, new Float32Array(pn));

  // Select top 1.5% brightest underwater dark-channel pixels below sun-glint clipping to estimate B
  const histD = new Uint32Array(256);
  let validDarkCount = 0;
  for (let i = 0; i < pn; i++) {
    if (pLum[i] < 0.92) {
      histD[Math.min(255, (pMinGB[i] * 255 + 0.5) | 0)]++;
      validDarkCount++;
    }
  }
  let threshD = 0;
  if (validDarkCount > 20) {
    const target = Math.max(1, Math.floor(validDarkCount * 0.015));
    let acc = 0;
    for (let b = 255; b >= 0; b--) {
      acc += histD[b];
      if (acc >= target) {
        threshD = b / 255;
        break;
      }
    }
  }

  let bSumR = 0;
  let bSumG = 0;
  let bSumB = 0;
  let bCnt = 0;
  for (let i = 0; i < pn; i++) {
    if (pLum[i] < 0.92 && pMinGB[i] >= threshD) {
      bSumR += pR[i];
      bSumG += pG[i];
      bSumB += pB[i];
      bCnt++;
    }
  }

  let globalR = 0;
  let globalG = 0;
  let globalB = 0;
  for (let i = 0; i < pn; i++) {
    globalR += pR[i];
    globalG += pG[i];
    globalB += pB[i];
  }
  globalR /= pn;
  globalG /= pn;
  globalB /= pn;

  const veilR = Math.max(0.06, Math.min(0.88, bCnt > 0 ? bSumR / bCnt : globalR));
  const veilG = Math.max(0.1, Math.min(0.9, bCnt > 0 ? bSumG / bCnt : globalG));
  const veilB = Math.max(0.1, Math.min(0.9, bCnt > 0 ? bSumB / bCnt : globalB));

  // Transmission map t_raw on proxy using normalized G/B dark channel + bright surface protection
  const pNormMin = new Float32Array(pn);
  for (let i = 0; i < pn; i++) {
    const ng = pG[i] / veilG;
    const nb = pB[i] / veilB;
    pNormMin[i] = ng < nb ? ng : nb;
  }
  const pPatchNorm = minFilter2D(pNormMin, pw, ph, 3, pTmp, new Float32Array(pn));

  const omega = 0.62 * dehazeStrength;
  const tRaw = new Float32Array(pn);
  const veilLum = 0.299 * veilR + 0.587 * veilG + 0.114 * veilB;
  for (let i = 0; i < pn; i++) {
    let t = 1.0 - omega * pPatchNorm[i];
    // Protect bright sunlit surface patches from excessive darkening
    if (pLum[i] > veilLum * 1.12) {
      const surf = Math.min(1, (pLum[i] - veilLum * 1.12) / Math.max(0.08, 1 - veilLum * 1.12));
      t = t * (1 - surf * 0.65) + 0.86 * (surf * 0.65);
    }
    tRaw[i] = Math.max(0.36, Math.min(0.96, t));
  }

  const tRefinedProxy = fastGuidedFilter(pLum, tRaw, pw, ph, 8, 0.002, 1);
  const tFull = upsampleBilinearInto(tRefinedProxy, pw, ph, pool.a, w, h);

  // 2. Apply physical backscatter inversion + neutral veil target blending
  // Wavelength attenuation exponent: red scatters/attenuates faster than green/blue
  const redCastFactor = Math.max(0, Math.max(globalG, globalB) - globalR);
  const redExp = settings.colorRecover ? 1.0 + Math.min(0.35, redCastFactor * 0.8) : 1.0;

  // Target residual ambient luminance after backscatter subtraction keeps shadows from crushing
  const neutralVeil = (veilR + veilG + veilB) / 3;
  const targetVR = settings.colorRecover ? veilR * 0.45 + neutralVeil * 0.55 : veilR;
  const targetVG = settings.colorRecover ? veilG * 0.55 + neutralVeil * 0.45 : veilG;
  const targetVB = settings.colorRecover ? veilB * 0.55 + neutralVeil * 0.45 : veilB;

  const dehazeBlend = dehazeStrength;
  let postRMean = 0;
  let postGMean = 0;
  let postBMean = 0;

  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    const t = tFull[i];
    const tR = Math.max(0.34, Math.pow(t, redExp));
    const r0 = rgb[idx];
    const g0 = rgb[idx + 1];
    const b0 = rgb[idx + 2];

    // J_c = (I_c - B_c * (1 - t_c)) / t_c with soft shadow floor to avoid clipping dark shadows
    const jR = Math.max(r0 * 0.35, (r0 - veilR * (1 - tR)) / tR + (targetVR - veilR) * (1 - tR) * 0.65);
    const jG = Math.max(g0 * 0.35, (g0 - veilG * (1 - t)) / t + (targetVG - veilG) * (1 - t) * 0.65);
    const jB = Math.max(b0 * 0.35, (b0 - veilB * (1 - t)) / t + (targetVB - veilB) * (1 - t) * 0.65);

    const r = clamp01(r0 + dehazeBlend * (jR - r0));
    const g = clamp01(g0 + dehazeBlend * (jG - g0));
    const b = clamp01(b0 + dehazeBlend * (jB - b0));
    rgb[idx] = r;
    rgb[idx + 1] = g;
    rgb[idx + 2] = b;
    postRMean += r;
    postGMean += g;
    postBMean += b;
  }

  if (!settings.colorRecover) {
    return;
  }

  postRMean /= n;
  postGMean /= n;
  postBMean /= n;

  // 3. Calibrated Ancuti red (and severe-green blue) compensation for deep water attenuation
  const domMean = Math.max(postGMean, postBMean);
  const redDeficit = Math.max(0, domMean - postRMean);
  const blueDeficit = Math.max(0, postGMean - postBMean);
  const redSlider = Math.max(0, Math.min(1.35, (settings.redBoost - 0.85) / 0.35));
  const hasRedCast = redDeficit > 0.015;
  const hasGreenDominance = blueDeficit > 0.04;

  let wbR = 0;
  let wbG = 0;
  let wbB = 0;
  let wbCount = 0;

  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    let r = rgb[idx];
    const g = rgb[idx + 1];
    let b = rgb[idx + 2];

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // Suppress chroma/red boosting in near-black pixels to avoid amplifying dark sensor chroma noise
    const shadowGate = lum < 0.07 ? lum / 0.07 : 1.0;

    if (hasRedCast && redSlider > 0) {
      const refC = 0.62 * g + 0.38 * b;
      const oneMinusR = Math.max(0, 1 - r);
      const midWeight = lum > 0.78 ? Math.max(0.15, (1 - lum) / 0.22) : 1.0;
      r = clamp01(
        r + 0.82 * redSlider * redDeficit * oneMinusR * Math.sqrt(oneMinusR) * refC * midWeight * shadowGate,
      );
    }

    if (hasGreenDominance) {
      const oneMinusB = Math.max(0, 1 - b);
      b = clamp01(b + 0.35 * blueDeficit * oneMinusB * oneMinusB * g * shadowGate);
    }

    rgb[idx] = r;
    rgb[idx + 2] = b;

    if (Math.max(r, g, b) < 0.86 && Math.min(r, g, b) > 0.04) {
      wbR += r;
      wbG += g;
      wbB += b;
      wbCount++;
    }
  }

  // 4. Unified highlight-safe Gray-World white balance (fades ALL channels uniformly toward 1.0 in highlights)
  if (wbCount > 50) {
    wbR /= wbCount;
    wbG /= wbCount;
    wbB /= wbCount;
    const targetGray = (wbR + wbG + wbB) / 3;
    const wbStrength = preset.wbStrength * Math.min(1.25, Math.max(0.55, redSlider));
    const gainR = 1 + wbStrength * (Math.min(1.45, Math.max(0.85, targetGray / Math.max(0.05, wbR))) - 1);
    const gainG = 1 + wbStrength * (Math.min(1.18, Math.max(0.78, targetGray / Math.max(0.05, wbG))) - 1);
    const gainB = 1 + wbStrength * (Math.min(1.24, Math.max(0.78, targetGray / Math.max(0.05, wbB))) - 1);

    for (let i = 0; i < n; i++) {
      const idx = i * 3;
      const r0 = rgb[idx];
      const g0 = rgb[idx + 1];
      const b0 = rgb[idx + 2];
      const lum = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
      // Fade ALL 3 gains uniformly toward 1.0 in highlights and deep shadows
      const hiFade = lum > 0.74 ? Math.max(0.18, (1 - lum) / 0.26) : 1.0;
      const loFade = lum < 0.06 ? 0.35 + 0.65 * (lum / 0.06) : 1.0;
      const fade = hiFade * loFade;
      const effR = 1 + (gainR - 1) * fade;
      const effG = 1 + (gainG - 1) * fade;
      const effB = 1 + (gainB - 1) * fade;

      let r = r0 * effR * settings.brightness;
      let g = g0 * effG * settings.brightness;
      let b = b0 * effB * settings.brightness;
      if (r > 0.84) r = 0.84 + 0.155 * Math.tanh((r - 0.84) / 0.22);
      if (g > 0.84) g = 0.84 + 0.155 * Math.tanh((g - 0.84) / 0.22);
      if (b > 0.84) b = 0.84 + 0.155 * Math.tanh((b - 0.84) / 0.22);
      rgb[idx] = clamp01(r);
      rgb[idx + 1] = clamp01(g);
      rgb[idx + 2] = clamp01(b);
    }
  }
}

/**
 * 2D bilinear-interpolated CLAHE on luminance with fast LUT mapping.
 */
function applyCLAHE(lum, w, h, gridX = 8, gridY = 8, clipFactor = 2.0) {
  const n = w * h;
  const bins = 256;
  const gxCount = Math.max(1, Math.min(gridX, Math.floor(w / 8) || 1));
  const gyCount = Math.max(1, Math.min(gridY, Math.floor(h / 8) || 1));
  const tileW = w / gxCount;
  const tileH = h / gyCount;
  const luts = new Array(gyCount * gxCount);

  for (let ty = 0; ty < gyCount; ty++) {
    const y0 = Math.floor(ty * tileH);
    const y1 = ty === gyCount - 1 ? h : Math.floor((ty + 1) * tileH);
    for (let tx = 0; tx < gxCount; tx++) {
      const x0 = Math.floor(tx * tileW);
      const x1 = tx === gxCount - 1 ? w : Math.floor((tx + 1) * tileW);
      const hist = new Float32Array(bins);
      let tileCount = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * w;
        for (let x = x0; x < x1; x++) {
          let b = (lum[row + x] * 255 + 0.5) | 0;
          if (b < 0) b = 0;
          else if (b > 255) b = 255;
          hist[b]++;
          tileCount++;
        }
      }
      const clipLimit = Math.max(1, (clipFactor * tileCount) / bins);
      let excess = 0;
      for (let i = 0; i < bins; i++) {
        if (hist[i] > clipLimit) {
          excess += hist[i] - clipLimit;
          hist[i] = clipLimit;
        }
      }
      const redist = excess / bins;
      const lut = new Float32Array(bins);
      let cdf = 0;
      const invTotal = 1 / Math.max(1, tileCount);
      for (let i = 0; i < bins; i++) {
        cdf += hist[i] + redist;
        const val = cdf * invTotal;
        lut[i] = val > 1 ? 1 : val;
      }
      luts[ty * gxCount + tx] = lut;
    }
  }

  const out = new Float32Array(n);
  const invTileW = 1 / tileW;
  const invTileH = 1 / tileH;
  for (let y = 0; y < h; y++) {
    const gy = (y + 0.5) * invTileH - 0.5;
    let ty0 = Math.floor(gy);
    if (ty0 < 0) ty0 = 0;
    else if (ty0 >= gyCount) ty0 = gyCount - 1;
    const ty1 = ty0 + 1 < gyCount ? ty0 + 1 : ty0;
    const fy = gy <= 0 ? 0 : gy >= gyCount - 1 ? 0 : gy - ty0;
    const fy1 = 1 - fy;
    const row = y * w;
    const rowLut0 = ty0 * gxCount;
    const rowLut1 = ty1 * gxCount;

    for (let x = 0; x < w; x++) {
      const gx = (x + 0.5) * invTileW - 0.5;
      let tx0 = Math.floor(gx);
      if (tx0 < 0) tx0 = 0;
      else if (tx0 >= gxCount) tx0 = gxCount - 1;
      const tx1 = tx0 + 1 < gxCount ? tx0 + 1 : tx0;
      const fx = gx <= 0 ? 0 : gx >= gxCount - 1 ? 0 : gx - tx0;

      let bin = (lum[row + x] * 255 + 0.5) | 0;
      if (bin < 0) bin = 0;
      else if (bin > 255) bin = 255;

      const v00 = luts[rowLut0 + tx0][bin];
      const v10 = luts[rowLut0 + tx1][bin];
      const v01 = luts[rowLut1 + tx0][bin];
      const v11 = luts[rowLut1 + tx1][bin];
      const top = v00 * (1 - fx) + v10 * fx;
      const bot = v01 * (1 - fx) + v11 * fx;
      out[row + x] = top * fy1 + bot * fy;
    }
  }
  return out;
}

function applyAdaptiveContrastAndSaturation(rgb, lumIn, w, h, n, settings, preset) {
  let meanLum = 0;
  for (let i = 0; i < n; i++) meanLum += lumIn[i];
  meanLum /= Math.max(1, n);

  // Adaptive exposure lift for underexposed deep-water imagery (preserves highlights & avoids shadow noise blowup)
  const lowLightLift =
    settings.contrastBoost && meanLum < 0.26
      ? Math.min(0.24, (0.26 - meanLum) * 0.95)
      : 0;

  const claheLum = settings.contrastBoost
    ? applyCLAHE(lumIn, w, h, 8, 8, preset.claheClip)
    : lumIn;
  const claheBlend = settings.contrastBoost ? preset.claheBlend : 0;
  const satScale = settings.colorRecover
    ? 1 + 0.45 * (settings.saturation - 1)
    : 1.0;

  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    const lIn = lumIn[i];
    const hiDamp = lIn > 0.78 ? Math.max(0.1, (1.0 - lIn) / 0.22) : 1.0;
    let lOut = lIn + claheBlend * hiDamp * (claheLum[i] - lIn);
    if (lowLightLift > 0 && lOut > 0.01) {
      lOut = clamp01(lOut + lowLightLift * Math.sqrt(lOut) * (1 - lOut));
    } else if (settings.contrastBoost) {
      lOut = Math.min(1, lOut + 0.02 * (1 - lOut) * (1 - lOut));
    }
    const ratio = lIn > 0.004 ? lOut / lIn : 1;
    // Softly damp saturation in very dark shadows and bright highlights
    const satGate =
      (lOut > 0.8 ? Math.max(0.2, (1 - lOut) / 0.2) : 1.0) *
      (lOut < 0.08 ? 0.5 + 0.5 * (lOut / 0.08) : 1.0);
    const effSat = 1 + (satScale - 1) * satGate;
    rgb[idx] = clamp01(lOut + effSat * (rgb[idx] * ratio - lOut));
    rgb[idx + 1] = clamp01(lOut + effSat * (rgb[idx + 1] * ratio - lOut));
    rgb[idx + 2] = clamp01(lOut + effSat * (rgb[idx + 2] * ratio - lOut));
  }
}

/**
 * Compute noise-floor-aware detail mask and 3x3 local [min, max] bounds for anti-ringing clamping.
 */
function analyzeLocalStructure(lum, w, h, noiseEst, pool) {
  const n = w * h;
  const mask = new Float32Array(n);
  const localMin = new Float32Array(n);
  const localMax = new Float32Array(n);

  // Noise-adaptive gradient threshold: higher noise raises floor so grain isn't sharpened
  const noiseFloor = Math.max(0.0025, Math.min(0.032, (noiseEst / 255) * 4.2));
  const gradBuf = pool.a;

  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y + 1 < h ? y + 1 : h - 1;
    const row = y * w;
    const rM = ym * w;
    const rP = yp * w;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < w ? x + 1 : w - 1;

      const c = lum[row + x];
      const l = lum[row + xm];
      const r = lum[row + xp];
      const u = lum[rM + x];
      const d = lum[rP + x];
      const ul = lum[rM + xm];
      const ur = lum[rM + xp];
      const dl = lum[rP + xm];
      const dr = lum[rP + xp];

      const gx = r - l;
      const gy = d - u;
      gradBuf[row + x] = Math.sqrt(gx * gx + gy * gy) * 0.5;

      let mn = c;
      let mx = c;
      if (l < mn) mn = l; else if (l > mx) mx = l;
      if (r < mn) mn = r; else if (r > mx) mx = r;
      if (u < mn) mn = u; else if (u > mx) mx = u;
      if (d < mn) mn = d; else if (d > mx) mx = d;
      if (ul < mn) mn = ul; else if (ul > mx) mx = ul;
      if (ur < mn) mn = ur; else if (ur > mx) mx = ur;
      if (dl < mn) mn = dl; else if (dl > mx) mx = dl;
      if (dr < mn) mn = dr; else if (dr > mx) mx = dr;
      localMin[row + x] = mn;
      localMax[row + x] = mx;
    }
  }

  // Smooth gradient slightly so texture patches receive consistent weight while isolated grain specks are damped
  const smoothGrad = gaussianBlurSeparable(gradBuf, w, h, 1.3, pool.tmp, pool.b);
  const flatFloor = noiseEst > 2.0 ? 0.05 : 0.14;
  for (let i = 0; i < n; i++) {
    const g = smoothGrad[i];
    const s = g / (g + noiseFloor);
    mask[i] = flatFloor + (1 - flatFloor) * s * s;
  }
  return { mask, localMin, localMax };
}

/**
 * Fast, halo-free Gaussian Richardson-Lucy deconvolution + soft-cored, anti-ringing clarity enhancement.
 */
function applyDeblurAndSharpen(rgb, lumIn, w, h, n, structure, beforeSharpness, postNoise, settings, pool) {
  const { mask, localMin, localMax } = structure;
  const sigmaScale = Math.max(0.45, Math.min(1.6, settings.sharpenSigma / 1.05));

  // Edge-preserving Fast Guided denoise in flat noisy regions after contrast boost (suppresses amplified water grain)
  const f = new Float32Array(n);
  if (postNoise > 1.45) {
    const eps = Math.min(0.015, Math.max(0.002, (postNoise / 255) * 0.14));
    const guidedLum = fastGuidedFilter(lumIn, lumIn, w, h, 4, eps, 2);
    const denoiseAmt = Math.min(0.88, Math.max(0.25, (postNoise - 1.2) / 3.8));
    for (let i = 0; i < n; i++) {
      const flat = (1 - mask[i]) * denoiseAmt;
      const v = lumIn[i] * (1 - flat) + guidedLum[i] * flat;
      f[i] = v < 0.008 ? 0.008 : v;
    }
  } else {
    for (let i = 0; i < n; i++) {
      f[i] = lumIn[i] < 0.008 ? 0.008 : lumIn[i];
    }
  }

  const isSeverelyBlurred = beforeSharpness < 2.8;
  const isModeratelySoft = beforeSharpness >= 2.8 && beforeSharpness < 11.0;

  const psfSigma = (isSeverelyBlurred ? 1.35 : isModeratelySoft ? 1.12 : 0.82) * Math.min(1.25, sigmaScale);
  const iterations = isSeverelyBlurred ? 3 : isModeratelySoft ? 3 : 2;

  const u = new Float32Array(f);
  const ratio = new Float32Array(n);

  for (let it = 0; it < iterations; it++) {
    const blurred = gaussianBlurSeparable(u, w, h, psfSigma, pool.tmp, pool.b);
    for (let i = 0; i < n; i++) {
      const r = f[i] / (blurred[i] > 0.008 ? blurred[i] : 0.008);
      ratio[i] = r < 0.74 ? 0.74 : r > 1.35 ? 1.35 : r;
    }
    const backproj = gaussianBlurSeparable(ratio, w, h, psfSigma, pool.tmp, pool.b);
    for (let i = 0; i < n; i++) {
      const diff = backproj[i] - 1.0;
      const hiProtect = f[i] > 0.84 ? Math.max(0.1, (1.0 - f[i]) / 0.16) : 1.0;
      const next = u[i] * (1.0 + diff * mask[i] * hiProtect);
      u[i] = next < 0.004 ? 0.004 : next > 1.0 ? 1.0 : next;
    }
  }

  // Multi-scale Gaussian DoG edge recovery with noise coring + neighborhood deringing clamp
  const blurFine = new Float32Array(gaussianBlurSeparable(u, w, h, 1.05, pool.tmp, pool.b));
  const blurMed = gaussianBlurSeparable(u, w, h, 2.35, pool.tmp, pool.b);

  const fineGain = (isSeverelyBlurred ? 0.60 : isModeratelySoft ? 0.70 : 0.54) * Math.min(1.2, sigmaScale);
  const medGain = (isSeverelyBlurred ? 0.68 : isModeratelySoft ? 0.48 : 0.26) * Math.min(1.2, sigmaScale);
  const baseOvershoot = (isSeverelyBlurred ? 0.04 : 0.05) * Math.min(1.2, sigmaScale);
  // Soft coring prevents amplifying sub-threshold sensor grain & floating backscatter noise
  const coring = Math.max(0.001, Math.min(0.015, (postNoise / 255) * 0.9));

  const lumFinal = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const rawFine = u[i] - blurFine[i];
    const absFine = rawFine < 0 ? -rawFine : rawFine;
    const dFine = absFine > coring ? (rawFine > 0 ? rawFine - coring : rawFine + coring) : 0;
    const dMed = blurFine[i] - blurMed[i];
    const boost = mask[i] * (fineGain * dFine + medGain * dMed);
    const unclamped = u[i] + boost;

    const margin = baseOvershoot * mask[i];
    const lo = Math.max(0, localMin[i] - margin);
    const hi = Math.min(1, localMax[i] + margin);
    lumFinal[i] = unclamped < lo ? lo : unclamped > hi ? hi : unclamped;
  }

  applyLuminanceRatioToRgb(rgb, lumIn, lumFinal, n, 0.55, 1.6);
}

/**
 * Decode an image file to normalized [0,1] sRGB float array and metadata using Sharp.
 */
async function loadNormalizedRgb(filePath) {
  const meta = await sharp(filePath).metadata();
  const { data, info } = await sharp(filePath)
    .rotate()
    .toColorspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rgb = new Float32Array(data.length);
  const inv255 = 1 / 255;
  for (let i = 0; i < data.length; i++) rgb[i] = data[i] * inv255;

  return {
    rgb,
    width: info.width,
    height: info.height,
    format: meta.format || null,
    channels: meta.channels || null,
    isOpaque: Boolean(!meta.hasAlpha),
  };
}

function applyGuidedChromaDenoise(rgb, lum, w, h, n, noiseEstimate) {
  const cb = new Float32Array(n);
  const cr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    const y = lum[i];
    cb[i] = rgb[idx + 2] - y;
    cr[i] = rgb[idx] - y;
  }

  const sub = w >= 128 && h >= 128 ? 2 : 1;
  const eps = Math.min(0.012, Math.max(0.002, (noiseEstimate / 255) * 0.18));
  const cbClean = fastGuidedFilter(lum, cb, w, h, 4, eps, sub);
  const crClean = fastGuidedFilter(lum, cr, w, h, 4, eps, sub);
  const blend = Math.min(0.85, Math.max(0.3, (noiseEstimate - 2.0) / 5.5));

  for (let i = 0; i < n; i++) {
    const idx = i * 3;
    const y = lum[i];
    const nextCb = cb[i] * (1 - blend) + cbClean[i] * blend;
    const nextCr = cr[i] * (1 - blend) + crClean[i] * blend;
    const r = clamp01(y + nextCr);
    const b = clamp01(y + nextCb);
    const g = clamp01((y - 0.299 * r - 0.114 * b) / 0.587);
    rgb[idx] = r;
    rgb[idx + 1] = g;
    rgb[idx + 2] = b;
  }
}

/**
 * Inspect image metadata/statistics and run the multi-stage underwater enhancement pipeline.
 * Always reads from inputPath without mutating it and writes a separate image to outputPath.
 */
export async function enhanceImageFile({ inputPath, outputPath, settings }) {
  const startedAt = Date.now();
  const decoded = await loadNormalizedRgb(inputPath);
  const { rgb, width, height, format, channels, isOpaque } = decoded;
  const beforeStats = computeImageMetrics(rgb, width, height, isOpaque);

  if (!settings.enhance) {
    return {
      enhanced: false,
      width,
      height,
      metrics: {
        format,
        channels,
        before: beforeStats,
        after: null,
        contrastDelta: 0,
        localContrastDelta: 0,
        sharpnessDelta: 0,
        redBalanceDelta: 0,
        colorCastDelta: 0,
        noiseDelta: 0,
        pipelineStages: [],
        recoverabilityNote: null,
        processingMs: Date.now() - startedAt,
        preset: settings.preset,
      },
    };
  }

  const preset = ENHANCEMENT_PRESETS[settings.preset] || ENHANCEMENT_PRESETS.balanced;
  const n = width * height;
  const pool = {
    a: new Float32Array(n),
    b: new Float32Array(n),
    tmp: new Float32Array(n),
    col: new Float32Array(width),
  };
  const pipelineStages = [];

  // Stage 1: Noise-gated Fast Guided pre-denoise (only applied when source image actually has grain/noise)
  const lum0 = new Float32Array(n);
  extractLuminance(rgb, lum0, n);
  if (beforeStats.noiseEstimate > 1.35) {
    const epsPre = Math.min(0.012, Math.max(0.003, (beforeStats.noiseEstimate / 255) * 0.15));
    const lumGuided = fastGuidedFilter(lum0, lum0, width, height, 4, epsPre, 2);
    const preBlend = Math.min(0.75, Math.max(0.18, (beforeStats.noiseEstimate - 1.35) / 5.0));
    const lumDenoised = pool.a;
    for (let i = 0; i < n; i++) {
      lumDenoised[i] = lum0[i] * (1 - preBlend) + lumGuided[i] * preBlend;
    }
    applyLuminanceRatioToRgb(rgb, lum0, lumDenoised, n, 0.5, 1.5);
    if (beforeStats.noiseEstimate > 2.2) {
      applyGuidedChromaDenoise(rgb, lumDenoised, width, height, n, beforeStats.noiseEstimate);
    }
    pipelineStages.push("fast_guided_pre_denoise");
  }

  // Stage 2: UDCP backscatter dehazing, Ancuti red-channel recovery, and highlight-safe color balance
  if (settings.colorRecover || settings.contrastBoost) {
    applyUnderwaterDehazeAndColorCorrection(rgb, width, height, n, settings, preset, pool);
    pipelineStages.push(
      settings.colorRecover
        ? "udcp_dehaze_and_color_recovery"
        : "neutral_backscatter_dehaze",
    );
  }

  // Stage 3: Adaptive 2D Bilinear CLAHE luminance contrast & highlight-safe saturation
  const lumPostColor = new Float32Array(n);
  extractLuminance(rgb, lumPostColor, n);
  if (settings.contrastBoost || settings.colorRecover) {
    applyAdaptiveContrastAndSaturation(rgb, lumPostColor, width, height, n, settings, preset);
    if (settings.contrastBoost) {
      pipelineStages.push("clahe_adaptive_contrast");
    }
  }

  // Stage 4 & 5: Local structure analysis + noise-gated smoothing + anti-ringing Gaussian RL deblurring
  if (settings.sharpen) {
    const lumPreSharpen = new Float32Array(n);
    extractLuminance(rgb, lumPreSharpen, n);
    // Estimate post-contrast noise quickly to gate flat-water smoothing
    let lapAbsSum = 0;
    let cnt = 0;
    for (let y = 1; y < height - 1; y += 2) {
      const row = y * width;
      for (let x = 1; x < width - 1; x += 2) {
        const lap =
          lumPreSharpen[row - width + x - 1] -
          2 * lumPreSharpen[row - width + x] +
          lumPreSharpen[row - width + x + 1] -
          2 * lumPreSharpen[row + x - 1] +
          4 * lumPreSharpen[row + x] -
          2 * lumPreSharpen[row + x + 1] +
          lumPreSharpen[row + width + x - 1] -
          2 * lumPreSharpen[row + width + x] +
          lumPreSharpen[row + width + x + 1];
        lapAbsSum += Math.abs(lap) * 255;
        cnt++;
      }
    }
    const postNoise = cnt > 0 ? ((lapAbsSum / cnt) * Math.sqrt(Math.PI / 2)) / 6 : 0;

    const structure = analyzeLocalStructure(lumPreSharpen, width, height, postNoise, pool);
    if (postNoise > 1.8) {
      pipelineStages.push("noise_gated_flat_control");
    }
    applyDeblurAndSharpen(
      rgb,
      lumPreSharpen,
      width,
      height,
      n,
      structure,
      beforeStats.edgeSharpness,
      postNoise,
      settings,
      pool,
    );
    pipelineStages.push("gaussian_rl_deblur_and_deringed_clarity");
  }

  const outBuf = Buffer.allocUnsafe(n * 3);
  for (let i = 0; i < n * 3; i++) {
    const v = (rgb[i] * 255 + 0.5) | 0;
    outBuf[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  await sharp(outBuf, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 94, chromaSubsampling: "4:4:4" })
    .toFile(outputPath);

  // Measure 'after' metrics directly from the saved output file on disk
  const [afterDecoded, outStat] = await Promise.all([
    loadNormalizedRgb(outputPath),
    fs.stat(outputPath),
  ]);
  const afterStats = computeImageMetrics(
    afterDecoded.rgb,
    afterDecoded.width,
    afterDecoded.height,
    afterDecoded.isOpaque,
  );

  const recoverabilityNote =
    beforeStats.edgeSharpness < 2.8 && settings.sharpen
      ? `Original upload exhibits severe optical/defocus blur (edge gradient ${beforeStats.edgeSharpness}); anti-ringing deconvolution refined macro contours (+${Number((afterStats.edgeSharpness - beforeStats.edgeSharpness).toFixed(2))} gradient), while fine textures lost below the optical floor cannot be physically reconstructed without artificial synthesis.`
      : null;

  return {
    enhanced: true,
    width,
    height,
    enhancedFileSize: outStat.size,
    metrics: {
      format,
      channels,
      before: beforeStats,
      after: afterStats,
      contrastDelta: Number((afterStats.contrastScore - beforeStats.contrastScore).toFixed(1)),
      localContrastDelta: Number((afterStats.localContrast - beforeStats.localContrast).toFixed(2)),
      sharpnessDelta: Number((afterStats.edgeSharpness - beforeStats.edgeSharpness).toFixed(2)),
      redBalanceDelta: Number((afterStats.redBalanceRatio - beforeStats.redBalanceRatio).toFixed(2)),
      colorCastDelta: Number((afterStats.colorCastIndex - beforeStats.colorCastIndex).toFixed(2)),
      noiseDelta: Number((afterStats.noiseEstimate - beforeStats.noiseEstimate).toFixed(2)),
      pipelineStages,
      recoverabilityNote,
      processingMs: Date.now() - startedAt,
      preset: settings.preset,
      enhancedFileSize: outStat.size,
    },
  };
}
