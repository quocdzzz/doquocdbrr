// VIP PvP & Arcade Pack (Free Mini-Games): Cò Quay Nga (sungluc), Cờ Tỷ Phú (typhu), Bài UNO (uno), Xếp Số 2048 (game2048)
import {
  formatFreeReward,
  nameOf,
  norm,
  pick,
  rand,
  rewardIfRegistered,
  sessionStore,
  shuffle,
  takeCooldown,
  vnd,
} from "./common.js";
import {
  bindRoomMessage,
  registerThreadRoom,
  unregisterThreadRoom,
} from "../../services/game-rooms.js";
import { notifyUser } from "../../services/bots.js";
import {
  createCanvas,
  drawBackdrop,
  drawFooter,
  drawHeader,
  drawPanel,
  drawPill,
  fit,
  FONT_MONO,
  FONT_UI,
  PALETTE,
  roundRect,
  saveCanvas,
  sendGameCanvas,
} from "../../utils/game-canvas-extra.js";
import { sendRevolverVideo } from "../../utils/game-video-action.js";

// =====================================================================
// 1. CÒ QUAY NGA (Russian Roulette — Solo vs Bot hoặc Phòng Nhóm)
// =====================================================================
const revolverRooms = sessionStore(15 * 60_000);

export async function renderRevolverCard({ players, turnIdx, chamber, bulletSlot, deadUid, log, started }) {
  const W = 900, H = 560;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#241014", "#08070a", "rgba(255,92,108,0.22)");
  drawHeader(c, W, "CÒ QUAY NGA (6 VIÊN)", started ? `Ổ đạn đang ở nấc ${chamber + 1}/6` : "Phòng chờ — Thả ❤️ hoặc gõ 'thamgia'", deadUid ? "ĐOÀNG!" : started ? "CĂNG THẲNG" : "CHỜ NGƯỜI", deadUid ? PALETTE.crimson : PALETTE.amber);

  // Cylinder visual on left
  const cx = 215, cy = 305, R = 135;
  c.beginPath();
  c.arc(cx, cy, R, 0, Math.PI * 2);
  c.fillStyle = "#1f2937";
  c.fill();
  c.strokeStyle = PALETTE.goldB;
  c.lineWidth = 6;
  c.stroke();

  for (let i = 0; i < 6; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 6;
    const bx = cx + Math.cos(a) * 78;
    const by = cy + Math.sin(a) * 78;
    const fired = i < chamber;
    const isHit = deadUid && i === bulletSlot;
    c.beginPath();
    c.arc(bx, by, 26, 0, Math.PI * 2);
    c.fillStyle = isHit ? PALETTE.crimson : fired ? "#090a0f" : i === chamber ? "rgba(251,191,36,0.35)" : "#475569";
    c.fill();
    c.strokeStyle = i === chamber ? PALETTE.goldA : "rgba(255,255,255,0.22)";
    c.lineWidth = 2.5;
    c.stroke();
    c.fillStyle = "#fff";
    c.font = `800 15px ${FONT_MONO}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(isHit ? "X" : fired ? "-" : String(i + 1), bx, by + 1);
  }

  // Players list on right
  const rx = 400, rw = 460;
  drawPanel(c, rx, 140, rw, 300, PALETTE.amber);
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText("NGƯỜI CHƠI TRONG BÀN", rx + 22, 176);

  players.slice(0, 6).forEach((pl, i) => {
    const py = 196 + i * 38;
    const cur = started && i === turnIdx && pl.alive;
    roundRect(c, rx + 20, py, rw - 40, 32, 8);
    c.fillStyle = !pl.alive ? "rgba(255,92,108,0.16)" : cur ? "rgba(251,191,36,0.20)" : "rgba(255,255,255,0.04)";
    c.fill();
    c.fillStyle = !pl.alive ? PALETTE.crimson : cur ? PALETTE.goldA : PALETTE.text;
    c.font = `700 15px ${FONT_UI}`;
    c.fillText(fit(c, `${i + 1}. ${pl.name}${pl.isBot ? " [BOT]" : ""}`, 260), rx + 32, py + 21);
    c.textAlign = "right";
    c.fillText(!pl.alive ? "TRÚNG ĐẠN" : cur ? "LƯỢT BÓP CÒ" : "CÒN SỐNG", rx + rw - 32, py + 21);
    c.textAlign = "left";
  });

  drawFooter(c, W, H, log || "Nhắn trực tiếp: bop (bóp cò) | xoay (xoay ổ đạn rồi bóp)", PALETTE.goldA);
  return saveCanvas(canvas, "sungluc");
}

async function processRevolverMove(ctx, text) {
  const tid = String(ctx.message.threadId);
  const g = revolverRooms.get(tid);
  if (!g || !g.started) return false;
  const cur = g.players[g.turnIdx];
  if (!cur || cur.uid !== ctx.uid) {
    await ctx.fail(`Chưa tới lượt bạn! Đang tới lượt ${cur?.name || "người khác"}.`);
    return true;
  }
  const spin = ["xoay", "spin"].includes(text);
  const chamberBefore = g.chamber;
  if (spin) g.chamber = rand(6);
  g.ts = Date.now();
  const hit = g.chamber === g.bulletSlot;
  if (hit) {
    cur.alive = false;
    const alive = g.players.filter((p) => p.alive);
    if (alive.length <= 1) {
      revolverRooms.delete(tid);
      unregisterThreadRoom(tid, "sungluc");
      const winner = alive[0];
      let rewardLine = "";
      if (winner && !winner.isBot && takeCooldown(`sungluc:${winner.uid}`, 45_000) === 0) {
        const res = await rewardIfRegistered(winner.uid, 2000, { win: true, xp: 25, name: winner.name });
        rewardLine = formatFreeReward(res, ctx.prefix);
      }
      const log = `${cur.name} trúng đạn! ${winner?.name || ""} thắng!`;
      const caption = `💥 ĐOÀNG! ${cur.name} trúng đạn ở nấc ${g.chamber + 1}!\n🏆 NGƯỜI CHIẾN THẮNG: ${winner?.name || "Không ai"}\n${rewardLine}`;
      await sendRevolverVideo(
        ctx,
        { shooterName: cur.name, spin, hit: true, chamberBefore, chamberAfter: g.chamber, players: g.players, log, winnerName: winner?.name || null },
        caption,
        () => renderRevolverCard({ ...g, deadUid: cur.uid, log }),
      );
      return true;
    }
    g.bulletSlot = rand(6);
    g.chamber = 0;
  } else {
    g.chamber = (g.chamber + 1) % 6;
  }

  // Advance to next alive player
  do {
    g.turnIdx = (g.turnIdx + 1) % g.players.length;
  } while (!g.players[g.turnIdx].alive);

  // If next is Bot, auto-pull trigger
  let botLog = hit ? `${cur.name} bị loại! Nạp lại ổ đạn.` : `${cur.name} ${spin ? "xoay ổ & " : ""}bóp cò: CẠCH! An toàn.`;
  const nextPl = g.players[g.turnIdx];
  if (nextPl?.isBot) {
    const botHit = g.chamber === g.bulletSlot;
    if (botHit) {
      nextPl.alive = false;
      revolverRooms.delete(tid);
      const res = takeCooldown(`sungluc:${ctx.uid}`, 45_000) === 0
        ? await rewardIfRegistered(ctx.uid, 2000, { win: true, xp: 25, name: nameOf(ctx) })
        : null;
      const log = "Bot trúng đạn! Bạn chiến thắng!";
      const caption = `💥 ĐOÀNG! Bot tự bắn trúng ở nấc ${g.chamber + 1}!\n🎉 BẠN THẮNG!\n${res ? formatFreeReward(res, ctx.prefix) : ""}`;
      await sendRevolverVideo(
        ctx,
        { shooterName: `${cur.name} → Bot`, spin, hit: true, chamberBefore, chamberAfter: g.chamber, players: g.players, log, winnerName: nameOf(ctx) },
        caption,
        () => renderRevolverCard({ ...g, deadUid: nextPl.uid, log }),
      );
      return true;
    }
    g.chamber = (g.chamber + 1) % 6;
    g.turnIdx = 0;
    botLog += ` | Bot bóp cò: CẠCH! Tới lượt bạn!`;
  }

  const caption = `🔫 CÒ QUAY NGA\n• ${botLog}\n👉 Lượt ${g.players[g.turnIdx].name}: nhắn 'bop' hoặc 'xoay'!`;
  await sendRevolverVideo(
    ctx,
    { shooterName: cur.name, spin, hit, chamberBefore, chamberAfter: g.chamber, players: g.players, log: botLog, winnerName: null },
    caption,
    () => renderRevolverCard({ ...g, deadUid: null, log: botLog }),
  );
  return true;
}

async function sungLucCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const arg = norm(ctx.args[0]);
  if (["bop", "bóp", "xoay", "spin"].includes(arg)) {
    if (await processRevolverMove(ctx, arg)) return;
  }
  if (["phong", "phòng", "tao", "tạo"].includes(arg)) {
    const g = {
      hostUid: ctx.uid,
      started: false,
      players: [{ uid: ctx.uid, name: nameOf(ctx), alive: true, isBot: false }],
      turnIdx: 0,
      chamber: 0,
      bulletSlot: rand(6),
      ts: Date.now(),
    };
    revolverRooms.set(tid, g);
    registerThreadRoom(tid, {
      game: "sungluc",
      hostUid: ctx.uid,
      onJoin: async (jCtx, uid, name) => {
        if (g.started || g.players.some((p) => p.uid === uid) || g.players.length >= 6) return false;
        g.players.push({ uid, name, alive: true, isBot: false });
        const sent = await sendGameCanvas(jCtx, () => renderRevolverCard({ ...g, deadUid: null, log: `${name} đã vào bàn (${g.players.length}/6)!` }), `🔫 ${name} đã tham gia Cò Quay Nga (${g.players.length}/6)! Chủ phòng gõ 'batdau' để chơi!`);
        bindRoomMessage(tid, sent, "sungluc");
        return true;
      },
      onStart: async (sCtx) => {
        if (g.players.length < 2) return sCtx.fail("Cần ít nhất 2 người (thả ❤️ hoặc gõ 'thamgia').");
        g.started = true;
        unregisterThreadRoom(tid, "sungluc");
        return sendGameCanvas(sCtx, () => renderRevolverCard({ ...g, deadUid: null, log: `Bắt đầu! Lượt của ${g.players[0].name} — nhắn 'bop' hoặc 'xoay'` }), `🔫 CÒ QUAY NGA BẮT ĐẦU! Lượt ${g.players[0].name}: nhắn 'bop' hoặc 'xoay'!`);
      },
      onCancel: async () => { revolverRooms.delete(tid); unregisterThreadRoom(tid, "sungluc"); },
    });
    const sent = await sendGameCanvas(ctx, () => renderRevolverCard({ ...g, deadUid: null, log: "Thả ❤️ hoặc gõ 'thamgia' để vào bàn • 'batdau' để chơi!" }), `🔫 MỞ BÀN CÒ QUAY NGA!\n• Thả tim ❤️ hoặc gõ 'thamgia' để vào\n• Chủ bàn gõ 'batdau' để khai súng!`);
    bindRoomMessage(tid, sent, "sungluc");
    return;
  }

  // Solo vs Bot immediately
  const g = {
    hostUid: ctx.uid,
    started: true,
    players: [
      { uid: ctx.uid, name: nameOf(ctx), alive: true, isBot: false },
      { uid: "BOT", name: "Cao Thủ Bot", alive: true, isBot: true },
    ],
    turnIdx: 0,
    chamber: 0,
    bulletSlot: rand(6),
    ts: Date.now(),
  };
  revolverRooms.set(tid, g);
  const caption = `🔫 CÒ QUAY NGA (Solo vs Bot)\n• Có 1 viên đạn trong 6 nấc!\n👉 Nhắn trực tiếp: bop (bóp cò) hoặc xoay (xoay ổ đạn)\n💡 Mở phòng nhóm: ${ctx.prefix}sungluc phong`;
  return sendGameCanvas(ctx, () => renderRevolverCard({ ...g, deadUid: null, log: "Lượt của bạn! Nhắn 'bop' hoặc 'xoay' để thử vận may!" }), caption);
}

// =====================================================================
// 2. CỜ TỶ PHÚ NHANH (Mini Monopoly — 12 Ô Địa Danh Việt Nam)
// =====================================================================
const MONO_TILES = [
  { name: "XUẤT PHÁT", price: 0, rent: 0, color: "#10b981" },
  { name: "HỒ GƯƠM", price: 1200, rent: 450, color: "#38bdf8" },
  { name: "HẠ LONG", price: 1500, rent: 550, color: "#38bdf8" },
  { name: "CƠ HỘI", price: 0, rent: 0, color: "#a78bfa" },
  { name: "HUẾ", price: 1800, rent: 700, color: "#f59e0b" },
  { name: "ĐÀ NẴNG", price: 2200, rent: 850, color: "#f59e0b" },
  { name: "SÂN BAY", price: 2500, rent: 950, color: "#ec4899" },
  { name: "HỘI AN", price: 2600, rent: 1000, color: "#ef4444" },
  { name: "NHA TRANG", price: 2800, rent: 1100, color: "#ef4444" },
  { name: "THUẾ", price: 0, rent: 600, color: "#64748b" },
  { name: "PHÚ QUỐC", price: 3200, rent: 1300, color: "#eab308" },
  { name: "SÀI GÒN", price: 3800, rent: 1600, color: "#eab308" },
];
const monopolyGames = sessionStore(20 * 60_000);

export async function renderMonopolyCard({ players, owners, turnIdx, dice, log }) {
  const W = 940, H = 640;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#0e221b", "#070b09", "rgba(16,185,129,0.20)");
  drawHeader(c, W, "CỜ TỶ PHÚ VIỆT NAM", `Xúc xắc vừa tung: ${dice || "-"} • Mục tiêu 20.000$ hoặc phá sản đối thủ`, `LƯỢT ${players[turnIdx]?.name || ""}`, PALETTE.emerald);

  // 4x4 perimeter positions for 12 tiles: top(4), right(2), bot(4), left(2)
  const coords = [
    [40, 130], [216, 130], [392, 130], [568, 130],
    [568, 232], [568, 334],
    [568, 436], [392, 436], [216, 436], [40, 436],
    [40, 334], [40, 232],
  ];
  const tw = 166, th = 92;
  MONO_TILES.forEach((tile, idx) => {
    const [x, y] = coords[idx];
    const ownerIdx = owners[idx];
    roundRect(c, x, y, tw, th, 12);
    c.fillStyle = ownerIdx != null ? `${players[ownerIdx]?.color || tile.color}28` : "rgba(255,255,255,0.05)";
    c.fill();
    c.strokeStyle = ownerIdx != null ? players[ownerIdx]?.color : tile.color;
    c.lineWidth = 2;
    c.stroke();

    c.fillStyle = tile.color;
    c.fillRect(x + 12, y + 8, tw - 24, 5);
    c.textAlign = "center";
    c.fillStyle = PALETTE.text;
    c.font = `800 13px ${FONT_UI}`;
    c.fillText(tile.name, x + tw / 2, y + 32);
    c.fillStyle = PALETTE.muted;
    c.font = `700 12px ${FONT_MONO}`;
    c.fillText(tile.price ? `$${tile.price}` : tile.rent ? `-$${tile.rent}` : "EVENT", x + tw / 2, y + 52);

    // Player tokens on tile
    const here = players.filter((p) => p.pos === idx && p.cash > 0);
    here.forEach((p, hi) => {
      c.beginPath();
      c.arc(x + 28 + hi * 24, y + 74, 9, 0, Math.PI * 2);
      c.fillStyle = p.color;
      c.fill();
      c.strokeStyle = "#fff";
      c.lineWidth = 1.5;
      c.stroke();
    });
  });

  // Right player scoreboard
  const sx = 748, sw = 156;
  drawPanel(c, sx, 130, sw, 398, PALETTE.goldA);
  c.textAlign = "left";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText("TÀI SẢN", sx + 14, 160);
  players.forEach((p, i) => {
    const py = 180 + i * 76;
    roundRect(c, sx + 10, py, sw - 20, 66, 10);
    c.fillStyle = i === turnIdx ? "rgba(253,224,141,0.14)" : "rgba(255,255,255,0.04)";
    c.fill();
    c.fillStyle = p.color;
    c.font = `800 13px ${FONT_UI}`;
    c.fillText(fit(c, p.name, sw - 30), sx + 18, py + 24);
    c.fillStyle = PALETTE.text;
    c.font = `800 16px ${FONT_MONO}`;
    c.fillText(`$${vnd(p.cash)}`, sx + 18, py + 50);
  });

  drawFooter(c, W, H, log || "Nhắn trực tiếp: tung (tung xúc xắc) | mua (mua đất) | bo (bỏ qua)", PALETTE.goldA);
  return saveCanvas(canvas, "typhu");
}

function advanceMonopoly(g, pIdx) {
  const pl = g.players[pIdx];
  const roll = rand(6) + 1;
  const oldPos = pl.pos;
  pl.pos = (pl.pos + roll) % MONO_TILES.length;
  let note = `${pl.name} tung được ${roll} → tới ${MONO_TILES[pl.pos].name}`;
  if (pl.pos < oldPos) {
    pl.cash += 1500;
    note += " (+$1.500 qua Xuất Phát)";
  }
  const tile = MONO_TILES[pl.pos];
  const owner = g.owners[pl.pos];
  if (tile.name === "CƠ HỘI") {
    const bonus = pick([1000, 1500, -500, 800]);
    pl.cash += bonus;
    note += bonus >= 0 ? ` (Cơ Hội +$${bonus})` : ` (Sửa nhà -$${-bonus})`;
  } else if (tile.name === "THUẾ") {
    pl.cash -= tile.rent;
    note += ` (Nộp thuế -$${tile.rent})`;
  } else if (owner != null && owner !== pIdx) {
    pl.cash -= tile.rent;
    g.players[owner].cash += tile.rent;
    note += ` (Trả tiền thuê $${tile.rent} cho ${g.players[owner].name})`;
  } else if (tile.price > 0 && owner == null) {
    if (pl.isBot && pl.cash >= tile.price + 500) {
      pl.cash -= tile.price;
      g.owners[pl.pos] = pIdx;
      note += ` (Bot mua ${tile.name} giá $${tile.price})`;
    } else if (!pl.isBot && pl.cash >= tile.price) {
      g.awaitingBuy = pl.pos;
      note += ` • Mua giá $${tile.price}? Nhắn 'mua' hoặc 'bo'`;
    }
  }
  return { roll, note };
}

async function processMonopolyMove(ctx, text) {
  const tid = String(ctx.message.threadId);
  const g = monopolyGames.get(tid);
  if (!g || !g.started) return false;
  const cur = g.players[g.turnIdx];
  if (!cur || cur.uid !== ctx.uid) {
    await ctx.fail(`Chưa tới lượt bạn! Đang tới lượt ${cur?.name}.`);
    return true;
  }
  g.ts = Date.now();
  let log = "";

  if (g.awaitingBuy != null) {
    const tileIdx = g.awaitingBuy;
    g.awaitingBuy = null;
    if (["mua", "buy"].includes(text)) {
      const price = MONO_TILES[tileIdx].price;
      if (cur.cash >= price) {
        cur.cash -= price;
        g.owners[tileIdx] = g.turnIdx;
        log = `${cur.name} đã mua ${MONO_TILES[tileIdx].name} ($${price})!`;
      } else {
        log = `${cur.name} không đủ tiền mua!`;
      }
    } else {
      log = `${cur.name} bỏ qua mua ${MONO_TILES[tileIdx].name}.`;
    }
    g.turnIdx = (g.turnIdx + 1) % g.players.length;
  } else if (["tung", "roll", "di"].includes(text)) {
    const res = advanceMonopoly(g, g.turnIdx);
    g.lastDice = res.roll;
    log = res.note;
    if (g.awaitingBuy == null) g.turnIdx = (g.turnIdx + 1) % g.players.length;
  } else {
    return false;
  }

  // Bot auto-turn if it's bot's turn now
  while (g.awaitingBuy == null && g.players[g.turnIdx]?.isBot && !g.players.some((p) => p.cash <= 0 || p.cash >= 20_000)) {
    const bRes = advanceMonopoly(g, g.turnIdx);
    g.lastDice = bRes.roll;
    log = `${log} | ${bRes.note}`;
    g.turnIdx = (g.turnIdx + 1) % g.players.length;
  }

  const bankrupt = g.players.find((p) => p.cash <= 0);
  const rich = g.players.find((p) => p.cash >= 20_000);
  if (bankrupt || rich) {
    const winner = [...g.players].sort((a, b) => b.cash - a.cash)[0];
    monopolyGames.delete(tid);
    let rewardLine = "";
    if (!winner.isBot && takeCooldown(`typhu:${winner.uid}`, 60_000) === 0) {
      const res = await rewardIfRegistered(winner.uid, 3000, { win: true, xp: 35, name: winner.name });
      rewardLine = formatFreeReward(res, ctx.prefix);
    }
    const caption = `🎩 CỜ TỶ PHÚ KẾT THÚC!\n🏆 TỶ PHÚ CHIẾN THẮNG: ${winner.name} ($${vnd(winner.cash)})\n${rewardLine}`;
    await sendGameCanvas(ctx, () => renderMonopolyCard({ ...g, dice: g.lastDice, log: `KẾT THÚC! ${winner.name} chiến thắng!` }), caption);
    return true;
  }

  const nextHint = g.awaitingBuy != null ? "Nhắn 'mua' hoặc 'bo'!" : `Lượt ${g.players[g.turnIdx].name}: nhắn 'tung'!`;
  const caption = `🎩 CỜ TỶ PHÚ\n• ${log}\n👉 ${nextHint}`;
  await sendGameCanvas(ctx, () => renderMonopolyCard({ ...g, dice: g.lastDice, log }), caption);
  return true;
}

async function tyPhuCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const arg = norm(ctx.args[0]);
  if (["tung", "mua", "bo", "roll"].includes(arg) && (await processMonopolyMove(ctx, arg))) return;

  const COLORS = ["#38bdf8", "#f59e0b", "#ec4899", "#a78bfa"];
  if (["phong", "phòng", "tao", "tạo"].includes(arg)) {
    const g = {
      hostUid: ctx.uid,
      started: false,
      players: [{ uid: ctx.uid, name: nameOf(ctx), pos: 0, cash: 8000, color: COLORS[0], isBot: false }],
      owners: {},
      turnIdx: 0,
      lastDice: 0,
      awaitingBuy: null,
      ts: Date.now(),
    };
    monopolyGames.set(tid, g);
    registerThreadRoom(tid, {
      game: "typhu",
      hostUid: ctx.uid,
      onJoin: async (jCtx, uid, name) => {
        if (g.started || g.players.some((p) => p.uid === uid) || g.players.length >= 4) return false;
        g.players.push({ uid, name, pos: 0, cash: 8000, color: COLORS[g.players.length], isBot: false });
        const sent = await sendGameCanvas(jCtx, () => renderMonopolyCard({ ...g, dice: 0, log: `${name} vào bàn (${g.players.length}/4)!` }), `🎩 ${name} đã vào Cờ Tỷ Phú (${g.players.length}/4)!`);
        bindRoomMessage(tid, sent, "typhu");
        return true;
      },
      onStart: async (sCtx) => {
        if (g.players.length < 2) return sCtx.fail("Cần ít nhất 2 người (thả ❤️ hoặc 'thamgia').");
        g.started = true;
        unregisterThreadRoom(tid, "typhu");
        return sendGameCanvas(sCtx, () => renderMonopolyCard({ ...g, dice: 0, log: `Bắt đầu! ${g.players[0].name} nhắn 'tung'` }), `🎩 BẮT ĐẦU CỜ TỶ PHÚ! Lượt ${g.players[0].name}: nhắn 'tung'!`);
      },
      onCancel: async () => { monopolyGames.delete(tid); unregisterThreadRoom(tid, "typhu"); },
    });
    const sent = await sendGameCanvas(ctx, () => renderMonopolyCard({ ...g, dice: 0, log: "Thả ❤️ hoặc 'thamgia' để vào • 'batdau' để chơi!" }), `🎩 MỞ BÀN CỜ TỶ PHÚ! Thả ❤️ để tham gia, chủ bàn gõ 'batdau'!`);
    bindRoomMessage(tid, sent, "typhu");
    return;
  }

  const g = {
    hostUid: ctx.uid,
    started: true,
    players: [
      { uid: ctx.uid, name: nameOf(ctx), pos: 0, cash: 8000, color: COLORS[0], isBot: false },
      { uid: "BOT", name: "Bot Tỷ Phú", pos: 0, cash: 8000, color: COLORS[1], isBot: true },
    ],
    owners: {},
    turnIdx: 0,
    lastDice: 0,
    awaitingBuy: null,
    ts: Date.now(),
  };
  monopolyGames.set(tid, g);
  const caption = `🎩 CỜ TỶ PHÚ VIỆT NAM (Solo vs Bot • Vốn $8.000)\n👉 Nhắn trực tiếp 'tung' để tung xúc xắc! (Hoặc ${ctx.prefix}typhu phong để mở phòng nhóm)`;
  return sendGameCanvas(ctx, () => renderMonopolyCard({ ...g, dice: 0, log: "Nhắn 'tung' để bắt đầu tung xúc xắc!" }), caption);
}

// =====================================================================
// 3. BÀI UNO VIP (Solo vs Bot hoặc Nhóm)
// =====================================================================
const UNO_COLORS = [
  { key: "R", name: "Đỏ", hex: "#ef4444" },
  { key: "B", name: "Xanh Dương", hex: "#3b82f6" },
  { key: "G", name: "Xanh Lá", hex: "#10b981" },
  { key: "Y", name: "Vàng", hex: "#eab308" },
];
const UNO_VALS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "+2", "CAM", "DAO"];
const unoGames = sessionStore(20 * 60_000);

function makeUnoDeck() {
  const d = [];
  for (const col of UNO_COLORS) {
    for (const v of UNO_VALS) d.push({ color: col.key, val: v });
  }
  for (let i = 0; i < 4; i++) d.push({ color: "W", val: "DOI" });
  return shuffle(d);
}
const fmtUno = (card) => `${card.color === "W" ? "WILD" : card.color}-${card.val}`;

export async function renderUnoCard({ players, turnIdx, topCard, activeColor, myHand = [], log }) {
  const W = 940, H = 600;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const colMeta = UNO_COLORS.find((x) => x.key === activeColor) || UNO_COLORS[0];
  drawBackdrop(c, W, H, "#161224", "#07080c", `${colMeta.hex}33`);
  drawHeader(c, W, "SÒNG BÀI UNO VIP", `Màu hiện tại: ${colMeta.name} • Lượt: ${players[turnIdx]?.name || ""}`, fmtUno(topCard), colMeta.hex);

  // Top card in center-left
  roundRect(c, 80, 148, 150, 210, 18);
  c.fillStyle = colMeta.hex;
  c.fill();
  c.strokeStyle = "#ffffff";
  c.lineWidth = 4;
  c.stroke();
  c.fillStyle = "#ffffff";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `900 42px ${FONT_MONO}`;
  c.fillText(topCard.val, 155, 245);
  c.font = `700 15px ${FONT_UI}`;
  c.fillText(colMeta.name.toUpperCase(), 155, 326);

  // Players list
  drawPanel(c, 270, 148, 630, 210, colMeta.hex);
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 17px ${FONT_UI}`;
  c.fillText("NGƯỜI CHƠI & SỐ LÁ CÒN LẠI", 294, 180);
  players.slice(0, 4).forEach((p, i) => {
    const py = 196 + i * 38;
    const isCur = i === turnIdx;
    roundRect(c, 290, py, 590, 32, 8);
    c.fillStyle = isCur ? `${colMeta.hex}30` : "rgba(255,255,255,0.04)";
    c.fill();
    c.fillStyle = isCur ? PALETTE.goldA : PALETTE.text;
    c.font = `700 16px ${FONT_UI}`;
    c.fillText(fit(c, `${isCur ? "▶ " : ""}${p.name}`, 360), 306, py + 22);
    c.textAlign = "right";
    c.font = `800 16px ${FONT_MONO}`;
    c.fillText(`${p.hand.length} LÁ${p.hand.length === 1 ? " (UNO!)" : ""}`, 860, py + 22);
    c.textAlign = "left";
  });

  // Bottom strip: myHand (solo) or instructions
  drawPanel(c, 40, 382, W - 80, 140, PALETTE.goldB);
  c.fillStyle = PALETTE.goldA;
  c.font = `700 16px ${FONT_UI}`;
  c.fillText(myHand.length ? "BÀI TRÊN TAY BẠN (Gõ: danh <stt> | boc)" : "BÀI RIÊNG ĐÃ GỬI QUA TIN NHẮN RIÊNG (Gõ: danh <stt> | boc)", 64, 412);
  myHand.slice(0, 10).forEach((card, i) => {
    const cm = UNO_COLORS.find((x) => x.key === card.color);
    const bx = 64 + i * 82;
    roundRect(c, bx, 428, 74, 78, 10);
    c.fillStyle = cm ? cm.hex : "#334155";
    c.fill();
    c.strokeStyle = "#fff";
    c.lineWidth = 2;
    c.stroke();
    c.textAlign = "center";
    c.fillStyle = "#fff";
    c.font = `800 18px ${FONT_MONO}`;
    c.fillText(card.val, bx + 37, 468);
    c.font = `700 12px ${FONT_MONO}`;
    c.fillText(`#${i + 1}`, bx + 37, 495);
  });

  drawFooter(c, W, H, log || "Nhắn trực tiếp: danh <số_thứ_tự> [r|b|g|y]  hoặc  boc (bốc thêm lá)", PALETTE.goldA);
  return saveCanvas(canvas, "uno");
}

function canPlayUno(card, top, activeColor) {
  return card.color === "W" || card.color === activeColor || card.val === top.val;
}

async function processUnoMove(ctx, raw) {
  const tid = String(ctx.message.threadId);
  const g = unoGames.get(tid);
  if (!g || !g.started) return false;
  const text = norm(raw);
  const cur = g.players[g.turnIdx];
  if (!cur || cur.uid !== ctx.uid) {
    await ctx.fail(`Đang tới lượt ${cur?.name}!`);
    return true;
  }
  g.ts = Date.now();
  let log = "";

  if (["boc", "bốc", "rut", "draw"].includes(text)) {
    if (!g.deck.length) g.deck = makeUnoDeck();
    const drawn = g.deck.pop();
    cur.hand.push(drawn);
    log = `${cur.name} bốc thêm 1 lá.`;
    g.turnIdx = (g.turnIdx + g.dir + g.players.length) % g.players.length;
  } else {
    const m = /^(?:danh|đánh)\s+(\d+)(?:\s+([rbgy]))?$/i.exec(text);
    if (!m) return false;
    const idx = Number(m[1]) - 1;
    const card = cur.hand[idx];
    if (!card) { await ctx.fail(`Số thứ tự lá bài không hợp lệ (1..${cur.hand.length}).`); return true; }
    if (!canPlayUno(card, g.topCard, g.activeColor)) {
      await ctx.fail(`Lá ${fmtUno(card)} không hợp với ${fmtUno(g.topCard)} (màu ${g.activeColor})! Chọn lá khác hoặc 'boc'.`);
      return true;
    }
    cur.hand.splice(idx, 1);
    g.topCard = card;
    g.activeColor = card.color === "W" ? (m[2]?.toUpperCase() || UNO_COLORS[rand(4)].key) : card.color;
    log = `${cur.name} đánh ${fmtUno(card)}`;
    if (card.val === "DAO" && g.players.length > 2) g.dir *= -1;
    if (cur.hand.length === 0) {
      unoGames.delete(tid);
      const res = takeCooldown(`uno:${cur.uid}`, 45_000) === 0
        ? await rewardIfRegistered(cur.uid, 2500, { win: true, xp: 30, name: cur.name })
        : null;
      const caption = `🃏 UNO! ${cur.name} ĐÃ HẾT BÀI VÀ CHIẾN THẮNG!\n${res ? formatFreeReward(res, ctx.prefix) : ""}`;
      await sendGameCanvas(ctx, () => renderUnoCard({ ...g, myHand: g.solo ? g.players[0].hand : [], log: `${cur.name} THẮNG VÁN UNO!` }), caption);
      return true;
    }
    let step = card.val === "CAM" ? 2 : 1;
    if (card.val === "+2") {
      const targetIdx = (g.turnIdx + g.dir + g.players.length) % g.players.length;
      for (let k = 0; k < 2; k++) g.players[targetIdx].hand.push(g.deck.pop() || makeUnoDeck()[0]);
      log += ` (+2 lá cho ${g.players[targetIdx].name})`;
      step = 2;
    }
    g.turnIdx = (g.turnIdx + g.dir * step + g.players.length * 4) % g.players.length;
  }

  // Bot turn in solo mode
  while (g.players[g.turnIdx]?.isBot) {
    const bot = g.players[g.turnIdx];
    const playIdx = bot.hand.findIndex((c) => canPlayUno(c, g.topCard, g.activeColor));
    if (playIdx >= 0) {
      const bc = bot.hand.splice(playIdx, 1)[0];
      g.topCard = bc;
      g.activeColor = bc.color === "W" ? UNO_COLORS[rand(4)].key : bc.color;
      log += ` | Bot đánh ${fmtUno(bc)}`;
      if (bot.hand.length === 0) {
        unoGames.delete(tid);
        const caption = `🤖 Bot hết bài trước và thắng ván UNO này! Gõ ${ctx.prefix}uno để phục thù!`;
        await sendGameCanvas(ctx, () => renderUnoCard({ ...g, myHand: g.players[0].hand, log: "Bot chiến thắng!" }), caption);
        return true;
      }
      if (bc.val === "+2") {
        g.players[0].hand.push(g.deck.pop() || makeUnoDeck()[0], g.deck.pop() || makeUnoDeck()[0]);
        log += " (+2 vào tay bạn!)";
        g.turnIdx = 1;
        continue;
      }
      if (bc.val === "CAM") continue;
    } else {
      bot.hand.push(g.deck.pop() || makeUnoDeck()[0]);
      log += " | Bot bốc 1 lá";
    }
    g.turnIdx = 0;
  }

  if (!g.solo) {
    const nextPl = g.players[g.turnIdx];
    if (nextPl && !nextPl.isBot) {
      notifyUser(nextPl.uid, `🃏 Bài UNO của bạn:\n${nextPl.hand.map((c, i) => `#${i + 1}: ${fmtUno(c)}`).join(" | ")}`).catch(() => {});
    }
  }
  const caption = `🃏 UNO — ${log}\n👉 Lượt ${g.players[g.turnIdx].name}: nhắn 'danh <stt>' hoặc 'boc'!`;
  await sendGameCanvas(ctx, () => renderUnoCard({ ...g, myHand: g.solo ? g.players[0].hand : [], log }), caption);
  return true;
}

async function unoCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const arg = norm(ctx.args[0]);
  if (arg === "boc" || arg === "danh") {
    if (await processUnoMove(ctx, ctx.rest)) return;
  }

  if (["phong", "phòng", "tao", "tạo"].includes(arg)) {
    const deck = makeUnoDeck();
    const g = {
      hostUid: ctx.uid,
      started: false,
      solo: false,
      deck,
      players: [{ uid: ctx.uid, name: nameOf(ctx), hand: deck.splice(0, 7), isBot: false }],
      turnIdx: 0,
      dir: 1,
      topCard: deck.find((c) => c.color !== "W") || { color: "R", val: "5" },
      activeColor: "R",
      ts: Date.now(),
    };
    g.activeColor = g.topCard.color;
    unoGames.set(tid, g);
    registerThreadRoom(tid, {
      game: "uno",
      hostUid: ctx.uid,
      onJoin: async (jCtx, uid, name) => {
        if (g.started || g.players.some((p) => p.uid === uid) || g.players.length >= 4) return false;
        g.players.push({ uid, name, hand: g.deck.splice(0, 7), isBot: false });
        const sent = await sendGameCanvas(jCtx, () => renderUnoCard({ ...g, log: `${name} đã vào bàn UNO (${g.players.length}/4)!` }), `🃏 ${name} đã tham gia bàn UNO!`);
        bindRoomMessage(tid, sent, "uno");
        return true;
      },
      onStart: async (sCtx) => {
        if (g.players.length < 2) return sCtx.fail("Cần ít nhất 2 người chơi UNO!");
        g.started = true;
        unregisterThreadRoom(tid, "uno");
        for (const p of g.players) {
          notifyUser(p.uid, `🃏 Bài UNO của bạn:\n${p.hand.map((c, i) => `#${i + 1}: ${fmtUno(c)}`).join(" | ")}`).catch(() => {});
        }
        return sendGameCanvas(sCtx, () => renderUnoCard({ ...g, log: `Bắt đầu! Lượt ${g.players[0].name} (bài đã gửi DM)` }), `🃏 BÀN UNO BẮT ĐẦU! Lượt ${g.players[0].name}: nhắn 'danh <stt>' hoặc 'boc'!`);
      },
      onCancel: async () => { unoGames.delete(tid); unregisterThreadRoom(tid, "uno"); },
    });
    const sent = await sendGameCanvas(ctx, () => renderUnoCard({ ...g, log: "Thả ❤️ hoặc 'thamgia' vào bàn • 'batdau' để chia bài!" }), `🃏 MỞ BÀN UNO NHÓM! Thả ❤️ để vào, chủ bàn gõ 'batdau'!`);
    bindRoomMessage(tid, sent, "uno");
    return;
  }

  const deck = makeUnoDeck();
  const topCard = deck.find((c) => c.color !== "W") || { color: "R", val: "5" };
  const g = {
    hostUid: ctx.uid,
    started: true,
    solo: true,
    deck,
    players: [
      { uid: ctx.uid, name: nameOf(ctx), hand: deck.splice(0, 7), isBot: false },
      { uid: "BOT", name: "Bot UNO", hand: deck.splice(0, 7), isBot: true },
    ],
    turnIdx: 0,
    dir: 1,
    topCard,
    activeColor: topCard.color,
    ts: Date.now(),
  };
  unoGames.set(tid, g);
  const caption = `🃏 BÀI UNO (Solo vs Bot)\n• Lá trên bàn: ${fmtUno(topCard)}\n• Bài bạn: ${g.players[0].hand.map((c, i) => `#${i + 1} ${fmtUno(c)}`).join(" | ")}\n👉 Nhắn trực tiếp: danh <stt> | boc`;
  return sendGameCanvas(ctx, () => renderUnoCard({ ...g, myHand: g.players[0].hand, log: "Lượt của bạn! Nhắn 'danh <stt>' hoặc 'boc'" }), caption);
}

// =====================================================================
// 4. GAME XẾP SỐ 2048 ARCADE
// =====================================================================
const g2048Sessions = sessionStore(20 * 60_000);
const TILE_COLORS = {
  0: ["#1e293b", "#64748b"],
  2: ["#eee4da", "#776e65"],
  4: ["#ede0c8", "#776e65"],
  8: ["#f2b179", "#ffffff"],
  16: ["#f59563", "#ffffff"],
  32: ["#f67c5f", "#ffffff"],
  64: ["#f65e3b", "#ffffff"],
  128: ["#edcf72", "#ffffff"],
  256: ["#edcc61", "#ffffff"],
  512: ["#edc850", "#ffffff"],
  1024: ["#edc53f", "#ffffff"],
  2048: ["#eab308", "#ffffff"],
};

function spawn2048(board) {
  const empty = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (board[r][c] === 0) empty.push([r, c]);
  if (!empty.length) return;
  const [r, col] = pick(empty);
  board[r][col] = Math.random() < 0.9 ? 2 : 4;
}

function slideRow(row) {
  const arr = row.filter((x) => x !== 0);
  let gained = 0;
  for (let i = 0; i < arr.length - 1; i++) {
    if (arr[i] === arr[i + 1]) {
      arr[i] *= 2;
      gained += arr[i];
      arr.splice(i + 1, 1);
    }
  }
  while (arr.length < 4) arr.push(0);
  return { arr, gained };
}

function move2048(board, dir) {
  let moved = false, gained = 0;
  const next = board.map((r) => [...r]);
  const getSet = (r, c, val) => {
    if (val === undefined) return dir === "left" ? next[r][c] : dir === "right" ? next[r][3 - c] : dir === "up" ? next[c][r] : next[3 - c][r];
    if (dir === "left") next[r][c] = val;
    else if (dir === "right") next[r][3 - c] = val;
    else if (dir === "up") next[c][r] = val;
    else next[3 - c][r] = val;
  };
  for (let i = 0; i < 4; i++) {
    const line = [0, 1, 2, 3].map((j) => getSet(i, j));
    const res = slideRow(line);
    gained += res.gained;
    for (let j = 0; j < 4; j++) {
      if (line[j] !== res.arr[j]) moved = true;
      getSet(i, j, res.arr[j]);
    }
  }
  return { next, moved, gained };
}

export async function render2048Card({ userName, board, score, bestTile, status }) {
  const W = 720, H = 680;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#1d1812", "#090807", "rgba(245,158,11,0.22)");
  drawHeader(c, W, "XẾP SỐ 2048 ARCADE", `Người chơi: ${userName} • Điểm: ${vnd(score)}`, `MAX ${bestTile}`, PALETTE.goldA);

  const gx = 120, gy = 136, sz = 110, gap = 14;
  drawPanel(c, gx - 16, gy - 16, sz * 4 + gap * 3 + 32, sz * 4 + gap * 3 + 32, PALETTE.goldB, "#0f172a");
  for (let r = 0; r < 4; r++) {
    for (let col = 0; col < 4; col++) {
      const val = board[r][col];
      const [bg, fg] = TILE_COLORS[val] || ["#a855f7", "#ffffff"];
      const x = gx + col * (sz + gap);
      const y = gy + r * (sz + gap);
      roundRect(c, x, y, sz, sz, 14);
      c.fillStyle = bg;
      c.fill();
      if (val > 0) {
        c.fillStyle = fg;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.font = `900 ${val >= 1024 ? 32 : val >= 128 ? 38 : 44}px ${FONT_MONO}`;
        c.fillText(String(val), x + sz / 2, y + sz / 2 + 2);
      }
    }
  }
  drawFooter(c, W, H, status || "Nhắn trực tiếp: w / a / s / d (hoặc len / trai / xuong / phai)", PALETTE.goldA);
  return saveCanvas(canvas, "g2048");
}

function hasMoves2048(board) {
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (board[r][c] === 0) return true;
      if (r < 3 && board[r][c] === board[r + 1][c]) return true;
      if (c < 3 && board[r][c] === board[r][c + 1]) return true;
    }
  }
  return false;
}

async function process2048Move(ctx, raw) {
  const s = g2048Sessions.get(ctx.uid);
  if (!s) return false;
  const t = norm(raw);
  const DIR_MAP = { w: "up", len: "up", lên: "up", u: "up", s: "down", xuong: "down", xuống: "down", d: "right", phai: "right", phải: "right", r: "right", a: "left", trai: "left", trái: "left", l: "left" };
  if (t === "dung" || t === "stop") {
    g2048Sessions.delete(ctx.uid);
    await ctx.ok(`Đã dừng ván 2048 (Điểm đạt được: ${vnd(s.score)}).`);
    return true;
  }
  const dir = DIR_MAP[t];
  if (!dir) return false;
  const res = move2048(s.board, dir);
  if (!res.moved) {
    await ctx.fail("Hướng này không ghép được ô nào! Thử hướng khác (w/a/s/d).");
    return true;
  }
  s.board = res.next;
  s.score += res.gained;
  s.ts = Date.now();
  spawn2048(s.board);
  const bestTile = Math.max(...s.board.flat());
  const over = !hasMoves2048(s.board);
  if (over) g2048Sessions.delete(ctx.uid);
  let rewardText = "";
  if ((bestTile >= 512 || over) && s.score >= 1000 && takeCooldown(`2048:${ctx.uid}`, 60_000) === 0) {
    const rw = await rewardIfRegistered(ctx.uid, Math.min(4000, Math.floor(s.score / 2)), { win: bestTile >= 512, xp: 20, name: nameOf(ctx) });
    rewardText = `\n${formatFreeReward(rw, ctx.prefix)}`;
  }
  const caption = `🔢 2048 — Điểm: ${vnd(s.score)} | Ô lớn nhất: ${bestTile}${over ? "\n💀 HẾT NƯỚC ĐI!" : "\n👉 Tiếp: w/a/s/d"}${rewardText}`;
  await sendGameCanvas(ctx, () => render2048Card({ userName: nameOf(ctx), board: s.board, score: s.score, bestTile, status: over ? `HẾT NƯỚC! Tổng điểm: ${vnd(s.score)}` : "" }), caption);
  return true;
}

async function game2048Command(ctx) {
  const arg = norm(ctx.args[0]);
  if (g2048Sessions.has(ctx.uid) && arg && (await process2048Move(ctx, arg))) return;
  const board = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  spawn2048(board);
  spawn2048(board);
  g2048Sessions.set(ctx.uid, { board, score: 0, ts: Date.now() });
  const caption = `🔢 GAME XẾP SỐ 2048 (Miễn phí!)\n👉 Nhắn trực tiếp: w (lên) | s (xuống) | a (trái) | d (phải) | dung (thoát)`;
  return sendGameCanvas(ctx, () => render2048Card({ userName: nameOf(ctx), board, score: 0, bestTile: Math.max(...board.flat()) }), caption);
}

export async function handleActivePvpArena(ctx, raw) {
  const tid = String(ctx.message.threadId);
  const t = norm(raw);
  if (!t || t.length > 30) return false;
  if (revolverRooms.has(tid) && ["bop", "bóp", "xoay", "spin"].includes(t)) return processRevolverMove(ctx, t);
  if (monopolyGames.has(tid) && ["tung", "roll", "di", "mua", "buy", "bo", "bỏ"].includes(t)) return processMonopolyMove(ctx, t);
  if (unoGames.has(tid) && (/^(?:danh|đánh)\s+\d+/.test(t) || ["boc", "bốc", "rut", "draw"].includes(t))) return processUnoMove(ctx, t);
  if (g2048Sessions.has(ctx.uid) && ["w", "a", "s", "d", "u", "l", "r", "len", "lên", "xuong", "xuống", "trai", "trái", "phai", "phải", "dung", "stop"].includes(t)) {
    return process2048Move(ctx, t);
  }
  return false;
}

export const COMMANDS = {
  sungluc: { run: sungLucCommand, cat: "minigame", cooldown: 2, role: "user", short: "sl", aliases: ["sl", "cobac", "russian"], usage: "{p}sungluc [phong]", desc: "[Tự do] Cò Quay Nga 6 viên Video Solo/Nhóm" },
  typhu: { run: tyPhuCommand, cat: "minigame", cooldown: 2, role: "user", short: "tp", aliases: ["tp", "cotyphu", "monopoly"], usage: "{p}typhu [phong]", desc: "[Tự do] Cờ Tỷ Phú Việt Nam Solo/Nhóm 4 người" },
  uno: { run: unoCommand, cat: "minigame", cooldown: 2, role: "user", aliases: ["un", "baiuno"], usage: "{p}uno [phong]", desc: "[Tự do] Đánh bài UNO Solo Bot hoặc Nhóm 4 người" },
  game2048: { run: game2048Command, cat: "minigame", cooldown: 2, role: "user", short: "2048", aliases: ["g2048", "2048"], usage: "{p}game2048 [w|a|s|d]", desc: "[Tự do] Xếp số 2048 Arcade kinh điển" },
};
