// VIP Progression & Action Pack: Thẻ VIP + Hoàn Tiền, Nhiệm Vụ Ngày, Vòng Quay Hoàng Gia, Đua Siêu Xe F1, Đá Gà VIP
import {
  changeCoins,
  fmtCoins,
  loadState,
  nameOf,
  norm,
  rand,
  requireRegisteredPlayer,
  resolveBet,
  saveState,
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

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export function computeVipTier(player) {
  const total = Number(player?.coins || 0) + Number(player?.bank || 0);
  const score = total + Number(player?.wins || 0) * 15_000 + Number(player?.level || 1) * 20_000;
  if (score >= 25_000_000) return { tier: 5, name: "HOÀNG GIA SVIP", color: "#fbbf24", cashback: 120_000, dailyMult: 1.5, nextAt: null };
  if (score >= 8_000_000) return { tier: 4, name: "VIP KIM CƯƠNG", color: "#38bdf8", cashback: 60_000, dailyMult: 1.35, nextAt: 25_000_000 };
  if (score >= 2_500_000) return { tier: 3, name: "VIP BẠCH KIM", color: "#a78bfa", cashback: 30_000, dailyMult: 1.25, nextAt: 8_000_000 };
  if (score >= 800_000) return { tier: 2, name: "VIP VÀNG", color: "#f59e0b", cashback: 15_000, dailyMult: 1.15, nextAt: 2_500_000 };
  if (score >= 200_000) return { tier: 1, name: "VIP BẠC", color: "#34d399", cashback: 8_000, dailyMult: 1.08, nextAt: 800_000 };
  return { tier: 0, name: "THÀNH VIÊN", color: "#94a3b8", cashback: 2_500, dailyMult: 1.0, nextAt: 200_000 };
}

// =====================================================================
// 1. THẺ VIP & PHÚC LỢI HOÀN TIỀN HẰNG NGÀY
// =====================================================================
export async function renderVipCard({ player, userName, vipInfo, claimedAmount = 0, nextClaimWait = "" }) {
  const W = 940, H = 560;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#1d140a", "#07070b", `${vipInfo.color}38`);
  drawHeader(c, W, `THẺ ĐẶC QUYỀN ${vipInfo.name}`, `Chủ thẻ: ${userName} • Cấp độ Lv.${player.level}`, `VIP ${vipInfo.tier}`, vipInfo.color);

  // Luxury membership card
  drawPanel(c, 40, 128, W - 80, 154, vipInfo.color, "rgba(255,255,255,0.04)");
  c.textAlign = "left";
  c.fillStyle = vipInfo.color;
  c.font = `800 28px ${FONT_UI}`;
  c.fillText(`HỘI VIÊN ${vipInfo.name}`, 68, 174);
  c.fillStyle = PALETTE.muted;
  c.font = `700 17px ${FONT_UI}`;
  c.fillText(`Phúc lợi mỗi 24h: +${vnd(vipInfo.cashback)} VNĐ  •  Thắng ${player.wins} trận  •  Tổng tài sản: ${vnd(player.coins + player.bank)} VNĐ`, 68, 208);

  const curScore = player.coins + player.bank + player.wins * 15_000 + player.level * 20_000;
  const ratio = vipInfo.nextAt ? Math.min(1, curScore / vipInfo.nextAt) : 1;
  const barLabel = vipInfo.nextAt ? `Tiến độ VIP tiếp theo: ${vnd(curScore)} / ${vnd(vipInfo.nextAt)}` : "ĐÃ ĐẠT ĐỈNH HOÀNG GIA SVIP!";
  drawProgressBar(c, 68, 232, W - 136, 30, ratio, vipInfo.color, PALETTE.goldA, barLabel);

  const sy = 304;
  const sw = (W - 80 - 24) / 3;
  drawStat(c, 40, sy, sw, 118, "VÍ GAME HIỆN TẠI", `${vnd(player.coins)} VNĐ`, PALETTE.goldA);
  drawStat(c, 40 + sw + 12, sy, sw, 118, "QUÀ VIP 24H", `${vnd(vipInfo.cashback)} VNĐ`, vipInfo.color);
  drawStat(c, 40 + (sw + 12) * 2, sy, sw, 118, "TRẠNG THÁI NHẬN", claimedAmount > 0 ? `+${vnd(claimedAmount)} ĐÃ NHẬN` : nextClaimWait || "SẴN SÀNG NHẬN!", claimedAmount > 0 ? PALETTE.emerald : PALETTE.cyan);

  drawFooter(c, W, H, "Gõ !vip nhan để nhận thưởng đặc quyền VIP mỗi 24 giờ! Càng giàu + thắng nhiều VIP càng cao", PALETTE.goldA);
  return saveCanvas(canvas, "vipcard");
}

async function vipCommand(ctx) {
  const p = ctx.prefix;
  const player = await requireRegisteredPlayer(ctx.uid, nameOf(ctx), p, "Thẻ VIP");
  const vipInfo = computeVipTier(player);
  const sub = norm(ctx.args[0]);
  const state = await loadState("vip", ctx.uid, { lastClaim: 0 });
  const now = Date.now();
  const remain = ONE_DAY_MS - (now - Number(state.lastClaim || 0));

  if (["nhan", "nhận", "claim"].includes(sub)) {
    if (remain > 0) {
      const hrs = Math.floor(remain / 3_600_000);
      const mins = Math.ceil((remain % 3_600_000) / 60_000);
      return ctx.fail(`⏳ Bạn đã nhận quà ${vipInfo.name} rồi! Quay lại sau ${hrs} giờ ${mins} phút.`);
    }
    state.lastClaim = now;
    await saveState("vip", ctx.uid, state);
    const next = await changeCoins(ctx.uid, vipInfo.cashback, { xp: 30 + vipInfo.tier * 20, name: nameOf(ctx) });
    player.coins = next.coins;
    const caption = `👑 NHẬN PHÚC LỢI ${vipInfo.name}!\n• Thưởng đặc quyền: +${fmtCoins(vipInfo.cashback)}\n• Số dư mới: ${fmtCoins(next.coins)}`;
    return sendGameCanvas(ctx, () => renderVipCard({ player, userName: nameOf(ctx), vipInfo, claimedAmount: vipInfo.cashback }), caption);
  }

  const waitText = remain > 0 ? `Chờ ${Math.ceil(remain / 3_600_000)}h` : "SẴN SÀNG";
  const caption = `👑 THẺ ${vipInfo.name} — ${nameOf(ctx)}\n• Quà VIP 24h: ${fmtCoins(vipInfo.cashback)} (${waitText})\n• Gõ ${p}vip nhan để nhận quà VIP!`;
  return sendGameCanvas(ctx, () => renderVipCard({ player, userName: nameOf(ctx), vipInfo, nextClaimWait: waitText }), caption);
}

// =====================================================================
// 2. NHIỆM VỤ HẰNG NGÀY (Daily Quests)
// =====================================================================
function todayKeyVN() {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
}

export async function renderQuestCard({ userName, quests, totalReward, claimedToday, balance }) {
  const W = 920, H = 560;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#101a28", "#07090e", "rgba(56,189,248,0.22)");
  drawHeader(c, W, "NHIỆM VỤ GAME THỦ HẰNG NGÀY", `Người chơi: ${userName} • Reset 00:00 mỗi ngày`, claimedToday ? "ĐÃ HOÀN THÀNH" : "ĐANG LÀM", claimedToday ? PALETTE.emerald : PALETTE.cyan);

  let y = 134;
  for (const q of quests) {
    const done = q.cur >= q.target;
    drawPanel(c, 40, y, W - 80, 96, done ? PALETTE.emerald : PALETTE.cyan);
    c.textAlign = "left";
    c.fillStyle = PALETTE.text;
    c.font = `700 20px ${FONT_UI}`;
    c.fillText(fit(c, q.title, 540), 64, y + 36);
    c.fillStyle = PALETTE.goldA;
    c.font = `800 18px ${FONT_MONO}`;
    c.textAlign = "right";
    c.fillText(`+${vnd(q.reward)} VNĐ`, W - 64, y + 36);
    drawProgressBar(c, 64, y + 52, W - 128, 26, q.cur / q.target, done ? PALETTE.emerald : PALETTE.cyan, PALETTE.goldA, `${Math.min(q.cur, q.target)} / ${q.target}`);
    y += 110;
  }

  drawFooter(c, W, H, claimedToday ? `Đã nhận tổng +${vnd(totalReward)} VNĐ hôm nay • Số dư: ${vnd(balance)} VNĐ` : "Gõ !nhiemvu nhan để kiểm tra & nhận thưởng các nhiệm vụ đã đạt!", PALETTE.goldA);
  return saveCanvas(canvas, "quest");
}

async function questCommand(ctx) {
  const p = ctx.prefix;
  const player = await requireRegisteredPlayer(ctx.uid, nameOf(ctx), p, "Nhiệm Vụ Hằng Ngày");
  const day = todayKeyVN();
  const st = await loadState("quests", ctx.uid, { day, baseWins: player.wins, baseGames: player.wins + player.losses, baseLevel: player.level, claimed: [] });
  if (st.day !== day) {
    st.day = day;
    st.baseWins = player.wins;
    st.baseGames = player.wins + player.losses;
    st.baseLevel = player.level;
    st.claimed = [];
  }
  const playedToday = Math.max(0, player.wins + player.losses - Number(st.baseGames || 0));
  const winsToday = Math.max(0, player.wins - Number(st.baseWins || 0));
  const quests = [
    { id: "q1", title: "Khởi động: Chơi 3 ván game bất kỳ trong ngày", cur: playedToday, target: 3, reward: 12_000 },
    { id: "q2", title: "Cao thủ: Thắng 2 trận game trong ngày", cur: winsToday, target: 2, reward: 20_000 },
    { id: "q3", title: "Đại gia: Tích lũy từ 100.000 VNĐ trở lên", cur: player.coins + player.bank, target: 100_000, reward: 15_000 },
  ];

  const sub = norm(ctx.args[0]);
  let rewardNow = 0;
  if (["nhan", "nhận", "claim"].includes(sub)) {
    for (const q of quests) {
      if (q.cur >= q.target && !st.claimed.includes(q.id)) {
        st.claimed.push(q.id);
        rewardNow += q.reward;
      }
    }
    if (rewardNow > 0) {
      const next = await changeCoins(ctx.uid, rewardNow, { xp: 45, name: nameOf(ctx) });
      player.coins = next.coins;
    }
  }
  await saveState("quests", ctx.uid, st);
  const allClaimed = quests.every((q) => st.claimed.includes(q.id));
  const totalReward = quests.reduce((s, q) => s + (st.claimed.includes(q.id) ? q.reward : 0), 0);
  const caption = [
    `📋 NHIỆM VỤ HẰNG NGÀY (${day})`,
    ...quests.map((q) => `• ${q.title}: ${Math.min(q.cur, q.target)}/${q.target} (${st.claimed.includes(q.id) ? "✅ Đã nhận" : q.cur >= q.target ? "🎁 Sẵn sàng" : `+${fmtCoins(q.reward)}`})`),
    rewardNow > 0 ? `🎉 Nhận ngay +${fmtCoins(rewardNow)}! Số dư: ${fmtCoins(player.coins)}` : `👉 Gõ ${p}nhiemvu nhan để nhận thưởng khi đạt mốc!`,
  ].join("\n");
  return sendGameCanvas(ctx, () => renderQuestCard({ userName: nameOf(ctx), quests, totalReward, claimedToday: allClaimed, balance: player.coins }), caption);
}

// =====================================================================
// 3. VÒNG QUAY HOÀNG GIA (Lucky Wheel 8 Slots)
// =====================================================================
const WHEEL_SLOTS = [
  { label: "x0.2", mult: 0.2, w: 22, color: "#64748b" },
  { label: "x0.5", mult: 0.5, w: 24, color: "#3b82f6" },
  { label: "x1.0", mult: 1.0, w: 22, color: "#10b981" },
  { label: "x1.5", mult: 1.5, w: 14, color: "#06b6d4" },
  { label: "x2.0", mult: 2.0, w: 10, color: "#8b5cf6" },
  { label: "x3.0", mult: 3.0, w: 5, color: "#f97316" },
  { label: "x5.0", mult: 5.0, w: 2, color: "#ec4899" },
  { label: "x10 VIP", mult: 10.0, w: 1, color: "#eab308" },
];

export async function renderWheelCard({ userName, winIdx, bet, payout, delta, balance }) {
  const W = 920, H = 560;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#1f122a", "#08070d", "rgba(234,179,8,0.22)");
  const hit = WHEEL_SLOTS[winIdx];
  drawHeader(c, W, "VÒNG QUAY HOÀNG GIA VIP", `Người chơi: ${userName} • 8 Ô Nhân Thưởng Lên Đến x10`, hit.label, hit.color);

  const cx = 245, cy = 318, R = 166;
  const step = (Math.PI * 2) / WHEEL_SLOTS.length;
  WHEEL_SLOTS.forEach((sl, i) => {
    const a0 = -Math.PI / 2 + i * step - step / 2;
    const a1 = a0 + step;
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, R, a0, a1);
    c.closePath();
    c.fillStyle = i === winIdx ? sl.color : `${sl.color}77`;
    c.fill();
    c.strokeStyle = i === winIdx ? "#ffffff" : "rgba(255,255,255,0.22)";
    c.lineWidth = i === winIdx ? 4 : 1.5;
    c.stroke();

    const mid = (a0 + a1) / 2;
    const tx = cx + Math.cos(mid) * (R * 0.64);
    const ty = cy + Math.sin(mid) * (R * 0.64);
    c.fillStyle = "#ffffff";
    c.font = `800 18px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(sl.label, tx, ty);
  });

  // Center pin
  c.beginPath();
  c.arc(cx, cy, 40, 0, Math.PI * 2);
  c.fillStyle = "#111827";
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 4;
  c.stroke();
  c.fillStyle = PALETTE.goldA;
  c.font = `800 20px ${FONT_MONO}`;
  c.fillText(hit.label, cx, cy + 1);

  const rx = 460, rw = 420;
  drawStat(c, rx, 148, rw, 98, "TIỀN QUAY", `${vnd(bet)} VNĐ`, PALETTE.cyan);
  drawStat(c, rx, 262, rw, 98, delta >= 0 ? "TRÚNG THƯỞNG" : "BIẾN ĐỘNG", `${delta >= 0 ? "+" : "-"}${vnd(Math.abs(delta))} VNĐ (${hit.label})`, delta >= 0 ? PALETTE.emerald : PALETTE.crimson);
  drawStat(c, rx, 376, rw, 98, "SỐ DƯ VÍ GAME", `${vnd(balance)} VNĐ`, PALETTE.goldA);
  drawFooter(c, W, H, `Quay tiếp: !vongquay <tiền> — Chúc bạn săn trúng ô x10 VIP!`, PALETTE.goldA);
  return saveCanvas(canvas, "wheel");
}

function drawWheelVideoFrame(c, f, total, W, H, { userName, winIdx, bet, delta, balance }) {
  const won = delta >= 0;
  const hit = WHEEL_SLOTS[winIdx];
  const SETTLE_F = total - 12;
  const settled = f >= SETTLE_F;
  drawBackdrop(c, W, H, "#1d102a", "#07070c", settled && won ? "rgba(250,204,21,0.30)" : "rgba(250,204,21,0.18)");
  drawHeader(c, W, "VÒNG QUAY HOÀNG GIA VIP", `${userName} • Cược ${vnd(bet)} VNĐ`, settled ? (won ? `TRÚNG ${hit.label}!` : hit.label) : "ĐANG QUAY...", settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.goldA);

  const cx = 172, cy = 224, r = 100;
  const n = WHEEL_SLOTS.length;
  const slice = (Math.PI * 2) / n;
  const t = clamp01(f / Math.max(1, SETTLE_F));
  const eased = easeOutCubic(t);
  const targetOffset = -Math.PI / 2 - (winIdx + 0.5) * slice;
  const startOffset = targetOffset - Math.PI * 2 * 4.5;
  const rot = startOffset + (targetOffset - startOffset) * eased;

  if (settled && won) drawBurstRays(c, cx, cy, f, r + 35, hit.color, 10);

  // Marquee rim lights
  for (let i = 0; i < 16; i++) {
    const la = (i / 16) * Math.PI * 2;
    const lx = cx + Math.cos(la) * (r + 10);
    const ly = cy + Math.sin(la) * (r + 10);
    c.beginPath();
    c.arc(lx, ly, 4, 0, Math.PI * 2);
    c.fillStyle = (i + f) % 2 === 0 ? PALETTE.goldA : "rgba(255,255,255,0.22)";
    c.fill();
  }

  WHEEL_SLOTS.forEach((sl, i) => {
    const a0 = rot + i * slice;
    const a1 = a0 + slice;
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, r, a0, a1);
    c.closePath();
    c.fillStyle = settled && i === winIdx ? sl.color : `${sl.color}bb`;
    c.fill();
    c.strokeStyle = settled && i === winIdx ? "#ffffff" : "rgba(15,23,42,0.85)";
    c.lineWidth = settled && i === winIdx ? 3.5 : 2;
    c.stroke();

    const mid = (a0 + a1) / 2;
    const tx = cx + Math.cos(mid) * (r * 0.66);
    const ty = cy + Math.sin(mid) * (r * 0.66);
    c.fillStyle = "#ffffff";
    c.font = `800 13px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(sl.label, tx, ty);
  });

  // Peg-tick bouncing top pointer
  const pegPhase = ((rot - startOffset) / slice) % 1;
  const pegKick = !settled && pegPhase < 0.25 ? -0.35 : 0;
  c.save();
  c.translate(cx, cy - r - 6);
  c.rotate(pegKick);
  c.fillStyle = PALETTE.goldA;
  c.beginPath();
  c.moveTo(0, 16); c.lineTo(-10, -8); c.lineTo(10, -8); c.closePath();
  c.fill();
  c.restore();

  // Center pin
  c.beginPath();
  c.arc(cx, cy, 24, 0, Math.PI * 2);
  c.fillStyle = "#111827";
  c.fill();
  c.strokeStyle = PALETTE.goldA;
  c.lineWidth = 3;
  c.stroke();
  c.fillStyle = PALETTE.goldA;
  c.font = `800 13px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText(settled ? hit.label : "VIP", cx, cy + 1);

  if (settled && f < SETTLE_F + 10) drawShockwave(c, cx, cy, (f - SETTLE_F) / 10, r + 35, hit.color, 3.5);
  if (settled && won) drawConfetti(c, f, SETTLE_F, W, H, 22);

  const rx = 315, rw = 290;
  drawStat(c, rx, 122, rw, 60, "TIỀN QUAY", `${vnd(bet)} VNĐ`, PALETTE.cyan);
  drawStat(c, rx, 190, rw, 60, settled ? (won ? "TRÚNG THƯỞNG" : "BIẾN ĐỘNG") : "TRẠNG THÁI", settled ? `${delta >= 0 ? "+" : "-"}${vnd(Math.abs(delta))}đ` : "ĐANG QUAY...", settled ? (won ? PALETTE.emerald : PALETTE.crimson) : PALETTE.amber);
  drawStat(c, rx, 258, rw, 60, "SỐ DƯ VÍ", `${vnd(balance)} VNĐ`, PALETTE.goldA);
  drawFooter(c, W, H, settled ? `Vòng quay dừng tại ô ${hit.label}!` : "Chờ vòng quay dừng lại...", settled && won ? PALETTE.emerald : PALETTE.goldA);
}

async function wheelCommand(ctx) {
  const { bet } = await resolveBet(ctx, ctx.args[0], 2000, "Vòng Quay Hoàng Gia");
  const picked = weightedPick(WHEEL_SLOTS);
  const winIdx = WHEEL_SLOTS.indexOf(picked);
  const payout = Math.floor(bet * picked.mult);
  const delta = payout - bet;
  const next = await changeCoins(ctx.uid, delta, { win: delta > 0, loss: delta < 0, xp: picked.mult >= 5 ? 60 : 12, name: nameOf(ctx) });
  const userName = nameOf(ctx);
  const caption = `🎡 VÒNG QUAY HOÀNG GIA — Trúng ô ${picked.label}!\n• Nhận: ${fmtCoins(payout)} (${delta >= 0 ? `+${fmtCoins(delta)}` : `-${fmtCoins(-delta)}`})\n• Số dư: ${fmtCoins(next.coins)}`;
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 46,
    prefix: "wheel",
    caption,
    drawFrame: (c, f, total, W, H) => drawWheelVideoFrame(c, f, total, W, H, { userName, winIdx, bet, delta, balance: next.coins }),
    sfx: (m) => {
      for (let i = 0; i < 20; i++) {
        const p = i / 19;
        const t = 0.06 + Math.pow(p, 1.7) * 2.45;
        m.tick(t, 760 + (i % 4) * 50, 0.19);
      }
      if (delta >= 0) m.fanfare(2.65, 0.25);
      else m.sad(2.65, 0.20);
    },
    fallbackRenderFn: () => renderWheelCard({ userName, winIdx, bet, payout, delta, balance: next.coins }),
  });
}

// =====================================================================
// 4. ĐUA SIÊU XE F1 (4 Lanes)
// =====================================================================
const CARS = [
  { id: 1, name: "Ferrari Đỏ", color: "#ef4444" },
  { id: 2, name: "Porsche Xanh", color: "#38bdf8" },
  { id: 3, name: "Lambo Vàng", color: "#fbbf24" },
  { id: 4, name: "Bugatti Tím", color: "#a78bfa" },
];

export async function renderRaceCard({ userName, pickId, winnerId, progress, bet, delta, balance }) {
  const W = 940, H = 560;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const won = pickId === winnerId;
  drawBackdrop(c, W, H, "#141824", "#07090d", "rgba(56,189,248,0.22)");
  drawHeader(c, W, "ĐƯỜNG ĐUA SIÊU XE F1 VIP", `Người đặt: ${userName} • Chọn Xe #${pickId} | Quán quân: Xe #${winnerId}`, won ? "THẮNG x3.6!" : "VỀ SAU", won ? PALETTE.emerald : PALETTE.crimson);

  let y = 140;
  CARS.forEach((car, i) => {
    const isPick = car.id === pickId;
    const isWin = car.id === winnerId;
    drawPanel(c, 40, y, W - 80, 68, isWin ? PALETTE.goldA : isPick ? PALETTE.cyan : car.color);
    c.textAlign = "left";
    c.fillStyle = car.color;
    c.font = `800 18px ${FONT_UI}`;
    c.fillText(`#${car.id} ${car.name}${isPick ? " (BẠN)" : ""}${isWin ? " [WIN]" : ""}`, 62, y + 26);
    drawProgressBar(c, 62, y + 36, W - 124, 20, progress[i] / 100, car.color, isWin ? PALETTE.goldA : car.color, `${Math.round(progress[i])}%`);
    y += 80;
  });

  drawFooter(c, W, H, `Cược: ${vnd(bet)} VNĐ  •  ${won ? `Thắng +${vnd(delta)}` : `Thua -${vnd(bet)}`} VNĐ  •  Số dư: ${vnd(balance)} VNĐ`, won ? PALETTE.emerald : PALETTE.goldA);
  return saveCanvas(canvas, "duaxe");
}

function drawF1Car(c, x, y, color, boosting = false, f = 0) {
  c.save();
  // Speed lines + Nitro flame when boosting
  if (boosting) {
    c.strokeStyle = "rgba(56,189,248,0.65)";
    c.lineWidth = 1.6;
    for (let s = 0; s < 3; s++) {
      const sy = y + 4 + s * 6;
      c.beginPath();
      c.moveTo(x - 10 - s * 4, sy);
      c.lineTo(x - 28 - (f % 3) * 6, sy);
      c.stroke();
    }
    const flameLen = 14 + (f % 3) * 5;
    c.fillStyle = "#f97316";
    c.beginPath();
    c.moveTo(x - 2, y + 5); c.lineTo(x - flameLen, y + 10); c.lineTo(x - 2, y + 15);
    c.closePath();
    c.fill();
    c.fillStyle = "#fde047";
    c.beginPath();
    c.moveTo(x - 2, y + 7); c.lineTo(x - flameLen * 0.6, y + 10); c.lineTo(x - 2, y + 13);
    c.closePath();
    c.fill();
  }
  // Rear spoiler
  c.fillStyle = "#0f172a";
  c.fillRect(x - 2, y + 2, 5, 16);
  // Wheels
  c.fillStyle = "#020617";
  c.fillRect(x + 5, y - 2, 10, 4);
  c.fillRect(x + 27, y - 2, 10, 4);
  c.fillRect(x + 5, y + 18, 10, 4);
  c.fillRect(x + 27, y + 18, 10, 4);
  // Car chassis
  roundRect(c, x + 1, y + 2, 42, 16, 6);
  c.fillStyle = color;
  c.fill();
  // Nose cone
  c.beginPath();
  c.moveTo(x + 41, y + 4); c.lineTo(x + 53, y + 10); c.lineTo(x + 41, y + 16);
  c.closePath();
  c.fillStyle = color;
  c.fill();
  // Cockpit visor
  roundRect(c, x + 16, y + 5, 13, 10, 4);
  c.fillStyle = "#0f172a";
  c.fill();
  c.restore();
}

function drawRaceVideoFrame(c, f, total, W, H, { userName, pickId, winnerId, progress, bet, delta, balance, phases }) {
  const START_F = 11;
  const FINISH_F = total - 12;
  const racing = f >= START_F;
  const settled = f >= FINISH_F;
  const t = racing ? clamp01((f - START_F) / Math.max(1, FINISH_F - START_F)) : 0;
  const won = pickId === winnerId;
  const shakeAmt = racing && !settled && t > 0.72 ? 1.2 : 0;

  c.save();
  drawCameraShake(c, f, shakeAmt);
  drawBackdrop(c, W, H, "#141824", "#07090d", settled && won ? "rgba(46,204,113,0.28)" : "rgba(56,189,248,0.22)");
  const badge = !racing
    ? (f < 4 ? "CHUẨN BỊ..." : f < 8 ? "SẴN SÀNG..." : "XUẤT PHÁT!")
    : settled
      ? (won ? `THẮNG +${vnd(delta)}đ` : `XE #${winnerId} VỀ NHẤT`)
      : "TĂNG TỐC!!";
  drawHeader(c, W, "ĐƯỜNG ĐUA SIÊU XE F1 VIP", `${userName} • Chọn Xe #${pickId} | Cược ${vnd(bet)} VNĐ`, badge, settled ? (won ? PALETTE.emerald : PALETTE.crimson) : !racing ? PALETTE.crimson : PALETTE.amber);

  const trackX = 34, trackW = W - 68;
  const finishX = trackX + trackW - 46;

  // F1 Starting gantry lights during countdown
  if (!racing) {
    const lit = f < 4 ? 1 : f < 8 ? 2 : 3;
    roundRect(c, W / 2 - 64, 114, 128, 22, 8);
    c.fillStyle = "#0f172a";
    c.fill();
    for (let li = 0; li < 3; li++) {
      c.beginPath();
      c.arc(W / 2 - 34 + li * 34, 125, 6.5, 0, Math.PI * 2);
      c.fillStyle = lit === 3 ? "#22c55e" : li < lit ? "#ef4444" : "#334155";
      c.fill();
    }
  }

  // Red-white F1 curbs along top & bottom of track
  const curbShift = racing && !settled ? (f * 10) % 24 : 0;
  for (let cx = trackX - curbShift; cx < trackX + trackW; cx += 12) {
    const idx = Math.floor((cx + curbShift) / 12);
    c.fillStyle = idx % 2 === 0 ? "#ef4444" : "#f8fafc";
    const drawX = Math.max(trackX, cx);
    const drawW = Math.min(12, trackX + trackW - drawX);
    if (drawW > 0) {
      c.fillRect(drawX, 116, drawW, 4);
      c.fillRect(drawX, 314, drawW, 4);
    }
  }

  // Checkered finish line
  for (let row = 0; row < 19; row++) {
    c.fillStyle = row % 2 === 0 ? "#ffffff" : "#111827";
    c.fillRect(finishX, 122 + row * 10, 7, 10);
    c.fillStyle = row % 2 === 1 ? "#ffffff" : "#111827";
    c.fillRect(finishX + 7, 122 + row * 10, 7, 10);
  }

  // Compute current ratios & live rankings
  const ratios = CARS.map((car, i) => {
    if (!racing) return 0.02;
    const target = progress[i] / 100;
    const overtake = Math.sin(t * Math.PI * 3.0 + phases[i]) * 0.075 * (1 - t);
    const lateSurge = car.id === winnerId ? Math.pow(t, 2.2) * 0.08 : 0;
    return Math.max(0.02, Math.min(1, Math.pow(t, 0.9) * target + overtake + lateSurge));
  });
  const sortedRanks = CARS.map((_, i) => i).sort((a, b) => ratios[b] - ratios[a]);

  let y = 122;
  CARS.forEach((car, i) => {
    const isPick = car.id === pickId;
    const isWin = car.id === winnerId;
    const curRatio = ratios[i];
    const rankPos = sortedRanks.indexOf(i) + 1;
    const boosting = racing && !settled && (Math.cos(t * Math.PI * 3.0 + phases[i]) > 0.1 || (isWin && t > 0.55));

    drawPanel(c, trackX, y, trackW, 44, settled && isWin ? PALETTE.goldA : isPick ? PALETTE.cyan : car.color, "rgba(15,23,42,0.82)");
    c.strokeStyle = "rgba(255,255,255,0.14)";
    c.setLineDash([8, 8]);
    c.lineDashOffset = racing && !settled ? f * 9 : 0;
    c.beginPath();
    c.moveTo(trackX + 12, y + 22);
    c.lineTo(finishX - 4, y + 22);
    c.stroke();
    c.setLineDash([]);

    // Car & Lane tag
    c.textAlign = "left";
    c.textBaseline = "middle";
    c.fillStyle = car.color;
    c.font = `800 12px ${FONT_UI}`;
    c.fillText(`#${car.id}${isPick ? " (BẠN)" : ""}`, trackX + 10, y + 11);

    const carX = trackX + 20 + curRatio * (finishX - trackX - 68);
    drawF1Car(c, carX, y + 14, car.color, boosting, f);

    // Live rank pill on right
    const rankCol = rankPos === 1 ? PALETTE.goldA : rankPos === 2 ? "#cbd5e1" : PALETTE.muted;
    c.textAlign = "right";
    c.fillStyle = rankCol;
    c.font = `900 13px ${FONT_MONO}`;
    c.fillText(`#${rankPos} ${Math.round(curRatio * 100)}%`, trackX + trackW - 8, y + 22);
    y += 48;
  });

  // Photo-finish camera flash + confetti
  if (settled && f < FINISH_F + 4) {
    c.fillStyle = `rgba(255,255,255,${(1 - (f - FINISH_F) / 4) * 0.35})`;
    c.fillRect(0, 0, W, H);
  }
  if (settled && won) drawConfetti(c, f, FINISH_F, W, H, 26);

  const footerText = settled
    ? `Xe #${winnerId} (${CARS[winnerId - 1].name}) về nhất! • ${won ? `Thắng +${vnd(delta)}` : `Thua -${vnd(bet)}`}đ • Ví: ${vnd(balance)}đ`
    : !racing
      ? "Các siêu xe F1 đang gầm rú tại vạch xuất phát..."
      : "Kịch tính từng mét! Bật NITRO bứt phá về đích!";
  drawFooter(c, W, H, footerText, settled && won ? PALETTE.emerald : PALETTE.goldA);
  c.restore();
}

async function raceCommand(ctx) {
  const p = ctx.prefix;
  const pickId = parseInt(ctx.args[0], 10);
  if (![1, 2, 3, 4].includes(pickId)) {
    return ctx.fail(`Dùng: ${p}duaxe <1|2|3|4> <tiền>\n1: Ferrari Đỏ | 2: Porsche Xanh | 3: Lambo Vàng | 4: Bugatti Tím (Thắng x3.6!)`);
  }
  const { bet } = await resolveBet(ctx, ctx.args[1], 1000, "Đua Siêu Xe F1");
  const winnerIdx = rand(4);
  const winnerId = winnerIdx + 1;
  const progress = CARS.map((_, i) => (i === winnerIdx ? 100 : 72 + rand(25)));
  const phases = CARS.map(() => Math.random() * Math.PI * 2);
  const won = pickId === winnerId;
  const delta = won ? Math.floor(bet * 2.6) : -bet;
  const next = await changeCoins(ctx.uid, delta, { win: won, loss: !won, xp: won ? 35 : 5, name: nameOf(ctx) });
  const userName = nameOf(ctx);
  const caption = `🏎️ ĐUA SIÊU XE F1 — Xe #${winnerId} (${CARS[winnerIdx].name}) VỀ ĐÍCH!\n• Bạn chọn: Xe #${pickId} | ${won ? `🎉 THẮNG +${fmtCoins(delta)}` : `😢 THUA -${fmtCoins(bet)}`}\n• Số dư: ${fmtCoins(next.coins)}`;
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 52,
    prefix: "duaxe",
    caption,
    drawFrame: (c, f, total, W, H) => drawRaceVideoFrame(c, f, total, W, H, { userName, pickId, winnerId, progress, bet, delta, balance: next.coins, phases }),
    sfx: (m) => {
      m.beep(0.08, 440, 0.14, 0.22);
      m.beep(0.42, 440, 0.14, 0.22);
      m.beep(0.76, 880, 0.22, 0.28);
      m.roar(0.85, 2.1, 80, 240, 0.18);
      m.slash(1.9, 0.22); // nitro overtake whoosh
      if (won) m.fanfare(3.05, 0.26);
      else m.sad(3.05, 0.20);
    },
    fallbackRenderFn: () => renderRaceCard({ userName, pickId, winnerId, progress, bet, delta, balance: next.coins }),
  });
}

// =====================================================================
// 5. ĐẤU TRƯỜNG GÀ CHIẾN VIP (Đỏ vs Xanh)
// =====================================================================
export async function renderDaGaCard({ userName, pickSide, winnerSide, redHp, blueHp, rounds, bet, delta, balance }) {
  const W = 920, H = 550;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const won = pickSide === winnerSide;
  drawBackdrop(c, W, H, "#24130f", "#08070a", "rgba(249,115,22,0.22)");
  drawHeader(c, W, "ĐẤU TRƯỜNG GÀ CHIẾN VIP", `Người đặt: ${userName} • Cửa ${pickSide === "do" ? "GÀ ĐỎ" : "GÀ XANH"}`, winnerSide === "do" ? "GÀ ĐỎ THẮNG" : "GÀ XANH THẮNG", winnerSide === "do" ? PALETTE.crimson : PALETTE.cyan);

  const boxW = 390;
  drawPanel(c, 40, 140, boxW, 200, PALETTE.crimson);
  c.textAlign = "center";
  c.fillStyle = PALETTE.crimson;
  c.font = `800 26px ${FONT_UI}`;
  c.fillText("CHIẾN KÊ ĐỎ", 40 + boxW / 2, 186);
  c.fillStyle = PALETTE.muted;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText("Lửa Phượng Hoàng • Crit 25% x1.7", 40 + boxW / 2, 222);
  drawProgressBar(c, 64, 256, boxW - 48, 32, redHp / 100, "#ef4444", "#f97316", `HP: ${Math.max(0, redHp)}/100`);

  c.fillStyle = PALETTE.goldA;
  c.font = `900 32px ${FONT_MONO}`;
  c.fillText("VS", W / 2, 245);

  const rx = W - 40 - boxW;
  drawPanel(c, rx, 140, boxW, 200, PALETTE.cyan);
  c.fillStyle = PALETTE.cyan;
  c.font = `800 26px ${FONT_UI}`;
  c.fillText("CHIẾN KÊ XANH", rx + boxW / 2, 186);
  c.fillStyle = PALETTE.muted;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText("Bão Tố Thép • Giáp 15% + Hồi HP", rx + boxW / 2, 222);
  drawProgressBar(c, rx + 24, 256, boxW - 48, 32, blueHp / 100, "#06b6d4", "#3b82f6", `HP: ${Math.max(0, blueHp)}/100`);

  drawStat(c, 40, 362, 270, 96, "SỐ HIỆP ĐẤU", `${rounds} hiệp`, PALETTE.amber);
  drawStat(c, 325, 362, 270, 96, won ? "THẮNG CƯỢC" : "THUA CƯỢC", `${delta >= 0 ? "+" : "-"}${vnd(Math.abs(delta))} VNĐ`, won ? PALETTE.emerald : PALETTE.crimson);
  drawStat(c, 610, 362, 270, 96, "SỐ DƯ VÍ", `${vnd(balance)} VNĐ`, PALETTE.goldA);
  drawFooter(c, W, H, `Đặt gà chiến: !daga <do|xanh> <tiền> (Thắng x1.95)`, PALETTE.goldA);
  return saveCanvas(canvas, "daga");
}

function drawRoosterFighter(c, cx, cy, facingRight, primary, accent, dead = false, hitFlash = false, wingFlap = 0) {
  c.save();
  c.translate(cx, cy);
  if (!facingRight) c.scale(-1, 1);
  if (dead) {
    c.globalAlpha = 0.45;
    c.rotate(Math.PI / 2.2);
  } else {
    // Ground aura ring
    c.beginPath();
    c.ellipse(0, 32, 28, 7, 0, 0, Math.PI * 2);
    c.fillStyle = `${primary}35`;
    c.fill();
  }
  const bodyCol = hitFlash ? "#ffffff" : primary;
  const wingCol = hitFlash ? "#fde047" : accent;

  // Tail plumage
  c.fillStyle = wingCol;
  c.beginPath();
  c.moveTo(-18, -2);
  c.quadraticCurveTo(-48, -32 - wingFlap * 4, -36, -4);
  c.quadraticCurveTo(-50, -14, -34, 8);
  c.closePath();
  c.fill();

  // Body
  c.fillStyle = bodyCol;
  c.beginPath();
  c.ellipse(0, 4, 24, 17, -0.15, 0, Math.PI * 2);
  c.fill();

  // Flapping Wing
  c.save();
  c.translate(-2, 4);
  c.rotate(-wingFlap * 0.45);
  c.fillStyle = wingCol;
  c.beginPath();
  c.ellipse(0, 0, 15, 9, 0.2, 0, Math.PI * 2);
  c.fill();
  c.restore();

  // Head & neck
  c.fillStyle = bodyCol;
  c.beginPath();
  c.arc(19, -13, 12, 0, Math.PI * 2);
  c.fill();

  // Comb
  c.fillStyle = "#ef4444";
  c.beginPath();
  c.arc(15, -24, 4.8, 0, Math.PI * 2);
  c.arc(22, -23, 4.2, 0, Math.PI * 2);
  c.arc(10, -21, 3.8, 0, Math.PI * 2);
  c.fill();

  // Sharp beak
  c.fillStyle = "#fbbf24";
  c.beginPath();
  c.moveTo(28, -15); c.lineTo(40, -10); c.lineTo(28, -6);
  c.closePath();
  c.fill();

  // Fierce eye
  c.fillStyle = dead ? "#94a3b8" : "#0f172a";
  c.beginPath();
  c.arc(22, -15, 2.5, 0, Math.PI * 2);
  c.fill();

  // Spurred Legs
  c.strokeStyle = "#fbbf24";
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(-4, 18); c.lineTo(-7, 32);
  c.moveTo(7, 18); c.lineTo(11, 32);
  c.stroke();
  c.restore();
}

function drawDaGaVideoFrame(c, f, total, W, H, { userName, pickSide, winnerSide, events, finalRedHp, finalBlueHp, bet, delta, balance }) {
  const won = pickSide === winnerSide;
  const INTRO_F = 7;
  const FIGHT_END = total - 12;
  const intro = f < INTRO_F;
  const settled = f >= FIGHT_END;
  const fightFrames = FIGHT_END - INTRO_F;
  const ff = Math.max(0, f - INTRO_F);

  const stepIdx = intro ? 0 : settled ? events.length - 1 : Math.min(events.length - 1, Math.floor((ff / Math.max(1, fightFrames)) * events.length));
  const ev = events[stepIdx] || { round: 1, redHp: 100, blueHp: 100, attacker: "do", dmg: 0, crit: false, heal: 0 };
  const prevEv = stepIdx > 0 ? events[stepIdx - 1] : { redHp: 100, blueHp: 100 };

  const framesPerEv = fightFrames / Math.max(1, events.length);
  const localT = intro ? 0 : settled ? 1 : (ff - stepIdx * framesPerEv) / Math.max(1, framesPerEv);
  const curRedHp = intro ? 100 : settled ? finalRedHp : Math.round(prevEv.redHp + (ev.redHp - prevEv.redHp) * Math.min(1, localT));
  const curBlueHp = intro ? 100 : settled ? finalBlueHp : Math.round(prevEv.blueHp + (ev.blueHp - prevEv.blueHp) * Math.min(1, localT));

  const redAttacking = !intro && !settled && ev.attacker === "do" && localT < 0.72;
  const blueAttacking = !intro && !settled && ev.attacker === "xanh" && localT < 0.72;
  const isImpact = !intro && !settled && localT > 0.22 && localT < 0.6;
  const shakeAmt = isImpact ? (ev.crit ? 6.5 : 3) : 0;

  c.save();
  drawCameraShake(c, f, shakeAmt);
  drawBackdrop(c, W, H, "#24130f", "#08070a", settled ? (winnerSide === "do" ? "rgba(239,68,68,0.32)" : "rgba(34,211,238,0.32)") : "rgba(249,115,22,0.24)");
  const badge = intro ? "SỚI GÀ HOÀNG GIA" : settled ? (winnerSide === "do" ? "GÀ ĐỎ THẮNG!" : "GÀ XANH THẮNG!") : `HIỆP ${ev.round}`;
  const badgeCol = intro ? PALETTE.goldA : settled ? (winnerSide === "do" ? PALETTE.crimson : PALETTE.cyan) : PALETTE.amber;
  drawHeader(c, W, "ĐẤU TRƯỜNG GÀ CHIẾN VIP", `${userName} • Cửa ${pickSide === "do" ? "GÀ ĐỎ" : "GÀ XANH"} (${vnd(bet)}đ)`, badge, badgeCol);

  // Arena spotlight floor
  drawPanel(c, 32, 118, W - 64, 192, settled ? badgeCol : "rgba(255,255,255,0.14)", "rgba(15,12,18,0.86)");

  if (settled) {
    const winX = winnerSide === "do" ? 170 : W - 170;
    drawBurstRays(c, winX, 224, f, 110, badgeCol, 10);
  }

  // HP bars
  drawProgressBar(c, 48, 130, 236, 24, curRedHp / 100, "#ef4444", "#f97316", `ĐỎ: ${Math.max(0, curRedHp)}/100`);
  drawProgressBar(c, W - 284, 130, 236, 24, curBlueHp / 100, "#06b6d4", "#3b82f6", `XANH: ${Math.max(0, curBlueHp)}/100`);
  c.fillStyle = PALETTE.goldA;
  c.font = `900 20px ${FONT_MONO}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("VS", W / 2, 142);

  // Mid-air leap + lunge animation
  const lunge = Math.sin(Math.min(1, localT * 1.45) * Math.PI) * 74;
  const leapY = (redAttacking || blueAttacking) ? -Math.sin(Math.min(1, localT * 1.4) * Math.PI) * 28 : 0;
  const hitShake = isImpact ? (f % 2 === 0 ? 6 : -6) : 0;

  const redX = 160 + (redAttacking ? lunge : 0) + (blueAttacking ? hitShake : 0);
  const blueX = W - 160 - (blueAttacking ? lunge : 0) + (redAttacking ? hitShake : 0);
  const redY = 236 + (redAttacking ? leapY : 0);
  const blueY = 236 + (blueAttacking ? leapY : 0);
  const flap = Math.sin(f * 1.3);

  drawRoosterFighter(c, redX, redY, true, "#ef4444", "#f97316", curRedHp <= 0, blueAttacking && isImpact, flap);
  drawRoosterFighter(c, blueX, blueY, false, "#0ea5e9", "#38bdf8", curBlueHp <= 0, redAttacking && isImpact, -flap);

  // Flying feathers + shockwave + floating damage
  if (!intro && !settled && ev.dmg > 0 && localT > 0.22 && localT < 0.92) {
    const targetX = ev.attacker === "do" ? blueX : redX;
    const targetY = ev.attacker === "do" ? blueY : redY;
    const tImp = clamp01((localT - 0.22) / 0.7);
    drawShockwave(c, targetX, targetY, tImp, ev.crit ? 82 : 52, ev.crit ? "#fde047" : "#ffffff", ev.crit ? 4 : 2.5);
    drawImpactSparks(c, targetX, targetY, tImp, ev.attacker === "do" ? "#fb923c" : "#38bdf8", ev.crit ? 14 : 9, 76);

    // Flying feather particles
    for (let k = 0; k < 4; k++) {
      const fx = targetX + (hash01(stepIdx * 10 + k) - 0.5) * 60 * tImp;
      const fy = targetY - 10 - tImp * 35 + k * 8;
      c.fillStyle = ev.attacker === "do" ? "#38bdf8" : "#ef4444";
      c.fillRect(fx, fy, 7, 3);
    }

    c.textAlign = "center";
    c.font = `900 ${ev.crit ? 22 : 17}px ${FONT_MONO}`;
    c.fillStyle = ev.crit ? "#fde047" : "#ff5c6c";
    c.fillText(`${ev.crit ? "CHÍ MẠNG! " : ""}-${ev.dmg}`, targetX, targetY - 40 - tImp * 18);
  }
  if (!intro && !settled && ev.heal > 0 && localT > 0.45) {
    c.textAlign = "center";
    c.font = `800 14px ${FONT_MONO}`;
    c.fillStyle = PALETTE.emerald;
    c.fillText(`+${ev.heal} HP`, blueX, 282);
  }

  if (intro) {
    drawPill(c, W / 2 - 110, 198, 220, 42, f < 4 ? "CHUẨN BỊ!" : "CHIẾN!!", {
      bg: "rgba(251,191,36,0.28)", stroke: PALETTE.goldA, color: "#ffffff", fontSize: 20, mono: true,
    });
  } else if (settled) {
    if (won) drawConfetti(c, f, FIGHT_END, W, H, 26);
    drawPill(c, W / 2 - 145, 206, 290, 42, won ? `THẮNG +${vnd(delta)} VNĐ!` : `THUA -${vnd(bet)} VNĐ`, {
      bg: won ? "rgba(16,185,129,0.32)" : "rgba(239,68,68,0.32)",
      stroke: won ? PALETTE.emerald : PALETTE.crimson,
      color: "#ffffff",
      fontSize: 18,
      mono: true,
    });
  }

  const footerText = intro
    ? "Hai chiến kê bước vào sới gà Hoàng Gia!"
    : settled
      ? `${winnerSide === "do" ? "GÀ ĐỎ" : "GÀ XANH"} thắng sau ${ev.round} hiệp • Ví: ${vnd(balance)} VNĐ`
      : `Hiệp ${ev.round}: ${ev.attacker === "do" ? "Gà Đỏ tung cước" : "Gà Xanh phản công"}${ev.crit ? " CHÍ MẠNG!" : "!"} (-${ev.dmg} HP)`;
  drawFooter(c, W, H, footerText, settled && won ? PALETTE.emerald : PALETTE.goldA);
  c.restore();
}

async function daGaCommand(ctx) {
  const p = ctx.prefix;
  const raw = norm(ctx.args[0]);
  const pickSide = ["do", "đỏ", "red"].includes(raw) ? "do" : ["xanh", "blue"].includes(raw) ? "xanh" : "";
  if (!pickSide) return ctx.fail(`Dùng: ${p}daga <do|xanh> <tiền>\n🔴 Gà Đỏ: Tốc độ cao, crit mạnh\n🔵 Gà Xanh: Giáp cứng, hồi máu`);
  const { bet } = await resolveBet(ctx, ctx.args[1], 1000, "Đá Gà VIP");

  // === CÂN BẰNG: 2 gà có stat khác nhau, ai đánh trước xen kẽ mỗi hiệp ===
  // Gà Đỏ: dame 14-24, crit 25% x1.7 (tấn công nhanh)
  // Gà Xanh: dame 10-20, crit 15% x1.5, giáp giảm 15% dmg nhận, hồi 3-6 HP/hiệp (tank)
  let redHp = 100, blueHp = 100, rounds = 0;
  const BLUE_ARMOR = 0.85;
  const events = [];
  while (redHp > 0 && blueHp > 0 && rounds < 25) {
    rounds++;
    const redFirst = rounds % 2 === 1;

    if (redFirst) {
      const redCrit = Math.random() < 0.25;
      const rDmg = Math.round((14 + rand(11)) * (redCrit ? 1.7 : 1) * BLUE_ARMOR);
      blueHp -= rDmg;
      events.push({ round: rounds, redHp: Math.max(0, redHp), blueHp: Math.max(0, blueHp), attacker: "do", dmg: rDmg, crit: redCrit, heal: 0 });
      if (blueHp <= 0) break;

      const heal = 3 + rand(4);
      blueHp = Math.min(100, blueHp + heal);
      const blueCrit = Math.random() < 0.15;
      const bDmg = Math.round((10 + rand(11)) * (blueCrit ? 1.5 : 1));
      redHp -= bDmg;
      events.push({ round: rounds, redHp: Math.max(0, redHp), blueHp: Math.max(0, blueHp), attacker: "xanh", dmg: bDmg, crit: blueCrit, heal });
    } else {
      const blueCrit = Math.random() < 0.15;
      const bDmg = Math.round((10 + rand(11)) * (blueCrit ? 1.5 : 1));
      redHp -= bDmg;
      events.push({ round: rounds, redHp: Math.max(0, redHp), blueHp: Math.max(0, blueHp), attacker: "xanh", dmg: bDmg, crit: blueCrit, heal: 0 });
      if (redHp <= 0) break;

      const redCrit = Math.random() < 0.25;
      const rDmg = Math.round((14 + rand(11)) * (redCrit ? 1.7 : 1) * BLUE_ARMOR);
      blueHp -= rDmg;
      const heal = blueHp > 0 ? 3 + rand(4) : 0;
      if (heal > 0) blueHp = Math.min(100, blueHp + heal);
      events.push({ round: rounds, redHp: Math.max(0, redHp), blueHp: Math.max(0, blueHp), attacker: "do", dmg: rDmg, crit: redCrit, heal });
    }
  }
  const winnerSide = blueHp <= 0 ? "do" : redHp <= 0 ? "xanh" : (redHp >= blueHp ? "do" : "xanh");
  const won = pickSide === winnerSide;
  const delta = won ? Math.floor(bet * 0.95) : -bet;
  const next = await changeCoins(ctx.uid, delta, { win: won, loss: !won, xp: won ? 25 : 5, name: nameOf(ctx) });
  const redLabel = redHp <= 0 ? "GỤC NGÃ" : `HP: ${redHp}`;
  const blueLabel = blueHp <= 0 ? "GỤC NGÃ" : `HP: ${blueHp}`;
  const userName = nameOf(ctx);
  const caption = [
    `🐓 ĐẤU TRƯỜNG GÀ CHIẾN (${rounds} hiệp)`,
    `• 🔴 Gà Đỏ: ${redLabel} | 🔵 Gà Xanh: ${blueLabel}`,
    `• Chiến thắng: ${winnerSide === "do" ? "🔴 GÀ ĐỎ 🔥" : "🔵 GÀ XANH ❄️"}`,
    `• Bạn đặt: ${pickSide === "do" ? "🔴 GÀ ĐỎ" : "🔵 GÀ XANH"} | Cược: ${fmtCoins(bet)}`,
    `• ${won ? `🎉 THẮNG +${fmtCoins(delta)}` : `😢 THUA -${fmtCoins(bet)}`}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");
  return sendGameVideo(ctx, {
    width: 640,
    height: 380,
    fps: 13,
    totalFrames: 56,
    prefix: "daga",
    caption,
    drawFrame: (c, f, total, W, H) => drawDaGaVideoFrame(c, f, total, W, H, { userName, pickSide, winnerSide, events, finalRedHp: Math.max(0, redHp), finalBlueHp: Math.max(0, blueHp), bet, delta, balance: next.coins }),
    sfx: (m) => {
      m.gong(0.05, 0.30);
      const steps = Math.min(8, events.length);
      for (let i = 0; i < steps; i++) {
        const t = 0.58 + (i / steps) * 2.55;
        m.slash(t, 0.22);
        if (events[Math.min(events.length - 1, Math.floor((i / steps) * events.length))]?.crit) {
          m.crit(t + 0.08, 0.26);
        } else {
          m.impact(t + 0.08, 0.9);
        }
      }
      if (won) m.fanfare(3.38, 0.26);
      else m.sad(3.38, 0.20);
    },
    fallbackRenderFn: () => renderDaGaCard({ userName, pickSide, winnerSide, redHp: Math.max(0, redHp), blueHp: Math.max(0, blueHp), rounds, bet, delta, balance: next.coins }),
  });
}

export const COMMANDS = {
  vip: { run: vipCommand, cat: "game_reg", cooldown: 3, role: "user", aliases: ["vipinfo", "dacquyen"], usage: "{p}vip [nhan]", desc: "[Cần ĐK] Xem thẻ cấp bậc VIP & nhận hoàn tiền 24h" },
  nhiemvu: { run: questCommand, cat: "game_reg", cooldown: 3, role: "user", short: "nv", aliases: ["nv", "quest"], usage: "{p}nhiemvu [nhan]", desc: "[Cần ĐK] Nhiệm vụ game thủ hằng ngày nhận VNĐ" },
  vongquay: { run: wheelCommand, cat: "game", cooldown: 3, role: "user", short: "vq", aliases: ["luckywheel", "vq"], usage: "{p}vongquay <tiền>", desc: "[Cần ĐK] Vòng Quay Hoàng Gia Video x10 VIP" },
  duaxe: { run: raceCommand, cat: "game", cooldown: 3, role: "user", short: "dx", aliases: ["dx", "race", "duathu"], usage: "{p}duaxe <1-4> <tiền>", desc: "[Cần ĐK] Đua Siêu Xe F1 Video 4 làn (x3.6)" },
  daga: { run: daGaCommand, cat: "game", cooldown: 3, role: "user", short: "dg", aliases: ["dg", "ga"], usage: "{p}daga <do|xanh> <tiền>", desc: "[Cần ĐK] Đấu Trường Gà Chiến Video Đỏ vs Xanh" },
};
