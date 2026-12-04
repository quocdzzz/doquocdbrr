// Rich Canvas Visual Engine for all registered & free mini-games.
// Uses bundled BeVietnamPro + JetBrainsMono + NotoSans fonts and crisp vector artwork (zero broken emoji boxes).
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage, registerFont } from "canvas";
import { tempDir } from "./io-json.js";
import { randomIDTemp } from "./format-util.js";
import { deleteFile } from "./util.js";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { drawCornerBrackets, drawCyberGrid, drawDiamondDivider, drawFullSceneArt, drawGlassBox, drawGlowOrb, drawGoldCoin3D, drawLuxuryBeams, drawRoyalStage, drawStarGlint, drawVignette, ensureGameArtLoaded } from "./canvas-fx.js";
import { formatShortMoney } from "./money.js";

const fontFile = (name) => fileURLToPath(new URL(`../../assets/fonts/${name}`, import.meta.url));
try { registerFont(fontFile("BeVietnamPro-Bold.ttf"), { family: "GameUI", weight: "700" }); } catch {}
try { registerFont(fontFile("jetbrains-mono.extrabold-extbd.ttf"), { family: "GameMono", weight: "800" }); } catch {}
try { registerFont(fontFile("NotoSans-Bold.ttf"), { family: "GameFallback", weight: "700" }); } catch {}

export const FONT_UI = "GameUI, GameFallback, Arial";
export const FONT_MONO = "GameMono, GameFallback, Arial";

const PALETTE = {
  bgDark: "#0b0c10",
  bgCard: "rgba(22, 24, 34, 0.92)",
  goldA: "#fde08d",
  goldB: "#c88a2b",
  cyan: "#22d3ee",
  emerald: "#2ecc71",
  crimson: "#ff5c6c",
  amber: "#f59e0b",
  violet: "#a78bfa",
  text: "#f8fafc",
  muted: "#94a3b8",
  border: "rgba(255,255,255,0.10)",
};

const stripEmoji = (s) =>
  String(s ?? "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0E}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

function roundRect(c, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

function fit(c, text, maxW) {
  let s = stripEmoji(text);
  while (s.length > 1 && c.measureText(s).width > maxW) s = s.slice(0, -2) + "…";
  return s;
}

function wrapLines(c, text, maxW, maxLines = 3) {
  const words = stripEmoji(text).split(" ").filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (c.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(fit(c, cur, maxW));
  return lines.slice(0, maxLines);
}

function drawBackdrop(c, W, H, topColor = "#3a0d18", botColor = "#090608", glowColor = "rgba(251,191,36,0.34)", art = "casino", artOpacity = 0.88) {
  drawRoyalStage(c, W, H, {
    topColor,
    midColor: "#1b0b12",
    botColor,
    glowColor,
    art,
    artOpacity,
  });
}

function drawPill(c, x, y, w, h, text, { bg = "rgba(255,255,255,0.08)", stroke = "rgba(255,255,255,0.18)", color = PALETTE.text, fontSize = 18, mono = false } = {}) {
  roundRect(c, x, y, w, h, h / 2);
  c.fillStyle = bg;
  c.fill();
  roundRect(c, x + 6, y + 2, Math.max(8, w - 12), Math.max(3, h * 0.34), h / 4);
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

function drawHeader(c, W, title, subtitle = "", badgeText = "", badgeColor = PALETTE.goldA) {
  const hh = subtitle ? 74 : 54;
  drawGlassBox(c, 32, 30, W - 64, hh, badgeColor || "#fbbf24", {
    fillTop: "rgba(92, 18, 32, 0.88)",
    fillBot: "rgba(24, 9, 14, 0.94)",
    radius: 16,
    shadow: true,
    strokeAlpha: "bb",
    lineWidth: 2,
  });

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
    drawPill(c, W - 46 - bw, 30 + (hh - 36) / 2, bw, 36, badgeText, {
      bg: `${badgeColor}33`,
      stroke: badgeColor,
      color: "#fffbeb",
      fontSize: 15,
    });
  }
  drawDiamondDivider(c, 40, W - 40, subtitle ? 113 : 92, "#fbbf24");
}

function drawProgressBar(c, x, y, w, h, ratio, fillA, fillB, label = "") {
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

async function saveCanvas(canvas, prefix = "game") {
  await fs.mkdir(tempDir, { recursive: true });
  const out = path.join(tempDir, `${prefix}_${randomIDTemp()}.png`);
  await fs.writeFile(out, canvas.toBuffer("image/png", { compressionLevel: 3, filters: canvas.PNG_FILTER_NONE }));
  return out;
}

/** Unified sender: renders canvas to temp PNG, sends with caption, cleans up, returns sendMessage result, falls back to text on error. */
export async function sendGameCanvas(ctx, renderFn, caption) {
  let out = null;
  try {
    await ensureGameArtLoaded();
    out = await renderFn();
    return await sendMessageImageNotQuote(
      ctx.api,
      { message: caption },
      ctx.message.threadId,
      out,
      0,
      true,
      false,
      ctx.message.type,
    );
  } catch {
    return await ctx.ok(caption);
  } finally {
    await deleteFile(out);
  }
}

// =========================================================================
// VECTOR PRIMITIVES: PLAYING CARDS, SUITS, DICE, MASCOTS, PICTOGRAMS
// =========================================================================
function suitCode(suitStr) {
  if (String(suitStr).includes("♥") || suitStr === "H") return "H";
  if (String(suitStr).includes("♦") || suitStr === "D") return "D";
  if (String(suitStr).includes("♣") || suitStr === "C") return "C";
  return "S";
}

function drawSuitIcon(c, code, cx, cy, sz, color) {
  c.save();
  c.fillStyle = color;
  c.beginPath();
  if (code === "D") {
    c.moveTo(cx, cy - sz);
    c.lineTo(cx + sz * 0.78, cy);
    c.lineTo(cx, cy + sz);
    c.lineTo(cx - sz * 0.78, cy);
    c.closePath();
    c.fill();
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
    c.beginPath();
    c.moveTo(cx, cy + sz * 0.15);
    c.lineTo(cx + sz * 0.38, cy + sz * 0.95);
    c.lineTo(cx - sz * 0.38, cy + sz * 0.95);
    c.closePath();
    c.fill();
  } else {
    // Club
    const r = sz * 0.42;
    c.arc(cx, cy - r * 0.85, r, 0, Math.PI * 2);
    c.arc(cx - r * 0.95, cy + r * 0.25, r, 0, Math.PI * 2);
    c.arc(cx + r * 0.95, cy + r * 0.25, r, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(cx, cy + r * 0.2);
    c.lineTo(cx + sz * 0.35, cy + sz * 0.98);
    c.lineTo(cx - sz * 0.35, cy + sz * 0.98);
    c.closePath();
    c.fill();
  }
  c.restore();
}

function drawPlayingCard(c, x, y, w, h, card, { faceDown = false, highlight = false } = {}) {
  c.save();
  c.shadowColor = "rgba(0,0,0,0.45)";
  c.shadowBlur = 14;
  c.shadowOffsetY = 6;
  roundRect(c, x, y, w, h, 12);
  if (faceDown) {
    const bg = c.createLinearGradient(x, y, x + w, y + h);
    bg.addColorStop(0, "#7c1d2e");
    bg.addColorStop(1, "#3b0d17");
    c.fillStyle = bg;
    c.fill();
    c.restore();
    roundRect(c, x + 7, y + 7, w - 14, h - 14, 8);
    c.strokeStyle = PALETTE.goldA;
    c.lineWidth = 2;
    c.stroke();
    // Diamond lattice inside card back
    c.fillStyle = "rgba(253,224,141,0.35)";
    drawSuitIcon(c, "D", x + w / 2, y + h / 2, Math.min(w, h) * 0.2, "rgba(253,224,141,0.55)");
    return;
  }

  const face = c.createLinearGradient(x, y, x, y + h);
  face.addColorStop(0, "#ffffff");
  face.addColorStop(1, "#f1ede4");
  c.fillStyle = face;
  c.fill();
  c.restore();

  roundRect(c, x, y, w, h, 12);
  c.strokeStyle = highlight ? PALETTE.goldA : "rgba(0,0,0,0.18)";
  c.lineWidth = highlight ? 3.5 : 1.5;
  c.stroke();

  const code = suitCode(card.suit);
  const red = code === "H" || code === "D";
  const ink = red ? "#d62828" : "#14161f";

  c.fillStyle = ink;
  c.textAlign = "left";
  c.textBaseline = "top";
  c.font = `800 ${Math.round(w * 0.28)}px ${FONT_MONO}`;
  c.fillText(String(card.rank), x + w * 0.11, y + h * 0.08);
  drawSuitIcon(c, code, x + w * 0.21, y + h * 0.34, w * 0.11, ink);
  drawSuitIcon(c, code, x + w * 0.54, y + h * 0.56, w * 0.25, ink);
}

export function drawDie3D(c, cx, cy, sz, val, glowColor = null) {
  const x = cx - sz / 2, y = cy - sz / 2;
  const rad = Math.round(sz * 0.21);
  c.save();
  c.shadowColor = glowColor || "rgba(0,0,0,0.62)";
  c.shadowBlur = glowColor ? 26 : 18;
  c.shadowOffsetY = 6;
  roundRect(c, x, y, sz, sz, rad);
  const face = c.createLinearGradient(x, y, x + sz, y + sz);
  face.addColorStop(0, "#ffffff");
  face.addColorStop(0.55, "#faf5eb");
  face.addColorStop(1, "#dfd4c0");
  c.fillStyle = face;
  c.fill();
  c.restore();

  // Top glossy specular highlight
  roundRect(c, x + sz * 0.08, y + sz * 0.06, sz * 0.84, sz * 0.26, rad * 0.6);
  const spec = c.createLinearGradient(x, y, x, y + sz * 0.32);
  spec.addColorStop(0, "rgba(255,255,255,0.78)");
  spec.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = spec;
  c.fill();

  // Inner carved face rim + gold outer trim
  roundRect(c, x + 3, y + 3, sz - 6, sz - 6, Math.max(4, rad - 2));
  c.strokeStyle = "rgba(255,255,255,0.65)";
  c.lineWidth = 1.2;
  c.stroke();
  roundRect(c, x, y, sz, sz, rad);
  c.strokeStyle = glowColor || PALETTE.goldB;
  c.lineWidth = 2.8;
  c.stroke();

  const pipMap = {
    1: [[0, 0]],
    2: [[-1, -1], [1, 1]],
    3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  };
  const off = sz * 0.25;
  const r = val === 1 ? sz * 0.145 : sz * 0.098;
  for (const [px, py] of pipMap[val] || pipMap[1]) {
    const px0 = cx + px * off;
    const py0 = cy + py * off;
    const isRed = val === 1 || val === 4;
    const pg = c.createRadialGradient(px0 - r * 0.28, py0 - r * 0.28, r * 0.1, px0, py0, r);
    pg.addColorStop(0, isRed ? "#ff4d5a" : "#3a4056");
    pg.addColorStop(1, isRed ? "#9b111e" : "#0e1018");
    c.beginPath();
    c.arc(px0, py0, r, 0, Math.PI * 2);
    c.fillStyle = pg;
    c.fill();
    // Tiny specular dot inside each pip
    c.beginPath();
    c.arc(px0 - r * 0.28, py0 - r * 0.28, Math.max(1.2, r * 0.22), 0, Math.PI * 2);
    c.fillStyle = "rgba(255,255,255,0.42)";
    c.fill();
  }
}

// =========================================================================
// 1. GAME HUB, REGISTER PROFILE, DAILY, LEADERBOARD
// =========================================================================
export async function renderGameHubCard({ prefix = "!", player = null, userName = "Bạn", regGames = [], miniGames = [], rankTitle = "", isAdmin = false }) {
  const maxRows = Math.max(7, Math.ceil(Math.max(regGames.length, miniGames.length) / 2));
  const pillH = 38, gapY = 8, startOffset = 86, padBot = 18;
  const colH = startOffset + maxRows * pillH + (maxRows - 1) * gapY + padBot;
  const W = 1320, H = Math.max(842, 360 + colH + 78);
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#17111e", "#090a0f", "rgba(253,224,141,0.20)");
  drawHeader(c, W, "TRUNG TÂM GAME VNĐ & MINIGAME", `Chào ${userName} • Tách riêng Đăng Ký, Daily, Buff Admin & 2 Nhóm Game`, `${regGames.length + miniGames.length} TRÒ CHƠI`, PALETTE.goldA);

  // Status banner
  const sy = 126, sh = 108;
  roundRect(c, 40, sy, W - 80, sh, 20);
  if (player) {
    const g = c.createLinearGradient(40, sy, W - 40, sy + sh);
    g.addColorStop(0, "rgba(56, 38, 18, 0.92)");
    g.addColorStop(1, "rgba(22, 20, 28, 0.94)");
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = "rgba(253,224,141,0.55)";
    c.lineWidth = 2;
    c.stroke();

    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = PALETTE.goldA;
    c.font = `700 24px ${FONT_UI}`;
    c.fillText(fit(c, `${player.name || userName}  •  Lv.${player.level} (${rankTitle})`, 520), 66, sy + 42);
    c.fillStyle = PALETTE.muted;
    c.font = `700 17px ${FONT_UI}`;
    c.fillText(`Thắng: ${player.wins}  |  Thua: ${player.losses}  |  Điểm danh: ${prefix}daily  |  Hồ sơ: ${prefix}hoso`, 66, sy + 78);

    const boxes = [
      { label: "VÍ GAME VNĐ", val: `${formatShortMoney(player.coins)}`, col: PALETTE.goldA },
      { label: "NGÂN HÀNG", val: `${formatShortMoney(player.bank)}`, col: PALETTE.cyan },
    ];
    boxes.forEach((b, i) => {
      const bx = W - 40 - 20 - (2 - i) * 205 + 15;
      roundRect(c, bx, sy + 15, 190, 78, 14);
      c.fillStyle = "rgba(255,255,255,0.06)";
      c.fill();
      c.strokeStyle = `${b.col}55`;
      c.lineWidth = 1.5;
      c.stroke();
      c.textAlign = "center";
      c.fillStyle = PALETTE.muted;
      c.font = `700 13px ${FONT_UI}`;
      c.fillText(b.label, bx + 95, sy + 39);
      c.fillStyle = b.col;
      c.font = `800 22px ${FONT_MONO}`;
      c.fillText(fit(c, b.val, 174), bx + 95, sy + 73);
    });
  } else {
    const g = c.createLinearGradient(40, sy, W - 40, sy + sh);
    g.addColorStop(0, "rgba(18, 44, 58, 0.92)");
    g.addColorStop(1, "rgba(26, 22, 36, 0.94)");
    c.fillStyle = g;
    c.fill();
    c.strokeStyle = "rgba(34,211,238,0.55)";
    c.lineWidth = 2;
    c.stroke();

    c.textAlign = "left";
    c.fillStyle = PALETTE.cyan;
    c.font = `700 24px ${FONT_UI}`;
    c.fillText("BẠN CHƯA ĐĂNG KÝ TÀI KHOẢN GAME VNĐ", 66, sy + 44);
    c.fillStyle = PALETTE.text;
    c.font = `700 18px ${FONT_UI}`;
    c.fillText(`Gõ ${prefix}dangky để nhận ngay 50.000 VNĐ mở khóa toàn bộ Game Cược & RPG!`, 66, sy + 78);
    drawPill(c, W - 260, sy + 30, 200, 48, `${prefix}dangky`, {
      bg: "rgba(253,224,141,0.18)", stroke: PALETTE.goldA, color: PALETTE.goldA, fontSize: 22, mono: true,
    });
  }

  // 3 Separated Highlight Modules: Mục Đăng Ký Game | Mục Daily Hằng Ngày | Mục Buff Tiền (Admin)
  const modY = 250, modH = 92, modW = (W - 80 - 32) / 3;
  const mods = [
    {
      title: "MỤC ĐĂNG KÝ GAME",
      cmd: `${prefix}dangky  |  ${prefix}hoso`,
      sub: "Tặng 50.000 VNĐ khởi nghiệp & hồ sơ",
      accent: "#10b981",
    },
    {
      title: "MỤC DAILY HẰNG NGÀY",
      cmd: `${prefix}daily`,
      sub: "Nhận 25.000+ VNĐ & +50 XP mỗi 24h",
      accent: "#eab308",
    },
    {
      title: "MỤC BUFF TIỀN (ADMIN)",
      cmd: `${prefix}bufftien @tag <tiền>`,
      sub: isAdmin ? "Cộng / Trừ / Set / All VNĐ toàn server" : "Chỉ Admin • Cộng / Trừ / Set VNĐ",
      accent: "#d946ef",
    },
  ];
  mods.forEach((m, i) => {
    const mx = 40 + i * (modW + 16);
    drawGlassBox(c, mx, modY, modW, modH, m.accent, { fillTop: `${m.accent}1f`, fillBot: "rgba(16,18,28,0.92)", radius: 16, strokeAlpha: "88" });

    c.fillStyle = m.accent;
    roundRect(c, mx + 16, modY + 12, 42, 3.5, 2);
    c.fill();
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = m.accent;
    c.font = `700 14px ${FONT_UI}`;
    c.fillText(m.title, mx + 16, modY + 34);
    c.fillStyle = PALETTE.text;
    c.font = `800 18px ${FONT_MONO}`;
    c.fillText(fit(c, m.cmd, modW - 32), mx + 16, modY + 60);
    c.fillStyle = PALETTE.muted;
    c.font = `700 13px ${FONT_UI}`;
    c.fillText(fit(c, m.sub, modW - 32), mx + 16, modY + 80);
  });

  // Two columns: Left = Bắt buộc đăng ký, Right = Mini-game không cần đăng ký
  const colY = 360, colW = (W - 104) / 2;
  const cols = [
    {
      x: 40,
      title: "GAME BẮT BUỘC ĐĂNG KÝ (VNĐ)",
      sub: `Cần ${prefix}dangky • Cược VNĐ & Lưu Tiến Trình`,
      accent: "#f97316",
      badge: `${regGames.length} LỆNH`,
      items: regGames,
    },
    {
      x: 40 + colW + 24,
      title: "MINI-GAME KHÔNG CẦN ĐĂNG KÝ",
      sub: "Chơi ngay 100% miễn phí • Đã đăng ký vẫn thưởng VNĐ!",
      accent: "#22d3ee",
      badge: `${miniGames.length} LỆNH`,
      items: miniGames,
    },
  ];

  for (const col of cols) {
    drawGlassBox(c, col.x, colY, colW, colH, col.accent, { radius: 22, strokeAlpha: "66" });

    roundRect(c, col.x + 20, colY + 20, 6, 44, 3);
    c.fillStyle = col.accent;
    c.fill();

    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = PALETTE.text;
    c.font = `700 22px ${FONT_UI}`;
    c.fillText(col.title, col.x + 36, colY + 42);
    c.fillStyle = PALETTE.muted;
    c.font = `700 14px ${FONT_UI}`;
    c.fillText(fit(c, col.sub, colW - 150), col.x + 36, colY + 64);
    drawPill(c, col.x + colW - 114, colY + 22, 94, 30, col.badge, {
      bg: `${col.accent}22`, stroke: `${col.accent}88`, color: col.accent, fontSize: 13,
    });

    const padX = 20, startY = colY + 86, pillW = (colW - padX * 2 - 12) / 2;
    col.items.forEach((item, idx) => {
      const r = Math.floor(idx / 2), cc = idx % 2;
      const px = col.x + padX + cc * (pillW + 12);
      const py = startY + r * (pillH + gapY);
      drawGlassBox(c, px, py, pillW, pillH, col.accent, {
        fillTop: "rgba(255,255,255,0.065)",
        fillBot: "rgba(255,255,255,0.025)",
        radius: 10,
        shadow: false,
        strokeAlpha: "48",
        lineWidth: 1.2,
      });

      const labelCmd = `${prefix}${item.cmd}`;
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillStyle = col.accent;
      c.font = `800 15px ${FONT_MONO}`;
      const cmdW = c.measureText(labelCmd).width;
      c.fillText(labelCmd, px + 12, py + pillH / 2 + 1);

      c.textAlign = "right";
      c.fillStyle = PALETTE.text;
      c.font = `700 13px ${FONT_UI}`;
      c.fillText(fit(c, item.tag, Math.max(55, pillW - 22 - cmdW - 10)), px + pillW - 10, py + pillH / 2 + 1);
    });
  }

  // Footer
  drawGlassBox(c, 40, H - 56, W - 80, 38, PALETTE.goldA, { fillTop: "rgba(253,224,141,0.11)", fillBot: "rgba(253,224,141,0.04)", radius: 12, shadow: false, strokeAlpha: "44" });
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(`Tiện ích: ${prefix}game top | ${prefix}game gui/rut <tiền> | ${prefix}game chuyen @tag <tiền> | ${prefix}giftcode <mã>`, W / 2, H - 37);

  return saveCanvas(canvas, "gamehub");
}

export async function renderPlayerProfileCard({ player, userName, rank, isNew = false, prefix = "!", avatar = "" }) {
  const W = 940, H = 520;
  const avImg = await loadAvatarSafe(avatar || player.avatar || "");
  await ensureGameArtLoaded();
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, isNew ? "#1c1a10" : "#2e0d1a", "#07080d", isNew ? "rgba(46,204,113,0.32)" : "rgba(253,224,141,0.34)", "royal_hall", 0.62);
  drawHeader(
    c, W,
    isNew ? "ĐĂNG KÝ TÀI KHOẢN GAME THÀNH CÔNG!" : "HỒ SƠ GAME THỦ VNĐ",
    isNew ? `Chào mừng ${userName} gia nhập đấu trường!` : `UID: ${player.uid}  •  Tiền game VNĐ tách biệt hoàn toàn ví nạp shop`,
    rank.title,
    rank.color,
  );

  // Hero glass banner behind avatar & XP bar
  drawGlassBox(c, 40, 128, W - 80, 162, rank.color, {
    fillTop: `${rank.color}18`,
    fillBot: "rgba(11,13,22,0.92)",
    radius: 22,
    strokeAlpha: "77",
    lineWidth: 1.8,
  });

  // Avatar medallion with glowing halo + Royal Crown
  const ax = 132, ay = 216, ar = 56;
  drawGlowOrb(c, ax, ay, ar + 42, `${rank.color}44`);
  drawRoyalCrown(c, ax, ay - ar - 14, 0.72);
  drawTopAvatar(c, ax, ay, ar, avImg, player.name || userName, "#fff8d6", rank.color, `${rank.color}88`);

  // Level pill overlapping bottom of avatar
  drawPill(c, ax - 36, ay + ar - 11, 72, 24, `Lv.${player.level}`, {
    bg: "#0b0d14",
    stroke: rank.color,
    color: rank.color,
    fontSize: 13,
    mono: true,
  });

  // Name & XP bar
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = "#ffffff";
  c.font = `700 32px ${FONT_UI}`;
  c.fillText(fit(c, player.name || userName, 460), 224, 192);

  const curLvXp = Math.pow(Math.max(0, player.level - 1), 2) * 100;
  const nextLvXp = Math.pow(player.level, 2) * 100;
  const xpRatio = nextLvXp > curLvXp ? (player.xp - curLvXp) / (nextLvXp - curLvXp) : 1;
  c.fillStyle = "#cbd5e1";
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(`Danh hiệu: ${rank.title}  •  Kinh nghiệm: ${player.xp} / ${nextLvXp} XP`, 224, 222);
  drawProgressBar(c, 224, 238, 650, 26, xpRatio, "#fde047", "#f59e0b", `${Math.round(Math.max(0, Math.min(1, xpRatio)) * 100)}% -> Lv.${player.level + 1}`);

  // 4 VIP Stat Cards
  const totalGames = player.wins + player.losses;
  const winRate = totalGames ? `${Math.round((player.wins / totalGames) * 100)}%` : "0%";
  const cards = [
    { label: "VÍ GAME VNĐ", val: formatShortMoney(player.coins), accent: PALETTE.goldA },
    { label: "NGÂN HÀNG", val: formatShortMoney(player.bank), accent: PALETTE.cyan },
    { label: "THẮNG / THUA", val: `${player.wins} / ${player.losses}`, accent: PALETTE.emerald },
    { label: "TỶ LỆ THẮNG", val: winRate, accent: PALETTE.violet },
  ];
  const cw = (W - 80 - 36) / 4;
  cards.forEach((item, i) => {
    const x = 40 + i * (cw + 12), y = 310;
    drawGlassBox(c, x, y, cw, 114, item.accent, {
      fillTop: `${item.accent}18`,
      fillBot: "rgba(11,13,20,0.96)",
      radius: 18,
      strokeAlpha: "88",
      lineWidth: 1.8,
    });
    drawGlowOrb(c, x + cw / 2, y + 78, 68, `${item.accent}24`);
    c.save();
    c.shadowColor = item.accent;
    c.shadowBlur = 8;
    c.fillStyle = item.accent;
    roundRect(c, x + cw / 2 - 28, y + 10, 56, 4, 2);
    c.fill();
    c.restore();
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillStyle = "#cbd5e1";
    c.font = `700 14px ${FONT_UI}`;
    c.fillText(item.label, x + cw / 2, y + 44);
    c.fillStyle = "#ffffff";
    c.font = `800 25px ${FONT_MONO}`;
    c.fillText(fit(c, item.val, cw - 20), x + cw / 2, y + 88);
  });

  // Footer
  drawGlassBox(c, 40, H - 64, W - 80, 42, PALETTE.goldA, { fillTop: "rgba(251,191,36,0.10)", fillBot: "rgba(10,12,18,0.92)", radius: 13, shadow: false, strokeAlpha: "44" });
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(
    isNew
      ? `Đã tặng 50.000 VNĐ khởi nghiệp! Gõ ${prefix}game để khám phá toàn bộ trò chơi & nhận quà daily.`
      : `Nông trại: ${player.farm?.plots || 4} ô đất  •  Cần câu: Lv.${player.fish?.rodLevel || 1}  •  Chiến binh Zacl: Lv.${player.warrior?.lv || 1}`,
    W / 2,
    H - 43,
  );
  return saveCanvas(canvas, "profile");
}

export async function renderDailyCard({ userName, reward, coins, level }) {
  const W = 780, H = 360;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#1c180f", "#090a0f", "rgba(46,204,113,0.28)");
  drawHeader(c, W, "ĐIỂM DANH NHẬN QUÀ HẰNG NGÀY", `Người chơi: ${userName} (Lv.${level})`, "+50 XP", PALETTE.emerald);

  // Vector Gift Box Icon + glow halo
  const gx = 148, gy = 226;
  drawGlowOrb(c, gx, gy, 95, "rgba(253,224,141,0.28)");
  roundRect(c, gx - 50, gy - 32, 100, 74, 12);
  c.fillStyle = "#e63946";
  c.fill();
  roundRect(c, gx - 58, gy - 54, 116, 26, 8);
  c.fillStyle = "#ff4d5a";
  c.fill();
  c.fillStyle = PALETTE.goldA;
  c.fillRect(gx - 10, gy - 54, 20, 96);
  c.fillRect(gx - 50, gy - 2, 100, 16);
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 6;
  c.beginPath();
  c.arc(gx - 16, gy - 64, 14, 0, Math.PI * 2);
  c.arc(gx + 16, gy - 64, 14, 0, Math.PI * 2);
  c.stroke();

  drawGlassBox(c, 238, 134, W - 278, 194, PALETTE.emerald, { radius: 20, strokeAlpha: "66" });
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText("PHẦN THƯỞNG HÔM NAY", 264, 174);
  c.fillStyle = PALETTE.emerald;
  c.font = `800 42px ${FONT_MONO}`;
  c.fillText(`+${formatShortMoney(reward)} VNĐ`, 264, 226);
  c.fillStyle = PALETTE.text;
  c.font = `700 20px ${FONT_UI}`;
  c.fillText(`Số dư hiện tại: ${formatShortMoney(coins)} VNĐ`, 264, 268);
  c.fillStyle = PALETTE.muted;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText("Quay lại sau 24 giờ để tiếp tục điểm danh & tăng thưởng!", 264, 304);
  return saveCanvas(canvas, "daily");
}

async function loadAvatarSafe(url) {
  if (!/^https?:\/\//i.test(url || "")) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(1200) });
    if (!res.ok) return null;
    return await loadImage(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null;
  }
}

function inferTopRank(level = 1, total = 0) {
  const lv = Number(level || 1);
  const t = Number(total || 0);
  if (t >= 10_000_000 || lv >= 30) return { title: "Thần Bài Huyền Thoại", color: "#fbbf24" };
  if (t >= 2_000_000 || lv >= 20) return { title: "Tỷ Phú VNĐ", color: "#f59e0b" };
  if (t >= 500_000 || lv >= 12) return { title: "Đại Gia Sòng Bạc", color: "#a78bfa" };
  if (t >= 150_000 || lv >= 6) return { title: "Cao Thủ Minigame", color: "#38bdf8" };
  if (lv >= 3) return { title: "Chiến Binh Tập Sự", color: "#34d399" };
  return { title: "Tân Thủ Khởi Nghiệp", color: "#cbd5e1" };
}

function fmtCompactVnd(n) {
  return formatShortMoney(n);
}

function drawRoyalCrown(c, cx, cy, scale = 1) {
  c.save();
  c.translate(cx, cy);
  c.scale(scale, scale);
  c.shadowColor = "rgba(251,191,36,0.85)";
  c.shadowBlur = 14;
  c.beginPath();
  c.moveTo(-24, 12);
  c.lineTo(-29, -8);
  c.lineTo(-13, 2);
  c.lineTo(0, -18);
  c.lineTo(13, 2);
  c.lineTo(29, -8);
  c.lineTo(24, 12);
  c.closePath();
  const g = c.createLinearGradient(0, -18, 0, 14);
  g.addColorStop(0, "#fff8d6");
  g.addColorStop(0.45, "#fbbf24");
  g.addColorStop(1, "#b45309");
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = "#fef3c7";
  c.lineWidth = 1.6;
  c.stroke();

  // Crown base band
  roundRect(c, -24, 11, 48, 6, 3);
  c.fillStyle = "#d97706";
  c.fill();
  c.strokeStyle = "#fde68a";
  c.lineWidth = 1;
  c.stroke();

  // Crown jewels
  const gems = [
    [-29, -10, "#fde047", 3.2],
    [0, -20, "#fb7185", 4],
    [29, -10, "#fde047", 3.2],
    [-11, 7, "#38bdf8", 2.4],
    [0, 5, "#fb7185", 2.8],
    [11, 7, "#38bdf8", 2.4],
  ];
  for (const [gx, gy, col, r] of gems) {
    c.beginPath();
    c.arc(gx, gy, r, 0, Math.PI * 2);
    c.fillStyle = col;
    c.fill();
  }
  c.restore();
}

function drawStarCrest(c, cx, cy, r, fillA, fillB, strokeCol) {
  c.save();
  c.translate(cx, cy);
  c.shadowColor = strokeCol;
  c.shadowBlur = 10;
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.46;
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = Math.cos(ang) * rad;
    const y = Math.sin(ang) * rad;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.closePath();
  const g = c.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, fillA);
  g.addColorStop(1, fillB);
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = strokeCol;
  c.lineWidth = 1.4;
  c.stroke();
  c.restore();
}

function drawTrophyEmblem(c, cx, cy, r = 24) {
  c.save();
  // Emblem circle
  drawGlowOrb(c, cx, cy, r + 18, "rgba(251,191,36,0.28)");
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  const bg = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  bg.addColorStop(0, "#3b2810");
  bg.addColorStop(1, "#16110b");
  c.fillStyle = bg;
  c.fill();
  c.strokeStyle = "#fbbf24";
  c.lineWidth = 2.2;
  c.stroke();

  // Trophy cup
  c.translate(cx, cy);
  const cupG = c.createLinearGradient(0, -14, 0, 14);
  cupG.addColorStop(0, "#fff8d6");
  cupG.addColorStop(0.5, "#fbbf24");
  cupG.addColorStop(1, "#b45309");
  c.fillStyle = cupG;
  c.strokeStyle = "#fde68a";
  c.lineWidth = 1.6;
  // Handles
  c.beginPath();
  c.arc(-10, -4, 5, Math.PI * 0.5, Math.PI * 1.5);
  c.stroke();
  c.beginPath();
  c.arc(10, -4, 5, -Math.PI * 0.5, Math.PI * 0.5);
  c.stroke();
  // Cup body
  c.beginPath();
  c.moveTo(-10, -11);
  c.lineTo(10, -11);
  c.quadraticCurveTo(9, 2, 0, 5);
  c.quadraticCurveTo(-9, 2, -10, -11);
  c.closePath();
  c.fill();
  // Stem & base
  c.fillRect(-2.5, 4, 5, 6);
  roundRect(c, -9, 10, 18, 4, 2);
  c.fill();
  c.restore();
}

function drawTopAvatar(c, cx, cy, r, img, name, ringA, ringB, glowCol) {
  c.save();
  // Outer glow ring
  c.shadowColor = glowCol;
  c.shadowBlur = 18;
  c.beginPath();
  c.arc(cx, cy, r + 4, 0, Math.PI * 2);
  const ringGrad = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  ringGrad.addColorStop(0, ringA);
  ringGrad.addColorStop(1, ringB);
  c.fillStyle = ringGrad;
  c.fill();
  c.restore();

  // Inner dark separator
  c.beginPath();
  c.arc(cx, cy, r + 1.2, 0, Math.PI * 2);
  c.fillStyle = "#0b0d14";
  c.fill();

  // Clipped avatar or stylish monogram
  c.save();
  c.beginPath();
  c.arc(cx, cy, r - 1, 0, Math.PI * 2);
  c.closePath();
  c.clip();
  if (img) {
    const iw = img.width || r * 2;
    const ih = img.height || r * 2;
    const scale = Math.max((r * 2) / iw, (r * 2) / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    c.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    const bg = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    bg.addColorStop(0, "#2f263b");
    bg.addColorStop(1, "#131622");
    c.fillStyle = bg;
    c.fillRect(cx - r, cy - r, r * 2, r * 2);
    // Subtle inner sheen
    const sheen = c.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 2, cx, cy, r);
    sheen.addColorStop(0, "rgba(255,255,255,0.18)");
    sheen.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = sheen;
    c.fillRect(cx - r, cy - r, r * 2, r * 2);

    const ch = (stripEmoji(name) || "G").charAt(0).toUpperCase() || "G";
    c.fillStyle = ringA;
    c.font = `700 ${Math.round(r * 0.92)}px ${FONT_UI}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(ch, cx, cy + 2);
  }
  c.restore();
}

export async function renderGameTopCard({ rows = [], callerUid = null, prefix = "!" }) {
  const listRows = rows.slice(0, 10);
  const top3Rows = listRows.slice(0, 3);
  const restRows = listRows.slice(3);

  const W = 1080;
  const podiumBottom = top3Rows.length ? 484 : 148;
  const restHeaderH = restRows.length ? 40 : 0;
  const restRowH = 66;
  const restGap = 10;
  const restBlockH = restRows.length ? restHeaderH + restRows.length * (restRowH + restGap) : 0;
  const footerH = 78;
  const H = podiumBottom + restBlockH + footerH + 16;

  // Preload avatars in parallel (gracefully null on failure/offline)
  const avatars = await Promise.all(listRows.map((r) => loadAvatarSafe(r.avatar)));

  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");

  // 1. Deep Royal Obsidian-Gold Backdrop
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#1c130a");
  bg.addColorStop(0.32, "#111019");
  bg.addColorStop(1, "#07080d");
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);

  // Ambient spotlights & diagonal luxury light beams
  drawGlowOrb(c, W * 0.5, 40, 560, "rgba(251,191,36,0.22)");
  drawGlowOrb(c, W * 0.14, 280, 320, "rgba(148,163,184,0.10)");
  drawGlowOrb(c, W * 0.86, 290, 320, "rgba(249,115,22,0.11)");
  drawGlowOrb(c, W * 0.5, H - 60, 420, "rgba(253,224,141,0.10)");

  // Diagonal shimmer beams
  c.save();
  for (const [bx, bw, alpha] of [[160, 120, 0.025], [460, 180, 0.035], [780, 110, 0.02]]) {
    const beam = c.createLinearGradient(bx, 0, bx + 220, H * 0.65);
    beam.addColorStop(0, `rgba(254,240,138,${alpha})`);
    beam.addColorStop(1, "rgba(254,240,138,0)");
    c.fillStyle = beam;
    c.beginPath();
    c.moveTo(bx, 0);
    c.lineTo(bx + bw, 0);
    c.lineTo(bx + bw + 210, H * 0.65);
    c.lineTo(bx + 210, H * 0.65);
    c.closePath();
    c.fill();
  }
  c.restore();

  drawCyberGrid(c, W, H, 48, "rgba(255,255,255,0.018)");

  // Subtle floating golden dust particles
  const dust = [
    [95, 165, 2.2], [188, 225, 1.6], [280, 152, 2.6], [390, 140, 1.8],
    [540, 128, 2.8], [690, 146, 2.0], [820, 168, 2.4], [960, 210, 1.7],
    [130, 430, 1.8], [940, 440, 2.0], [520, 472, 1.5], [750, 380, 1.6],
  ];
  c.save();
  for (const [dx, dy, dr] of dust) {
    if (dy > H - 40) continue;
    c.fillStyle = "rgba(254,240,138,0.42)";
    c.beginPath();
    c.arc(dx, dy, dr, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();

  // Outer double-bezel luxury frame + gilded corners
  roundRect(c, 14, 14, W - 28, H - 28, 26);
  c.strokeStyle = "rgba(253,224,141,0.16)";
  c.lineWidth = 2;
  c.stroke();
  roundRect(c, 22, 22, W - 44, H - 44, 21);
  c.strokeStyle = "rgba(253,224,141,0.28)";
  c.lineWidth = 1.2;
  c.stroke();
  drawCornerBrackets(c, 24, 24, W - 48, H - 48, "rgba(253,224,141,0.72)", 20, 2.5);

  // 2. Luxury Header
  drawTrophyEmblem(c, 74, 72, 26);
  c.save();
  c.shadowColor = "rgba(0,0,0,0.65)";
  c.shadowBlur = 10;
  c.shadowOffsetY = 2;
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  const titleGrad = c.createLinearGradient(0, 42, 0, 82);
  titleGrad.addColorStop(0, "#fffbeb");
  titleGrad.addColorStop(0.5, "#fde047");
  titleGrad.addColorStop(1, "#c88a2b");
  c.fillStyle = titleGrad;
  c.font = `700 34px ${FONT_UI}`;
  c.fillText("BẢNG XẾP HẠNG ĐẠI GIA VNĐ", 116, 72);
  c.restore();

  c.fillStyle = "#cbd5e1";
  c.font = `700 16px ${FONT_UI}`;
  c.textAlign = "left";
  c.fillText("HALL OF FAME  •  TỔNG TÀI SẢN = VÍ GAME + NGÂN HÀNG", 116, 100);

  // Right luxury badge + live date
  drawPill(c, W - 234, 42, 190, 38, `TOP ${listRows.length} ĐẠI GIA`, {
    bg: "rgba(251,191,36,0.18)",
    stroke: "#fbbf24",
    color: "#fef08a",
    fontSize: 16,
  });
  const nowStr = new Date().toLocaleDateString("vi-VN");
  c.fillStyle = PALETTE.muted;
  c.font = `700 13px ${FONT_MONO}`;
  c.textAlign = "right";
  c.fillText(`Cập nhật: ${nowStr}`, W - 48, 100);

  drawDiamondDivider(c, 44, W - 44, 122, "#fbbf24");

  const maxTotal = Math.max(1, ...listRows.map((r) => Number(r.total || 0)));

  // 3. VIP 3D PODIUM FOR TOP 3
  if (top3Rows.length) {
    // Order: #2 (left), #1 (center), #3 (right) when 3 players; gracefully balanced for 1 or 2
    const podiumThemes = [
      {
        idx: 0,
        label: "VÔ ĐỊCH #1",
        accent: "#fbbf24",
        ringA: "#fff8d6",
        ringB: "#d97706",
        glow: "rgba(251,191,36,0.48)",
        fillTop: "rgba(251,191,36,0.20)",
        fillBot: "rgba(18,14,10,0.94)",
        pedA: "#fde047",
        pedB: "#b45309",
        pedText: "#1c1205",
        avatarR: 46,
        isChampion: true,
      },
      {
        idx: 1,
        label: "Á QUÂN #2",
        accent: "#e2e8f0",
        ringA: "#ffffff",
        ringB: "#64748b",
        glow: "rgba(226,232,240,0.34)",
        fillTop: "rgba(226,232,240,0.14)",
        fillBot: "rgba(14,17,26,0.94)",
        pedA: "#f1f5f9",
        pedB: "#64748b",
        pedText: "#0f172a",
        avatarR: 38,
        isChampion: false,
      },
      {
        idx: 2,
        label: "HẠNG BA #3",
        accent: "#fb923c",
        ringA: "#fed7aa",
        ringB: "#c2410c",
        glow: "rgba(249,115,22,0.36)",
        fillTop: "rgba(249,115,22,0.16)",
        fillBot: "rgba(20,13,12,0.94)",
        pedA: "#fdba74",
        pedB: "#9a3412",
        pedText: "#1f0d05",
        avatarR: 38,
        isChampion: false,
      },
    ];

    const slotGeometry =
      top3Rows.length === 1
        ? [{ theme: podiumThemes[0], x: 350, y: 152, w: 380, h: 318 }]
        : top3Rows.length === 2
          ? [
              { theme: podiumThemes[0], x: 176, y: 152, w: 356, h: 318 },
              { theme: podiumThemes[1], x: 552, y: 184, w: 348, h: 286 },
            ]
          : [
              { theme: podiumThemes[1], x: 44, y: 186, w: 306, h: 284 },
              { theme: podiumThemes[0], x: 368, y: 150, w: 344, h: 320 },
              { theme: podiumThemes[2], x: 730, y: 200, w: 306, h: 270 },
            ];

    // Golden sunburst behind Champion #1
    const champSlot = slotGeometry.find((s) => s.theme.isChampion);
    if (champSlot) {
      const scx = champSlot.x + champSlot.w / 2;
      const scy = champSlot.y + 84;
      c.save();
      c.translate(scx, scy);
      for (let k = 0; k < 12; k++) {
        c.rotate((Math.PI * 2) / 12);
        const rayG = c.createLinearGradient(0, 0, 0, -170);
        rayG.addColorStop(0, "rgba(253,224,71,0.16)");
        rayG.addColorStop(1, "rgba(253,224,71,0)");
        c.fillStyle = rayG;
        c.beginPath();
        c.moveTo(-6, 0);
        c.lineTo(6, 0);
        c.lineTo(22, -170);
        c.lineTo(-22, -170);
        c.closePath();
        c.fill();
      }
      c.restore();
    }

    for (const slot of slotGeometry) {
      const { theme, x, y, w, h } = slot;
      const r = top3Rows[theme.idx];
      if (!r) continue;
      const isMe = callerUid && String(r.uid) === String(callerUid);
      const rankInfo = r.rankTitle
        ? { title: r.rankTitle, color: r.rankColor || theme.accent }
        : inferTopRank(r.level, r.total);
      const cx = x + w / 2;

      // Glass Podium Card
      drawGlassBox(c, x, y, w, h, isMe ? PALETTE.cyan : theme.accent, {
        fillTop: theme.fillTop,
        fillBot: theme.fillBot,
        radius: 22,
        shadow: true,
        strokeAlpha: theme.isChampion ? "cc" : "88",
        lineWidth: theme.isChampion ? 2.4 : 1.8,
      });

      // Inner top glow
      drawGlowOrb(c, cx, y + 62, theme.isChampion ? 125 : 95, theme.glow);

      // Crown for #1, Star Crest for #2/#3
      const avY = y + (theme.isChampion ? 82 : theme.idx === 2 ? 64 : 68);
      if (theme.isChampion) {
        drawRoyalCrown(c, cx, avY - theme.avatarR - 18, 0.95);
      } else {
        drawStarCrest(c, cx, avY - theme.avatarR - 14, 12, theme.ringA, theme.ringB, theme.accent);
      }

      // Circular Avatar
      drawTopAvatar(c, cx, avY, theme.avatarR, avatars[theme.idx], r.name || r.uid, theme.ringA, theme.ringB, theme.glow);

      // Overlapping rank badge at bottom of avatar
      const badgeW = 46;
      const badgeH = 22;
      roundRect(c, cx - badgeW / 2, avY + theme.avatarR - 10, badgeW, badgeH, 11);
      const bGrad = c.createLinearGradient(cx - badgeW / 2, 0, cx + badgeW / 2, 0);
      bGrad.addColorStop(0, theme.pedA);
      bGrad.addColorStop(1, theme.pedB);
      c.fillStyle = bGrad;
      c.fill();
      c.strokeStyle = "#0b0d14";
      c.lineWidth = 2;
      c.stroke();
      c.fillStyle = theme.pedText;
      c.font = `800 13px ${FONT_MONO}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(`#${theme.idx + 1}`, cx, avY + theme.avatarR + 2);

      // "BẠN" marker if caller is in Top 3
      if (isMe) {
        drawPill(c, x + w - 68, y + 12, 56, 22, "BẠN", {
          bg: "rgba(34,211,238,0.22)",
          stroke: "#22d3ee",
          color: "#67e8f9",
          fontSize: 12,
        });
      }

      // Player Name
      const nameY = avY + theme.avatarR + 30;
      c.fillStyle = "#ffffff";
      c.font = `700 ${theme.isChampion ? 22 : 19}px ${FONT_UI}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(fit(c, r.name || r.uid, w - 32), cx, nameY);

      // Rank Title Pill
      const pillY = nameY + 16;
      const pillW = Math.min(w - 40, 210);
      drawPill(c, cx - pillW / 2, pillY, pillW, 24, rankInfo.title, {
        bg: `${rankInfo.color}22`,
        stroke: `${rankInfo.color}88`,
        color: rankInfo.color,
        fontSize: 12,
      });

      // Big Metallic Total VNĐ
      const moneyY = pillY + 46;
      c.save();
      c.shadowColor = "rgba(0,0,0,0.65)";
      c.shadowBlur = 8;
      const mGrad = c.createLinearGradient(0, moneyY - 14, 0, moneyY + 14);
      mGrad.addColorStop(0, theme.ringA);
      mGrad.addColorStop(1, theme.accent);
      c.fillStyle = mGrad;
      c.font = `800 ${theme.isChampion ? 25 : 21}px ${FONT_MONO}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(fit(c, `${formatShortMoney(r.total)} VNĐ`, w - 24), cx, moneyY);
      c.restore();

      // Sub stats (Level • Wins • Winrate)
      const statY = moneyY + 26;
      const gamesPlayed = Number(r.wins || 0) + Number(r.losses || 0);
      const wrText = gamesPlayed > 0 ? ` • ${Math.round((Number(r.wins || 0) / gamesPlayed) * 100)}% WR` : "";
      c.fillStyle = "#cbd5e1";
      c.font = `700 13px ${FONT_UI}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(`Lv.${r.level}  •  ${r.wins} thắng${wrText}`, cx, statY);

      // Bottom 3D Pedestal Strip
      const pedH = 30;
      const pedY = y + h - pedH;
      c.save();
      roundRect(c, x + 1, pedY, w - 2, pedH - 1, 18);
      // Square off top corners of pedestal strip
      c.beginPath();
      c.moveTo(x + 1, pedY);
      c.lineTo(x + w - 1, pedY);
      c.lineTo(x + w - 1, y + h - 22);
      c.arcTo(x + w - 1, y + h - 1, x + w - 22, y + h - 1, 21);
      c.lineTo(x + 22, y + h - 1);
      c.arcTo(x + 1, y + h - 1, x + 1, y + h - 22, 21);
      c.closePath();
      const pedGrad = c.createLinearGradient(x, pedY, x + w, pedY + pedH);
      pedGrad.addColorStop(0, theme.pedA);
      pedGrad.addColorStop(0.5, theme.accent);
      pedGrad.addColorStop(1, theme.pedB);
      c.fillStyle = pedGrad;
      c.fill();
      // Top specular edge on pedestal
      c.fillStyle = "rgba(255,255,255,0.32)";
      c.fillRect(x + 10, pedY, w - 20, 1.5);
      c.fillStyle = theme.pedText;
      c.font = `800 13px ${FONT_MONO}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(theme.label, cx, pedY + pedH / 2 + 1);
      c.restore();
    }
  }

  // 4. CHALLENGER ROWS (#4 to #10)
  if (restRows.length) {
    const secY = podiumBottom + 14;
    c.fillStyle = "rgba(253,224,141,0.75)";
    c.font = `700 14px ${FONT_MONO}`;
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillText(`BẢNG VÀNG TIẾP THEO (#4 — #${listRows.length})`, 46, secY);
    const lineGrad = c.createLinearGradient(340, secY, W - 44, secY);
    lineGrad.addColorStop(0, "rgba(253,224,141,0.45)");
    lineGrad.addColorStop(1, "rgba(253,224,141,0)");
    c.fillStyle = lineGrad;
    c.fillRect(340, secY - 1, W - 384, 2);

    restRows.forEach((r, idx) => {
      const rankNum = idx + 4;
      const y = podiumBottom + restHeaderH + idx * (restRowH + restGap);
      const isMe = callerUid && String(r.uid) === String(callerUid);
      const rankInfo = r.rankTitle
        ? { title: r.rankTitle, color: r.rankColor || "#94a3b8" }
        : inferTopRank(r.level, r.total);

      drawGlassBox(c, 44, y, W - 88, restRowH, isMe ? PALETTE.cyan : "#64748b", {
        fillTop: isMe ? "rgba(34,211,238,0.14)" : idx % 2 === 0 ? "rgba(255,255,255,0.055)" : "rgba(255,255,255,0.035)",
        fillBot: "rgba(11,13,20,0.92)",
        radius: 15,
        shadow: isMe,
        strokeAlpha: isMe ? "aa" : "38",
        lineWidth: isMe ? 2 : 1.3,
      });

      // Rank shield badge
      roundRect(c, 58, y + 15, 42, 36, 10);
      c.fillStyle = isMe ? "rgba(34,211,238,0.22)" : "rgba(255,255,255,0.08)";
      c.fill();
      c.strokeStyle = isMe ? "rgba(34,211,238,0.75)" : "rgba(255,255,255,0.16)";
      c.lineWidth = 1.2;
      c.stroke();
      c.fillStyle = isMe ? "#67e8f9" : "#e2e8f0";
      c.font = `800 16px ${FONT_MONO}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(`#${rankNum}`, 79, y + 34);

      // Mini circular avatar
      drawTopAvatar(c, 134, y + 33, 20, avatars[idx + 3], r.name || r.uid, rankInfo.color, "#334155", `${rankInfo.color}66`);

      // Name + optional "BẠN" pill + Rank subtitle
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillStyle = "#f8fafc";
      c.font = `700 19px ${FONT_UI}`;
      const displayName = fit(c, r.name || r.uid, isMe ? 230 : 285);
      c.fillText(displayName, 168, y + 24);
      if (isMe) {
        const nw = c.measureText(displayName).width;
        drawPill(c, 168 + nw + 10, y + 13, 50, 21, "BẠN", {
          bg: "rgba(34,211,238,0.22)",
          stroke: "#22d3ee",
          color: "#67e8f9",
          fontSize: 11,
        });
      }

      // Rank subtitle + relative wealth bar
      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillStyle = rankInfo.color;
      c.font = `700 13px ${FONT_UI}`;
      c.fillText(fit(c, rankInfo.title, 155), 168, y + 47);

      const wealthRatio = Math.max(0.04, Math.min(1, Number(r.total || 0) / maxTotal));
      drawProgressBar(c, 332, y + 42, 136, 9, wealthRatio, "#fde047", "#f59e0b");

      // Level & Wins pills
      drawPill(c, 496, y + 19, 86, 28, `Lv.${r.level}`, {
        bg: "rgba(56,189,248,0.15)",
        stroke: "rgba(56,189,248,0.50)",
        color: "#38bdf8",
        fontSize: 13,
        mono: true,
      });
      drawPill(c, 592, y + 19, 112, 28, `${r.wins} thắng`, {
        bg: "rgba(46,204,113,0.14)",
        stroke: "rgba(46,204,113,0.45)",
        color: PALETTE.emerald,
        fontSize: 13,
      });

      // Right-aligned Total VNĐ + subtle Wallet/Bank breakdown
      c.textAlign = "right";
      c.fillStyle = PALETTE.goldA;
      c.font = `800 21px ${FONT_MONO}`;
      const hasBank = Number(r.bank || 0) > 0;
      c.fillText(`${formatShortMoney(r.total)} VNĐ`, W - 62, hasBank ? y + 25 : y + 34);
      if (hasBank) {
        c.fillStyle = PALETTE.muted;
        c.font = `700 12px ${FONT_MONO}`;
        c.fillText(`Ví ${fmtCompactVnd(r.coins)}  •  NH ${fmtCompactVnd(r.bank)}`, W - 62, y + 48);
      }
    });
  }

  // 5. Luxury Summary Footer
  const totalPool = listRows.reduce((acc, r) => acc + Number(r.total || 0), 0);
  const fy = H - 68;
  drawGlassBox(c, 44, fy, W - 88, 42, PALETTE.goldA, {
    fillTop: "rgba(251,191,36,0.10)",
    fillBot: "rgba(10,12,18,0.92)",
    radius: 13,
    shadow: false,
    strokeAlpha: "44",
  });
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = PALETTE.goldA;
  c.font = `800 15px ${FONT_MONO}`;
  c.fillText(`TỔNG TÀI SẢN TOP ${listRows.length}: ${formatShortMoney(totalPool)} VNĐ`, 64, fy + 22);

  c.textAlign = "right";
  c.fillStyle = "#cbd5e1";
  c.font = `700 14px ${FONT_UI}`;
  c.fillText(`Gõ ${prefix}game hoso  •  ${prefix}game daily để đua TOP`, W - 64, fy + 22);

  return saveCanvas(canvas, "gametop");
}

// =========================================================================
// 2. CASINO & CARD GAME CARDS (REGISTERED GAMES)
// =========================================================================
export async function renderTaiXiuCard({ dice, sum, label, choice, won, delta, balance, history = [] }) {
  const W = 900, H = 480;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const accent = won ? PALETTE.emerald : PALETTE.crimson;
  drawBackdrop(c, W, H, won ? "#10281b" : "#261116", "#080a0f", won ? "rgba(46,204,113,0.30)" : "rgba(255,92,108,0.28)");
  drawHeader(c, W, `TÀI XỈU — ${sum} ĐIỂM (${label})`, `Cửa đã đặt: ${choice}  •  Phiên sòng VIP`, won ? "THẮNG LỚN" : "THUA CƯỢC", accent);

  // Luxury emerald casino felt table with brass double rim & overhead spotlight
  const tx = 44, ty = 128, tw = W - 88, th = 172;
  c.save();
  c.shadowColor = "rgba(0,0,0,0.55)";
  c.shadowBlur = 20;
  c.shadowOffsetY = 8;
  roundRect(c, tx, ty, tw, th, 28);
  const felt = c.createRadialGradient(W / 2, ty + th * 0.45, 20, W / 2, ty + th * 0.5, tw * 0.62);
  felt.addColorStop(0, "#1c6e46");
  felt.addColorStop(0.55, "#11492f");
  felt.addColorStop(1, "#09271a");
  c.fillStyle = felt;
  c.fill();
  c.restore();

  // Outer gold casino rail + inner stitched gold line
  roundRect(c, tx, ty, tw, th, 28);
  c.strokeStyle = won ? "#4ade80" : PALETTE.goldA;
  c.lineWidth = 3;
  c.stroke();
  roundRect(c, tx + 9, ty + 9, tw - 18, th - 18, 21);
  c.strokeStyle = "rgba(253,224,141,0.34)";
  c.lineWidth = 1.2;
  c.stroke();

  // Dice pedestals + glowing 3D dice
  dice.forEach((d, i) => {
    const dcx = 230 + i * 220;
    const dcy = ty + th / 2;
    drawGlowOrb(c, dcx, dcy, 88, won ? "rgba(74,222,128,0.28)" : "rgba(253,224,141,0.22)");
    c.beginPath();
    c.ellipse(dcx, dcy + 52, 54, 12, 0, 0, Math.PI * 2);
    c.fillStyle = "rgba(0,0,0,0.42)";
    c.fill();
    drawDie3D(c, dcx, dcy - 4, 108, d, won ? "rgba(74,222,128,0.55)" : "rgba(253,224,141,0.45)");
  });

  // Glowing Result & Balance Glass Banner
  const by = 316;
  drawGlassBox(c, 44, by, W - 88, 84, accent, {
    fillTop: won ? "rgba(46,204,113,0.18)" : "rgba(255,92,108,0.18)",
    fillBot: "rgba(10,12,20,0.95)",
    radius: 18,
    strokeAlpha: "aa",
    lineWidth: 2,
  });

  c.save();
  c.shadowColor = accent;
  c.shadowBlur = 14;
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = won ? "#86efac" : "#fda4af";
  c.font = `800 32px ${FONT_MONO}`;
  c.fillText(`${won ? "THẮNG" : "THUA"} ${delta >= 0 ? "+" : ""}${formatShortMoney(delta)} VNĐ`, 70, by + 43);
  c.restore();

  // Right balance block inside banner
  c.textAlign = "right";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 14px ${FONT_UI}`;
  c.fillText("SỐ DƯ HIỆN TẠI", W - 70, by + 32);
  c.fillStyle = PALETTE.goldA;
  c.font = `800 24px ${FONT_MONO}`;
  c.fillText(`${formatShortMoney(balance)} VNĐ`, W - 70, by + 64);

  // Cầu lịch sử (Bead Road)
  if (history.length) {
    const hy = 434;
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillStyle = PALETTE.goldA;
    c.font = `700 15px ${FONT_UI}`;
    c.fillText("CẦU GẦN NHẤT:", 50, hy);
    history.slice(-14).forEach((h, i) => {
      const cx = 198 + i * 44;
      c.save();
      c.shadowColor = h === "B" ? "#f59e0b" : h === "T" ? "#38bdf8" : "#e2e8f0";
      c.shadowBlur = 8;
      c.beginPath();
      c.arc(cx, hy, 15, 0, Math.PI * 2);
      c.fillStyle = h === "B" ? "#f59e0b" : h === "T" ? "#0f172a" : "#f8fafc";
      c.fill();
      c.strokeStyle = h === "B" ? "#fde047" : h === "T" ? "#38bdf8" : "#94a3b8";
      c.lineWidth = 2;
      c.stroke();
      c.restore();
      c.fillStyle = h === "X" ? "#0f172a" : "#ffffff";
      c.font = `800 13px ${FONT_MONO}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(h, cx, hy + 1);
    });
  }
  return saveCanvas(canvas, "taixiu");
}

export function drawBauCuaSymbol(c, key, cx, cy, r) {
  c.save();
  if (key === "bau") {
    // Stylized golden gourd
    c.fillStyle = "#f59e0b";
    c.beginPath();
    c.arc(cx, cy + r * 0.28, r * 0.52, 0, Math.PI * 2);
    c.arc(cx, cy - r * 0.34, r * 0.32, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#fde08d";
    c.lineWidth = 3;
    c.stroke();
    c.strokeStyle = "#22c55e";
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(cx, cy - r * 0.65);
    c.quadraticCurveTo(cx + r * 0.3, cy - r * 0.9, cx + r * 0.38, cy - r * 0.72);
    c.stroke();
  } else if (key === "cua") {
    // Red crab
    c.fillStyle = "#ef4444";
    c.beginPath();
    c.ellipse(cx, cy + r * 0.1, r * 0.62, r * 0.44, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#fca5a5";
    c.lineWidth = 4;
    // Claws
    c.beginPath();
    c.arc(cx - r * 0.62, cy - r * 0.45, r * 0.24, 0.3, Math.PI * 1.6);
    c.stroke();
    c.beginPath();
    c.arc(cx + r * 0.62, cy - r * 0.45, r * 0.24, -Math.PI * 0.6, Math.PI * 0.7);
    c.stroke();
    // Eyes
    c.fillStyle = "#111";
    c.beginPath();
    c.arc(cx - r * 0.2, cy - r * 0.1, 4.5, 0, Math.PI * 2);
    c.arc(cx + r * 0.2, cy - r * 0.1, 4.5, 0, Math.PI * 2);
    c.fill();
  } else if (key === "tom") {
    // Curved coral shrimp
    c.strokeStyle = "#fb7185";
    c.lineWidth = r * 0.34;
    c.lineCap = "round";
    c.beginPath();
    c.arc(cx + r * 0.08, cy + r * 0.05, r * 0.45, Math.PI * 0.85, Math.PI * 2.15);
    c.stroke();
    c.fillStyle = "#ffe4e6";
    c.beginPath();
    c.arc(cx - r * 0.25, cy - r * 0.2, 4.5, 0, Math.PI * 2);
    c.fill();
  } else if (key === "ca") {
    // Blue tropical fish
    c.fillStyle = "#38bdf8";
    c.beginPath();
    c.ellipse(cx - r * 0.12, cy, r * 0.56, r * 0.36, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(cx + r * 0.38, cy);
    c.lineTo(cx + r * 0.78, cy - r * 0.36);
    c.lineTo(cx + r * 0.78, cy + r * 0.36);
    c.closePath();
    c.fill();
    c.fillStyle = "#0f172a";
    c.beginPath();
    c.arc(cx - r * 0.36, cy - r * 0.06, 4.5, 0, Math.PI * 2);
    c.fill();
  } else if (key === "ga") {
    // Golden rooster head & comb
    c.fillStyle = "#fbbf24";
    c.beginPath();
    c.arc(cx, cy + r * 0.1, r * 0.48, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#ef4444";
    c.beginPath();
    c.arc(cx - r * 0.14, cy - r * 0.42, r * 0.16, 0, Math.PI * 2);
    c.arc(cx + r * 0.06, cy - r * 0.48, r * 0.18, 0, Math.PI * 2);
    c.arc(cx + r * 0.24, cy - r * 0.38, r * 0.14, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#f97316";
    c.beginPath();
    c.moveTo(cx + r * 0.42, cy);
    c.lineTo(cx + r * 0.72, cy + r * 0.1);
    c.lineTo(cx + r * 0.42, cy + r * 0.22);
    c.closePath();
    c.fill();
    c.fillStyle = "#111";
    c.beginPath();
    c.arc(cx + r * 0.18, cy, 4.5, 0, Math.PI * 2);
    c.fill();
  } else {
    // Deer with antlers (nai)
    c.fillStyle = "#d97706";
    c.beginPath();
    c.ellipse(cx, cy + r * 0.18, r * 0.44, r * 0.46, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#fde68a";
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(cx - r * 0.2, cy - r * 0.22);
    c.lineTo(cx - r * 0.5, cy - r * 0.68);
    c.moveTo(cx - r * 0.35, cy - r * 0.45);
    c.lineTo(cx - r * 0.16, cy - r * 0.65);
    c.moveTo(cx + r * 0.2, cy - r * 0.22);
    c.lineTo(cx + r * 0.5, cy - r * 0.68);
    c.moveTo(cx + r * 0.35, cy - r * 0.45);
    c.lineTo(cx + r * 0.16, cy - r * 0.65);
    c.stroke();
    c.fillStyle = "#111";
    c.beginPath();
    c.arc(cx - r * 0.16, cy + r * 0.1, 4, 0, Math.PI * 2);
    c.arc(cx + r * 0.16, cy + r * 0.1, 4, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

export async function renderBauCuaCard({ rolls, pickedKey, pickedName, hits, delta, balance }) {
  const W = 840, H = 410;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const won = hits > 0;
  drawBackdrop(c, W, H, "#2a1014", "#0e0608", won ? "rgba(253,224,141,0.28)" : "rgba(255,92,108,0.22)");
  drawHeader(c, W, "BẦU CUA TÔM CÁ", `Bạn đặt: ${pickedName.toUpperCase()}`, won ? `TRÚNG ${hits} MẶT (x${hits})` : "KHÔNG TRÚNG", won ? PALETTE.emerald : PALETTE.crimson);

  // Red/gold festive tray
  roundRect(c, 40, 126, W - 80, 170, 22);
  const tray = c.createLinearGradient(40, 126, W - 40, 296);
  tray.addColorStop(0, "rgba(122, 20, 28, 0.85)");
  tray.addColorStop(1, "rgba(68, 12, 18, 0.92)");
  c.fillStyle = tray;
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 2.5;
  c.stroke();

  rolls.forEach((roll, i) => {
    const cx = 200 + i * 220, cy = 211;
    const match = roll.key === pickedKey;
    roundRect(c, cx - 72, cy - 68, 144, 136, 20);
    c.fillStyle = match ? "#fff9e6" : "#f5efe6";
    c.fill();
    c.strokeStyle = match ? PALETTE.emerald : PALETTE.goldB;
    c.lineWidth = match ? 5 : 2.5;
    c.stroke();
    drawBauCuaSymbol(c, roll.key, cx, cy - 12, 42);
    c.fillStyle = match ? "#15803d" : "#1f2937";
    c.font = `700 20px ${FONT_UI}`;
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillText(roll.name.toUpperCase(), cx, cy + 54);
  });

  c.textAlign = "center";
  c.fillStyle = won ? PALETTE.emerald : PALETTE.crimson;
  c.font = `800 32px ${FONT_MONO}`;
  c.fillText(`${won ? "THẮNG" : "THUA"} ${delta >= 0 ? "+" : ""}${formatShortMoney(delta)} VNĐ`, W / 2, 344);
  c.fillStyle = PALETTE.muted;
  c.font = `700 19px ${FONT_UI}`;
  c.fillText(`Số dư hiện tại: ${formatShortMoney(balance)} VNĐ`, W / 2, 378);
  return saveCanvas(canvas, "baucua");
}

export async function renderChanLeCard({ num, even, choiceLabel, won, jackpot, delta, balance }) {
  const W = 780, H = 390;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#10162b", "#070912", won ? "rgba(34,211,238,0.28)" : "rgba(255,92,108,0.22)");
  drawHeader(c, W, "VÒNG QUAY CHẴN LẺ", `Bạn chọn: ${choiceLabel}`, jackpot ? "JACKPOT x2!" : even ? "SỐ CHẴN" : "SỐ LẺ", jackpot ? PALETTE.goldA : even ? PALETTE.cyan : PALETTE.violet);

  // Glowing circle dial
  const cx = 210, cy = 236, r = 88;
  c.save();
  c.shadowColor = even ? "rgba(34,211,238,0.5)" : "rgba(167,139,250,0.5)";
  c.shadowBlur = 24;
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fillStyle = "#111827";
  c.fill();
  c.strokeStyle = jackpot ? PALETTE.goldA : even ? PALETTE.cyan : PALETTE.violet;
  c.lineWidth = 6;
  c.stroke();
  c.restore();

  c.fillStyle = "#ffffff";
  c.font = `800 66px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(String(num).padStart(2, "0"), cx, cy + 4);

  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 19px ${FONT_UI}`;
  c.fillText("KẾT QUẢ QUAY SỐ", 345, 186);
  c.fillStyle = won ? PALETTE.emerald : PALETTE.crimson;
  c.font = `800 34px ${FONT_MONO}`;
  c.fillText(`${won ? "THẮNG" : "THUA"} ${delta >= 0 ? "+" : ""}${formatShortMoney(delta)} VNĐ`, 345, 236);
  c.fillStyle = PALETTE.text;
  c.font = `700 20px ${FONT_UI}`;
  c.fillText(`Số dư: ${formatShortMoney(balance)} VNĐ`, 345, 278);
  c.fillStyle = PALETTE.goldA;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(jackpot ? "Nổ số đặc biệt 00 / 99 — Nhận thưởng gấp đôi!" : "Mẹo: Trúng số đặc biệt 00 hoặc 99 được nhân đôi tiền thắng!", 345, 316);
  return saveCanvas(canvas, "chanle");
}

export async function renderEggSmashCard({ eggs, chosenIdx, mult, delta, balance }) {
  const W = 840, H = 410;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const won = delta > 0;
  drawBackdrop(c, W, H, "#20170d", "#0a090d", mult >= 3 ? "rgba(253,224,141,0.32)" : won ? "rgba(46,204,113,0.22)" : "rgba(255,92,108,0.20)");
  drawHeader(
    c, W,
    "ĐẬP TRỨNG MAY MẮN",
    `Bạn đã chọn Quả #${chosenIdx + 1}`,
    mult >= 5 ? "TRỨNG VÀNG x5!" : mult === 0 ? "TRỨNG THỐI x0" : `HỆ SỐ x${mult}`,
    mult >= 3 ? PALETTE.goldA : won ? PALETTE.emerald : PALETTE.crimson,
  );

  eggs.forEach((m, i) => {
    const cx = 190 + i * 230, cy = 220;
    const isChosen = i === chosenIdx;
    roundRect(c, cx - 86, cy - 86, 172, 168, 20);
    c.fillStyle = isChosen ? "rgba(253,224,141,0.12)" : "rgba(255,255,255,0.04)";
    c.fill();
    c.strokeStyle = isChosen ? (m >= 3 ? PALETTE.goldA : m > 0 ? PALETTE.emerald : PALETTE.crimson) : "rgba(255,255,255,0.10)";
    c.lineWidth = isChosen ? 3 : 1.5;
    c.stroke();

    // Egg shape
    c.save();
    c.beginPath();
    c.ellipse(cx, cy - 8, 40, 52, 0, 0, Math.PI * 2);
    const eg = c.createLinearGradient(cx - 40, cy - 60, cx + 40, cy + 44);
    if (m >= 5) { eg.addColorStop(0, "#fef08a"); eg.addColorStop(1, "#ca8a04"); }
    else if (m === 0) { eg.addColorStop(0, "#64748b"); eg.addColorStop(1, "#334155"); }
    else { eg.addColorStop(0, "#fff7ed"); eg.addColorStop(1, "#fed7aa"); }
    c.fillStyle = eg;
    c.fill();
    if (isChosen) {
      // Crack zig-zag
      c.strokeStyle = "#111827";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(cx - 32, cy - 12);
      c.lineTo(cx - 10, cy + 2);
      c.lineTo(cx + 8, cy - 14);
      c.lineTo(cx + 30, cy - 2);
      c.stroke();
    }
    c.restore();

    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = m === 0 ? "#ffffff" : "#111827";
    c.font = `800 24px ${FONT_MONO}`;
    c.fillText(`x${m}`, cx, cy + 8);

    c.fillStyle = isChosen ? PALETTE.goldA : PALETTE.muted;
    c.font = `700 15px ${FONT_UI}`;
    c.fillText(isChosen ? `QUẢ #${i + 1} (ĐÃ ĐẬP)` : `Quả #${i + 1}`, cx, cy + 64);
  });

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = delta >= 0 ? PALETTE.emerald : PALETTE.crimson;
  c.font = `800 30px ${FONT_MONO}`;
  c.fillText(`${delta >= 0 ? "LÃI" : "LỖ"} ${delta >= 0 ? "+" : ""}${formatShortMoney(delta)} VNĐ`, W / 2, 352);
  c.fillStyle = PALETTE.muted;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText(`Số dư: ${formatShortMoney(balance)} VNĐ`, W / 2, 384);
  return saveCanvas(canvas, "egg");
}

export async function renderVietlottCard({ picks, draw, bonus, matched, hitBonus, prize, delta, balance }) {
  const W = 880, H = 440;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const won = delta > 0;
  drawBackdrop(c, W, H, "#230e1c", "#0a0810", won ? "rgba(253,224,141,0.32)" : "rgba(244,63,94,0.22)");
  drawHeader(c, W, "VIETLOTT POWER 6/55", `Trùng ${matched}/6 số${hitBonus ? " + Số Đặc Biệt" : ""}`, prize, won ? PALETTE.goldA : PALETTE.muted);

  const drawBall = (cx, cy, num, { match = false, special = false } = {}) => {
    c.save();
    c.shadowColor = special ? "rgba(251,191,36,0.55)" : match ? "rgba(46,204,113,0.55)" : "rgba(0,0,0,0.4)";
    c.shadowBlur = 14;
    c.beginPath();
    c.arc(cx, cy, 32, 0, Math.PI * 2);
    const g = c.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, 32);
    if (special) { g.addColorStop(0, "#fef08a"); g.addColorStop(1, "#d97706"); }
    else if (match) { g.addColorStop(0, "#86efac"); g.addColorStop(1, "#16a34a"); }
    else { g.addColorStop(0, "#f8fafc"); g.addColorStop(1, "#94a3b8"); }
    c.fillStyle = g;
    c.fill();
    c.restore();
    c.fillStyle = "#0f172a";
    c.font = `800 24px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(String(num).padStart(2, "0"), cx, cy + 1);
  };

  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 17px ${FONT_UI}`;
  c.fillText("VÉ CỦA BẠN:", 46, 152);
  picks.forEach((n, i) => drawBall(92 + i * 96, 196, n, { match: draw.includes(n) || n === bonus }));

  c.fillStyle = PALETTE.goldA;
  c.font = `700 17px ${FONT_UI}`;
  c.fillText("KẾT QUẢ QUAY THƯỞNG (6 SỐ + ĐẶC BIỆT):", 46, 268);
  draw.forEach((n, i) => drawBall(92 + i * 96, 312, n, { match: picks.includes(n) }));
  // Plus divider
  c.fillStyle = PALETTE.goldA;
  c.font = `800 32px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("+", 664, 312);
  drawBall(734, 312, bonus, { special: true });

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = delta >= 0 ? PALETTE.emerald : PALETTE.crimson;
  c.font = `800 28px ${FONT_MONO}`;
  c.fillText(`${delta >= 0 ? "+" : ""}${formatShortMoney(delta)} VNĐ  •  Số dư: ${formatShortMoney(balance)} VNĐ`, W / 2, 404);
  return saveCanvas(canvas, "vietlott");
}

export async function renderCaoThapCard({ prevCard = null, card, streak, mult, bet, statusText, statusColor = PALETTE.goldA, balance = null }) {
  const W = 820, H = 410;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#131c2e", "#080b12", "rgba(56,189,248,0.22)");
  drawHeader(c, W, "BÀI CAO THẤP", `Cược: ${formatShortMoney(bet)} VNĐ  •  Chuỗi thắng: ${streak}`, `HỆ SỐ x${mult.toFixed(2)}`, PALETTE.goldA);

  if (prevCard) {
    drawPlayingCard(c, 120, 146, 118, 166, prevCard);
    c.fillStyle = PALETTE.goldA;
    c.font = `800 34px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("->", 278, 228);
    drawPlayingCard(c, 318, 140, 126, 178, card, { highlight: true });
  } else {
    drawPlayingCard(c, 210, 140, 126, 178, card, { highlight: true });
  }

  // Right info panel
  const px = 486, py = 142, pw = 294, ph = 178;
  roundRect(c, px, py, pw, ph, 18);
  c.fillStyle = PALETTE.bgCard;
  c.fill();
  c.strokeStyle = `${statusColor}66`;
  c.lineWidth = 2;
  c.stroke();

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = statusColor;
  c.font = `700 22px ${FONT_UI}`;
  c.fillText(fit(c, statusText, pw - 24), px + pw / 2, py + 44);
  c.fillStyle = PALETTE.muted;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText("TIỀN THƯỞNG HIỆN TẠI", px + pw / 2, py + 84);
  c.fillStyle = PALETTE.goldA;
  c.font = `800 30px ${FONT_MONO}`;
  c.fillText(`${formatShortMoney(bet * mult)} VNĐ`, px + pw / 2, py + 124);
  c.fillStyle = PALETTE.text;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText(balance !== null ? `Số dư: ${formatShortMoney(balance)} VNĐ` : "Nhắn trực tiếp: cao | thap | dung", px + pw / 2, py + 158);

  c.fillStyle = PALETTE.muted;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText("Luật: 2 < 3 < ... < K < A (Hòa lá giữ nguyên chuỗi)", W / 2, 376);
  return saveCanvas(canvas, "caothap");
}

export async function renderBaccaratCard({ playerCards, bankerCards, pScore, bScore, winner, choice, delta, balance }) {
  const W = 900, H = 450;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const won = delta > 0;
  drawBackdrop(c, W, H, "#0e261d", "#07110d", won ? "rgba(46,204,113,0.22)" : "rgba(253,224,141,0.18)");
  drawHeader(c, W, "BACCARAT CASINO", `Bạn đặt: ${choice.toUpperCase()}  •  Kết quả: ${winner.toUpperCase()}`, delta > 0 ? "THẮNG" : delta === 0 ? "HÒA" : "THUA", delta > 0 ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson);

  // Two sides: PLAYER vs BANKER
  const sides = [
    { x: 42, title: "PLAYER (CON)", score: pScore, cards: playerCards, isWin: winner === "player", accent: "#38bdf8" },
    { x: 468, title: "BANKER (CÁI)", score: bScore, cards: bankerCards, isWin: winner === "banker", accent: "#fb7185" },
  ];
  for (const s of sides) {
    roundRect(c, s.x, 128, 390, 224, 20);
    c.fillStyle = "rgba(12, 42, 30, 0.88)";
    c.fill();
    c.strokeStyle = s.isWin ? PALETTE.goldA : "rgba(255,255,255,0.12)";
    c.lineWidth = s.isWin ? 3 : 1.5;
    c.stroke();

    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = s.accent;
    c.font = `700 20px ${FONT_UI}`;
    c.fillText(s.title, s.x + 22, 162);
    drawPill(c, s.x + 266, 138, 104, 32, `${s.score} ĐIỂM`, {
      bg: `${s.accent}25`, stroke: s.accent, color: "#fff", fontSize: 15, mono: true,
    });

    const cw = 94, ch = 132, gap = 16;
    const totalW = s.cards.length * cw + (s.cards.length - 1) * gap;
    const startX = s.x + (390 - totalW) / 2;
    s.cards.forEach((card, i) => drawPlayingCard(c, startX + i * (cw + gap), 192, cw, ch, card, { highlight: s.isWin }));
  }

  c.textAlign = "center";
  c.fillStyle = delta > 0 ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson;
  c.font = `800 28px ${FONT_MONO}`;
  c.fillText(`${delta > 0 ? `+${formatShortMoney(delta)} VNĐ` : delta === 0 ? "HOÀN CƯỢC" : `-${formatShortMoney(-delta)} VNĐ`}  •  Số dư: ${formatShortMoney(balance)} VNĐ`, W / 2, 408);
  return saveCanvas(canvas, "baccarat");
}

export async function renderXiDachCard({ playerCards, dealerCards, pTotal, dTotal, hideDealer = false, verdict = "", bet, delta = null, balance = null }) {
  const W = 880, H = 470;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const isEnd = !hideDealer;
  const badgeColor = delta > 0 ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : delta < 0 ? PALETTE.crimson : PALETTE.cyan;
  drawBackdrop(c, W, H, "#0f271e", "#07100c", "rgba(46,204,113,0.18)");
  drawHeader(
    c, W,
    "XÌ DÁCH (BLACKJACK VN)",
    `Cược: ${formatShortMoney(bet)} VNĐ`,
    verdict || `BÀI BẠN: ${pTotal} ĐIỂM`,
    badgeColor,
  );

  // Dealer row
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText(hideDealer ? "NHÀ CÁI (? ĐIỂM)" : `NHÀ CÁI (${dTotal} ĐIỂM)`, 46, 150);
  dealerCards.forEach((card, i) => drawPlayingCard(c, 46 + i * 108, 162, 92, 126, card, { faceDown: hideDealer && i > 0 }));

  // Player row
  c.fillStyle = PALETTE.goldA;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText(`BÀI CỦA BẠN (${pTotal} ĐIỂM)`, 46, 318);
  playerCards.forEach((card, i) => drawPlayingCard(c, 46 + i * 108, 328, 92, 126, card, { highlight: isEnd && delta > 0 }));

  // Right status panel
  const rx = 612, ry = 152, rw = 228, rh = 292;
  roundRect(c, rx, ry, rw, rh, 18);
  c.fillStyle = PALETTE.bgCard;
  c.fill();
  c.strokeStyle = `${badgeColor}66`;
  c.lineWidth = 2;
  c.stroke();

  c.textAlign = "center";
  c.fillStyle = badgeColor;
  c.font = `700 20px ${FONT_UI}`;
  const vLines = wrapLines(c, verdict || "ĐANG CHƠI", rw - 24, 3);
  vLines.forEach((ln, i) => c.fillText(ln, rx + rw / 2, ry + 58 + i * 28));

  if (isEnd && delta !== null) {
    c.fillStyle = delta > 0 ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson;
    c.font = `800 26px ${FONT_MONO}`;
    c.fillText(delta > 0 ? `+${formatShortMoney(delta)}` : delta === 0 ? "HÒA" : `-${formatShortMoney(-delta)}`, rx + rw / 2, ry + 174);
    c.fillStyle = PALETTE.muted;
    c.font = `700 16px ${FONT_UI}`;
    c.fillText("Số dư VNĐ:", rx + rw / 2, ry + 216);
    c.fillStyle = PALETTE.text;
    c.font = `800 20px ${FONT_MONO}`;
    c.fillText(formatShortMoney(balance || 0), rx + rw / 2, ry + 246);
  } else {
    c.fillStyle = PALETTE.text;
    c.font = `700 17px ${FONT_UI}`;
    c.fillText("Nhắn trực tiếp:", rx + rw / 2, ry + 160);
    drawPill(c, rx + 26, ry + 178, rw - 52, 38, "rut (Rút bài)", { bg: "rgba(46,204,113,0.18)", stroke: PALETTE.emerald, color: PALETTE.emerald, fontSize: 16 });
    drawPill(c, rx + 26, ry + 228, rw - 52, 38, "dan (Dằn bài)", { bg: "rgba(253,224,141,0.18)", stroke: PALETTE.goldA, color: PALETTE.goldA, fontSize: 16 });
  }
  return saveCanvas(canvas, "xidach");
}

export async function renderThreeCardCard({ title, playerCards, botCards, playerLabel, botLabel, delta, balance }) {
  const W = 900, H = 430;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const won = delta > 0;
  drawBackdrop(c, W, H, "#1c1324", "#090810", won ? "rgba(46,204,113,0.22)" : "rgba(253,224,141,0.18)");
  drawHeader(c, W, title, "Đấu bài 3 lá cùng Nhà Cái", delta > 0 ? "CHIẾN THẮNG" : delta === 0 ? "HÒA CƯỢC" : "THUA CƯỢC", delta > 0 ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson);

  const panels = [
    { x: 40, name: "BÀI CỦA BẠN", label: playerLabel, cards: playerCards, win: delta > 0, color: PALETTE.cyan },
    { x: 472, name: "BÀI NHÀ CÁI", label: botLabel, cards: botCards, win: delta < 0, color: PALETTE.crimson },
  ];
  for (const p of panels) {
    roundRect(c, p.x, 128, 388, 224, 20);
    c.fillStyle = PALETTE.bgCard;
    c.fill();
    c.strokeStyle = p.win ? PALETTE.goldA : "rgba(255,255,255,0.10)";
    c.lineWidth = p.win ? 3 : 1.5;
    c.stroke();

    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = p.color;
    c.font = `700 18px ${FONT_UI}`;
    c.fillText(p.name, p.x + 20, 160);
    drawPill(c, p.x + 206, 136, 164, 32, p.label, { bg: `${p.color}22`, stroke: p.color, color: "#fff", fontSize: 15 });
    p.cards.forEach((card, i) => drawPlayingCard(c, p.x + 28 + i * 116, 190, 100, 140, card, { highlight: p.win }));
  }

  c.textAlign = "center";
  c.fillStyle = delta > 0 ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson;
  c.font = `800 28px ${FONT_MONO}`;
  c.fillText(`${delta > 0 ? `+${formatShortMoney(delta)} VNĐ` : delta === 0 ? "HÒA — HOÀN CƯỢC" : `-${formatShortMoney(-delta)} VNĐ`}  •  Số dư: ${formatShortMoney(balance)} VNĐ`, W / 2, 398);
  return saveCanvas(canvas, "threecard");
}

export async function renderPokerCard({ board, player, dealer, pLabel, dLabel, delta, balance }) {
  const W = 940, H = 560;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const won = delta > 0;
  drawBackdrop(c, W, H, "#0e221b", "#060b09", "rgba(253,224,141,0.20)");
  drawHeader(c, W, "TEXAS HOLD'EM POKER", "5 lá bàn chung + 2 lá bài tẩy", delta > 0 ? "THẮNG POT" : delta === 0 ? "CHIA POT" : "THUA POT", delta > 0 ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson);

  // Community board felt oval
  roundRect(c, 44, 124, W - 88, 174, 86);
  const felt = c.createLinearGradient(0, 124, 0, 298);
  felt.addColorStop(0, "#145338");
  felt.addColorStop(1, "#0b2e1f");
  c.fillStyle = felt;
  c.fill();
  c.strokeStyle = PALETTE.goldB;
  c.lineWidth = 4;
  c.stroke();

  c.textAlign = "center";
  c.fillStyle = "rgba(253,224,141,0.85)";
  c.font = `700 14px ${FONT_UI}`;
  c.fillText("BÀI CHUNG (COMMUNITY CARDS)", W / 2, 148);
  board.forEach((card, i) => drawPlayingCard(c, 198 + i * 112, 158, 92, 126, card));

  // Bottom row: Player vs Bot
  const hands = [
    { x: 44, title: "TAY BẠN", label: pLabel, cards: player, win: delta > 0, accent: PALETTE.cyan },
    { x: 484, title: "TAY BOT", label: dLabel, cards: dealer, win: delta < 0, accent: PALETTE.crimson },
  ];
  for (const h of hands) {
    roundRect(c, h.x, 318, 412, 174, 20);
    c.fillStyle = PALETTE.bgCard;
    c.fill();
    c.strokeStyle = h.win ? PALETTE.goldA : "rgba(255,255,255,0.10)";
    c.lineWidth = h.win ? 3 : 1.5;
    c.stroke();

    h.cards.forEach((card, i) => drawPlayingCard(c, h.x + 22 + i * 96, 342, 86, 122, card, { highlight: h.win }));
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = h.accent;
    c.font = `700 18px ${FONT_UI}`;
    c.fillText(h.title, h.x + 222, 384);
    c.fillStyle = PALETTE.text;
    c.font = `700 19px ${FONT_UI}`;
    const lines = wrapLines(c, h.label, 176, 2);
    lines.forEach((ln, idx) => c.fillText(ln, h.x + 222, 416 + idx * 24));
  }

  c.textAlign = "center";
  c.fillStyle = delta > 0 ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson;
  c.font = `800 26px ${FONT_MONO}`;
  c.fillText(`${delta > 0 ? `+${formatShortMoney(delta)} VNĐ` : delta === 0 ? "CHIA POT" : `-${formatShortMoney(-delta)} VNĐ`}  •  Số dư: ${formatShortMoney(balance)} VNĐ`, W / 2, 534);
  return saveCanvas(canvas, "poker");
}

// =========================================================================
// 3. PERSISTENT RPG / ECONOMY GAMES (FARM + LIVESTOCK, FISHING, WARRIOR)
// =========================================================================

/** Draws cute cartoon illustrations for all 7 crops & 6 farm animals/poultry. */
export function drawFarmItemIcon(c, key, cx, cy, r = 24) {
  c.save();
  c.translate(cx, cy);
  const s = r / 24;
  c.scale(s, s);

  if (key === "lua") {
    // Golden rice stalks
    c.strokeStyle = "#15803d";
    c.lineWidth = 3;
    c.lineCap = "round";
    for (const [dx, curve] of [[-7, -10], [0, 0], [7, 10]]) {
      c.beginPath();
      c.moveTo(dx * 0.4, 16);
      c.quadraticCurveTo(dx, 0, curve, -14);
      c.stroke();
      c.fillStyle = "#facc15";
      c.strokeStyle = "#b45309";
      c.lineWidth = 1;
      for (let g = 0; g < 4; g++) {
        const gx = dx * 0.6 + (curve - dx * 0.6) * (0.45 + g * 0.16);
        const gy = 2 - g * 4.5;
        c.beginPath();
        c.ellipse(gx, gy, 3.2, 1.9, dx < 0 ? -0.6 : 0.6, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }
      c.strokeStyle = "#15803d";
      c.lineWidth = 2.6;
    }
    // Soil mound
    c.fillStyle = "#78350f";
    c.beginPath();
    c.ellipse(0, 16, 13, 4.5, 0, 0, Math.PI * 2);
    c.fill();
  } else if (key === "ngo") {
    // Yellow corn cob + green husks
    c.fillStyle = "#facc15";
    c.strokeStyle = "#ca8a04";
    c.lineWidth = 1.8;
    c.beginPath();
    c.ellipse(0, -2, 8.5, 14, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // Corn kernels dots
    c.fillStyle = "#eab308";
    for (let row = -9; row <= 5; row += 4.5) {
      for (let col = -4; col <= 4; col += 4) {
        c.beginPath();
        c.arc(col, row, 1.3, 0, Math.PI * 2);
        c.fill();
      }
    }
    // Green husks
    c.fillStyle = "#22c55e";
    c.strokeStyle = "#15803d";
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(-2, 14);
    c.quadraticCurveTo(-15, 6, -12, -8);
    c.quadraticCurveTo(-6, 4, 0, 12);
    c.closePath();
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(2, 14);
    c.quadraticCurveTo(15, 6, 12, -8);
    c.quadraticCurveTo(6, 4, 0, 12);
    c.closePath();
    c.fill();
    c.stroke();
  } else if (key === "cachua") {
    // Glossy red tomato
    const g = c.createRadialGradient(-5, -5, 2, 0, 2, 16);
    g.addColorStop(0, "#ff6b6b");
    g.addColorStop(0.6, "#ef4444");
    g.addColorStop(1, "#b91c1c");
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 3, 14, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#991b1b";
    c.lineWidth = 1.6;
    c.stroke();
    // Specular shine
    c.fillStyle = "rgba(255,255,255,0.5)";
    c.beginPath();
    c.ellipse(-5, -3, 3.8, 2.2, -0.5, 0, Math.PI * 2);
    c.fill();
    // Green leaf crown
    c.fillStyle = "#16a34a";
    for (let a = -1.1; a <= 1.1; a += 0.72) {
      c.save();
      c.translate(0, -10);
      c.rotate(a);
      c.beginPath();
      c.ellipse(0, 0, 7, 2.6, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
    c.strokeStyle = "#15803d";
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(0, -10);
    c.lineTo(1, -17);
    c.stroke();
  } else if (key === "dau") {
    // Cute red strawberry with seeds
    const g = c.createRadialGradient(-4, -4, 2, 0, 2, 16);
    g.addColorStop(0, "#fb7185");
    g.addColorStop(0.55, "#e11d48");
    g.addColorStop(1, "#9f1239");
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, 16);
    c.bezierCurveTo(-15, 8, -16, -9, 0, -10);
    c.bezierCurveTo(16, -9, 15, 8, 0, 16);
    c.closePath();
    c.fill();
    c.strokeStyle = "#881337";
    c.lineWidth = 1.5;
    c.stroke();
    // Yellow seeds
    c.fillStyle = "#fef08a";
    for (const [sx, sy] of [[-5, -2], [5, -2], [0, 2], [-4, 6], [4, 6], [0, 10]]) {
      c.beginPath();
      c.arc(sx, sy, 1.3, 0, Math.PI * 2);
      c.fill();
    }
    // Green leafy cap
    c.fillStyle = "#22c55e";
    c.beginPath();
    c.moveTo(-10, -9);
    c.lineTo(-4, -14);
    c.lineTo(0, -10);
    c.lineTo(4, -14);
    c.lineTo(10, -9);
    c.lineTo(0, -6);
    c.closePath();
    c.fill();
  } else if (key === "xoai") {
    // Golden mango
    const g = c.createLinearGradient(-10, -12, 12, 14);
    g.addColorStop(0, "#fde047");
    g.addColorStop(0.6, "#f59e0b");
    g.addColorStop(1, "#ea580c");
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(1, 2, 11, 14.5, 0.25, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#b45309";
    c.lineWidth = 1.5;
    c.stroke();
    c.fillStyle = "#16a34a";
    c.beginPath();
    c.ellipse(7, -12, 7, 3.2, -0.4, 0, Math.PI * 2);
    c.fill();
  } else if (key === "saurieng") {
    // Spiky durian
    c.fillStyle = "#65a30d";
    c.strokeStyle = "#365314";
    c.lineWidth = 1.6;
    c.beginPath();
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      const rad = i % 2 === 0 ? 15.5 : 11.5;
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad + 2;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = "#fde047";
    c.beginPath();
    c.ellipse(0, 3, 6, 4.5, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#78350f";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(0, -12);
    c.lineTo(0, -18);
    c.stroke();
  } else if (key === "nhan") {
    // Golden ginseng root + red berries
    c.fillStyle = "#f59e0b";
    c.strokeStyle = "#92400e";
    c.lineWidth = 1.6;
    c.beginPath();
    c.ellipse(0, 4, 7, 11, 0, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(-4, 12); c.lineTo(-9, 18);
    c.moveTo(4, 12); c.lineTo(9, 18);
    c.stroke();
    c.fillStyle = "#22c55e";
    c.beginPath();
    c.ellipse(-8, -8, 6.5, 3, -0.4, 0, Math.PI * 2);
    c.ellipse(8, -8, 6.5, 3, 0.4, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#ef4444";
    for (const [bx, by] of [[-3, -13], [0, -15], [3, -13]]) {
      c.beginPath(); c.arc(bx, by, 2.4, 0, Math.PI * 2); c.fill();
    }
  } else if (key === "ga") {
    // Cute White Hen (Gà Mái)
    c.fillStyle = "#ffffff";
    c.strokeStyle = "#94a3b8";
    c.lineWidth = 1.6;
    c.beginPath();
    c.ellipse(2, 6, 13, 10, 0, 0, Math.PI * 2);
    c.fill(); c.stroke();
    c.beginPath();
    c.arc(-6, -5, 8.5, 0, Math.PI * 2);
    c.fill(); c.stroke();
    // Wing
    c.fillStyle = "#f1f5f9";
    c.beginPath();
    c.ellipse(5, 6, 7, 4.5, -0.2, 0, Math.PI * 2);
    c.fill(); c.stroke();
    // Red comb & wattle
    c.fillStyle = "#ef4444";
    c.beginPath();
    c.arc(-8, -14, 3, 0, Math.PI * 2);
    c.arc(-4, -15, 3.2, 0, Math.PI * 2);
    c.arc(0, -13, 2.6, 0, Math.PI * 2);
    c.fill();
    // Orange beak
    c.fillStyle = "#f97316";
    c.beginPath();
    c.moveTo(-14, -5); c.lineTo(-19, -3); c.lineTo(-14, -1); c.closePath();
    c.fill();
    // Eye
    c.fillStyle = "#0f172a";
    c.beginPath(); c.arc(-9, -6, 1.8, 0, Math.PI * 2); c.fill();
  } else if (key === "vit") {
    // Adorable Yellow Duck (Vịt Bầu)
    c.fillStyle = "#fde047";
    c.strokeStyle = "#ca8a04";
    c.lineWidth = 1.6;
    c.beginPath();
    c.ellipse(2, 6, 13, 9.5, 0, 0, Math.PI * 2);
    c.fill(); c.stroke();
    c.beginPath();
    c.arc(-6, -5, 8.5, 0, Math.PI * 2);
    c.fill(); c.stroke();
    // Orange duck bill
    c.fillStyle = "#f97316";
    c.beginPath();
    c.ellipse(-15, -3.5, 5.5, 2.8, 0, 0, Math.PI * 2);
    c.fill();
    // Wing
    c.fillStyle = "#facc15";
    c.beginPath();
    c.ellipse(5, 6, 7, 4.5, 0.1, 0, Math.PI * 2);
    c.fill(); c.stroke();
    c.fillStyle = "#0f172a";
    c.beginPath(); c.arc(-9, -6.5, 1.8, 0, Math.PI * 2); c.fill();
  } else if (key === "tho") {
    // Fluffy White Bunny (Thỏ Trắng)
    c.fillStyle = "#ffffff";
    c.strokeStyle = "#cbd5e1";
    c.lineWidth = 1.6;
    // Ears
    c.beginPath();
    c.ellipse(-5, -13, 3.8, 9, -0.15, 0, Math.PI * 2);
    c.ellipse(5, -13, 3.8, 9, 0.15, 0, Math.PI * 2);
    c.fill(); c.stroke();
    c.fillStyle = "#fbcfe8";
    c.beginPath();
    c.ellipse(-5, -13, 1.8, 5.5, -0.15, 0, Math.PI * 2);
    c.ellipse(5, -13, 1.8, 5.5, 0.15, 0, Math.PI * 2);
    c.fill();
    // Head
    c.fillStyle = "#ffffff";
    c.beginPath(); c.arc(0, 3, 12.5, 0, Math.PI * 2); c.fill(); c.stroke();
    // Eyes & pink nose
    c.fillStyle = "#0f172a";
    c.beginPath(); c.arc(-4.5, 1, 1.8, 0, Math.PI * 2); c.arc(4.5, 1, 1.8, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#f472b6";
    c.beginPath(); c.arc(0, 5, 2.2, 0, Math.PI * 2); c.fill();
  } else if (key === "heo") {
    // Chubby Pink Pig (Heo Hồng)
    c.fillStyle = "#f9a8d4";
    c.strokeStyle = "#db2777";
    c.lineWidth = 1.6;
    // Ears
    c.beginPath();
    c.ellipse(-10, -8, 4.5, 5.5, -0.5, 0, Math.PI * 2);
    c.ellipse(10, -8, 4.5, 5.5, 0.5, 0, Math.PI * 2);
    c.fill(); c.stroke();
    // Face
    c.beginPath(); c.arc(0, 2, 13.5, 0, Math.PI * 2); c.fill(); c.stroke();
    // Snout
    c.fillStyle = "#f472b6";
    c.beginPath(); c.ellipse(0, 5, 6.2, 4.2, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = "#831843";
    c.beginPath(); c.arc(-2.2, 5, 1.3, 0, Math.PI * 2); c.arc(2.2, 5, 1.3, 0, Math.PI * 2); c.fill();
    // Eyes
    c.fillStyle = "#0f172a";
    c.beginPath(); c.arc(-5.2, -1.5, 1.8, 0, Math.PI * 2); c.arc(5.2, -1.5, 1.8, 0, Math.PI * 2); c.fill();
  } else if (key === "cuu") {
    // Fluffy Cloud Sheep (Cừu Bông)
    c.fillStyle = "#ffffff";
    c.strokeStyle = "#cbd5e1";
    c.lineWidth = 1.5;
    for (const [wx, wy] of [[-9, -4], [0, -10], [9, -4], [-10, 5], [10, 5], [0, 10]]) {
      c.beginPath(); c.arc(wx, wy, 7.5, 0, Math.PI * 2); c.fill(); c.stroke();
    }
    // Dark cute face
    c.fillStyle = "#334155";
    c.beginPath(); c.ellipse(0, 2, 8.5, 9.5, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#ffffff";
    c.beginPath(); c.arc(-3.2, 0, 1.8, 0, Math.PI * 2); c.arc(3.2, 0, 1.8, 0, Math.PI * 2); c.fill();
  } else if (key === "bo") {
    // Adorable Dairy Cow (Bò Sữa)
    c.fillStyle = "#ffffff";
    c.strokeStyle = "#64748b";
    c.lineWidth = 1.6;
    // Horns
    c.fillStyle = "#fde68a";
    c.beginPath();
    c.ellipse(-8, -12, 2.8, 5, -0.4, 0, Math.PI * 2);
    c.ellipse(8, -12, 2.8, 5, 0.4, 0, Math.PI * 2);
    c.fill();
    // Ears
    c.fillStyle = "#1e293b";
    c.beginPath();
    c.ellipse(-13, -4, 4.5, 2.8, -0.3, 0, Math.PI * 2);
    c.ellipse(13, -4, 4.5, 2.8, 0.3, 0, Math.PI * 2);
    c.fill();
    // Head
    c.fillStyle = "#ffffff";
    c.beginPath(); c.arc(0, 0, 12.5, 0, Math.PI * 2); c.fill(); c.stroke();
    // Black cow spot
    c.fillStyle = "#1e293b";
    c.beginPath(); c.arc(-5, -5, 5, 0, Math.PI * 2); c.fill();
    // Pink muzzle
    c.fillStyle = "#fbcfe8";
    c.beginPath(); c.ellipse(0, 7, 9.5, 5.8, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = "#9d174d";
    c.beginPath(); c.arc(-3.5, 7, 1.4, 0, Math.PI * 2); c.arc(3.5, 7, 1.4, 0, Math.PI * 2); c.fill();
    // Eyes
    c.fillStyle = "#0f172a";
    c.beginPath(); c.arc(-4.5, -1, 1.8, 0, Math.PI * 2); c.arc(4.5, -1, 1.8, 0, Math.PI * 2); c.fill();
  } else {
    // Fallback cute leaf sprout
    c.fillStyle = "#4ade80";
    c.beginPath();
    c.ellipse(-6, -4, 8, 4.5, -0.5, 0, Math.PI * 2);
    c.ellipse(6, -4, 8, 4.5, 0.5, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Draws top-left AAA Game HUD pills (Level star + VNĐ gold coin + extra stat pill). */
function drawGameHudTopBar(c, { level = 1, balance = 0, extraText = "", userName = "" }) {
  // Level Star Badge
  c.save();
  c.shadowColor = "rgba(0,0,0,0.45)";
  c.shadowBlur = 8;
  roundRect(c, 18, 16, 56, 44, 14);
  const lvG = c.createLinearGradient(18, 16, 18, 60);
  lvG.addColorStop(0, "#38bdf8");
  lvG.addColorStop(1, "#0284c7");
  c.fillStyle = lvG;
  c.fill();
  c.strokeStyle = "#fde047";
  c.lineWidth = 2.6;
  c.stroke();
  c.restore();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#ffffff";
  c.font = `800 18px ${FONT_MONO}`;
  c.fillText(`L${level}`, 46, 39);

  // Gold Coin Balance Pill
  const balText = `${formatShortMoney(balance)} VNĐ`;
  c.font = `800 17px ${FONT_MONO}`;
  const bw = Math.max(170, c.measureText(balText).width + 58);
  c.save();
  c.shadowColor = "rgba(0,0,0,0.42)";
  c.shadowBlur = 8;
  roundRect(c, 84, 19, bw, 38, 19);
  c.fillStyle = "rgba(18, 22, 30, 0.82)";
  c.fill();
  c.strokeStyle = "rgba(253,224,141,0.85)";
  c.lineWidth = 2;
  c.stroke();
  c.restore();
  drawGoldCoin3D(c, 104, 38, 13, "₫");
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = "#fef08a";
  c.font = `800 17px ${FONT_MONO}`;
  c.fillText(balText, 124, 39);

  // Extra HUD pill (Plots / Bait / User)
  if (extraText || userName) {
    const label = extraText || userName;
    c.font = `700 15px ${FONT_UI}`;
    const ew = Math.min(260, Math.max(120, c.measureText(label).width + 32));
    c.save();
    c.shadowColor = "rgba(0,0,0,0.4)";
    c.shadowBlur = 8;
    roundRect(c, 84 + bw + 10, 19, ew, 38, 19);
    c.fillStyle = "rgba(18, 22, 30, 0.78)";
    c.fill();
    c.strokeStyle = "rgba(255,255,255,0.28)";
    c.lineWidth = 1.6;
    c.stroke();
    c.restore();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#f8fafc";
    c.fillText(fit(c, label, ew - 20), 84 + bw + 10 + ew / 2, 39);
  }
}

/** Illustrated Split-Screen Farm Shop Card (FULL bright 3D farm scene on left + Wooden Parchment Shop floating on right!). */
export async function renderFarmShopCard({ userName = "Bạn", crops = {}, animals = {}, balance = 0, level = 1, farm = null, prefix = "^" }) {
  await ensureGameArtLoaded();
  const cropList = Object.entries(crops);
  const animalList = Object.entries(animals);
  const W = 1280, H = 720;

  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");

  // 1. FULL BRIGHT 3D ISOMETRIC FARM SCENE (100% vivid on the left!)
  drawFullSceneArt(c, W, H, "farm");

  // 2. Top-Left Game HUD Bar
  const extra = farm ? `Đất ${farm.slots?.length || 0}/${farm.plots || 4} • Chuồng ${farm.animals?.length || 0}/${farm.barnPlots || 4}` : userName;
  drawGameHudTopBar(c, { level, balance, extraText: extra });

  // 3. Floating Warm Wooden & Cream Parchment Shop Board on the RIGHT 48% (matching reference screenshot!)
  const bx = 640, by = 46, bw = 612, bh = 650;
  c.save();
  c.shadowColor = "rgba(0,0,0,0.52)";
  c.shadowBlur = 24;
  c.shadowOffsetY = 8;
  roundRect(c, bx, by, bw, bh, 26);
  const woodBorder = c.createLinearGradient(bx, by, bx, by + bh);
  woodBorder.addColorStop(0, "#a8642c");
  woodBorder.addColorStop(0.5, "#7c4218");
  woodBorder.addColorStop(1, "#5c2e0e");
  c.fillStyle = woodBorder;
  c.fill();
  c.restore();

  roundRect(c, bx + 11, by + 11, bw - 22, bh - 22, 20);
  const parch = c.createLinearGradient(bx, by + 11, bx, by + bh - 11);
  parch.addColorStop(0, "#fdf6e7");
  parch.addColorStop(1, "#f2e1c2");
  c.fillStyle = parch;
  c.fill();
  c.strokeStyle = "#d4a36a";
  c.lineWidth = 2;
  c.stroke();

  // Wooden Roof Signboard: "SHOP NÔNG TRẠI" with green leaves
  const sw = 340, sh = 56, sx = bx + bw / 2 - sw / 2, sy = by - 16;
  c.save();
  c.shadowColor = "rgba(0,0,0,0.45)";
  c.shadowBlur = 10;
  c.shadowOffsetY = 4;
  roundRect(c, sx, sy, sw, sh, 16);
  const signG = c.createLinearGradient(sx, sy, sx, sy + sh);
  signG.addColorStop(0, "#b46a2c");
  signG.addColorStop(1, "#6f3812");
  c.fillStyle = signG;
  c.fill();
  c.strokeStyle = "#fde08d";
  c.lineWidth = 2.4;
  c.stroke();
  c.restore();

  for (const side of [-1, 1]) {
    c.save();
    c.translate(bx + bw / 2 + side * (sw / 2 - 10), sy + 12);
    c.fillStyle = "#22c55e";
    c.strokeStyle = "#15803d";
    c.lineWidth = 1.4;
    c.beginPath();
    c.ellipse(0, 0, 12, 6, side * 0.5, 0, Math.PI * 2);
    c.fill(); c.stroke();
    c.restore();
  }
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#fffbeb";
  c.font = `700 26px ${FONT_UI}`;
  c.fillText("SHOP NÔNG TRẠI", bx + bw / 2, sy + sh / 2 + 1);

  // Two Tab Headers inside right panel: Cây trồng | Vật nuôi
  const colGap = 12;
  const colW = (bw - 44 - colGap) / 2;
  const col1X = bx + 22;
  const col2X = col1X + colW + colGap;
  const tabY = by + 54;

  roundRect(c, col1X, tabY, colW, 38, 12);
  c.fillStyle = "#16a34a";
  c.fill();
  c.fillStyle = "#ffffff";
  c.font = `700 17px ${FONT_UI}`;
  c.fillText("Cây trồng (trong)", col1X + colW / 2, tabY + 20);

  roundRect(c, col2X, tabY, colW, 38, 12);
  c.fillStyle = "#d97706";
  c.fill();
  c.fillStyle = "#ffffff";
  c.fillText("Vật nuôi (nuoi)", col2X + colW / 2, tabY + 20);

  const listTop = tabY + 48;
  const itemH = 66;
  const itemGap = 7;

  const drawCompactShopRow = (x, y, w, h, key, item, isAnimal) => {
    roundRect(c, x, y, w, h, 12);
    c.fillStyle = "#fffdf8";
    c.fill();
    c.strokeStyle = isAnimal ? "#e6b87c" : "#a3d9a5";
    c.lineWidth = 1.8;
    c.stroke();

    roundRect(c, x + 7, y + 8, 50, 50, 10);
    c.fillStyle = isAnimal ? "#fef3c7" : "#dcfce7";
    c.fill();
    drawFarmItemIcon(c, key, x + 32, y + 33, 20);

    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = "#451a03";
    c.font = `700 16px ${FONT_UI}`;
    c.fillText(fit(c, item.name, w - 144), x + 64, y + 27);

    c.fillStyle = "#78716c";
    c.font = `700 11px ${FONT_UI}`;
    c.fillText(`Thu +${formatShortMoney(item.sell)} • ${item.mins}p`, x + 64, y + 49);

    // Compact price/code tag on right
    const pw = 76;
    roundRect(c, x + w - pw - 6, y + 11, pw, 44, 9);
    c.fillStyle = isAnimal ? "#fff7ed" : "#f0fdf4";
    c.fill();
    c.strokeStyle = isAnimal ? "#f59e0b" : "#22c55e";
    c.lineWidth = 1.3;
    c.stroke();

    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = isAnimal ? "#b45309" : "#15803d";
    c.font = `800 12px ${FONT_MONO}`;
    c.fillText(formatShortMoney(item.cost), x + w - pw / 2 - 6, y + 25);
    c.fillStyle = "#57534e";
    c.font = `800 11px ${FONT_MONO}`;
    c.fillText(key, x + w - pw / 2 - 6, y + 43);
  };

  cropList.forEach(([k, v], i) => drawCompactShopRow(col1X, listTop + i * (itemH + itemGap), colW, itemH, k, v, false));
  animalList.forEach(([k, v], i) => drawCompactShopRow(col2X, listTop + i * (itemH + itemGap), colW, itemH, k, v, true));

  // Bottom bar inside shop board
  const fy = by + bh - 50;
  roundRect(c, bx + 22, fy, bw - 44, 30, 10);
  c.fillStyle = "#78350f";
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#fef3c7";
  c.font = `700 13px ${FONT_UI}`;
  c.fillText(`${prefix}nongtrai trong <mã> | nuoi <mã> | ban @tag <mã> <giá> | morong chuong <số>`, bx + bw / 2, fy + 15);

  return saveCanvas(canvas, "farmshop");
}

/** Split-Screen 3D Farm Card (Full bright isometric farm on left + Warm Wooden Farm Status Board on right!). */
export async function renderFarmCard({ userName, farm, crops, animals = {}, balance, level = 1, subtitle = "" }) {
  await ensureGameArtLoaded();
  const W = 1280, H = 720;
  const barnPlots = Number.isFinite(farm.barnPlots) ? farm.barnPlots : 4;
  const animalSlots = Array.isArray(farm.animals) ? farm.animals : [];

  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");

  // 1. FULL BRIGHT 3D ISOMETRIC FARM SCENE
  drawFullSceneArt(c, W, H, "farm");

  // 2. Top-Left Game HUD Bar
  drawGameHudTopBar(c, {
    level,
    balance,
    extraText: `Đất ${farm.slots.length}/${farm.plots} • Chuồng ${animalSlots.length}/${barnPlots}`,
  });

  // 3. Floating Warm Wooden Farm Board on the RIGHT 50%
  const bx = 616, by = 40, bw = 638, bh = 656;
  c.save();
  c.shadowColor = "rgba(0,0,0,0.52)";
  c.shadowBlur = 24;
  c.shadowOffsetY = 8;
  roundRect(c, bx, by, bw, bh, 26);
  const woodG = c.createLinearGradient(bx, by, bx, by + bh);
  woodG.addColorStop(0, "#a8642c");
  woodG.addColorStop(1, "#5c2e0e");
  c.fillStyle = woodG;
  c.fill();
  c.restore();

  roundRect(c, bx + 11, by + 11, bw - 22, bh - 22, 20);
  const parch = c.createLinearGradient(bx, by + 11, bx, by + bh - 11);
  parch.addColorStop(0, "#fdf6e7");
  parch.addColorStop(1, "#f2e1c2");
  c.fillStyle = parch;
  c.fill();

  // Header ribbon
  roundRect(c, bx + 22, by + 20, bw - 44, 54, 14);
  const hdrG = c.createLinearGradient(bx + 22, by + 20, bx + 22, by + 74);
  hdrG.addColorStop(0, "#8c4a1c");
  hdrG.addColorStop(1, "#5c2e0e");
  c.fillStyle = hdrG;
  c.fill();
  c.strokeStyle = "#fde08d";
  c.lineWidth = 2;
  c.stroke();

  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = "#fffbeb";
  c.font = `700 22px ${FONT_UI}`;
  c.fillText(fit(c, `NÔNG TRẠI • ${userName.toUpperCase()}`, bw - 80), bx + 38, by + 48);
  c.fillStyle = "#fde68a";
  c.font = `700 13px ${FONT_UI}`;
  c.fillText(fit(c, subtitle || `Đất trồng: ${farm.slots.length}/${farm.plots} ô  •  Chuồng nuôi: ${animalSlots.length}/${barnPlots} chỗ`, bw - 80), bx + 38, by + 67);

  const now = Date.now();
  const cols = 3;
  const tileW = (bw - 44 - (cols - 1) * 10) / cols;
  const tileH = 92;

  // Section 1: CÂY TRỒNG (show up to 6 slots cleanly in 2x3 grid + summary if more)
  const cropHeadY = by + 94;
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = "#15803d";
  c.font = `700 15px ${FONT_UI}`;
  c.fillText(`KHU RUỘNG CÂY TRỒNG (${farm.slots.length}/${farm.plots} Ô)`, bx + 24, cropHeadY);

  const showCrops = Math.min(6, farm.plots);
  for (let i = 0; i < showCrops; i++) {
    const r = Math.floor(i / cols), cc = i % cols;
    const x = bx + 22 + cc * (tileW + 10);
    const y = cropHeadY + 14 + r * (tileH + 8);
    const slot = farm.slots[i];
    const crop = slot ? crops[slot.key] : null;
    const totalMs = (crop?.mins || 5) * 60_000;
    const remMs = slot ? Math.max(0, slot.readyAt - now) : 0;
    const ready = slot && remMs === 0;
    const prog = slot ? (ready ? 1 : Math.max(0.08, 1 - remMs / totalMs)) : 0;

    roundRect(c, x, y, tileW, tileH, 13);
    c.fillStyle = !slot ? "#efe2c8" : ready ? "#fef9c3" : "#f0fdf4";
    c.fill();
    c.strokeStyle = ready ? "#f59e0b" : slot ? "#22c55e" : "#d6c09a";
    c.lineWidth = ready ? 2.2 : 1.5;
    c.stroke();

    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = "#78716c";
    c.font = `800 11px ${FONT_MONO}`;
    c.fillText(`Ô #${i + 1}`, x + 10, y + 18);

    if (!slot) {
      c.textAlign = "center";
      c.fillStyle = "#a89270";
      c.font = `700 14px ${FONT_UI}`;
      c.fillText("Đất trống", x + tileW / 2, y + 56);
    } else {
      drawFarmItemIcon(c, slot.key, x + 28, y + 44, 16);
      c.textAlign = "left";
      c.fillStyle = "#451a03";
      c.font = `700 14px ${FONT_UI}`;
      c.fillText(fit(c, crop?.name || slot.key, tileW - 56), x + 48, y + 48);
      const minsLeft = Math.ceil(remMs / 60_000);
      drawProgressBar(c, x + 10, y + 65, tileW - 20, 19, prog, ready ? "#fbbf24" : "#22c55e", ready ? "#d97706" : "#15803d", ready ? "THU HOẠCH!" : `${minsLeft}p`);
    }
  }

  // Section 2: CHUỒNG VẬT NUÔI & GIA CẦM (up to 6 pens cleanly in 2x3 grid)
  const barnHeadY = cropHeadY + 14 + 2 * (tileH + 8) + 18;
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = "#b45309";
  c.font = `700 15px ${FONT_UI}`;
  c.fillText(`CHUỒNG VẬT NUÔI & GIA CẦM (${animalSlots.length}/${barnPlots} CHỖ)`, bx + 24, barnHeadY);

  const showBarn = Math.min(6, barnPlots);
  for (let i = 0; i < showBarn; i++) {
    const r = Math.floor(i / cols), cc = i % cols;
    const x = bx + 22 + cc * (tileW + 10);
    const y = barnHeadY + 14 + r * (tileH + 8);
    const slot = animalSlots[i];
    const an = slot ? animals[slot.key] : null;
    const totalMs = (an?.mins || 15) * 60_000;
    const remMs = slot ? Math.max(0, slot.readyAt - now) : 0;
    const ready = slot && remMs === 0;
    const prog = slot ? (ready ? 1 : Math.max(0.08, 1 - remMs / totalMs)) : 0;

    roundRect(c, x, y, tileW, tileH, 13);
    c.fillStyle = !slot ? "#efe2c8" : ready ? "#fef3c7" : "#fff7ed";
    c.fill();
    c.strokeStyle = ready ? "#f59e0b" : slot ? "#fb923c" : "#d6c09a";
    c.lineWidth = ready ? 2.2 : 1.5;
    c.stroke();

    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = "#78716c";
    c.font = `800 11px ${FONT_MONO}`;
    c.fillText(`#${i + 1}`, x + 10, y + 18);

    if (!slot) {
      c.textAlign = "center";
      c.fillStyle = "#a89270";
      c.font = `700 14px ${FONT_UI}`;
      c.fillText("Chuồng trống", x + tileW / 2, y + 56);
    } else {
      drawFarmItemIcon(c, slot.key, x + 28, y + 44, 17);
      c.textAlign = "left";
      c.fillStyle = "#451a03";
      c.font = `700 14px ${FONT_UI}`;
      c.fillText(fit(c, an?.name || slot.key, tileW - 56), x + 48, y + 48);
      const minsLeft = Math.ceil(remMs / 60_000);
      drawProgressBar(c, x + 10, y + 65, tileW - 20, 19, prog, ready ? "#fbbf24" : "#fb923c", ready ? "#d97706" : "#ea580c", ready ? "THU HOẠCH!" : `${minsLeft}p`);
    }
  }

  // Footer inside board
  const fy = by + bh - 48;
  roundRect(c, bx + 22, fy, bw - 44, 28, 9);
  c.fillStyle = "#78350f";
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#fef3c7";
  c.font = `700 12px ${FONT_UI}`;
  c.fillText("^nongtrai shop | trong | nuoi | tuoi | choan | thuhoach | morong chuong <số>", bx + bw / 2, fy + 14);

  return saveCanvas(canvas, "farm");
}

const RARITY_COLOR = {
  "Rác": "#94a3b8",
  "Thường": "#cbd5e1",
  "Khá": "#38bdf8",
  "Hiếm": "#a78bfa",
  "Sử thi": "#f472b6",
  "Huyền thoại": "#fbbf24",
  "Thần thoại": "#ff5c6c",
};

function drawFishingGearIcon(c, key, cx, cy, r = 20) {
  c.save();
  c.translate(cx, cy);
  const s = r / 20;
  c.scale(s, s);
  if (["tre", "carbon", "biensau", "huyenthoai"].includes(key)) {
    const col = key === "tre" ? "#eab308" : key === "carbon" ? "#cbd5e1" : key === "biensau" ? "#38bdf8" : "#fde047";
    c.strokeStyle = col;
    c.lineWidth = 3.2;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(-14, 14);
    c.quadraticCurveTo(0, 0, 14, -14);
    c.stroke();
    // Reel
    c.fillStyle = "#334155";
    c.strokeStyle = col;
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(-7, 7, 5, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // Line tip
    c.strokeStyle = "rgba(255,255,255,0.7)";
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(14, -14);
    c.lineTo(14, 4);
    c.stroke();
  } else if (key.startsWith("cuoc")) {
    const col = key === "cuoc1" ? "#e2e8f0" : key === "cuoc2" ? "#34d399" : key === "cuoc3" ? "#38bdf8" : "#fbbf24";
    // Fishing line spool
    c.fillStyle = "#1e293b";
    c.strokeStyle = col;
    c.lineWidth = 2.4;
    c.beginPath();
    c.arc(0, 0, 13, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.beginPath();
    c.arc(0, 0, 8, 0, Math.PI * 2);
    c.strokeStyle = col;
    c.lineWidth = 3.2;
    c.stroke();
    c.fillStyle = "#0f172a";
    c.beginPath();
    c.arc(0, 0, 4, 0, Math.PI * 2);
    c.fill();
  } else if (key === "giun") {
    // Pink earthworm
    c.strokeStyle = "#f472b6";
    c.lineWidth = 5;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(-12, 6);
    c.bezierCurveTo(-6, -12, 4, 14, 12, -6);
    c.stroke();
    c.strokeStyle = "#fbcfe8";
    c.lineWidth = 1.5;
    c.stroke();
  } else if (key === "tom") {
    // Bright orange shrimp
    c.fillStyle = "#fb923c";
    c.strokeStyle = "#c2410c";
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(0, 2, 11, Math.PI * 0.9, Math.PI * 2.15);
    c.quadraticCurveTo(6, 10, -4, 8);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = "#0f172a";
    c.beginPath();
    c.arc(8, -2, 1.8, 0, Math.PI * 2);
    c.fill();
  } else {
    // Luxury golden bait box
    roundRect(c, -13, -9, 26, 18, 4);
    c.fillStyle = "#fbbf24";
    c.fill();
    c.strokeStyle = "#fef3c7";
    c.lineWidth = 1.6;
    c.stroke();
    c.fillStyle = "#78350f";
    c.fillRect(-13, -2, 26, 4);
    c.fillStyle = "#fffbeb";
    c.beginPath();
    c.arc(0, 0, 3.2, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Split-Screen POV Fishing Simulator Shop Card (Full bright 3D POV rod & lake on left + Dark Glass Shop floating on right!). */
export async function renderFishingShopCard({ userName = "Cần Thủ", rods = {}, lines = {}, baits = {}, fish = {}, balance = 0, prefix = "^" }) {
  await ensureGameArtLoaded();
  const W = 1280, H = 720;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");

  // 1. FULL BRIGHT 3D POV FISHING SIMULATOR SCENE (hands + carbon rod + mountain lake!)
  drawFullSceneArt(c, W, H, "fishing");

  // 2. Top-Left Game HUD Bar
  drawGameHudTopBar(c, {
    level: fish.rodLevel || 1,
    balance,
    extraText: `Mồi: ${fish.baitQty ?? 0} • Cước: ${fish.lineLeft ?? 0} cuộn`,
  });

  // 3. Floating Sleek Dark-Glass "Cửa Hàng Đồ Câu" Panel on the RIGHT 49% (matching reference screenshot!)
  const px = 626, py = 54, pw = 626, ph = 624;
  c.save();
  c.shadowColor = "rgba(0,0,0,0.62)";
  c.shadowBlur = 24;
  c.shadowOffsetY = 8;
  roundRect(c, px, py, pw, ph, 16);
  c.fillStyle = "rgba(18, 22, 28, 0.88)";
  c.fill();
  c.strokeStyle = "rgba(253,224,141,0.55)";
  c.lineWidth = 2;
  c.stroke();
  c.restore();

  // Window Title Bar
  roundRect(c, px + 2, py + 2, pw - 4, 46, 14);
  c.fillStyle = "rgba(10, 13, 18, 0.92)";
  c.fill();
  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = "#f8fafc";
  c.font = `700 20px ${FONT_UI}`;
  c.fillText("Cửa Hàng Đồ Câu", px + 20, py + 25);
  c.textAlign = "right";
  c.fillStyle = "#fde08d";
  c.font = `700 13px ${FONT_UI}`;
  c.fillText(`Gõ ${prefix}cauca mua <mã> [sl]`, px + pw - 18, py + 25);

  // 2 Columns inside Shop Window: Left = Cần Câu & Dây Cước | Right = Mồi Câu & Cước Cao Cấp
  const colGap = 12;
  const colW = (pw - 32 - colGap) / 2;
  const col1X = px + 16;
  const col2X = col1X + colW + colGap;
  const tabY = py + 58;

  // Tab bars
  roundRect(c, col1X, tabY, colW, 32, 8);
  c.fillStyle = "rgba(251,191,36,0.22)";
  c.fill();
  c.strokeStyle = "#fbbf24";
  c.lineWidth = 1.4;
  c.stroke();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#fef08a";
  c.font = `700 14px ${FONT_UI}`;
  c.fillText("Cần Câu  (mua <mã>)", col1X + colW / 2, tabY + 17);

  roundRect(c, col2X, tabY, colW, 32, 8);
  c.fillStyle = "rgba(56,189,248,0.20)";
  c.fill();
  c.strokeStyle = "#38bdf8";
  c.lineWidth = 1.4;
  c.stroke();
  c.fillStyle = "#e0f2fe";
  c.fillText("Mồi & Dây Cước  (mua <mã> <sl>)", col2X + colW / 2, tabY + 17);

  const drawGearRow = (x, y, w, h, key, item, subText, accent, equipped = false) => {
    roundRect(c, x, y, w, h, 10);
    c.fillStyle = equipped ? "rgba(251,191,36,0.16)" : "rgba(30, 36, 46, 0.84)";
    c.fill();
    c.strokeStyle = equipped ? "#fde047" : "rgba(255,255,255,0.14)";
    c.lineWidth = equipped ? 1.8 : 1.2;
    c.stroke();

    // Icon box
    roundRect(c, x + 8, y + 8, 48, 48, 9);
    c.fillStyle = "rgba(10,14,20,0.75)";
    c.fill();
    c.strokeStyle = `${accent}88`;
    c.lineWidth = 1.2;
    c.stroke();
    drawFishingGearIcon(c, key, x + 32, y + 32, 17);

    // Name & spec
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = "#ffffff";
    c.font = `700 14px ${FONT_UI}`;
    c.fillText(fit(c, item.name, w - 150), x + 64, y + 24);
    c.fillStyle = "#94a3b8";
    c.font = `700 11px ${FONT_UI}`;
    c.fillText(fit(c, subText, w - 150), x + 64, y + 43);

    // Price + Golden "Mua Ngay" pill
    const bw = 80;
    roundRect(c, x + w - bw - 8, y + 9, bw, 46, 8);
    const btnG = c.createLinearGradient(0, y + 9, 0, y + 55);
    btnG.addColorStop(0, "rgba(251,191,36,0.28)");
    btnG.addColorStop(1, "rgba(180,83,9,0.34)");
    c.fillStyle = btnG;
    c.fill();
    c.strokeStyle = "#fbbf24";
    c.lineWidth = 1.2;
    c.stroke();

    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = "#fef08a";
    c.font = `800 12px ${FONT_MONO}`;
    c.fillText(formatShortMoney(item.cost), x + w - bw / 2 - 8, y + 23);
    c.fillStyle = "#ffffff";
    c.font = `800 11px ${FONT_MONO}`;
    c.fillText(key, x + w - bw / 2 - 8, y + 42);
  };

  // Left column: 4 Rods + 2 top lines
  const rowH = 64, rowGap = 7;
  const startY = tabY + 42;
  const rodEntries = Object.entries(rods);
  rodEntries.forEach(([k, v], i) => {
    drawGearRow(col1X, startY + i * (rowH + rowGap), colW, rowH, k, v, `Tải tối đa: ${v.maxKg} kg`, "#fbbf24", fish.rodKey === k);
  });
  const lineEntries = Object.entries(lines);
  lineEntries.slice(0, 3).forEach(([k, v], i) => {
    drawGearRow(col1X, startY + (4 + i) * (rowH + rowGap), colW, rowH, k, v, `Tải ${v.maxKg}kg • ${v.qty} cuộn`, "#38bdf8", fish.lineKey === k);
  });

  // Right column: 3 Baits + cuoc4 + Gear Status Summary box
  const baitEntries = Object.entries(baits);
  baitEntries.forEach(([k, v], i) => {
    drawGearRow(col2X, startY + i * (rowH + rowGap), colW, rowH, k, v, `1 cái / +${Math.round(v.rareBoost * 100)}% hiếm`, "#34d399", fish.baitKey === k);
  });
  if (lineEntries[3]) {
    const [k, v] = lineEntries[3];
    drawGearRow(col2X, startY + 3 * (rowH + rowGap), colW, rowH, k, v, `Tải ${v.maxKg}kg • ${v.qty} cuộn`, "#fbbf24", fish.lineKey === k);
  }

  // Right bottom quick guide box
  const gx = col2X, gy = startY + 4 * (rowH + rowGap), gw = colW, gh = 3 * rowH + 2 * rowGap;
  roundRect(c, gx, gy, gw, gh, 12);
  c.fillStyle = "rgba(10, 14, 22, 0.78)";
  c.fill();
  c.strokeStyle = "rgba(253,224,141,0.35)";
  c.lineWidth = 1.4;
  c.stroke();

  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = "#fde047";
  c.font = `700 14px ${FONT_UI}`;
  c.fillText("HƯỚNG DẪN NHANH", gx + 14, gy + 28);
  const tips = [
    `• Mua mồi SL: ${prefix}cauca mua thuonghang 50`,
    `• Mua cần/cước: ${prefix}cauca mua carbon`,
    `• Sửa cần gãy: ${prefix}cauca sua`,
    `• Xem bể cá: ${prefix}cauca be`,
    `• Bán cá bể: ${prefix}cauca banbe <stt|all>`,
    `• Mở rộng bể: ${prefix}cauca morong 12`,
  ];
  c.fillStyle = "#e2e8f0";
  c.font = `700 12px ${FONT_UI}`;
  tips.forEach((t, idx) => c.fillText(fit(c, t, gw - 24), gx + 14, gy + 54 + idx * 24));

  // Bottom gold status strip inside panel
  const fy = py + ph - 38;
  roundRect(c, px + 16, fy, pw - 32, 26, 8);
  c.fillStyle = "rgba(0,0,0,0.55)";
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#fef08a";
  c.font = `700 12px ${FONT_MONO}`;
  c.fillText(`Số dư: ${formatShortMoney(balance)} VNĐ  •  Bền cần: ${fish.rodDurability ?? 100}%  •  Cước: ${fish.lineLeft ?? 0}  •  Mồi: ${fish.baitQty ?? 0}`, px + pw / 2, fy + 13);

  return saveCanvas(canvas, "fishshop");
}

/** Split-Screen 3D Glass Aquarium Card (^cauca be) over full bright 3D lake scene. */
export async function renderAquariumCard({ userName = "Cần Thủ", fish = {}, balance = 0, prefix = "^" }) {
  await ensureGameArtLoaded();
  const tank = Array.isArray(fish.tank) ? fish.tank : [];
  const tankSize = fish.tankSize || 6;
  const W = 1280, H = 720;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const tankVal = tank.reduce((s, f) => s + Number(f.val || 0), 0);

  // 1. FULL BRIGHT 3D POV FISHING SCENE
  drawFullSceneArt(c, W, H, "fishing");

  // 2. Top-Left Game HUD Bar
  drawGameHudTopBar(c, {
    level: fish.rodLevel || 1,
    balance,
    extraText: `Bể cá ${tank.length}/${tankSize} • ${formatShortMoney(tankVal)} VNĐ`,
  });

  // 3. Floating 3D Glass Aquarium Window on the RIGHT 52%
  const px = 590, py = 46, pw = 662, ph = 636;
  drawGlassBox(c, px, py, pw, ph, "#22d3ee", {
    fillTop: "rgba(8, 38, 62, 0.88)",
    fillBot: "rgba(5, 16, 28, 0.94)",
    radius: 20,
    strokeAlpha: "cc",
    lineWidth: 2.2,
  });

  // Header
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = "#fef08a";
  c.font = `700 22px ${FONT_UI}`;
  c.fillText(fit(c, `BỂ CÁ ĐẠI DƯƠNG • ${userName.toUpperCase()}`, pw - 40), px + 22, py + 38);
  c.fillStyle = "#bae6fd";
  c.font = `700 13px ${FONT_UI}`;
  c.fillText(`Đang nuôi: ${tank.length}/${tankSize} con  •  Tổng giá trị: ${formatShortMoney(tankVal)} VNĐ`, px + 22, py + 60);

  // Grid up to 8 fish cleanly in 2x4 inside right panel
  const cols = 2;
  const showCount = Math.min(8, tankSize);
  const tileW = (pw - 44 - 12) / cols;
  const tileH = 114;
  for (let i = 0; i < showCount; i++) {
    const r = Math.floor(i / cols), cc = i % cols;
    const x = px + 22 + cc * (tileW + 12);
    const y = py + 76 + r * (tileH + 10);
    const item = tank[i];
    const rCol = item ? (RARITY_COLOR[item.rarity] || PALETTE.cyan) : "#38bdf8";

    drawGlassBox(c, x, y, tileW, tileH, rCol, {
      fillTop: item ? `${rCol}22` : "rgba(10,32,52,0.52)",
      fillBot: "rgba(6,16,28,0.90)",
      radius: 14,
      shadow: false,
      strokeAlpha: item ? "aa" : "35",
      lineWidth: item ? 1.8 : 1.1,
    });

    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = "#94a3b8";
    c.font = `800 11px ${FONT_MONO}`;
    c.fillText(`#${i + 1}`, x + 10, y + 18);

    if (!item) {
      c.textAlign = "center";
      c.fillStyle = "rgba(186,230,253,0.45)";
      c.font = `700 14px ${FONT_UI}`;
      c.fillText("Chỗ trống", x + tileW / 2, y + 64);
    } else {
      const fx = x + 36, fy = y + 58;
      c.save();
      c.fillStyle = rCol;
      c.beginPath(); c.ellipse(fx - 4, fy, 16, 10, 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.moveTo(fx + 10, fy); c.lineTo(fx + 21, fy - 9); c.lineTo(fx + 21, fy + 9); c.closePath(); c.fill();
      c.fillStyle = "#0f172a"; c.beginPath(); c.arc(fx - 11, fy - 2, 2, 0, Math.PI * 2); c.fill();
      c.restore();

      drawPill(c, x + tileW - 88, y + 7, 80, 19, item.rarity || "Thường", { bg: `${rCol}28`, stroke: rCol, color: "#fff", fontSize: 10 });
      c.textAlign = "left";
      c.fillStyle = "#ffffff";
      c.font = `700 16px ${FONT_UI}`;
      c.fillText(fit(c, item.name, tileW - 82), x + 66, y + 50);
      c.fillStyle = "#bae6fd";
      c.font = `700 12px ${FONT_UI}`;
      c.fillText(`${Number(item.kg || 0).toFixed(2)} kg${item.feeds ? ` • Ăn x${item.feeds}` : ""}`, x + 66, y + 72);
      c.fillStyle = PALETTE.goldA;
      c.font = `800 15px ${FONT_MONO}`;
      c.fillText(`${formatShortMoney(item.val)} VNĐ`, x + 66, y + 96);
    }
  }

  // Footer
  const fy = py + ph - 42;
  roundRect(c, px + 22, fy, pw - 44, 28, 9);
  c.fillStyle = "rgba(0,0,0,0.52)";
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#e0f2fe";
  c.font = `700 12px ${FONT_UI}`;
  c.fillText(`${prefix}cauca choan | tha <stt> | banbe <stt|all> | ban @tag <stt> <giá> | morong <số>`, px + pw / 2, fy + 14);
  return saveCanvas(canvas, "aquarium");
}

/** Split-Screen POV Fishing Result Card (^cauca) — Full bright 3D fishing POV on left + Sleek Result HUD on right! */
export async function renderFishingCard({ userName, caughtName, rarity, weightKg, value, rodLevel, bagCount, bagValue, outcome = "caught", gearNote = "" }) {
  await ensureGameArtLoaded();
  const W = 1280, H = 720;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const isBad = outcome !== "caught";
  const rCol = isBad ? PALETTE.crimson : (RARITY_COLOR[rarity] || PALETTE.cyan);
  const badgeLabel = outcome === "miss" ? "GIỰT HỤT" : outcome === "line_break" ? "ĐỨT DÂY CƯỚC" : outcome === "rod_break" ? "GÃY CẦN CÂU" : rarity.toUpperCase();

  // 1. FULL BRIGHT 3D POV FISHING SIMULATOR SCENE
  drawFullSceneArt(c, W, H, "fishing");

  // 2. Top-Left Game HUD Bar
  drawGameHudTopBar(c, { level: rodLevel, balance: bagValue, extraText: `Túi cá: ${bagCount} con` });

  // 3. Floating Result HUD Card on the RIGHT
  const px = 640, py = 110, pw = 606, ph = 470;
  drawGlassBox(c, px, py, pw, ph, rCol, {
    fillTop: isBad ? "rgba(44, 12, 18, 0.88)" : "rgba(12, 24, 38, 0.88)",
    fillBot: "rgba(8, 12, 20, 0.95)",
    radius: 22,
    strokeAlpha: "cc",
    lineWidth: 2.2,
  });

  // Top badge + title
  drawPill(c, px + pw - 166, py + 18, 146, 30, badgeLabel, { bg: `${rCol}30`, stroke: rCol, color: "#fff", fontSize: 13 });
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = "#fde047";
  c.font = `700 22px ${FONT_UI}`;
  c.fillText("KẾT QUẢ THẢ CÂU", px + 24, py + 42);

  // Center emblem
  const cx = px + pw / 2, cy = py + 148;
  c.save();
  c.beginPath();
  c.arc(cx, cy, 66, 0, Math.PI * 2);
  const wg = c.createRadialGradient(cx, cy - 14, 10, cx, cy, 66);
  wg.addColorStop(0, isBad ? "#7f1d1d" : "#0ea5e9");
  wg.addColorStop(1, isBad ? "#1f080c" : "#082f49");
  c.fillStyle = wg;
  c.fill();
  c.strokeStyle = rCol;
  c.lineWidth = 3.5;
  c.stroke();
  if (outcome === "line_break" || outcome === "rod_break") {
    c.strokeStyle = "#fde047"; c.lineWidth = 4.5; c.lineCap = "round";
    c.beginPath(); c.moveTo(cx - 32, cy - 26); c.lineTo(cx - 6, cy - 4); c.moveTo(cx + 8, cy + 6); c.lineTo(cx + 32, cy + 26); c.stroke();
    c.strokeStyle = "#ff5c6c"; c.lineWidth = 3.5;
    c.beginPath(); c.moveTo(cx - 10, cy + 14); c.lineTo(cx + 10, cy - 14); c.stroke();
  } else if (outcome === "miss") {
    c.strokeStyle = "#bae6fd"; c.lineWidth = 2.8;
    c.beginPath(); c.ellipse(cx, cy + 12, 34, 11, 0, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.ellipse(cx, cy + 12, 16, 5, 0, 0, Math.PI * 2); c.stroke();
  } else {
    c.fillStyle = rCol;
    c.beginPath(); c.ellipse(cx - 10, cy, 36, 20, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.moveTo(cx + 22, cy); c.lineTo(cx + 46, cy - 20); c.lineTo(cx + 46, cy + 20); c.closePath(); c.fill();
    c.fillStyle = "#0f172a"; c.beginPath(); c.arc(cx - 24, cy - 5, 4, 0, Math.PI * 2); c.fill();
  }
  c.restore();

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = rCol;
  c.font = `700 28px ${FONT_UI}`;
  c.fillText(fit(c, caughtName, pw - 48), cx, py + 256);

  c.fillStyle = "#e2e8f0";
  c.font = `700 16px ${FONT_UI}`;
  const detail = outcome === "miss"
    ? "Cá rỉa mồi rồi bơi mất! (-1 mồi câu)"
    : outcome === "line_break"
      ? `Cá quá khủng (${weightKg.toFixed(1)} kg)! Đứt 1 cuộn dây cước.`
      : outcome === "rod_break"
        ? `Cá quá khủng (${weightKg.toFixed(1)} kg)! Cần câu đã bị gãy (0%).`
        : `Cân nặng: ${weightKg.toFixed(2)} kg  •  Phẩm chất: ${rarity}`;
  c.fillText(fit(c, detail, pw - 48), cx, py + 290);

  c.fillStyle = isBad ? "#fda4af" : PALETTE.goldA;
  c.font = `800 32px ${FONT_MONO}`;
  c.fillText(isBad ? (outcome === "miss" ? "-1 MỒI CÂU" : "SỔNG CÁ KHỦNG!") : `+${formatShortMoney(value)} VNĐ`, cx, py + 340);

  c.fillStyle = "#cbd5e1";
  c.font = `700 14px ${FONT_UI}`;
  c.fillText(fit(c, gearNote || `Cần thủ: ${userName}`, pw - 48), cx, py + 382);

  roundRect(c, px + 22, py + ph - 52, pw - 44, 32, 10);
  c.fillStyle = "rgba(0,0,0,0.52)";
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#fef3c7";
  c.font = `700 13px ${FONT_UI}`;
  c.fillText("^cauca shop | ^cauca mua <mã> <sl> | ^cauca be | ^cauca tha <stt>", cx, py + ph - 36);

  return saveCanvas(canvas, "fishing");
}

export async function renderWarriorCard({ userName, w, balance, battle = null }) {
  await ensureGameArtLoaded();
  const W = 860, H = battle ? 460 : 410;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const accent = battle ? (battle.won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.amber;
  drawBackdrop(c, W, H, "#28111b", "#09070c", `${accent}36`, "warrior", 0.72);
  drawHeader(
    c, W,
    battle ? `ZACL WARRIOR — ${battle.mode}` : `CHIẾN BINH ZACL — ${userName.toUpperCase()}`,
    `Lv.${w.lv}  •  Đã hạ ${w.kills} quái  •  Số dư: ${formatShortMoney(balance)} VNĐ`,
    battle ? (battle.won ? "CHIẾN THẮNG" : "BẠI TRẬN") : `LV.${w.lv}`,
    accent,
  );

  // Warrior Stats Card
  roundRect(c, 40, 128, battle ? 380 : W - 80, 210, 20);
  c.fillStyle = PALETTE.bgCard;
  c.fill();
  c.strokeStyle = "rgba(251,191,36,0.4)";
  c.lineWidth = 2;
  c.stroke();

  const lx = 64;
  const bw = battle ? 332 : W - 128;
  c.textAlign = "left";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 22px ${FONT_UI}`;
  c.fillText(fit(c, `${userName} (Lv.${w.lv})`, bw), lx, 166);
  drawProgressBar(c, lx, 182, bw, 24, w.hp / Math.max(1, w.maxHp), "#ef4444", "#dc2626", `HP ${w.hp} / ${w.maxHp}`);
  drawProgressBar(c, lx, 218, bw, 20, w.exp / Math.max(1, w.lv * 100), "#38bdf8", "#6366f1", `EXP ${w.exp} / ${w.lv * 100}`);

  const statItems = [
    { k: "CÔNG (ATK)", v: w.atk, col: "#f97316" },
    { k: "THỦ (DEF)", v: w.def, col: "#38bdf8" },
    { k: "CHÍ MẠNG", v: "25%", col: "#fbbf24" },
  ];
  const sw = (bw - 20) / 3;
  statItems.forEach((s, i) => {
    const sx = lx + i * (sw + 10);
    roundRect(c, sx, 254, sw, 68, 12);
    c.fillStyle = "rgba(255,255,255,0.05)";
    c.fill();
    c.textAlign = "center";
    c.fillStyle = PALETTE.muted;
    c.font = `700 12px ${FONT_UI}`;
    c.fillText(s.k, sx + sw / 2, 276);
    c.fillStyle = s.col;
    c.font = `800 22px ${FONT_MONO}`;
    c.fillText(String(s.v), sx + sw / 2, 308);
  });

  if (battle) {
    // Opponent panel
    roundRect(c, 440, 128, 380, 210, 20);
    c.fillStyle = "rgba(42, 16, 24, 0.9)";
    c.fill();
    c.strokeStyle = "rgba(255,92,108,0.5)";
    c.lineWidth = 2;
    c.stroke();

    c.textAlign = "left";
    c.fillStyle = PALETTE.crimson;
    c.font = `700 22px ${FONT_UI}`;
    c.fillText(fit(c, battle.enemyName, 332), 464, 166);
    drawProgressBar(c, 464, 182, 332, 24, battle.enemyHpLeft / Math.max(1, battle.enemyMaxHp), "#f43f5e", "#9f1239", `HP ${battle.enemyHpLeft} / ${battle.enemyMaxHp}`);

    c.fillStyle = PALETTE.text;
    c.font = `700 17px ${FONT_UI}`;
    const logLines = wrapLines(c, battle.summary, 332, 3);
    logLines.forEach((ln, idx) => c.fillText(ln, 464, 244 + idx * 28));

    // Bottom loot bar
    roundRect(c, 40, 358, W - 80, 74, 16);
    c.fillStyle = battle.won ? "rgba(46,204,113,0.14)" : "rgba(255,92,108,0.14)";
    c.fill();
    c.strokeStyle = accent;
    c.lineWidth = 1.5;
    c.stroke();
    c.textAlign = "center";
    c.fillStyle = accent;
    c.font = `800 24px ${FONT_MONO}`;
    c.fillText(fit(c, battle.lootText, W - 120), W / 2, 402);
  } else {
    c.textAlign = "center";
    c.fillStyle = PALETTE.muted;
    c.font = `700 17px ${FONT_UI}`;
    c.fillText("Lệnh: !zaclwarrior san | boss | pvp @tag | hoi | nangcap", W / 2, 378);
  }
  return saveCanvas(canvas, "warrior");
}

// =========================================================================
// 4. FREE MINI-GAMES (NO REGISTRATION REQUIRED)
// =========================================================================
export function drawRpsSymbol(c, pick, cx, cy, r, color) {
  c.save();
  c.strokeStyle = color;
  c.fillStyle = color;
  c.lineWidth = 6;
  c.lineCap = "round";
  if (pick === "Búa") {
    roundRect(c, cx - r * 0.55, cy - r * 0.45, r * 1.1, r * 0.9, 18);
    c.fill();
    c.fillStyle = "#111827";
    for (let i = -1; i <= 1; i++) c.fillRect(cx + i * 16 - 2, cy - r * 0.45, 4, r * 0.42);
  } else if (pick === "Kéo") {
    c.beginPath();
    c.moveTo(cx - r * 0.45, cy - r * 0.55);
    c.lineTo(cx + r * 0.45, cy + r * 0.45);
    c.moveTo(cx + r * 0.45, cy - r * 0.55);
    c.lineTo(cx - r * 0.45, cy + r * 0.45);
    c.stroke();
    c.beginPath();
    c.arc(cx - r * 0.35, cy + r * 0.52, r * 0.2, 0, Math.PI * 2);
    c.arc(cx + r * 0.35, cy + r * 0.52, r * 0.2, 0, Math.PI * 2);
    c.stroke();
  } else {
    // Bao (open palm)
    roundRect(c, cx - r * 0.5, cy - r * 0.58, r, r * 1.16, 14);
    c.fill();
    c.strokeStyle = "#0f172a";
    c.lineWidth = 4;
    for (let i = -1; i <= 1; i++) {
      c.beginPath();
      c.moveTo(cx + i * 16, cy - r * 0.58);
      c.lineTo(cx + i * 16, cy - r * 0.05);
      c.stroke();
    }
  }
  c.restore();
}

export async function renderRpsCard({ userName, userPick, botPick, result, rewardNote }) {
  const W = 820, H = 390;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const col = result === "THẮNG" ? PALETTE.emerald : result === "HÒA" ? PALETTE.goldA : PALETTE.crimson;
  drawBackdrop(c, W, H, "#13172a", "#080a12", `${col}30`);
  drawHeader(c, W, "OẲN TÙ TÌ — KÉO BÚA BAO", "Mini-Game Tự Do • Chơi ngay không cần đăng ký", result, col);

  const sides = [
    { cx: 215, name: userName, pick: userPick, accent: PALETTE.cyan },
    { cx: 605, name: "BOT AI", pick: botPick, accent: PALETTE.amber },
  ];
  for (const s of sides) {
    roundRect(c, s.cx - 140, 130, 280, 178, 20);
    c.fillStyle = PALETTE.bgCard;
    c.fill();
    c.strokeStyle = `${s.accent}66`;
    c.lineWidth = 2;
    c.stroke();
    drawRpsSymbol(c, s.pick, s.cx, 204, 48, s.accent);
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillStyle = PALETTE.text;
    c.font = `700 22px ${FONT_UI}`;
    c.fillText(`${s.pick.toUpperCase()}`, s.cx, 276);
    c.fillStyle = PALETTE.muted;
    c.font = `700 15px ${FONT_UI}`;
    c.fillText(fit(c, s.name, 250), s.cx, 298);
  }

  c.fillStyle = PALETTE.goldA;
  c.font = `800 36px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("VS", W / 2, 218);

  c.textBaseline = "alphabetic";
  c.fillStyle = col;
  c.font = `700 20px ${FONT_UI}`;
  c.fillText(fit(c, rewardNote, W - 80), W / 2, 356);
  return saveCanvas(canvas, "rps");
}

export async function renderGuessNumberCard({ low, high, tries, lastGuess = null, direction = "", heat = "", won = false, target = null, footer = "" }) {
  const W = 820, H = 370;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const accent = won ? PALETTE.emerald : PALETTE.cyan;
  drawBackdrop(c, W, H, "#0e1a28", "#070b12", `${accent}2c`);
  drawHeader(c, W, "ĐOÁN SỐ BÍ MẬT (1 — 100)", "Mini-Game Tự Do • Nhắn trực tiếp số không cần prefix", won ? `TRÚNG SỐ ${target}!` : `LƯỢT #${tries}`, accent);

  // Range track
  const tx = 64, ty = 196, tw = W - 128, th = 28;
  roundRect(c, tx, ty, tw, th, 14);
  c.fillStyle = "rgba(255,255,255,0.08)";
  c.fill();

  const x1 = tx + ((low - 1) / 99) * tw;
  const x2 = tx + ((high - 1) / 99) * tw;
  roundRect(c, x1, ty, Math.max(20, x2 - x1), th, 14);
  const g = c.createLinearGradient(x1, ty, x2, ty);
  g.addColorStop(0, won ? "#22c55e" : "#06b6d4");
  g.addColorStop(1, won ? "#86efac" : "#3b82f6");
  c.fillStyle = g;
  c.fill();

  c.fillStyle = PALETTE.muted;
  c.font = `800 18px ${FONT_MONO}`;
  c.textAlign = "left";
  c.fillText("1", tx, ty - 12);
  c.textAlign = "right";
  c.fillText("100", tx + tw, ty - 12);

  c.textAlign = "center";
  c.fillStyle = PALETTE.goldA;
  c.font = `800 32px ${FONT_MONO}`;
  c.fillText(won ? `ĐÁP ÁN CHÍNH XÁC: ${target}` : `KHOẢNG BÍ MẬT: ${low}  —  ${high}`, W / 2, 168);

  if (lastGuess !== null && !won) {
    drawPill(c, W / 2 - 220, 248, 440, 44, `${direction} ${lastGuess}  •  ${heat}`, {
      bg: "rgba(251,191,36,0.14)", stroke: PALETTE.goldA, color: PALETTE.goldA, fontSize: 19,
    });
  }
  c.fillStyle = won ? PALETTE.emerald : PALETTE.muted;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText(fit(c, footer || "Gõ số từ 1 đến 100 ngay trong chat để đoán!", W - 80), W / 2, 336);
  return saveCanvas(canvas, "doanso");
}

export async function renderWordChainCard({ mode, prevWord = "", currentWord, needTail, streak, remain, playerName = "", finishText = "" }) {
  const W = 840, H = 370;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const isEnd = Boolean(finishText);
  drawBackdrop(c, W, H, "#131b2c", "#080b12", isEnd ? "rgba(46,204,113,0.24)" : "rgba(56,189,248,0.22)");
  drawHeader(
    c, W,
    "NỐI TỪ TIẾNG VIỆT",
    mode === "pvp" ? "Chế độ Cả Nhóm PvP • Mini-Game Tự Do" : "Chế độ Đấu Với Bot • Mini-Game Tự Do",
    `CHUỖI ${streak}`,
    isEnd ? PALETTE.emerald : PALETTE.cyan,
  );

  // Highlighted word chain box
  roundRect(c, 40, 134, W - 80, 138, 20);
  c.fillStyle = PALETTE.bgCard;
  c.fill();
  c.strokeStyle = isEnd ? PALETTE.emerald : "rgba(34,211,238,0.45)";
  c.lineWidth = 2;
  c.stroke();

  if (prevWord) {
    c.textAlign = "center";
    c.fillStyle = PALETTE.muted;
    c.font = `700 18px ${FONT_UI}`;
    c.fillText(`${playerName ? `${playerName}: ` : ""}"${prevWord}"   -->`, W / 2, 174);
  }
  const parts = currentWord.split(" ");
  c.textAlign = "center";
  c.font = `700 42px ${FONT_UI}`;
  c.fillStyle = PALETTE.text;
  c.fillText(`"${parts[0] || ""} `, W / 2 - 75, 232);
  c.fillStyle = PALETTE.goldA;
  c.fillText(`${parts[1] || ""}"`, W / 2 + 85, 232);

  c.textAlign = "center";
  c.fillStyle = isEnd ? PALETTE.emerald : PALETTE.cyan;
  c.font = `700 20px ${FONT_UI}`;
  c.fillText(
    fit(c, finishText || `Nối tiếp từ 2 tiếng bắt đầu bằng "${needTail.toUpperCase()}" (còn ${remain} từ hợp lệ)`, W - 80),
    W / 2,
    314,
  );
  c.fillStyle = PALETTE.muted;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText("Nhắn trực tiếp 2 tiếng vào chat (không cần prefix) • !noitu goiy | !noitu dung", W / 2, 346);
  return saveCanvas(canvas, "noitu");
}

export async function renderHangmanCard({ word, guessed, wrong, left, hint, won = false, lost = false, display = "", footer = "" }) {
  const W = 860, H = 430;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const accent = won ? PALETTE.emerald : lost ? PALETTE.crimson : PALETTE.goldA;
  drawBackdrop(c, W, H, "#161522", "#09090f", `${accent}24`);
  drawHeader(c, W, "ĐOÁN TỪ BÍ MẬT (HANGMAN)", "Mini-Game Tự Do • Nhắn trực tiếp 1 chữ hoặc cả từ", won ? "GIẢI THÀNH CÔNG!" : lost ? "HẾT MẠNG!" : `CÒN ${left}/6 MẠNG`, accent);

  // Gallows box on left
  const gx = 46, gy = 132, gw = 210, gh = 232;
  roundRect(c, gx, gy, gw, gh, 18);
  c.fillStyle = "rgba(255,255,255,0.04)";
  c.fill();
  c.strokeStyle = "rgba(255,255,255,0.1)";
  c.lineWidth = 1.5;
  c.stroke();

  const errors = 6 - left;
  c.strokeStyle = "#cbd5e1";
  c.lineWidth = 5;
  c.lineCap = "round";
  // Gallows frame
  c.beginPath();
  c.moveTo(gx + 34, gy + 206); c.lineTo(gx + 130, gy + 206);
  c.moveTo(gx + 68, gy + 206); c.lineTo(gx + 68, gy + 30);
  c.lineTo(gx + 146, gy + 30); c.lineTo(gx + 146, gy + 54);
  c.stroke();
  // Stick figure parts based on errors (1..6)
  c.strokeStyle = lost ? PALETTE.crimson : PALETTE.goldA;
  c.lineWidth = 4.5;
  if (errors >= 1) { c.beginPath(); c.arc(gx + 146, gy + 74, 20, 0, Math.PI * 2); c.stroke(); }
  if (errors >= 2) { c.beginPath(); c.moveTo(gx + 146, gy + 94); c.lineTo(gx + 146, gy + 148); c.stroke(); }
  if (errors >= 3) { c.beginPath(); c.moveTo(gx + 146, gy + 108); c.lineTo(gx + 118, gy + 134); c.stroke(); }
  if (errors >= 4) { c.beginPath(); c.moveTo(gx + 146, gy + 108); c.lineTo(gx + 174, gy + 134); c.stroke(); }
  if (errors >= 5) { c.beginPath(); c.moveTo(gx + 146, gy + 148); c.lineTo(gx + 122, gy + 184); c.stroke(); }
  if (errors >= 6) { c.beginPath(); c.moveTo(gx + 146, gy + 148); c.lineTo(gx + 170, gy + 184); c.stroke(); }

  // Letter slots on right
  const rx = 282, rw = W - rx - 40;
  const letters = [...word];
  const boxW = Math.min(48, Math.floor((rw - (letters.length - 1) * 8) / letters.length));
  const totalW = letters.length * boxW + (letters.length - 1) * 8;
  const startX = rx + (rw - totalW) / 2;
  letters.forEach((ch, i) => {
    const bx = startX + i * (boxW + 8), by = 152;
    const revealed = won || lost || guessed.has(ch);
    roundRect(c, bx, by, boxW, 56, 10);
    c.fillStyle = revealed ? "rgba(46,204,113,0.18)" : "rgba(255,255,255,0.06)";
    c.fill();
    c.strokeStyle = revealed ? PALETTE.emerald : "rgba(255,255,255,0.22)";
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = "#ffffff";
    c.font = `800 26px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(revealed ? ch.toUpperCase() : "_", bx + boxW / 2, by + 29);
  });

  // Hint & Wrong letters
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText("GỢI Ý:", rx, 248);
  c.fillStyle = PALETTE.text;
  c.font = `700 19px ${FONT_UI}`;
  const hLines = wrapLines(c, won || lost ? `Đáp án: ${display}` : hint, rw, 2);
  hLines.forEach((ln, idx) => c.fillText(ln, rx, 276 + idx * 26));

  c.fillStyle = PALETTE.crimson;
  c.font = `700 16px ${FONT_UI}`;
  const wrongStr = [...wrong].map((x) => x.toUpperCase()).join("  ") || "Chưa có";
  c.fillText(`Chữ đoán sai: ${wrongStr}`, rx, 348);

  c.textAlign = "center";
  c.fillStyle = PALETTE.muted;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(fit(c, footer || "Nhắn trực tiếp 1 chữ cái hoặc cả từ không dấu để đoán!", W - 80), W / 2, 400);
  return saveCanvas(canvas, "hangman");
}

export async function renderVuaTiengVietCard({ scrambled, wordCount, hint = "", solvedAnswer = "", footer = "" }) {
  const W = 880, H = 410;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const solved = Boolean(solvedAnswer);
  drawBackdrop(c, W, H, "#281113", "#0b0709", solved ? "rgba(46,204,113,0.28)" : "rgba(253,224,141,0.28)");
  drawHeader(c, W, "VUA TIẾNG VIỆT", "Mini-Game Tự Do • Sắp xếp thành câu tục ngữ / thành ngữ chuẩn", solved ? "CHÍNH XÁC!" : `${wordCount} TIẾNG`, solved ? PALETTE.emerald : PALETTE.goldA);

  if (solved) {
    roundRect(c, 48, 146, W - 96, 140, 20);
    c.fillStyle = "rgba(46,204,113,0.14)";
    c.fill();
    c.strokeStyle = PALETTE.emerald;
    c.lineWidth = 2.5;
    c.stroke();
    c.textAlign = "center";
    c.fillStyle = PALETTE.goldA;
    c.font = `700 32px ${FONT_UI}`;
    const lines = wrapLines(c, `"${solvedAnswer.toUpperCase()}"`, W - 140, 2);
    lines.forEach((ln, i) => c.fillText(ln, W / 2, 210 + i * 40));
  } else {
    // Draw individual word tiles!
    const tokens = scrambled.split(" / ").map((t) => t.trim()).filter(Boolean);
    c.font = `700 24px ${FONT_UI}`;
    const rows = [];
    let row = [], rw = 0;
    for (const tok of tokens) {
      const tw = Math.ceil(c.measureText(tok).width) + 34;
      if (row.length && rw + tw + 12 > W - 100) {
        rows.push({ row, rw });
        row = []; rw = 0;
      }
      row.push({ tok, tw });
      rw += tw + 12;
    }
    if (row.length) rows.push({ row, rw });
    const startY = 205 - ((rows.length - 1) * 58) / 2;
    rows.forEach((rObj, rIdx) => {
      let x = (W - (rObj.rw - 12)) / 2;
      const y = startY + rIdx * 58;
      for (const item of rObj.row) {
        roundRect(c, x, y - 24, item.tw, 48, 12);
        c.fillStyle = "rgba(253,224,141,0.12)";
        c.fill();
        c.strokeStyle = PALETTE.goldA;
        c.lineWidth = 2;
        c.stroke();
        c.fillStyle = PALETTE.text;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.fillText(item.tok, x + item.tw / 2, y + 1);
        x += item.tw + 12;
      }
    });
  }

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  if (hint) {
    c.fillStyle = PALETTE.goldA;
    c.font = `700 18px ${FONT_UI}`;
    c.fillText(fit(c, hint, W - 80), W / 2, 332);
  }
  c.fillStyle = PALETTE.muted;
  c.font = `700 17px ${FONT_UI}`;
  c.fillText(fit(c, footer || "Nhắn trực tiếp câu trả lời vào chat (không cần prefix)!", W - 80), W / 2, 372);
  return saveCanvas(canvas, "vuatv");
}

// Vector Pictogram Map for Đuổi Hình Bắt Chữ so every emoji renders as a crisp illustration!
const DHBC_ICON_LABELS = {
  "🐝": { label: "CON ONG", bg: "#f59e0b", fg: "#111", shape: "circle" },
  "🍯": { label: "HŨ MẬT", bg: "#d97706", fg: "#fff", shape: "hex" },
  "🌊": { label: "SÓNG BIỂN", bg: "#0284c7", fg: "#fff", shape: "wave" },
  "🐎": { label: "CON NGỰA", bg: "#92400e", fg: "#fff", shape: "shield" },
  "🔥": { label: "NGỌN LỬA", bg: "#ea580c", fg: "#fff", shape: "flame" },
  "🐉": { label: "CON RỒNG", bg: "#b91c1c", fg: "#fde047", shape: "diamond" },
  "🌧": { label: "CƠN MƯA", bg: "#3b82f6", fg: "#fff", shape: "wave" },
  "🌈": { label: "7 SẮC", bg: "#ec4899", fg: "#fff", shape: "arc" },
  "🍎": { label: "QUẢ TÁO", bg: "#dc2626", fg: "#fff", shape: "circle" },
  "📱": { label: "ĐIỆN THOẠI", bg: "#334155", fg: "#38bdf8", shape: "rect" },
  "☀": { label: "MẶT TRỜI", bg: "#eab308", fg: "#111", shape: "sun" },
  "🌻": { label: "HOA VÀNG", bg: "#ca8a04", fg: "#fff", shape: "sun" },
  "❄": { label: "BĂNG TUYẾT", bg: "#06b6d4", fg: "#fff", shape: "star" },
  "🏔": { label: "NGỌN NÚI", bg: "#475569", fg: "#fff", shape: "triangle" },
  "🐔": { label: "CON GÀ", bg: "#f97316", fg: "#fff", shape: "circle" },
  "🥚": { label: "QUẢ TRỨNG", bg: "#fde68a", fg: "#111", shape: "circle" },
  "💎": { label: "ĐÁ QUÝ", bg: "#0ea5e9", fg: "#fff", shape: "diamond" },
  "❤": { label: "TRÁI TIM", bg: "#e11d48", fg: "#fff", shape: "diamond" },
  "⚡": { label: "TIA SÉT", bg: "#eab308", fg: "#111", shape: "star" },
  "🦸": { label: "ANH HÙNG", bg: "#2563eb", fg: "#fde047", shape: "shield" },
  "🌙": { label: "MẶT TRĂNG", bg: "#4f46e5", fg: "#fef08a", shape: "circle" },
  "🥮": { label: "BÁNH NƯỚNG", bg: "#b45309", fg: "#fff", shape: "circle" },
  "🐟": { label: "CON CÁ", bg: "#0284c7", fg: "#fff", shape: "wave" },
  "🦈": { label: "HÀM CÁ", bg: "#334155", fg: "#fff", shape: "triangle" },
  "🏠": { label: "NGÔI NHÀ", bg: "#059669", fg: "#fff", shape: "triangle" },
  "🏫": { label: "TRƯỜNG HỌC", bg: "#d97706", fg: "#fff", shape: "rect" },
  "👁": { label: "ĐÔI MẮT", bg: "#6366f1", fg: "#fff", shape: "circle" },
  "🐱": { label: "CON MÈO", bg: "#f59e0b", fg: "#111", shape: "triangle" },
  "🌳": { label: "CÂY XANH", bg: "#16a34a", fg: "#fff", shape: "circle" },
  "🌉": { label: "CÂY CẦU", bg: "#0f766e", fg: "#fff", shape: "arc" },
  "🦁": { label: "SƯ TỬ", bg: "#d97706", fg: "#fff", shape: "sun" },
  "👑": { label: "VƯƠNG MIỆN", bg: "#eab308", fg: "#111", shape: "star" },
  "🌪": { label: "LỐC XOÁY", bg: "#64748b", fg: "#fff", shape: "triangle" },
  "⭐": { label: "NGÔI SAO", bg: "#eab308", fg: "#111", shape: "star" },
  "☄": { label: "SAO CHỔI", bg: "#ea580c", fg: "#fff", shape: "star" },
  "🌶": { label: "QUẢ ỚT", bg: "#dc2626", fg: "#fff", shape: "flame" },
  "🧂": { label: "HŨ MUỐI", bg: "#94a3b8", fg: "#111", shape: "rect" },
  "🥛": { label: "LY SỮA", bg: "#e2e8f0", fg: "#0f172a", shape: "rect" },
  "🍵": { label: "TÁCH TRÀ", bg: "#15803d", fg: "#fff", shape: "circle" },
  "💵": { label: "TIỀN MẶT", bg: "#16a34a", fg: "#fff", shape: "rect" },
  "🏦": { label: "NHÀ BĂNG", bg: "#475569", fg: "#fde08d", shape: "triangle" },
  "🎵": { label: "NỐT NHẠC", bg: "#9333ea", fg: "#fff", shape: "circle" },
  "🎤": { label: "MICRO", bg: "#ec4899", fg: "#fff", shape: "rect" },
  "👻": { label: "BÓNG MA", bg: "#6366f1", fg: "#fff", shape: "circle" },
  "🐺": { label: "CON SÓI", bg: "#475569", fg: "#fff", shape: "shield" },
  "🪨": { label: "TẢNG ĐÁ", bg: "#64748b", fg: "#fff", shape: "hex" },
  "🧠": { label: "BỘ NÃO", bg: "#ec4899", fg: "#fff", shape: "circle" },
  "🐦": { label: "CHIM PHƯỢNG", bg: "#f43f5e", fg: "#fff", shape: "arc" },
  "🍉": { label: "DƯA HẤU", bg: "#16a34a", fg: "#fff", shape: "arc" },
  "🧊": { label: "VIÊN ĐÁ", bg: "#38bdf8", fg: "#111", shape: "rect" },
  "📖": { label: "QUYỂN SÁCH", bg: "#2563eb", fg: "#fff", shape: "rect" },
  "🗺": { label: "TẤM BẢN", bg: "#0d9488", fg: "#fff", shape: "rect" },
  "🐴": { label: "NGỰA", bg: "#92400e", fg: "#fff", shape: "shield" },
  "🦓": { label: "SỌC VẰN", bg: "#334155", fg: "#fff", shape: "rect" },
  "🦋": { label: "CON BƯỚM", bg: "#a855f7", fg: "#fff", shape: "diamond" },
  "🌸": { label: "HOA ĐÀO", bg: "#f472b6", fg: "#fff", shape: "sun" },
  "⏰": { label: "ĐỒNG HỒ", bg: "#dc2626", fg: "#fff", shape: "circle" },
  "💣": { label: "QUẢ BOM", bg: "#1e293b", fg: "#ef4444", shape: "circle" },
  "👓": { label: "MẮT KÍNH", bg: "#334155", fg: "#38bdf8", shape: "arc" },
  "🚂": { label: "ĐẦU TÀU", bg: "#475569", fg: "#fbbf24", shape: "rect" },
  "⚽": { label: "TRÁI BÓNG", bg: "#16a34a", fg: "#fff", shape: "circle" },
  "🏆": { label: "CHIẾC CÚP", bg: "#eab308", fg: "#111", shape: "shield" },
  "🐼": { label: "CON GẤU", bg: "#334155", fg: "#fff", shape: "circle" },
  "🎋": { label: "CÂY TRÚC", bg: "#16a34a", fg: "#fff", shape: "rect" },
};

function drawPictogramBadge(c, token, cx, cy) {
  const clean = token.replace(/\uFE0F/g, "").trim();
  const meta = DHBC_ICON_LABELS[clean] || { label: "HÌNH ẢNH", bg: "#4f46e5", fg: "#fff", shape: "diamond" };
  roundRect(c, cx - 124, cy - 72, 248, 144, 22);
  const g = c.createLinearGradient(cx - 124, cy - 72, cx + 124, cy + 72);
  g.addColorStop(0, meta.bg);
  g.addColorStop(1, "#111827");
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 2.5;
  c.stroke();

  // Stylized geometric emblem above text
  c.save();
  c.fillStyle = "rgba(255,255,255,0.22)";
  c.beginPath();
  if (meta.shape === "diamond") {
    c.moveTo(cx, cy - 52); c.lineTo(cx + 30, cy - 22); c.lineTo(cx, cy + 8); c.lineTo(cx - 30, cy - 22); c.closePath();
  } else if (meta.shape === "triangle") {
    c.moveTo(cx, cy - 52); c.lineTo(cx + 32, cy + 4); c.lineTo(cx - 32, cy + 4); c.closePath();
  } else if (meta.shape === "star") {
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? 28 : 13;
      if (i === 0) c.moveTo(cx + Math.cos(a) * rad, cy - 22 + Math.sin(a) * rad);
      else c.lineTo(cx + Math.cos(a) * rad, cy - 22 + Math.sin(a) * rad);
    }
    c.closePath();
  } else {
    c.arc(cx, cy - 22, 26, 0, Math.PI * 2);
  }
  c.fill();
  c.restore();

  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#ffffff";
  c.font = `700 24px ${FONT_UI}`;
  c.fillText(meta.label, cx, cy + 36);
}

export async function renderDhbcCard({ clue, answer, hint = "", showHint = false, solved = false, footer = "" }) {
  const W = 860, H = 430;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#19122e", "#080712", solved ? "rgba(46,204,113,0.26)" : "rgba(167,139,250,0.25)");
  drawHeader(c, W, "ĐUỔI HÌNH BẮT CHỮ", "Mini-Game Tự Do • Ghép 2 hình ảnh đoán thành từ có nghĩa", solved ? "CHÍNH XÁC!" : `${answer.split(" ").length} TỪ`, solved ? PALETTE.emerald : PALETTE.violet);

  const parts = String(clue).split("+").map((s) => s.trim());
  drawPictogramBadge(c, parts[0] || "", 224, 212);
  c.fillStyle = PALETTE.goldA;
  c.font = `800 48px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("+", W / 2, 212);
  drawPictogramBadge(c, parts[1] || "", W - 224, 212);

  // Answer boxes
  const words = answer.split(" ");
  const maskStr = solved
    ? answer.toUpperCase()
    : words.map((w) => "_ ".repeat(w.length).trim()).join("   /   ");
  roundRect(c, 54, 306, W - 108, 52, 14);
  c.fillStyle = solved ? "rgba(46,204,113,0.16)" : "rgba(255,255,255,0.06)";
  c.fill();
  c.strokeStyle = solved ? PALETTE.emerald : "rgba(255,255,255,0.16)";
  c.lineWidth = 1.8;
  c.stroke();
  c.fillStyle = solved ? PALETTE.goldA : PALETTE.text;
  c.font = `800 24px ${FONT_MONO}`;
  c.fillText(fit(c, maskStr, W - 140), W / 2, 333);

  c.textBaseline = "alphabetic";
  c.fillStyle = showHint ? PALETTE.goldA : PALETTE.muted;
  c.font = `700 17px ${FONT_UI}`;
  c.fillText(fit(c, showHint ? `Gợi ý: ${hint}` : (footer || "Nhắn trực tiếp đáp án vào chat! (!duoihinhbatchu goiy)"), W - 80), W / 2, 396);
  return saveCanvas(canvas, "dhbc");
}

export async function renderMillionaireCard({ step, totalSteps, prize, question, opts, eliminated = [], audience = null, used5050, usedAudience, usedSwap, statusNote = "" }) {
  const W = 940, H = audience ? 590 : 520;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#0a1736", "#050914", "rgba(56,189,248,0.28)");
  drawHeader(c, W, `AI LÀ TRIỆU PHÚ — CÂU ${step + 1}/${totalSteps}`, "Mini-Game Tự Do • Mốc an toàn: Câu 5 & Câu 10", `${formatShortMoney(prize)} VNĐ`, PALETTE.goldA);

  // Lifelines strip
  const lifelines = [
    { label: "50:50", used: used5050 },
    { label: "KHÁN GIẢ", used: usedAudience },
    { label: "ĐỔI CÂU", used: usedSwap },
  ];
  lifelines.forEach((lf, i) => {
    drawPill(c, 40 + i * 138, 124, 126, 30, lf.label, {
      bg: lf.used ? "rgba(255,255,255,0.03)" : "rgba(56,189,248,0.18)",
      stroke: lf.used ? "rgba(255,255,255,0.12)" : "#38bdf8",
      color: lf.used ? "#64748b" : "#e0f2fe",
      fontSize: 13,
    });
  });

  // Step progress bar
  drawProgressBar(c, 470, 128, W - 510, 22, (step + 1) / totalSteps, "#38bdf8", "#fbbf24", `TIẾN ĐỘ ${step + 1}/${totalSteps}`);

  // Question box
  roundRect(c, 40, 170, W - 80, 118, 20);
  const qg = c.createLinearGradient(40, 170, W - 40, 288);
  qg.addColorStop(0, "rgba(20, 44, 96, 0.92)");
  qg.addColorStop(1, "rgba(12, 24, 58, 0.95)");
  c.fillStyle = qg;
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 2.5;
  c.stroke();

  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = PALETTE.text;
  c.font = `700 24px ${FONT_UI}`;
  const qLines = wrapLines(c, question, W - 130, 3);
  const qStart = 229 - ((qLines.length - 1) * 32) / 2;
  qLines.forEach((ln, i) => c.fillText(ln, W / 2, qStart + i * 32));

  // 4 Options (2x2 grid)
  const ow = (W - 96) / 2, oh = 64;
  opts.forEach((opt, i) => {
    const key = opt.slice(0, 1).toLowerCase();
    const isOut = eliminated.includes(key);
    const col = i % 2, row = Math.floor(i / 2);
    const x = 40 + col * (ow + 16), y = 308 + row * (oh + 14);
    roundRect(c, x, y, ow, oh, 16);
    c.fillStyle = isOut ? "rgba(255,255,255,0.02)" : "rgba(18, 36, 78, 0.9)";
    c.fill();
    c.strokeStyle = isOut ? "rgba(255,255,255,0.06)" : "rgba(253,224,141,0.55)";
    c.lineWidth = 2;
    c.stroke();

    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillStyle = isOut ? "rgba(148,163,184,0.3)" : PALETTE.text;
    c.font = `700 21px ${FONT_UI}`;
    c.fillText(fit(c, isOut ? `${key.toUpperCase()}. (Đã loại)` : opt, ow - 32), x + 20, y + oh / 2 + 1);
  });

  if (audience) {
    // Draw 4 horizontal audience poll bars
    const ay = 468;
    ["a", "b", "c", "d"].forEach((k, i) => {
      const bx = 40 + i * 218;
      c.textAlign = "left";
      c.fillStyle = PALETTE.goldA;
      c.font = `800 15px ${FONT_MONO}`;
      c.fillText(`${k.toUpperCase()}: ${audience[k]}%`, bx, ay + 12);
      drawProgressBar(c, bx, ay + 24, 198, 22, audience[k] / 100, "#38bdf8", "#818cf8");
    });
  }

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = statusNote ? PALETTE.emerald : PALETTE.muted;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(fit(c, statusNote || "Nhắn trực tiếp: a | b | c | d | 5050 | khangia | doicau | dung", W - 80), W / 2, H - 22);
  return saveCanvas(canvas, "altp");
}

export async function renderCaroCard({ board, lastMove = null, winLine = null, title = "CỜ CARO 10x10", subtitle = "" }) {
  const N = board.length, CELL = 54, PAD = 48, TOP = 82;
  const W = PAD * 2 + N * CELL, H = TOP + PAD + N * CELL + 24;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#231910", "#110c07", "rgba(253,224,141,0.20)");

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 26px ${FONT_UI}`;
  c.fillText(fit(c, title, W - 40), W / 2, 42);
  c.fillStyle = PALETTE.muted;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(fit(c, subtitle || "Mini-Game Tự Do • Nhắn tọa độ (vd: e5)", W - 40), W / 2, 68);

  // Polished wood board
  const bx = PAD, by = TOP + 16, bsz = N * CELL;
  roundRect(c, bx - 6, by - 6, bsz + 12, bsz + 12, 12);
  c.fillStyle = "#d9b98b";
  c.fill();
  c.strokeStyle = "#8c6239";
  c.lineWidth = 3;
  c.stroke();

  c.textAlign = "center";
  c.textBaseline = "middle";
  const cols = "ABCDEFGHIJ";
  for (let i = 0; i < N; i++) {
    c.fillStyle = PALETTE.goldA;
    c.font = `800 17px ${FONT_MONO}`;
    c.fillText(cols[i], bx + i * CELL + CELL / 2, by - 16);
    c.fillText(String(i + 1), bx - 22, by + i * CELL + CELL / 2);
    for (let j = 0; j < N; j++) {
      const x = bx + j * CELL, y = by + i * CELL;
      const isLast = lastMove && lastMove[0] === i && lastMove[1] === j;
      c.fillStyle = isLast ? "#fde68a" : (i + j) % 2 === 0 ? "#edd6b0" : "#e3c596";
      c.fillRect(x, y, CELL, CELL);
      c.strokeStyle = "rgba(105, 72, 39, 0.55)";
      c.lineWidth = 1.2;
      c.strokeRect(x, y, CELL, CELL);

      const cell = board[i][j];
      if (cell === "X") {
        c.strokeStyle = "#dc2626";
        c.lineWidth = 5;
        c.lineCap = "round";
        c.beginPath();
        c.moveTo(x + 13, y + 13); c.lineTo(x + CELL - 13, y + CELL - 13);
        c.moveTo(x + CELL - 13, y + 13); c.lineTo(x + 13, y + CELL - 13);
        c.stroke();
      } else if (cell === "O") {
        c.strokeStyle = "#0284c7";
        c.lineWidth = 5;
        c.beginPath();
        c.arc(x + CELL / 2, y + CELL / 2, CELL * 0.3, 0, Math.PI * 2);
        c.stroke();
      }
    }
  }

  if (winLine && winLine.length >= 2) {
    const [r1, c1] = winLine[0];
    const [r2, c2] = winLine[winLine.length - 1];
    c.strokeStyle = "#22c55e";
    c.lineWidth = 6;
    c.lineCap = "round";
    c.beginPath();
    c.moveTo(bx + c1 * CELL + CELL / 2, by + r1 * CELL + CELL / 2);
    c.lineTo(bx + c2 * CELL + CELL / 2, by + r2 * CELL + CELL / 2);
    c.stroke();
  }
  return saveCanvas(canvas, "caro");
}

export async function renderChessCard({ board, lastMove = null, title = "CỜ VUA", subtitle = "" }) {
  const CELL = 64, PAD = 44, TOP = 76;
  const W = PAD * 2 + 8 * CELL, H = TOP + PAD + 8 * CELL + 20;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#1c1512", "#0c0907", "rgba(253,224,141,0.18)");

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 24px ${FONT_UI}`;
  c.fillText(fit(c, title, W - 40), W / 2, 38);
  c.fillStyle = PALETTE.muted;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText(fit(c, subtitle || "V=Vua | H=Hậu | X=Xe | T=Tượng | M=Mã | C=Tốt", W - 40), W / 2, 62);

  const bx = PAD, by = TOP + 6;
  const PIECE_LABEL = { K: "V", Q: "H", R: "X", B: "T", N: "M", P: "C", k: "v", q: "h", r: "x", b: "t", n: "m", p: "c" };
  const files = "abcdefgh";
  c.textAlign = "center";
  c.textBaseline = "middle";

  for (let r = 0; r < 8; r++) {
    c.fillStyle = PALETTE.goldA;
    c.font = `800 18px ${FONT_MONO}`;
    c.fillText(String(8 - r), 20, by + r * CELL + CELL / 2);
    c.fillText(files[r], bx + r * CELL + CELL / 2, by + 8 * CELL + 20);
    for (let col = 0; col < 8; col++) {
      const x = bx + col * CELL, y = by + r * CELL;
      const isHi = lastMove && ((lastMove[0] === r && lastMove[1] === col) || (lastMove[2] === r && lastMove[3] === col));
      c.fillStyle = isHi ? "#e0c25a" : (r + col) % 2 === 0 ? "#f0d9b5" : "#b58863";
      c.fillRect(x, y, CELL, CELL);
      const piece = board[r][col];
      if (piece) {
        const isWhite = piece === piece.toUpperCase();
        c.save();
        c.shadowColor = "rgba(0,0,0,0.4)";
        c.shadowBlur = 6;
        c.shadowOffsetY = 3;
        c.beginPath();
        c.arc(x + CELL / 2, y + CELL / 2, 23, 0, Math.PI * 2);
        const pg = c.createRadialGradient(x + CELL / 2 - 6, y + CELL / 2 - 6, 3, x + CELL / 2, y + CELL / 2, 23);
        if (isWhite) { pg.addColorStop(0, "#ffffff"); pg.addColorStop(1, "#cbd5e1"); }
        else { pg.addColorStop(0, "#334155"); pg.addColorStop(1, "#0f172a"); }
        c.fillStyle = pg;
        c.fill();
        c.restore();
        c.strokeStyle = isWhite ? "#1e293b" : PALETTE.goldA;
        c.lineWidth = 2.5;
        c.stroke();

        c.fillStyle = isWhite ? "#0f172a" : PALETTE.goldA;
        c.font = `800 23px ${FONT_UI}`;
        c.fillText(PIECE_LABEL[piece].toUpperCase(), x + CELL / 2, y + CELL / 2 + 1);
      }
    }
  }
  return saveCanvas(canvas, "chess");
}

export async function renderSnakeCard({ size, snake, food, score, gameOver = false, statusText = "" }) {
  const CELL = 58, PAD = 44, TOP = 112;
  const W = PAD * 2 + size * CELL, H = TOP + size * CELL + 76;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#0a1c17", "#050b09", gameOver ? "rgba(255,92,108,0.25)" : "rgba(34,197,94,0.24)");
  drawHeader(c, W, "RẮN SĂN MỒI ARCADE", "Mini-Game Tự Do • Nhắn trực tiếp: w | a | s | d", `ĐIỂM: ${score}`, gameOver ? PALETTE.crimson : PALETTE.emerald);

  // Grid
  for (let r = 0; r < size; r++) {
    for (let col = 0; col < size; col++) {
      const x = PAD + col * CELL, y = TOP + r * CELL;
      c.fillStyle = (r + col) % 2 === 0 ? "#10211c" : "#0c1915";
      c.fillRect(x, y, CELL, CELL);
      c.strokeStyle = "rgba(34,197,94,0.09)";
      c.lineWidth = 1;
      c.strokeRect(x, y, CELL, CELL);
    }
  }
  c.strokeStyle = PALETTE.emerald;
  c.lineWidth = 3;
  c.strokeRect(PAD, TOP, size * CELL, size * CELL);

  // Glossy Apple
  if (food) {
    const fx = PAD + food[1] * CELL + CELL / 2, fy = TOP + food[0] * CELL + CELL / 2;
    c.save();
    c.shadowColor = "rgba(239,68,68,0.65)";
    c.shadowBlur = 14;
    c.beginPath();
    c.arc(fx, fy + 3, CELL * 0.32, 0, Math.PI * 2);
    c.fillStyle = "#ef4444";
    c.fill();
    c.restore();
    c.fillStyle = "#22c55e";
    c.beginPath();
    c.ellipse(fx + 6, fy - 14, 9, 4, -0.5, 0, Math.PI * 2);
    c.fill();
  }

  // Snake segments
  snake.forEach(([sr, sc], idx) => {
    const x = PAD + sc * CELL + 5, y = TOP + sr * CELL + 5, s = CELL - 10;
    roundRect(c, x, y, s, s, idx === 0 ? 14 : 11);
    c.fillStyle = idx === 0 ? "#4ade80" : idx % 2 === 0 ? "#22c55e" : "#16a34a";
    c.fill();
    if (idx === 0) {
      // Cute arcade eyes
      c.fillStyle = "#052e16";
      c.beginPath();
      c.arc(x + s * 0.32, y + s * 0.38, 4.5, 0, Math.PI * 2);
      c.arc(x + s * 0.68, y + s * 0.38, 4.5, 0, Math.PI * 2);
      c.fill();
    }
  });

  c.textAlign = "center";
  c.fillStyle = gameOver ? PALETTE.crimson : PALETTE.muted;
  c.font = `700 17px ${FONT_UI}`;
  c.fillText(fit(c, statusText || "Điều khiển: w (Lên) | s (Xuống) | a (Trái) | d (Phải) | dung", W - 40), W / 2, H - 28);
  return saveCanvas(canvas, "snake");
}

export async function renderZombieCard({ g, log = "", gameOver = false }) {
  const W = 860, H = 450;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const isBoss = g.wave % 3 === 0;
  drawBackdrop(c, W, H, "#220c10", "#080608", isBoss ? "rgba(244,63,94,0.34)" : "rgba(239,68,68,0.20)");
  drawHeader(
    c, W,
    `SINH TỒN ZOMBIE — ĐỢT ${g.wave}`,
    `Đã hạ: ${g.kills} quái  •  Vàng chiến trường: ${g.gold}G  •  Mini-Game Tự Do`,
    gameOver ? "HY SINH!" : isBoss ? "BOSS WAVE!" : `SÚNG ${g.atk} DMG`,
    gameOver || isBoss ? PALETTE.crimson : PALETTE.amber,
  );

  // Top: Enemy HUD
  roundRect(c, 40, 128, W - 80, 114, 18);
  c.fillStyle = "rgba(56, 16, 22, 0.88)";
  c.fill();
  c.strokeStyle = isBoss ? PALETTE.crimson : "rgba(255,92,108,0.45)";
  c.lineWidth = isBoss ? 3 : 1.5;
  c.stroke();

  c.textAlign = "left";
  c.fillStyle = isBoss ? PALETTE.goldA : PALETTE.crimson;
  c.font = `700 24px ${FONT_UI}`;
  c.fillText(fit(c, g.zName, W - 140), 66, 168);
  drawProgressBar(c, 66, 186, W - 132, 30, g.zHp / Math.max(1, g.zMaxHp), "#ef4444", "#991b1b", `MÁU QUÁI: ${Math.max(0, g.zHp)} / ${g.zMaxHp} HP`);

  // Middle: Survivor HUD
  roundRect(c, 40, 260, W - 80, 112, 18);
  c.fillStyle = PALETTE.bgCard;
  c.fill();
  c.strokeStyle = "rgba(56,189,248,0.35)";
  c.lineWidth = 1.5;
  c.stroke();

  c.fillStyle = PALETTE.emerald;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText("MÁU CHIẾN SĨ", 66, 290);
  drawProgressBar(c, 66, 302, 360, 26, g.hp / Math.max(1, g.maxHp), "#22c55e", "#15803d", `${Math.max(0, g.hp)} / ${g.maxHp} HP`);

  c.fillStyle = PALETTE.goldA;
  c.fillText(`BĂNG ĐẠN (${g.ammo}/${g.maxAmmo})`, 460, 290);
  for (let i = 0; i < Math.min(12, g.maxAmmo); i++) {
    roundRect(c, 460 + i * 26, 304, 18, 26, 5);
    c.fillStyle = i < g.ammo ? PALETTE.goldA : "rgba(255,255,255,0.12)";
    c.fill();
  }
  c.fillStyle = PALETTE.muted;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText(`Nâng súng: ${g.atk * 5}G (Vàng chiến trường miễn phí)`, 66, 354);

  // Combat log footer
  c.textAlign = "center";
  c.fillStyle = gameOver ? PALETTE.crimson : PALETTE.text;
  c.font = `700 17px ${FONT_UI}`;
  c.fillText(fit(c, log || "Nhắn trực tiếp: ban | nap | hoi | nangcap | dung", W - 80), W / 2, 412);
  return saveCanvas(canvas, "zombie");
}

const CANDY_STYLES = {
  "🍬": { fill: "#ef4444", hi: "#fca5a5", shape: "circle" },
  "🍭": { fill: "#38bdf8", hi: "#bae6fd", shape: "diamond" },
  "🍫": { fill: "#22c55e", hi: "#86efac", shape: "hex" },
  "🍩": { fill: "#f59e0b", hi: "#fde68a", shape: "star" },
  "🍪": { fill: "#a855f7", hi: "#e9d5ff", shape: "square" },
};

export async function renderCandyCard({ grid, score, moves, comboText = "" }) {
  const N = 5, CELL = 76, PAD = 54, TOP = 118;
  const W = PAD * 2 + N * CELL, H = TOP + N * CELL + 94;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#21112e", "#0b0714", "rgba(244,114,182,0.25)");
  drawHeader(c, W, "CANDY MATCH-3", "Mini-Game Tự Do • Nhắn 2 ô kề (vd: 11 12)", `${moves} LƯỢT`, PALETTE.violet);

  c.textAlign = "center";
  c.textBaseline = "middle";
  for (let i = 0; i < N; i++) {
    c.fillStyle = PALETTE.goldA;
    c.font = `800 18px ${FONT_MONO}`;
    c.fillText(String(i + 1), PAD + i * CELL + CELL / 2, TOP - 16);
    c.fillText(String(i + 1), PAD - 22, TOP + i * CELL + CELL / 2);
    for (let j = 0; j < N; j++) {
      const x = PAD + j * CELL, y = TOP + i * CELL;
      roundRect(c, x + 3, y + 3, CELL - 6, CELL - 6, 14);
      c.fillStyle = "rgba(255,255,255,0.06)";
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.10)";
      c.lineWidth = 1.5;
      c.stroke();

      const st = CANDY_STYLES[grid[i][j]] || CANDY_STYLES["🍬"];
      const cx = x + CELL / 2, cy = y + CELL / 2, r = 22;
      c.save();
      c.fillStyle = st.fill;
      c.strokeStyle = st.hi;
      c.lineWidth = 2.5;
      c.beginPath();
      if (st.shape === "circle") {
        c.arc(cx, cy, r, 0, Math.PI * 2);
      } else if (st.shape === "diamond") {
        c.moveTo(cx, cy - r - 2); c.lineTo(cx + r + 2, cy); c.lineTo(cx, cy + r + 2); c.lineTo(cx - r - 2, cy); c.closePath();
      } else if (st.shape === "hex") {
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 3 - Math.PI / 6;
          if (k === 0) c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          else c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        }
        c.closePath();
      } else if (st.shape === "star") {
        for (let k = 0; k < 10; k++) {
          const a = (k * Math.PI) / 5 - Math.PI / 2;
          const rad = k % 2 === 0 ? r + 2 : r * 0.48;
          if (k === 0) c.moveTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
          else c.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        }
        c.closePath();
      } else {
        roundRect(c, cx - r + 2, cy - r + 2, (r - 2) * 2, (r - 2) * 2, 8);
      }
      c.fill();
      c.stroke();
      // Glossy highlight dot on candy gem
      c.fillStyle = "rgba(255,255,255,0.48)";
      c.beginPath();
      c.arc(cx - r * 0.28, cy - r * 0.28, 4.5, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }

  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.goldA;
  c.font = `800 26px ${FONT_MONO}`;
  c.fillText(`ĐIỂM: ${score.toLocaleString("vi-VN")}`, W / 2, H - 48);
  c.fillStyle = PALETTE.muted;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText(fit(c, comboText || "Đổi 2 viên kề nhau tạo hàng/cột 3 viên cùng màu!", W - 60), W / 2, H - 20);
  return saveCanvas(canvas, "candy");
}

export async function renderWerewolfCard({ phase, players, votes, headline = "", footer = "" }) {
  const list = [...players.entries()];
  const rows = Math.max(2, Math.ceil(list.length / 2));
  const W = 860, H = 220 + rows * 66 + 64;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#131024", "#06050d", "rgba(167,139,250,0.28)");

  // Full moon graphic in top-right
  c.save();
  c.beginPath();
  c.arc(W - 96, 86, 36, 0, Math.PI * 2);
  c.fillStyle = "rgba(254, 240, 138, 0.16)";
  c.fill();
  c.restore();

  const phaseLabel = phase === "lobby" ? "PHÒNG CHỜ" : phase === "ended" ? "KẾT THÚC" : "BAN NGÀY (VOTE)";
  drawHeader(c, W, "LÀNG MA SÓI", headline || "Mini-Game Nhóm • Không cần đăng ký", phaseLabel, PALETTE.violet);

  // Count votes per target
  const tally = new Map();
  if (votes) for (const t of votes.values()) tally.set(t, (tally.get(t) || 0) + 1);

  const cw = (W - 96) / 2;
  list.forEach(([uid, pl], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = 40 + col * (cw + 16), y = 136 + row * 66;
    roundRect(c, x, y, cw, 54, 14);
    c.fillStyle = pl.alive ? "rgba(30, 27, 48, 0.9)" : "rgba(60, 18, 24, 0.55)";
    c.fill();
    c.strokeStyle = pl.alive ? "rgba(167,139,250,0.4)" : "rgba(255,92,108,0.4)";
    c.lineWidth = 1.5;
    c.stroke();

    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillStyle = pl.alive ? PALETTE.text : PALETTE.muted;
    c.font = `700 18px ${FONT_UI}`;
    c.fillText(fit(c, `${i + 1}. ${pl.name}`, cw - 140), x + 16, y + 27);

    const vCount = tally.get(uid) || 0;
    const status = !pl.alive
      ? stripEmoji(pl.role || "ĐÃ LOẠI")
      : vCount > 0
        ? `${vCount} PHIẾU`
        : "CÒN SỐNG";
    drawPill(c, x + cw - 122, y + 13, 110, 28, status, {
      bg: !pl.alive ? "rgba(255,92,108,0.22)" : vCount > 0 ? "rgba(251,191,36,0.2)" : "rgba(46,204,113,0.16)",
      stroke: !pl.alive ? PALETTE.crimson : vCount > 0 ? PALETTE.goldA : PALETTE.emerald,
      color: !pl.alive ? PALETTE.crimson : vCount > 0 ? PALETTE.goldA : PALETTE.emerald,
      fontSize: 12,
    });
  });

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(fit(c, footer || "Lệnh: !masoi vao | batdau | trangthai | vote @tag | dung", W - 80), W / 2, H - 24);
  return saveCanvas(canvas, "masoi");
}

export async function renderAdminBuffCard({ adminName, targetName, mode = "add", delta = 0, before = 0, after = 0 }) {
  const W = 840, H = 390;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const isSub = mode === "sub";
  const accent = isSub ? PALETTE.crimson : mode === "all" ? "#d946ef" : PALETTE.emerald;
  drawBackdrop(c, W, H, "#23102b", "#09070f", `${accent}36`);

  const badge = mode === "all" ? "PHÁT TOÀN SERVER" : mode === "set" ? "ĐẶT SỐ DƯ" : isSub ? "TRỪ TIỀN" : "BUFF VNĐ";
  drawHeader(c, W, "ADMIN BUFF TIỀN GAME VNĐ", `Thực hiện bởi Admin: ${adminName}`, badge, accent);

  // Crown / Vault icon on left
  const cx = 148, cy = 232;
  c.save();
  c.beginPath();
  c.arc(cx, cy, 70, 0, Math.PI * 2);
  c.fillStyle = `${accent}1e`;
  c.fill();
  c.strokeStyle = accent;
  c.lineWidth = 3;
  c.stroke();
  // Vector Crown
  c.fillStyle = PALETTE.goldA;
  c.beginPath();
  c.moveTo(cx - 38, cy + 20);
  c.lineTo(cx - 42, cy - 18);
  c.lineTo(cx - 16, cy - 2);
  c.lineTo(cx, cy - 30);
  c.lineTo(cx + 16, cy - 2);
  c.lineTo(cx + 42, cy - 18);
  c.lineTo(cx + 38, cy + 20);
  c.closePath();
  c.fill();
  c.restore();

  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText(`NGƯỜI NHẬN: ${fit(c, targetName, 500)}`, 254, 186);

  c.fillStyle = accent;
  c.font = `800 42px ${FONT_MONO}`;
  const mainVal = mode === "set"
    ? `= ${formatShortMoney(after)} VNĐ`
    : mode === "all"
      ? `+${formatShortMoney(delta)} VNĐ`
      : `${delta >= 0 ? "+" : ""}${formatShortMoney(delta)} VNĐ`;
  c.fillText(fit(c, mainVal, 540), 254, 240);

  c.fillStyle = PALETTE.text;
  c.font = `700 20px ${FONT_UI}`;
  const subLine = mode === "all"
    ? "Đã cộng thưởng trực tiếp vào ví game VNĐ của mọi người chơi!"
    : `Số dư: ${formatShortMoney(before)} VNĐ  ->  ${formatShortMoney(after)} VNĐ`;
  c.fillText(fit(c, subLine, 540), 254, 286);

  c.fillStyle = PALETTE.muted;
  c.font = `700 15px ${FONT_UI}`;
  const nowStr = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
  c.fillText(`Lệnh quản trị tiền game VNĐ  •  ${nowStr}`, 254, 330);
  return saveCanvas(canvas, "admin_buff");
}

export async function renderTableLobbyCard({
  title,
  subtitle = "",
  hostName = "Chủ phòng",
  badge = "ĐANG MỞ BÀN",
  pot = 0,
  members = [],
  bets = [],
  guide = "",
  accent = PALETTE.goldA,
}) {
  const rows = bets.length ? bets.slice(0, 10) : members.slice(0, 10);
  const listH = Math.max(120, Math.ceil(Math.max(1, rows.length) / 2) * 56 + 24);
  const W = 900, H = 290 + listH + 76;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#1a1423", "#090a0f", `${accent}30`);
  drawHeader(c, W, title, subtitle || `Chủ bàn: ${hostName}  •  Tổng cược: ${formatShortMoney(pot)} VNĐ`, badge, accent);

  // Heart Join + Start instruction banner
  roundRect(c, 40, 128, W - 80, 68, 16);
  c.fillStyle = `${accent}18`;
  c.fill();
  c.strokeStyle = `${accent}77`;
  c.lineWidth = 2;
  c.stroke();

  // Drawn vector heart icon on banner left
  drawSuitIcon(c, "H", 82, 162, 18, "#ff4d6d");
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.text;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText("THẢ TIM VÀO TIN NHẮN NÀY hoặc gõ \"thamgia\" để vào bàn!", 114, 156);
  c.fillStyle = PALETTE.goldA;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText(fit(c, `Chủ bàn / Admin gõ "mo" hoặc "batdau" khi mọi người đã sẵn sàng!`, W - 180), 114, 182);

  // Section header
  c.fillStyle = PALETTE.muted;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(
    bets.length
      ? `DANH SÁCH ĐẶT CƯỢC (${bets.length} lượt • Tổng: ${formatShortMoney(pot)} VNĐ):`
      : `NGƯỜI CHƠI TRONG PHÒNG (${members.length} người):`,
    44,
    228,
  );

  // Player / Bet cards (2 columns)
  const cw = (W - 96) / 2;
  if (!rows.length) {
    roundRect(c, 40, 244, W - 80, 74, 14);
    c.fillStyle = "rgba(255,255,255,0.04)";
    c.fill();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = PALETTE.muted;
    c.font = `700 18px ${FONT_UI}`;
    c.fillText("Chưa có ai đặt cược — Thả tim hoặc nhắn cửa cược ngay!", W / 2, 281);
  } else {
    rows.forEach((item, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const x = 40 + col * (cw + 16), y = 244 + row * 56;
      roundRect(c, x, y, cw, 46, 12);
      c.fillStyle = PALETTE.bgCard;
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.10)";
      c.lineWidth = 1.3;
      c.stroke();

      c.textAlign = "left";
      c.textBaseline = "middle";
      c.fillStyle = PALETTE.text;
      c.font = `700 17px ${FONT_UI}`;
      c.fillText(fit(c, `${i + 1}. ${item.name}`, cw - 190), x + 14, y + 23);

      if (item.rightText) {
        c.textAlign = "right";
        c.fillStyle = item.color || accent;
        c.font = `800 15px ${FONT_MONO}`;
        c.fillText(fit(c, item.rightText, 180), x + cw - 14, y + 23);
      }
    });
  }

  // Footer guide
  roundRect(c, 40, H - 62, W - 80, 42, 12);
  c.fillStyle = "rgba(255,255,255,0.05)";
  c.fill();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(fit(c, guide || "Đặt cược trực tiếp vào chat rồi chủ bàn gõ: mo / batdau", W - 110), W / 2, H - 41);
  return saveCanvas(canvas, "lobby");
}

export async function renderGroupBetResultCard({
  title,
  headline,
  subline = "",
  dice = null,
  bauCuaRolls = null,
  numberResult = null,
  baccaratHands = null,
  results = [],
  totalPot = 0,
  accent = PALETTE.emerald,
}) {
  const showRows = results.slice(0, 10);
  const topAreaH = baccaratHands ? 226 : (dice || bauCuaRolls || numberResult !== null) ? 168 : 74;
  const rowsH = Math.max(76, showRows.length * 48 + 16);
  const W = 900, H = 154 + topAreaH + rowsH + 54;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#12221a", "#080b0e", `${accent}2e`);
  drawHeader(c, W, title, subline || `Tổng cược sòng: ${formatShortMoney(totalPot)} VNĐ`, headline, accent);

  const visualY = 128;
  if (dice) {
    roundRect(c, 40, visualY, W - 80, 148, 20);
    c.fillStyle = "rgba(18, 56, 38, 0.88)";
    c.fill();
    c.strokeStyle = PALETTE.goldB;
    c.lineWidth = 2.5;
    c.stroke();
    dice.forEach((d, i) => drawDie3D(c, 250 + i * 200, visualY + 74, 100, d));
  } else if (bauCuaRolls) {
    roundRect(c, 40, visualY, W - 80, 152, 20);
    c.fillStyle = "rgba(105, 18, 26, 0.88)";
    c.fill();
    c.strokeStyle = PALETTE.goldA;
    c.lineWidth = 2.5;
    c.stroke();
    bauCuaRolls.forEach((roll, i) => {
      const cx = 230 + i * 220, cy = visualY + 76;
      roundRect(c, cx - 64, cy - 58, 128, 116, 18);
      c.fillStyle = "#faf3e6";
      c.fill();
      c.strokeStyle = PALETTE.goldB;
      c.lineWidth = 2.5;
      c.stroke();
      drawBauCuaSymbol(c, roll.key, cx, cy - 10, 36);
      c.fillStyle = "#1f2937";
      c.font = `700 17px ${FONT_UI}`;
      c.textAlign = "center";
      c.textBaseline = "alphabetic";
      c.fillText(roll.name.toUpperCase(), cx, cy + 46);
    });
  } else if (numberResult !== null) {
    roundRect(c, 40, visualY, W - 80, 148, 20);
    c.fillStyle = "rgba(16, 26, 48, 0.9)";
    c.fill();
    c.strokeStyle = accent;
    c.lineWidth = 2.5;
    c.stroke();
    c.beginPath();
    c.arc(W / 2, visualY + 74, 58, 0, Math.PI * 2);
    c.fillStyle = "#0f172a";
    c.fill();
    c.strokeStyle = PALETTE.goldA;
    c.lineWidth = 4;
    c.stroke();
    c.fillStyle = "#ffffff";
    c.font = `800 48px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(String(numberResult).padStart(2, "0"), W / 2, visualY + 76);
  } else if (baccaratHands) {
    const sides = [
      { x: 40, label: `PLAYER (${baccaratHands.pScore}Đ)`, cards: baccaratHands.player, col: "#38bdf8", win: baccaratHands.winner === "player" },
      { x: 468, label: `BANKER (${baccaratHands.bScore}Đ)`, cards: baccaratHands.banker, col: "#fb7185", win: baccaratHands.winner === "banker" },
    ];
    for (const s of sides) {
      roundRect(c, s.x, visualY, 392, 206, 18);
      c.fillStyle = "rgba(12, 42, 30, 0.88)";
      c.fill();
      c.strokeStyle = s.win ? PALETTE.goldA : "rgba(255,255,255,0.12)";
      c.lineWidth = s.win ? 3 : 1.5;
      c.stroke();
      c.textAlign = "center";
      c.textBaseline = "alphabetic";
      c.fillStyle = s.col;
      c.font = `700 18px ${FONT_UI}`;
      c.fillText(s.label, s.x + 196, visualY + 30);
      const cw = 86, ch = 122, gap = 14;
      const tot = s.cards.length * cw + (s.cards.length - 1) * gap;
      const sx = s.x + (392 - tot) / 2;
      s.cards.forEach((card, idx) => drawPlayingCard(c, sx + idx * (cw + gap), visualY + 46, cw, ch, card, { highlight: s.win }));
    }
  }

  // Results table
  const listTop = visualY + topAreaH + 14;
  showRows.forEach((r, i) => {
    const y = listTop + i * 48;
    const isWin = r.net > 0;
    const isDraw = r.net === 0;
    roundRect(c, 40, y, W - 80, 42, 11);
    c.fillStyle = isWin ? "rgba(46,204,113,0.12)" : isDraw ? "rgba(253,224,141,0.08)" : "rgba(255,92,108,0.10)";
    c.fill();
    c.strokeStyle = isWin ? "rgba(46,204,113,0.45)" : isDraw ? "rgba(253,224,141,0.35)" : "rgba(255,92,108,0.35)";
    c.lineWidth = 1.3;
    c.stroke();

    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillStyle = PALETTE.text;
    c.font = `700 17px ${FONT_UI}`;
    c.fillText(fit(c, `${i + 1}. ${r.name}`, 280), 58, y + 21);

    c.fillStyle = PALETTE.muted;
    c.font = `700 15px ${FONT_UI}`;
    c.fillText(fit(c, r.detail || "", 260), 348, y + 21);

    c.textAlign = "right";
    c.fillStyle = isWin ? PALETTE.emerald : isDraw ? PALETTE.goldA : PALETTE.crimson;
    c.font = `800 18px ${FONT_MONO}`;
    const amtText = r.net > 0
      ? `+${formatShortMoney(r.net)} VNĐ`
      : r.net === 0
        ? "HOÀN CƯỢC"
        : `-${formatShortMoney(-r.net)} VNĐ`;
    c.fillText(amtText, W - 56, y + 21);
  });

  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText("Gõ lại lệnh game để mở sòng mới cho cả nhóm cùng chơi!", W / 2, H - 20);
  return saveCanvas(canvas, "group_result");
}
