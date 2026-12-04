// Images for !myacc: avatar history grid and people lists (friend requests, blocked users).
// Same dark/gold look as the member card (card-canvas.js).
import { createCanvas } from "canvas";
import fs from "fs/promises";
import path from "path";
import { FONT, GOLD_A, GOLD_B, TEXT, MUTED, roundRect, fit, avatarImage } from "./card-canvas.js";
import { tempDir } from "./io-json.js";
import { randomIDTemp } from "./format-util.js";
import { drawCornerBrackets, drawCyberGrid, drawDiamondDivider, drawGlowOrb, drawLuxuryBeams, drawVignette } from "./canvas-fx.js";

function background(ctx, W, H) {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#19130f");
  bg.addColorStop(1, "#070605");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  drawGlowOrb(ctx, W / 2, 0, Math.max(W, H) * 0.62, "rgba(246,216,150,0.20)");
  drawLuxuryBeams(ctx, W, H, "253,224,141", 14);
  drawCyberGrid(ctx, W, H, 46, "rgba(255,255,255,0.018)");
  drawVignette(ctx, W, H, 0.30);
  roundRect(ctx, 14, 14, W - 28, H - 28, 24);
  ctx.strokeStyle = "rgba(246,216,150,0.22)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  drawCornerBrackets(ctx, 18, 18, W - 36, H - 36, "rgba(246,216,150,0.72)", 18, 2.4);
}

function header(ctx, W, title, subtitle) {
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 46px ${FONT}`;
  const g = ctx.createLinearGradient(0, 30, 0, 80);
  g.addColorStop(0, GOLD_A);
  g.addColorStop(1, GOLD_B);
  ctx.fillStyle = g;
  ctx.fillText(fit(ctx, title, W - 60), W / 2, 76);
  if (subtitle) {
    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = MUTED;
    ctx.fillText(fit(ctx, subtitle, W - 60), W / 2, 116);
  }
}

/** Round avatar from the first URL that loads, else a placeholder with `letter`. */
async function drawAvatar(ctx, urls, cx, cy, r, letter) {
  let img = null;
  for (const url of urls) if ((img = await avatarImage(url))) break;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (img) ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
  else {
    ctx.fillStyle = "#2a2018";
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = GOLD_A;
    ctx.font = `700 ${Math.round(r * 0.9)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter, cx, cy + 2);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
  ctx.strokeStyle = GOLD_A;
  ctx.lineWidth = 4;
  ctx.stroke();
}

async function save(canvas, name) {
  await fs.mkdir(tempDir, { recursive: true });
  const filePath = path.join(tempDir, `${name}_${randomIDTemp()}.png`);
  await fs.writeFile(filePath, canvas.toBuffer("image/png"));
  return filePath;
}

/**
 * @param {{name: string, avatar?: string, lines?: string[]}[]} items numbered from 1
 * @returns {Promise<string>} PNG path (caller deletes it)
 */
export async function createPeopleListImage({ title, subtitle = "", items, columns = 1, startIndex = 1 }) {
  const COL = 760, PAD = 30, ROW = 110, HEAD = 150;
  const perColumn = Math.ceil(items.length / columns);
  const W = COL * columns + PAD * (columns + 1);
  const H = HEAD + perColumn * ROW + PAD;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  background(ctx, W, H);
  header(ctx, W, title, subtitle);

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const x = PAD + Math.floor(i / perColumn) * (COL + PAD);
    const y = HEAD + (i % perColumn) * ROW;
    roundRect(ctx, x, y, COL, ROW - 14, 18);
    ctx.fillStyle = "rgba(30,25,21,0.9)";
    ctx.fill();
    ctx.strokeStyle = "rgba(246,216,150,0.25)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    await drawAvatar(ctx, [item.avatar], x + 56, y + (ROW - 14) / 2, 36, (item.name || "?").trim().charAt(0).toUpperCase());
    const tx = x + 112, tw = COL - 130;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 28px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(fit(ctx, `${startIndex + i}. ${item.name}`, tw), tx, y + 40);
    (item.lines || []).slice(0, 2).forEach((line, n) => {
      ctx.font = `700 19px ${FONT}`;
      ctx.fillStyle = n === 0 ? GOLD_A : MUTED;
      ctx.fillText(fit(ctx, line, tw), tx, y + 68 + n * 22);
    });
  }
  return save(canvas, "people_list");
}

/** Grid of the account's old avatars (from api.getAvatarList), numbered for "myacc avatarOld <n>". */
export async function createAvatarListImage(photos) {
  if (!photos?.length) throw new Error("Không có avatar nào để hiển thị");
  const PER_ROW = 5, CELL = 200, GAP = 24, PAD = 40, HEAD = 120;
  const rows = Math.ceil(photos.length / PER_ROW);
  const W = PAD * 2 + PER_ROW * CELL + (PER_ROW - 1) * GAP;
  const H = HEAD + rows * (CELL + GAP) + PAD - GAP;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  background(ctx, W, H);
  header(ctx, W, "LỊCH SỬ AVATAR", "");

  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];
    const x = PAD + (i % PER_ROW) * (CELL + GAP), y = HEAD + Math.floor(i / PER_ROW) * (CELL + GAP);
    roundRect(ctx, x, y, CELL, CELL, 22);
    ctx.fillStyle = "rgba(30,25,21,0.9)";
    ctx.fill();
    // canvas cannot decode .jxl, so those are tried last.
    const urls = [photo.url, photo.bkUrl, photo.thumbnail, photo.hdUrl, photo.normalUrl].filter((u) => u && u !== "N/A");
    urls.sort((a, b) => a.endsWith(".jxl") - b.endsWith(".jxl"));
    await drawAvatar(ctx, urls, x + CELL / 2, y + CELL / 2, CELL / 2 - 20, "?");
    ctx.beginPath();
    ctx.arc(x + 34, y + 34, 24, 0, Math.PI * 2);
    ctx.fillStyle = GOLD_B;
    ctx.fill();
    ctx.strokeStyle = TEXT;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = TEXT;
    ctx.font = `700 24px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(i + 1), x + 34, y + 35);
  }
  return save(canvas, "avatar_list");
}
