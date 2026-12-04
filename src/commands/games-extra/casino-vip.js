// VIP Casino Pack: Nổ Hũ (Slot 3x3 Progressive Jackpot), Roulette, Xóc Đĩa, Crash Tên Lửa, Dò Mìn (Mines 5x5)
import {
  changeCoins,
  fmtCoins,
  loadGlobal,
  nameOf,
  norm,
  pick,
  rand,
  resolveBet,
  saveGlobal,
  sessionStore,
  vnd,
  weightedPick,
} from "./common.js";
import {
  createCanvas,
  drawBackdrop,
  drawFooter,
  drawHeader,
  drawPanel,
  drawPill,
  drawProgressBar,
  drawStat,
  fit,
  FONT_MONO,
  FONT_UI,
  PALETTE,
  roundRect,
  saveCanvas,
  sendGameCanvas,
  sendGameVideo,
} from "../../utils/game-canvas-extra.js";
import {
  clamp01,
  drawBurstRays,
  drawCameraShake,
  drawConfetti,
  drawImpactSparks,
  drawShockwave,
  easeOutCubic,
  hash01,
} from "../../utils/game-video-scenes.js";
import { buildSfxWav } from "../../utils/game-video-sfx.js";

// =====================================================================
// 1. NỔ HŨ JACKPOT (Slot 3x3 + 5 Paylines + Global Progressive Jackpot)
// =====================================================================
const SLOT_SYMBOLS = [
  { id: "777", label: "777", name: "Siêu 777", w: 2, mult: 20, color: "#fbbf24" },
  { id: "KC", label: "KC", name: "Kim Cương", w: 3, mult: 6, color: "#38bdf8" },
  { id: "VG", label: "VG", name: "Thỏi Vàng", w: 5, mult: 3.5, color: "#f59e0b" },
  { id: "CH", label: "CH", name: "Chuông Vàng", w: 6, mult: 2.5, color: "#a78bfa" },
  { id: "DA", label: "DA", name: "Anh Đào", w: 8, mult: 1.6, color: "#fb7185" },
  { id: "BL", label: "BL", name: "Cỏ 4 Lá", w: 8, mult: 1.4, color: "#34d399" },
];
const PAYLINES = [
  [[0, 0], [0, 1], [0, 2]],
  [[1, 0], [1, 1], [1, 2]],
  [[2, 0], [2, 1], [2, 2]],
  [[0, 0], [1, 1], [2, 2]],
  [[2, 0], [1, 1], [0, 2]],
];
const JACKPOT_BASE = 150_000;

function drawSlotIcon(c, sym, cx, cy, r) {
  c.save();
  if (sym.id === "777") {
    c.fillStyle = "#fde08d";
    c.font = `900 ${Math.round(r * 0.92)}px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("777", cx, cy + 2);
  } else if (sym.id === "KC") {
    c.fillStyle = "#38bdf8";
    c.beginPath();
    c.moveTo(cx - r * 0.55, cy - r * 0.25);
    c.lineTo(cx - r * 0.28, cy - r * 0.62);
    c.lineTo(cx + r * 0.28, cy - r * 0.62);
    c.lineTo(cx + r * 0.55, cy - r * 0.25);
    c.lineTo(cx, cy + r * 0.65);
    c.closePath();
    c.fill();
    c.strokeStyle = "#e0f2fe";
    c.lineWidth = 2;
    c.stroke();
  } else if (sym.id === "VG") {
    roundRect(c, cx - r * 0.6, cy - r * 0.35, r * 1.2, r * 0.7, 10);
    const g = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g.addColorStop(0, "#fef08a");
    g.addColorStop(1, "#d97706");
    c.fillStyle = g;
    c.fill();
  } else if (sym.id === "CH") {
    c.fillStyle = "#c4b5fd";
    c.beginPath();
    c.arc(cx, cy - r * 0.08, r * 0.45, Math.PI, 0);
    c.lineTo(cx + r * 0.55, cy + r * 0.38);
    c.lineTo(cx - r * 0.55, cy + r * 0.38);
    c.closePath();
    c.fill();
    c.beginPath();
    c.arc(cx, cy + r * 0.48, r * 0.14, 0, Math.PI * 2);
    c.fillStyle = "#fbbf24";
    c.fill();
  } else if (sym.id === "DA") {
    c.fillStyle = "#fb7185";
    c.beginPath();
    c.arc(cx - r * 0.26, cy + r * 0.2, r * 0.26, 0, Math.PI * 2);
    c.arc(cx + r * 0.26, cy + r * 0.24, r * 0.26, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "#4ade80";
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(cx - r * 0.22, cy - r * 0.02);
    c.quadraticCurveTo(cx, cy - r * 0.65, cx + r * 0.08, cy - r * 0.55);
    c.lineTo(cx + r * 0.25, cy - r * 0.02);
    c.stroke();
  } else {
    c.fillStyle = "#34d399";
    const lr = r * 0.26;
    [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy]) => {
      c.beginPath();
      c.arc(cx + dx * lr * 0.9, cy + dy * lr * 0.9, lr, 0, Math.PI * 2);
      c.fill();
    });
  }
  c.restore();
}

export async function renderNoHuCard({ userName, grid, bet, winLines, payout, jackpot, hitJackpot, balance }) {
  const W = 940, H = 640;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, hitJackpot ? "#2e1a05" : "#1c1124", "#08070d", hitJackpot ? "rgba(251,191,36,0.35)" : "rgba(167,139,250,0.22)");
  drawHeader(c, W, "NỔ HŨ HOÀNG GIA VIP", `Người chơi: ${userName} • 5 Dòng Thắng + Hũ Tích Lũy`, hitJackpot ? "NỔ HŨ JACKPOT!" : "SLOT 3x3 VIP", hitJackpot ? PALETTE.goldA : PALETTE.violet);

  // Progressive Jackpot banner
  drawPanel(c, 40, 126, W - 80, 68, PALETTE.goldA, "rgba(251,191,36,0.10)");
  c.textAlign = "left";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText("QUỸ NỔ HŨ TOÀN SERVER (777)", 64, 166);
  c.textAlign = "right";
  c.font = `800 28px ${FONT_MONO}`;
  c.fillText(`${vnd(jackpot)} VNĐ`, W - 64, 169);

  // 3x3 Reel Grid
  const gx = 70, gy = 214, cellW = 160, cellH = 104, gap = 14;
  drawPanel(c, gx - 18, gy - 14, cellW * 3 + gap * 2 + 36, cellH * 3 + gap * 2 + 28, PALETTE.goldB, "rgba(12,13,20,0.95)");
  const hitSet = new Set(winLines.flatMap((l) => l.cells.map(([r, col]) => `${r},${col}`)));
  for (let r = 0; r < 3; r++) {
    for (let col = 0; col < 3; col++) {
      const sym = grid[r][col];
      const cx = gx + col * (cellW + gap);
      const cy = gy + r * (cellH + gap);
      const lit = hitSet.has(`${r},${col}`);
      roundRect(c, cx, cy, cellW, cellH, 16);
      c.fillStyle = lit ? `${sym.color}28` : "rgba(255,255,255,0.04)";
      c.fill();
      c.strokeStyle = lit ? sym.color : "rgba(255,255,255,0.12)";
      c.lineWidth = lit ? 3 : 1.5;
      c.stroke();
      drawSlotIcon(c, sym, cx + cellW / 2, cy + cellH / 2 - 8, 36);
      c.fillStyle = lit ? sym.color : PALETTE.muted;
      c.font = `700 12px ${FONT_UI}`;
      c.textAlign = "center";
      c.fillText(sym.name, cx + cellW / 2, cy + cellH - 10);
    }
  }

  // Right side summary stats
  const rx = 610, rw = 290;
  const delta = payout - bet;
  drawStat(c, rx, gy, rw, 102, "TIỀN CƯỢC", `${vnd(bet)} VNĐ`, PALETTE.cyan);
  drawStat(c, rx, gy + 116, rw, 102, delta >= 0 ? "TIỀN THẮNG" : "BIẾN ĐỘNG", `${delta >= 0 ? "+" : "-"}${vnd(Math.abs(delta))} VNĐ`, delta > 0 ? PALETTE.emerald : PALETTE.crimson);
  drawStat(c, rx, gy + 232, rw, 102, "SỐ DƯ HIỆN TẠI", `${vnd(balance)} VNĐ`, PALETTE.goldA);

  const fText = hitJackpot
    ? `CHÚC MỪNG NỔ HŨ 777! NHẬN NGAY +${vnd(payout)} VNĐ!`
    : winLines.length
      ? `Trúng ${winLines.length} dòng: ${winLines.map((w) => `${w.sym.name} x${w.mult}`).join(" | ")}`
      : "Chưa trúng dòng nào — Chúc bạn may mắn ở vòng quay tiếp theo!";
  drawFooter(c, W, H, fText, delta > 0 ? PALETTE.emerald : PALETTE.goldA);
  return saveCanvas(canvas, "nohu");
}

function drawNoHuVideoFrame(c, f, total, W, H, { userName, grid, bet, winLines, payout, jackpot, hitJackpot, balance }) {
  const stopFrames = [14, 24, 34];
  const settled = f >= 34;
  const delta = payout - bet;
  const won = delta >= 0;

  c.save();
  if (hitJackpot && settled && f < 46) {
    drawCameraShake(c, f, (1 - (f - 34) / 12) * 8);
  } else if (stopFrames.includes(f)) {
    drawCameraShake(c, f, 2.5);
  }

  drawBackdrop(c, W, H, hitJackpot && settled ? "#2e1a05" : "#1c1124", "#08070d", hitJackpot && settled ? "rgba(251,191,36,0.42)" : "rgba(167,139,250,0.22)");
  if (settled && won) {
    drawBurstRays(c, 200, 224, f, hitJackpot ? 240 : 180, hitJackpot ? PALETTE.goldA : PALETTE.emerald, hitJackpot ? 16 : 12);
  }
  drawHeader(c, W, "NỔ HŨ HOÀNG GIA VIP", `${userName} • Cược ${vnd(bet)} VNĐ`, settled ? (hitJackpot ? "JACKPOT!" : payout > 0 ? "THẮNG LỚN!" : "CHƯA TRÚNG") : "ĐANG QUAY...", settled ? (payout > 0 ? PALETTE.goldA : PALETTE.crimson) : PALETTE.violet);

  const gx = 32, gy = 114, cellW = 100, cellH = 66, gap = 10;
  const boardW = cellW * 3 + gap * 2;
  const boardH = cellH * 3 + gap * 2;
  drawPanel(c, gx - 12, gy - 10, boardW + 24, boardH + 20, PALETTE.goldB, "rgba(12,13,20,0.95)");

  // Animated slot lever on right edge of cabinet
  const lx = gx + boardW + 18;
  const pullP = f < 7 ? Math.sin((f / 6) * Math.PI) : 0;
  const armY = gy + 44 + pullP * 92;
  c.strokeStyle = "#cbd5e1";
  c.lineWidth = 6;
  c.beginPath();
  c.moveTo(lx - 4, gy + 100);
  c.lineTo(lx + 10, armY);
  c.stroke();
  c.beginPath();
  c.arc(lx + 10, armY, 9, 0, Math.PI * 2);
  c.fillStyle = pullP > 0.2 ? PALETTE.goldA : PALETTE.crimson;
  c.fill();
  c.strokeStyle = "#fff";
  c.lineWidth = 2;
  c.stroke();

  const hitSet = new Set(winLines.flatMap((l) => l.cells.map(([r, col]) => `${r},${col}`)));

  for (let col = 0; col < 3; col++) {
    const sf = stopFrames[col];
    const spinning = f < sf;
    const bounceY = !spinning && f < sf + 4 ? Math.sin(((f - sf) / 4) * Math.PI) * 5 : 0;
    for (let r = 0; r < 3; r++) {
      const sym = spinning
        ? SLOT_SYMBOLS[(f * 2 + r + col * 3) % SLOT_SYMBOLS.length]
        : grid[r][col];
      const cx = gx + col * (cellW + gap);
      const cy = gy + r * (cellH + gap) + bounceY;
      const lit = settled && hitSet.has(`${r},${col}`) && (f % 4 < 3);
      roundRect(c, cx, cy, cellW, cellH, 12);
      c.fillStyle = lit ? `${sym.color}38` : "rgba(255,255,255,0.04)";
      c.fill();
      c.strokeStyle = lit ? sym.color : spinning ? "rgba(167,139,250,0.45)" : "rgba(255,255,255,0.16)";
      c.lineWidth = lit ? 3 : 1.5;
      c.stroke();
      drawSlotIcon(c, sym, cx + cellW / 2, cy + cellH / 2 - 4, 24);
      if (spinning) {
        c.fillStyle = "rgba(255,255,255,0.08)";
        c.fillRect(cx + 6, cy + cellH * 0.45, cellW - 12, 4);
      }
    }
    if (f >= sf && f < sf + 6) {
      drawShockwave(c, gx + col * (cellW + gap) + cellW / 2, gy + boardH / 2, (f - sf) / 6, 48, PALETTE.goldA, 3);
    }
  }

  // Winning payline lasers
  if (settled && winLines.length > 0) {
    const lineT = clamp01((f - 34) / 5);
    winLines.forEach((wl) => {
      if (wl.cells.length < 2) return;
      c.save();
      c.strokeStyle = hitJackpot ? PALETTE.goldA : wl.sym.color;
      c.lineWidth = 4;
      c.globalAlpha = 0.78 * lineT;
      c.beginPath();
      wl.cells.forEach(([r, col], idx) => {
        const px = gx + col * (cellW + gap) + cellW / 2;
        const py = gy + r * (cellH + gap) + cellH / 2;
        if (idx === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      });
      c.stroke();
      c.restore();
    });
    if (f >= 35 && f < 45) {
      drawImpactSparks(c, gx + boardW / 2, gy + boardH / 2, (f - 35) / 10, PALETTE.goldA, 16, 120);
    }
  }

  const rx = 408, rw = 204;
  drawStat(c, rx, 112, rw, 66, "QUỸ NỔ HŨ (777)", `${vnd(jackpot)}đ`, PALETTE.goldA);
  drawStat(c, rx, 188, rw, 66, settled ? (won ? "THẮNG LỚN" : "KẾT QUẢ") : "TRẠNG THÁI", settled ? `${won ? "+" : "-"}${vnd(Math.abs(delta))}đ` : "ĐANG QUAY...", settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.amber);
  drawStat(c, rx, 264, rw, 66, "SỐ DƯ VÍ", `${vnd(balance)}đ`, PALETTE.cyan);

  if (settled && (won || hitJackpot)) {
    drawConfetti(c, f, 34, W, H, hitJackpot ? 40 : 24);
  }
  drawFooter(c, W, H, settled ? (winLines.length ? `Trúng ${winLines.length} dòng thanh toán!` : "Chúc bạn may mắn lần sau!") : "Đang quay các cuộn biểu tượng...", PALETTE.goldA);
  c.restore();
}

async function noHuCommand(ctx) {
  const { bet } = await resolveBet(ctx, ctx.args[0], 2000, "Nổ Hũ VIP");
  const jpState = await loadGlobal("nohu_jackpot", { amount: JACKPOT_BASE });
  let jackpot = Math.max(JACKPOT_BASE, Number(jpState.amount || JACKPOT_BASE));
  jackpot += Math.max(50, Math.floor(bet * 0.06));

  const grid = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => weightedPick(SLOT_SYMBOLS)));
  const winLines = [];
  let payout = 0;
  let hitJackpot = false;

  for (let i = 0; i < PAYLINES.length; i++) {
    const cells = PAYLINES[i];
    const [a, b, d] = cells.map(([r, col]) => grid[r][col]);
    if (a.id === b.id && b.id === d.id) {
      if (a.id === "777") {
        hitJackpot = true;
        const jpShare = Math.max(bet * 25, Math.floor(jackpot * Math.min(1, bet / 10_000)));
        payout += jpShare;
        jackpot = Math.max(JACKPOT_BASE, jackpot - jpShare);
        winLines.push({ idx: i + 1, sym: a, mult: "JACKPOT", cells });
      } else {
        payout += Math.floor(bet * a.mult);
        winLines.push({ idx: i + 1, sym: a, mult: a.mult, cells });
      }
    }
  }
  // Middle row double-777 consolation
  if (!hitJackpot && grid[1].filter((s) => s.id === "777").length === 2) {
    payout += Math.floor(bet * 0.8);
    winLines.push({ idx: 2, sym: SLOT_SYMBOLS[0], mult: 0.8, cells: PAYLINES[1].filter((_, k) => grid[1][k].id === "777") });
  }

  await saveGlobal("nohu_jackpot", { amount: jackpot, updatedAt: Date.now() });
  const delta = payout - bet;
  const next = await changeCoins(ctx.uid, delta, { win: delta > 0, loss: delta < 0, xp: hitJackpot ? 150 : delta > 0 ? 25 : 6, name: nameOf(ctx) });
  const userName = nameOf(ctx);
  const fps = 12;
  const totalFrames = 46;
  const sfx = buildSfxWav(totalFrames / fps, (m) => {
    m.pop(0.18, 420, 0.22);
    m.rattle(0.25, 2.5, 16, 0.14);
    m.impact(14 / fps, 0.7);
    m.impact(24 / fps, 0.75);
    m.impact(34 / fps, 0.9);
    if (hitJackpot) {
      m.crit(34 / fps, 0.32);
      m.fanfare(35 / fps, 0.3);
    } else if (delta > 0) {
      m.fanfare(35 / fps, 0.24);
    } else {
      m.sad(35 / fps, 0.2);
    }
  });
  const caption = [
    `🎰 NỔ HŨ HOÀNG GIA VIP${hitJackpot ? " 🔥🔥🔥 JACKPOT!" : ""}`,
    ...grid.map((row) => `| ${row.map((s) => s.label).join(" | ")} |`),
    `• Cược: ${fmtCoins(bet)} | ${delta >= 0 ? `🎉 Thắng +${fmtCoins(delta)}` : `😢 Thua -${fmtCoins(-delta)}`}`,
    `• Quỹ Nổ Hũ hiện tại: ${fmtCoins(jackpot)} | Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps,
    totalFrames,
    prefix: "nohu",
    caption,
    sfx,
    drawFrame: (c, f, total, W, H) => drawNoHuVideoFrame(c, f, total, W, H, { userName, grid, bet, winLines, payout, jackpot, hitJackpot, balance: next.coins }),
    fallbackRenderFn: () => renderNoHuCard({ userName, grid, bet, winLines, payout, jackpot, hitJackpot, balance: next.coins }),
  });
}

// =====================================================================
// 2. ROULETTE CHÂU ÂU (0-36)
// =====================================================================
const RED_NUMS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const roulColor = (n) => (n === 0 ? "green" : RED_NUMS.has(n) ? "red" : "black");

export async function renderRouletteCard({ userName, num, bet, betLabel, won, delta, balance }) {
  const W = 940, H = 560;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#0f2419", "#070b09", "rgba(52,211,153,0.22)");
  drawHeader(c, W, "ROULETTE HOÀNG GIA (0-36)", `Người chơi: ${userName} • Chuẩn Casino Châu Âu`, won ? "THẮNG CƯỢC" : "THUA CƯỢC", won ? PALETTE.emerald : PALETTE.crimson);

  // Draw Roulette Wheel on Left
  const cx = 230, cy = 315, R = 160;
  c.save();
  c.beginPath();
  c.arc(cx, cy, R, 0, Math.PI * 2);
  c.fillStyle = "#1b1410";
  c.fill();
  c.strokeStyle = PALETTE.goldB;
  c.lineWidth = 8;
  c.stroke();

  const wheelNums = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
  const step = (Math.PI * 2) / 37;
  wheelNums.forEach((wn, idx) => {
    const a0 = -Math.PI / 2 + idx * step - step / 2;
    const a1 = a0 + step;
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, R - 12, a0, a1);
    c.closePath();
    const col = roulColor(wn);
    c.fillStyle = wn === num ? "#fbbf24" : col === "green" ? "#16a34a" : col === "red" ? "#b91c1c" : "#18181b";
    c.fill();
    c.strokeStyle = "rgba(255,255,255,0.18)";
    c.lineWidth = 1;
    c.stroke();
  });

  // Inner hub showing rolled number
  c.beginPath();
  c.arc(cx, cy, 74, 0, Math.PI * 2);
  const col = roulColor(num);
  c.fillStyle = col === "green" ? "#15803d" : col === "red" ? "#991b1b" : "#111827";
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 4;
  c.stroke();
  c.fillStyle = "#ffffff";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `900 54px ${FONT_MONO}`;
  c.fillText(String(num), cx, cy - 4);
  c.font = `700 14px ${FONT_UI}`;
  c.fillStyle = PALETTE.goldA;
  c.fillText(col === "green" ? "SỐ 0 XANH" : col === "red" ? "MÀU ĐỎ" : "MÀU ĐEN", cx, cy + 40);
  c.restore();

  // Right stats & board summary
  const rx = 440, rw = 460;
  drawStat(c, rx, 148, rw, 98, "CỬA BẠN ĐẶT", `${betLabel}  (${vnd(bet)} VNĐ)`, PALETTE.cyan);
  drawStat(c, rx, 262, rw, 98, won ? "THẮNG RÒNG" : "THUA CƯỢC", `${delta >= 0 ? "+" : "-"}${vnd(Math.abs(delta))} VNĐ`, won ? PALETTE.emerald : PALETTE.crimson);
  drawStat(c, rx, 376, rw, 98, "SỐ DƯ VÍ GAME", `${vnd(balance)} VNĐ`, PALETTE.goldA);
  drawFooter(c, W, H, "Đặt: do | den | chan | le | tai | xiu | ta1 | ta2 | ta3 | hoặc số 0-36 (x35!)", PALETTE.goldA);
  return saveCanvas(canvas, "roulette");
}

const ROULETTE_WHEEL_NUMS = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];

function drawRouletteVideoFrame(c, f, total, W, H, { userName, num, bet, betLabel, won, delta, balance }) {
  const stopF = total - 12;
  const settled = f >= stopF;
  const t = clamp01(f / Math.max(1, stopF));
  const eased = easeOutCubic(t);
  drawBackdrop(c, W, H, "#0f2419", "#070b09", settled && won ? "rgba(46,204,113,0.28)" : "rgba(52,211,153,0.22)");
  if (settled && won) {
    drawBurstRays(c, 180, 224, f, 165, PALETTE.emerald, 14);
  }
  drawHeader(c, W, "ROULETTE HOÀNG GIA (0-36)", `${userName} • ${betLabel}`, settled ? (won ? `TRÚNG SỐ ${num}` : `RA SỐ ${num}`) : "BÓNG ĐANG LĂN...", settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.goldA);

  const cx = 180, cy = 224, R = 108;
  // Outer mahogany rim + gold fret ring
  c.beginPath();
  c.arc(cx, cy, R + 8, 0, Math.PI * 2);
  c.fillStyle = "#2b160c";
  c.fill();
  c.strokeStyle = PALETTE.goldB;
  c.lineWidth = 4;
  c.stroke();

  const step = (Math.PI * 2) / 37;
  const wheelRot = eased * Math.PI * 2.5;
  const winSlotIdx = ROULETTE_WHEEL_NUMS.indexOf(num);
  const winAngle = -Math.PI / 2 + wheelRot + winSlotIdx * step;

  ROULETTE_WHEEL_NUMS.forEach((wn, idx) => {
    const a0 = -Math.PI / 2 + wheelRot + idx * step - step / 2;
    const a1 = a0 + step;
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, R - 4, a0, a1);
    c.closePath();
    const col = roulColor(wn);
    c.fillStyle = settled && wn === num && f % 4 < 3 ? "#fbbf24" : col === "green" ? "#16a34a" : col === "red" ? "#b91c1c" : "#18181b";
    c.fill();
    c.strokeStyle = "rgba(255,255,255,0.2)";
    c.lineWidth = 1;
    c.stroke();

    // Draw legible rotated slot number
    const midA = a0 + step / 2;
    c.save();
    c.translate(cx + Math.cos(midA) * (R - 17), cy + Math.sin(midA) * (R - 17));
    c.rotate(midA + Math.PI / 2);
    c.fillStyle = settled && wn === num ? "#000000" : "#f8fafc";
    c.font = `700 8px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(String(wn), 0, 0);
    c.restore();
  });

  // Gold pocket deflectors on rim
  for (let d = 0; d < 8; d++) {
    const da = (d / 8) * Math.PI * 2;
    c.fillStyle = PALETTE.goldA;
    c.beginPath();
    c.arc(cx + Math.cos(da) * (R + 2), cy + Math.sin(da) * (R + 2), 3, 0, Math.PI * 2);
    c.fill();
  }

  // Inner hub
  c.beginPath();
  c.arc(cx, cy, 40, 0, Math.PI * 2);
  c.fillStyle = "#12151c";
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 3;
  c.stroke();

  const winCol = roulColor(num);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = settled ? (winCol === "green" ? "#4ade80" : winCol === "red" ? "#fb7185" : "#ffffff") : PALETTE.goldA;
  c.font = `900 26px ${FONT_MONO}`;
  c.fillText(settled ? String(num) : String((num + f * 7) % 37), cx, cy + 1);

  // Orbiting ivory ball spiraling inward with bounce near stop
  const bounce = !settled && t > 0.65 ? Math.abs(Math.sin(t * Math.PI * 10)) * 7 * (1 - t) * 3 : 0;
  const ballAngle = winAngle - (1 - eased) * Math.PI * 7;
  const ballRadius = (R - 29) + (1 - eased) * 26 + bounce;
  const bx = cx + Math.cos(ballAngle) * ballRadius;
  const by = cy + Math.sin(ballAngle) * ballRadius;
  c.beginPath();
  c.arc(bx, by, 6, 0, Math.PI * 2);
  c.fillStyle = "#ffffff";
  c.fill();
  c.strokeStyle = "#94a3b8";
  c.lineWidth = 1.5;
  c.stroke();

  if (f >= stopF && f < stopF + 8) {
    drawShockwave(c, bx, by, (f - stopF) / 8, 42, won ? PALETTE.emerald : PALETTE.goldA, 3);
  }

  const rx = 330, rw = 280;
  drawStat(c, rx, 114, rw, 66, "CỬA ĐẶT", betLabel, PALETTE.cyan);
  drawStat(c, rx, 190, rw, 66, settled ? (won ? "THẮNG CƯỢC" : "THUA CƯỢC") : "BÓNG LĂN", settled ? `${won ? "+" : "-"}${vnd(Math.abs(delta))}đ` : "ĐANG QUAY...", settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.amber);
  drawStat(c, rx, 266, rw, 66, "SỐ DƯ VÍ", `${vnd(balance)}đ`, PALETTE.goldA);

  if (settled && won) drawConfetti(c, f, stopF, W, H, 26);
  drawFooter(c, W, H, settled ? `Kết quả: Số ${num} (${winCol === "green" ? "XANH" : winCol === "red" ? "ĐỎ" : "ĐEN"})` : "Bánh xe Hoàng Gia đang quay...", PALETTE.goldA);
}

async function rouletteCommand(ctx) {
  const p = ctx.prefix;
  const rawChoice = norm(ctx.args[0]);
  if (!rawChoice) {
    return ctx.fail(`Dùng: ${p}roulette <do|den|chan|le|tai|xiu|ta1|ta2|ta3|0..36> <tiền>\nVí dụ: ${p}roulette do 5k | ${p}roulette 17 2k (trúng số x35!)`);
  }
  const { bet } = await resolveBet(ctx, ctx.args[1], 1000, "Roulette VIP");
  const num = rand(37);
  const col = roulColor(num);
  let mult = 0;
  let betLabel = "";
  if (/^\d+$/.test(rawChoice) && Number(rawChoice) >= 0 && Number(rawChoice) <= 36) {
    const pickNum = Number(rawChoice);
    betLabel = `SỐ ${pickNum} (x35)`;
    if (num === pickNum) mult = 36;
  } else if (["do", "đỏ", "red"].includes(rawChoice)) {
    betLabel = "MÀU ĐỎ (x2)"; if (col === "red") mult = 2;
  } else if (["den", "đen", "black"].includes(rawChoice)) {
    betLabel = "MÀU ĐEN (x2)"; if (col === "black") mult = 2;
  } else if (["chan", "chẵn", "even"].includes(rawChoice)) {
    betLabel = "CHẴN (x2)"; if (num !== 0 && num % 2 === 0) mult = 2;
  } else if (["le", "lẻ", "odd"].includes(rawChoice)) {
    betLabel = "LẺ (x2)"; if (num % 2 === 1) mult = 2;
  } else if (["xiu", "xỉu", "1-18"].includes(rawChoice)) {
    betLabel = "XỈU 1-18 (x2)"; if (num >= 1 && num <= 18) mult = 2;
  } else if (["tai", "tài", "19-36"].includes(rawChoice)) {
    betLabel = "TÀI 19-36 (x2)"; if (num >= 19 && num <= 36) mult = 2;
  } else if (["ta1", "1-12"].includes(rawChoice)) {
    betLabel = "TÁ 1 (1-12) x3"; if (num >= 1 && num <= 12) mult = 3;
  } else if (["ta2", "13-24"].includes(rawChoice)) {
    betLabel = "TÁ 2 (13-24) x3"; if (num >= 13 && num <= 24) mult = 3;
  } else if (["ta3", "25-36"].includes(rawChoice)) {
    betLabel = "TÁ 3 (25-36) x3"; if (num >= 25 && num <= 36) mult = 3;
  } else {
    return ctx.fail(`Cửa cược '${rawChoice}' không hợp lệ! Chọn: do, den, chan, le, tai, xiu, ta1, ta2, ta3 hoặc số 0-36.`);
  }

  const delta = mult > 0 ? Math.floor(bet * (mult - 1)) : -bet;
  const won = delta > 0;
  const next = await changeCoins(ctx.uid, delta, { win: won, loss: !won, xp: won ? (mult >= 30 ? 120 : 20) : 5, name: nameOf(ctx) });
  const colorLabel = col === "green" ? "🟢 Xanh" : col === "red" ? "🔴 Đỏ" : "⚫ Đen";
  const userName = nameOf(ctx);
  const fps = 12;
  const totalFrames = 44;
  const sfx = buildSfxWav(totalFrames / fps, (m) => {
    let t = 0.08;
    let gap = 0.055;
    while (t < 2.45) {
      m.tick(t, 1250 - t * 180, 0.16);
      gap = Math.min(0.16, gap * 1.07);
      t += gap;
    }
    m.pop(32 / fps, 880, 0.24);
    if (won) m.fanfare(33 / fps, 0.26);
    else m.sad(33 / fps, 0.2);
  });
  const caption = [
    `🎡 ROULETTE HOÀNG GIA`,
    `• Bóng rơi vào: ${num} (${colorLabel})`,
    `• Cửa đặt: ${betLabel} | Cược: ${fmtCoins(bet)}`,
    `• ${won ? `🎉 THẮNG +${fmtCoins(delta)}` : `😢 THUA -${fmtCoins(bet)}`} | Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps,
    totalFrames,
    prefix: "roulette",
    caption,
    sfx,
    drawFrame: (c, f, total, W, H) => drawRouletteVideoFrame(c, f, total, W, H, { userName, num, bet, betLabel, won, delta, balance: next.coins }),
    fallbackRenderFn: () => renderRouletteCard({ userName, num, bet, betLabel, won, delta, balance: next.coins }),
  });
}

// =====================================================================
// 3. XÓC ĐĨA BÁT SỨ (4 Quân Vị Đỏ / Trắng)
// =====================================================================
const xocDiaHist = new Map();

export async function renderXocDiaCard({ userName, coins4, redCount, choiceLabel, bet, won, delta, balance, history }) {
  const W = 900, H = 540;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#231216", "#09070a", "rgba(255,92,108,0.22)");
  drawHeader(c, W, "XÓC ĐĨA BÁT SỨ VIP", `Người chơi: ${userName} • 4 Quân Vị Truyền Thống`, redCount % 2 === 0 ? "CHẴN" : "LẺ", redCount % 2 === 0 ? PALETTE.emerald : PALETTE.amber);

  // Porcelain plate with 4 tokens
  const px = 230, py = 305;
  c.save();
  c.beginPath();
  c.arc(px, py, 146, 0, Math.PI * 2);
  const pg = c.createRadialGradient(px, py, 20, px, py, 146);
  pg.addColorStop(0, "#f8fafc");
  pg.addColorStop(0.75, "#cbd5e1");
  pg.addColorStop(1, "#64748b");
  c.fillStyle = pg;
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 5;
  c.stroke();

  const offsets = [[-52, -48], [52, -48], [-52, 48], [52, 48]];
  coins4.forEach((isRed, idx) => {
    const [dx, dy] = offsets[idx];
    c.beginPath();
    c.arc(px + dx, py + dy, 34, 0, Math.PI * 2);
    c.fillStyle = isRed ? "#dc2626" : "#ffffff";
    c.fill();
    c.strokeStyle = isRed ? "#fca5a5" : "#475569";
    c.lineWidth = 4;
    c.stroke();
    c.fillStyle = isRed ? "#ffffff" : "#1e293b";
    c.font = `800 15px ${FONT_UI}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(isRed ? "ĐỎ" : "TRẮNG", px + dx, py + dy + 1);
  });
  c.restore();

  // Right stats + cầu
  const rx = 430, rw = 430;
  drawStat(c, rx, 138, rw, 92, "KẾT QUẢ BÁT", `${redCount} ĐỎ • ${4 - redCount} TRẮNG`, PALETTE.goldA);
  drawStat(c, rx, 242, rw, 92, `CỬA ${choiceLabel}`, `${delta >= 0 ? "+" : "-"}${vnd(Math.abs(delta))} VNĐ`, won ? PALETTE.emerald : PALETTE.crimson);
  drawStat(c, rx, 346, rw, 92, "SỐ DƯ HIỆN TẠI", `${vnd(balance)} VNĐ`, PALETTE.cyan);

  // History pills
  const histStr = history.length ? `Cầu: ${history.join(" - ")}` : "Cược: chan | le | 4do | 4trang | 3do | 3trang";
  drawFooter(c, W, H, histStr, PALETTE.goldA);
  return saveCanvas(canvas, "xocdia");
}

function drawXocDiaVideoFrame(c, f, total, W, H, { userName, coins4, redCount, choiceLabel, bet, won, delta, balance, history }) {
  const shakeEnd = 16;
  const bowlLiftEnd = 26;
  const settled = f >= bowlLiftEnd;
  const isEven = redCount % 2 === 0;
  const resTitle = redCount === 4 ? "TỨ TỬ ĐỎ" : redCount === 0 ? "TỨ TỬ TRẮNG" : isEven ? "CHẴN" : "LẺ";

  c.save();
  if (f < shakeEnd) {
    drawCameraShake(c, f, Math.sin((f / shakeEnd) * Math.PI) * 5);
  }
  drawBackdrop(c, W, H, "#231216", "#09070a", settled && won ? "rgba(46,204,113,0.3)" : "rgba(255,92,108,0.22)");
  if (settled && won) {
    drawBurstRays(c, 175, 226, f, 160, PALETTE.goldA, 12);
  }
  drawHeader(c, W, "XÓC ĐĨA BÁT SỨ VIP", `${userName} • Cược ${vnd(bet)} VNĐ`, settled ? resTitle : f < shakeEnd ? "ĐANG XÓC..." : "MỞ BÁT!", settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.goldA);

  // Porcelain plate
  const px = 175, py = 226, PR = 104;
  c.save();
  c.beginPath();
  c.arc(px, py, PR, 0, Math.PI * 2);
  const pg = c.createRadialGradient(px, py, 12, px, py, PR);
  pg.addColorStop(0, "#f8fafc");
  pg.addColorStop(0.75, "#cbd5e1");
  pg.addColorStop(1, "#64748b");
  c.fillStyle = pg;
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 4;
  c.stroke();

  // 4 Tokens (reveal & flip as bowl lifts)
  const offsets = [[-36, -34], [36, -34], [-36, 34], [36, 34]];
  const flipP = clamp01((f - 16) / 8);
  coins4.forEach((isRed, idx) => {
    const [dx, dy] = offsets[idx];
    const scaleY = flipP > 0 && flipP < 1 ? Math.max(0.18, Math.abs(Math.cos(flipP * Math.PI * 2 + idx))) : 1;
    c.save();
    c.translate(px + dx, py + dy);
    c.scale(1, scaleY);
    c.beginPath();
    c.arc(0, 0, 24, 0, Math.PI * 2);
    c.fillStyle = isRed ? "#dc2626" : "#ffffff";
    c.fill();
    c.strokeStyle = isRed ? "#fca5a5" : "#475569";
    c.lineWidth = 3;
    c.stroke();
    if (scaleY > 0.45) {
      c.fillStyle = isRed ? "#ffffff" : "#1e293b";
      c.font = `800 11px ${FONT_UI}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(isRed ? "ĐỎ" : "TRẮNG", 0, 1);
    }
    c.restore();
  });

  // Porcelain bowl cover lifting upward
  const liftRatio = clamp01((f - shakeEnd) / (bowlLiftEnd - shakeEnd));
  const bowlAlpha = liftRatio >= 1 ? 0 : liftRatio > 0.6 ? 1 - (liftRatio - 0.6) / 0.4 : 1;
  if (bowlAlpha > 0.02) {
    const shakeX = f < shakeEnd ? Math.sin(f * 3.1) * 14 : 0;
    const shakeY = f < shakeEnd ? Math.cos(f * 4.2) * 8 : -easeOutCubic(liftRatio) * 115;
    c.save();
    c.globalAlpha = bowlAlpha;
    c.translate(px + shakeX, py + shakeY);
    const bg = c.createRadialGradient(-20, -24, 6, 0, 0, 92);
    bg.addColorStop(0, "#ffffff");
    bg.addColorStop(0.65, "#cbd5e1");
    bg.addColorStop(1, "#475569");
    c.fillStyle = bg;
    c.beginPath();
    c.arc(0, 0, 88, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = PALETTE.goldA;
    c.lineWidth = 3;
    c.stroke();
    c.fillStyle = "#1e3a8a";
    c.font = `900 18px ${FONT_UI}`;
    c.textAlign = "center";
    c.fillText(f < shakeEnd ? "XÓC..." : "MỞ BÁT", 0, 6);
    c.restore();
  }
  c.restore();

  if (f >= bowlLiftEnd && f < bowlLiftEnd + 8) {
    drawShockwave(c, px, py, (f - bowlLiftEnd) / 8, 95, won ? PALETTE.emerald : PALETTE.goldA, 4);
  }

  const rx = 315, rw = 296;
  drawStat(c, rx, 114, rw, 66, "KẾT QUẢ BÁT", settled ? `${redCount} ĐỎ • ${4 - redCount} TRẮNG` : "ĐANG LẮC BÁT...", PALETTE.goldA);
  drawStat(c, rx, 190, rw, 66, `CỬA ${choiceLabel}`, settled ? `${delta >= 0 ? "+" : "-"}${vnd(Math.abs(delta))}đ` : "CHỜ MỞ BÁT", settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.amber);
  drawStat(c, rx, 266, rw, 66, "SỐ DƯ HIỆN TẠI", `${vnd(balance)}đ`, PALETTE.cyan);

  if (settled && won) drawConfetti(c, f, bowlLiftEnd, W, H, 26);
  const histStr = history.length ? `Cầu: ${history.slice(-8).join(" - ")}` : "Cược: chan | le | 4do | 4trang | 3do | 3trang";
  drawFooter(c, W, H, histStr, PALETTE.goldA);
  c.restore();
}

async function xocDiaCommand(ctx) {
  const p = ctx.prefix;
  const choice = norm(ctx.args[0]);
  const DOORS = {
    chan: { label: "CHẴN (x1.92)", mult: 1.92, check: (r) => r % 2 === 0 },
    chẵn: { label: "CHẴN (x1.92)", mult: 1.92, check: (r) => r % 2 === 0 },
    c: { label: "CHẴN (x1.92)", mult: 1.92, check: (r) => r % 2 === 0 },
    le: { label: "LẺ (x1.92)", mult: 1.92, check: (r) => r % 2 === 1 },
    lẻ: { label: "LẺ (x1.92)", mult: 1.92, check: (r) => r % 2 === 1 },
    l: { label: "LẺ (x1.92)", mult: 1.92, check: (r) => r % 2 === 1 },
    "4do": { label: "TỨ TỬ ĐỎ (x14)", mult: 14, check: (r) => r === 4 },
    "4trang": { label: "TỨ TỬ TRẮNG (x14)", mult: 14, check: (r) => r === 0 },
    "3do": { label: "3 ĐỎ 1 TRẮNG (x3.6)", mult: 3.6, check: (r) => r === 3 },
    "3trang": { label: "3 TRẮNG 1 ĐỎ (x3.6)", mult: 3.6, check: (r) => r === 1 },
  };
  const door = DOORS[choice];
  if (!door) {
    return ctx.fail(`Dùng: ${p}xocdia <chan|le|4do|4trang|3do|3trang> <tiền>\nVí dụ: ${p}xocdia chan 5k | ${p}xocdia 4do 1k`);
  }
  const { bet } = await resolveBet(ctx, ctx.args[1], 1000, "Xóc Đĩa VIP");
  const coins4 = Array.from({ length: 4 }, () => rand(2) === 1);
  const redCount = coins4.filter(Boolean).length;
  const won = door.check(redCount);
  const delta = won ? Math.floor(bet * (door.mult - 1)) : -bet;
  const next = await changeCoins(ctx.uid, delta, { win: won, loss: !won, xp: won ? 22 : 5, name: nameOf(ctx) });

  const tid = String(ctx.message.threadId);
  const hist = xocDiaHist.get(tid) || [];
  hist.push(redCount % 2 === 0 ? `C(${redCount}Đ)` : `L(${redCount}Đ)`);
  if (hist.length > 10) hist.shift();
  xocDiaHist.set(tid, hist);

  const userName = nameOf(ctx);
  const fps = 12;
  const totalFrames = 38;
  const sfx = buildSfxWav(totalFrames / fps, (m) => {
    m.rattle(0.08, 1.25, 16, 0.2);
    m.flip(17 / fps, 0.22);
    m.pop(25 / fps, 740, 0.25);
    if (won) m.fanfare(26 / fps, 0.26);
    else m.sad(26 / fps, 0.2);
  });
  const caption = [
    `🥣 XÓC ĐĨA BÁT SỨ`,
    `• Mở bát: ${coins4.map((r) => (r ? "🔴" : "⚪")).join(" ")} (${redCount} Đỏ • ${4 - redCount} Trắng → ${redCount % 2 === 0 ? "CHẴN" : "LẺ"})`,
    `• Cửa đặt: ${door.label} | ${won ? `🎉 THẮNG +${fmtCoins(delta)}` : `😢 THUA -${fmtCoins(bet)}`}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps,
    totalFrames,
    prefix: "xocdia",
    caption,
    sfx,
    drawFrame: (c, f, total, W, H) => drawXocDiaVideoFrame(c, f, total, W, H, { userName, coins4, redCount, choiceLabel: door.label, bet, won, delta, balance: next.coins, history: hist }),
    fallbackRenderFn: () => renderXocDiaCard({ userName, coins4, redCount, choiceLabel: door.label, bet, won, delta, balance: next.coins, history: hist }),
  });
}

// =====================================================================
// 4. CRASH TÊN LỬA (Multiplier Rocket — Interactive OR Auto-Cashout)
// =====================================================================
const crashSessions = sessionStore(15 * 60_000);

function sampleCrashPoint() {
  const r = Math.random();
  if (r < 0.04) return 1.0;
  const raw = 0.95 / (1 - r);
  return Math.min(50, Math.max(1.05, Math.round(raw * 100) / 100));
}

export async function renderCrashCard({ userName, mult, crashAt, status, bet, payout, balance }) {
  const W = 920, H = 540;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const crashed = status === "CRASH";
  const cashed = status === "CASHED";
  drawBackdrop(c, W, H, crashed ? "#2a0e16" : "#0b1a2e", "#07090e", crashed ? "rgba(255,92,108,0.28)" : "rgba(34,211,238,0.25)");
  drawHeader(c, W, "TÊN LỬA CRASH MULTIPLIER", `Phi công: ${userName} • Bay càng cao, thưởng càng khủng!`, crashed ? "NỔ TUNG!" : cashed ? "CHỐT LỜI!" : "ĐANG BAY", crashed ? PALETTE.crimson : cashed ? PALETTE.emerald : PALETTE.cyan);

  // Flight graph panel
  const gx = 44, gy = 132, gw = 540, gh = 326;
  drawPanel(c, gx, gy, gw, gh, crashed ? PALETTE.crimson : PALETTE.cyan, "rgba(10,14,24,0.92)");

  // Curve
  const prog = Math.min(1, Math.log(Math.max(1, mult)) / Math.log(10));
  c.save();
  c.beginPath();
  c.moveTo(gx + 30, gy + gh - 34);
  const endX = gx + 30 + prog * (gw - 70);
  const endY = gy + gh - 34 - Math.pow(prog, 0.85) * (gh - 80);
  c.quadraticCurveTo(gx + 30 + prog * (gw - 70) * 0.55, gy + gh - 34, endX, endY);
  c.strokeStyle = crashed ? PALETTE.crimson : cashed ? PALETTE.emerald : PALETTE.goldA;
  c.lineWidth = 6;
  c.stroke();

  // Rocket vector triangle at endX, endY
  c.translate(endX, endY);
  c.rotate(-Math.PI / 5);
  c.fillStyle = crashed ? PALETTE.crimson : "#f8fafc";
  c.beginPath();
  c.moveTo(16, 0); c.lineTo(-12, -10); c.lineTo(-7, 0); c.lineTo(-12, 10); c.closePath();
  c.fill();
  c.restore();

  // Big multiplier center text
  c.textAlign = "center";
  c.fillStyle = crashed ? PALETTE.crimson : cashed ? PALETTE.emerald : PALETTE.goldA;
  c.font = `900 66px ${FONT_MONO}`;
  c.fillText(`${mult.toFixed(2)}x`, gx + gw / 2, gy + gh / 2 + 12);
  c.fillStyle = PALETTE.muted;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText(crashed ? `Nổ tại ${crashAt.toFixed(2)}x!` : cashed ? `Chốt an toàn (Nổ ở ${crashAt.toFixed(2)}x)` : "Nhắn 'bay' tăng tốc hoặc 'chot' thu tiền!", gx + gw / 2, gy + gh / 2 + 54);

  // Right stats
  const rx = 604, rw = 276;
  drawStat(c, rx, gy, rw, 98, "TIỀN CƯỢC", `${vnd(bet)} VNĐ`, PALETTE.cyan);
  drawStat(c, rx, gy + 114, rw, 98, cashed ? "TIỀN NHẬN" : "LỜI DỰ KIẾN", crashed ? "0 VNĐ" : `${vnd(payout)} VNĐ`, crashed ? PALETTE.crimson : PALETTE.emerald);
  drawStat(c, rx, gy + 230, rw, 98, "SỐ DƯ VÍ", balance != null ? `${vnd(balance)} VNĐ` : "Đang bay...", PALETTE.goldA);

  drawFooter(c, W, H, status === "FLYING" ? "Gõ trực tiếp: bay (leo hệ số) | chot (thu tiền ngay!)" : `Chơi lại: !crash <tiền> [auto_x]`, PALETTE.goldA);
  return saveCanvas(canvas, "crash");
}

function drawCrashVideoFrame(c, f, total, W, H, { userName, mult, crashAt, status, bet, payout, balance }) {
  const endF = total - 12;
  const settled = f >= endF;
  const t = clamp01(f / Math.max(1, endF));
  const crashed = status === "CRASH";
  const cashed = status === "CASHED";
  const curMult = 1 + (mult - 1) * Math.pow(t, 1.35);

  c.save();
  if (crashed && f >= endF && f < endF + 8) {
    drawCameraShake(c, f, (1 - (f - endF) / 8) * 10);
  } else if (!settled && curMult > 1.8) {
    drawCameraShake(c, f, Math.min(2.5, (curMult - 1.5) * 0.6));
  }

  drawBackdrop(c, W, H, settled && crashed ? "#2a0e16" : "#0b1a2e", "#07090e", settled && crashed ? "rgba(255,92,108,0.34)" : "rgba(34,211,238,0.25)");
  drawHeader(c, W, "TÊN LỬA CRASH MULTIPLIER", `Phi công: ${userName} • Cược ${vnd(bet)}đ`, settled ? (crashed ? "NỔ TUNG!" : "CHỐT LỜI!") : "ĐANG TĂNG TỐC", settled ? (crashed ? PALETTE.crimson : PALETTE.emerald) : PALETTE.cyan);

  const gx = 28, gy = 112, gw = 372, gh = 224;
  drawPanel(c, gx, gy, gw, gh, settled && crashed ? PALETTE.crimson : PALETTE.cyan, "rgba(8,12,22,0.94)");

  // Scrolling starfield inside flight panel
  c.save();
  c.beginPath();
  c.rect(gx + 2, gy + 2, gw - 4, gh - 4);
  c.clip();
  for (let i = 0; i < 22; i++) {
    const sx = gx + ((hash01(i * 19 + 1) * gw - f * (2 + hash01(i * 5) * 4)) % gw + gw) % gw;
    const sy = gy + ((hash01(i * 29 + 7) * gh + f * 1.5) % gh);
    c.fillStyle = i % 3 === 0 ? "rgba(34,211,238,0.55)" : "rgba(255,255,255,0.4)";
    c.fillRect(sx, sy, 2, 2);
  }

  // Exponential curve + glowing trail
  const prog = clamp01(Math.log(Math.max(1, curMult)) / Math.log(Math.max(2.2, Math.max(mult, 4))));
  const x0 = gx + 24, y0 = gy + gh - 26;
  const endX = x0 + prog * (gw - 62);
  const endY = y0 - Math.pow(prog, 0.85) * (gh - 66);

  c.beginPath();
  c.moveTo(x0, y0);
  c.quadraticCurveTo(x0 + (endX - x0) * 0.55, y0, endX, endY);
  c.strokeStyle = settled && crashed ? PALETTE.crimson : settled && cashed ? PALETTE.emerald : PALETTE.goldA;
  c.lineWidth = 5;
  c.stroke();

  if (settled && crashed) {
    const expT = clamp01((f - endF) / 10);
    drawShockwave(c, endX, endY, expT, 72, PALETTE.crimson, 4);
    drawImpactSparks(c, endX, endY, expT, "#f97316", 20, 95);
    c.beginPath();
    c.arc(endX, endY, Math.max(6, (1 - expT) * 26), 0, Math.PI * 2);
    c.fillStyle = "#fde047";
    c.fill();
  } else {
    // Rocket + exhaust flame
    c.save();
    c.translate(endX, endY);
    c.rotate(-Math.PI / 5);
    const flameLen = 10 + (f % 3) * 5;
    c.fillStyle = "#f97316";
    c.beginPath();
    c.moveTo(-10, -4); c.lineTo(-10 - flameLen, 0); c.lineTo(-10, 4); c.closePath();
    c.fill();
    c.fillStyle = "#fde047";
    c.beginPath();
    c.moveTo(-10, -2); c.lineTo(-10 - flameLen * 0.6, 0); c.lineTo(-10, 2); c.closePath();
    c.fill();
    c.fillStyle = "#f8fafc";
    c.beginPath();
    c.moveTo(15, 0); c.lineTo(-10, -8); c.lineTo(-6, 0); c.lineTo(-10, 8); c.closePath();
    c.fill();
    c.restore();
    if (settled && cashed) {
      drawShockwave(c, endX, endY, (f - endF) / 10, 56, PALETTE.emerald, 3);
    }
  }

  c.textAlign = "center";
  c.fillStyle = settled && crashed ? PALETTE.crimson : settled && cashed ? PALETTE.emerald : PALETTE.goldA;
  c.font = `900 44px ${FONT_MONO}`;
  c.fillText(`${curMult.toFixed(2)}x`, gx + gw / 2, gy + 72);
  c.fillStyle = PALETTE.muted;
  c.font = `700 13px ${FONT_UI}`;
  c.fillText(settled ? (crashed ? `Nổ tại ${crashAt.toFixed(2)}x!` : `Chốt an toàn (Nổ ở ${crashAt.toFixed(2)}x)`) : "Đang leo hệ số...", gx + gw / 2, gy + 100);
  c.restore();

  const rx = 416, rw = 196;
  drawStat(c, rx, 112, rw, 66, "TIỀN CƯỢC", `${vnd(bet)}đ`, PALETTE.cyan);
  drawStat(c, rx, 188, rw, 66, cashed && settled ? "TIỀN NHẬN" : "LỜI DỰ KIẾN", settled && crashed ? "0đ" : `${vnd(settled ? payout : Math.floor(bet * curMult))}đ`, settled && crashed ? PALETTE.crimson : PALETTE.emerald);
  drawStat(c, rx, 264, rw, 66, "SỐ DƯ VÍ", balance != null ? `${vnd(balance)}đ` : "Đang bay...", PALETTE.goldA);

  if (settled && cashed) drawConfetti(c, f, endF, W, H, 28);
  drawFooter(c, W, H, `Chơi lại: ${"!crash <tiền> [auto_x]"}`, PALETTE.goldA);
  c.restore();
}

function sendCrashResultVideo(ctx, { userName, mult, crashAt, status, bet, payout, balance }, caption) {
  const fps = 12;
  const totalFrames = 38;
  const endF = totalFrames - 12;
  const crashed = status === "CRASH";
  const sfx = buildSfxWav(totalFrames / fps, (m) => {
    m.roar(0.05, Math.max(0.5, endF / fps), 75, crashed ? 230 : 280, 0.16);
    if (crashed) {
      m.impact(endF / fps, 1.3);
      m.noise(endF / fps, 0.45, 0.28, 2.2, 0.35);
      m.sad(endF / fps + 0.18, 0.2);
    } else {
      m.pop(endF / fps, 880, 0.25);
      m.fanfare(endF / fps + 0.05, 0.26);
    }
  });
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps,
    totalFrames,
    prefix: "crash",
    caption,
    sfx,
    drawFrame: (c, f, total, W, H) => drawCrashVideoFrame(c, f, total, W, H, { userName, mult, crashAt, status, bet, payout, balance }),
    fallbackRenderFn: () => renderCrashCard({ userName, mult, crashAt, status, bet, payout, balance }),
  });
}

async function processCrashAction(ctx, action) {
  const s = crashSessions.get(ctx.uid);
  if (!s) return false;
  if (["chot", "chốt", "rut", "rút", "dung", "dừng", "stop"].includes(action)) {
    crashSessions.delete(ctx.uid);
    const payout = Math.floor(s.bet * s.mult);
    const delta = payout - s.bet;
    const next = await changeCoins(ctx.uid, payout, { win: delta > 0, xp: Math.min(100, Math.round(s.mult * 12)), name: nameOf(ctx) });
    const caption = `🚀 CRASH — CHỐT LỜI ${s.mult.toFixed(2)}x!\n• Nhận: +${fmtCoins(payout)} (Lời ${fmtCoins(delta)})\n• Số dư: ${fmtCoins(next.coins)}`;
    await sendCrashResultVideo(ctx, { userName: nameOf(ctx), mult: s.mult, crashAt: s.crashAt, status: "CASHED", bet: s.bet, payout, balance: next.coins }, caption);
    return true;
  }
  if (["bay", "tiep", "tiếp", "len", "lên"].includes(action)) {
    const stepGain = Number((0.2 + s.mult * 0.16 + Math.random() * 0.18).toFixed(2));
    const nextMult = Number((s.mult + stepGain).toFixed(2));
    s.ts = Date.now();
    if (nextMult >= s.crashAt) {
      crashSessions.delete(ctx.uid);
      const next = await changeCoins(ctx.uid, 0, { loss: true, xp: 4, name: nameOf(ctx) });
      const caption = `💥 TÊN LỬA NỔ TẠI ${s.crashAt.toFixed(2)}x!\n• Bạn mất cược ${fmtCoins(s.bet)}\n• Số dư: ${fmtCoins(next.coins)}`;
      await sendCrashResultVideo(ctx, { userName: nameOf(ctx), mult: s.crashAt, crashAt: s.crashAt, status: "CRASH", bet: s.bet, payout: 0, balance: next.coins }, caption);
      return true;
    }
    s.mult = nextMult;
    const est = Math.floor(s.bet * s.mult);
    const caption = `🚀 Đang bay ở ${s.mult.toFixed(2)}x (Ước tính ${fmtCoins(est)})!\n👉 Nhắn 'bay' để leo tiếp hoặc 'chot' để rút tiền!`;
    await sendGameCanvas(ctx, () => renderCrashCard({ userName: nameOf(ctx), mult: s.mult, crashAt: s.crashAt, status: "FLYING", bet: s.bet, payout: est, balance: null }), caption);
    return true;
  }
  return false;
}

async function crashCommand(ctx) {
  const arg0 = norm(ctx.args[0]);
  if (crashSessions.has(ctx.uid) && (await processCrashAction(ctx, arg0))) return;
  if (crashSessions.has(ctx.uid)) return ctx.fail("Bạn đang lái tên lửa! Nhắn trực tiếp 'bay' hoặc 'chot'.");

  const { bet } = await resolveBet(ctx, ctx.args[0], 1000, "Tên Lửa Crash");
  const autoX = ctx.args[1] ? Number(String(ctx.args[1]).replace(/x$/i, "")) : 0;
  const crashAt = sampleCrashPoint();

  if (autoX >= 1.1) {
    const won = crashAt >= autoX;
    const payout = won ? Math.floor(bet * autoX) : 0;
    const delta = payout - bet;
    const next = await changeCoins(ctx.uid, delta, { win: won, loss: !won, xp: won ? 25 : 4, name: nameOf(ctx) });
    const caption = `🚀 CRASH AUTO (${autoX.toFixed(2)}x) — Tên lửa nổ ở ${crashAt.toFixed(2)}x!\n• ${won ? `🎉 CHỐT THÀNH CÔNG +${fmtCoins(delta)}` : `💥 NỔ SỚM! Mất ${fmtCoins(bet)}`}\n• Số dư: ${fmtCoins(next.coins)}`;
    return sendCrashResultVideo(ctx, { userName: nameOf(ctx), mult: won ? autoX : crashAt, crashAt, status: won ? "CASHED" : "CRASH", bet, payout, balance: next.coins }, caption);
  }

  await changeCoins(ctx.uid, -bet, { name: nameOf(ctx) });
  crashSessions.set(ctx.uid, { bet, mult: 1.0, crashAt, ts: Date.now() });
  const caption = `🚀 CRASH TÊN LỬA (Cược ${fmtCoins(bet)})\n• Hệ số hiện tại: 1.00x\n👉 Nhắn trực tiếp: bay (tăng hệ số) | chot (rút tiền)`;
  return sendGameCanvas(ctx, () => renderCrashCard({ userName: nameOf(ctx), mult: 1.0, crashAt, status: "FLYING", bet, payout: bet, balance: null }), caption);
}

// =====================================================================
// 5. DÒ MÌN KIM CƯƠNG (Mines 5x5)
// =====================================================================
const dominSessions = sessionStore(15 * 60_000);
const COLS_5 = ["A", "B", "C", "D", "E"];

function calcMinesMult(opened, mines) {
  let m = 0.96;
  for (let i = 0; i < opened; i++) {
    m *= (25 - i) / (25 - mines - i);
  }
  return Math.max(1.0, Math.round(m * 100) / 100);
}

export async function renderDoMinCard({ userName, mines, opened, hitMine, mult, bet, payout, status, balance }) {
  const W = 900, H = 580;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const lost = status === "BOOM";
  const cashed = status === "CASHED";
  drawBackdrop(c, W, H, lost ? "#281116" : "#0b1e1c", "#07090d", lost ? "rgba(255,92,108,0.24)" : "rgba(46,204,113,0.22)");
  drawHeader(c, W, `DÒ MÌN KIM CƯƠNG (${mines} MÌN)`, `Người chơi: ${userName} • Mở càng nhiều, nhân càng to`, lost ? "TRÚNG MÌN!" : cashed ? "ĐÃ CHỐT!" : `${mult.toFixed(2)}x`, lost ? PALETTE.crimson : PALETTE.emerald);

  // 5x5 grid
  const gx = 68, gy = 148, sz = 70, gap = 10;
  for (let r = 0; r < 5; r++) {
    c.fillStyle = PALETTE.muted;
    c.font = `700 15px ${FONT_MONO}`;
    c.textAlign = "center";
    c.fillText(String(r + 1), gx - 18, gy + r * (sz + gap) + sz / 2 + 5);
    for (let col = 0; col < 5; col++) {
      if (r === 0) {
        c.fillStyle = PALETTE.muted;
        c.fillText(COLS_5[col], gx + col * (sz + gap) + sz / 2, gy - 12);
      }
      const key = `${r},${col}`;
      const isMine = hitMine.has(key);
      const isSafe = opened.has(key);
      const x = gx + col * (sz + gap);
      const y = gy + r * (sz + gap);
      roundRect(c, x, y, sz, sz, 12);
      c.fillStyle = isMine ? "rgba(255,92,108,0.30)" : isSafe ? "rgba(46,204,113,0.26)" : "rgba(255,255,255,0.06)";
      c.fill();
      c.strokeStyle = isMine ? PALETTE.crimson : isSafe ? PALETTE.emerald : "rgba(255,255,255,0.14)";
      c.lineWidth = 2;
      c.stroke();

      if (isMine) {
        c.beginPath();
        c.arc(x + sz / 2, y + sz / 2, 16, 0, Math.PI * 2);
        c.fillStyle = PALETTE.crimson;
        c.fill();
        c.fillStyle = "#fff";
        c.font = `800 16px ${FONT_MONO}`;
        c.fillText("X", x + sz / 2, y + sz / 2 + 6);
      } else if (isSafe) {
        c.fillStyle = "#38bdf8";
        c.beginPath();
        c.moveTo(x + sz / 2, y + 14);
        c.lineTo(x + sz - 14, y + sz / 2);
        c.lineTo(x + sz / 2, y + sz - 14);
        c.lineTo(x + 14, y + sz / 2);
        c.closePath();
        c.fill();
      } else {
        c.fillStyle = "rgba(255,255,255,0.28)";
        c.font = `700 14px ${FONT_MONO}`;
        c.fillText(`${COLS_5[col]}${r + 1}`, x + sz / 2, y + sz / 2 + 5);
      }
    }
  }

  const rx = 500, rw = 360;
  drawStat(c, rx, 148, rw, 94, "HỆ SỐ HIỆN TẠI", `${mult.toFixed(2)}x (${opened.size} ô sạch)`, PALETTE.goldA);
  drawStat(c, rx, 256, rw, 94, lost ? "TIỀN MẤT" : "TIỀN THƯỞNG", lost ? `-${vnd(bet)} VNĐ` : `${vnd(payout)} VNĐ`, lost ? PALETTE.crimson : PALETTE.emerald);
  drawStat(c, rx, 364, rw, 94, "SỐ DƯ VÍ GAME", balance != null ? `${vnd(balance)} VNĐ` : "Đang mở ô...", PALETTE.cyan);

  drawFooter(c, W, H, status === "PLAY" ? "Nhắn tọa độ (vd: a1, c3) để mở ô | 'chot' để thu tiền!" : "Chơi ván mới: !domin <tiền> [số_mìn 1-10]", PALETTE.goldA);
  return saveCanvas(canvas, "domin");
}

function parseCell5(txt) {
  const m = /^([a-e])([1-5])$/i.exec(txt.trim());
  if (!m) return null;
  return { r: Number(m[2]) - 1, col: COLS_5.indexOf(m[1].toUpperCase()), label: `${m[1].toUpperCase()}${m[2]}` };
}

async function processDoMinAction(ctx, raw) {
  const s = dominSessions.get(ctx.uid);
  if (!s) return false;
  const text = norm(raw);
  if (["chot", "chốt", "rut", "rút", "dung", "dừng", "stop"].includes(text)) {
    if (s.opened.size === 0) {
      await ctx.fail("Mở ít nhất 1 ô trước khi chốt (hoặc mở ô a1..e5)!");
      return true;
    }
    dominSessions.delete(ctx.uid);
    const mult = calcMinesMult(s.opened.size, s.mines.size);
    const payout = Math.floor(s.bet * mult);
    const delta = payout - s.bet;
    const next = await changeCoins(ctx.uid, payout, { win: delta > 0, xp: 15 + s.opened.size * 5, name: nameOf(ctx) });
    const caption = `💎 DÒ MÌN — CHỐT THÀNH CÔNG (${mult.toFixed(2)}x)!\n• Nhận: +${fmtCoins(payout)} (Lời ${fmtCoins(delta)})\n• Số dư: ${fmtCoins(next.coins)}`;
    await sendGameCanvas(ctx, () => renderDoMinCard({ userName: nameOf(ctx), mines: s.mines.size, opened: s.opened, hitMine: s.mines, mult, bet: s.bet, payout, status: "CASHED", balance: next.coins }), caption);
    return true;
  }

  const cell = parseCell5(text);
  if (!cell) return false;
  const key = `${cell.r},${cell.col}`;
  if (s.opened.has(key)) {
    await ctx.fail(`Ô ${cell.label} đã mở rồi! Chọn ô khác hoặc nhắn 'chot'.`);
    return true;
  }
  s.ts = Date.now();
  if (s.mines.has(key)) {
    dominSessions.delete(ctx.uid);
    const next = await changeCoins(ctx.uid, 0, { loss: true, xp: 4, name: nameOf(ctx) });
    const caption = `💣 BÙM! Ô ${cell.label} CÓ MÌN!\n• Mất cược ${fmtCoins(s.bet)} | Số dư: ${fmtCoins(next.coins)}`;
    await sendGameCanvas(ctx, () => renderDoMinCard({ userName: nameOf(ctx), mines: s.mines.size, opened: s.opened, hitMine: s.mines, mult: 0, bet: s.bet, payout: 0, status: "BOOM", balance: next.coins }), caption);
    return true;
  }

  s.opened.add(key);
  const mult = calcMinesMult(s.opened.size, s.mines.size);
  const payout = Math.floor(s.bet * mult);
  if (s.opened.size >= 25 - s.mines.size) {
    dominSessions.delete(ctx.uid);
    const next = await changeCoins(ctx.uid, payout, { win: true, xp: 80, name: nameOf(ctx) });
    const caption = `💎 PHÁ ĐẢO BÀN MÌN (${mult.toFixed(2)}x)!\n• Nhận trọn: +${fmtCoins(payout)} | Số dư: ${fmtCoins(next.coins)}`;
    await sendGameCanvas(ctx, () => renderDoMinCard({ userName: nameOf(ctx), mines: s.mines.size, opened: s.opened, hitMine: s.mines, mult, bet: s.bet, payout, status: "CASHED", balance: next.coins }), caption);
    return true;
  }

  const caption = `💎 Ô ${cell.label} AN TOÀN! Hệ số: ${mult.toFixed(2)}x (Thưởng: ${fmtCoins(payout)})\n👉 Nhắn tọa độ tiếp (a1..e5) hoặc 'chot' để rút!`;
  await sendGameCanvas(ctx, () => renderDoMinCard({ userName: nameOf(ctx), mines: s.mines.size, opened: s.opened, hitMine: new Set(), mult, bet: s.bet, payout, status: "PLAY", balance: null }), caption);
  return true;
}

async function doMinCommand(ctx) {
  const arg0 = norm(ctx.args[0]);
  if (dominSessions.has(ctx.uid) && (await processDoMinAction(ctx, arg0))) return;
  if (dominSessions.has(ctx.uid)) return ctx.fail("Bạn đang có bàn Dò Mìn! Nhắn tọa độ (vd: a1) hoặc 'chot'.");

  const { bet } = await resolveBet(ctx, ctx.args[0], 1000, "Dò Mìn Kim Cương");
  const mineCount = Math.min(10, Math.max(1, parseInt(ctx.args[1], 10) || 3));
  await changeCoins(ctx.uid, -bet, { name: nameOf(ctx) });

  const mines = new Set();
  while (mines.size < mineCount) mines.add(`${rand(5)},${rand(5)}`);
  dominSessions.set(ctx.uid, { bet, mines, opened: new Set(), ts: Date.now() });

  const caption = `💣 DÒ MÌN KIM CƯƠNG (${mineCount} mìn • Cược ${fmtCoins(bet)})\n👉 Nhắn tọa độ ô từ A1 đến E5 để mở (vd: b3) | 'chot' để thu tiền!`;
  return sendGameCanvas(ctx, () => renderDoMinCard({ userName: nameOf(ctx), mines: mineCount, opened: new Set(), hitMine: new Set(), mult: 1.0, bet, payout: bet, status: "PLAY", balance: null }), caption);
}

export async function handleActiveCasinoVip(ctx, raw) {
  const t = norm(raw);
  if (!t || t.length > 16) return false;
  if (crashSessions.has(ctx.uid) && ["bay", "tiep", "tiếp", "len", "lên", "chot", "chốt", "rut", "rút", "dung", "dừng", "stop"].includes(t)) {
    return processCrashAction(ctx, t);
  }
  if (dominSessions.has(ctx.uid) && (parseCell5(t) || ["chot", "chốt", "rut", "rút", "dung", "dừng", "stop"].includes(t))) {
    return processDoMinAction(ctx, t);
  }
  return false;
}

export const COMMANDS = {
  nohu: { run: noHuCommand, cat: "game", cooldown: 3, role: "user", short: "nh", aliases: ["nh", "slot", "quayhu", "jackpot"], usage: "{p}nohu [tiền]", desc: "[Cần ĐK] Slot 3x3 Nổ Hũ Jackpot Video" },
  roulette: { run: rouletteCommand, cat: "game", cooldown: 3, role: "user", short: "rl", aliases: ["rl", "rol", "vongquaycasino"], usage: "{p}roulette <do|den|chan|le|0..36> <tiền>", desc: "[Cần ĐK] Roulette Châu Âu Video (x35)" },
  xocdia: { run: xocDiaCommand, cat: "game", cooldown: 3, role: "user", short: "xd", aliases: ["xd"], usage: "{p}xocdia <chan|le|4do|4trang|3do|3trang> <tiền>", desc: "[Cần ĐK] Xóc Đĩa 4 quân vị Video" },
  crash: { run: crashCommand, cat: "game", cooldown: 2, role: "user", short: "tl", aliases: ["tl", "tenlua", "phi"], usage: "{p}crash <tiền> [auto_x]", desc: "[Cần ĐK] Tên Lửa Crash Video nhân hệ số" },
  domin: { run: doMinCommand, cat: "game", cooldown: 2, role: "user", short: "dmin", aliases: ["dmin", "mines", "bom"], usage: "{p}domin <tiền> [số_mìn 1-10]", desc: "[Cần ĐK] Dò Mìn Kim Cương 5x5 cực VIP" },
};
