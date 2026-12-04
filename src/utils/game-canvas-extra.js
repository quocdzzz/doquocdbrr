// Canvas primitives for the EXTRA game pack (mirrors the legacy game-canvas.js visual style).
// Legacy game-canvas.js only exports sendGameCanvas/FONT_*, so primitives are re-implemented here.
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createCanvas } from "canvas";
import { tempDir } from "./io-json.js";
import { randomIDTemp } from "./format-util.js";
import { deleteFile } from "./util.js";
import { sendLocalVideoViaZalo } from "../services/net-safe.js";
import { FONT_UI, FONT_MONO, sendGameCanvas } from "./game-canvas.js"; // also registers bundled fonts
import { buildSfxWav } from "./game-video-sfx.js";
import { drawCornerBrackets, drawCyberGrid, drawDiamondDivider, drawFireworkBurst, drawGlassBox, drawGlowOrb, drawGoldCoin3D, drawLuxuryBeams, drawRoyalStage, drawStarGlint, drawVignette, ensureGameArtLoaded } from "./canvas-fx.js";

let cachedFfmpegBin = null;
async function getFfmpegBin() {
  if (cachedFfmpegBin) return cachedFfmpegBin;
  const termuxFfmpeg = "/data/data/com.termux/files/usr/bin/ffmpeg";
  if (fsSync.existsSync(termuxFfmpeg)) {
    cachedFfmpegBin = termuxFfmpeg;
    return cachedFfmpegBin;
  }
  let bin = "ffmpeg";
  try {
    const mod = (await import("@ffmpeg-installer/ffmpeg")).default;
    if (mod?.path && path.isAbsolute(mod.path) && fsSync.existsSync(mod.path)) bin = mod.path;
  } catch {}
  cachedFfmpegBin = bin;
  return bin;
}

// Limit parallel ffmpeg encodes to protect 256MB-heap Android/Termux devices
let activeEncodes = 0;
const encodeQueue = [];
async function withEncodeSlot(fn) {
  if (activeEncodes >= 2) {
    await new Promise((resolve) => encodeQueue.push(resolve));
  }
  activeEncodes++;
  try {
    return await fn();
  } finally {
    activeEncodes--;
    const next = encodeQueue.shift();
    if (next) next();
  }
}

export { FONT_UI, FONT_MONO, sendGameCanvas, createCanvas };

export const PALETTE = {
  bgCard: "rgba(22, 24, 34, 0.92)",
  goldA: "#fde08d",
  goldB: "#c88a2b",
  cyan: "#22d3ee",
  emerald: "#2ecc71",
  crimson: "#ff5c6c",
  amber: "#f59e0b",
  violet: "#a78bfa",
  pink: "#f472b6",
  text: "#f8fafc",
  muted: "#94a3b8",
};

export const stripEmoji = (s) =>
  String(s ?? "")
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0E}\u{FE0F}\u{200D}\u{2B00}-\u{2BFF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

export function roundRect(c, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

export function fit(c, text, maxW) {
  let s = stripEmoji(text);
  while (s.length > 1 && c.measureText(s).width > maxW) s = s.slice(0, -2) + "…";
  return s;
}

export function wrapLines(c, text, maxW, maxLines = 3) {
  const words = stripEmoji(text).split(" ").filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (c.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    } else cur = test;
  }
  if (cur) lines.push(fit(c, cur, maxW));
  return lines.slice(0, maxLines);
}

export function drawBackdrop(c, W, H, topColor = "#3a0d18", botColor = "#090608", glowColor = "rgba(251,191,36,0.34)") {
  // Blend game's custom topColor with Royal Velvet Casino depth
  drawRoyalStage(c, W, H, {
    topColor,
    midColor: "#1b0b12",
    botColor,
    glowColor,
  });
}

export function drawPill(c, x, y, w, h, text, { bg = "rgba(255,255,255,0.08)", stroke = "rgba(255,255,255,0.18)", color = PALETTE.text, fontSize = 18, mono = false } = {}) {
  roundRect(c, x, y, w, h, h / 2);
  c.fillStyle = bg;
  c.fill();
  // Soft inner specular gleam across upper pill curve
  roundRect(c, x + 6, y + 2, Math.max(10, w - 12), Math.max(3, h * 0.34), h / 4);
  c.fillStyle = "rgba(255,255,255,0.07)";
  c.fill();
  if (stroke) {
    roundRect(c, x, y, w, h, h / 2);
    c.strokeStyle = stroke;
    c.lineWidth = 1.6;
    c.stroke();
  }
  c.fillStyle = color;
  c.font = `700 ${fontSize}px ${mono ? FONT_MONO : FONT_UI}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(fit(c, text, w - 20), x + w / 2, y + h / 2 + 1);
}

export function drawHeader(c, W, title, subtitle = "", badgeText = "", badgeColor = PALETTE.goldA) {
  // 3D Royal Velvet & Gold Plaque Header
  const hh = subtitle ? 74 : 54;
  drawGlassBox(c, 32, 30, W - 64, hh, badgeColor || "#fbbf24", {
    fillTop: "rgba(92, 18, 32, 0.88)",
    fillBot: "rgba(24, 9, 14, 0.94)",
    radius: 16,
    shadow: true,
    strokeAlpha: "bb",
    lineWidth: 2,
  });

  // Glowing 24K gold coin emblem on left
  drawGoldCoin3D(c, 60, 30 + hh / 2, 16, "★");

  c.save();
  c.shadowColor = "rgba(0,0,0,0.75)";
  c.shadowBlur = 10;
  c.shadowOffsetY = 2;
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  const grad = c.createLinearGradient(0, 36, 0, 74);
  grad.addColorStop(0, "#fffbeb");
  grad.addColorStop(0.5, "#fde047");
  grad.addColorStop(1, "#c88a2b");
  c.fillStyle = grad;
  c.font = `700 30px ${FONT_UI}`;
  c.fillText(fit(c, title, W - (badgeText ? 310 : 120)), 88, subtitle ? 66 : 67);
  c.restore();

  if (subtitle) {
    c.fillStyle = "#fde68a";
    c.font = `700 16px ${FONT_UI}`;
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillText(fit(c, subtitle, W - (badgeText ? 310 : 120)), 88, 92);
  }
  if (badgeText) {
    c.font = `700 15px ${FONT_UI}`;
    const bw = Math.min(230, Math.max(118, c.measureText(stripEmoji(badgeText)).width + 32));
    drawPill(c, W - 46 - bw, 30 + (hh - 36) / 2, bw, 36, badgeText, { bg: `${badgeColor}33`, stroke: badgeColor, color: "#fffbeb", fontSize: 15 });
  }
  drawDiamondDivider(c, 40, W - 40, subtitle ? 113 : 92, "#fbbf24");
}

export function drawProgressBar(c, x, y, w, h, ratio, fillA, fillB, label = "") {
  const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
  roundRect(c, x, y, w, h, h / 2);
  c.fillStyle = "rgba(255,255,255,0.09)";
  c.fill();
  c.strokeStyle = "rgba(255,255,255,0.08)";
  c.lineWidth = 1;
  c.stroke();
  if (clamped > 0) {
    const fw = Math.min(w, Math.max(h, Math.round(w * clamped)));
    roundRect(c, x, y, fw, h, h / 2);
    const g = c.createLinearGradient(x, y, x + w, y);
    g.addColorStop(0, fillA);
    g.addColorStop(1, fillB);
    c.fillStyle = g;
    c.fill();
    // Glossy top sheen highlight inside bar
    roundRect(c, x + 2, y + 2, Math.max(4, fw - 4), Math.max(3, h * 0.36), h / 4);
    c.fillStyle = "rgba(255,255,255,0.22)";
    c.fill();
  }
  if (label) {
    c.save();
    c.shadowColor = "rgba(0,0,0,0.65)";
    c.shadowBlur = 4;
    c.fillStyle = "#ffffff";
    c.font = `700 ${Math.max(13, Math.floor(h * 0.62))}px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(fit(c, label, w - 16), x + w / 2, y + h / 2 + 1);
    c.restore();
  }
}

/** Card panel with glassmorphic depth and optional accent stripe. */
export function drawPanel(c, x, y, w, h, accent = PALETTE.goldA, fill = PALETTE.bgCard) {
  drawGlassBox(c, x, y, w, h, accent, { fillTop: fill, fillBot: "rgba(10,12,18,0.95)", radius: 18 });
}

/** Small stat box: label on top, big value below. */
export function drawStat(c, x, y, w, h, label, value, accent = PALETTE.goldA) {
  drawPanel(c, x, y, w, h, accent);
  drawGlowOrb(c, x + w / 2, y + h * 0.72, Math.min(w, h) * 0.75, accent.startsWith("#") ? `${accent}16` : "rgba(253,224,141,0.10)");
  c.fillStyle = accent;
  roundRect(c, x + w / 2 - 24, y + 9, 48, 3.5, 2);
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 14px ${FONT_UI}`;
  c.fillText(fit(c, label, w - 16), x + w / 2, y + 34);
  c.fillStyle = PALETTE.text;
  c.font = `800 ${Math.min(26, Math.floor(h * 0.3))}px ${FONT_MONO}`;
  c.fillText(fit(c, value, w - 16), x + w / 2, y + h - 16);
}

export function drawFooter(c, W, H, text, color = PALETTE.goldA) {
  drawGlassBox(c, 40, H - 58, W - 80, 40, color, {
    fillTop: "rgba(255,255,255,0.06)",
    fillBot: "rgba(12,14,20,0.85)",
    radius: 12,
    shadow: false,
    strokeAlpha: "40",
    lineWidth: 1.2,
  });
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = color;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(fit(c, text, W - 110), W / 2, H - 38);
}

export function suitCode(suitStr) {
  const s = String(suitStr);
  if (s.includes("♥") || s === "H") return "H";
  if (s.includes("♦") || s === "D") return "D";
  if (s.includes("♣") || s === "C") return "C";
  return "S";
}

export function drawSuitIcon(c, code, cx, cy, sz, color) {
  c.save();
  c.fillStyle = color;
  c.beginPath();
  if (code === "D") {
    c.moveTo(cx, cy - sz); c.lineTo(cx + sz * 0.78, cy); c.lineTo(cx, cy + sz); c.lineTo(cx - sz * 0.78, cy); c.closePath(); c.fill();
  } else if (code === "H") {
    c.moveTo(cx, cy + sz * 0.9);
    c.bezierCurveTo(cx - sz * 1.25, cy + sz * 0.1, cx - sz * 1.15, cy - sz * 0.95, cx, cy - sz * 0.3);
    c.bezierCurveTo(cx + sz * 1.15, cy - sz * 0.95, cx + sz * 1.25, cy + sz * 0.1, cx, cy + sz * 0.9);
    c.fill();
  } else if (code === "S") {
    c.moveTo(cx, cy - sz);
    c.bezierCurveTo(cx + sz * 1.2, cy - sz * 0.05, cx + sz * 1.05, cy + sz * 0.78, cx, cy + sz * 0.35);
    c.bezierCurveTo(cx - sz * 1.05, cy + sz * 0.78, cx - sz * 1.2, cy - sz * 0.05, cx, cy - sz);
    c.fill();
    c.beginPath(); c.moveTo(cx, cy + sz * 0.15); c.lineTo(cx + sz * 0.38, cy + sz * 0.95); c.lineTo(cx - sz * 0.38, cy + sz * 0.95); c.closePath(); c.fill();
  } else {
    const r = sz * 0.42;
    c.arc(cx, cy - r * 0.85, r, 0, Math.PI * 2);
    c.arc(cx - r * 0.95, cy + r * 0.25, r, 0, Math.PI * 2);
    c.arc(cx + r * 0.95, cy + r * 0.25, r, 0, Math.PI * 2);
    c.fill();
    c.beginPath(); c.moveTo(cx, cy + r * 0.2); c.lineTo(cx + sz * 0.35, cy + sz * 0.98); c.lineTo(cx - sz * 0.35, cy + sz * 0.98); c.closePath(); c.fill();
  }
  c.restore();
}

export function drawPlayingCard(c, x, y, w, h, card, { faceDown = false, highlight = false, label = "" } = {}) {
  const rad = Math.max(7, Math.round(w * 0.12));
  c.save();
  c.shadowColor = highlight ? "rgba(253,224,141,0.55)" : "rgba(0,0,0,0.52)";
  c.shadowBlur = highlight ? 18 : 14;
  c.shadowOffsetY = 6;
  roundRect(c, x, y, w, h, rad);
  if (faceDown) {
    const bg = c.createLinearGradient(x, y, x + w, y + h);
    bg.addColorStop(0, "#8f1d35");
    bg.addColorStop(0.5, "#5b1022");
    bg.addColorStop(1, "#2f0812");
    c.fillStyle = bg;
    c.fill();
    c.restore();
    // Ornate casino gold foil border + lattice
    roundRect(c, x + 5, y + 5, w - 10, h - 10, Math.max(4, rad - 3));
    c.strokeStyle = "rgba(253,224,141,0.85)";
    c.lineWidth = 1.8;
    c.stroke();
    roundRect(c, x + 9, y + 9, w - 18, h - 18, Math.max(3, rad - 5));
    c.strokeStyle = "rgba(253,224,141,0.35)";
    c.lineWidth = 1;
    c.stroke();
    drawSuitIcon(c, "D", x + w / 2, y + h / 2, Math.min(w, h) * 0.22, "rgba(253,224,141,0.72)");
    return;
  }
  const face = c.createLinearGradient(x, y, x + w * 0.4, y + h);
  face.addColorStop(0, "#ffffff");
  face.addColorStop(0.7, "#faf6ee");
  face.addColorStop(1, "#eae2d2");
  c.fillStyle = face;
  c.fill();
  c.restore();

  // Subtle top specular sheen
  roundRect(c, x + 2, y + 2, w - 4, h * 0.28, rad - 2);
  const sheen = c.createLinearGradient(x, y, x, y + h * 0.28);
  sheen.addColorStop(0, "rgba(255,255,255,0.65)");
  sheen.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = sheen;
  c.fill();

  roundRect(c, x, y, w, h, rad);
  c.strokeStyle = highlight ? PALETTE.goldA : "rgba(0,0,0,0.22)";
  c.lineWidth = highlight ? 3.5 : 1.5;
  c.stroke();

  const code = suitCode(card.suit);
  const ink = code === "H" || code === "D" ? "#d62828" : "#14161f";
  c.fillStyle = ink;
  c.textAlign = "left";
  c.textBaseline = "top";
  c.font = `800 ${Math.round(w * 0.3)}px ${FONT_MONO}`;
  c.fillText(String(card.rank), x + w * 0.1, y + h * 0.06);
  drawSuitIcon(c, code, x + w * 0.22, y + h * 0.35, w * 0.11, ink);
  drawSuitIcon(c, code, x + w * 0.53, y + h * 0.56, w * 0.25, ink);

  // Bottom-right inverted corner index
  if (w >= 64) {
    c.save();
    c.translate(x + w - w * 0.1, y + h - h * 0.06);
    c.rotate(Math.PI);
    c.fillStyle = ink;
    c.textAlign = "left";
    c.textBaseline = "top";
    c.font = `800 ${Math.round(w * 0.24)}px ${FONT_MONO}`;
    c.fillText(String(card.rank), 0, 0);
    c.restore();
  }
  if (label) {
    c.fillStyle = "rgba(255,255,255,0.72)";
    c.font = `800 ${Math.round(w * 0.2)}px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillText(label, x + w / 2, y + h + Math.round(w * 0.28));
  }
}

export async function saveCanvas(canvas, prefix = "xgame") {
  await fs.mkdir(tempDir, { recursive: true });
  const out = path.join(tempDir, `${prefix}_${randomIDTemp()}.png`);
  await fs.writeFile(out, canvas.toBuffer("image/png", { compressionLevel: 3, filters: canvas.PNG_FILTER_NONE }));
  return out;
}

/**
 * Generic rich info card (title + stat boxes + lines + footer). Handy for simple screens.
 * stats: [{ label, value, accent }], lines: [string | { text, color }]
 */
export async function renderInfoCard({ title, subtitle = "", badge = "", badgeColor = PALETTE.goldA, stats = [], lines = [], footer = "", accent = PALETTE.goldA, glow = "rgba(253,224,141,0.20)", W = 900 }) {
  const statH = stats.length ? 110 : 0;
  const H = Math.max(360, 140 + (stats.length ? statH + 20 : 0) + lines.length * 34 + (footer ? 80 : 30));
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#17131f", "#08090d", glow);
  drawHeader(c, W, title, subtitle, badge, badgeColor);
  let y = subtitle ? 130 : 108;
  if (stats.length) {
    const n = stats.length;
    const sw = (W - 80 - (n - 1) * 12) / n;
    stats.forEach((s, i) => drawStat(c, 40 + i * (sw + 12), y, sw, statH, s.label, String(s.value), s.accent || accent));
    y += statH + 24;
  }
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  for (const ln of lines) {
    const t = typeof ln === "string" ? { text: ln } : ln;
    c.fillStyle = t.color || PALETTE.text;
    c.font = `700 ${t.size || 19}px ${t.mono ? FONT_MONO : FONT_UI}`;
    c.fillText(fit(c, t.text, W - 100), 50, y + 22);
    y += 34;
  }
  if (footer) drawFooter(c, W, H, footer, accent);
  return saveCanvas(canvas, "xinfo");
}

/**
 * Renders an animated canvas sequence directly to an ultrafast MP4 via ffmpeg rawvideo pipe,
 * optionally mixing procedural AAC sound effects (`sfx: (mixer, durationSec) => void`).
 * Returns { videoPath, coverPath, durationMs, width, height }.
 */
export async function renderGameVideoMp4({
  width = 640,
  height = 380,
  fps = 13,
  totalFrames = 44,
  drawFrame,
  sfx = null,
  prefix = "gvid",
}) {
  return withEncodeSlot(async () => {
    await ensureGameArtLoaded();
    // Balanced HD-lite scale (720x428) — crisp on mobile while encoding & uploading ~2.5x faster on Termux!
    const logicalW = width & ~1;
    const logicalH = height & ~1;
    const hdScale = logicalW <= 680 ? 1.125 : 1;
    const W = Math.round(logicalW * hdScale) & ~1;
    const H = Math.round(logicalH * hdScale) & ~1;
    await fs.mkdir(tempDir, { recursive: true });
    const id = randomIDTemp();
    const videoPath = path.join(tempDir, `${prefix}_${id}.mp4`);
    const coverPath = path.join(tempDir, `${prefix}_cov_${id}.jpg`);
    const hasSfxFn = typeof sfx === "function";
    const hasSfxBuf = Buffer.isBuffer(sfx) || sfx instanceof Uint8Array;
    const wavPath = hasSfxFn || hasSfxBuf ? path.join(tempDir, `${prefix}_sfx_${id}.wav`) : null;
    const bin = await getFfmpegBin();
    const durationSec = Math.max(1, totalFrames / fps);

    if (wavPath) {
      const wavBuf = hasSfxFn ? buildSfxWav(durationSec + 0.1, sfx) : Buffer.from(sfx);
      await fs.writeFile(wavPath, wavBuf);
    }

    const canvas = createCanvas(W, H);
    const c = canvas.getContext("2d");

    const args = [
      "-y",
      "-f", "rawvideo",
      "-pix_fmt", "rgba",
      "-s", `${W}x${H}`,
      "-r", String(fps),
      "-i", "pipe:0",
      ...(wavPath ? ["-i", wavPath] : []),
      "-c:v", "libx264",
      "-preset", "ultrafast",
      "-tune", "animation",
      "-threads", "2",
      "-crf", "23",
      "-pix_fmt", "yuv420p",
      ...(wavPath ? ["-c:a", "aac", "-b:a", "64k", "-ar", "22050", "-ac", "1", "-shortest"] : []),
      "-movflags", "+faststart",
      videoPath,
    ];

    const proc = spawn(bin, args, { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    proc.stderr?.on("data", (d) => { if (stderr.length < 2000) stderr += d.toString(); });

    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        try { proc.kill("SIGKILL"); } catch {}
        reject(new Error("ffmpeg encode timeout"));
      }, 35_000);
      proc.on("error", (err) => { clearTimeout(timer); reject(err); });
      proc.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited ${code}: ${stderr.slice(-300)}`));
      });
    });

    try {
      for (let f = 0; f < totalFrames; f++) {
        c.clearRect(0, 0, W, H);
        c.save();
        if (hdScale !== 1) c.scale(W / logicalW, H / logicalH);
        drawFrame(c, f, totalFrames, logicalW, logicalH);
        c.restore();

        // Lightweight Royal 3D Casino Post-FX overlay:
        const prog = f / Math.max(1, totalFrames - 1);
        c.save();
        // 1) Animated rising golden sparkles (lightweight 8 particles)
        for (let s = 0; s < 8; s++) {
          const h1 = Math.sin(s * 127.1 + 311.7) * 43758.5453;
          const h2 = Math.sin(s * 269.5 + 183.3) * 43758.5453;
          const fx = h1 - Math.floor(h1);
          const fy = h2 - Math.floor(h2);
          const px = 32 + fx * (W - 64) + Math.sin(prog * Math.PI * 2 + s) * 12;
          const py = ((fy * H - f * (2.0 + (s % 3) * 0.8)) % H + H) % H;
          const pulse = 0.35 + 0.50 * Math.abs(Math.sin(prog * Math.PI * 3 + s * 1.3));
          c.fillStyle = `rgba(254,240,138,${pulse.toFixed(2)})`;
          c.beginPath();
          c.arc(px, py, 1.8 + (s % 2), 0, Math.PI * 2);
          c.fill();
        }
        // 2) Celebratory Royal Fireworks bursting in the finale (last 35% of video)
        if (prog > 0.62) {
          const ft1 = (prog - 0.62) / 0.35;
          const ft2 = (prog - 0.72) / 0.28;
          if (ft1 > 0 && ft1 < 1) drawFireworkBurst(c, W * 0.16, H * 0.24, ft1, 84, "#fbbf24", 12);
          if (ft2 > 0 && ft2 < 1) drawFireworkBurst(c, W * 0.84, H * 0.22, ft2, 86, "#fb7185", 12);
        }
        // 3) Smooth diagonal 24K gold metallic light sweep
        const sweepX = -W * 0.35 + prog * (W * 1.7);
        const sweep = c.createLinearGradient(sweepX, 0, sweepX + W * 0.24, H * 0.45);
        sweep.addColorStop(0, "rgba(255,248,214,0)");
        sweep.addColorStop(0.5, "rgba(255,248,214,0.11)");
        sweep.addColorStop(1, "rgba(255,248,214,0)");
        c.fillStyle = sweep;
        c.fillRect(0, 0, W, H);
        c.restore();

        const imgData = c.getImageData(0, 0, W, H).data;
        const buf = Buffer.from(imgData.buffer, imgData.byteOffset, imgData.byteLength);
        if (!proc.stdin.write(buf)) {
          await new Promise((r) => proc.stdin.once("drain", r));
        }
        if (f === totalFrames - 1) {
          let covBuf;
          try { covBuf = canvas.toBuffer("image/jpeg", { quality: 0.94 }); }
          catch { covBuf = canvas.toBuffer("image/png"); }
          await fs.writeFile(coverPath, covBuf);
        }
      }
      proc.stdin.end();
      await done;
      return {
        videoPath,
        coverPath,
        durationMs: Math.max(1000, Math.round((totalFrames / fps) * 1000)),
        width: W,
        height: H,
      };
    } catch (err) {
      try { proc.kill("SIGKILL"); } catch {}
      await deleteFile(videoPath);
      await deleteFile(coverPath);
      throw err;
    } finally {
      if (wavPath) await deleteFile(wavPath);
    }
  });
}

/**
 * Sends a lively animated MP4 video (with optional SFX audio) for a game,
 * falling back to static PNG card on error or unsupported mock APIs.
 */
export async function sendGameVideo(ctx, { width = 640, height = 380, fps = 13, totalFrames = 44, drawFrame, sfx = null, prefix = "gvid", caption = "", fallbackRenderFn }) {
  if (typeof ctx?.api?.uploadAttachment !== "function" || typeof ctx?.api?.sendVideo !== "function") {
    return fallbackRenderFn ? sendGameCanvas(ctx, fallbackRenderFn, caption) : ctx.ok(caption);
  }
  let res = null;
  try {
    res = await renderGameVideoMp4({ width, height, fps, totalFrames, drawFrame, sfx, prefix });
    const stat = await fs.stat(res.videoPath).catch(() => null);
    return await sendLocalVideoViaZalo(ctx, res.videoPath, {
      caption,
      coverPath: res.coverPath,
      durationMs: res.durationMs,
      width: res.width,
      height: res.height,
      totalSize: stat?.size || 0,
    });
  } catch (err) {
    console.error(`[sendGameVideo][${prefix}] Lỗi encode/upload video:`, err?.message || err);
    return fallbackRenderFn ? sendGameCanvas(ctx, fallbackRenderFn, caption) : ctx.ok(caption);
  } finally {
    if (res) {
      await deleteFile(res.videoPath);
      await deleteFile(res.coverPath);
    }
  }
}
