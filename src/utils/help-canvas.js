// Help menu image, ported from the old botzalo (src/utils/canvas/help.js): same layout and colours.
import { createCanvas, registerFont } from "canvas";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { drawCornerBrackets, drawCyberGrid, drawDiamondDivider, drawGlassBox, drawGlowOrb, drawLuxuryBeams, drawRoyalStage, drawVignette } from "./canvas-fx.js";

const fontFile = (name) => fileURLToPath(new URL(`../../assets/fonts/${name}`, import.meta.url));
try { registerFont(fontFile("jetbrains-mono.extrabold-extbd.ttf"), { family: "JetBrainsMonoExtraBold", weight: "800" }); } catch (e) { console.warn("[font] help:", e.message); }
try { registerFont(fontFile("NotoSans-Bold.ttf"), { family: "NotoSansB" }); } catch {}
const FONT = "JetBrainsMonoExtraBold, NotoSansB, Arial";

const C_TITLE = "rgba(250,247,242,1)";
const C_CMD = "rgba(248,245,240,1)";
const C_DESC = "rgba(170,163,154,1)";
const C_INDEX = "rgba(255,252,247,0.92)";
const C_CARD = "rgba(24,20,18,0.72)";
const C_EDGE = "rgba(255,255,255,0.10)";
const GOLD_A = "rgba(243,211,140,1)";
const SECTIONS = { member: [96, 165, 250], admin: [239, 138, 92] };

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function clampText(ctx, text, maxWidth) {
  const out = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!out || ctx.measureText(out).width <= maxWidth) return out;
  let cut = out;
  while (cut.length > 1 && ctx.measureText(cut + "…").width > maxWidth) cut = cut.slice(0, -1);
  return cut.trimEnd() + "…";
}

// node-canvas has no emoji font: emoji would render as boxes.
const noEmoji = (text) => String(text || "").replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();

function drawBackground(ctx, W, H) {
  drawRoyalStage(ctx, W, H, {
    topColor: "#3a0d18",
    midColor: "#1b0b12",
    botColor: "#090608",
    glowColor: "rgba(251,191,36,0.34)",
  });
}

function drawSectionHeader(ctx, label, [r, g, b], x, y, w) {
  ctx.save();
  ctx.shadowColor = `rgba(${r},${g},${b},0.8)`;
  ctx.shadowBlur = 10;
  roundRectPath(ctx, x, y - 22, 6, 30, 3);
  ctx.fillStyle = `rgba(${r},${g},${b},0.95)`;
  ctx.fill();
  ctx.restore();
  ctx.font = `800 30px ${FONT}`;
  ctx.fillStyle = `rgba(${Math.min(255, r + 40)},${Math.min(255, g + 40)},${Math.min(255, b + 40)},1)`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(clampText(ctx, label, w - 24), x + 18, y);
}

function drawCommandCard(ctx, row, index, [r, g, b], x, y, w, h) {
  drawGlassBox(ctx, x, y, w, h, `rgb(${r},${g},${b})`, {
    fillTop: "rgba(30,26,24,0.88)",
    fillBot: "rgba(17,14,13,0.94)",
    radius: 15,
    strokeAlpha: "35",
  });

  const cy = y + h / 2;
  const badgeR = 22;
  const badgeCx = x + 34;
  ctx.beginPath();
  ctx.arc(badgeCx, cy, badgeR, 0, Math.PI * 2);
  ctx.fillStyle = `rgba(${r},${g},${b},0.20)`;
  ctx.fill();
  const ring = ctx.createLinearGradient(badgeCx - badgeR, cy - badgeR, badgeCx + badgeR, cy + badgeR);
  ring.addColorStop(0, GOLD_A);
  ring.addColorStop(1, `rgba(${r},${g},${b},0.95)`);
  ctx.strokeStyle = ring;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.font = `800 ${index >= 100 ? 17 : 20}px ${FONT}`;
  ctx.fillStyle = C_INDEX;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(index), badgeCx, cy + 1);

  const textX = badgeCx + badgeR + 20;
  const maxTW = x + w - textX - 20;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const cmdText = String(row.command || "—");
  let cmdSize = 25;
  for (const s of [25, 22, 19, 17]) {
    ctx.font = `800 ${s}px ${FONT}`;
    cmdSize = s;
    if (ctx.measureText(cmdText).width <= maxTW) break;
  }
  ctx.font = `800 ${cmdSize}px ${FONT}`;
  ctx.fillStyle = GOLD_A;
  ctx.fillText(clampText(ctx, cmdText, maxTW), textX, cy - 5);
  ctx.font = `800 19px ${FONT}`;
  ctx.fillStyle = C_DESC;
  ctx.fillText(clampText(ctx, row.description, maxTW), textX, cy + 24);
}

/**
 * @param {{title: string, members: {command, description}[], adminTitle?: string, admins?: {command, description}[]}} content
 * @returns {Promise<string>} PNG path (caller deletes it)
 */
export async function createHelpImage({ title, members, adminTitle = "Lệnh quản trị", admins = [] }) {
  const W = 1180, PAD = 34, COL_GAP = 20, ROW_GAP = 13, CARD_H = 92, HEAD_H = 56, SECTION_GAP = 24, TITLE_H = 96, cols = 2;
  const colW = (W - PAD * 2 - COL_GAP * (cols - 1)) / cols;
  const sectionHeight = (rows) => {
    const gridRows = Math.max(1, Math.ceil(rows.length / cols));
    return HEAD_H + gridRows * CARD_H + (gridRows - 1) * ROW_GAP;
  };
  const H = TITLE_H + sectionHeight(members) + (admins.length ? SECTION_GAP + sectionHeight(admins) : 0) + PAD;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  drawBackground(ctx, W, H);

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `800 40px ${FONT}`;
  ctx.fillStyle = C_TITLE;
  ctx.fillText(clampText(ctx, noEmoji(title) || "DANH SÁCH LỆNH", W - PAD * 2), W / 2, 66);
  drawDiamondDivider(ctx, W / 2 - 190, W / 2 + 190, 82, GOLD_A);

  const drawSection = (rows, accent, label, topY) => {
    const gridRows = Math.max(1, Math.ceil(rows.length / cols));
    drawSectionHeader(ctx, label, accent, PAD, topY + 32, W - PAD * 2);
    const gridTop = topY + HEAD_H;
    rows.forEach((row, i) => {
      const x = PAD + Math.floor(i / gridRows) * (colW + COL_GAP);
      const y = gridTop + (i % gridRows) * (CARD_H + ROW_GAP);
      drawCommandCard(ctx, row, i + 1, accent, x, y, colW, CARD_H);
    });
    return gridTop + gridRows * CARD_H + (gridRows - 1) * ROW_GAP;
  };
  let y = drawSection(members, SECTIONS.member, "Thành Viên", TITLE_H);
  if (admins.length) drawSection(admins, SECTIONS.admin, noEmoji(adminTitle) || "Admin", y + SECTION_GAP);

  const outDir = path.resolve("./assets/temp");
  await fs.mkdir(outDir, { recursive: true });
  const filePath = path.join(outDir, `help_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`);
  await fs.writeFile(filePath, canvas.toBuffer("image/png"));
  return filePath;
}
