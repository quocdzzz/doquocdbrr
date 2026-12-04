// Full visual Bento-grid Menu image for ^menu: displays every category & all commands in one crisp PNG.
import { createCanvas, registerFont } from "canvas";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { drawCornerBrackets, drawCyberGrid, drawGlassBox, drawGlowOrb, drawLuxuryBeams, drawRoyalStage, drawVignette } from "./canvas-fx.js";

const fontFile = (name) => fileURLToPath(new URL(`../../assets/fonts/${name}`, import.meta.url));
try { registerFont(fontFile("BeVietnamPro-Bold.ttf"), { family: "BeVietnamMenu", weight: "700" }); } catch {}
try { registerFont(fontFile("jetbrains-mono.extrabold-extbd.ttf"), { family: "JetBrainsMenu", weight: "800" }); } catch {}
try { registerFont(fontFile("NotoSans-Bold.ttf"), { family: "NotoMenu" }); } catch {}

const FONT_UI = "BeVietnamMenu, NotoMenu, Arial";
const FONT_MONO = "JetBrainsMenu, NotoMenu, Arial";

const GOLD_A = "#f6d896";
const GOLD_B = "#be8e42";
const TEXT = "#faf7f2";
const MUTED = "#aaa39a";

const CATEGORY_COLORS = {
  system: "#f59e0b",
  shop: "#f59e0b",
  ai: "#38bdf8",
  tool: "#a78bfa",
  info: "#34d399",
  media: "#fb7185",
  game_reg: "#10b981",
  game_daily: "#eab308",
  game: "#f97316",
  minigame: "#22d3ee",
  admin_buff: "#d946ef",
  admin: "#ef4444",
};

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fit(ctx, text, maxW) {
  let s = String(text ?? "");
  while (s.length > 1 && ctx.measureText(s).width > maxW) s = s.slice(0, -2) + "…";
  return s;
}

/** Measures pill rows for a list of command names inside `innerW`. */
function layoutPills(ctx, names, innerW, pillH = 34, gapX = 10, gapY = 10) {
  ctx.font = `700 18px ${FONT_MONO}`;
  const rows = [];
  let row = [];
  let x = 0;
  for (const name of names) {
    const w = Math.ceil(ctx.measureText(name).width) + 22;
    if (row.length && x + w > innerW) {
      rows.push(row);
      row = [];
      x = 0;
    }
    row.push({ name, x, w });
    x += w + gapX;
  }
  if (row.length) rows.push(row);
  const height = rows.length ? rows.length * pillH + (rows.length - 1) * gapY : pillH;
  return { rows, height, pillH, gapY };
}

/**
 * Renders the full categorized ^menu Bento-grid PNG.
 * @param {{
 *   botName: string, prefix: string, userName: string, totalCount: number,
 *   sections: { key: string, title: string, commands: string[] }[],
 *   footer: string
 * }} opts
 * @returns {Promise<string>} PNG path (caller deletes it)
 */
export async function createMenuImage({ botName, prefix, userName, totalCount, sections, footer }) {
  const W = 1380;
  const PAD = 36;
  const COL_GAP = 24;
  const ROW_GAP = 22;
  const COL_W = (W - PAD * 2 - COL_GAP) / 2;
  const CARD_PAD = 22;
  const CARD_HEAD = 56;
  const HEADER_H = 176;
  const FOOTER_H = 74;

  // Measure canvas first to compute exact height
  const probe = createCanvas(10, 10).getContext("2d");
  const measured = sections.map((sec) => {
    const layout = layoutPills(probe, sec.commands, COL_W - CARD_PAD * 2);
    return { ...sec, layout, cardH: CARD_HEAD + layout.height + CARD_PAD };
  });

  // Pack cards greedily into 2 balanced columns
  const colY = [HEADER_H, HEADER_H];
  const placed = [];
  for (const item of measured) {
    const col = colY[0] <= colY[1] ? 0 : 1;
    const x = PAD + col * (COL_W + COL_GAP);
    const y = colY[col];
    placed.push({ ...item, x, y });
    colY[col] += item.cardH + ROW_GAP;
  }
  const H = Math.max(colY[0], colY[1]) + FOOTER_H + 14;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Royal 3D Casino Velvet & Gold Stage
  drawRoyalStage(ctx, W, H, {
    topColor: "#3d0e1a",
    midColor: "#1b0b12",
    botColor: "#090608",
    glowColor: "rgba(251,191,36,0.34)",
  });

  // Header panel
  drawGlassBox(ctx, PAD, 26, W - PAD * 2, HEADER_H - 46, GOLD_A, {
    fillTop: "rgba(48, 36, 23, 0.94)",
    fillBot: "rgba(24, 19, 15, 0.95)",
    radius: 24,
    strokeAlpha: "88",
    lineWidth: 2,
  });

  // Header text
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const titleGrad = ctx.createLinearGradient(0, 48, 0, 102);
  titleGrad.addColorStop(0, GOLD_A);
  titleGrad.addColorStop(1, GOLD_B);
  ctx.fillStyle = titleGrad;
  ctx.font = `700 42px ${FONT_UI}`;
  ctx.fillText(fit(ctx, `MENU LỆNH • ${botName.toUpperCase()}`, W - PAD * 2 - 420), PAD + 32, 86);

  ctx.fillStyle = MUTED;
  ctx.font = `700 20px ${FONT_UI}`;
  const nowStr = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
  ctx.fillText(fit(ctx, `Xin chào ${userName}  |  ${nowStr}`, W - PAD * 2 - 420), PAD + 32, 124);

  // Header stat badges on right
  const badges = [
    { label: "PREFIX", value: prefix },
    { label: "TỔNG LỆNH", value: String(totalCount) },
  ];
  badges.forEach((b, idx) => {
    const bw = 158, bh = 74;
    const bx = W - PAD - 28 - (badges.length - idx) * (bw + 14) + 14;
    const by = 54;
    roundRect(ctx, bx, by, bw, bh, 16);
    ctx.fillStyle = "rgba(246, 216, 150, 0.12)";
    ctx.fill();
    ctx.strokeStyle = "rgba(246, 216, 150, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = MUTED;
    ctx.font = `700 14px ${FONT_UI}`;
    ctx.fillText(b.label, bx + bw / 2, by + 26);
    ctx.fillStyle = GOLD_A;
    ctx.font = `800 28px ${FONT_MONO}`;
    ctx.fillText(b.value, bx + bw / 2, by + 60);
  });

  // Draw category cards
  for (const item of placed) {
    const accent = CATEGORY_COLORS[item.key] || GOLD_A;
    const { x, y, cardH } = item;

    drawGlassBox(ctx, x, y, COL_W, cardH, accent, {
      fillTop: "rgba(28, 24, 22, 0.94)",
      fillBot: "rgba(15, 13, 12, 0.96)",
      radius: 20,
      strokeAlpha: "42",
    });

    // Accent bar on left of section header with glow
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = 10;
    roundRect(ctx, x + CARD_PAD, y + 18, 6, 26, 3);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.restore();

    // Section title & count pill
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = TEXT;
    ctx.font = `700 23px ${FONT_UI}`;
    ctx.fillText(fit(ctx, item.title, COL_W - 160), x + CARD_PAD + 18, y + 39);

    const cntText = `${item.commands.length} lệnh`;
    ctx.font = `700 16px ${FONT_UI}`;
    const cw = ctx.measureText(cntText).width + 24;
    roundRect(ctx, x + COL_W - CARD_PAD - cw, y + 17, cw, 28, 14);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.textAlign = "center";
    ctx.fillText(cntText, x + COL_W - CARD_PAD - cw / 2, y + 37);

    // Command pills
    const startY = y + CARD_HEAD;
    ctx.font = `700 18px ${FONT_MONO}`;
    item.layout.rows.forEach((row, rIdx) => {
      const py = startY + rIdx * (item.layout.pillH + item.layout.gapY);
      for (const pill of row) {
        const px = x + CARD_PAD + pill.x;
        roundRect(ctx, px, py, pill.w, item.layout.pillH, 10);
        ctx.fillStyle = "rgba(255,255,255,0.055)";
        ctx.fill();
        ctx.strokeStyle = `${accent}55`;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = TEXT;
        ctx.fillText(pill.name, px + pill.w / 2, py + item.layout.pillH / 2 + 1);
      }
    });
  }

  // Footer banner
  const fy = H - FOOTER_H + 8;
  roundRect(ctx, PAD, fy, W - PAD * 2, 46, 14);
  ctx.fillStyle = "rgba(246, 216, 150, 0.08)";
  ctx.fill();
  ctx.strokeStyle = "rgba(246, 216, 150, 0.28)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = GOLD_A;
  ctx.font = `700 19px ${FONT_UI}`;
  ctx.fillText(fit(ctx, footer, W - PAD * 2 - 36), W / 2, fy + 24);

  const outDir = path.resolve("./assets/temp");
  await fs.mkdir(outDir, { recursive: true });
  const filePath = path.join(outDir, `menu_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`);
  await fs.writeFile(filePath, canvas.toBuffer("image/png"));
  return filePath;
}
