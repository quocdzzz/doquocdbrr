// Shared visual FX primitives + dramatic animated video scenes for Casino, Dice, Egg, Lotto & Card games.
import {
  drawBackdrop,
  drawFooter,
  drawHeader,
  drawPanel,
  drawPill,
  drawPlayingCard,
  drawProgressBar,
  fit,
  FONT_MONO,
  FONT_UI,
  PALETTE,
  roundRect,
  sendGameVideo,
} from "./game-canvas-extra.js";
import { drawBauCuaSymbol, drawDie3D, drawRpsSymbol } from "./game-canvas.js";
import { drawFireworkBurst, drawGoldCoin3D } from "./canvas-fx.js";
import { formatShortMoney } from "./money.js";

export const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));
export const easeOutCubic = (t) => 1 - Math.pow(1 - clamp01(t), 3);
export const easeOutBack = (t) => {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

/** Deterministic pseudo-random helper for flicker-free particle animations across frames. */
export const hash01 = (seed) => {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
};

export function drawCameraShake(c, f, intensity = 0) {
  if (intensity <= 0.1) return;
  const dx = Math.sin(f * 2.9) * intensity;
  const dy = Math.cos(f * 3.7) * intensity * 0.7;
  c.translate(dx, dy);
}

export function drawShockwave(c, cx, cy, t, maxR, color = PALETTE.goldA, lineW = 4) {
  if (t <= 0 || t >= 1) return;
  const r = 8 + easeOutCubic(t) * maxR;
  c.save();
  c.shadowColor = color;
  c.shadowBlur = 14;
  c.globalAlpha = (1 - t) * 0.9;
  c.strokeStyle = color;
  c.lineWidth = Math.max(1.2, lineW * (1 - t * 0.55));
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.stroke();

  // Secondary inner hot-white echo ring
  if (r > 18) {
    c.globalAlpha = (1 - t) * 0.55;
    c.strokeStyle = "#ffffff";
    c.lineWidth = Math.max(1, lineW * 0.45 * (1 - t * 0.5));
    c.beginPath();
    c.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
    c.stroke();
  }
  c.restore();
}

export function drawBurstRays(c, cx, cy, f, radius, color = PALETTE.goldA, rays = 12) {
  c.save();
  c.translate(cx, cy);
  c.rotate(f * 0.055);
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const g = c.createRadialGradient(0, 0, 4, 0, 0, radius);
    g.addColorStop(0, color);
    g.addColorStop(0.55, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, radius, a - 0.09, a + 0.09);
    c.closePath();
    c.fillStyle = g;
    c.globalAlpha = 0.20 + 0.08 * Math.sin(f * 0.35 + i);
    c.fill();
  }
  // Soft central starburst core
  const core = c.createRadialGradient(0, 0, 2, 0, 0, radius * 0.36);
  core.addColorStop(0, "rgba(255,255,255,0.45)");
  core.addColorStop(1, "rgba(255,255,255,0)");
  c.globalAlpha = 1;
  c.fillStyle = core;
  c.beginPath();
  c.arc(0, 0, radius * 0.36, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

export function drawImpactSparks(c, cx, cy, t, color = "#fde047", count = 12, spread = 85) {
  if (t <= 0 || t >= 1) return;
  c.save();
  c.lineCap = "round";
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + hash01(i * 7) * 0.5;
    const speed = 0.55 + hash01(i * 13) * 0.65;
    const dist = easeOutCubic(t) * spread * speed;
    const prevDist = Math.max(0, dist - (1 - t) * 20 * speed);
    const sx = cx + Math.cos(angle) * dist;
    const sy = cy + Math.sin(angle) * dist + t * t * 18;
    const px = cx + Math.cos(angle) * prevDist;
    const py = cy + Math.sin(angle) * prevDist + Math.max(0, t - 0.08) * Math.max(0, t - 0.08) * 18;
    const sz = Math.max(1.5, (1 - t) * (3.8 + hash01(i * 19) * 2.8));

    // Glowing streak trail
    c.globalAlpha = (1 - t) * 0.85;
    c.strokeStyle = i % 2 === 0 ? color : "#ffffff";
    c.lineWidth = Math.max(1.2, sz * 0.72);
    c.beginPath();
    c.moveTo(px, py);
    c.lineTo(sx, sy);
    c.stroke();

    // Bright spark head
    c.globalAlpha = 1 - t;
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.arc(sx, sy, sz * 0.55, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

const CONFETTI_COLORS = ["#fbbf24", "#fb7185", "#34d399", "#38bdf8", "#f97316", "#fde047", "#ffffff"];
export function drawConfetti(c, f, startF, W, H, count = 28) {
  if (f < startF) return;
  const age = f - startF;
  c.save();
  // Royal Multi-color Fireworks bursts on win/reveal!
  const fw1 = (age % 18) / 18;
  const fw2 = ((age + 6) % 18) / 18;
  const fw3 = ((age + 12) % 18) / 18;
  drawFireworkBurst(c, W * 0.18, H * 0.30, fw1, 86, "#fbbf24", 16);
  drawFireworkBurst(c, W * 0.82, H * 0.28, fw2, 90, "#fb7185", 16);
  if (age > 4) drawFireworkBurst(c, W * 0.50, H * 0.22, fw3, 82, "#34d399", 14);

  // Falling 3D 24K Gold Coins + shimmering metallic ribbons
  for (let i = 0; i < count; i++) {
    const x0 = hash01(i * 11 + 3) * W;
    const speedY = 4.6 + hash01(i * 17 + 9) * 6.5;
    const sway = Math.sin(age * 0.34 + i) * 18;
    const y = ((age * speedY + hash01(i * 23) * 60) % (H + 28)) - 14;
    const x = x0 + sway;
    if (i % 6 === 0) {
      drawGoldCoin3D(c, x, y, 9 + (i % 3) * 2, "₫");
      continue;
    }
    const flip = Math.cos(age * 0.45 + i * 1.7);
    c.save();
    c.translate(x, y);
    c.rotate(age * 0.24 + i);
    c.scale(1, Math.max(0.22, Math.abs(flip)));
    c.fillStyle = Math.abs(flip) > 0.88 ? "#ffffff" : CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    c.globalAlpha = 0.90;
    c.fillRect(-5, -2.8, 10, 5.6);
    c.restore();
  }
  c.restore();
}

function drawShakerBowl(c, cx, cy, liftRatio = 0, shakeX = 0, shakeY = 0) {
  const liftY = easeOutCubic(liftRatio) * 118;
  const alpha = liftRatio > 0.7 ? Math.max(0, 1 - (liftRatio - 0.7) / 0.3) : 1;
  if (alpha <= 0.02) return;
  c.save();
  c.globalAlpha = alpha;

  // Dynamic ground shadow beneath the bowl
  const shadowScale = Math.max(0.45, 1 - liftRatio * 0.55);
  c.beginPath();
  c.ellipse(cx + shakeX * 0.5, cy + 28, 86 * shadowScale, 18 * shadowScale, 0, 0, Math.PI * 2);
  c.fillStyle = `rgba(0,0,0,${(0.45 * shadowScale).toFixed(2)})`;
  c.fill();

  c.translate(cx + shakeX, cy - liftY + shakeY);
  // Royal porcelain & gold dome bowl (inverted)
  const bg = c.createRadialGradient(-26, -32, 8, 0, 0, 98);
  bg.addColorStop(0, "#ffffff");
  bg.addColorStop(0.55, "#e2e8f0");
  bg.addColorStop(0.85, "#64748b");
  bg.addColorStop(1, "#334155");
  c.fillStyle = bg;
  c.beginPath();
  c.arc(0, 18, 86, Math.PI, 0);
  c.closePath();
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 3.5;
  c.stroke();

  // Gold filigree decorative band across dome
  c.beginPath();
  c.ellipse(0, -14, 79, 10, 0, Math.PI, 0, true);
  c.strokeStyle = "rgba(253,224,141,0.75)";
  c.lineWidth = 2.2;
  c.stroke();

  // Specular porcelain crescent sheen
  c.beginPath();
  c.ellipse(-30, -28, 18, 8, -0.5, 0, Math.PI * 2);
  c.fillStyle = "rgba(255,255,255,0.52)";
  c.fill();

  // Rim ellipse
  c.beginPath();
  c.ellipse(0, 18, 86, 16, 0, 0, Math.PI * 2);
  const rimG = c.createLinearGradient(-86, 18, 86, 18);
  rimG.addColorStop(0, "#94a3b8");
  rimG.addColorStop(0.5, "#f8fafc");
  rimG.addColorStop(1, "#94a3b8");
  c.fillStyle = rimG;
  c.fill();
  c.strokeStyle = PALETTE.goldB;
  c.lineWidth = 3;
  c.stroke();

  // Top golden finial knob
  const knobG = c.createRadialGradient(-4, -72, 2, 0, -68, 14);
  knobG.addColorStop(0, "#fff8d6");
  knobG.addColorStop(0.6, "#fbbf24");
  knobG.addColorStop(1, "#b45309");
  c.beginPath();
  c.arc(0, -68, 13, 0, Math.PI * 2);
  c.fillStyle = knobG;
  c.fill();
  c.strokeStyle = "#fef3c7";
  c.lineWidth = 1.5;
  c.stroke();
  c.restore();
}

const fmtVnd = (n) => formatShortMoney(n);

// =====================================================================
// 1. ĐẬP TRỨNG MAY MẮN (^daptrung) — HAMMER SMASH VIDEO
// =====================================================================
function drawHammer(c, x, y, angleRad) {
  c.save();
  c.translate(x, y);
  c.rotate(angleRad);
  // Handle
  roundRect(c, -6, -8, 12, 68, 5);
  c.fillStyle = "#b45309";
  c.fill();
  c.strokeStyle = "#fde68a";
  c.lineWidth = 1.5;
  c.stroke();
  // Golden mallet head
  roundRect(c, -28, -32, 56, 28, 8);
  const hg = c.createLinearGradient(-28, -32, 28, -4);
  hg.addColorStop(0, "#fef08a");
  hg.addColorStop(1, "#d97706");
  c.fillStyle = hg;
  c.fill();
  c.strokeStyle = "#ffffff";
  c.lineWidth = 2;
  c.stroke();
  c.restore();
}

function drawEggVideoFrame(c, f, total, W, H, { eggs, chosenIdx, mult, delta, balance }) {
  const SMASH_F = 20;
  const ALL_REVEAL_F = 33;
  const smashed = f >= SMASH_F;
  const allRevealed = f >= ALL_REVEAL_F;
  const won = delta > 0;
  const shakeAmt = f >= SMASH_F && f <= SMASH_F + 5 ? (SMASH_F + 5 - f) * 1.8 : 0;

  c.save();
  drawCameraShake(c, f, shakeAmt);
  drawBackdrop(
    c, W, H,
    smashed && mult >= 5 ? "#332107" : "#1f150c",
    "#08070b",
    smashed ? (mult >= 3 ? "rgba(253,224,141,0.34)" : won ? "rgba(46,204,113,0.24)" : "rgba(255,92,108,0.22)") : "rgba(251,191,36,0.18)",
  );

  const badge = !smashed
    ? `NHẮM QUẢ #${chosenIdx + 1}...`
    : mult >= 5 ? "TRỨNG VÀNG x5!" : mult === 0 ? "TRỨNG THỐI x0!" : `TRÚNG x${mult}!`;
  const badgeCol = !smashed ? PALETTE.amber : mult >= 3 ? PALETTE.goldA : won ? PALETTE.emerald : PALETTE.crimson;
  drawHeader(c, W, "ĐẬP TRỨNG MAY MẮN VIP", `Chọn Quả #${chosenIdx + 1} • Hệ số từ x0 đến x5`, badge, badgeCol);

  const xs = [130, 320, 510];
  const cy = 216;
  if (smashed && won) {
    drawBurstRays(c, xs[chosenIdx], cy - 10, f, 120, mult >= 5 ? "#fbbf24" : "#2ecc71", 10);
  }

  eggs.forEach((m, i) => {
    const cx = xs[i];
    const isPick = i === chosenIdx;
    const isOpen = (isPick && smashed) || allRevealed;
    const wobble = !smashed ? Math.sin(f * 0.45 + i * 2) * (isPick ? 0.08 : 0.03) : 0;

    // Pedestal panel
    roundRect(c, cx - 76, cy - 82, 152, 160, 18);
    c.fillStyle = isPick ? "rgba(253,224,141,0.12)" : "rgba(255,255,255,0.04)";
    c.fill();
    c.strokeStyle = isPick
      ? (isOpen ? (m >= 3 ? PALETTE.goldA : m > 0 ? PALETTE.emerald : PALETTE.crimson) : PALETTE.goldA)
      : "rgba(255,255,255,0.12)";
    c.lineWidth = isPick ? 3 : 1.5;
    c.stroke();

    // Egg body
    c.save();
    c.translate(cx, cy - 10);
    c.rotate(wobble);
    c.beginPath();
    c.ellipse(0, 0, 36, 46, 0, 0, Math.PI * 2);
    const eg = c.createRadialGradient(-10, -14, 4, 0, 0, 48);
    if (!isOpen) {
      eg.addColorStop(0, isPick ? "#fef08a" : "#fff7ed");
      eg.addColorStop(1, isPick ? "#d97706" : "#d6c5b3");
    } else if (m >= 5) {
      eg.addColorStop(0, "#fef9c3");
      eg.addColorStop(1, "#ca8a04");
    } else if (m === 0) {
      eg.addColorStop(0, "#64748b");
      eg.addColorStop(1, "#1e293b");
    } else {
      eg.addColorStop(0, "#ecfdf5");
      eg.addColorStop(1, "#6ee7b7");
    }
    c.fillStyle = eg;
    c.fill();
    c.strokeStyle = isOpen ? "#111827" : "rgba(255,255,255,0.3)";
    c.lineWidth = 2;
    c.stroke();

    if (isOpen) {
      // Crack zigzag
      c.strokeStyle = "#111827";
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(-28, -8); c.lineTo(-8, 4); c.lineTo(8, -10); c.lineTo(28, 2);
      c.stroke();
      c.fillStyle = m === 0 ? "#ffffff" : "#0f172a";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = `900 22px ${FONT_MONO}`;
      c.fillText(`x${m}`, 0, 14);
    } else {
      c.fillStyle = "#0f172a";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = `900 26px ${FONT_MONO}`;
      c.fillText("?", 0, 2);
    }
    c.restore();

    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillStyle = isPick ? PALETTE.goldA : PALETTE.muted;
    c.font = `700 13px ${FONT_UI}`;
    c.fillText(isPick ? `QUẢ #${i + 1} (CHỌN)` : `Quả #${i + 1}`, cx, cy + 62);
  });

  // Mallet windup & smash animation onto chosen egg
  if (f <= SMASH_F + 6) {
    const tx = xs[chosenIdx] + 24;
    let angle = -0.85;
    let ty = cy - 72;
    if (f < SMASH_F - 4) {
      angle = -0.75 - Math.sin((f / (SMASH_F - 4)) * Math.PI * 0.5) * 0.55;
    } else if (f <= SMASH_F) {
      const p = (f - (SMASH_F - 4)) / 4;
      angle = -1.3 + easeOutCubic(p) * 1.45;
      ty = cy - 72 + easeOutCubic(p) * 30;
    } else {
      angle = 0.15 - (f - SMASH_F) * 0.05;
      ty = cy - 42;
    }
    drawHammer(c, tx, ty, angle);
  }

  // Impact burst or stink cloud at chosen egg
  if (smashed && f < SMASH_F + 14) {
    const t = (f - SMASH_F) / 14;
    drawShockwave(c, xs[chosenIdx], cy - 10, t, 96, mult === 0 ? "#84cc16" : PALETTE.goldA);
    drawImpactSparks(c, xs[chosenIdx], cy - 10, t, mult === 0 ? "#84cc16" : "#fde047", 14, 95);
  }

  if (smashed && won) drawConfetti(c, f, SMASH_F, W, H, mult >= 5 ? 34 : 20);

  const footerText = allRevealed
    ? `${delta >= 0 ? `THẮNG +${fmtVnd(delta)}` : `MẤT -${fmtVnd(-delta)}`} VNĐ  •  Ví: ${fmtVnd(balance)} VNĐ`
    : smashed
      ? `Mở Quả #${chosenIdx + 1}: Hệ số x${mult}! Đang mở 2 quả còn lại...`
      : `Đang vung búa đập Quả #${chosenIdx + 1}...`;
  drawFooter(c, W, H, footerText, allRevealed ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.goldA);
  c.restore();
}

export function sendEggSmashVideo(ctx, { eggs, chosenIdx, mult, delta, balance, caption, fallbackRenderFn }) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 50,
    prefix: "daptrung",
    caption,
    drawFrame: (c, f, total, W, H) => drawEggVideoFrame(c, f, total, W, H, { eggs, chosenIdx, mult, delta, balance }),
    sfx: (m) => {
      m.drumroll(0.05, 1.38, 0.22);
      m.impact(1.52, 1.35);
      m.noise(1.52, 0.22, 0.28, 2.5, 0.6);
      if (mult >= 1) m.fanfare(1.75, 0.25);
      else m.sad(1.75, 0.22);
      m.pop(2.55, 580, 0.18);
    },
    fallbackRenderFn,
  });
}

// =====================================================================
// 2. TÀI XỈU 3D VIDEO (^taixiu — Solo & Group)
// =====================================================================
function drawTaiXiuVideoFrame(c, f, total, W, H, data) {
  const { dice, sum, label, choice, won, delta, balance, history = [], headline, results = [], totalPot = 0, isGroup = false } = data;
  const LIFT_F = 16;
  const STOP_FRAMES = [26, 30, 34];
  const settled = f >= 35;

  drawBackdrop(c, W, H, "#13241a", "#070c09", settled && (won || isGroup) ? "rgba(46,204,113,0.24)" : "rgba(253,224,141,0.18)");
  const badge = !settled ? "ĐANG LẮC..." : (headline || label);
  const badgeCol = !settled ? PALETTE.amber : isGroup ? PALETTE.goldA : won ? PALETTE.emerald : PALETTE.crimson;
  drawHeader(
    c, W,
    isGroup ? "MỞ BÁT SÒNG TÀI XỈU" : "TÀI XỈU 3D CASINO",
    isGroup ? `Tổng cược sòng: ${fmtVnd(totalPot)} VNĐ` : `Bạn đặt: ${choice}`,
    badge,
    badgeCol,
  );

  // Felt table
  roundRect(c, 36, 120, W - 72, 154, 22);
  const felt = c.createLinearGradient(36, 120, 36, 274);
  felt.addColorStop(0, "rgba(20, 74, 48, 0.90)");
  felt.addColorStop(1, "rgba(10, 38, 24, 0.95)");
  c.fillStyle = felt;
  c.fill();
  c.strokeStyle = settled && label.includes("BÃO") ? PALETTE.goldA : settled && won ? PALETTE.emerald : PALETTE.goldB;
  c.lineWidth = 2.5;
  c.stroke();

  const xs = [170, 320, 470];
  dice.forEach((finalVal, i) => {
    const sf = STOP_FRAMES[i];
    const spinning = f < sf;
    const val = spinning ? ((f * 3 + i * 2) % 6) + 1 : finalVal;
    const bounce = !spinning && f < sf + 4 ? Math.sin(((f - sf) / 4) * Math.PI) * -10 : 0;
    const jx = spinning && f >= LIFT_F ? Math.sin(f * 1.9 + i) * 6 : 0;
    const jy = spinning && f >= LIFT_F ? Math.cos(f * 2.3 + i) * 5 : bounce;
    drawDie3D(c, xs[i] + jx, 196 + jy, 84, val, settled && (won || label.includes("BÃO")) ? "rgba(46,204,113,0.45)" : null);
    if (!spinning && f < sf + 8) {
      drawShockwave(c, xs[i], 196, (f - sf) / 8, 56, PALETTE.goldA, 2.5);
    }
  });

  // Shaker bowl covering dice during shake, then lifting off
  if (f < LIFT_F + 10) {
    const shakeAmt = f < LIFT_F ? Math.sin(f * 2.4) * 14 : 0;
    const shakeY = f < LIFT_F ? Math.cos(f * 3.1) * 5 : 0;
    const liftRatio = f < LIFT_F ? 0 : (f - LIFT_F) / 10;
    drawShakerBowl(c, W / 2, 196, liftRatio, shakeAmt, shakeY);
    if (f < LIFT_F) {
      drawShakerBowl(c, W / 2 - 140, 196, 0, shakeAmt * 0.7, shakeY);
      drawShakerBowl(c, W / 2 + 140, 196, 0, shakeAmt * 0.7, shakeY);
    }
  }

  // Bottom readout: sum + result or group top rows
  if (settled) {
    if (won || (isGroup && results.some((r) => r.net > 0))) drawConfetti(c, f, 35, W, H, 22);
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    if (isGroup) {
      const top = results.slice(0, 2).map((r) => `${r.name}: ${r.net > 0 ? `+${fmtVnd(r.net)}` : r.net === 0 ? "Hòa" : `-${fmtVnd(-r.net)}`}đ`).join("  |  ");
      c.fillStyle = PALETTE.goldA;
      c.font = `800 20px ${FONT_MONO}`;
      c.fillText(`${sum} ĐIỂM (${label})`, W / 2, 304);
      drawFooter(c, W, H, top || `Kết quả: ${headline}`, PALETTE.emerald);
    } else {
      c.fillStyle = won ? PALETTE.emerald : PALETTE.crimson;
      c.font = `800 22px ${FONT_MONO}`;
      c.fillText(`${sum} ĐIỂM (${label})  •  ${won ? `THẮNG +${fmtVnd(delta)}` : `THUA -${fmtVnd(-delta)}`} VNĐ`, W / 2, 304);
      const histTail = history.length ? `Cầu: ${history.slice(-8).join("-")}` : "";
      drawFooter(c, W, H, `Số dư: ${fmtVnd(balance)} VNĐ${histTail ? `  •  ${histTail}` : ""}`, PALETTE.goldA);
    }
  } else {
    drawFooter(c, W, H, f < LIFT_F ? "Đang lắc bát..." : "Đang mở bát xem 3 viên xí ngầu...", PALETTE.amber);
  }
}

export function sendTaiXiuVideo(ctx, data, caption, fallbackRenderFn) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 48,
    prefix: "taixiu",
    caption,
    drawFrame: (c, f, total, W, H) => drawTaiXiuVideoFrame(c, f, total, W, H, data),
    sfx: (m) => {
      m.rattle(0.05, 1.15, 16, 0.22);
      m.pop(1.25, 390, 0.24);
      m.tick(2.0, 920, 0.25);
      m.tick(2.3, 1020, 0.25);
      m.tick(2.6, 1140, 0.28);
      if (data.won || (data.isGroup && data.results?.some((r) => r.net > 0))) m.fanfare(2.75, 0.24);
      else m.sad(2.75, 0.20);
    },
    fallbackRenderFn,
  });
}

// =====================================================================
// 3. BẦU CUA TÔM CÁ VIDEO (^baucua — Solo & Group)
// =====================================================================
const BC_KEYS = ["bau", "cua", "tom", "ca", "ga", "nai"];
const BC_NAMES = { bau: "BẦU", cua: "CUA", tom: "TÔM", ca: "CÁ", ga: "GÀ", nai: "NAI" };

function drawBauCuaVideoFrame(c, f, total, W, H, data) {
  const { rolls, pickedKey = "", pickedName = "", hits = 0, delta = 0, balance = 0, headline = "", results = [], totalPot = 0, isGroup = false } = data;
  const LIFT_F = 16;
  const STOP_FRAMES = [25, 30, 34];
  const settled = f >= 35;
  const won = isGroup ? results.some((r) => r.net > 0) : hits > 0;

  drawBackdrop(c, W, H, "#2a1014", "#0e0608", settled && won ? "rgba(253,224,141,0.28)" : "rgba(255,92,108,0.20)");
  drawHeader(
    c, W,
    isGroup ? "MỞ BÁT SÒNG BẦU CUA" : "BẦU CUA TÔM CÁ",
    isGroup ? `Tổng cược: ${fmtVnd(totalPot)} VNĐ` : `Bạn đặt: ${pickedName.toUpperCase()}`,
    !settled ? "ĐANG LẮC..." : isGroup ? headline : hits > 0 ? `TRÚNG ${hits} MẶT!` : "TRƯỢT RỒI",
    !settled ? PALETTE.amber : won ? PALETTE.emerald : PALETTE.crimson,
  );

  // Festive red tray
  roundRect(c, 36, 120, W - 72, 156, 22);
  const tray = c.createLinearGradient(36, 120, W - 36, 276);
  tray.addColorStop(0, "rgba(128, 22, 32, 0.90)");
  tray.addColorStop(1, "rgba(64, 10, 18, 0.94)");
  c.fillStyle = tray;
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 2.5;
  c.stroke();

  const xs = [150, 320, 490];
  rolls.forEach((roll, i) => {
    const sf = STOP_FRAMES[i];
    const spinning = f < sf;
    const key = spinning ? BC_KEYS[(f * 2 + i * 2) % 6] : roll.key;
    const match = !spinning && !isGroup && key === pickedKey;
    const cx = xs[i], cy = 198;
    const jy = !spinning && f < sf + 4 ? Math.sin(((f - sf) / 4) * Math.PI) * -9 : 0;

    roundRect(c, cx - 64, cy - 58 + jy, 128, 116, 18);
    c.fillStyle = match ? "#fff9e6" : "#f5efe6";
    c.fill();
    c.strokeStyle = match ? PALETTE.emerald : PALETTE.goldB;
    c.lineWidth = match ? 4.5 : 2.5;
    c.stroke();

    drawBauCuaSymbol(c, key, cx, cy - 10 + jy, 34);
    c.fillStyle = match ? "#15803d" : "#1f2937";
    c.font = `800 16px ${FONT_UI}`;
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillText(BC_NAMES[key] || key.toUpperCase(), cx, cy + 46 + jy);

    if (match && f >= sf) {
      drawShockwave(c, cx, cy, ((f - sf) % 10) / 10, 74, PALETTE.emerald, 3);
    }
  });

  if (f < LIFT_F + 9) {
    const sx = f < LIFT_F ? Math.sin(f * 2.5) * 14 : 0;
    const sy = f < LIFT_F ? Math.cos(f * 3.2) * 5 : 0;
    const liftRatio = f < LIFT_F ? 0 : (f - LIFT_F) / 9;
    drawShakerBowl(c, W / 2, 198, liftRatio, sx, sy);
  }

  if (settled) {
    if (won) drawConfetti(c, f, 35, W, H, 22);
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    const line = isGroup
      ? results.slice(0, 2).map((r) => `${r.name}: ${r.net > 0 ? `+${fmtVnd(r.net)}` : `-${fmtVnd(-r.net)}`}đ`).join("  |  ")
      : `${won ? `THẮNG +${fmtVnd(delta)}` : `THUA -${fmtVnd(-delta)}`} VNĐ  •  Ví: ${fmtVnd(balance)} VNĐ`;
    c.fillStyle = won ? PALETTE.emerald : PALETTE.crimson;
    c.font = `800 20px ${FONT_MONO}`;
    c.fillText(rolls.map((r) => BC_NAMES[r.key] || r.name).join("  •  "), W / 2, 304);
    drawFooter(c, W, H, line, won ? PALETTE.emerald : PALETTE.goldA);
  } else {
    drawFooter(c, W, H, f < LIFT_F ? "Đang xóc bầu cua..." : "Mở bát linh vật!", PALETTE.goldA);
  }
}

export function sendBauCuaVideo(ctx, data, caption, fallbackRenderFn) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 48,
    prefix: "baucua",
    caption,
    drawFrame: (c, f, total, W, H) => drawBauCuaVideoFrame(c, f, total, W, H, data),
    sfx: (m) => {
      m.rattle(0.05, 1.15, 14, 0.22);
      m.pop(1.25, 420, 0.24);
      m.pop(1.92, 540, 0.22);
      m.pop(2.30, 620, 0.22);
      m.pop(2.60, 700, 0.25);
      const won = data.isGroup ? data.results?.some((r) => r.net > 0) : data.hits > 0;
      if (won) m.fanfare(2.75, 0.24);
      else m.sad(2.75, 0.20);
    },
    fallbackRenderFn,
  });
}

// =====================================================================
// 4. CHẴN LẺ VIDEO (^chanle — Solo & Group)
// =====================================================================
function drawChanLeVideoFrame(c, f, total, W, H, data) {
  const { num, even, choiceLabel = "", won = false, jackpot = false, delta = 0, balance = 0, headline = "", results = [], totalPot = 0, isGroup = false } = data;
  const LOCK_F = 30;
  const settled = f >= LOCK_F;
  const t = clamp01(f / LOCK_F);
  const shown = settled ? num : (num + Math.round((1 - easeOutCubic(t)) * 87) + f * 3) % 100;
  const shownEven = shown % 2 === 0;
  const winGlow = isGroup ? results.some((r) => r.net > 0) : won;

  drawBackdrop(c, W, H, "#10162b", "#070912", settled && jackpot ? "rgba(253,224,141,0.34)" : "rgba(34,211,238,0.24)");
  drawHeader(
    c, W,
    isGroup ? "SÒNG CHẴN LẺ NHÓM" : "VÒNG QUAY CHẴN LẺ",
    isGroup ? `Tổng cược: ${fmtVnd(totalPot)} VNĐ` : `Bạn chọn: ${choiceLabel}`,
    !settled ? "ĐANG QUAY SỐ..." : jackpot ? "JACKPOT x2!" : even ? "SỐ CHẴN" : "SỐ LẺ",
    !settled ? PALETTE.amber : jackpot ? PALETTE.goldA : even ? PALETTE.cyan : PALETTE.violet,
  );

  // Dial on left
  const cx = 175, cy = 228, r = 82;
  c.save();
  // Rotating laser arc
  const arcAngle = settled ? 0 : f * 0.45;
  c.strokeStyle = settled ? (jackpot ? PALETTE.goldA : even ? PALETTE.cyan : PALETTE.violet) : PALETTE.cyan;
  c.lineWidth = 6;
  c.beginPath();
  c.arc(cx, cy, r + 10, arcAngle, arcAngle + Math.PI * 1.2);
  c.stroke();

  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fillStyle = "#111827";
  c.fill();
  c.strokeStyle = settled && jackpot ? PALETTE.goldA : shownEven ? PALETTE.cyan : PALETTE.violet;
  c.lineWidth = 5;
  c.stroke();
  c.restore();

  if (settled && f < LOCK_F + 12) {
    drawShockwave(c, cx, cy, (f - LOCK_F) / 12, 115, jackpot ? PALETTE.goldA : PALETTE.cyan, 4);
  }

  c.fillStyle = "#ffffff";
  c.font = `900 58px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(String(shown).padStart(2, "0"), cx, cy + 2);

  // Right info box
  drawPanel(c, 295, 134, 310, 184, settled ? (winGlow ? PALETTE.emerald : PALETTE.crimson) : PALETTE.cyan);
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText(settled ? "KẾT QUẢ QUAY SỐ" : "SỐ ĐANG CHẠY...", 450, 168);

  if (settled) {
    if (winGlow) drawConfetti(c, f, LOCK_F, W, H, jackpot ? 32 : 20);
    c.fillStyle = winGlow ? PALETTE.emerald : PALETTE.crimson;
    c.font = `800 24px ${FONT_MONO}`;
    if (isGroup) {
      c.fillText(fit(c, headline, 280), 450, 212);
      c.fillStyle = PALETTE.text;
      c.font = `700 15px ${FONT_UI}`;
      const r0 = results[0];
      c.fillText(r0 ? fit(c, `Top: ${r0.name} (${r0.net > 0 ? `+${fmtVnd(r0.net)}` : `-${fmtVnd(-r0.net)}`})`, 280) : "", 450, 250);
    } else {
      c.fillText(`${won ? "THẮNG" : "THUA"} ${delta >= 0 ? "+" : "-"}${fmtVnd(Math.abs(delta))}đ`, 450, 214);
      c.fillStyle = PALETTE.text;
      c.font = `700 17px ${FONT_UI}`;
      c.fillText(`Ví: ${fmtVnd(balance)} VNĐ`, 450, 254);
    }
    c.fillStyle = PALETTE.goldA;
    c.font = `700 13px ${FONT_UI}`;
    c.fillText(jackpot ? "NỔ SỐ ĐẶC BIỆT 00 / 99 (x2)!" : "Số 00 / 99 nhân đôi tiền thắng!", 450, 292);
  } else {
    c.fillStyle = PALETTE.goldA;
    c.font = `800 26px ${FONT_MONO}`;
    c.fillText(shownEven ? "CHẴN?" : "LẺ?", 450, 224);
    c.fillStyle = PALETTE.muted;
    c.font = `700 15px ${FONT_UI}`;
    c.fillText("Chờ chốt số...", 450, 266);
  }
}

export function sendChanLeVideo(ctx, data, caption, fallbackRenderFn) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 46,
    prefix: "chanle",
    caption,
    drawFrame: (c, f, total, W, H) => drawChanLeVideoFrame(c, f, total, W, H, data),
    sfx: (m) => {
      for (let i = 0; i < 14; i++) {
        const p = i / 13;
        const t = 0.05 + Math.pow(p, 1.35) * 2.15;
        m.tick(t, 700 + i * 35, 0.18);
      }
      m.impact(2.3, 1.0);
      const won = data.isGroup ? data.results?.some((r) => r.net > 0) : data.won;
      if (won) m.fanfare(2.45, 0.24);
      else m.sad(2.45, 0.20);
    },
    fallbackRenderFn,
  });
}

// =====================================================================
// 5. VIETLOTT POWER 6/55 VIDEO (^vietlott655)
// =====================================================================
function drawLottoBall(c, cx, cy, r, num, { match = false, special = false, scale = 1 } = {}) {
  if (scale <= 0.05) return;
  c.save();
  c.translate(cx, cy);
  c.scale(scale, scale);
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  const g = c.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r);
  if (special) { g.addColorStop(0, "#fef08a"); g.addColorStop(1, "#d97706"); }
  else if (match) { g.addColorStop(0, "#86efac"); g.addColorStop(1, "#16a34a"); }
  else { g.addColorStop(0, "#f8fafc"); g.addColorStop(1, "#94a3b8"); }
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = match || special ? "#fde08d" : "rgba(15,23,42,0.4)";
  c.lineWidth = 2;
  c.stroke();
  c.fillStyle = "#0f172a";
  c.font = `900 ${Math.round(r * 0.78)}px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(String(num).padStart(2, "0"), 0, 1);
  c.restore();
}

function drawVietlottVideoFrame(c, f, total, W, H, { picks, draw, bonus, matched, hitBonus, prize, delta, balance }) {
  const dropFrames = [6, 11, 16, 21, 26, 31, 37]; // 6 main + 1 bonus
  const settled = f >= 39;
  const won = delta > 0;
  const revealedMain = draw.filter((_, i) => f >= dropFrames[i]);
  const bonusShown = f >= dropFrames[6];

  drawBackdrop(c, W, H, "#230e1c", "#0a0810", won && settled ? "rgba(253,224,141,0.32)" : "rgba(244,63,94,0.20)");
  drawHeader(
    c, W,
    "VIETLOTT POWER 6/55",
    settled ? `Trùng ${matched}/6 số${hitBonus ? " + Đặc Biệt" : ""}` : "Đang quay lồng cầu trực tiếp...",
    settled ? prize : `ĐÃ QUAY ${revealedMain.length}/6`,
    settled && won ? PALETTE.goldA : PALETTE.cyan,
  );

  // Player ticket row
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 14px ${FONT_UI}`;
  c.fillText("VÉ CỦA BẠN:", 42, 138);
  picks.forEach((n, i) => {
    const isMatch = revealedMain.includes(n) || (bonusShown && n === bonus);
    drawLottoBall(c, 78 + i * 94, 174, 24, n, { match: isMatch });
  });

  // Result balls row
  c.textAlign = "left";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 14px ${FONT_UI}`;
  c.fillText("KẾT QUẢ QUAY SỐ (6 CHÍNH + ĐẶC BIỆT):", 42, 224);

  draw.forEach((n, i) => {
    const df = dropFrames[i];
    const bx = 70 + i * 74, by = 264;
    if (f < df) {
      c.beginPath();
      c.arc(bx, by, 23, 0, Math.PI * 2);
      c.strokeStyle = "rgba(255,255,255,0.16)";
      c.lineWidth = 2;
      c.stroke();
    } else {
      const sc = easeOutBack((f - df) / 4);
      drawLottoBall(c, bx, by, 23, n, { match: picks.includes(n), scale: sc });
      if (f - df < 7) drawShockwave(c, bx, by, (f - df) / 7, 40, picks.includes(n) ? PALETTE.emerald : PALETTE.goldA, 2);
    }
  });

  // Plus + Bonus ball
  c.fillStyle = PALETTE.goldA;
  c.font = `900 24px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("+", 520, 264);
  if (bonusShown) {
    const sc = easeOutBack((f - dropFrames[6]) / 4);
    drawLottoBall(c, 568, 264, 25, bonus, { special: true, scale: sc });
    if (f - dropFrames[6] < 8) drawShockwave(c, 568, 264, (f - dropFrames[6]) / 8, 46, PALETTE.goldA, 3);
  } else {
    c.beginPath();
    c.arc(568, 264, 25, 0, Math.PI * 2);
    c.strokeStyle = "rgba(253,224,141,0.35)";
    c.lineWidth = 2;
    c.stroke();
  }

  if (settled && won) drawConfetti(c, f, 39, W, H, 26);
  const fText = settled
    ? `${delta >= 0 ? `+${fmtVnd(delta)}` : `-${fmtVnd(-delta)}`} VNĐ  •  Số dư: ${fmtVnd(balance)} VNĐ`
    : "Chờ các quả bóng vàng lăn ra...";
  drawFooter(c, W, H, fText, settled ? (delta >= 0 ? PALETTE.emerald : PALETTE.crimson) : PALETTE.goldA);
}

export function sendVietlottVideo(ctx, data, caption, fallbackRenderFn) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 54,
    prefix: "vietlott",
    caption,
    drawFrame: (c, f, total, W, H) => drawVietlottVideoFrame(c, f, total, W, H, data),
    sfx: (m) => {
      m.rattle(0.05, 0.4, 18, 0.16);
      [6, 11, 16, 21, 26, 31, 37].forEach((fr, i) => m.pop(fr / 13, 440 + i * 70, 0.24));
      if (data.delta > 0) m.fanfare(3.05, 0.25);
      else m.sad(3.05, 0.18);
    },
    fallbackRenderFn,
  });
}

// =====================================================================
// 6. KÉO BÚA BAO VIDEO (^keobuabao)
// =====================================================================
function drawRpsVideoFrame(c, f, total, W, H, { userName, userPick, botPick, result, rewardNote }) {
  const REVEAL_F = 21;
  const revealed = f >= REVEAL_F;
  const col = !revealed ? PALETTE.amber : result === "THẮNG" ? PALETTE.emerald : result === "HÒA" ? PALETTE.goldA : PALETTE.crimson;
  const shakeAmt = f >= REVEAL_F && f <= REVEAL_F + 4 ? (REVEAL_F + 4 - f) * 1.6 : 0;

  c.save();
  drawCameraShake(c, f, shakeAmt);
  drawBackdrop(c, W, H, "#13172a", "#080a12", `${col}30`);

  const beat = f < 7 ? "OẲN..." : f < 14 ? "TÙ..." : f < REVEAL_F ? "TÌ!!" : result;
  drawHeader(c, W, "OẲN TÙ TÌ — KÉO BÚA BAO", `${userName} vs BOT AI`, beat, col);

  // Pumping vertical bounce on 3 beats before reveal
  const pumpY = !revealed ? Math.abs(Math.sin((f % 7) * (Math.PI / 7))) * -22 : 0;
  const sides = [
    { cx: 165, name: userName, pick: revealed ? userPick : "Búa", accent: PALETTE.cyan },
    { cx: 475, name: "BOT AI", pick: revealed ? botPick : "Búa", accent: PALETTE.amber },
  ];
  for (const s of sides) {
    roundRect(c, s.cx - 115, 126 + pumpY * 0.35, 230, 174, 18);
    c.fillStyle = PALETTE.bgCard;
    c.fill();
    c.strokeStyle = `${s.accent}88`;
    c.lineWidth = 2.2;
    c.stroke();
    drawRpsSymbol(c, s.pick, s.cx, 198 + pumpY, 42, s.accent);
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillStyle = PALETTE.text;
    c.font = `800 18px ${FONT_UI}`;
    c.fillText(revealed ? s.pick.toUpperCase() : "???", s.cx, 266 + pumpY * 0.35);
    c.fillStyle = PALETTE.muted;
    c.font = `700 13px ${FONT_UI}`;
    c.fillText(fit(c, s.name, 200), s.cx, 288 + pumpY * 0.35);
  }

  c.fillStyle = PALETTE.goldA;
  c.font = `900 32px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("VS", W / 2, 212);

  if (revealed && f < REVEAL_F + 10) {
    const t = (f - REVEAL_F) / 10;
    drawShockwave(c, W / 2, 212, t, 140, col, 4);
    drawImpactSparks(c, W / 2, 212, t, PALETTE.goldA, 14, 110);
  }
  if (revealed && result === "THẮNG") drawConfetti(c, f, REVEAL_F, W, H, 22);

  drawFooter(c, W, H, revealed ? rewardNote : "Oẳn... Tù... Tì! Ra cái gì ra cái này...", col);
  c.restore();
}

export function sendRpsVideo(ctx, data, caption, fallbackRenderFn) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 42,
    prefix: "rps",
    caption,
    drawFrame: (c, f, total, W, H) => drawRpsVideoFrame(c, f, total, W, H, data),
    sfx: (m) => {
      m.impact(0.1, 0.7);
      m.impact(0.6, 0.8);
      m.impact(1.1, 0.9);
      m.crit(1.62, 0.28);
      if (data.result === "THẮNG") m.fanfare(1.82, 0.24);
      else if (data.result === "THUA") m.sad(1.82, 0.20);
      else m.pop(1.82, 600, 0.22);
    },
    fallbackRenderFn,
  });
}

// =====================================================================
// 7. UNIFIED DRAMATIC CARD SHOWDOWN VIDEO
// Supports: baccarat, threecard (lieng/baicao), poker, caothap, xidach
// =====================================================================
function drawCardFlip(c, x, y, w, h, card, revealAtF, f, highlight = false) {
  if (f < revealAtF) {
    drawPlayingCard(c, x, y, w, h, card, { faceDown: true });
    return;
  }
  const age = f - revealAtF;
  if (age < 4) {
    const scaleX = Math.max(0.15, Math.abs(Math.cos((age / 4) * Math.PI)));
    c.save();
    c.translate(x + w / 2, y + h / 2);
    c.scale(scaleX, 1);
    drawPlayingCard(c, -w / 2, -h / 2, w, h, card, { faceDown: age < 2, highlight });
    c.restore();
  } else {
    drawPlayingCard(c, x, y, w, h, card, { highlight });
  }
}

function drawCardShowdownFrame(c, f, total, W, H, opts) {
  const { mode } = opts;
  if (mode === "caothap") {
    const { prevCard, card, streak, mult, bet, statusText, statusColor, balance } = opts;
    const REVEAL_F = 18;
    const settled = f >= REVEAL_F;
    drawBackdrop(c, W, H, "#131c2e", "#080b12", settled ? `${statusColor}33` : "rgba(56,189,248,0.22)");
    drawHeader(c, W, "BÀI CAO THẤP VIP", `Cược: ${fmtVnd(bet)}đ • Chuỗi: ${streak}`, settled ? `HỆ SỐ x${mult.toFixed(2)}` : "ĐANG LẬT BÀI...", settled ? statusColor : PALETTE.amber);

    if (prevCard) {
      drawPlayingCard(c, 52, 134, 96, 136, prevCard);
      c.fillStyle = PALETTE.goldA;
      c.font = `900 28px ${FONT_MONO}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText("→", 174, 202);
    }
    const targetX = prevCard ? 200 : 120;
    const wobble = !settled ? Math.sin(f * 0.7) * 5 : 0;
    drawCardFlip(c, targetX, 130 + wobble, 104, 146, card, REVEAL_F, f, settled && mult > 0);
    if (settled && f < REVEAL_F + 8) drawShockwave(c, targetX + 52, 203, (f - REVEAL_F) / 8, 86, statusColor, 3);

    drawPanel(c, 336, 130, 270, 178, settled ? statusColor : PALETTE.cyan);
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillStyle = settled ? statusColor : PALETTE.amber;
    c.font = `800 18px ${FONT_UI}`;
    c.fillText(fit(c, settled ? statusText : "HỒI HỘP LẬT LÁ...", 245), 471, 172);
    c.fillStyle = PALETTE.goldA;
    c.font = `900 26px ${FONT_MONO}`;
    c.fillText(settled ? `${fmtVnd(Math.floor(bet * mult))} VNĐ` : "???", 471, 224);
    c.fillStyle = PALETTE.text;
    c.font = `700 14px ${FONT_UI}`;
    c.fillText(balance != null ? `Số dư: ${fmtVnd(balance)}đ` : "Nhắn: cao | thap | dung", 471, 268);
    if (settled && mult > 0) drawConfetti(c, f, REVEAL_F, W, H, 18);
    return;
  }

  if (mode === "xidach") {
    const { playerCards, dealerCards, pTotal, dTotal, verdict, bet, delta, balance } = opts;
    const REVEAL_F = 16;
    const settled = f >= REVEAL_F + dealerCards.length * 4;
    const col = !settled ? PALETTE.amber : delta > 0 ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson;
    drawBackdrop(c, W, H, "#0f271e", "#07100c", `${col}2a`);
    drawHeader(c, W, "XÌ DÁCH — MỞ BÀI NHÀ CÁI", `Cược: ${fmtVnd(bet)} VNĐ`, settled ? verdict : "ĐANG XÉT BÀI...", col);

    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = PALETTE.muted;
    c.font = `700 14px ${FONT_UI}`;
    c.fillText(settled ? `NHÀ CÁI (${dTotal} ĐIỂM)` : "NHÀ CÁI (? ĐIỂM)", 36, 134);
    dealerCards.forEach((card, i) => {
      const rf = i === 0 ? 0 : REVEAL_F + (i - 1) * 4;
      drawCardFlip(c, 36 + i * 74, 144, 66, 94, card, rf, f, settled && delta < 0);
    });

    c.fillStyle = PALETTE.goldA;
    c.fillText(`BÀI BẠN (${pTotal} ĐIỂM)`, 36, 258);
    playerCards.forEach((card, i) => {
      drawPlayingCard(c, 36 + i * 74, 266, 66, 94, card, { highlight: settled && delta > 0 });
    });

    drawPanel(c, 424, 134, 184, 224, col);
    c.textAlign = "center";
    c.fillStyle = col;
    c.font = `800 16px ${FONT_UI}`;
    c.fillText(fit(c, settled ? verdict : "CHỜ MỞ...", 168), 516, 190);
    c.font = `900 22px ${FONT_MONO}`;
    c.fillText(settled ? `${delta > 0 ? `+${fmtVnd(delta)}` : delta === 0 ? "HÒA" : `-${fmtVnd(-delta)}`}đ` : "...", 516, 248);
    c.fillStyle = PALETTE.muted;
    c.font = `700 13px ${FONT_UI}`;
    c.fillText(settled ? `Ví: ${fmtVnd(balance)}đ` : "Lật từng lá...", 516, 304);
    if (settled && delta > 0) drawConfetti(c, f, REVEAL_F + 6, W, H, 22);
    return;
  }

  if (mode === "poker") {
    const { board, player, dealer, pLabel, dLabel, delta, balance, headline, results, isGroup } = opts;
    const settled = f >= 34;
    const won = isGroup ? results?.some((r) => r.net > 0) : delta > 0;
    const col = !settled ? PALETTE.amber : won ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson;
    drawBackdrop(c, W, H, "#0e221b", "#060b09", "rgba(253,224,141,0.22)");
    drawHeader(c, W, "TEXAS HOLD'EM POKER", isGroup ? (headline || "Showdown Bàn Poker") : `${pLabel} vs ${dLabel}`, !settled ? "CHIA BÀI CHUNG..." : won ? "THẮNG POT!" : delta === 0 ? "CHIA POT" : "THUA POT", col);

    roundRect(c, 32, 118, W - 64, 112, 48);
    c.fillStyle = "#145338";
    c.fill();
    c.strokeStyle = PALETTE.goldB;
    c.lineWidth = 3;
    c.stroke();

    const boardFlips = [10, 12, 14, 21, 27];
    board.forEach((card, i) => drawCardFlip(c, 120 + i * 82, 128, 66, 92, card, boardFlips[i], f, false));

    if (isGroup) {
      drawPanel(c, 32, 242, W - 64, 86, col);
      c.textAlign = "center";
      c.fillStyle = PALETTE.goldA;
      c.font = `800 18px ${FONT_UI}`;
      c.fillText(settled ? (headline || "SHOWDOWN!") : "Đang mở Flop -> Turn -> River...", W / 2, 276);
      c.fillStyle = PALETTE.text;
      c.font = `700 14px ${FONT_UI}`;
      const top = results?.slice(0, 2).map((r) => `${r.name}: ${r.net > 0 ? `+${fmtVnd(r.net)}` : `-${fmtVnd(-r.net)}`}đ`).join(" | ") || "";
      c.fillText(fit(c, settled ? top : "Mọi người cùng nín thở...", W - 100), W / 2, 306);
    } else {
      drawPanel(c, 32, 240, 280, 92, delta > 0 ? PALETTE.goldA : PALETTE.cyan);
      player.forEach((card, i) => drawCardFlip(c, 46 + i * 68, 248, 56, 76, card, 4, f, settled && delta > 0));
      c.textAlign = "left";
      c.fillStyle = PALETTE.cyan;
      c.font = `700 13px ${FONT_UI}`;
      c.fillText("TAY BẠN", 190, 272);
      c.fillStyle = PALETTE.text;
      c.font = `700 14px ${FONT_UI}`;
      c.fillText(fit(c, settled ? pLabel : "???", 114), 190, 298);

      drawPanel(c, 328, 240, 280, 92, delta < 0 ? PALETTE.goldA : PALETTE.crimson);
      dealer.forEach((card, i) => drawCardFlip(c, 342 + i * 68, 248, 56, 76, card, 31, f, settled && delta < 0));
      c.fillStyle = PALETTE.crimson;
      c.font = `700 13px ${FONT_UI}`;
      c.fillText("TAY BOT", 486, 272);
      c.fillStyle = PALETTE.text;
      c.fillText(fit(c, settled ? dLabel : "ẨN BÀI", 114), 486, 298);
    }

    if (settled && won) drawConfetti(c, f, 34, W, H, 24);
    drawFooter(c, W, H, settled && !isGroup ? `${delta > 0 ? `+${fmtVnd(delta)}` : delta === 0 ? "CHIA POT" : `-${fmtVnd(-delta)}`} VNĐ  •  Ví: ${fmtVnd(balance)} VNĐ` : "Poker Texas Hold'em Showdown!", col);
    return;
  }

  // baccarat | threecard (lieng, baicao)
  const isBac = mode === "baccarat";
  const settled = f >= 32;
  const { title, leftTitle, rightTitle, leftCards, rightCards, leftLabel, rightLabel, leftWin, rightWin, delta, balance, isGroup, headline, results } = opts;
  const won = isGroup ? results?.some((r) => r.net > 0) : delta > 0;
  const col = !settled ? PALETTE.amber : won ? PALETTE.emerald : delta === 0 ? PALETTE.goldA : PALETTE.crimson;

  drawBackdrop(c, W, H, isBac ? "#0e261d" : "#1c1324", "#070b0d", `${col}26`);
  drawHeader(c, W, title, isGroup ? (headline || "Mở bài sòng nhóm") : "Đấu bài trực tiếp cùng Nhà Cái", !settled ? "ĐANG NẶN BÀI..." : won ? "CHIẾN THẮNG!" : delta === 0 ? "HÒA CƯỢC" : "THUA CƯỢC", col);

  const sides = [
    { x: 32, t: leftTitle, lbl: leftLabel, cards: leftCards, win: leftWin, accent: PALETTE.cyan, baseFlip: 10 },
    { x: 328, t: rightTitle, lbl: rightLabel, cards: rightCards, win: rightWin, accent: PALETTE.crimson, baseFlip: 20 },
  ];
  for (const s of sides) {
    drawPanel(c, s.x, 124, 280, 194, settled && s.win ? PALETTE.goldA : s.accent, "rgba(12, 22, 28, 0.88)");
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillStyle = s.accent;
    c.font = `700 14px ${FONT_UI}`;
    c.fillText(s.t, s.x + 14, 150);
    drawPill(c, s.x + 152, 130, 114, 26, settled ? s.lbl : "???", { bg: `${s.accent}22`, stroke: s.accent, color: "#fff", fontSize: 12 });

    const cw = 72, ch = 104, gap = 12;
    const tot = s.cards.length * cw + (s.cards.length - 1) * gap;
    const sx = s.x + (280 - tot) / 2;
    s.cards.forEach((card, i) => drawCardFlip(c, sx + i * (cw + gap), 174, cw, ch, card, s.baseFlip + i * 3, f, settled && s.win));
  }

  if (settled && won) drawConfetti(c, f, 32, W, H, 22);
  const fTxt = !settled
    ? "Đang lật từng lá bài..."
    : isGroup
      ? results?.slice(0, 2).map((r) => `${r.name}: ${r.net > 0 ? `+${fmtVnd(r.net)}` : `-${fmtVnd(-r.net)}`}đ`).join("  |  ") || headline
      : `${delta > 0 ? `+${fmtVnd(delta)}` : delta === 0 ? "HOÀN CƯỢC" : `-${fmtVnd(-delta)}`} VNĐ  •  Ví: ${fmtVnd(balance)} VNĐ`;
  drawFooter(c, W, H, fTxt, col);
}

export function sendCardShowdownVideo(ctx, opts, caption, fallbackRenderFn) {
  const frames = opts.mode === "caothap" ? 34 : 46;
  const won = opts.isGroup ? opts.results?.some((r) => r.net > 0) : (opts.delta > 0 || (opts.mode === "caothap" && opts.mult > 0));
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: frames,
    prefix: opts.mode || "cards",
    caption,
    drawFrame: (c, f, total, W, H) => drawCardShowdownFrame(c, f, total, W, H, opts),
    sfx: (m) => {
      if (opts.mode === "caothap") {
        m.flip(0.15, 0.2);
        m.drumroll(0.3, 1.0, 0.14);
        m.flip(1.35, 0.25);
        if (opts.mult > 0) m.fanfare(1.5, 0.22);
        else m.sad(1.5, 0.20);
      } else {
        [0.4, 0.8, 1.2, 1.6, 2.0].forEach((t) => m.flip(t, 0.2));
        if (won) m.fanfare(2.55, 0.24);
        else if (opts.delta === 0) m.pop(2.55, 560, 0.2);
        else m.sad(2.55, 0.2);
      }
    },
    fallbackRenderFn,
  });
}
