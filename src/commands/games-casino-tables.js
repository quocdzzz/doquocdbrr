// Multiplayer Betting Tables (Tai Xiu, Bau Cua, Chan Le, Baccarat) & PvP Card Pot Rooms (Lieng, Bai Cao, Poker).
// Supports joining by ❤️ Heart reaction OR `thamgia`/`vao`, placing bets directly in chat,
// and opening/revealing results together when host/admin runs `mo` or `batdau`.
import {
  changeCoins,
  fmtCoins,
  parseBet,
  requireRegisteredPlayer,
} from "../database/game.js";
import {
  bindRoomMessage,
  getThreadRoom,
  registerThreadRoom,
  unregisterThreadRoom,
} from "../services/game-rooms.js";
import {
  renderGroupBetResultCard,
  renderTableLobbyCard,
  sendGameCanvas,
} from "../utils/game-canvas.js";
// Video disabled for multiplayer casino tables per user request (only #14 zaclwarrior uses video) -> instant 3D image!
const sendImageFast = (ctx, _data, caption, renderFn) => sendGameCanvas(ctx, renderFn, caption);
const sendBauCuaVideo = sendImageFast;
const sendCardShowdownVideo = sendImageFast;
const sendChanLeVideo = sendImageFast;
const sendTaiXiuVideo = sendImageFast;

const SUITS = ["♠️", "♥️", "♦️", "♣️"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

function newDeck() {
  const deck = [];
  for (const s of SUITS) {
    for (let i = 0; i < RANKS.length; i++) {
      deck.push({ rank: RANKS[i], suit: s, value: i + 1, pokerRank: i === 0 ? 14 : i + 1 });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}
const fmtCard = (c) => `${c.rank}${c.suit}`;
const fmtHand = (cards) => cards.map(fmtCard).join(" ");

const BAUCUA_DOORS = {
  bau: { key: "bau", name: "Bầu", icon: "🍐" }, bầu: { key: "bau", name: "Bầu", icon: "🍐" },
  cua: { key: "cua", name: "Cua", icon: "🦀" },
  tom: { key: "tom", name: "Tôm", icon: "🦐" }, tôm: { key: "tom", name: "Tôm", icon: "🦐" },
  ca: { key: "ca", name: "Cá", icon: "🐟" }, cá: { key: "ca", name: "Cá", icon: "🐟" },
  ga: { key: "ga", name: "Gà", icon: "🐓" }, gà: { key: "ga", name: "Gà", icon: "🐓" },
  nai: { key: "nai", name: "Nai", icon: "🦌" },
};
const BAUCUA_KEYS = ["bau", "cua", "tom", "ca", "ga", "nai"];

const TABLE_META = {
  taixiu: {
    title: "SÒNG TÀI XỈU NHÓM (VNĐ)",
    accent: "#f59e0b",
    guide: "Đặt trực tiếp: tai <tiền> | xiu <tiền> | bao <tiền> (x30)  •  Chủ sòng gõ: mo / batdau",
    parseDoor(raw) {
      const s = raw.toLowerCase();
      if (["tai", "tài", "t"].includes(s)) return { key: "tai", label: "TÀI" };
      if (["xiu", "xỉu", "x"].includes(s)) return { key: "xiu", label: "XỈU" };
      if (["bao", "bão", "b"].includes(s)) return { key: "bao", label: "BÃO (x30)" };
      return null;
    },
  },
  baucua: {
    title: "SÒNG BẦU CUA TÔM CÁ (VNĐ)",
    accent: "#ef4444",
    guide: "Đặt trực tiếp: bau / cua / tom / ca / ga / nai <tiền>  •  Chủ sòng gõ: mo / batdau",
    parseDoor(raw) {
      const m = BAUCUA_DOORS[raw.toLowerCase()];
      return m ? { key: m.key, label: m.name.toUpperCase() } : null;
    },
  },
  chanle: {
    title: "SÒNG CHẴN LẺ NHÓM (VNĐ)",
    accent: "#22d3ee",
    guide: "Đặt trực tiếp: chan <tiền> | le <tiền> (00/99 x2!)  •  Chủ sòng gõ: mo / batdau",
    parseDoor(raw) {
      const s = raw.toLowerCase();
      if (["chan", "chẵn", "c"].includes(s)) return { key: "chan", label: "CHẴN" };
      if (["le", "lẻ", "l"].includes(s)) return { key: "le", label: "LẺ" };
      return null;
    },
  },
  baccarat: {
    title: "SÒNG BACCARAT CASINO (VNĐ)",
    accent: "#34d399",
    guide: "Đặt trực tiếp: player/con <tiền> | banker/cai <tiền> | tie/hoa <tiền>  •  Chủ sòng gõ: mo",
    parseDoor(raw) {
      const s = raw.toLowerCase();
      if (["player", "p", "con"].includes(s)) return { key: "player", label: "PLAYER" };
      if (["banker", "b", "cai", "cái"].includes(s)) return { key: "banker", label: "BANKER" };
      if (["tie", "t", "hoa", "hòa"].includes(s)) return { key: "tie", label: "TIE (x8)" };
      return null;
    },
  },
};

const POT_META = {
  lieng: { title: "BÀN LIÊNG 3 LÁ PVP (VNĐ)", accent: "#f97316" },
  baicao: { title: "BÀN BÀI CÀO 3 LÁ PVP (VNĐ)", accent: "#eab308" },
  poker: { title: "BÀN POKER TEXAS HOLD'EM PVP (VNĐ)", accent: "#2ecc71" },
};

// Active betting & pot tables keyed by threadId
const activeTables = new Map();

async function refundTable(table) {
  if (!table || table.settled) return;
  table.settled = true;
  if (table.kind === "bet") {
    for (const [uid, entry] of table.bets) {
      const total = entry.doors.reduce((s, d) => s + d.amount, 0);
      if (total > 0) await changeCoins(uid, total, { name: entry.name }).catch(() => {});
    }
  } else if (table.kind === "pot") {
    for (const [uid, pl] of table.seats) {
      if (pl.stake > 0) await changeCoins(uid, pl.stake, { name: pl.name }).catch(() => {});
    }
  }
}

// Auto-expire idle tables after 12 minutes with 100% refund
setInterval(async () => {
  const cutoff = Date.now() - 12 * 60_000;
  for (const [tid, table] of activeTables) {
    if (table.ts < cutoff) {
      activeTables.delete(tid);
      unregisterThreadRoom(tid, table.game);
      await refundTable(table);
    }
  }
}, 60_000).unref();

export function getActiveCasinoTable(threadId) {
  return activeTables.get(String(threadId)) || null;
}

function tablePotTotal(table) {
  if (table.kind === "pot") {
    let sum = 0;
    for (const pl of table.seats.values()) sum += pl.stake;
    return sum;
  }
  let sum = 0;
  for (const entry of table.bets.values()) {
    for (const d of entry.doors) sum += d.amount;
  }
  return sum;
}

async function renderAndBindTableLobby(ctx, table, extraCaption = "") {
  const tid = String(ctx.message.threadId);
  const meta = table.kind === "bet" ? TABLE_META[table.game] : POT_META[table.game];
  const pot = tablePotTotal(table);

  let members = [];
  let bets = [];
  if (table.kind === "bet") {
    members = [...table.members.values()].map((m) => ({ name: m.name, rightText: "ĐÃ VÀO", color: "#38bdf8" }));
    for (const entry of table.bets.values()) {
      for (const d of entry.doors) {
        bets.push({
          name: entry.name,
          rightText: `${d.label} ${Math.trunc(d.amount).toLocaleString("vi-VN")}`,
          color: meta.accent,
        });
      }
    }
  } else {
    members = [...table.seats.values()].map((pl) => ({
      name: pl.name,
      rightText: `${Math.trunc(pl.stake).toLocaleString("vi-VN")} VNĐ`,
      color: meta.accent,
    }));
  }

  const caption = [
    extraCaption || `🎲 ${meta.title} ĐANG MỞ!`,
    `• Chủ bàn: ${table.hostName} | Tổng cược: ${fmtCoins(pot)}`,
    table.kind === "bet"
      ? `• Đã vào bàn: ${table.members.size} người | Đã đặt: ${table.bets.size} người`
      : `• Số ghế: ${table.seats.size}/6 người (Mức cược: ${fmtCoins(table.stake)})`,
    `❤️ Thả tim vào tin nhắn này hoặc gõ "thamgia" để vào bàn!`,
    table.kind === "bet" ? `👉 ${meta.guide}` : `👉 Đủ từ 2 người, chủ bàn gõ "batdau" hoặc "mo" để chia bài!`,
  ].join("\n");

  const sent = await sendGameCanvas(
    ctx,
    () => renderTableLobbyCard({
      title: meta.title,
      hostName: table.hostName,
      badge: table.kind === "bet" ? "ĐANG NHẬN CƯỢC" : `POT ${Math.trunc(pot).toLocaleString("vi-VN")} VNĐ`,
      pot,
      members,
      bets,
      guide: table.kind === "bet" ? meta.guide : `Thả tim ❤️ hoặc gõ "thamgia" để góp ${fmtCoins(table.stake)} vào Pot • Chủ bàn gõ "batdau"`,
      accent: meta.accent,
    }),
    caption,
  );
  bindRoomMessage(tid, sent, table.game);
  return sent;
}

// =========================================================================
// 1. MULTIPLAYER BETTING TABLES (TAI XIU, BAU CUA, CHAN LE, BACCARAT)
// =========================================================================
export async function openBettingTable(ctx, game) {
  const tid = String(ctx.message.threadId);
  const existing = getThreadRoom(tid);
  if (existing && existing.game !== game) {
    return ctx.fail(`Nhóm đang có phòng ${existing.game.toUpperCase()} đang mở! Hãy mở/kết thúc hoặc gõ ${ctx.prefix}huyphong trước.`);
  }
  const cur = activeTables.get(tid);
  if (cur && cur.game === game) {
    return renderAndBindTableLobby(ctx, cur, `🎲 ${TABLE_META[game].title} (ĐANG MỞ)`);
  }
  await requireRegisteredPlayer(ctx.uid, ctx.name, ctx.prefix, TABLE_META[game].title);

  const table = {
    kind: "bet",
    game,
    tid,
    hostUid: ctx.uid,
    hostName: ctx.name || ctx.uid,
    members: new Map([[ctx.uid, { name: ctx.name || ctx.uid }]]),
    bets: new Map(), // uid -> { name, doors: [{ key, label, amount }] }
    settled: false,
    ts: Date.now(),
  };
  activeTables.set(tid, table);

  registerThreadRoom(tid, {
    game,
    hostUid: ctx.uid,
    onJoin: (jCtx) => joinBettingTable(jCtx, table),
    onStart: (sCtx) => settleBettingTable(sCtx, table),
    onCancel: (cCtx) => cancelCasinoTable(cCtx, table),
  });

  return renderAndBindTableLobby(ctx, table, `🎲 MỞ ${TABLE_META[game].title}!`);
}

async function joinBettingTable(ctx, table) {
  if (table.settled) return false;
  let player;
  try {
    player = await requireRegisteredPlayer(ctx.uid, ctx.name, ctx.prefix, TABLE_META[table.game].title);
  } catch (err) {
    await ctx.fail(err.message);
    return true;
  }
  table.ts = Date.now();
  const already = table.members.has(ctx.uid);
  table.members.set(ctx.uid, { name: player.name || ctx.name || ctx.uid });
  if (already) {
    await ctx.ok(`✅ ${player.name || ctx.name} đã có mặt trong ${TABLE_META[table.game].title}!\n👉 ${TABLE_META[table.game].guide}`);
    return true;
  }
  const sent = await ctx.ok(
    `❤️ ${player.name || ctx.name} đã tham gia ${TABLE_META[table.game].title} (${table.members.size} người trong sòng)!\n👉 ${TABLE_META[table.game].guide}`,
  );
  bindRoomMessage(table.tid, sent, table.game);
  return true;
}

export async function placeTableBet(ctx, table, doorRaw, amountRaw) {
  if (table.settled) return false;
  const meta = TABLE_META[table.game];
  const door = meta.parseDoor(doorRaw);
  if (!door) return false;

  const player = await requireRegisteredPlayer(ctx.uid, ctx.name, ctx.prefix, meta.title);
  const bet = amountRaw ? parseBet(amountRaw, player.coins, 100) : Math.min(5000, player.coins);
  if (!bet || bet < 100) {
    await ctx.fail(`Số tiền cược không hợp lệ (tối thiểu 100 VNĐ, bạn có ${fmtCoins(player.coins)}).`);
    return true;
  }
  if (bet > player.coins) {
    await ctx.fail(`Bạn không đủ tiền VNĐ (hiện có ${fmtCoins(player.coins)}).`);
    return true;
  }

  const next = await changeCoins(ctx.uid, -bet, { name: ctx.name });
  table.ts = Date.now();
  table.members.set(ctx.uid, { name: player.name || ctx.name || ctx.uid });
  const entry = table.bets.get(ctx.uid) || { name: player.name || ctx.name || ctx.uid, doors: [] };
  const prevDoor = entry.doors.find((d) => d.key === door.key);
  if (prevDoor) prevDoor.amount += bet;
  else entry.doors.push({ key: door.key, label: door.label, amount: bet });
  table.bets.set(ctx.uid, entry);

  const pot = tablePotTotal(table);
  const sent = await ctx.ok(
    `💰 ${entry.name} đã đặt ${door.label} — ${fmtCoins(bet)} (Còn lại: ${fmtCoins(next.coins)})\n• Tổng cược sòng: ${fmtCoins(pot)} (${table.bets.size} người đã đặt)\n• Đợi mọi người đặt xong, chủ sòng (${table.hostName}) gõ "mo" hoặc "batdau" để mở kết quả!`,
  );
  bindRoomMessage(table.tid, sent, table.game);
  return true;
}

function baccaratScore(cards) {
  return cards.reduce((s, c) => s + (c.value >= 10 ? 0 : c.value), 0) % 10;
}

export async function settleBettingTable(ctx, table) {
  if (table.settled) return true;
  if (ctx.uid !== table.hostUid && !ctx.isAdmin) {
    await ctx.fail(`Chỉ chủ sòng (${table.hostName}) hoặc Admin mới được mở kết quả!`);
    return true;
  }
  if (table.bets.size === 0) {
    await ctx.fail(`Chưa có ai đặt cược trong ${TABLE_META[table.game].title}! Hãy đặt cược trước rồi gõ "mo" (hoặc gõ "huy" để đóng sòng).`);
    return true;
  }
  table.settled = true;
  activeTables.delete(table.tid);
  unregisterThreadRoom(table.tid, table.game);

  const totalPot = tablePotTotal(table);
  const results = [];

  if (table.game === "taixiu") {
    const dice = [1, 2, 3].map(() => Math.floor(Math.random() * 6) + 1);
    const sum = dice[0] + dice[1] + dice[2];
    const triple = dice[0] === dice[1] && dice[1] === dice[2];
    const outcome = triple ? "bao" : sum >= 11 ? "tai" : "xiu";
    const headline = triple ? `BÃO ${dice[0]}-${dice[1]}-${dice[2]} (${sum}Đ)` : `${sum} ĐIỂM — ${outcome === "tai" ? "TÀI" : "XỈU"}`;

    for (const [uid, entry] of table.bets) {
      let totalStake = 0, totalReturn = 0;
      const details = [];
      for (const d of entry.doors) {
        totalStake += d.amount;
        details.push(`${d.label} ${Math.trunc(d.amount).toLocaleString("vi-VN")}`);
        if (d.key === "bao" && triple) totalReturn += d.amount * 31;
        else if (!triple && d.key === outcome) totalReturn += d.amount * 2;
      }
      const net = totalReturn - totalStake;
      if (totalReturn > 0) await changeCoins(uid, totalReturn, { win: net > 0, xp: 25, name: entry.name });
      else await changeCoins(uid, 0, { loss: true, xp: 5, name: entry.name });
      results.push({ name: entry.name, detail: details.join(", "), net });
    }
    results.sort((a, b) => b.net - a.net);
    const icons = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
    const caption = [
      `🎲 MỞ BÁT TÀI XỈU NHÓM — ${dice.map((d) => `${icons[d]}(${d})`).join(" ")} = ${headline}`,
      `• Tổng cược sòng: ${fmtCoins(totalPot)}`,
      "",
      ...results.map((r, i) => `${i + 1}. ${r.name} [${r.detail}] → ${r.net > 0 ? `🎉 +${fmtCoins(r.net)}` : r.net === 0 ? "🤝 Hoàn cược" : `😢 -${fmtCoins(-r.net)}`}`),
    ].join("\n");
    await sendTaiXiuVideo(
      ctx,
      { isGroup: true, dice, sum, label: triple ? `BÃO ${dice[0]}` : outcome === "tai" ? "TÀI" : "XỈU", headline, results, totalPot },
      caption,
      () => renderGroupBetResultCard({ title: "KẾT QUẢ SÒNG TÀI XỈU", headline, dice, results, totalPot, accent: "#f59e0b" }),
    );
    return true;
  }

  if (table.game === "baucua") {
    const rolls = [0, 1, 2].map(() => BAUCUA_DOORS[BAUCUA_KEYS[Math.floor(Math.random() * 6)]]);
    const headline = rolls.map((r) => r.name.toUpperCase()).join(" - ");
    for (const [uid, entry] of table.bets) {
      let totalStake = 0, totalReturn = 0;
      const details = [];
      for (const d of entry.doors) {
        totalStake += d.amount;
        details.push(`${d.label} ${Math.trunc(d.amount).toLocaleString("vi-VN")}`);
        const hits = rolls.filter((r) => r.key === d.key).length;
        if (hits > 0) totalReturn += d.amount * (hits + 1);
      }
      const net = totalReturn - totalStake;
      if (totalReturn > 0) await changeCoins(uid, totalReturn, { win: net > 0, xp: 25, name: entry.name });
      else await changeCoins(uid, 0, { loss: true, xp: 5, name: entry.name });
      results.push({ name: entry.name, detail: details.join(", "), net });
    }
    results.sort((a, b) => b.net - a.net);
    const caption = [
      `🎲 MỞ BÁT BẦU CUA — ${rolls.map((r) => `${r.icon} ${r.name}`).join(" | ")}`,
      `• Tổng cược sòng: ${fmtCoins(totalPot)}`,
      "",
      ...results.map((r, i) => `${i + 1}. ${r.name} [${r.detail}] → ${r.net > 0 ? `🎉 +${fmtCoins(r.net)}` : r.net === 0 ? "🤝 Hòa" : `😢 -${fmtCoins(-r.net)}`}`),
    ].join("\n");
    await sendBauCuaVideo(
      ctx,
      { isGroup: true, rolls, headline, results, totalPot },
      caption,
      () => renderGroupBetResultCard({ title: "KẾT QUẢ SÒNG BẦU CUA", headline, bauCuaRolls: rolls, results, totalPot, accent: "#ef4444" }),
    );
    return true;
  }

  if (table.game === "chanle") {
    const num = Math.floor(Math.random() * 100);
    const even = num % 2 === 0;
    const outcome = even ? "chan" : "le";
    const jackpot = num === 0 || num === 99;
    const headline = `SỐ ${String(num).padStart(2, "0")} — ${even ? "CHẴN" : "LẺ"}${jackpot ? " (x2!)" : ""}`;
    for (const [uid, entry] of table.bets) {
      let totalStake = 0, totalReturn = 0;
      const details = [];
      for (const d of entry.doors) {
        totalStake += d.amount;
        details.push(`${d.label} ${Math.trunc(d.amount).toLocaleString("vi-VN")}`);
        if (d.key === outcome) totalReturn += d.amount * (jackpot ? 3 : 2);
      }
      const net = totalReturn - totalStake;
      if (totalReturn > 0) await changeCoins(uid, totalReturn, { win: net > 0, xp: 20, name: entry.name });
      else await changeCoins(uid, 0, { loss: true, xp: 5, name: entry.name });
      results.push({ name: entry.name, detail: details.join(", "), net });
    }
    results.sort((a, b) => b.net - a.net);
    const caption = [
      `🎯 MỞ KẾT QUẢ CHẴN LẺ — ${headline}`,
      `• Tổng cược sòng: ${fmtCoins(totalPot)}`,
      "",
      ...results.map((r, i) => `${i + 1}. ${r.name} [${r.detail}] → ${r.net > 0 ? `🎉 +${fmtCoins(r.net)}` : `😢 -${fmtCoins(-r.net)}`}`),
    ].join("\n");
    await sendChanLeVideo(
      ctx,
      { isGroup: true, num, even, jackpot, headline, results, totalPot },
      caption,
      () => renderGroupBetResultCard({ title: "KẾT QUẢ SÒNG CHẴN LẺ", headline, numberResult: num, results, totalPot, accent: "#22d3ee" }),
    );
    return true;
  }

  // Baccarat group table
  const deck = newDeck();
  const player = [deck.pop(), deck.pop()];
  const banker = [deck.pop(), deck.pop()];
  let pScore = baccaratScore(player), bScore = baccaratScore(banker);
  if (pScore < 8 && bScore < 8) {
    let p3 = null;
    if (pScore <= 5) { p3 = deck.pop(); player.push(p3); pScore = baccaratScore(player); }
    const p3Val = p3 ? (p3.value >= 10 ? 0 : p3.value) : null;
    const bankerDraws = p3 === null ? bScore <= 5
      : bScore <= 2 || (bScore === 3 && p3Val !== 8) || (bScore === 4 && p3Val >= 2 && p3Val <= 7)
        || (bScore === 5 && p3Val >= 4 && p3Val <= 7) || (bScore === 6 && (p3Val === 6 || p3Val === 7));
    if (bankerDraws) { banker.push(deck.pop()); bScore = baccaratScore(banker); }
  }
  const winner = pScore > bScore ? "player" : bScore > pScore ? "banker" : "tie";
  const headline = `${winner.toUpperCase()} THẮNG (${pScore}-${bScore})`;

  for (const [uid, entry] of table.bets) {
    let totalStake = 0, totalReturn = 0;
    const details = [];
    for (const d of entry.doors) {
      totalStake += d.amount;
      details.push(`${d.label} ${Math.trunc(d.amount).toLocaleString("vi-VN")}`);
      if (d.key === winner) {
        totalReturn += winner === "tie" ? d.amount * 9 : winner === "banker" ? d.amount + Math.floor(d.amount * 0.95) : d.amount * 2;
      } else if (winner === "tie") {
        totalReturn += d.amount; // push on tie
      }
    }
    const net = totalReturn - totalStake;
    if (totalReturn > 0) await changeCoins(uid, totalReturn, { win: net > 0, xp: 25, name: entry.name });
    else await changeCoins(uid, 0, { loss: true, xp: 5, name: entry.name });
    results.push({ name: entry.name, detail: details.join(", "), net });
  }
  results.sort((a, b) => b.net - a.net);
  const caption = [
    `🎴 MỞ BÀI BACCARAT — ${headline}`,
    `• Player: ${fmtHand(player)} (${pScore} điểm) | Banker: ${fmtHand(banker)} (${bScore} điểm)`,
    "",
    ...results.map((r, i) => `${i + 1}. ${r.name} [${r.detail}] → ${r.net > 0 ? `🎉 +${fmtCoins(r.net)}` : r.net === 0 ? "🤝 Hoàn cược" : `😢 -${fmtCoins(-r.net)}`}`),
  ].join("\n");
  await sendCardShowdownVideo(
    ctx,
    {
      mode: "baccarat",
      isGroup: true,
      title: "KẾT QUẢ SÒNG BACCARAT",
      headline,
      results,
      leftTitle: "PLAYER",
      rightTitle: "BANKER",
      leftCards: player,
      rightCards: banker,
      leftLabel: `${pScore} ĐIỂM`,
      rightLabel: `${bScore} ĐIỂM`,
      leftWin: winner === "player",
      rightWin: winner === "banker",
    },
    caption,
    () => renderGroupBetResultCard({
      title: "KẾT QUẢ SÒNG BACCARAT",
      headline,
      baccaratHands: { player, banker, pScore, bScore, winner },
      results,
      totalPot,
      accent: "#34d399",
    }),
  );
  return true;
}

// =========================================================================
// 2. MULTIPLAYER PVP CARD POT ROOMS (LIÊNG, BÀI CÀO, POKER)
// =========================================================================
function evalThreeCard(cards, isLieng) {
  const vals = cards.map((c) => c.value).sort((a, b) => a - b);
  const face = cards.every((c) => ["J", "Q", "K"].includes(c.rank));
  const sap = vals[0] === vals[1] && vals[1] === vals[2];
  const straight = (vals[1] === vals[0] + 1 && vals[2] === vals[1] + 1) || (vals[0] === 1 && vals[1] === 12 && vals[2] === 13);
  const pts = cards.reduce((s, c) => s + (c.value >= 10 ? 0 : c.value), 0) % 10;
  if (isLieng) {
    if (sap) return { score: 400 + vals[0], label: `Sáp ${cards[0].rank}` };
    if (straight) return { score: 300 + (vals[0] === 1 && vals[2] === 13 ? 14 : vals[2]), label: "Liêng" };
    if (face) return { score: 200, label: "Ảnh (3 Tây)" };
    return { score: pts, label: `${pts} điểm` };
  }
  if (face) return { score: 100, label: "Ba Tây" };
  return { score: pts, label: `${pts} nút` };
}

function eval5(five) {
  const ranks = five.map((c) => c.pokerRank).sort((a, b) => b - a);
  const flush = five.every((c) => c.suit === five[0].suit);
  const counts = new Map();
  for (const r of ranks) counts.set(r, (counts.get(r) || 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const uniq = [...new Set(ranks)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0];
    else if (uniq.join(",") === "14,5,4,3,2") straightHigh = 5;
  }
  const encode = (cat, tie) => cat * 1e10 + tie.reduce((acc, v, i) => acc + v * Math.pow(15, 4 - i), 0);
  if (flush && straightHigh) return { score: encode(8, [straightHigh]), label: straightHigh === 14 ? "Sảnh Chúa" : "Thùng Phá Sảnh" };
  if (groups[0][1] === 4) return { score: encode(7, [groups[0][0], groups[1][0]]), label: "Tứ Quý" };
  if (groups[0][1] === 3 && groups[1][1] === 2) return { score: encode(6, [groups[0][0], groups[1][0]]), label: "Cù Lũ" };
  if (flush) return { score: encode(5, ranks), label: "Thùng" };
  if (straightHigh) return { score: encode(4, [straightHigh]), label: "Sảnh" };
  if (groups[0][1] === 3) return { score: encode(3, [groups[0][0], ...groups.slice(1).map((g) => g[0])]), label: "Sám Cô" };
  if (groups[0][1] === 2 && groups[1][1] === 2) return { score: encode(2, [groups[0][0], groups[1][0], groups[2][0]]), label: "2 Đôi" };
  if (groups[0][1] === 2) return { score: encode(1, [groups[0][0], ...groups.slice(1).map((g) => g[0])]), label: "Một Đôi" };
  return { score: encode(0, ranks), label: "Mậu Thầu" };
}

function bestOf7(cards) {
  let best = null;
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const res = eval5(cards.filter((_, idx) => idx !== i && idx !== j));
      if (!best || res.score > best.score) best = res;
    }
  }
  return best;
}

export async function openPotRoom(ctx, game, stakeArg) {
  const tid = String(ctx.message.threadId);
  const existing = getThreadRoom(tid);
  if (existing && existing.game !== game) {
    return ctx.fail(`Nhóm đang có phòng ${existing.game.toUpperCase()} đang mở! Hãy mở/kết thúc hoặc gõ ${ctx.prefix}huyphong trước.`);
  }
  const cur = activeTables.get(tid);
  if (cur && cur.game === game) {
    return renderAndBindTableLobby(ctx, cur, `🃏 ${POT_META[game].title} (ĐANG CHỜ NGƯỜI)`);
  }

  const host = await requireRegisteredPlayer(ctx.uid, ctx.name, ctx.prefix, POT_META[game].title);
  const stake = stakeArg ? parseBet(stakeArg, host.coins, 100) : Math.min(5000, host.coins);
  if (!stake || stake < 100) return ctx.fail(`Mức cược không hợp lệ (tối thiểu 100 VNĐ, bạn có ${fmtCoins(host.coins)}).`);
  if (stake > host.coins) return ctx.fail(`Bạn không đủ tiền VNĐ (hiện có ${fmtCoins(host.coins)}).`);
  await changeCoins(ctx.uid, -stake, { name: ctx.name });

  const table = {
    kind: "pot",
    game,
    tid,
    hostUid: ctx.uid,
    hostName: host.name || ctx.name || ctx.uid,
    stake,
    seats: new Map([[ctx.uid, { name: host.name || ctx.name || ctx.uid, stake }]]),
    settled: false,
    ts: Date.now(),
  };
  activeTables.set(tid, table);

  registerThreadRoom(tid, {
    game,
    hostUid: ctx.uid,
    onJoin: (jCtx) => joinPotRoom(jCtx, table),
    onStart: (sCtx) => settlePotRoom(sCtx, table),
    onCancel: (cCtx) => cancelCasinoTable(cCtx, table),
  });

  return renderAndBindTableLobby(ctx, table, `🃏 MỞ ${POT_META[game].title}!`);
}

async function joinPotRoom(ctx, table) {
  if (table.settled) return false;
  if (table.seats.has(ctx.uid)) {
    await ctx.ok(`✅ ${ctx.name} đã ngồi sẵn trong ${POT_META[table.game].title}!`);
    return true;
  }
  if (table.seats.size >= 6) {
    await ctx.fail("Bàn đã đầy tối đa 6 người chơi!");
    return true;
  }
  let player;
  try {
    player = await requireRegisteredPlayer(ctx.uid, ctx.name, ctx.prefix, POT_META[table.game].title);
  } catch (err) {
    await ctx.fail(err.message);
    return true;
  }
  if (player.coins < table.stake) {
    await ctx.fail(`${player.name || ctx.name} không đủ ${fmtCoins(table.stake)} để tham gia bàn (hiện có ${fmtCoins(player.coins)}).`);
    return true;
  }
  await changeCoins(ctx.uid, -table.stake, { name: ctx.name });
  table.ts = Date.now();
  table.seats.set(ctx.uid, { name: player.name || ctx.name || ctx.uid, stake: table.stake });

  return renderAndBindTableLobby(
    ctx,
    table,
    `❤️ ${player.name || ctx.name} đã vào bàn (${table.seats.size}/6 người • Pot: ${fmtCoins(tablePotTotal(table))})!`,
  );
}

async function settlePotRoom(ctx, table) {
  if (table.settled) return true;
  if (ctx.uid !== table.hostUid && !ctx.isAdmin) {
    await ctx.fail(`Chỉ chủ bàn (${table.hostName}) hoặc Admin mới được chia bài!`);
    return true;
  }
  if (table.seats.size < 2) {
    await ctx.fail(`Cần ít nhất 2 người ngồi bàn để chia bài (hiện có ${table.seats.size}). Mời mọi người thả tim ❤️ hoặc gõ "thamgia"!`);
    return true;
  }
  table.settled = true;
  activeTables.delete(table.tid);
  unregisterThreadRoom(table.tid, table.game);

  const deck = newDeck();
  const totalPot = tablePotTotal(table);
  const community = table.game === "poker" ? [deck.pop(), deck.pop(), deck.pop(), deck.pop(), deck.pop()] : null;

  const evaluated = [];
  for (const [uid, pl] of table.seats) {
    const cards = table.game === "poker" ? [deck.pop(), deck.pop()] : [deck.pop(), deck.pop(), deck.pop()];
    const ev = table.game === "poker" ? bestOf7([...cards, ...community]) : evalThreeCard(cards, table.game === "lieng");
    evaluated.push({ uid, name: pl.name, stake: pl.stake, cards, score: ev.score, label: ev.label });
  }
  evaluated.sort((a, b) => b.score - a.score);
  const topScore = evaluated[0].score;
  const winners = evaluated.filter((e) => e.score === topScore);
  const share = Math.floor(totalPot / winners.length);

  const results = [];
  for (const e of evaluated) {
    const isWin = e.score === topScore;
    const payout = isWin ? share : 0;
    const net = payout - e.stake;
    if (payout > 0) await changeCoins(e.uid, payout, { win: true, xp: 30, name: e.name });
    else await changeCoins(e.uid, 0, { loss: true, xp: 5, name: e.name });
    results.push({ name: e.name, detail: `${fmtHand(e.cards)} (${e.label})`, net });
  }

  const headline = winners.length === 1
    ? `${winners[0].name.toUpperCase()} ĂN POT!`
    : `${winners.length} NGƯỜI CHIA POT!`;
  const caption = [
    `🃏 KẾT QUẢ ${POT_META[table.game].title}`,
    ...(community ? [`• Bài chung: ${fmtHand(community)}`] : []),
    `• Tổng Pot: ${fmtCoins(totalPot)}`,
    "",
    ...results.map((r, i) => `${i + 1}. ${r.name}: ${r.detail} → ${r.net > 0 ? `🏆 +${fmtCoins(r.net)}` : r.net === 0 ? "🤝 Hòa" : `😢 -${fmtCoins(-r.net)}`}`),
  ].join("\n");

  const videoOpts = table.game === "poker"
    ? { mode: "poker", isGroup: true, board: community, headline, results }
    : {
      mode: "threecard",
      isGroup: true,
      title: POT_META[table.game].title,
      headline,
      results,
      leftTitle: evaluated[0].name,
      rightTitle: evaluated[1]?.name || "Đối thủ",
      leftCards: evaluated[0].cards,
      rightCards: evaluated[1]?.cards || [],
      leftLabel: evaluated[0].label,
      rightLabel: evaluated[1]?.label || "",
      leftWin: true,
      rightWin: evaluated[1]?.score === topScore,
    };

  await sendCardShowdownVideo(
    ctx,
    videoOpts,
    caption,
    () => renderGroupBetResultCard({
      title: `KẾT QUẢ ${POT_META[table.game].title}`,
      headline,
      subline: community ? `Bàn chung: ${fmtHand(community)} • Pot ${Math.trunc(totalPot).toLocaleString("vi-VN")} VNĐ` : `Tổng Pot: ${Math.trunc(totalPot).toLocaleString("vi-VN")} VNĐ`,
      results,
      totalPot,
      accent: POT_META[table.game].accent,
    }),
  );
  return true;
}

export async function cancelCasinoTable(ctx, table) {
  if (table.settled) return true;
  if (ctx.uid !== table.hostUid && !ctx.isAdmin) {
    await ctx.fail(`Chỉ chủ bàn (${table.hostName}) hoặc Admin mới được hủy bàn!`);
    return true;
  }
  activeTables.delete(table.tid);
  unregisterThreadRoom(table.tid, table.game);
  await refundTable(table);
  await ctx.ok(`🛑 Đã hủy bàn ${table.game.toUpperCase()} và hoàn lại 100% tiền VNĐ cho tất cả người chơi!`);
  return true;
}

// =========================================================================
// 3. UNIVERSAL ROOM COMMANDS & PREFIX-FREE TABLE ROUTER
// =========================================================================
export async function joinRoomCommand(ctx) {
  const room = getThreadRoom(ctx.message.threadId);
  if (!room?.onJoin) return ctx.fail(`Hiện không có phòng/sòng game nào đang mở trong đoạn chat này!\nGõ ${ctx.prefix}taixiu, ${ctx.prefix}baucua, ${ctx.prefix}chanle, ${ctx.prefix}baccarat, ${ctx.prefix}lieng, ${ctx.prefix}masoi tao... để mở phòng.`);
  await room.onJoin(ctx, { viaReaction: false });
}

export async function startRoomCommand(ctx) {
  const room = getThreadRoom(ctx.message.threadId);
  if (!room?.onStart) return ctx.fail("Hiện không có phòng/sòng game nào đang chờ mở/bắt đầu.");
  await room.onStart(ctx);
}

export async function cancelRoomCommand(ctx) {
  const room = getThreadRoom(ctx.message.threadId);
  if (!room?.onCancel) return ctx.fail("Hiện không có phòng/sòng game nào đang mở để hủy.");
  await room.onCancel(ctx);
}

/** Handles prefix-free chat messages for open group rooms/tables (`thamgia`, `batdau`, `mo`, `tai 50k`, `cua 100k`, etc.). */
export async function handleActiveGroupRoomMessage(ctx, raw) {
  const tid = String(ctx.message.threadId);
  const text = String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!text || text.length > 40) return false;

  const room = getThreadRoom(tid);
  if (!room) return false;

  if (["thamgia", "vao", "vào", "join"].includes(text)) {
    if (room.onJoin) { await room.onJoin(ctx, { viaReaction: false }); return true; }
  }
  if (["batdau", "bắt đầu", "start", "mo", "mở", "mobat", "mở bát", "xoso", "xo"].includes(text)) {
    if (room.onStart) { await room.onStart(ctx); return true; }
  }
  if (["huyphong", "huyban", "dongphong"].includes(text)) {
    if (room.onCancel) { await room.onCancel(ctx); return true; }
  }

  // Direct bets inside open betting tables (e.g. "tai 50k", "cua 100k", "chan all", "player 20k")
  const table = activeTables.get(tid);
  if (table && table.kind === "bet" && !table.settled) {
    const parts = text.split(" ");
    if (parts.length === 2 && TABLE_META[table.game].parseDoor(parts[0])) {
      return placeTableBet(ctx, table, parts[0], parts[1]);
    }
  }
  return false;
}
