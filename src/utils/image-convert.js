import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
// On Android/Termux, @img/sharp-wasm32 often fails or is very slow; skip after first failure (or immediately on Android).
let sharpModulePromise = null;
let sharpAvailable = process.platform !== "android";

async function getSharp() {
  if (!sharpAvailable) return null;
  if (!sharpModulePromise) {
    sharpModulePromise = import("sharp").then((m) => m.default).catch(() => {
      sharpAvailable = false;
      return null;
    });
  }
  return sharpModulePromise;
}

async function runFfmpeg(args) {
  await execFileAsync("ffmpeg", ["-y", ...args], { timeout: 45_000, maxBuffer: 10 * 1024 * 1024 });
}

/** Parses width/height from a WebP, PNG, or JPEG file header, falling back to sharp or canvas. */
export async function readImageDimensions(filePath) {
  const sharp = await getSharp();
  if (sharp) {
    try {
      const m = await sharp(filePath, { animated: true }).metadata();
      if (m?.width && (m?.pageHeight || m?.height)) {
        return { width: m.width, height: m.pageHeight || m.height };
      }
    } catch {
      sharpAvailable = false;
    }
  }

  try {
    const buf = await fs.readFile(filePath);
    if (buf.length >= 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
      const chunk = buf.toString("ascii", 12, 16);
      if (chunk === "VP8X" && buf.length >= 30) {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { width: w, height: h };
      }
      if (chunk === "VP8 " && buf.length >= 30) {
        return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      }
      if (chunk === "VP8L" && buf.length >= 25) {
        const bits = buf.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
  } catch {}

  try {
    const { loadImage } = await import("canvas");
    const img = await loadImage(filePath);
    return { width: img.width || 512, height: img.height || 512 };
  } catch {}

  return { width: 512, height: 512 };
}

async function roundCornersWithCanvas(inputPath, tempPngPath, percent) {
  const { createCanvas, loadImage } = await import("canvas");
  const img = await loadImage(inputPath);
  const scale = Math.min(1, 512 / Math.max(img.width || 512, img.height || 512));
  const w = Math.max(1, Math.round((img.width || 512) * scale));
  const h = Math.max(1, Math.round((img.height || 512) * scale));
  const r = Math.round((Math.min(w, h) * percent) / 100);
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext("2d");
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(w, 0, w, h, r);
  ctx.arcTo(w, h, 0, h, r);
  ctx.arcTo(0, h, 0, 0, r);
  ctx.arcTo(0, 0, w, 0, r);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(img, 0, 0, w, h);
  await fs.writeFile(tempPngPath, canvas.toBuffer("image/png"));
}

/** Converts an image or animated GIF to a 512px WebP sticker, with ffmpeg/canvas fallback when sharp fails (e.g. Termux wasm32). */
export async function convertImageToStickerWebp(inputPath, outputPath, { animated = false, roundPercent = 0, maxSize = 512, quality = 70 } = {}) {
  const sharp = await getSharp();
  if (sharp) {
    try {
      if (animated) {
        await sharp(inputPath, { animated: true })
          .resize(maxSize, maxSize, { fit: "inside", withoutEnlargement: true })
          .webp({ quality })
          .toFile(outputPath);
        return;
      }
      if (roundPercent > 0) {
        const image = sharp(inputPath).rotate().resize(maxSize, maxSize, { fit: "inside", withoutEnlargement: true });
        const { width, height } = await image.clone().png().toBuffer({ resolveWithObject: true }).then((r) => r.info);
        const radius = Math.round((Math.min(width, height) * roundPercent) / 100);
        const mask = Buffer.from(`<svg width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}" ry="${radius}"/></svg>`);
        await image.composite([{ input: mask, blend: "dest-in" }]).webp({ quality }).toFile(outputPath);
        return;
      }
      await sharp(inputPath).rotate().resize(maxSize, maxSize, { fit: "inside", withoutEnlargement: true }).webp({ quality }).toFile(outputPath);
      return;
    } catch {
      sharpAvailable = false;
    }
  }

  let src = inputPath;
  let tempPng = null;
  try {
    if (!animated && roundPercent > 0) {
      tempPng = `${outputPath}.round.png`;
      await roundCornersWithCanvas(inputPath, tempPng, roundPercent);
      src = tempPng;
    }
    const vf = `scale=${maxSize}:${maxSize}:force_original_aspect_ratio=decrease`;
    // compression_level 0 is 3-5x faster on mobile ARM CPUs.
    const args = ["-i", src, "-vf", vf, "-c:v", "libwebp", "-lossless", "0", "-compression_level", "0", "-q:v", String(quality)];
    if (animated) args.push("-loop", "0");
    args.push(outputPath);
    await runFfmpeg(args);
  } finally {
    if (tempPng) await fs.unlink(tempPng).catch(() => {});
  }
}

/** Sharpens and upscales an image, falling back to ffmpeg unsharp when sharp fails. */
export async function sharpenImageToJpeg(inputPath, outputPath) {
  const sharp = await getSharp();
  if (sharp) {
    try {
      const meta = await sharp(inputPath).metadata();
      const targetW = Math.min(2400, Math.round((meta.width || 800) * 1.8));
      await sharp(inputPath)
        .rotate()
        .resize({ width: targetW, kernel: sharp.kernel.lanczos3 })
        .normalize()
        .sharpen({ sigma: 1.4, m1: 1.2, m2: 2.5 })
        .modulate({ saturation: 1.08 })
        .jpeg({ quality: 92 })
        .toFile(outputPath);
      return;
    } catch {
      sharpAvailable = false;
    }
  }
  await runFfmpeg([
    "-i", inputPath,
    "-vf", "scale='min(2400,iw*1.8)':-2:flags=lanczos,unsharp=5:5:1.4:5:5:0.0,eq=saturation=1.08",
    "-q:v", "2",
    outputPath,
  ]);
}

/** Renders a VietQR SVG/PNG buffer onto a white-padded PNG file, falling back to canvas when sharp fails. */
export async function renderQrWithQuietZone(buffer, outputPath) {
  const sharp = await getSharp();
  if (sharp) {
    try {
      await sharp(buffer, { density: 150 })
        .resize({ width: 900, withoutEnlargement: true })
        .flatten({ background: "#ffffff" })
        .extend({ top: 60, bottom: 60, left: 60, right: 60, background: "#ffffff" })
        .png()
        .toFile(outputPath);
      return;
    } catch {
      sharpAvailable = false;
    }
  }
  const { createCanvas, loadImage } = await import("canvas");
  const img = await loadImage(buffer);
  const size = Math.min(900, Math.max(img.width || 600, 600));
  const aspect = img.width && img.height ? img.height / img.width : 1;
  const drawW = size;
  const drawH = Math.round(size * aspect);
  const pad = 60;
  const canvas = createCanvas(drawW + pad * 2, drawH + pad * 2);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, pad, pad, drawW, drawH);
  await fs.writeFile(outputPath, canvas.toBuffer("image/png"));
}

/** Reads raw RGBA pixel buffer + dimensions from an image file, falling back to canvas when sharp fails. */
export async function readRawRgbaPixels(filePath) {
  const sharp = await getSharp();
  if (sharp) {
    try {
      const { data, info } = await sharp(filePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      return { data, width: info.width, height: info.height };
    } catch {
      sharpAvailable = false;
    }
  }
  const { createCanvas, loadImage } = await import("canvas");
  const img = await loadImage(filePath);
  const width = img.width || 1;
  const height = img.height || 1;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  return { data: Buffer.from(imgData.data.buffer), width, height };
}
