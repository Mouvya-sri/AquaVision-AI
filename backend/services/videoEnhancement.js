import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

/** Enhance underwater video with FFmpeg filters while preserving its audio stream. */
export async function enhanceVideoFile({ inputPath, outputPath, settings = {}, ffmpegPath = process.env.FFMPEG_PATH || "ffmpeg" }) {
  await fs.access(inputPath);
  const preset = settings.preset || "balanced";
  const profiles = {
    balanced: { contrast: 1.16, saturation: 1.18, red: 0.10, denoise: 1.2, sharp: 0.65 },
    deep_reef: { contrast: 1.22, saturation: 1.30, red: 0.18, denoise: 1.4, sharp: 0.75 },
    turbid_haze: { contrast: 1.28, saturation: 1.20, red: 0.14, denoise: 2.0, sharp: 0.85 },
    natural: { contrast: 1.08, saturation: 1.06, red: 0.03, denoise: 0.8, sharp: 0.45 },
  };
  const p = profiles[preset] || profiles.balanced;
  const filters = [
    `eq=contrast=${p.contrast}:saturation=${p.saturation}:brightness=0.015`,
    `colorbalance=rs=${p.red}:gs=0.015:bs=-0.025:pl=1`,
    `hqdn3d=${p.denoise}:${p.denoise}:6:6`,
    `unsharp=5:5:${p.sharp}:5:5:0.0`,
  ].join(",");
  const started = Date.now();
  try {
  await new Promise((resolve, reject) => {
    const args = ["-hide_banner", "-loglevel", "error", "-y", "-i", inputPath, "-vf", filters, "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", outputPath];
    const child = spawn(ffmpegPath, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-5000); });
    child.on("error", (error) => reject(new Error(error.code === "ENOENT" ? "FFmpeg is not installed or FFMPEG_PATH is not configured. Install FFmpeg and restart AquaSentinel to enable video enhancement." : `Could not start FFmpeg: ${error.message}`)));
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(`FFmpeg video enhancement failed: ${stderr || `exit code ${code}`}`)));
  });
  const stat = await fs.stat(outputPath);
  if (!stat.size) throw new Error("FFmpeg produced an empty enhanced video.");
  return { processingMs: Date.now() - started, outputBytes: stat.size, preset, filters };
  } catch (error) {
    await fs.rm(outputPath, { force: true }).catch(() => {});
    throw error;
  }
}
