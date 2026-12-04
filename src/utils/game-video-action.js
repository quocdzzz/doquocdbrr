// Dramatic animated video scenes for Action, RPG & Adventure games:
// Cò Quay Nga (^sungluc), Chiến Binh & Thần Thú (^zaclwarrior / ^thucung), Câu Cá (^cauca), Đào Mỏ (^daomo).
import {
  drawBackdrop,
  drawFooter,
  drawHeader,
  drawPanel,
  drawPill,
  drawProgressBar,
  fit,
  FONT_MONO,
  FONT_UI,
  PALETTE,
  roundRect,
  sendGameVideo,
} from "./game-canvas-extra.js";
import {
  clamp01,
  drawBurstRays,
  drawCameraShake,
  drawConfetti,
  drawImpactSparks,
  drawShockwave,
  easeOutBack,
  easeOutCubic,
} from "./game-video-scenes.js";
import { formatShortMoney } from "./money.js";

const fmtVnd = (n) => formatShortMoney(n);

// =====================================================================
// 1. CÒ QUAY NGA (^sungluc) — SPIN & TRIGGER PULL VIDEO
// =====================================================================
function drawRevolverVideoFrame(c, f, total, W, H, { shooterName, spin, hit, chamberBefore, chamberAfter, players, log, winnerName }) {
  const LOCK_F = 18;
  const FIRE_F = 25;
  const fired = f >= FIRE_F;
  const locked = f >= LOCK_F;
  const shakeAmt = fired && hit && f < FIRE_F + 6 ? (FIRE_F + 6 - f) * 2.2 : 0;

  c.save();
  drawCameraShake(c, f, shakeAmt);
  drawBackdrop(c, W, H, fired && hit ? "#2f0b12" : "#221014", "#08070a", fired && hit ? "rgba(255,92,108,0.34)" : "rgba(251,191,36,0.22)");
  drawHeader(
    c, W,
    "CÒ QUAY NGA (6 VIÊN)",
    `${shooterName} ${spin ? "xoay ổ & " : ""}bóp cò...`,
    !locked ? "XOAY Ổ ĐẠN..." : !fired ? "NÍN THỞ..." : hit ? "ĐOÀNG!! TRÚNG ĐẠN" : "CẠCH! AN TOÀN",
    !fired ? PALETTE.amber : hit ? PALETTE.crimson : PALETTE.emerald,
  );

  // Cylinder spin angle
  const cx = 172, cy = 228, R = 98;
  const spinTurns = spin ? 2.5 : 0.45;
  const spinProg = locked ? 1 : easeOutCubic(f / LOCK_F);
  const rot = spinProg * Math.PI * 2 * spinTurns;

  c.save();
  c.translate(cx, cy);
  c.rotate(rot);
  c.beginPath();
  c.arc(0, 0, R, 0, Math.PI * 2);
  c.fillStyle = "#1f2937";
  c.fill();
  c.strokeStyle = PALETTE.goldB;
  c.lineWidth = 5;
  c.stroke();

  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 6;
    const bx = Math.cos(a) * 58, by = Math.sin(a) * 58;
    const isTop = i === 0;
    c.beginPath();
    c.arc(bx, by, 19, 0, Math.PI * 2);
    c.fillStyle = fired && hit && isTop ? PALETTE.crimson : fired && !hit && isTop ? "#090a0f" : "#475569";
    c.fill();
    c.strokeStyle = isTop && locked ? PALETTE.goldA : "rgba(255,255,255,0.25)";
    c.lineWidth = isTop && locked ? 3 : 1.5;
    c.stroke();
  }
  c.beginPath();
  c.arc(0, 0, 18, 0, Math.PI * 2);
  c.fillStyle = "#0f172a";
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 2.5;
  c.stroke();
  c.restore();

  // Firing pin triangle at top of cylinder
  c.fillStyle = locked ? (fired && hit ? PALETTE.crimson : PALETTE.goldA) : PALETTE.muted;
  c.beginPath();
  c.moveTo(cx, cy - R + 12);
  c.lineTo(cx - 10, cy - R - 8);
  c.lineTo(cx + 10, cy - R - 8);
  c.closePath();
  c.fill();

  // Muzzle flash or safe spark
  if (fired && f < FIRE_F + 14) {
    const t = (f - FIRE_F) / 14;
    if (hit) {
      drawBurstRays(c, cx, cy - 58, f, 110, "#ef4444", 10);
      drawShockwave(c, cx, cy - 58, t, 120, "#ff5c6c", 5);
      drawImpactSparks(c, cx, cy - 58, t, "#fde047", 18, 120);
    } else {
      drawShockwave(c, cx, cy - 58, t, 70, PALETTE.cyan, 2.5);
      drawImpactSparks(c, cx, cy - 58, t, "#38bdf8", 8, 55);
    }
  }

  // Right status & player panel
  drawPanel(c, 304, 128, 304, 196, fired ? (hit ? PALETTE.crimson : PALETTE.emerald) : PALETTE.amber);
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 14px ${FONT_UI}`;
  c.fillText("TRẠNG THÁI BÀN ĐẤU", 322, 156);
  players.slice(0, 4).forEach((pl, i) => {
    const py = 170 + i * 34;
    roundRect(c, 320, py, 272, 28, 7);
    c.fillStyle = !pl.alive ? "rgba(255,92,108,0.18)" : "rgba(255,255,255,0.05)";
    c.fill();
    c.fillStyle = !pl.alive ? PALETTE.crimson : PALETTE.text;
    c.font = `700 13px ${FONT_UI}`;
    c.fillText(fit(c, `${i + 1}. ${pl.name}${pl.isBot ? " [BOT]" : ""}`, 165), 330, py + 19);
    c.textAlign = "right";
    c.fillText(!pl.alive ? "TRÚNG ĐẠN" : "SỐNG", 582, py + 19);
    c.textAlign = "left";
  });

  if (fired && winnerName) drawConfetti(c, f, FIRE_F, W, H, 22);
  drawFooter(c, W, H, fired ? log : !locked ? "Ổ đạn đang xoay..." : "Ngón tay siết cò súng...", fired ? (hit ? PALETTE.crimson : PALETTE.emerald) : PALETTE.goldA);
  c.restore();
}

export function sendRevolverVideo(ctx, data, caption, fallbackRenderFn) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 44,
    prefix: "sungluc",
    caption,
    drawFrame: (c, f, total, W, H) => drawRevolverVideoFrame(c, f, total, W, H, data),
    sfx: (m) => {
      const ticks = data.spin ? 10 : 4;
      for (let i = 0; i < ticks; i++) {
        m.tick(0.08 + (i / ticks) * 1.15, 750 + i * 30, 0.2);
      }
      m.pop(1.42, 920, 0.24); // hammer cock
      if (data.hit) {
        m.impact(1.92, 1.5);
        m.noise(1.92, 0.45, 0.38, 2.2, 0.5);
        if (data.winnerName) m.fanfare(2.35, 0.22);
        else m.sad(2.35, 0.20);
      } else {
        m.tick(1.92, 1650, 0.34); // metallic dry click
        m.pop(2.15, 620, 0.18);
      }
    },
    fallbackRenderFn,
  });
}

// =====================================================================
// 2. RPG COMBAT VIDEO (^zaclwarrior san/boss/pvp & ^thucung dau)
// =====================================================================
function drawFighterAvatar(c, x, y, facingRight, color, label, isBoss, dead, flash) {
  c.save();
  c.translate(x, y);
  if (!facingRight) c.scale(-1, 1);
  if (dead) {
    c.globalAlpha = 0.45;
    c.rotate(Math.PI / 2.6);
  }
  const bodyCol = flash ? "#ffffff" : color;
  const r = isBoss ? 34 : 28;
  // Energy aura
  if (!dead) {
    c.beginPath();
    c.arc(0, 0, r + 10, 0, Math.PI * 2);
    c.fillStyle = `${color}22`;
    c.fill();
  }
  // Shield/body core
  roundRect(c, -r, -r, r * 2, r * 2, isBoss ? 14 : 26);
  c.fillStyle = bodyCol;
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 3;
  c.stroke();

  // Sword/weapon blade pointing forward
  c.fillStyle = "#e2e8f0";
  c.beginPath();
  c.moveTo(r - 2, -6);
  c.lineTo(r + 28, -14);
  c.lineTo(r + 18, 6);
  c.closePath();
  c.fill();

  // Fierce eye
  c.fillStyle = "#0f172a";
  c.beginPath();
  c.arc(10, -6, 4.5, 0, Math.PI * 2);
  c.fill();
  c.restore();

  if (!dead) {
    c.textAlign = "center";
    c.fillStyle = PALETTE.text;
    c.font = `700 12px ${FONT_UI}`;
    c.fillText(fit(c, label, 120), x, y + 48);
  }
}

function drawBattleVideoFrame(c, f, total, W, H, data) {
  const {
    title, subtitle, leftName, leftColor, leftMaxHp, leftHpStart, leftHpEnd,
    rightName, rightColor, rightMaxHp, rightHpStart, rightHpEnd, isBoss,
    won, lootText, rounds = 4, critHit = false,
  } = data;

  const FIGHT_END = total - 10;
  const settled = f >= FIGHT_END;
  const exchanges = Math.max(2, Math.min(4, rounds));
  const framesPerHit = FIGHT_END / exchanges;
  const exIdx = settled ? exchanges - 1 : Math.floor(f / framesPerHit);
  const localT = settled ? 1 : (f - exIdx * framesPerHit) / framesPerHit;
  const attackerLeft = exIdx % 2 === 0;
  const isFinalHit = exIdx === exchanges - 1 && localT > 0.35;
  const shakeAmt = !settled && localT > 0.3 && localT < 0.65 ? (isFinalHit || critHit ? 5 : 2.5) : 0;

  const overallProg = settled ? 1 : clamp01(f / FIGHT_END);
  const curLeftHp = Math.round(leftHpStart + (leftHpEnd - leftHpStart) * overallProg);
  const curRightHp = Math.round(rightHpStart + (rightHpEnd - rightHpStart) * overallProg);

  c.save();
  drawCameraShake(c, f, shakeAmt);
  drawBackdrop(c, W, H, isBoss ? "#260e16" : "#161124", "#07070c", settled ? (won ? "rgba(46,204,113,0.28)" : "rgba(255,92,108,0.28)") : "rgba(245,158,11,0.22)");
  drawHeader(c, W, title, subtitle, settled ? (won ? "CHIẾN THẮNG!" : "BẠI TRẬN!") : `HIỆP ${exIdx + 1}/${exchanges}`, settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.amber);

  drawPanel(c, 32, 120, W - 64, 186, settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.goldB, "rgba(12,14,22,0.86)");
  drawProgressBar(c, 48, 134, 240, 22, curLeftHp / Math.max(1, leftMaxHp), leftColor, PALETTE.emerald, `${Math.max(0, curLeftHp)}/${leftMaxHp}`);
  drawProgressBar(c, W - 288, 134, 240, 22, curRightHp / Math.max(1, rightMaxHp), rightColor, PALETTE.crimson, `${Math.max(0, curRightHp)}/${rightMaxHp}`);

  c.fillStyle = PALETTE.goldA;
  c.font = `900 18px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("VS", W / 2, 145);

  const lunge = !settled ? Math.sin(Math.min(1, localT * 1.45) * Math.PI) * 76 : 0;
  const lx = 155 + (attackerLeft ? lunge : 0);
  const rx = W - 155 - (!attackerLeft ? lunge : 0);
  drawFighterAvatar(c, lx, 225, true, leftColor, leftName, false, settled && !won && curLeftHp <= 0, !settled && !attackerLeft && localT > 0.3 && localT < 0.6);
  drawFighterAvatar(c, rx, 225, false, rightColor, rightName, isBoss, settled && won && curRightHp <= 0, !settled && attackerLeft && localT > 0.3 && localT < 0.6);

  if (!settled && localT > 0.25 && localT < 0.85) {
    const tx = attackerLeft ? rx : lx;
    const tSlash = (localT - 0.25) / 0.6;
    drawShockwave(c, tx, 220, tSlash, 64, critHit ? "#fde047" : "#ffffff", 3);
    drawImpactSparks(c, tx, 220, tSlash, critHit ? "#fde047" : "#f97316", 10, 68);
    // Slash arc
    c.strokeStyle = critHit ? "#fde047" : "#ffffff";
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(tx - 24, 195); c.lineTo(tx + 24, 245);
    c.stroke();
  }

  if (settled && won) drawConfetti(c, f, FIGHT_END, W, H, 24);
  drawFooter(c, W, H, settled ? lootText : "Đang giao tranh quyết liệt...", settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.goldA);
  c.restore();
}

export function sendBattleVideo(ctx, data, caption, fallbackRenderFn) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 48,
    prefix: data.prefix || "battle",
    caption,
    drawFrame: (c, f, total, W, H) => drawBattleVideoFrame(c, f, total, W, H, data),
    sfx: (m) => {
      m.gong(0.05, 0.25);
      const ex = Math.max(2, Math.min(4, data.rounds || 4));
      for (let i = 0; i < ex; i++) {
        const t = 0.35 + (i * 2.4) / ex;
        m.slash(t, 0.22);
        if (i === ex - 1 || data.critHit) m.crit(t + 0.12, 0.24);
        else m.impact(t + 0.12, 0.9);
      }
      if (data.won) m.fanfare(2.95, 0.25);
      else m.sad(2.95, 0.20);
    },
    fallbackRenderFn,
  });
}

// =====================================================================
// 3. CÂU CÁ ĐẠI DƯƠNG VIDEO (^cauca)
// =====================================================================
const RARITY_COLOR = {
  "Rác": "#94a3b8",
  "Thường": "#cbd5e1",
  "Khá": "#38bdf8",
  "Hiếm": "#a78bfa",
  "Sử thi": "#f472b6",
  "Huyền thoại": "#fbbf24",
  "Thần thoại": "#ff5c6c",
};

function drawFishingVideoFrame(c, f, total, W, H, { userName, caughtName, rarity, weightKg, value, rodLevel, bagCount }) {
  const BITE_F = 14;
  const CATCH_F = 28;
  const caught = f >= CATCH_F;
  const biting = f >= BITE_F && !caught;
  const rCol = RARITY_COLOR[rarity] || PALETTE.cyan;

  drawBackdrop(c, W, H, "#0a1e30", "#050c16", caught ? `${rCol}38` : "rgba(56,189,248,0.22)");
  drawHeader(c, W, "CÂU CÁ ĐẠI DƯƠNG", `${userName} • Cần câu Lv.${rodLevel}`, caught ? rarity.toUpperCase() : biting ? "CÁ CẮN CÂU!!" : "ĐANG THẢ CÂU...", caught ? rCol : biting ? PALETTE.amber : PALETTE.cyan);

  // Ocean area on left
  drawPanel(c, 34, 124, 300, 188, caught ? rCol : PALETTE.cyan, "#072038");
  const waterY = 236;
  // Animated waves
  c.fillStyle = "#0369a1";
  c.beginPath();
  c.moveTo(36, 310);
  for (let x = 36; x <= 332; x += 12) {
    c.lineTo(x, waterY + Math.sin(x * 0.06 + f * 0.35) * 6);
  }
  c.lineTo(332, 310);
  c.closePath();
  c.fill();

  const bx = 184;
  if (!caught) {
    // Fishing line + bobber
    const bobY = waterY + (biting ? Math.sin(f * 1.9) * 14 + 6 : Math.sin(f * 0.3) * 4);
    c.strokeStyle = "#cbd5e1";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(90, 134);
    c.lineTo(bx, bobY - 8);
    c.stroke();

    c.beginPath();
    c.arc(bx, bobY, 10, 0, Math.PI * 2);
    c.fillStyle = "#ef4444";
    c.fill();
    c.beginPath();
    c.arc(bx, bobY + 4, 10, 0, Math.PI);
    c.fillStyle = "#ffffff";
    c.fill();

    if (biting) {
      drawShockwave(c, bx, waterY, (f % 6) / 6, 46, "#bae6fd", 2.5);
    }
  } else {
    // Fish leaping out in glory!
    const jumpT = clamp01((f - CATCH_F) / 8);
    const fy = waterY - 12 - Math.sin(jumpT * Math.PI * 0.6) * 52;
    if (["Hiếm", "Sử thi", "Huyền thoại", "Thần thoại"].includes(rarity)) {
      drawBurstRays(c, bx, fy, f, 95, rCol, 10);
    }
    c.save();
    c.translate(bx, fy);
    c.fillStyle = rCol;
    c.beginPath();
    c.ellipse(-10, 0, 44, 24, 0, 0, Math.PI * 2);
    c.fill();
    c.beginPath();
    c.moveTo(28, 0); c.lineTo(58, -24); c.lineTo(58, 24); c.closePath();
    c.fill();
    c.fillStyle = "#0f172a";
    c.beginPath();
    c.arc(-30, -5, 4.5, 0, Math.PI * 2);
    c.fill();
    c.restore();
    if (f < CATCH_F + 10) drawImpactSparks(c, bx, waterY, (f - CATCH_F) / 10, "#bae6fd", 12, 75);
  }

  // Right catch info / tension bar
  drawPanel(c, 354, 124, 252, 188, caught ? rCol : PALETTE.cyan);
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  if (caught) {
    if (value >= 3000) drawConfetti(c, f, CATCH_F, W, H, 20);
    c.fillStyle = rCol;
    c.font = `800 20px ${FONT_UI}`;
    c.fillText(fit(c, caughtName, 224), 480, 174);
    c.fillStyle = PALETTE.muted;
    c.font = `700 14px ${FONT_UI}`;
    c.fillText(`${weightKg.toFixed(2)} kg • ${rarity}`, 480, 206);
    c.fillStyle = PALETTE.goldA;
    c.font = `900 26px ${FONT_MONO}`;
    c.fillText(`+${fmtVnd(value)}đ`, 480, 250);
    c.fillStyle = PALETTE.text;
    c.font = `700 13px ${FONT_UI}`;
    c.fillText(`Túi cá: ${bagCount} con`, 480, 286);
  } else {
    c.fillStyle = biting ? PALETTE.amber : PALETTE.cyan;
    c.font = `800 18px ${FONT_UI}`;
    c.fillText(biting ? "ĐANG GIẬT CẦN!!" : "ĐANG DÒ TÍN HIỆU...", 480, 186);
    const tension = biting ? 0.45 + Math.abs(Math.sin(f * 0.7)) * 0.5 : 0.15;
    drawProgressBar(c, 376, 214, 208, 26, tension, "#22d3ee", "#f59e0b", biting ? "KÉO LÊN!" : "CHỜ CÁ");
  }
  drawFooter(c, W, H, caught ? `Kéo thành công ${caughtName} (+${fmtVnd(value)} VNĐ)!` : "Thả mồi giữa đại dương...", caught ? rCol : PALETTE.cyan);
}

export function sendFishingVideo(ctx, data, caption, fallbackRenderFn) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 46,
    prefix: "cauca",
    caption,
    drawFrame: (c, f, total, W, H) => drawFishingVideoFrame(c, f, total, W, H, data),
    sfx: (m) => {
      m.pop(0.15, 420, 0.18);
      m.pop(1.08, 660, 0.25); // bite!
      m.rattle(1.2, 0.9, 14, 0.18); // reel drag
      m.noise(2.15, 0.3, 0.28, 2.0, 0.5); // splash
      if (data.value >= 2000) m.fanfare(2.3, 0.24);
      else m.pop(2.3, 520, 0.22);
    },
    fallbackRenderFn,
  });
}

// =====================================================================
// 4. ĐÀO MỎ KHO BÁU VIDEO (^daomo)
// =====================================================================
function drawMiningVideoFrame(c, f, total, W, H, { userName, pickLv, lastOre, qty, valTotal, balance }) {
  const BREAK_F = 24;
  const broken = f >= BREAK_F;
  const swingHits = [6, 14, 22];
  const nearHit = swingHits.some((h) => Math.abs(f - h) <= 1);
  const shakeAmt = nearHit ? 4 : broken && f < BREAK_F + 5 ? (BREAK_F + 5 - f) * 1.5 : 0;

  c.save();
  drawCameraShake(c, f, shakeAmt);
  drawBackdrop(c, W, H, "#1c1510", "#070709", broken ? `${lastOre.color}36` : "rgba(251,191,36,0.20)");
  drawHeader(c, W, "HẦM MỎ KHO BÁU VIP", `${userName} • Cuốc Lv.${pickLv}`, broken ? `TRÚNG ${lastOre.name.toUpperCase()}` : "ĐANG KHAI THÁC...", broken ? lastOre.color : PALETTE.amber);

  drawPanel(c, 36, 126, 286, 186, broken ? lastOre.color : PALETTE.goldB, "#120e0b");
  const rx = 179, ry = 224;
  if (!broken) {
    // Rock boulder with glowing crack veins
    c.fillStyle = "#475569";
    c.beginPath();
    c.moveTo(rx - 54, ry + 38);
    c.lineTo(rx - 44, ry - 32);
    c.lineTo(rx, ry - 52);
    c.lineTo(rx + 48, ry - 26);
    c.lineTo(rx + 56, ry + 38);
    c.closePath();
    c.fill();
    c.strokeStyle = lastOre.color;
    c.lineWidth = 2.5;
    c.stroke();

    // Pickaxe swing
    const phase = (f % 8) / 8;
    const ang = -0.9 + Math.sin(phase * Math.PI) * 1.1;
    c.save();
    c.translate(rx - 52, ry - 18);
    c.rotate(ang);
    c.fillStyle = "#b45309";
    c.fillRect(-4, -52, 8, 60);
    c.strokeStyle = "#e2e8f0";
    c.lineWidth = 7;
    c.beginPath();
    c.arc(0, -48, 22, -Math.PI * 0.25, Math.PI * 0.65);
    c.stroke();
    c.restore();

    if (nearHit) drawImpactSparks(c, rx, ry - 12, 0.35, "#fde047", 10, 68);
  } else {
    drawBurstRays(c, rx, ry, f, 95, lastOre.color, 10);
    if (f < BREAK_F + 10) {
      drawShockwave(c, rx, ry, (f - BREAK_F) / 10, 88, lastOre.color, 3.5);
      drawImpactSparks(c, rx, ry, (f - BREAK_F) / 10, lastOre.color, 14, 85);
    }
    // Gem crystal polygon
    c.fillStyle = lastOre.color;
    c.beginPath();
    c.moveTo(rx, ry - 44);
    c.lineTo(rx + 36, ry - 10);
    c.lineTo(rx + 22, ry + 40);
    c.lineTo(rx - 22, ry + 40);
    c.lineTo(rx - 36, ry - 10);
    c.closePath();
    c.fill();
    c.strokeStyle = "#ffffff";
    c.lineWidth = 2.5;
    c.stroke();
  }

  drawPanel(c, 342, 126, 262, 186, broken ? lastOre.color : PALETTE.amber);
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  if (broken) {
    if (valTotal >= 3500) drawConfetti(c, f, BREAK_F, W, H, 20);
    c.fillStyle = lastOre.color;
    c.font = `800 22px ${FONT_UI}`;
    c.fillText(`x${qty} ${lastOre.name}`, 473, 186);
    c.fillStyle = PALETTE.goldA;
    c.font = `900 26px ${FONT_MONO}`;
    c.fillText(`~${fmtVnd(valTotal)} VNĐ`, 473, 234);
    c.fillStyle = PALETTE.muted;
    c.font = `700 13px ${FONT_UI}`;
    c.fillText(`Gõ !daomo ban để đổi VNĐ!`, 473, 282);
  } else {
    c.fillStyle = PALETTE.goldA;
    c.font = `800 18px ${FONT_UI}`;
    c.fillText("VUNG CUỐC ĐẬP ĐÁ...", 473, 206);
    drawProgressBar(c, 366, 226, 214, 22, f / BREAK_F, "#f59e0b", lastOre.color, `${Math.round((f / BREAK_F) * 100)}%`);
  }
  drawFooter(c, W, H, broken ? `Khai thác trúng x${qty} ${lastOre.name}! Số dư: ${fmtVnd(balance)} VNĐ` : "Đang tìm mạch khoáng sản quý...", broken ? lastOre.color : PALETTE.goldA);
  c.restore();
}

export function sendMiningVideo(ctx, data, caption, fallbackRenderFn) {
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 44,
    prefix: "daomo",
    caption,
    drawFrame: (c, f, total, W, H) => drawMiningVideoFrame(c, f, total, W, H, data),
    sfx: (m) => {
      [6, 14, 22].forEach((fr, i) => {
        m.crit(fr / 13, 0.20 + i * 0.03);
      });
      m.noise(1.85, 0.25, 0.26, 2.5, 0.55);
      if (data.valTotal >= 3500) m.fanfare(2.0, 0.24);
      else m.pop(2.0, 680, 0.24);
    },
    fallbackRenderFn,
  });
}
