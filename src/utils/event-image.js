// Group event images (welcome, goodbye, kick, block, spam block, admin change), ported from the old
// botzalo src/utils/canvas/event-image.js (style "v1"): same layouts, colours and texts.
import { createCanvas, loadImage, registerFont } from "canvas";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { drawCornerBrackets, drawLuxuryBeams } from "./canvas-fx.js";

const asset = (p) => fileURLToPath(new URL(`../../assets/${p}`, import.meta.url));
const FONT_MAIN = "BeVietnamPro";
const FONT_FALLBACK = "NotoSansB";
try { registerFont(asset("fonts/BeVietnamPro-Bold.ttf"), { family: FONT_MAIN, weight: "bold" }); } catch (e) { console.warn("[font] event:", e.message); }
try { registerFont(asset("fonts/NotoSans-Bold.ttf"), { family: FONT_FALLBACK, weight: "bold" }); } catch {}

// CJK / kana text needs the Noto fallback; everything else uses Be Vietnam Pro.
function getFontCanvas(text) {
  for (const ch of String(text || "").trim()) {
    const c = ch.codePointAt(0);
    if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x20000 && c <= 0x2a6df) || (c >= 0x3040 && c <= 0x30ff) || (c >= 0x31f0 && c <= 0x31ff)) return FONT_FALLBACK;
  }
  return FONT_MAIN;
}

function isValidUrl(value) {
  try { new URL(value); return true; } catch { return false; }
}

const linkBackgroundDefault = asset("images/event-bg.png");
const linkBackgroundDefaultZalo = "https://files.catbox.moe/hiygtb.png";

const CANVAS_CONFIG = { width: 1200, height: 400 };
const IMAGE_TYPES = { WELCOME: 0, GOODBYE: 1, BLOCKED: 2, ADD_MEMBER: 3, REMOVE_MEMBER: 4 };
const GRADIENT_PALETTES = {
  [IMAGE_TYPES.WELCOME]: ["#00f5ff", "#00d9ff", "#00bfff", "#00a8ff", "#0099ff", "#00ffcc", "#00ffaa", "#00ff88", "#1aff8c", "#33ff99"],
  [IMAGE_TYPES.GOODBYE]: ["#e0e0e0", "#f0f0f0", "#fafafa", "#ffffff", "#f5f5f5", "#e8e8e8", "#dcdcdc", "#d0d0d0"],
  [IMAGE_TYPES.BLOCKED]: ["#ff1744", "#ff3d00", "#ff6f00", "#ff0000", "#ff1a1a", "#ff3333", "#ff4444", "#cc0000"],
  [IMAGE_TYPES.ADD_MEMBER]: ["#ffd700", "#ffed4e", "#fff44f", "#ffeb3b", "#fdd835", "#fbc02d", "#f9a825", "#f57f17"],
  [IMAGE_TYPES.REMOVE_MEMBER]: ["#b0bec5", "#cfd8dc", "#eceff1", "#ffffff", "#f5f5f5", "#e0e0e0", "#bdbdbd", "#9e9e9e"],
  default: ["#ff6b9d", "#c44569", "#f8b500", "#ffa502", "#ff6348", "#00d2d3", "#54a0ff", "#5f27cd"],
};
const CARD_CONFIG = { padding: 40, borderRadius: 30, glassOpacity: 0.15, shadowBlur: 40, shadowOffset: { x: 0, y: 10 } };
const AVATAR_CONFIG = { x: 200, y: 200, size: 180, borderWidth: 5, glowRadius: 30 };
const TEXT_CONFIG = {
  title: { fontSize: 42, fontWeight: "bold", y: 120, color: "#ffffff" },
  userName: { fontSize: 38, fontWeight: "bold", spacing: 55, color: "#ffffff" },
  subtitle: { fontSize: 28, fontWeight: "normal", spacing: 50, color: "#e0e0e0" },
  author: { fontSize: 24, fontWeight: "normal", spacing: 45, color: "#b0b0b0" },
  info: { fontSize: 18, fontWeight: "normal", spacing: 60, color: "#a0a0a0" },
};

async function loadBackground(userInfo) {
  const cover = typeof userInfo?.cover === "string" ? userInfo.cover.trim() : "";
  if (cover && cover !== linkBackgroundDefaultZalo) {
    try { return await loadImage(cover); } catch {}
  }
  try { return await loadImage(linkBackgroundDefault); } catch { return null; }
}

function getImageType(fileName) {
  if (fileName.includes("welcome")) return IMAGE_TYPES.WELCOME;
  if (fileName.includes("goodbye")) return IMAGE_TYPES.GOODBYE;
  if (["blocked", "kicked"].some((k) => fileName.includes(k))) return IMAGE_TYPES.BLOCKED;
  if (fileName.includes("update_group_add")) return IMAGE_TYPES.ADD_MEMBER;
  if (fileName.includes("update_group_remove")) return IMAGE_TYPES.REMOVE_MEMBER;
  return -1;
}

const getGradientColors = (type) => [...(GRADIENT_PALETTES[type] || GRADIENT_PALETTES.default)].sort(() => Math.random() - 0.5);

const BACKGROUND_BLUR = 8;
async function drawBackground(ctx, width, height, userInfo) {
  const bg = await loadBackground(userInfo);
  if (!bg) {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "#0a0a0a");
    gradient.addColorStop(0.5, "#1a1a2e");
    gradient.addColorStop(1, "#16213e");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    return;
  }
  const scale = Math.max(width / bg.width, height / bg.height);
  const sw = bg.width * scale, sh = bg.height * scale;
  const x = (width - sw) / 2, y = (height - sh) / 2;
  // Blur by drawing small then scaling up (node-canvas has no ctx.filter).
  const k = 1 / BACKGROUND_BLUR;
  const small = createCanvas(Math.ceil(width * k), Math.ceil(height * k));
  small.getContext("2d").drawImage(bg, x * k, y * k, sw * k, sh * k);
  ctx.drawImage(small, 0, 0, width, height);
  const overlay = ctx.createLinearGradient(0, 0, width, height);
  overlay.addColorStop(0, "rgba(0,0,0,0.35)");
  overlay.addColorStop(0.5, "rgba(0,0,0,0.45)");
  overlay.addColorStop(1, "rgba(0,0,0,0.55)");
  ctx.fillStyle = overlay;
  ctx.fillRect(0, 0, width, height);
  const vignette = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.max(width, height) * 0.9);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(0.7, "rgba(0,0,0,0.3)");
  vignette.addColorStop(1, "rgba(0,0,0,0.6)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
}

function drawDecorativeShapes(ctx, width, height, colors) {
  for (let i = 0; i < 3; i++) {
    const x = width * (0.2 + i * 0.3);
    const y = height * (0.1 + (i % 2) * 0.8);
    const radius = 60 + i * 20;
    const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
    g.addColorStop(0, colors[i % colors.length] + "40");
    g.addColorStop(1, colors[i % colors.length] + "00");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawGlassCard(ctx, width, height, colors) {
  const { padding, borderRadius, glassOpacity, shadowBlur, shadowOffset } = CARD_CONFIG;
  const cw = width - padding * 2, ch = height - padding * 2;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = shadowBlur;
  ctx.shadowOffsetX = shadowOffset.x;
  ctx.shadowOffsetY = shadowOffset.y;
  const g = ctx.createLinearGradient(padding, padding, padding + cw, padding + ch);
  g.addColorStop(0, `rgba(255,255,255,${glassOpacity})`);
  g.addColorStop(0.5, `rgba(255,255,255,${glassOpacity * 0.8})`);
  g.addColorStop(1, `rgba(255,255,255,${glassOpacity * 0.6})`);
  ctx.fillStyle = g;
  roundRect(ctx, padding, padding, cw, ch, borderRadius);
  ctx.fill();
  ctx.restore();
  const border = ctx.createLinearGradient(padding, padding, padding + cw, padding + ch);
  colors.slice(0, 3).forEach((c, i) => border.addColorStop(i / 2, c + "88"));
  ctx.strokeStyle = border;
  ctx.lineWidth = 2.4;
  roundRect(ctx, padding, padding, cw, ch, borderRadius);
  ctx.stroke();

  // Top glass specular gleam + luxury beams + gilded corner accents
  drawLuxuryBeams(ctx, width, height, "255,255,255", 10);
  const gleam = ctx.createLinearGradient(padding + 30, padding, padding + cw - 30, padding);
  gleam.addColorStop(0, "rgba(255,255,255,0)");
  gleam.addColorStop(0.5, "rgba(255,255,255,0.45)");
  gleam.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gleam;
  ctx.fillRect(padding + 30, padding + 1.5, cw - 60, 2);
  drawCornerBrackets(ctx, padding + 10, padding + 10, cw - 20, ch - 20, colors[0] || "#fde08d", 16, 2.4);
}

function drawBlockedIcon(ctx, x, y, size = 30) {
  ctx.save();
  ctx.fillStyle = "#ff1744";
  ctx.beginPath();
  ctx.arc(x, y, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  const o = size * 0.25;
  ctx.moveTo(x - size / 2 + o, y - size / 2 + o);
  ctx.lineTo(x + size / 2 - o, y + size / 2 - o);
  ctx.stroke();
  ctx.restore();
}

async function drawAvatar(ctx, userInfo, colors, showBlockedIcon) {
  const { x, y, size, borderWidth, glowRadius } = AVATAR_CONFIG;
  if (!userInfo.avatar || !isValidUrl(userInfo.avatar)) return;
  try {
    const avatar = await loadImage(userInfo.avatar);
    ctx.save();
    const glow = ctx.createRadialGradient(x, y, size / 2, x, y, size / 2 + glowRadius);
    colors.slice(0, 3).forEach((c, i) => { glow.addColorStop(i / 2, c + "80"); glow.addColorStop(1, c + "00"); });
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, size / 2 + glowRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.save();
    const border = ctx.createLinearGradient(x - size / 2 - borderWidth, y - size / 2 - borderWidth, x + size / 2 + borderWidth, y + size / 2 + borderWidth);
    colors.forEach((c, i) => border.addColorStop(i / (colors.length - 1), c));
    ctx.shadowColor = colors[0] + "80";
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.arc(x, y, size / 2 + borderWidth, 0, Math.PI * 2);
    ctx.fillStyle = border;
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, size / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(avatar, x - size / 2, y - size / 2, size, size);
    ctx.restore();
    if (showBlockedIcon) drawBlockedIcon(ctx, x + size / 2 - 20, y + size / 2 - 20, 30);
    ctx.save();
    const sx = x + size / 2 + borderWidth + 30;
    ctx.shadowColor = "rgba(255,255,255,0.8)";
    ctx.shadowBlur = 10;
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx, y - size / 2 + 30);
    ctx.lineTo(sx, y + size / 2 - 30);
    ctx.stroke();
    ctx.restore();
  } catch (error) {
    console.error("Lỗi load avatar:", error.message);
  }
}

function drawText(ctx, text, x, y, config, colors, isGradient = true) {
  if (!text) return;
  ctx.save();
  if (isGradient) {
    const cs = colors.slice(0, 4);
    const g = ctx.createLinearGradient(x - 300, y - 20, x + 300, y + 20);
    cs.forEach((c, i) => g.addColorStop(i / (cs.length - 1), c));
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = config.color || "#ffffff";
  }
  ctx.shadowColor = "rgba(0,0,0,0.8)";
  ctx.shadowBlur = 15;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 3;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${config.fontWeight} ${config.fontSize}px ${getFontCanvas(text)}`;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function formatDateTime() {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const v = Object.fromEntries(p.map((x) => [x.type, x.value]));
  return `${v.day}/${v.month}/${v.year} ${v.hour}:${v.minute}`;
}

function drawCalendarIcon(ctx, x, y, size = 24) {
  ctx.save();
  const g = ctx.createLinearGradient(x, y - size, x, y + size);
  g.addColorStop(0, "#d4a574");
  g.addColorStop(0.5, "#c49b5f");
  g.addColorStop(1, "#b8864a");
  ctx.fillStyle = g;
  roundRect(ctx, x - size / 2, y - size / 2 + 2, size, size * 0.85, 3);
  ctx.fill();
  ctx.fillStyle = "#8b6f47";
  roundRect(ctx, x - size / 2, y - size / 2, size, size * 0.25, 3);
  ctx.fill();
  ctx.strokeStyle = "#8b6f47";
  ctx.lineWidth = 1;
  for (const f of [0.4, 0.55]) {
    ctx.beginPath();
    ctx.moveTo(x - size * 0.15, y - size / 2 + size * f);
    ctx.lineTo(x + size * 0.15, y - size / 2 + size * f);
    ctx.stroke();
  }
  ctx.restore();
}

async function save(canvas, fileName) {
  const dir = path.resolve("./assets/temp");
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, fileName);
  await fs.promises.writeFile(filePath, canvas.toBuffer("image/png"));
  return filePath;
}

async function createImage(userInfo, message, fileName) {
  const { width, height } = CANVAS_CONFIG;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const type = getImageType(fileName);
  const colors = getGradientColors(type);
  await drawBackground(ctx, width, height, userInfo);
  drawDecorativeShapes(ctx, width, height, colors);
  drawGlassCard(ctx, width, height, colors);
  const blocked = type === IMAGE_TYPES.BLOCKED;
  await drawAvatar(ctx, userInfo, colors, blocked);
  const textStartX = AVATAR_CONFIG.x + AVATAR_CONFIG.size / 2 + 60;
  const textEndX = width - CARD_CONFIG.padding - 20;
  const centerX = textStartX + (textEndX - textStartX) / 2;
  let y = TEXT_CONFIG.title.y;
  if (blocked) {
    ctx.save();
    ctx.fillStyle = "#ff1744";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(0,0,0,0.8)";
    ctx.shadowBlur = 15;
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 3;
    ctx.font = `bold ${TEXT_CONFIG.title.fontSize}px ${getFontCanvas(message.title)}`;
    ctx.fillText(message.title.toUpperCase(), centerX, y);
    ctx.restore();
  } else {
    drawText(ctx, message.title, centerX, y, TEXT_CONFIG.title, colors, true);
  }
  y += TEXT_CONFIG.userName.spacing;
  drawText(ctx, message.userName, centerX, y, TEXT_CONFIG.userName, colors, true);
  y += TEXT_CONFIG.subtitle.spacing;
  drawText(ctx, message.subtitle, centerX, y, TEXT_CONFIG.subtitle, colors, false);
  y += TEXT_CONFIG.author.spacing;
  drawText(ctx, message.author, centerX, y, TEXT_CONFIG.author, colors, false);
  y += TEXT_CONFIG.info.spacing;
  const iconX = centerX - 250;
  drawCalendarIcon(ctx, iconX, y, 24);
  ctx.save();
  ctx.fillStyle = TEXT_CONFIG.info.color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = `${TEXT_CONFIG.info.fontWeight} ${TEXT_CONFIG.info.fontSize}px ${FONT_MAIN}`;
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 8;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 2;
  ctx.fillText(formatDateTime(), iconX + 20, y);
  ctx.fillText(message.executedBy || "Executed by", centerX + 50, y);
  ctx.restore();
  return save(canvas, fileName);
}

function fitText(ctx, text, maxWidth, fontSize, fontWeight = "bold") {
  const value = String(text || "");
  let size = fontSize;
  while (size > 22) {
    ctx.font = `${fontWeight} ${size}px ${getFontCanvas(value)}`;
    if (ctx.measureText(value).width <= maxWidth) break;
    size -= 2;
  }
  if (ctx.measureText(value).width <= maxWidth) return { text: value, size };
  let clipped = value;
  while (clipped.length > 3 && ctx.measureText(`${clipped}...`).width > maxWidth) clipped = clipped.slice(0, -1);
  return { text: `${clipped}...`, size };
}

async function drawModernAvatar(ctx, userInfo, x, y, size, colors) {
  ctx.save();
  const glow = ctx.createRadialGradient(x, y, size * 0.35, x, y, size * 0.82);
  glow.addColorStop(0, `${colors[0]}90`);
  glow.addColorStop(0.7, `${colors[1]}25`);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, size * 0.78, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const border = ctx.createLinearGradient(x - size / 2, y - size / 2, x + size / 2, y + size / 2);
  colors.slice(0, 4).forEach((c, i) => border.addColorStop(i / 3, c));
  ctx.save();
  ctx.shadowColor = `${colors[0]}aa`;
  ctx.shadowBlur = 28;
  ctx.fillStyle = border;
  ctx.beginPath();
  ctx.arc(x, y, size / 2 + 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, size / 2, 0, Math.PI * 2);
  ctx.clip();
  try {
    const avatar = userInfo?.avatar && isValidUrl(userInfo.avatar) ? await loadImage(userInfo.avatar) : null;
    if (avatar) {
      ctx.drawImage(avatar, x - size / 2, y - size / 2, size, size);
    } else {
      const fb = ctx.createLinearGradient(x - size / 2, y - size / 2, x + size / 2, y + size / 2);
      fb.addColorStop(0, colors[0]);
      fb.addColorStop(1, colors[1]);
      ctx.fillStyle = fb;
      ctx.fillRect(x - size / 2, y - size / 2, size, size);
      const initial = String(userInfo?.name || "?").trim().charAt(0).toUpperCase();
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${Math.floor(size * 0.38)}px ${getFontCanvas(initial)}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initial, x, y + 4);
    }
  } catch {
    ctx.fillStyle = colors[0];
    ctx.fillRect(x - size / 2, y - size / 2, size, size);
  }
  ctx.restore();
}

async function createModernEventBanner(userInfo, message, fileName, mode = "welcome") {
  const width = 1060, height = 300;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const isBlock = mode === "block", isBye = mode === "goodbye";
  const colors = isBlock ? ["#ff1744", "#ff3d3d", "#ff6b6b", "#b91c1c"]
    : isBye ? ["#cbd5e1", "#94a3b8", "#e2e8f0", "#64748b"]
    : ["#35f6df", "#22d3ee", "#7dd3fc", "#14b8a6"];
  await drawBackground(ctx, width, height, userInfo);
  const shade = ctx.createLinearGradient(0, 0, width, height);
  shade.addColorStop(0, "rgba(0,0,0,0.05)");
  shade.addColorStop(0.55, isBlock ? "rgba(54,0,10,0.22)" : "rgba(2,6,23,0.10)");
  shade.addColorStop(1, "rgba(0,0,0,0.15)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 4; i++) {
    const x = [120, 430, 760, 980][i], y = [40, 290, 50, 260][i], r = [130, 150, 120, 130][i];
    const orb = ctx.createRadialGradient(x, y, 0, x, y, r);
    orb.addColorStop(0, `${colors[i % colors.length]}36`);
    orb.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = orb;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const cx = 26, cy = 26, cw = width - 52, ch = height - 52;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  roundRect(ctx, cx, cy, cw, ch, 22);
  ctx.fill();
  ctx.restore();
  const border = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch);
  border.addColorStop(0, `${colors[0]}72`);
  border.addColorStop(0.45, "rgba(255,255,255,0.18)");
  border.addColorStop(1, `${colors[1]}66`);
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.5;
  roundRect(ctx, cx, cy, cw, ch, 22);
  ctx.stroke();
  await drawModernAvatar(ctx, userInfo, 145, 150, 170, colors);
  if (isBlock) drawBlockedIcon(ctx, 204, 206, 36);
  const divider = ctx.createLinearGradient(265, 70, 265, 230);
  divider.addColorStop(0, "rgba(255,255,255,0)");
  divider.addColorStop(0.5, `${colors[0]}75`);
  divider.addColorStop(1, "rgba(255,255,255,0)");
  ctx.strokeStyle = divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(265, 70);
  ctx.lineTo(265, 230);
  ctx.stroke();

  const tx = 650, maxW = 700;
  const line = (value, size, y, style, shadow) => {
    const f = fitText(ctx, value, maxW, size, "bold");
    ctx.save();
    ctx.fillStyle = style;
    ctx.shadowColor = shadow.color;
    ctx.shadowBlur = shadow.blur;
    ctx.font = `bold ${f.size}px ${getFontCanvas(f.text)}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(f.text, tx, y);
    ctx.restore();
  };
  line(message.title, 40, 70, "#f8fafc", { color: "rgba(0,0,0,0.9)", blur: 10 });
  const nameGradient = ctx.createLinearGradient(tx - 330, 110, tx + 330, 110);
  nameGradient.addColorStop(0, colors[0]);
  nameGradient.addColorStop(0.5, isBlock ? "#ffccd5" : "#99f6e4");
  nameGradient.addColorStop(1, colors[1]);
  line(message.userName, 38, 126, nameGradient, { color: `${colors[0]}88`, blur: 12 });
  line(message.subtitle, 30, 181, isBlock ? "#fecaca" : "#e5e7eb", { color: "rgba(0,0,0,0.75)", blur: 8 });
  line(message.author, 28, 232, isBlock ? "#fca5a5" : "#c7c7c7", { color: "rgba(0,0,0,0.75)", blur: 8 });
  return save(canvas, fileName);
}

const groupTypeText = (t) => (t === 2 ? "Cộng Đồng" : "Nhóm");
const genderText = (g) => (g === 1 ? "Con" : "Thằng");
const stamp = () => `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

export async function createWelcomeImage(userInfo, groupName, groupType, userActionName, isAdmin) {
  const userName = userInfo.name || "";
  const authorText = userActionName === userName ? "Tham Gia Trực Tiếp Hoặc Được Mời" : `Duyệt bởi ${userActionName}`;
  return createModernEventBanner(userInfo, {
    title: `${groupName}`,
    userName: `Chào mừng ${isAdmin ? "Cán Bộ " : ""}${userName}`,
    subtitle: `Đã Tham Gia ${groupTypeText(groupType)}`,
    author: authorText,
  }, `welcome_${stamp()}.png`, "welcome");
}

export async function createGoodbyeImage(userInfo, groupName, groupType, isAdmin) {
  return createModernEventBanner(userInfo, {
    title: `${groupName}`,
    userName: `${isAdmin ? "Cán Bộ " : ""}${userInfo.name || ""}`,
    subtitle: `Vừa Rời Khỏi ${groupTypeText(groupType)}`,
    author: "Hẹn gặp lại vào một ngày khác",
  }, `goodbye_${stamp()}.png`, "goodbye");
}

export async function createBlockImage(userInfo, groupName, groupType, gender, userActionName, isAdmin) {
  return createModernEventBanner(userInfo, {
    title: `${groupName}`,
    userName: isAdmin ? `Cán Bộ ${userInfo.name || ""}` : `${genderText(gender)} Oắt Con ${userInfo.name || ""}`,
    subtitle: `Đã Bị ${userActionName} Chặn Khỏi ${groupTypeText(groupType)}`,
    author: `Blocked by ${userActionName || "Admin"}`,
  }, `blocked_${stamp()}.png`, "block");
}

export async function createKickImage(userInfo, groupName, groupType, gender, userActionName, isAdmin) {
  return createImage(userInfo, {
    title: "Kicked Out Member",
    userName: isAdmin ? `Cán Bộ ${userInfo.name || ""}` : `${genderText(gender)} Oắt Con ${userInfo.name || ""}`,
    subtitle: `Đã Bị ${userActionName} Sút Khỏi ${groupTypeText(groupType)}`,
    author: `${groupName}`,
    executedBy: userActionName ? `Executed by ${userActionName}` : "Executed by",
  }, `kicked_${stamp()}.png`);
}

export async function createUpdateMemberGroupImage(userInfo, groupName, groupType, userActionName, typeUpdate) {
  const add = typeUpdate === "add";
  return createImage(userInfo, {
    title: `${groupName}`,
    userName: `${add ? "Chúc Mừng" : "Rất Tiếc,"} ${userInfo.name || ""}`,
    subtitle: `${add ? "Đã Được Phong Làm Phó" : "Đã Bị Cắt Chức Phó"} ${groupTypeText(groupType)}`,
    author: `Thực hiện bởi Trưởng ${groupTypeText(groupType)} ${userActionName}`,
    executedBy: userActionName ? `Executed by ${userActionName}` : "Executed by",
  }, `${add ? "update_group_add" : "update_group_remove"}_${stamp()}.png`);
}

export async function createBlockSpamImage(userInfo, groupName, groupType, gender, userActionName) {
  return createImage(userInfo, {
    title: "Blocked Out Spam Member",
    userName: `${genderText(gender)} Oắt Con ${userInfo.name || ""}`,
    subtitle: `Do spam đã bị chặn khỏi ${groupTypeText(groupType)}`,
    author: `${groupName}`,
    executedBy: userActionName ? `Executed by ${userActionName}` : "Executed by",
  }, `blocked_spam_${stamp()}.png`);
}

export async function createBlockSpamLinkImage(userInfo, groupName, groupType, gender, userActionName) {
  return createImage(userInfo, {
    title: "Blocked Out Spam Link Member",
    userName: `${genderText(gender)} Oắt Con ${userInfo.name || ""}`,
    subtitle: `Do spam link đã bị chặn khỏi ${groupTypeText(groupType)}`,
    author: `${groupName}`,
    executedBy: userActionName ? `Executed by ${userActionName}` : "Executed by",
  }, `blocked_spam_link_${stamp()}.png`);
}

export async function clearImagePath(filePath) {
  if (filePath) await fs.promises.unlink(filePath).catch(() => {});
}
