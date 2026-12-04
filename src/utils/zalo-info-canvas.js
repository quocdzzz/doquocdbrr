// Zalo user profile card image for !infozalo / !zalo / !tt / !detail.
// Matches the dark/gold aesthetic of card-canvas.js, help-canvas.js and menu-canvas.js.
import { createCanvas } from "canvas";
import fs from "node:fs/promises";
import path from "node:path";
import { FONT, GOLD_A, GOLD_B, TEXT, MUTED, roundRect, fit, avatarImage } from "./card-canvas.js";
import { tempDir } from "./io-json.js";
import { randomIDTemp } from "./format-util.js";
import { noJxl } from "./util.js";
import { drawCornerBrackets, drawCyberGrid, drawGlassBox, drawGlowOrb, drawLuxuryBeams, drawVignette } from "./canvas-fx.js";

/**
 * Renders a Zalo user profile card PNG.
 * @param {{
 *   uid: string,
 *   displayName: string,
 *   zaloName?: string,
 *   username?: string,
 *   avatar?: string,
 *   cover?: string,
 *   badge?: string,
 *   isOnline?: boolean,
 *   bio?: string,
 *   fields: { label: string, value: string }[],
 *   footer?: string,
 * }} info
 * @returns {Promise<string>} PNG path (caller deletes it)
 */
export async function createZaloProfileCard({
  uid,
  displayName,
  zaloName = "",
  username = "",
  avatar = "",
  cover = "",
  badge = "",
  isOnline = false,
  bio = "",
  fields = [],
  footer = "",
}) {
  const W = 1040;
  const PAD = 40;
  const BANNER = 210;
  const GAP = 16;
  const CELL_H = 88;
  const cols = 2;
  const rows = Math.max(1, Math.ceil(fields.length / cols));
  const BIO_H = bio ? 74 : 0;
  const BIO_GAP = bio ? 18 : 0;
  const GRID_TOP = BANNER + 126 + BIO_H + BIO_GAP;
  const H = GRID_TOP + rows * CELL_H + (rows - 1) * GAP + (footer ? 66 : 36);

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Card background + luxury beams & cyber grid
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#19130f");
  bg.addColorStop(1, "#070605");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  drawGlowOrb(ctx, W * 0.86, H * 0.88, 320, "rgba(246,216,150,0.14)");
  drawLuxuryBeams(ctx, W, H, "253,224,141", 14);
  drawCyberGrid(ctx, W, H, 46, "rgba(255,255,255,0.018)");
  drawVignette(ctx, W, H, 0.30);

  // Banner: user cover photo if available, else luxury dark-gold gradient
  const coverImg = cover && !/default/i.test(cover) ? await avatarImage(noJxl(cover)) : null;
  if (coverImg) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, BANNER);
    ctx.clip();
    const scale = Math.max(W / coverImg.width, BANNER / coverImg.height);
    const sw = coverImg.width * scale;
    const sh = coverImg.height * scale;
    ctx.drawImage(coverImg, (W - sw) / 2, (BANNER - sh) / 2, sw, sh);
    const shade = ctx.createLinearGradient(0, 0, 0, BANNER);
    shade.addColorStop(0, "rgba(10,8,6,0.38)");
    shade.addColorStop(1, "rgba(15,12,9,0.82)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, BANNER);
    ctx.restore();
  } else {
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
    const sheen = ctx.createRadialGradient(W * 0.78, -30, 10, W * 0.78, -30, W * 0.6);
    sheen.addColorStop(0, "rgba(255,230,170,0.32)");
    sheen.addColorStop(1, "rgba(255,230,170,0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, W, BANNER);
  }

  // Gold separator line under banner
  const edge = ctx.createLinearGradient(0, 0, W, 0);
  edge.addColorStop(0, "rgba(246,216,150,0)");
  edge.addColorStop(0.5, GOLD_A);
  edge.addColorStop(1, "rgba(246,216,150,0)");
  ctx.fillStyle = edge;
  ctx.fillRect(0, BANNER - 2, W, 2);

  // Banner header label & date
  const ar = 88;
  const ax = PAD + ar + 6;
  const ay = BANNER;
  const tx = ax + ar + 32;
  const tw = W - tx - PAD;

  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = "rgba(255,240,210,0.9)";
  ctx.fillText("HỒ SƠ ZALO", tx, 66);

  ctx.textAlign = "right";
  ctx.font = `700 20px ${FONT}`;
  ctx.fillStyle = "rgba(255,240,210,0.82)";
  ctx.fillText(new Date().toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), W - PAD, 66);

  // Avatar frame overlapping banner edge
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.65)";
  ctx.shadowBlur = 24;
  ctx.beginPath();
  ctx.arc(ax, ay, ar + 8, 0, Math.PI * 2);
  ctx.fillStyle = "#15110e";
  ctx.fill();
  ctx.restore();

  const img = await avatarImage(noJxl(avatar));
  ctx.save();
  ctx.beginPath();
  ctx.arc(ax, ay, ar, 0, Math.PI * 2);
  ctx.clip();
  if (img) {
    ctx.drawImage(img, ax - ar, ay - ar, ar * 2, ar * 2);
  } else {
    const fill = ctx.createLinearGradient(ax - ar, ay - ar, ax + ar, ay + ar);
    fill.addColorStop(0, "#3a2c1d");
    fill.addColorStop(1, "#1d1611");
    ctx.fillStyle = fill;
    ctx.fillRect(ax - ar, ay - ar, ar * 2, ar * 2);
    ctx.fillStyle = GOLD_A;
    ctx.font = `700 72px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((displayName || "?").trim().charAt(0).toUpperCase(), ax, ay + 4);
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

  // Online indicator dot on bottom-right of avatar
  const dotX = ax + Math.cos(Math.PI / 4) * (ar + 2);
  const dotY = ay + Math.sin(Math.PI / 4) * (ar + 2);
  ctx.beginPath();
  ctx.arc(dotX, dotY, 15, 0, Math.PI * 2);
  ctx.fillStyle = "#15110e";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(dotX, dotY, 10, 0, Math.PI * 2);
  ctx.fillStyle = isOnline ? "#22c55e" : "#71717a";
  ctx.fill();

  // Name, subtitle (zaloName / username) and badge
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 40px ${FONT}`;
  ctx.fillStyle = TEXT;
  ctx.fillText(fit(ctx, displayName || uid, tw), tx, BANNER + 50);

  let badgeW = 0;
  if (badge) {
    ctx.font = `700 18px ${FONT}`;
    badgeW = ctx.measureText(badge).width + 30;
    const bx = W - PAD - badgeW;
    const by = BANNER + 66;
    roundRect(ctx, bx, by, badgeW, 34, 17);
    ctx.fillStyle = "rgba(246,216,150,0.14)";
    ctx.fill();
    ctx.strokeStyle = "rgba(246,216,150,0.65)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = GOLD_A;
    ctx.fillText(badge, bx + 15, by + 23);
  }

  const subParts = [`UID: ${uid}`];
  if (zaloName && zaloName !== displayName) subParts.push(`Zalo: ${zaloName}`);
  if (username) subParts.push(`@${username}`);
  ctx.font = `700 20px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(fit(ctx, subParts.join("  •  "), tw - (badgeW ? badgeW + 16 : 0)), tx, BANNER + 90);

  // Optional Bio box
  if (bio) {
    const by = BANNER + 122;
    roundRect(ctx, PAD, by, W - PAD * 2, BIO_H, 16);
    ctx.fillStyle = "rgba(38,30,22,0.85)";
    ctx.fill();
    ctx.strokeStyle = "rgba(246,216,150,0.35)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.textAlign = "left";
    ctx.font = `700 16px ${FONT}`;
    ctx.fillStyle = GOLD_A;
    ctx.fillText("TIỂU SỬ", PAD + 22, by + 27);
    ctx.font = `700 21px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(fit(ctx, bio.replace(/\s+/g, " ").trim(), W - PAD * 2 - 44), PAD + 22, by + 57);
  }

  // 2-column detail grid
  drawGlowOrb(ctx, W * 0.88, H * 0.9, 260, "rgba(246,216,150,0.10)");
  drawCornerBrackets(ctx, 16, BANNER + 12, W - 32, H - BANNER - 28, "rgba(246,216,150,0.42)", 16, 2);
  const cellW = (W - PAD * 2 - GAP * (cols - 1)) / cols;
  fields.forEach((f, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = PAD + col * (cellW + GAP);
    const y = GRID_TOP + row * (CELL_H + GAP);
    drawGlassBox(ctx, x, y, cellW, CELL_H, "#f6d896", {
      fillTop: "rgba(34,28,23,0.94)",
      fillBot: "rgba(18,15,13,0.96)",
      radius: 18,
      strokeAlpha: "32",
    });

    // Small gold accent bar on left
    roundRect(ctx, x + 16, y + 20, 4, CELL_H - 40, 2);
    ctx.fillStyle = "rgba(246,216,150,0.6)";
    ctx.fill();

    ctx.textAlign = "left";
    ctx.font = `700 17px ${FONT}`;
    ctx.fillStyle = MUTED;
    ctx.fillText(fit(ctx, f.label.toUpperCase(), cellW - 48), x + 32, y + 34);
    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(fit(ctx, f.value || "Không rõ", cellW - 48), x + 32, y + 68);
  });

  if (footer) {
    ctx.textAlign = "center";
    ctx.font = `700 17px ${FONT}`;
    ctx.fillStyle = "rgba(170,163,154,0.75)";
    ctx.fillText(fit(ctx, footer, W - PAD * 2), W / 2, H - 22);
  }

  await fs.mkdir(tempDir, { recursive: true });
  const filePath = path.join(tempDir, `zalo_info_${randomIDTemp()}.png`);
  await fs.writeFile(filePath, canvas.toBuffer("image/png"));
  return filePath;
}
