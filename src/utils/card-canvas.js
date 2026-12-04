// Member card for !sodu / !mycard / !info: banner, avatar over its edge, balance and stats.
// Same dark/gold palette as the price list and help menu.
import { createCanvas, loadImage, registerFont } from "canvas";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { drawCornerBrackets, drawCyberGrid, drawGlassBox, drawGlowOrb, drawLuxuryBeams, drawRoyalStage, drawVignette } from "./canvas-fx.js";

const fontFile = (name) => fileURLToPath(new URL(`../../assets/fonts/${name}`, import.meta.url));
try { registerFont(fontFile("BeVietnamPro-Bold.ttf"), { family: "BeVietnamProCard", weight: "700" }); } catch {}
try { registerFont(fontFile("NotoSans-Bold.ttf"), { family: "NotoSansB" }); } catch {}
export const FONT = "BeVietnamProCard, NotoSansB, Arial";
export const GOLD_A = "rgba(246,216,150,1)";
export const GOLD_B = "rgba(190,142,66,1)";
export const TEXT = "rgba(250,247,242,1)";
export const MUTED = "rgba(170,163,154,1)";

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function fit(ctx, text, maxWidth) {
  let out = String(text ?? "");
  while (out.length > 1 && ctx.measureText(out).width > maxWidth) out = out.slice(0, -2) + "…";
  return out;
}

export async function avatarImage(url) {
  if (!/^https:\/\//i.test(url || "")) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    return res.ok ? await loadImage(Buffer.from(await res.arrayBuffer())) : null;
  } catch {
    return null;
  }
}

const goldFill = (ctx, y0, y1) => {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, GOLD_A);
  g.addColorStop(1, GOLD_B);
  return g;
};

/**
 * @param {{name: string, uid: string, avatar?: string, role: string, balance: string, shop?: string,
 *   stats: {label: string, value: string}[], footer?: string}} info
 * @returns {Promise<string>} PNG path (caller deletes it)
 */
export async function createAccountCard({ name, uid, avatar, role, balance, shop = "", stats, footer = "" }) {
  const W = 1000, PAD = 40, BANNER = 180;
  const H = footer ? 600 : 570;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Royal 3D Casino Velvet & Gold Stage
  drawRoyalStage(ctx, W, H, {
    topColor: "#3e0e1a",
    midColor: "#1b0b12",
    botColor: "#090608",
    glowColor: "rgba(251,191,36,0.34)",
  });

  // Banner: warm gold gradient with a soft diagonal sheen and fine lines
  const banner = ctx.createLinearGradient(0, 0, W, BANNER);
  banner.addColorStop(0, "#3a2a17");
  banner.addColorStop(0.55, "#6b4c22");
  banner.addColorStop(1, "#2a1f12");
  ctx.fillStyle = banner;
  ctx.fillRect(0, 0, W, BANNER);
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  for (let x = -BANNER; x < W; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, BANNER);
    ctx.lineTo(x + BANNER, 0);
    ctx.stroke();
  }
  ctx.restore();
  const sheen = ctx.createRadialGradient(W * 0.75, -40, 10, W * 0.75, -40, W * 0.6);
  sheen.addColorStop(0, "rgba(255,230,170,0.35)");
  sheen.addColorStop(1, "rgba(255,230,170,0)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, BANNER);
  const edge = ctx.createLinearGradient(0, 0, W, 0);
  edge.addColorStop(0, "rgba(246,216,150,0)");
  edge.addColorStop(0.5, GOLD_A);
  edge.addColorStop(1, "rgba(246,216,150,0)");
  ctx.fillStyle = edge;
  ctx.fillRect(0, BANNER - 2, W, 2);

  // Avatar overlapping the banner edge (drawn below); banner text starts right of it.
  const ar = 84, ax = PAD + ar + 6, ay = BANNER;
  const tx = ax + ar + 32, tw = W - tx - PAD;

  // Banner text
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = "rgba(255,240,210,0.85)";
  ctx.fillText("THẺ THÀNH VIÊN", tx, 74);
  if (shop) {
    ctx.font = `700 36px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(fit(ctx, shop.toUpperCase(), tw - 170), tx, 122);
  }
  ctx.textAlign = "right";
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = "rgba(255,240,210,0.85)";
  ctx.fillText(new Date().toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), W - PAD, 74);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 24;
  ctx.beginPath();
  ctx.arc(ax, ay, ar + 8, 0, Math.PI * 2);
  ctx.fillStyle = "#15110e";
  ctx.fill();
  ctx.restore();
  const img = await avatarImage(avatar);
  ctx.save();
  ctx.beginPath();
  ctx.arc(ax, ay, ar, 0, Math.PI * 2);
  ctx.clip();
  if (img) ctx.drawImage(img, ax - ar, ay - ar, ar * 2, ar * 2);
  else {
    const fill = ctx.createLinearGradient(ax - ar, ay - ar, ax + ar, ay + ar);
    fill.addColorStop(0, "#3a2c1d");
    fill.addColorStop(1, "#1d1611");
    ctx.fillStyle = fill;
    ctx.fillRect(ax - ar, ay - ar, ar * 2, ar * 2);
    ctx.fillStyle = GOLD_A;
    ctx.font = `700 72px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((name || "?").trim().charAt(0).toUpperCase(), ax, ay + 4);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(ax, ay, ar + 4, 0, Math.PI * 2);
  const ring = ctx.createLinearGradient(ax - ar, ay - ar, ax + ar, ay + ar);
  ring.addColorStop(0, GOLD_A);
  ring.addColorStop(1, GOLD_B);
  ctx.strokeStyle = ring;
  ctx.lineWidth = 6;
  ctx.stroke();

  // Name, ID and role, to the right of the avatar, under the banner
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 40px ${FONT}`;
  ctx.fillStyle = TEXT;
  ctx.fillText(fit(ctx, name || uid, tw), tx, BANNER + 52);
  ctx.font = `700 21px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(fit(ctx, `ID: ${uid}`, tw - 200), tx, BANNER + 88);
  ctx.font = `700 19px ${FONT}`;
  const bw = ctx.measureText(role).width + 30;
  const bx = W - PAD - bw, by = BANNER + 64;
  roundRect(ctx, bx, by, bw, 34, 17);
  ctx.fillStyle = "rgba(246,216,150,0.14)";
  ctx.fill();
  ctx.strokeStyle = "rgba(246,216,150,0.65)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = GOLD_A;
  ctx.fillText(role, bx + 15, by + 24);

  // Balance panel (glassmorphic with gold gleam)
  const py = BANNER + 120, ph = 112;
  drawGlassBox(ctx, PAD, py, W - PAD * 2, ph, "#f6d896", {
    fillTop: "rgba(48,37,26,0.95)",
    fillBot: "rgba(22,18,15,0.96)",
    radius: 22,
    strokeAlpha: "8c",
    lineWidth: 2,
  });
  ctx.textAlign = "left";
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText("SỐ DƯ VÍ", PAD + 32, py + 46);
  ctx.font = `700 18px ${FONT}`;
  ctx.fillStyle = "rgba(170,163,154,0.8)";
  ctx.fillText(shop || "ZALO BOT", PAD + 32, py + 80);
  ctx.textAlign = "right";
  ctx.font = `700 54px ${FONT}`;
  ctx.fillStyle = goldFill(ctx, py + 30, py + 85);
  ctx.fillText(fit(ctx, balance, W - PAD * 2 - 320), W - PAD - 32, py + 76);

  // Stats row
  const sy = py + ph + 22, sh = 96, gap = 16;
  const sw = (W - PAD * 2 - gap * (stats.length - 1)) / stats.length;
  stats.forEach((s, i) => {
    const x = PAD + i * (sw + gap);
    drawGlassBox(ctx, x, sy, sw, sh, "#f6d896", { fillTop: "rgba(34,28,23,0.92)", fillBot: "rgba(18,15,13,0.95)", radius: 18, strokeAlpha: "28" });
    // thin gold accent on top of each stat
    ctx.fillStyle = "rgba(246,216,150,0.65)";
    roundRect(ctx, x + sw / 2 - 20, sy + 10, 40, 3.5, 2);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.font = `700 18px ${FONT}`;
    ctx.fillStyle = MUTED;
    ctx.fillText(fit(ctx, s.label, sw - 20), x + sw / 2, sy + 42);
    ctx.font = `700 28px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(fit(ctx, s.value, sw - 20), x + sw / 2, sy + 78);
  });

  if (footer) {
    ctx.textAlign = "center";
    ctx.font = `700 17px ${FONT}`;
    ctx.fillStyle = "rgba(170,163,154,0.75)";
    ctx.fillText(fit(ctx, footer, W - PAD * 2), W / 2, H - 22);
  }

  const outDir = path.resolve("./assets/temp");
  await fs.mkdir(outDir, { recursive: true });
  const filePath = path.join(outDir, `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`);
  await fs.writeFile(filePath, canvas.toBuffer("image/png"));
  return filePath;
}
