import fs from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage } from "canvas";
import ffmpeg from "fluent-ffmpeg";
import sharp from "sharp";
import { safeDownload } from "../services/net-safe.js";
import { FONT, GOLD_A, GOLD_B, MUTED, TEXT, fit, roundRect } from "./card-canvas.js";
import { drawCornerBrackets, drawCyberGrid, drawDiamondDivider, drawGlowOrb, drawLuxuryBeams, drawVignette } from "./canvas-fx.js";
import { randomIDTemp } from "./format-util.js";
import { tempDir } from "./io-json.js";
import { deleteFile } from "./util.js";

function computeGridLayout(count) {
  const n = Math.max(1, count);
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  return { cols, rows };
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

async function createCellPlaceholderPng(width, height, title, subtitle = "") {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#14110f";
  ctx.fillRect(0, 0, width, height);

  if (title) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${Math.max(16, Math.round(width * 0.085))}px ${FONT}`;
    ctx.fillStyle = GOLD_A;
    ctx.fillText(fit(ctx, title, width - 24), width / 2, height / 2 - (subtitle ? 12 : 0));
  }
  if (subtitle) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `500 ${Math.max(12, Math.round(width * 0.055))}px ${FONT}`;
    ctx.fillStyle = MUTED;
    ctx.fillText(fit(ctx, subtitle, width - 24), width / 2, height / 2 + 16);
  }

  const outPath = path.join(tempDir, `vt_cell_${randomIDTemp()}.png`);
  await fs.writeFile(outPath, canvas.toBuffer("image/png"));
  return outPath;
}

async function createGridOverlayPng(templates, { cols, rows, cellW, cellH }) {
  const totalW = cols * cellW;
  const totalH = rows * cellH;
  const canvas = createCanvas(totalW, totalH);
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, totalW, totalH);

  for (let i = 0; i < templates.length; i++) {
    const t = templates[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = col * cellW;
    const y = row * cellH;

    ctx.strokeStyle = "rgba(246, 216, 150, 0.45)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, cellW - 2, cellH - 2);

    const badgeText = `Mẫu ${t.index}`;
    ctx.font = `700 ${Math.max(14, Math.round(cellW * 0.08))}px ${FONT}`;
    const textW = ctx.measureText(badgeText).width;
    const badgeW = Math.min(cellW - 16, textW + 20);
    const badgeH = Math.max(24, Math.round(cellW * 0.12));

    roundRect(ctx, x + 8, y + 8, badgeW, badgeH, 8);
    ctx.fillStyle = "rgba(15, 12, 10, 0.82)";
    ctx.fill();
    ctx.strokeStyle = "rgba(246, 216, 150, 0.78)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = GOLD_A;
    ctx.fillText(badgeText, x + 8 + badgeW / 2, y + 8 + badgeH / 2 + 1);
  }

  const outPath = path.join(tempDir, `vt_overlay_${randomIDTemp()}.png`);
  await fs.writeFile(outPath, canvas.toBuffer("image/png"));
  return outPath;
}

/**
 * Downloads saved template videos and stitches them into a single miniature-grid MP4 preview.
 * Returns `{ filePath, downloadedCount, totalCount }` or `null` if no video could be downloaded.
 */
export async function renderTemplateVideoGridPreview(
  templates = [],
  { downloadVideoFn = null, maxDurationSec = 8 } = {},
) {
  if (!Array.isArray(templates) || !templates.length) return null;
  await fs.mkdir(tempDir, { recursive: true });

  const tempFiles = [];
  const { cols, rows } = computeGridLayout(templates.length);
  const cellW = templates.length <= 4 ? 280 : templates.length <= 9 ? 220 : 180;
  const cellH = templates.length <= 4 ? 360 : templates.length <= 9 ? 280 : 230;
  const totalSlots = cols * rows;

  try {
    const downloaded = await runWithConcurrency(templates, 3, async (tpl, idx) => {
      const targetPath = path.join(tempDir, `vt_dl_${randomIDTemp()}_${idx}.mp4`);
      try {
        if (downloadVideoFn) {
          await downloadVideoFn(tpl, targetPath);
        } else if (/^https?:\/\//i.test(String(tpl?.url || ""))) {
          await safeDownload(tpl.url, targetPath, { maxBytes: 100 * 1024 * 1024, timeoutMs: 60_000 });
        } else if (tpl?.url) {
          await fs.copyFile(tpl.url, targetPath);
        } else {
          return null;
        }
        const stat = await fs.stat(targetPath).catch(() => null);
        if (!stat || stat.size <= 0) {
          await deleteFile(targetPath);
          return null;
        }
        tempFiles.push(targetPath);
        return targetPath;
      } catch {
        await deleteFile(targetPath);
        return null;
      }
    });

    const downloadedCount = downloaded.filter(Boolean).length;
    if (downloadedCount === 0) return null;

    const slotInputs = [];
    for (let i = 0; i < totalSlots; i++) {
      if (i < templates.length && downloaded[i]) {
        slotInputs.push({ path: downloaded[i], isImage: false });
      } else if (i < templates.length) {
        const ph = await createCellPlaceholderPng(cellW, cellH, `Mẫu ${templates[i].index}`, "Không tải được");
        tempFiles.push(ph);
        slotInputs.push({ path: ph, isImage: true });
      } else {
        const blank = await createCellPlaceholderPng(cellW, cellH, "", "");
        tempFiles.push(blank);
        slotInputs.push({ path: blank, isImage: true });
      }
    }

    const overlayPath = await createGridOverlayPng(templates, { cols, rows, cellW, cellH });
    tempFiles.push(overlayPath);

    const outPath = path.join(tempDir, `vt_grid_${randomIDTemp()}.mp4`);
    const cmd = ffmpeg();

    for (const slot of slotInputs) {
      cmd.input(slot.path);
      if (slot.isImage) {
        cmd.inputOptions(["-loop", "1", "-t", String(maxDurationSec)]);
      } else {
        cmd.inputOptions(["-t", String(maxDurationSec)]);
      }
    }

    const overlayIdx = slotInputs.length;
    cmd.input(overlayPath).inputOptions(["-loop", "1", "-t", String(maxDurationSec)]);

    const filters = [];
    const stackInputs = [];
    const layoutCoords = [];

    for (let i = 0; i < totalSlots; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const label = `v${i}`;
      filters.push(
        `[${i}:v]scale=${cellW}:${cellH}:force_original_aspect_ratio=decrease,pad=${cellW}:${cellH}:(ow-iw)/2:(oh-ih)/2:color=#111111,fps=24,format=yuv420p,setsar=1,tpad=stop_mode=clone:stop_duration=${maxDurationSec}[${label}]`,
      );
      stackInputs.push(`[${label}]`);
      layoutCoords.push(`${col * cellW}_${row * cellH}`);
    }

    if (totalSlots === 1) {
      filters.push(`[v0][${overlayIdx}:v]overlay=0:0:shortest=1[out]`);
    } else {
      filters.push(`${stackInputs.join("")}xstack=inputs=${totalSlots}:layout=${layoutCoords.join("|")}[grid]`);
      filters.push(`[grid][${overlayIdx}:v]overlay=0:0:shortest=1[out]`);
    }

    await new Promise((resolve, reject) => {
      cmd
        .complexFilter(filters)
        .outputOptions([
          "-map", "[out]",
          "-t", String(maxDurationSec),
          "-c:v", "libx264",
          "-preset", "veryfast",
          "-crf", "26",
          "-pix_fmt", "yuv420p",
          "-movflags", "+faststart",
          "-an",
        ])
        .on("end", resolve)
        .on("error", reject)
        .save(outPath);
    });

    return { filePath: outPath, downloadedCount, totalCount: templates.length };
  } finally {
    for (const f of tempFiles) {
      await deleteFile(f);
    }
  }
}

async function loadCharacterImageBuffer(entry, downloadImageFn) {
  if (downloadImageFn) {
    return downloadImageFn(entry);
  }
  const url = String(entry?.url || "").trim();
  if (!url) throw new Error("Thiếu đường dẫn ảnh.");
  if (!/^https?:\/\//i.test(url)) {
    return fs.readFile(url);
  }
  const tmpFile = path.join(tempDir, `vt_char_${randomIDTemp()}.img`);
  try {
    await safeDownload(url, tmpFile, { maxBytes: 25 * 1024 * 1024, timeoutMs: 30_000 });
    return await fs.readFile(tmpFile);
  } finally {
    await deleteFile(tmpFile);
  }
}

/**
 * Renders all created character images as miniature thumbnails in a single PNG collage.
 */
export async function renderCharacterListImage(characters = [], { downloadImageFn = null } = {}) {
  await fs.mkdir(tempDir, { recursive: true });
  const n = Math.max(1, characters.length);
  const { cols, rows } = computeGridLayout(n);
  const cellW = n <= 4 ? 320 : n <= 9 ? 250 : 210;
  const cellH = n <= 4 ? 380 : n <= 9 ? 300 : 250;
  const gap = 18;
  const padX = 36;
  const headerH = 136;
  const footerH = 44;

  const W = Math.max(520, padX * 2 + cols * cellW + (cols - 1) * gap);
  const H = headerH + rows * cellH + (rows - 1) * gap + footerH;

  const loadedImages = await runWithConcurrency(characters, 4, async (entry) => {
    try {
      const rawBuf = await loadCharacterImageBuffer(entry, downloadImageFn);
      const pngBuf = await sharp(rawBuf).png().toBuffer();
      return await loadImage(pngBuf);
    } catch {
      return null;
    }
  });

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#19130f");
  bg.addColorStop(1, "#070605");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  drawGlowOrb(ctx, W / 2, 0, Math.max(W, H) * 0.58, "rgba(246,216,150,0.20)");
  drawLuxuryBeams(ctx, W, H, "253,224,141", 10);
  drawCyberGrid(ctx, W, H, 46, "rgba(255,255,255,0.018)");
  drawVignette(ctx, W, H, 0.30);

  roundRect(ctx, 14, 14, W - 28, H - 28, 24);
  ctx.strokeStyle = "rgba(246,216,150,0.24)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  drawCornerBrackets(ctx, 18, 18, W - 36, H - 36, "rgba(246,216,150,0.72)", 18, 2.4);

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 34px ${FONT}`;
  const titleGrad = ctx.createLinearGradient(0, 32, 0, 82);
  titleGrad.addColorStop(0, GOLD_A);
  titleGrad.addColorStop(1, GOLD_B);
  ctx.fillStyle = titleGrad;
  ctx.fillText(`DANH SÁCH ẢNH ĐÃ TẠO (${characters.length})`, W / 2, 68);

  ctx.font = `600 18px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText("Phiên bản thu nhỏ các ảnh nhân vật bạn đã tạo video", W / 2, 98);
  drawDiamondDivider(ctx, W / 2, 114, W - 120, "rgba(246,216,150,0.45)");

  const gridW = cols * cellW + (cols - 1) * gap;
  const startX = Math.round((W - gridW) / 2);

  for (let i = 0; i < characters.length; i++) {
    const c = characters[i];
    const img = loadedImages[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = startX + col * (cellW + gap);
    const y = headerH + row * (cellH + gap);

    ctx.save();
    roundRect(ctx, x, y, cellW, cellH, 16);
    ctx.clip();

    ctx.fillStyle = "rgba(255,255,255,0.04)";
    ctx.fillRect(x, y, cellW, cellH);

    if (img) {
      const scale = Math.max(cellW / img.width, cellH / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      const drawX = x + (cellW - drawW) / 2;
      const drawY = y + (cellH - drawH) / 2;
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
    } else {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 20px ${FONT}`;
      ctx.fillStyle = TEXT;
      ctx.fillText(`Nhân vật #${c.index}`, x + cellW / 2, y + cellH / 2 - 12);
      ctx.font = `500 14px ${FONT}`;
      ctx.fillStyle = MUTED;
      ctx.fillText("Không tải được ảnh", x + cellW / 2, y + cellH / 2 + 14);
    }

    const barH = 44;
    const barGrad = ctx.createLinearGradient(0, y + cellH - barH - 12, 0, y + cellH);
    barGrad.addColorStop(0, "rgba(0,0,0,0)");
    barGrad.addColorStop(1, "rgba(10,8,6,0.88)");
    ctx.fillStyle = barGrad;
    ctx.fillRect(x, y + cellH - barH - 12, cellW, barH + 12);

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `700 17px ${FONT}`;
    ctx.fillStyle = GOLD_A;
    const label = c.templateIndex ? `#${c.index} • Mẫu ${c.templateIndex}` : `#${c.index}`;
    ctx.fillText(fit(ctx, label, cellW - 24), x + 12, y + cellH - 18);
    ctx.restore();

    roundRect(ctx, x, y, cellW, cellH, 16);
    ctx.strokeStyle = "rgba(246,216,150,0.55)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  const outPath = path.join(tempDir, `vt_chars_${randomIDTemp()}.png`);
  await fs.writeFile(outPath, canvas.toBuffer("image/png"));
  return outPath;
}
