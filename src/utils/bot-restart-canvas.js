// Sleek visual Canvas cards for `^bot rs` (restarting & restart complete).
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createCanvas, registerFont } from "canvas";
import { tempDir } from "./io-json.js";
import { randomIDTemp } from "./format-util.js";
import { formatDurationVN, platformLabel, currentRamMB } from "./system-info.js";
import { drawCornerBrackets, drawCyberGrid, drawLuxuryBeams, drawVignette } from "./canvas-fx.js";

export { formatDurationVN, platformLabel, currentRamMB };

const fontFile = (name) => fileURLToPath(new URL(`../../assets/fonts/${name}`, import.meta.url));
try { registerFont(fontFile("BeVietnamPro-Bold.ttf"), { family: "BotRsUI", weight: "700" }); } catch {}
try { registerFont(fontFile("jetbrains-mono.extrabold-extbd.ttf"), { family: "BotRsMono", weight: "800" }); } catch {}
try { registerFont(fontFile("NotoSans-Bold.ttf"), { family: "BotRsFallback", weight: "700" }); } catch {}

const FONT_UI = "BotRsUI, BotRsFallback, Arial";
const FONT_MONO = "BotRsMono, BotRsFallback, Arial";

const GOLD_A = "#fde08d";
const GOLD_B = "#c88a2b";
const TEXT = "#f8fafc";
const MUTED = "#94a3b8";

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

function drawBase(c, W, H, topCol, botCol, glowCol) {
  const bg = c.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, topCol);
  bg.addColorStop(1, botCol);
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);

  const glow = c.createRadialGradient(W * 0.2, 0, 10, W * 0.2, 0, W * 0.72);
  glow.addColorStop(0, glowCol);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = glow;
  c.fillRect(0, 0, W, H);

  drawLuxuryBeams(c, W, H, "253,224,141", 12);
  drawCyberGrid(c, W, H, 44, "rgba(255,255,255,0.024)");
  drawVignette(c, W, H, 0.30);

  roundRect(c, 14, 14, W - 28, H - 28, 24);
  c.strokeStyle = "rgba(255,255,255,0.14)";
  c.lineWidth = 2;
  c.stroke();
  roundRect(c, 20, 20, W - 40, H - 40, 20);
  c.strokeStyle = "rgba(253,224,141,0.22)";
  c.lineWidth = 1.2;
  c.stroke();
  drawCornerBrackets(c, 22, 22, W - 44, H - 44, "rgba(253,224,141,0.68)", 17, 2.3);
}

function drawRebootIcon(c, cx, cy, r, accent) {
  c.save();
  c.shadowColor = accent;
  c.shadowBlur = 18;
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fillStyle = `${accent}1f`;
  c.fill();
  c.strokeStyle = `${accent}88`;
  c.lineWidth = 2.5;
  c.stroke();
  c.restore();

  // Two curved arrows
  c.save();
  c.strokeStyle = accent;
  c.lineWidth = 5;
  c.lineCap = "round";
  const ar = r * 0.52;
  c.beginPath();
  c.arc(cx, cy, ar, -Math.PI * 0.8, Math.PI * 0.15);
  c.stroke();
  c.beginPath();
  c.arc(cx, cy, ar, Math.PI * 0.2, Math.PI * 1.15);
  c.stroke();

  // Arrowheads
  c.fillStyle = accent;
  const head = (ang) => {
    const ax = cx + Math.cos(ang) * ar;
    const ay = cy + Math.sin(ang) * ar;
    c.beginPath();
    c.arc(ax, ay, 5.5, 0, Math.PI * 2);
    c.fill();
  };
  head(Math.PI * 0.15);
  head(Math.PI * 1.15);
  c.restore();
}

function drawCheckIcon(c, cx, cy, r, accent) {
  c.save();
  c.shadowColor = accent;
  c.shadowBlur = 20;
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fillStyle = `${accent}22`;
  c.fill();
  c.strokeStyle = accent;
  c.lineWidth = 3;
  c.stroke();
  c.restore();

  c.save();
  c.strokeStyle = accent;
  c.lineWidth = 6.5;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  c.moveTo(cx - r * 0.36, cy + r * 0.02);
  c.lineTo(cx - r * 0.08, cy + r * 0.30);
  c.lineTo(cx + r * 0.40, cy - r * 0.26);
  c.stroke();
  c.restore();
}

function drawStatTile(c, x, y, w, h, label, value, accent) {
  roundRect(c, x, y, w, h, 16);
  c.fillStyle = "rgba(18, 22, 32, 0.88)";
  c.fill();
  c.strokeStyle = `${accent}48`;
  c.lineWidth = 1.6;
  c.stroke();

  c.fillStyle = accent;
  c.fillRect(x + 18, y + 12, 34, 3);

  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = MUTED;
  c.font = `700 13px ${FONT_UI}`;
  c.fillText(fit(c, label, w - 32), x + 18, y + 36);

  c.fillStyle = TEXT;
  c.font = `800 22px ${FONT_MONO}`;
  c.fillText(fit(c, value, w - 32), x + 18, y + 70);
}

async function savePng(canvas, tag) {
  await fs.mkdir(tempDir, { recursive: true });
  const out = path.join(tempDir, `${tag}_${randomIDTemp()}.png`);
  await fs.writeFile(out, canvas.toBuffer("image/png"));
  return out;
}

/**
 * Renders the "Restarting Bot..." card shown immediately upon `^bot rs`.
 */
export async function renderRestartingCard({
  botName = "ZALO BOT",
  requestedBy = "Admin",
  reason = "",
  uptimeStr = "0s",
  ramMB = 0,
  botCount = 1,
  cleanedTemp = 0,
  platform = platformLabel(),
}) {
  const W = 880, H = 410;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const accent = "#f59e0b";
  drawBase(c, W, H, "#1c150f", "#090a10", "rgba(245, 158, 11, 0.26)");

  drawRebootIcon(c, 92, 96, 44, accent);

  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  const g = c.createLinearGradient(0, 56, 0, 96);
  g.addColorStop(0, GOLD_A);
  g.addColorStop(1, accent);
  c.fillStyle = g;
  c.font = `700 32px ${FONT_UI}`;
  c.fillText("ĐANG KHỞI ĐỘNG LẠI HỆ THỐNG", 156, 86);

  c.fillStyle = MUTED;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText(fit(c, `${botName}  •  Yêu cầu bởi: ${requestedBy}  •  ${platform}`, W - 196), 156, 118);

  // Reason / Status bar
  roundRect(c, 42, 154, W - 84, 52, 14);
  c.fillStyle = "rgba(245, 158, 11, 0.12)";
  c.fill();
  c.strokeStyle = "rgba(245, 158, 11, 0.45)";
  c.lineWidth = 1.5;
  c.stroke();

  c.textAlign = "left";
  c.textBaseline = "middle";
  c.fillStyle = GOLD_A;
  c.font = `700 17px ${FONT_UI}`;
  const statusLine = reason
    ? `Lý do: ${reason}  •  Đang lưu dữ liệu & ngắt kết nối an toàn...`
    : "Đang hoàn tất tác vụ, lưu database MySQL & khởi chạy phiên mới...";
  c.fillText(fit(c, statusLine, W - 124), 64, 181);

  // 4 Stat Tiles
  const tw = (W - 84 - 36) / 4;
  const tiles = [
    { label: "UPTIME PHIÊN CŨ", value: uptimeStr, accent: "#38bdf8" },
    { label: "RAM TRƯỚC KHI RS", value: `${ramMB} MB`, accent: "#f59e0b" },
    { label: "BOT ĐANG CHẠY", value: `${botCount} BOT`, accent: "#a78bfa" },
    { label: "DỌN FILE TẠM", value: `${cleanedTemp} FILE`, accent: "#34d399" },
  ];
  tiles.forEach((t, i) => drawStatTile(c, 42 + i * (tw + 12), 226, tw, 92, t.label, t.value, t.accent));

  // Footer
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = MUTED;
  c.font = `700 16px ${FONT_UI}`;
  const nowStr = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
  c.fillText(`Node ${process.version}  •  Bắt đầu khởi động lại lúc ${nowStr}  •  Vui lòng chờ vài giây...`, W / 2, H - 36);

  return savePng(canvas, "bot_rs_start");
}

/**
 * Renders the "Restart Complete — System Online" card sent automatically after boot.
 */
export async function renderRestartDoneCard({
  botName = "ZALO BOT",
  requestedBy = "Admin",
  reason = "",
  elapsedSec = "3.5",
  ramBeforeMB = 0,
  ramAfterMB = 0,
  commandCount = 164,
  botCount = 1,
  prefix = "^",
  platform = platformLabel(),
}) {
  const W = 900, H = 456;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const emerald = "#2ecc71";
  drawBase(c, W, H, "#0e1f18", "#070b0d", "rgba(46, 204, 113, 0.28)");

  drawCheckIcon(c, 92, 96, 44, emerald);

  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  const g = c.createLinearGradient(0, 56, 0, 96);
  g.addColorStop(0, "#86efac");
  g.addColorStop(1, emerald);
  c.fillStyle = g;
  c.font = `700 32px ${FONT_UI}`;
  c.fillText("KHỞI ĐỘNG LẠI HOÀN TẤT!", 156, 86);

  c.fillStyle = MUTED;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText(fit(c, `${botName}  •  Hệ thống đã ONLINE trở lại  •  Prefix: ${prefix}`, W - 196), 156, 118);

  // Speed pill on top-right
  roundRect(c, W - 210, 54, 168, 44, 22);
  c.fillStyle = "rgba(46, 204, 113, 0.16)";
  c.fill();
  c.strokeStyle = emerald;
  c.lineWidth = 2;
  c.stroke();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = "#86efac";
  c.font = `800 20px ${FONT_MONO}`;
  c.fillText(`${elapsedSec} GIÂY`, W - 126, 77);

  // Service health badges row
  const services = [
    { name: "MYSQL / DB", state: "KẾT NỐI OK", col: "#2ecc71" },
    { name: "ZALO SOCKET", state: "ONLINE", col: "#38bdf8" },
    { name: "BỘ LỆNH", state: `${commandCount} LỆNH`, col: GOLD_A },
    { name: "MÔI TRƯỜNG", state: platform.split(" ")[0].toUpperCase(), col: "#a78bfa" },
  ];
  const sw = (W - 84 - 36) / 4;
  services.forEach((s, i) => {
    const sx = 42 + i * (sw + 12), sy = 152;
    roundRect(c, sx, sy, sw, 64, 14);
    c.fillStyle = `${s.col}14`;
    c.fill();
    c.strokeStyle = `${s.col}55`;
    c.lineWidth = 1.5;
    c.stroke();
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillStyle = MUTED;
    c.font = `700 12px ${FONT_UI}`;
    c.fillText(s.name, sx + sw / 2, sy + 24);
    c.fillStyle = s.col;
    c.font = `800 17px ${FONT_MONO}`;
    c.fillText(fit(c, s.state, sw - 16), sx + sw / 2, sy + 50);
  });

  // 4 Stat Tiles
  const ramText = ramBeforeMB > 0 ? `${ramBeforeMB} -> ${ramAfterMB}MB` : `${ramAfterMB} MB`;
  const tiles = [
    { label: "THỜI GIAN RS", value: `${elapsedSec} giây`, accent: "#2ecc71" },
    { label: "BỘ NHỚ RAM", value: ramText, accent: "#38bdf8" },
    { label: "BOT HOẠT ĐỘNG", value: `${botCount} ONLINE`, accent: "#a78bfa" },
    { label: "NGƯỜI THỰC HIỆN", value: requestedBy, accent: GOLD_A },
  ];
  tiles.forEach((t, i) => drawStatTile(c, 42 + i * (sw + 12), 236, sw, 94, t.label, t.value, t.accent));

  // Reason / Info footer bar
  roundRect(c, 42, 352, W - 84, 52, 14);
  c.fillStyle = "rgba(255,255,255,0.05)";
  c.fill();
  c.strokeStyle = "rgba(255,255,255,0.10)";
  c.lineWidth = 1.2;
  c.stroke();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = GOLD_A;
  c.font = `700 16px ${FONT_UI}`;
  const nowStr = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
  const foot = reason
    ? `Lý do: ${reason}  •  Online lúc ${nowStr}  •  Node ${process.version}`
    : `Online trở lại lúc ${nowStr}  •  Node ${process.version}  •  ${platform}`;
  c.fillText(fit(c, foot, W - 116), W / 2, 379);

  return savePng(canvas, "bot_rs_done");
}
