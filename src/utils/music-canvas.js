// Music Canvas cards for ^scl / ^soundcloud / ^zingmp3 / ^zingchart:
// 1. createMusicSearchCard: visual 6-track selection list with album thumbnails & badges
// 2. createNowPlayingCard: Spotify-style Now Playing card with blurred cover backdrop & progress bar
// 3. createChartCard: Top 15 BXH Nhạc Việt 2-column leaderboard card
import { createCanvas } from "canvas";
import fs from "node:fs/promises";
import path from "node:path";
import { FONT, GOLD_A, GOLD_B, TEXT, MUTED, roundRect, fit, avatarImage } from "./card-canvas.js";
import { tempDir } from "./io-json.js";
import { randomIDTemp } from "./format-util.js";
import { formatCount, formatDuration } from "../services/soundcloud.js";
import { drawCornerBrackets, drawCyberGrid, drawLuxuryBeams, drawVignette } from "./canvas-fx.js";

async function savePng(canvas, prefix) {
  await fs.mkdir(tempDir, { recursive: true });
  const filePath = path.join(tempDir, `${prefix}_${randomIDTemp()}.png`);
  await fs.writeFile(filePath, canvas.toBuffer("image/png"));
  return filePath;
}

function drawRoundedThumb(ctx, img, x, y, size, radius, fallbackChar = "♪") {
  ctx.save();
  roundRect(ctx, x, y, size, size, radius);
  ctx.clip();
  if (img) {
    const scale = Math.max(size / img.width, size / img.height);
    const sw = img.width * scale;
    const sh = img.height * scale;
    ctx.drawImage(img, x + (size - sw) / 2, y + (size - sh) / 2, sw, sh);
  } else {
    const g = ctx.createLinearGradient(x, y, x + size, y + size);
    g.addColorStop(0, "#3b2714");
    g.addColorStop(1, "#19130f");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = GOLD_A;
    ctx.font = `700 ${Math.round(size * 0.45)}px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(fallbackChar, x + size / 2, y + size / 2 + 2);
  }
  ctx.restore();
  roundRect(ctx, x, y, size, size, radius);
  ctx.strokeStyle = "rgba(246,216,150,0.45)";
  ctx.lineWidth = 2;
  ctx.stroke();
}

/**
 * Shared dark/gold search-result card renderer for SoundCloud & TikTok.
 */
async function renderSearchListCard({
  heading,
  query,
  badgeText,
  items,
  footerText,
  filePrefix,
  rowHeight = 108,
  rowGap = 14,
  fallbackChar = "♪",
}) {
  const W = 1080;
  const PAD = 34;
  const HEAD_H = 128;
  const FOOT_H = 70;
  const H = HEAD_H + items.length * rowHeight + Math.max(0, items.length - 1) * rowGap + FOOT_H + PAD;

  const thumbs = await Promise.all(items.map((it) => avatarImage(it.thumbUrl || "")));

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#16110e");
  bg.addColorStop(1, "#080706");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.5, 0, 20, W * 0.5, 0, W * 0.75);
  glow.addColorStop(0, "rgba(255,119,0,0.26)");
  glow.addColorStop(0.5, "rgba(246,216,150,0.10)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 320);
  drawLuxuryBeams(ctx, W, H, "255,180,80", 14);
  drawCyberGrid(ctx, W, H, 48, "rgba(255,255,255,0.018)");
  drawVignette(ctx, W, H, 0.30);
  roundRect(ctx, 14, 14, W - 28, H - 28, 24);
  ctx.strokeStyle = "rgba(246,216,150,0.22)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  drawCornerBrackets(ctx, 18, 18, W - 36, H - 36, "rgba(246,216,150,0.72)", 18, 2.4);

  // Header
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const accent = ctx.createLinearGradient(0, 30, 0, 74);
  accent.addColorStop(0, "#ffb347");
  accent.addColorStop(1, GOLD_B);
  ctx.fillStyle = accent;
  ctx.font = `700 36px ${FONT}`;
  ctx.fillText(heading, PAD, 64);

  ctx.fillStyle = MUTED;
  ctx.font = `700 20px ${FONT}`;
  ctx.fillText(fit(ctx, `Kết quả tìm kiếm: "${query}"`, W - PAD * 2 - 200), PAD, 98);

  // Count badge on right
  ctx.font = `700 18px ${FONT}`;
  const bw = ctx.measureText(badgeText).width + 32;
  roundRect(ctx, W - PAD - bw, 38, bw, 38, 19);
  ctx.fillStyle = "rgba(255,136,0,0.16)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,160,60,0.65)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#ffc278";
  ctx.textAlign = "center";
  ctx.fillText(badgeText, W - PAD - bw / 2, 63);

  // Separator
  const sep = ctx.createLinearGradient(PAD, 0, W - PAD, 0);
  sep.addColorStop(0, "rgba(255,150,50,0.7)");
  sep.addColorStop(1, "rgba(246,216,150,0)");
  ctx.fillStyle = sep;
  ctx.fillRect(PAD, 114, W - PAD * 2, 2);

  const thumbSize = Math.min(76, rowHeight - 24);
  items.forEach((it, i) => {
    const y = HEAD_H + i * (rowHeight + rowGap);
    roundRect(ctx, PAD, y, W - PAD * 2, rowHeight, 18);
    ctx.fillStyle = "rgba(27,22,18,0.92)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Number circle
    const nx = PAD + 34;
    const ny = y + rowHeight / 2;
    ctx.beginPath();
    ctx.arc(nx, ny, 20, 0, Math.PI * 2);
    ctx.fillStyle = i === 0 ? "rgba(255,140,0,0.28)" : "rgba(246,216,150,0.14)";
    ctx.fill();
    ctx.strokeStyle = i === 0 ? "#ffa534" : GOLD_A;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = TEXT;
    ctx.font = `700 21px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(i + 1), nx, ny + 1);

    // Thumbnail
    const thumbX = PAD + 68;
    const thumbY = y + (rowHeight - thumbSize) / 2;
    drawRoundedThumb(ctx, thumbs[i], thumbX, thumbY, thumbSize, 13, fallbackChar);

    // Duration pill on right
    const durText = it.durationText || "0:15";
    ctx.font = `700 19px ${FONT}`;
    const dw = Math.max(82, ctx.measureText(durText).width + 26);
    const dx = W - PAD - 20 - dw;
    const dy = y + (rowHeight - 34) / 2;
    roundRect(ctx, dx, dy, dw, 34, 17);
    ctx.fillStyle = "rgba(246,216,150,0.12)";
    ctx.fill();
    ctx.strokeStyle = "rgba(246,216,150,0.38)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = GOLD_A;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(durText, dx + dw / 2, dy + 18);

    // Title & subtitle
    const tx = thumbX + thumbSize + 20;
    const tw = dx - tx - 18;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(fit(ctx, it.title, tw), tx, y + Math.round(rowHeight * 0.43));

    ctx.font = `700 18px ${FONT}`;
    ctx.fillStyle = MUTED;
    ctx.fillText(fit(ctx, it.subtitle, tw), tx, y + Math.round(rowHeight * 0.76));
  });

  // Footer instruction banner
  const fy = H - FOOT_H;
  roundRect(ctx, PAD, fy, W - PAD * 2, 46, 14);
  ctx.fillStyle = "rgba(255,140,0,0.11)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,165,60,0.4)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = GOLD_A;
  ctx.font = `700 19px ${FONT}`;
  ctx.fillText(fit(ctx, footerText, W - PAD * 2 - 24), W / 2, fy + 24);

  return savePng(canvas, filePrefix);
}

/**
 * Renders the visual search result list for ^scl <keyword>.
 * @param {{ query: string, tracks: Array<{title:string, artist:string, durationMs:number, plays?:number, artworkUrl?:string}>, prefix?: string }} opts
 * @returns {Promise<string>} PNG path
 */
export async function createMusicSearchCard({ query, tracks, prefix = "^" }) {
  const list = tracks.slice(0, 6);
  return renderSearchListCard({
    heading: "SOUNDCLOUD MUSIC",
    query,
    badgeText: `${list.length} BÀI HÁT`,
    items: list.map((t) => ({
      title: t.title || "SoundCloud",
      subtitle: [t.artist, t.plays ? `${formatCount(t.plays)} lượt nghe` : ""].filter(Boolean).join("  •  "),
      durationText: formatDuration(t.durationMs),
      thumbUrl: (t.artworkUrl || "").replace("-t500x500.", "-t200x200."),
    })),
    footerText: `Nhắn số 1-${list.length} để phát nguyên bài  •  Hoặc ${prefix}soundcloud -p <tên> để phát nhanh`,
    filePrefix: "music_search",
    rowHeight: 108,
    rowGap: 14,
    fallbackChar: "♪",
  });
}

/**
 * Renders the visual 10-video search result list for ^tiktok <keyword>.
 * @param {{ query: string, videos: Array<{title:string, authorName?:string, durationSec?:number, likes?:number, viewsText?:string, cover?:string}>, prefix?: string }} opts
 * @returns {Promise<string>} PNG path
 */
export async function createTikTokSearchCard({ query, videos, prefix = "^", heading = "TIKTOK VIDEO SEARCH" }) {
  const list = videos.slice(0, 20);
  const compact = list.length > 10;
  return renderSearchListCard({
    heading,
    query,
    badgeText: `${list.length} VIDEO`,
    items: list.map((v) => {
      const sec = Math.max(1, Number(v.durationSec || 15));
      const durationText = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
      const statText = v.likes
        ? `${formatCount(v.likes)} tim`
        : (v.viewsText || "");
      return {
        title: (v.title || "Video TikTok").replace(/\s+/g, " ").trim(),
        subtitle: [v.authorName ? `@${v.authorName.replace(/^@/, "")}` : "", statText].filter(Boolean).join("  •  "),
        durationText,
        thumbUrl: v.cover || "",
      };
    }),
    footerText: `Nhắn số 1-${list.length} (vd: 1 hoặc 1 3 2 5) để tải & gửi video theo thứ tự`,
    filePrefix: "tiktok_search",
    rowHeight: compact ? 74 : 92,
    rowGap: compact ? 8 : 12,
    fallbackChar: "▶",
  });
}

/**
 * Renders a sleek Spotify/Apple-Music style Now-Playing card PNG.
 * @param {{ track: { title:string, artist:string, durationMs:number, plays?:number, likes?:number, artworkUrl?:string }, provider?: string }} opts
 * @returns {Promise<string>} PNG path
 */
export async function createNowPlayingCard({ track, provider = "SOUNDCLOUD" }) {
  const W = 1040;
  const H = 370;
  const PAD = 38;
  const ART = 250;

  const artImg = await avatarImage(track.artworkUrl || "");

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Background: blurred album art if available, else warm dark gradient
  if (artImg) {
    const k = 1 / 10;
    const small = createCanvas(Math.ceil(W * k), Math.ceil(H * k));
    const sc = small.getContext("2d");
    const scale = Math.max(small.width / artImg.width, small.height / artImg.height);
    const sw = artImg.width * scale;
    const sh = artImg.height * scale;
    sc.drawImage(artImg, (small.width - sw) / 2, (small.height - sh) / 2, sw, sh);
    ctx.drawImage(small, 0, 0, W, H);
    const overlay = ctx.createLinearGradient(0, 0, W, H);
    overlay.addColorStop(0, "rgba(14,11,9,0.78)");
    overlay.addColorStop(0.6, "rgba(10,8,7,0.88)");
    overlay.addColorStop(1, "rgba(6,5,4,0.94)");
    ctx.fillStyle = overlay;
    ctx.fillRect(0, 0, W, H);
  } else {
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#1d140d");
    bg.addColorStop(1, "#090706");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
  }

  // Subtle luxury beams + double gold frame border + corner brackets
  drawLuxuryBeams(ctx, W, H, "255,180,80", 10);
  drawVignette(ctx, W, H, 0.28);
  roundRect(ctx, 14, 14, W - 28, H - 28, 28);
  ctx.strokeStyle = "rgba(246,216,150,0.38)";
  ctx.lineWidth = 2;
  ctx.stroke();
  drawCornerBrackets(ctx, 20, 20, W - 40, H - 40, "rgba(246,216,150,0.72)", 16, 2.2);

  // Album artwork on left with drop shadow
  const ax = PAD + 6;
  const ay = (H - ART) / 2;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.65)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, ax, ay, ART, ART, 24);
  ctx.fillStyle = "#120e0b";
  ctx.fill();
  ctx.restore();
  drawRoundedThumb(ctx, artImg, ax, ay, ART, 24, "♪");

  // Right content area
  const tx = ax + ART + 38;
  const tw = W - tx - PAD - 8;

  // Provider pill + equalizer bars
  const pillText = `NOW PLAYING  •  ${provider.toUpperCase()}`;
  ctx.font = `700 16px ${FONT}`;
  const pw = ctx.measureText(pillText).width + 32;
  roundRect(ctx, tx, ay + 6, pw, 32, 16);
  ctx.fillStyle = "rgba(255,140,0,0.18)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,165,60,0.65)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffc478";
  ctx.fillText(pillText, tx + 16, ay + 23);

  // Decorative equalizer bars on far right
  const eqHeights = [14, 26, 18, 30, 12];
  eqHeights.forEach((eh, idx) => {
    const ex = W - PAD - 12 - (eqHeights.length - idx) * 10;
    const ey = ay + 36 - eh;
    roundRect(ctx, ex, ey, 6, eh, 3);
    ctx.fillStyle = idx % 2 === 0 ? "#ffa534" : GOLD_A;
    ctx.fill();
  });

  // Song title (up to 2 wrapped lines)
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 36px ${FONT}`;
  ctx.fillStyle = TEXT;
  const words = String(track.title || "Không rõ").split(/\s+/);
  let line1 = "";
  let line2 = "";
  for (const w of words) {
    const test = line1 ? `${line1} ${w}` : w;
    if (!line2 && ctx.measureText(test).width <= tw) line1 = test;
    else line2 = line2 ? `${line2} ${w}` : w;
  }
  ctx.fillText(fit(ctx, line1, tw), tx, ay + 96);
  if (line2) {
    ctx.fillText(fit(ctx, line2, tw), tx, ay + 140);
  }

  // Artist name
  const artistY = line2 ? ay + 178 : ay + 144;
  ctx.font = `700 24px ${FONT}`;
  ctx.fillStyle = GOLD_A;
  ctx.fillText(fit(ctx, track.artist || "SoundCloud", tw), tx, artistY);

  // Stats pills (plays / likes)
  const statY = artistY + 14;
  const stats = [
    ...(track.plays ? [`▶ ${formatCount(track.plays)} nghe`] : []),
    ...(track.likes ? [`♥ ${formatCount(track.likes)} thích`] : []),
  ];
  let sx = tx;
  ctx.font = `700 17px ${FONT}`;
  for (const s of stats) {
    const sw = ctx.measureText(s).width + 24;
    roundRect(ctx, sx, statY, sw, 30, 15);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fill();
    ctx.fillStyle = MUTED;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(s, sx + sw / 2, statY + 16);
    sx += sw + 12;
  }

  // Progress bar near bottom of artwork
  const barY = ay + ART - 24;
  const barW = tw;
  roundRect(ctx, tx, barY, barW, 8, 4);
  ctx.fillStyle = "rgba(255,255,255,0.14)";
  ctx.fill();

  const progGrad = ctx.createLinearGradient(tx, 0, tx + barW * 0.35, 0);
  progGrad.addColorStop(0, "#ff8c00");
  progGrad.addColorStop(1, GOLD_A);
  roundRect(ctx, tx, barY, barW * 0.35, 8, 4);
  ctx.fillStyle = progGrad;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(tx + barW * 0.35, barY + 4, 8, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();

  ctx.textBaseline = "alphabetic";
  ctx.font = `700 17px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.textAlign = "left";
  ctx.fillText("0:00", tx, barY + 28);
  ctx.textAlign = "right";
  ctx.fillText(formatDuration(track.durationMs), tx + barW, barY + 28);

  return savePng(canvas, "music_playing");
}

/**
 * Renders the Top 15 BXH Nhạc Việt chart card PNG.
 * @param {{ title: string, items: { name: string, artist: string }[], prefix?: string }} opts
 * @returns {Promise<string>} PNG path
 */
export async function createChartCard({ title, items, prefix = "^" }) {
  const W = 1140;
  const PAD = 34;
  const HEAD_H = 116;
  const GAP = 16;
  const ROW_H = 74;
  const ROW_GAP = 12;
  const FOOT_H = 66;
  const list = items.slice(0, 15);
  const perCol = Math.ceil(list.length / 2);
  const colW = (W - PAD * 2 - GAP) / 2;
  const H = HEAD_H + perCol * ROW_H + Math.max(0, perCol - 1) * ROW_GAP + FOOT_H + PAD;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#16110e");
  bg.addColorStop(1, "#070605");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W / 2, 0, 20, W / 2, 0, W * 0.65);
  glow.addColorStop(0, "rgba(246,216,150,0.26)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, 260);
  drawLuxuryBeams(ctx, W, H, "253,224,141", 14);
  drawCyberGrid(ctx, W, H, 48, "rgba(255,255,255,0.018)");
  drawVignette(ctx, W, H, 0.30);
  roundRect(ctx, 14, 14, W - 28, H - 28, 24);
  ctx.strokeStyle = "rgba(246,216,150,0.22)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  drawCornerBrackets(ctx, 18, 18, W - 36, H - 36, "rgba(246,216,150,0.72)", 18, 2.4);

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const tg = ctx.createLinearGradient(0, 26, 0, 72);
  tg.addColorStop(0, GOLD_A);
  tg.addColorStop(1, GOLD_B);
  ctx.fillStyle = tg;
  ctx.font = `700 38px ${FONT}`;
  ctx.fillText(fit(ctx, title, W - PAD * 2), W / 2, 62);

  ctx.fillStyle = MUTED;
  ctx.font = `700 18px ${FONT}`;
  ctx.fillText(
    `Cập nhật ${new Date().toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`,
    W / 2,
    92,
  );

  const rankColors = ["#facc15", "#e2e8f0", "#fb923c"];
  list.forEach((item, i) => {
    const col = Math.floor(i / perCol);
    const row = i % perCol;
    const x = PAD + col * (colW + GAP);
    const y = HEAD_H + row * (ROW_H + ROW_GAP);

    roundRect(ctx, x, y, colW, ROW_H, 16);
    ctx.fillStyle = i < 3 ? "rgba(42,31,20,0.92)" : "rgba(25,21,18,0.9)";
    ctx.fill();
    ctx.strokeStyle = i < 3 ? "rgba(246,216,150,0.45)" : "rgba(255,255,255,0.07)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const cx = x + 32;
    const cy = y + ROW_H / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 19, 0, Math.PI * 2);
    ctx.fillStyle = i < 3 ? `${rankColors[i]}28` : "rgba(255,255,255,0.07)";
    ctx.fill();
    ctx.strokeStyle = i < 3 ? rankColors[i] : "rgba(255,255,255,0.2)";
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = i < 3 ? rankColors[i] : TEXT;
    ctx.font = `700 19px ${FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(i + 1), cx, cy + 1);

    const tx = x + 64;
    const tw = colW - 80;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 22px ${FONT}`;
    ctx.fillStyle = TEXT;
    ctx.fillText(fit(ctx, item.name, tw), tx, y + 34);
    ctx.font = `700 17px ${FONT}`;
    ctx.fillStyle = MUTED;
    ctx.fillText(fit(ctx, item.artist, tw), tx, y + 60);
  });

  const fy = H - FOOT_H;
  roundRect(ctx, PAD, fy, W - PAD * 2, 44, 14);
  ctx.fillStyle = "rgba(246,216,150,0.09)";
  ctx.fill();
  ctx.strokeStyle = "rgba(246,216,150,0.3)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = GOLD_A;
  ctx.font = `700 18px ${FONT}`;
  ctx.fillText(`Gõ ${prefix}soundcloud <tên bài hát> để nghe nguyên bài trên Zalo!`, W / 2, fy + 23);

  return savePng(canvas, "music_chart");
}
