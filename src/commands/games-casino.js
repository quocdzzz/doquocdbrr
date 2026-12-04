import {
  adminBuffAllCoins,
  adminBuffCoins,
  bankTransfer,
  calcLoanInterest,
  changeCoins,
  claimDaily,
  createGameLoan,
  createGiftcode,
  deleteGamePlayers,
  deleteGiftcode,
  fmtCoins,
  getPlayer,
  getPlayerLoans,
  getPlayerRank,
  listGiftcodes,
  LOAN_INTEREST_PER_HOUR,
  parseBet,
  parseMoneyAmount,
  redeemGiftcode,
  registerPlayer,
  repayGameLoan,
  requireRegisteredPlayer,
  resetGameData,
  rewardIfRegistered,
  START_COINS,
  topGamePlayers,
  transferCoins,
} from "../database/game.js";
import {
  cancelCasinoTable,
  getActiveCasinoTable,
  joinRoomCommand,
  openBettingTable,
  openPotRoom,
  placeTableBet,
  settleBettingTable,
} from "./games-casino-tables.js";
import {
  renderAdminBuffCard,
  renderBaccaratCard,
  renderBauCuaCard,
  renderCaoThapCard,
  renderChanLeCard,
  renderDailyCard,
  renderEggSmashCard,
  renderGameHubCard,
  renderGameTopCard,
  renderPlayerProfileCard,
  renderPokerCard,
  renderRpsCard,
  renderTaiXiuCard,
  renderThreeCardCard,
  renderVietlottCard,
  renderXiDachCard,
  sendGameCanvas,
} from "../utils/game-canvas.js";
// Video disabled for casino/mini-games per user request (only #14 zaclwarrior uses video) -> instant 3D image!
const sendImageFast = (ctx, _data, caption, renderFn) => sendGameCanvas(ctx, renderFn, caption);
const sendBauCuaVideo = sendImageFast;
const sendCardShowdownVideo = sendImageFast;
const sendChanLeVideo = sendImageFast;
const sendEggSmashVideo = sendImageFast;
const sendRpsVideo = sendImageFast;
const sendTaiXiuVideo = sendImageFast;
const sendVietlottVideo = sendImageFast;

const SUITS = ["♠️", "♥️", "♦️", "♣️"];
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

const REG_GAME_LIST = [
  { cmd: "taixiu", short: "tx", tag: "Tài Xỉu x30" },
  { cmd: "baucua", short: "bc", tag: "Bầu Cua" },
  { cmd: "chanle", short: "cl", tag: "Chẵn Lẻ" },
  { cmd: "daptrung", short: "dt", tag: "Đập Trứng" },
  { cmd: "vietlott655", short: "vl", tag: "Vietlott" },
  { cmd: "caothap", short: "ct", tag: "Cao Thấp" },
  { cmd: "baccarat", short: "bcr", tag: "Baccarat" },
  { cmd: "xidach", short: "bj", tag: "Xì Dách" },
  { cmd: "lieng", short: "lg", tag: "Liêng 3 Lá" },
  { cmd: "baicao", short: "3la", tag: "Bài Cào" },
  { cmd: "poker", short: "pk", tag: "Poker" },
  { cmd: "nohu", short: "nh", tag: "Nổ Hũ VIP" },
  { cmd: "roulette", short: "rl", tag: "Roulette" },
  { cmd: "xocdia", short: "xd", tag: "Xóc Đĩa" },
  { cmd: "crash", short: "tl", tag: "Crash Bay" },
  { cmd: "domin", short: "dmin", tag: "Dò Mìn 5x5" },
  { cmd: "vongquay", short: "vq", tag: "Vòng Quay" },
  { cmd: "duaxe", short: "dx", tag: "Đua Xe F1" },
  { cmd: "daga", short: "dg", tag: "Đá Gà VIP" },
  { cmd: "nongtrai", short: "ntr", tag: "Nông Trại" },
  { cmd: "cauca", short: "cc", tag: "Câu Cá" },
  { cmd: "zaclwarrior", short: "zw", tag: "Chiến Binh" },
  { cmd: "thucung", short: "tc", tag: "Thần Thú" },
  { cmd: "daomo", short: "dm", tag: "Đào Mỏ" },
];

const MINI_GAME_LIST = [
  { cmd: "keobuabao", short: "kbb", tag: "Oẳn Tù Tì" },
  { cmd: "noitu", short: "nt", tag: "Nối Từ VN" },
  { cmd: "doanso", short: "ds", tag: "Đoán Số" },
  { cmd: "doantu", short: "dtu", tag: "Hangman" },
  { cmd: "vuatiengviet", short: "vtv", tag: "Vua TV" },
  { cmd: "duoihinhbatchu", short: "dhbc", tag: "ĐHBC" },
  { cmd: "ailatrieuphu", short: "altp", tag: "Triệu Phú" },
  { cmd: "caro", short: "cr", tag: "Cờ Caro" },
  { cmd: "chess", short: "cv", tag: "Cờ Vua" },
  { cmd: "ransanmoi", short: "rsm", tag: "Rắn Săn Mồi" },
  { cmd: "zombie", short: "zb", tag: "Bắn Zombie" },
  { cmd: "candy", short: "cd", tag: "Candy" },
  { cmd: "masoi", short: "ms", tag: "Ma Sói" },
  { cmd: "sungluc", short: "sl", tag: "Cò Quay Nga" },
  { cmd: "typhu", short: "tp", tag: "Cờ Tỷ Phú" },
  { cmd: "uno", short: "uno", tag: "Bài UNO" },
  { cmd: "game2048", short: "2048", tag: "Xếp Số 2048" },
  { cmd: "giaima", short: "gm", tag: "Wordle 5 Chữ" },
  { cmd: "toanhoc", short: "th", tag: "Toán Nhanh" },
  { cmd: "latthe", short: "lt", tag: "Lật Thẻ 4x4" },
];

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

/** Unbiased Fisher-Yates shuffle (replaces biased `sort(() => Math.random() - 0.5)`). */
function shuffled(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Anti-spam: free mini-game reward cooldown per user (prevents farming VNĐ by spamming commands)
const RPS_REWARD_COOLDOWN_MS = 8_000;
const rpsRewardAt = new Map();

function targetUidOf(ctx) {
  const m = ctx.message.data.mentions?.[0];
  if (m?.uid) return { uid: String(m.uid), name: "" };
  const id = ctx.args.find((a) => /^\d{5,30}$/.test(a));
  return id ? { uid: id, name: "" } : null;
}

async function resolveBet(ctx, betArg, defaultBet = 1000, gameLabel = "Trò chơi này") {
  const player = await requireRegisteredPlayer(ctx.uid, ctx.name, ctx.prefix, gameLabel);
  const bet = betArg ? parseBet(betArg, player.coins, 100) : Math.min(defaultBet, player.coins);
  if (!bet || bet < 100) throw new Error(`Mức cược không hợp lệ (tối thiểu 100 VNĐ, bạn có ${fmtCoins(player.coins)}).`);
  if (bet > player.coins) throw new Error(`Bạn không đủ tiền VNĐ (hiện có ${fmtCoins(player.coins)}).`);
  return { player, bet };
}

/** !dangky - MỤC ĐĂNG KÝ GAME (tạo tài khoản tiền game VNĐ, tách biệt ví nạp thật) */
export async function registerGameCommand(ctx) {
  const { created, player } = await registerPlayer(ctx.uid, ctx.name);
  const rank = getPlayerRank(player.level, player.coins + player.bank);
  const caption = created
    ? [
        `🎉 ĐĂNG KÝ TÀI KHOẢN GAME THÀNH CÔNG!`,
        `• Tặng khởi nghiệp: ${fmtCoins(START_COINS)}`,
        `• Danh hiệu: ${rank.title} (Lv.${player.level})`,
        `• Đã mở khóa toàn bộ 14 Game VNĐ & RPG (Tài xỉu, Bầu cua, Poker, Nông trại, Câu cá, Zacl Warrior...)`,
        `• Gõ ${ctx.prefix}daily để điểm danh nhận quà hằng ngày hoặc ${ctx.prefix}game xem trung tâm game!`,
      ].join("\n")
    : [
        `🎮 Bạn đã có tài khoản game rồi!`,
        `• Người chơi: ${player.name || ctx.name} — ${rank.title} (Lv.${player.level})`,
        `• Ví game: ${fmtCoins(player.coins)} | Ngân hàng: ${fmtCoins(player.bank)}`,
        `• Thành tích: ${player.wins} thắng / ${player.losses} thua`,
      ].join("\n");

  const avatar = await fetchQuickAvatar(ctx.api, ctx.uid);
  await sendGameCanvas(
    ctx,
    () => renderPlayerProfileCard({ player, userName: ctx.name || "Game Thủ", rank, isNew: created, prefix: ctx.prefix, avatar }),
    caption,
  );
}

async function fetchQuickAvatar(api, uid) {
  if (!uid || typeof api?.getUserInfo !== "function") return "";
  try {
    const res = await Promise.race([
      api.getUserInfo(String(uid)).catch(() => null),
      new Promise((r) => setTimeout(() => r(null), 1200)),
    ]);
    const profiles = { ...(res?.unchanged_profiles || {}), ...(res?.changed_profiles || {}) };
    const p = profiles[String(uid)] || profiles[`${uid}_0`] || {};
    return p.avatar || "";
  } catch {
    return "";
  }
}

/** !daily - MỤC DAILY HẰNG NGÀY (nhận thưởng VNĐ mỗi 24h) */
export async function dailyCommand(ctx) {
  const p = ctx.prefix;
  const res = await claimDaily(ctx.uid, ctx.name, p);
  if (!res.ok) {
    const hrs = Math.floor(res.waitMs / 3_600_000);
    const mins = Math.ceil((res.waitMs % 3_600_000) / 60_000);
    return ctx.fail(`⏳ Bạn đã điểm danh hôm nay rồi! Quay lại sau ${hrs} giờ ${mins} phút.`);
  }
  const caption = `🎁 ĐIỂM DANH DAILY THÀNH CÔNG!\n• Nhận thưởng: +${fmtCoins(res.reward)} (+50 XP)\n• Số dư hiện tại: ${fmtCoins(res.coins)}`;
  return sendGameCanvas(
    ctx,
    () => renderDailyCard({ userName: ctx.name || "Bạn", reward: res.reward, coins: res.coins, level: res.level || 1 }),
    caption,
  );
}

/** !hoso - Xem thẻ hồ sơ game thủ VNĐ */
export async function profileGameCommand(ctx) {
  const p = ctx.prefix;
  const player = await requireRegisteredPlayer(ctx.uid, ctx.name, p, "Hồ sơ game thủ");
  const rank = getPlayerRank(player.level, player.coins + player.bank);
  const caption = [
    `🎮 HỒ SƠ GAME THỦ — ${player.name || ctx.name}`,
    `• Danh hiệu: ${rank.title} (Lv.${player.level} | ${player.xp} XP)`,
    `• Ví game: ${fmtCoins(player.coins)} | Ngân hàng: ${fmtCoins(player.bank)}`,
    `• Thành tích: ${player.wins} thắng / ${player.losses} thua`,
  ].join("\n");
  const avatar = await fetchQuickAvatar(ctx.api, ctx.uid);
  return sendGameCanvas(ctx, () => renderPlayerProfileCard({ player, userName: ctx.name || "Bạn", rank, isNew: false, prefix: p, avatar }), caption);
}

/**
 * !bufftien - MỤC BUFF TIỀN GAME DÀNH CHO ADMIN
 * Dùng:
 *  • !bufftien @tag <số tiền>       (cộng tiền game VNĐ)
 *  • !bufftien tru @tag <số tiền>   (trừ tiền game VNĐ)
 *  • !bufftien set @tag <số tiền>   (đặt chính xác số dư VNĐ)
 *  • !bufftien all <số tiền>        (buff VNĐ cho toàn bộ người chơi đã đăng ký)
 */
export async function buffMoneyCommand(ctx) {
  if (!ctx.isAdmin) return ctx.fail("Chỉ Admin mới có quyền dùng lệnh buff tiền game!");
  const p = ctx.prefix;
  const [a0 = "", a1 = "", a2 = ""] = ctx.args;
  const sub = a0.toLowerCase();

  if (!a0 || ["help", "hd"].includes(sub)) {
    return ctx.ok([
      `👑 MỤC BUFF TIỀN GAME VNĐ (CHỈ ADMIN)`,
      `• Cộng tiền: ${p}bufftien @tag <số tiền> (vd: ${p}bufftien @Nam 500k)`,
      `• Trừ tiền: ${p}bufftien tru @tag <số tiền>`,
      `• Đặt số dư: ${p}bufftien set @tag <số tiền>`,
      `• Phát toàn server: ${p}bufftien all <số tiền>`,
      `💡 Hỗ trợ viết tắt: 50k, 1.5m, 10m, 1b...`,
    ].join("\n"));
  }

  if (["all", "server", "alluser"].includes(sub)) {
    const amt = parseMoneyAmount(a1, 1);
    if (!amt) return ctx.fail(`Nhập số tiền hợp lệ. Ví dụ: ${p}bufftien all 100k`);
    const res = await adminBuffAllCoins(amt);
    const caption = `👑 ADMIN BUFF TIỀN TOÀN SERVER!\n• Admin: ${ctx.name || ctx.uid}\n• Số người nhận: ${res.count} game thủ\n• Mức thưởng: +${fmtCoins(res.amount)} / người`;
    return sendGameCanvas(
      ctx,
      () => renderAdminBuffCard({
        adminName: ctx.name || "Admin",
        targetName: `TOÀN SERVER (${res.count} người)`,
        mode: "all",
        delta: res.amount,
        before: 0,
        after: res.amount,
      }),
      caption,
    );
  }

  let mode = "add";
  let amtRaw = "";
  if (["tru", "sub", "del", "xoa"].includes(sub)) {
    mode = "sub";
    amtRaw = ctx.args.slice(1).find((x) => !/^\d{5,30}$/.test(x)) || a2 || a1;
  } else if (["set", "dat"].includes(sub)) {
    mode = "set";
    amtRaw = ctx.args.slice(1).find((x) => !/^\d{5,30}$/.test(x)) || a2 || a1;
  } else if (["cong", "add"].includes(sub)) {
    mode = "add";
    amtRaw = ctx.args.slice(1).find((x) => !/^\d{5,30}$/.test(x)) || a2 || a1;
  } else {
    amtRaw = ctx.args.find((x) => !/^\d{5,30}$/.test(x)) || a1 || a0;
    if (String(amtRaw).startsWith("-")) {
      mode = "sub";
      amtRaw = String(amtRaw).slice(1);
    }
  }

  const target = targetUidOf(ctx) || { uid: ctx.uid, name: ctx.name };
  const amount = parseMoneyAmount(amtRaw, mode === "set" ? 0 : 1);
  if (amount === null) {
    return ctx.fail(`Cú pháp sai! Dùng: ${p}bufftien @tag <số tiền> | tru | set | all`);
  }

  const res = await adminBuffCoins(target.uid, amount, { mode, name: target.name });
  const actionText = mode === "set" ? `Đặt số dư thành ${fmtCoins(res.after)}` : mode === "sub" ? `Trừ -${fmtCoins(Math.abs(res.delta))}` : `Buff +${fmtCoins(res.delta)}`;
  const caption = [
    `👑 ADMIN BUFF TIỀN GAME VNĐ`,
    `• Admin: ${ctx.name || ctx.uid}`,
    `• Người nhận: ${res.name} (UID: ${res.uid})`,
    `• Thao tác: ${actionText}`,
    `• Số dư: ${fmtCoins(res.before)} → ${fmtCoins(res.after)}`,
  ].join("\n");

  return sendGameCanvas(
    ctx,
    () => renderAdminBuffCard({
      adminName: ctx.name || "Admin",
      targetName: res.name,
      mode,
      delta: res.delta,
      before: res.before,
      after: res.after,
    }),
    caption,
  );
}

/** !trutiengame / !trugame / !truvnd @tag <số tiền> (Admin trừ tiền game VNĐ) */
export async function deductGameMoneyCommand(ctx) {
  if (!ctx.isAdmin) return ctx.fail("Chỉ Admin mới có quyền trừ tiền mục game!");
  const p = ctx.prefix;
  const target = targetUidOf(ctx);
  const amtRaw = ctx.args.find((x) => !/^\d{5,30}$/.test(x)) || ctx.args[1] || ctx.args[0];
  const amount = parseMoneyAmount(String(amtRaw || "").replace(/^-/, ""), 1);
  if (!target || amount === null) {
    return ctx.fail(`Dùng: ${p}trutiengame @tag <số tiền> (hoặc reply tin nhắn / uid)\nVí dụ: ${p}trutiengame @Nam 100k`);
  }
  const res = await adminBuffCoins(target.uid, amount, { mode: "sub", name: target.name });
  const caption = [
    `👑 ADMIN TRỪ TIỀN GAME VNĐ`,
    `• Admin: ${ctx.name || ctx.uid}`,
    `• Người bị trừ: ${res.name} (UID: ${res.uid})`,
    `• Thao tác: Trừ -${fmtCoins(Math.abs(res.delta))}`,
    `• Số dư: ${fmtCoins(res.before)} → ${fmtCoins(res.after)}`,
  ].join("\n");

  return sendGameCanvas(
    ctx,
    () => renderAdminBuffCard({
      adminName: ctx.name || "Admin",
      targetName: res.name,
      mode: "sub",
      delta: res.delta,
      before: res.before,
      after: res.after,
    }),
    caption,
  );
}

/** !vay <số tiền> | !vay tra | !vay (xem nợ) — Lãi suất 10.000 VNĐ / 1 tiếng */
export async function loanCommand(ctx) {
  const p = ctx.prefix;
  const first = (ctx.args[0] || "").toLowerCase();
  if (!first || ["xem", "list", "no", "info"].includes(first)) {
    return repayOrShowLoans(ctx, false);
  }
  if (["tra", "trano", "pay"].includes(first)) {
    return repayLoanCommand({ ...ctx, args: ctx.args.slice(1) });
  }
  const amount = parseMoneyAmount(first, 10_000);
  if (!amount) {
    return ctx.fail(`Dùng: ${p}vay <số tiền> (tối thiểu 10k, lãi ${fmtCoins(LOAN_INTEREST_PER_HOUR)}/tiếng)\nHoặc: ${p}chovay @tag <số tiền> | ${p}trano`);
  }
  const { loan, borrowerCoins } = await createGameLoan({
    borrowerUid: ctx.uid,
    borrowerName: ctx.name,
    lenderUid: "SYSTEM",
    lenderName: "Ngân hàng Bot",
    amount,
    prefix: p,
  });
  const dueTime = new Date(loan.dueAt).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
  return ctx.ok([
    `💳 VAY TIỀN GAME THÀNH CÔNG`,
    `• Khoản vay: ${fmtCoins(loan.principal)} (từ Ngân hàng Bot)`,
    `• Lãi suất: ${fmtCoins(LOAN_INTEREST_PER_HOUR)} / 1 tiếng`,
    `• Thời hạn trả: Trong vòng 2 tiếng (hạn ${dueTime})`,
    `• Quá 2 tiếng chưa trả bot sẽ tự nhắn tin riêng đòi nợ!`,
    `• Số dư ví hiện tại: ${fmtCoins(borrowerCoins)}`,
    `• Trả nợ bất cứ lúc nào bằng: ${p}trano`,
  ].join("\n"));
}

/** !chovay @tag <số tiền> — Cho người chơi khác vay tiền game (lãi 10.000 VNĐ/tiếng, hạn 2 tiếng) */
export async function lendCommand(ctx) {
  const p = ctx.prefix;
  const target = targetUidOf(ctx);
  const amtRaw = ctx.args.find((x) => !/^\d{5,30}$/.test(x)) || ctx.args[1];
  const amount = parseMoneyAmount(amtRaw, 10_000);
  if (!target || !amount) {
    return ctx.fail(`Dùng: ${p}chovay @tag <số tiền> (tối thiểu 10k, lãi ${fmtCoins(LOAN_INTEREST_PER_HOUR)}/tiếng, hạn 2 tiếng)`);
  }
  const { loan } = await createGameLoan({
    borrowerUid: target.uid,
    borrowerName: target.name,
    lenderUid: ctx.uid,
    lenderName: ctx.name || ctx.uid,
    amount,
    prefix: p,
  });
  const dueTime = new Date(loan.dueAt).toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });
  return ctx.ok([
    `🤝 CHO VAY TIỀN GAME THÀNH CÔNG`,
    `• Người cho vay: ${ctx.name || ctx.uid}`,
    `• Người vay: ${loan.borrowerName} (UID: ${loan.borrowerUid})`,
    `• Số tiền gốc: ${fmtCoins(loan.principal)}`,
    `• Lãi suất: ${fmtCoins(LOAN_INTEREST_PER_HOUR)} / 1 tiếng`,
    `• Thời hạn trả: Trong vòng 2 tiếng (hạn ${dueTime})`,
    `• Người vay gõ ${p}trano để thanh toán gốc + lãi cho bạn (quá hạn bot sẽ nhắn riêng đòi nợ).`,
  ].join("\n"));
}

async function repayOrShowLoans(ctx, doRepay = true) {
  const p = ctx.prefix;
  if (doRepay && ctx.args[0]?.toLowerCase() !== "xem") {
    const res = await repayGameLoan(ctx.uid, ctx.args[0], p);
    return ctx.ok([
      `✅ TRẢ NỢ GAME THÀNH CÔNG`,
      `• Chủ nợ: ${res.loan.lenderName}`,
      `• Tiền gốc: ${fmtCoins(res.principal)}`,
      `• Lãi (${res.hours} tiếng × 10.000đ): ${fmtCoins(res.interest)}`,
      `• Tổng đã thanh toán: ${fmtCoins(res.total)}`,
      `• Số dư ví còn lại: ${fmtCoins(res.afterCoins)}`,
    ].join("\n"));
  }
  const { borrowed, lent } = await getPlayerLoans(ctx.uid);
  if (!borrowed.length && !lent.length) {
    return ctx.ok(`📋 Bạn chưa có khoản vay hay cho vay nào.\n• Vay bot: ${p}vay <số tiền>\n• Cho vay: ${p}chovay @tag <số tiền>\n• Lãi suất: ${fmtCoins(LOAN_INTEREST_PER_HOUR)} / 1 tiếng`);
  }
  const lines = [`📋 SỔ NỢ GAME (Lãi ${fmtCoins(LOAN_INTEREST_PER_HOUR)}/tiếng)`];
  if (borrowed.length) {
    lines.push("", "🔻 ĐANG VAY:");
    borrowed.forEach((l, i) => {
      const c = calcLoanInterest(l);
      lines.push(`${i + 1}. Nợ ${l.lenderName}: Gốc ${fmtCoins(c.principal)} + Lãi (${c.hours}h) ${fmtCoins(c.interest)} = ${fmtCoins(c.total)}`);
    });
    lines.push(`👉 Gõ ${p}trano [số thứ tự] để trả nợ.`);
  }
  if (lent.length) {
    lines.push("", "🔺 ĐANG CHO VAY:");
    lent.forEach((l, i) => {
      const c = calcLoanInterest(l);
      lines.push(`${i + 1}. ${l.borrowerName} vay: Gốc ${fmtCoins(c.principal)} + Lãi (${c.hours}h) ${fmtCoins(c.interest)} = ${fmtCoins(c.total)}`);
    });
  }
  return ctx.ok(lines.join("\n"));
}

/** !trano / !sono [số thứ tự | xem] */
export async function repayLoanCommand(ctx) {
  return repayOrShowLoans(ctx, (ctx.args[0] || "").toLowerCase() !== "xem");
}

/** !game [daily | top | hoso | gui <số> | rut <số> | chuyen @tag <số>] */
export async function gameHubCommand(ctx) {
  const p = ctx.prefix;
  const sub = (ctx.args[0] || "").toLowerCase();

  if (["daily", "diemdanh", "qua"].includes(sub)) return dailyCommand(ctx);
  if (["hoso", "profile", "me", "tt"].includes(sub)) return profileGameCommand(ctx);

  if (sub === "top" || sub === "bxh") {
    const sub2 = (ctx.args[1] || "").toLowerCase();
    if (["xoa", "del", "delete", "rm"].includes(sub2)) {
      ctx.args = ["xoatop", ...ctx.args.slice(2)];
    } else {
      const rows = await topGamePlayers(10);
      if (!rows.length) return ctx.ok("Chưa có người chơi nào đăng ký.");
      const uids = rows.map((r) => String(r.uid)).filter(Boolean);
      const infoRes = uids.length && typeof ctx.api?.getUserInfo === "function"
        ? await Promise.race([
            ctx.api.getUserInfo(uids).catch(() => null),
            new Promise((res) => setTimeout(() => res(null), 1200)),
          ])
        : null;
      const profiles = { ...(infoRes?.unchanged_profiles || {}), ...(infoRes?.changed_profiles || {}) };
      const enrichedRows = rows.map((r) => {
        const pInfo = profiles[String(r.uid)] || profiles[`${r.uid}_0`] || {};
        const rank = getPlayerRank(r.level, r.total);
        return {
          ...r,
          name: r.name || pInfo.zaloName || pInfo.displayName || r.uid,
          avatar: pInfo.avatar || "",
          rankTitle: rank.title,
          rankColor: rank.color,
        };
      });
      const caption = `🏆 TOP ${enrichedRows.length} ĐẠI GIA VNĐ${ctx.isAdmin ? `\n• Admin: ${p}game xoatop <1..10|all|@tag> | ${p}game rs` : ""}`;
      return sendGameCanvas(ctx, () => renderGameTopCard({ rows: enrichedRows, callerUid: ctx.uid, prefix: p }), caption);
    }
  }

  // ADMIN: Xóa tài khoản đang đứng Top BXH (^game xoatop <1..10 | all | @tag | uid>)
  if (["xoatop", "deltop", "xoatk", "xoabxh"].includes((ctx.args[0] || "").toLowerCase())) {
    if (!ctx.isAdmin) return ctx.fail("Chỉ Admin mới có quyền xóa tài khoản trên BXH!");
    const topRows = await topGamePlayers(10);
    const args = ctx.args.slice(1);
    const mentions = (ctx.message?.data?.mentions || []).map((m) => String(m.uid)).filter(Boolean);
    if (!args.length && !mentions.length) {
      return ctx.fail([
        `Dùng lệnh xóa tài khoản Top BXH:`,
        `• ${p}game xoatop 1 (hoặc 1 2 3) — Xóa vị trí Top tương ứng`,
        `• ${p}game xoatop all — Xóa toàn bộ Top 10 hiện tại`,
        `• ${p}game xoatop @tag (hoặc <uid>) — Xóa tài khoản cụ thể`,
      ].join("\n"));
    }

    const targets = [];
    if (args[0] && ["all", "top10", "het"].includes(args[0].toLowerCase())) {
      for (const r of topRows) targets.push({ uid: String(r.uid), name: r.name || r.uid });
    } else {
      for (const uid of mentions) {
        const found = topRows.find((r) => String(r.uid) === uid);
        targets.push({ uid, name: found?.name || uid });
      }
      for (const tok of args) {
        if (tok.startsWith("@")) continue;
        if (/^\d{1,2}$/.test(tok)) {
          const idx = parseInt(tok, 10) - 1;
          if (idx >= 0 && idx < topRows.length) {
            const r = topRows[idx];
            targets.push({ uid: String(r.uid), name: r.name || r.uid });
          }
        } else if (/^\d{5,30}$/.test(tok)) {
          targets.push({ uid: tok, name: tok });
        }
      }
    }

    const uniqueMap = new Map(targets.map((t) => [t.uid, t.name]));
    const uidsToDel = [...uniqueMap.keys()];
    if (!uidsToDel.length) return ctx.fail("Không tìm thấy tài khoản hợp lệ để xóa trên BXH!");

    const deleted = await deleteGamePlayers(uidsToDel);
    const names = [...uniqueMap.values()].slice(0, 10).join(", ");
    return ctx.ok(`🗑️ Đã xóa **${deleted}** tài khoản khỏi BXH & dữ liệu game:\n• ${names}\n👉 Gõ ${p}game top để xem BXH mới.`);
  }

  // ADMIN: Reset game về ban đầu (^game rs [all | @tag | <stt_top> | <uid>])
  if (["rs", "reset", "resetall", "rsgame"].includes(sub)) {
    if (!ctx.isAdmin) return ctx.fail("Chỉ Admin mới có quyền reset game!");
    const arg = (ctx.args[1] || "").toLowerCase();
    const mentions = (ctx.message?.data?.mentions || []).map((m) => String(m.uid)).filter(Boolean);

    if (!arg || ["all", "toanbo", "server"].includes(arg)) {
      const count = await resetGameData(null);
      return ctx.ok(`🔄 ĐÃ RESET TOÀN BỘ GAME (${count} tài khoản)!\n• Mọi người chơi đã quay về ${fmtCoins(START_COINS)} khởi nghiệp, Lv.1, 0 thắng/thua & làm mới Nông trại / Câu cá / Chiến binh.`);
    }

    const topRows = await topGamePlayers(10);
    const targetUids = [...mentions];
    for (const tok of ctx.args.slice(1)) {
      if (tok.startsWith("@")) continue;
      if (/^\d{1,2}$/.test(tok)) {
        const idx = parseInt(tok, 10) - 1;
        if (idx >= 0 && idx < topRows.length) targetUids.push(String(topRows[idx].uid));
      } else if (/^\d{5,30}$/.test(tok)) {
        targetUids.push(tok);
      }
    }
    const uniq = [...new Set(targetUids)];
    if (!uniq.length) return ctx.fail(`Dùng: ${p}game rs (reset toàn bộ) hoặc ${p}game rs @tag / ${p}game rs <stt_top>`);
    const count = await resetGameData(uniq);
    return ctx.ok(`🔄 Đã reset **${count}** tài khoản về ${fmtCoins(START_COINS)} khởi nghiệp & Lv.1!`);
  }

  if (sub === "gui" || sub === "deposit") {
    const player = await requireRegisteredPlayer(ctx.uid, ctx.name, p, "Ngân hàng game");
    const amt = parseBet(ctx.args[1], player.coins, 100);
    if (!amt) return ctx.fail(`Dùng: ${p}game gui <số tiền | all>`);
    const next = await bankTransfer(ctx.uid, amt, ctx.name, p);
    return ctx.ok(`🏦 Đã gửi ${fmtCoins(amt)} vào ngân hàng game.\n• Ví: ${fmtCoins(next.coins)} | Ngân hàng: ${fmtCoins(next.bank)}`);
  }

  if (sub === "rut" || sub === "withdraw") {
    const player = await requireRegisteredPlayer(ctx.uid, ctx.name, p, "Ngân hàng game");
    const amt = parseBet(ctx.args[1], player.bank, 100);
    if (!amt) return ctx.fail(`Dùng: ${p}game rut <số tiền | all>`);
    const next = await bankTransfer(ctx.uid, -amt, ctx.name, p);
    return ctx.ok(`🏦 Đã rút ${fmtCoins(amt)} về ví game VNĐ.\n• Ví: ${fmtCoins(next.coins)} | Ngân hàng: ${fmtCoins(next.bank)}`);
  }

  if (sub === "chuyen" || sub === "give") {
    const player = await requireRegisteredPlayer(ctx.uid, ctx.name, p, "Chuyển tiền game VNĐ");
    const target = targetUidOf(ctx);
    const amtArg = ctx.args.slice(1).find((a) => !/^\d{5,30}$/.test(a)) || ctx.args[2];
    const amt = parseBet(amtArg, player.coins, 100);
    if (!target || !amt) return ctx.fail(`Dùng: ${p}game chuyen @tag <số tiền>`);
    const res = await transferCoins(ctx.uid, target.uid, amt, ctx.name, target.name, p);
    return ctx.ok(`💸 Đã chuyển ${fmtCoins(amt)} cho ${res.toName}.\n• Số dư còn lại: ${fmtCoins(res.fromBalance)}`);
  }

  // Hub dashboard works for BOTH registered & unregistered users without auto-creating account!
  const player = await getPlayer(ctx.uid).catch(() => null);
  const rank = player ? getPlayerRank(player.level, player.coins + player.bank) : null;
  const caption = [
    `🎮 TRUNG TÂM GAME VNĐ & MINIGAME`,
    player
      ? `• Tài khoản: ${player.name || ctx.name} (${rank.title} • Lv.${player.level})\n• Ví game: ${fmtCoins(player.coins)} | Ngân hàng: ${fmtCoins(player.bank)}`
      : `• Trạng thái: Chưa đăng ký → Gõ ${p}dangky để nhận ngay ${fmtCoins(START_COINS)}!`,
    "",
    `📝 MỤC ĐĂNG KÝ & VIP: ${p}dangky | ${p}hoso | ${p}vip | ${p}nhiemvu | ${p}game top | ${p}game gui/rut | ${p}game chuyen | ${p}vay | ${p}chovay | ${p}trano | ${p}giftcode`,
    `🎁 MỤC DAILY HẰNG NGÀY: ${p}daily (nhận 25.000+ VNĐ mỗi ngày)`,
    ...(ctx.isAdmin ? [`👑 MỤC BUFF / TRỪ TIỀN (ADMIN): ${p}bufftien @tag <tiền> | ${p}trutiengame @tag <tiền>`] : []),
    "",
    `🔐 GAME BẮT BUỘC ĐĂNG KÝ (VNĐ — 24 Game):`,
    `• Sòng bài & VIP: ${p}taixiu | ${p}baucua | ${p}chanle | ${p}daptrung | ${p}vietlott655 | ${p}caothap | ${p}baccarat | ${p}xidach | ${p}lieng | ${p}baicao | ${p}poker | ${p}nohu | ${p}roulette | ${p}xocdia | ${p}crash | ${p}domin | ${p}vongquay | ${p}duaxe | ${p}daga`,
    `• Cày cuốc RPG: ${p}nongtrai | ${p}cauca | ${p}zaclwarrior | ${p}thucung | ${p}daomo`,
    "",
    `⚡ MINI-GAME KHÔNG CẦN ĐĂNG KÝ (20 Game miễn phí):`,
    `• ${p}keobuabao | ${p}noitu | ${p}doanso | ${p}doantu | ${p}vuatiengviet | ${p}duoihinhbatchu | ${p}ailatrieuphu | ${p}caro | ${p}chess | ${p}ransanmoi | ${p}zombie | ${p}candy | ${p}masoi | ${p}sungluc | ${p}typhu | ${p}uno | ${p}game2048 | ${p}giaima | ${p}toanhoc | ${p}latthe`,
  ].join("\n");

  await sendGameCanvas(
    ctx,
    () => renderGameHubCard({
      prefix: p,
      player,
      userName: ctx.name || "Bạn",
      regGames: REG_GAME_LIST,
      miniGames: MINI_GAME_LIST,
      rankTitle: rank?.title || "",
      isAdmin: ctx.isAdmin,
    }),
    caption,
  );
}

/** !giftcode <mã> | Admin: !giftcode tao <mã> <xu> [lượt] | list | xoa <mã> */
export async function giftcodeCommand(ctx) {
  const [sub = "", a2 = "", a3 = "", a4 = ""] = ctx.args;
  const low = sub.toLowerCase();
  if (!sub) return ctx.fail(`Dùng: ${ctx.prefix}giftcode <mã>${ctx.isAdmin ? `\nAdmin: ${ctx.prefix}giftcode tao <mã> <tiền> [lượt] | list | xoa <mã>` : ""}`);
  if (low === "tao" || low === "create") {
    if (!ctx.isAdmin) return ctx.fail("Chỉ admin được tạo giftcode.");
    const gc = await createGiftcode(a2, a3, a4 || 50, ctx.uid);
    return ctx.ok(`🎁 Đã tạo giftcode ${gc.code}: ${fmtCoins(gc.reward)} (${gc.maxUses} lượt).`);
  }
  if (low === "list") {
    if (!ctx.isAdmin) return ctx.fail("Chỉ admin được xem danh sách giftcode.");
    const list = await listGiftcodes();
    if (!list.length) return ctx.ok("Chưa có giftcode nào.");
    return ctx.ok(`🎁 DANH SÁCH GIFTCODE:\n${list.map((g) => `• ${g.code}: ${fmtCoins(g.reward)} (${g.used_count}/${g.max_uses})`).join("\n")}`);
  }
  if (low === "xoa" || low === "del") {
    if (!ctx.isAdmin) return ctx.fail("Chỉ admin được xoá giftcode.");
    const ok = await deleteGiftcode(a2);
    return ok ? ctx.ok(`Đã xoá giftcode ${a2.toUpperCase()}.`) : ctx.fail("Không tìm thấy mã giftcode này.");
  }
  const res = await redeemGiftcode(ctx.uid, sub, ctx.name, ctx.prefix);
  return ctx.ok(`🎉 NHẬN GIFTCODE ${res.code} THÀNH CÔNG!\n• Thưởng: +${fmtCoins(res.reward)}\n• Số dư hiện tại: ${fmtCoins(res.coins)}`);
}

// Track Tài Xỉu history ("cầu") per thread (last 12 rolls)
const taiXiuHistory = new Map();

/** Helper for group betting tables: open/join/bet/reveal/cancel before falling back to solo mode. */
async function tryHandleBetTableCommand(ctx, game) {
  const arg = (ctx.args[0] || "").toLowerCase();
  const active = getActiveCasinoTable(ctx.message.threadId);
  const isSame = active && active.kind === "bet" && active.game === game;

  if (!arg || ["tao", "ban", "phong", "song", "lobby"].includes(arg)) {
    await openBettingTable(ctx, game);
    return true;
  }
  if (isSame) {
    if (["thamgia", "vao", "vào", "join"].includes(arg)) { await joinRoomCommand(ctx); return true; }
    if (["mo", "mở", "mobat", "batdau", "start", "xoso"].includes(arg)) { await settleBettingTable(ctx, active); return true; }
    if (["huy", "dung", "stop"].includes(arg)) { await cancelCasinoTable(ctx, active); return true; }
    if (await placeTableBet(ctx, active, arg, ctx.args[1])) return true;
  }
  return false;
}

/** Helper for PvP pot card rooms (lieng, baicao, poker). */
async function tryHandlePotRoomCommand(ctx, game) {
  const arg = (ctx.args[0] || "").toLowerCase();
  const active = getActiveCasinoTable(ctx.message.threadId);
  const isSame = active && active.kind === "pot" && active.game === game;

  if (!arg || ["tao", "ban", "phong", "pvp", "lobby"].includes(arg)) {
    await openPotRoom(ctx, game, ctx.args[1]);
    return true;
  }
  if (isSame) {
    if (["thamgia", "vao", "vào", "join"].includes(arg)) { await joinRoomCommand(ctx); return true; }
    if (["mo", "mở", "batdau", "start"].includes(arg)) {
      const { startRoomCommand } = await import("./games-casino-tables.js");
      await startRoomCommand(ctx);
      return true;
    }
    if (["huy", "dung", "stop"].includes(arg)) { await cancelCasinoTable(ctx, active); return true; }
  }
  return false;
}

/** !taixiu [tao | tai|xiu|bao <cược> | thamgia | mo | huy] [BẮT BUỘC ĐĂNG KÝ] */
export async function taiXiuCommand(ctx) {
  if (await tryHandleBetTableCommand(ctx, "taixiu")) return;
  const choice = (ctx.args[0] || "").toLowerCase();
  const isTai = ["tai", "tài", "t"].includes(choice);
  const isXiu = ["xiu", "xỉu", "x"].includes(choice);
  const isBao = ["bao", "bão", "b"].includes(choice);
  if (!isTai && !isXiu && !isBao) return ctx.fail(`Dùng:\n• Mở sòng nhóm: ${ctx.prefix}taixiu\n• Chơi nhanh solo: ${ctx.prefix}taixiu <tai|xiu|bao> <số tiền | all>`);
  const { bet } = await resolveBet(ctx, ctx.args[1], 1000, "Tài Xỉu");
  const dice = [1, 2, 3].map(() => Math.floor(Math.random() * 6) + 1);
  const sum = dice[0] + dice[1] + dice[2];
  const triple = dice[0] === dice[1] && dice[1] === dice[2];
  const label = triple ? "BÃO" : sum >= 11 ? "TÀI" : "XỈU";
  let won = false;
  let delta = -bet;
  if (isBao) {
    won = triple;
    delta = won ? bet * 30 : -bet;
  } else {
    won = !triple && ((isTai && sum >= 11) || (isXiu && sum <= 10));
    delta = won ? bet : -bet;
  }

  const tid = String(ctx.message.threadId);
  const hist = taiXiuHistory.get(tid) || [];
  hist.push(triple ? "B" : sum >= 11 ? "T" : "X");
  if (hist.length > 12) hist.shift();
  taiXiuHistory.set(tid, hist);

  const next = await changeCoins(ctx.uid, delta, { win: won, loss: !won, xp: won ? (isBao ? 120 : 20) : 5, name: ctx.name });
  const icons = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
  const choiceLabel = isBao ? "BÃO (x30)" : isTai ? "TÀI" : "XỈU";
  const caption = [
    `🎲 TÀI XỈU`,
    `• Kết quả: ${dice.map((d) => `${icons[d]}(${d})`).join("  ")} = ${sum} điểm (${triple ? "BÃO!" : label})`,
    `• Bạn đặt: ${choiceLabel} | Cược: ${fmtCoins(bet)}`,
    `• ${won ? `🎉 THẮNG +${fmtCoins(delta)}` : `😢 THUA -${fmtCoins(bet)}`}`,
    `• Cầu gần nhất: ${hist.join(" - ")}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");

  await sendTaiXiuVideo(
    ctx,
    { dice, sum, label, choice: choiceLabel, won, delta, balance: next.coins, history: hist },
    caption,
    () => renderTaiXiuCard({ dice, sum, label, choice: choiceLabel, won, delta, balance: next.coins, history: hist }),
  );
}

const BAUCUA_MAP = {
  bau: { key: "bau", name: "Bầu", icon: "🍐" }, bầu: { key: "bau", name: "Bầu", icon: "🍐" },
  cua: { key: "cua", name: "Cua", icon: "🦀" },
  tom: { key: "tom", name: "Tôm", icon: "🦐" }, tôm: { key: "tom", name: "Tôm", icon: "🦐" },
  ca: { key: "ca", name: "Cá", icon: "🐟" }, cá: { key: "ca", name: "Cá", icon: "🐟" },
  ga: { key: "ga", name: "Gà", icon: "🐓" }, gà: { key: "ga", name: "Gà", icon: "🐓" },
  nai: { key: "nai", name: "Nai", icon: "🦌" },
};
const BAUCUA_LIST = ["bau", "cua", "tom", "ca", "ga", "nai"];

/** !baucua [tao | <con> <cược> | thamgia | mo | huy] [BẮT BUỘC ĐĂNG KÝ] */
export async function bauCuaCommand(ctx) {
  if (await tryHandleBetTableCommand(ctx, "baucua")) return;
  const rawChoice = (ctx.args[0] || "").toLowerCase();
  const picked = BAUCUA_MAP[rawChoice];
  if (!picked) return ctx.fail(`Dùng:\n• Mở sòng nhóm: ${ctx.prefix}baucua\n• Chơi nhanh solo: ${ctx.prefix}baucua <bau|cua|tom|ca|ga|nai> <số tiền>`);
  const { bet } = await resolveBet(ctx, ctx.args[1], 1000, "Bầu Cua Tôm Cá");
  const rolls = [0, 1, 2].map(() => BAUCUA_MAP[BAUCUA_LIST[Math.floor(Math.random() * 6)]]);
  const hits = rolls.filter((r) => r.key === picked.key).length;
  const delta = hits > 0 ? bet * hits : -bet;
  const next = await changeCoins(ctx.uid, delta, { win: hits > 0, loss: hits === 0, xp: hits ? 20 * hits : 5, name: ctx.name });
  const caption = [
    `🎲 BẦU CUA TÔM CÁ`,
    `• Lắc ra: ${rolls.map((r) => `${r.icon} ${r.name}`).join(" | ")}`,
    `• Bạn đặt: ${picked.icon} ${picked.name} (${fmtCoins(bet)})`,
    `• ${hits > 0 ? `🎉 Trúng ${hits} mặt! +${fmtCoins(delta)}` : `😢 Không trúng! -${fmtCoins(bet)}`}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");

  await sendBauCuaVideo(
    ctx,
    { rolls, pickedKey: picked.key, pickedName: picked.name, hits, delta, balance: next.coins },
    caption,
    () => renderBauCuaCard({ rolls, pickedKey: picked.key, pickedName: picked.name, hits, delta, balance: next.coins }),
  );
}

/** !chanle [tao | <chan|le> <cược> | thamgia | mo | huy] [BẮT BUỘC ĐĂNG KÝ] */
export async function chanLeCommand(ctx) {
  if (await tryHandleBetTableCommand(ctx, "chanle")) return;
  const c = (ctx.args[0] || "").toLowerCase();
  const isChan = ["chan", "chẵn", "c"].includes(c);
  const isLe = ["le", "lẻ", "l"].includes(c);
  if (!isChan && !isLe) return ctx.fail(`Dùng:\n• Mở sòng nhóm: ${ctx.prefix}chanle\n• Chơi nhanh solo: ${ctx.prefix}chanle <chan|le> <số tiền>`);
  const { bet } = await resolveBet(ctx, ctx.args[1], 1000, "Chẵn Lẻ");
  const num = Math.floor(Math.random() * 100);
  const even = num % 2 === 0;
  const won = (isChan && even) || (isLe && !even);
  const jackpot = won && (num === 0 || num === 99);
  const delta = won ? (jackpot ? bet * 2 : bet) : -bet;
  const next = await changeCoins(ctx.uid, delta, { win: won, loss: !won, xp: won ? (jackpot ? 50 : 15) : 5, name: ctx.name });
  const choiceLabel = isChan ? "CHẴN" : "LẺ";
  const caption = [
    `🎯 CHẴN LẺ`,
    `• Số quay ra: ${String(num).padStart(2, "0")} (${even ? "CHẴN" : "LẺ"})${jackpot ? " 🔥 JACKPOT x2!" : ""}`,
    `• ${won ? `🎉 THẮNG +${fmtCoins(delta)}` : `😢 THUA -${fmtCoins(bet)}`}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");

  await sendChanLeVideo(
    ctx,
    { num, even, choiceLabel, won, jackpot, delta, balance: next.coins },
    caption,
    () => renderChanLeCard({ num, even, choiceLabel, won, jackpot, delta, balance: next.coins }),
  );
}

/** !keobuabao <keo|bua|bao> [MINI-GAME KHÔNG CẦN ĐĂNG KÝ — chơi miễn phí, có tài khoản vẫn cộng thưởng!] */
export async function rpsCommand(ctx) {
  const map = { keo: "Kéo", kéo: "Kéo", bua: "Búa", búa: "Búa", bao: "Bao" };
  const icons = { Kéo: "✌️", Búa: "✊", Bao: "✋" };
  const userPick = map[(ctx.args[0] || "").toLowerCase()];
  if (!userPick) return ctx.fail(`Dùng: ${ctx.prefix}keobuabao <keo|bua|bao> (Mini-game miễn phí không cần đăng ký!)`);
  const botPick = ["Kéo", "Búa", "Bao"][Math.floor(Math.random() * 3)];
  let result = "HÒA";
  if (
    (userPick === "Kéo" && botPick === "Bao") ||
    (userPick === "Búa" && botPick === "Kéo") ||
    (userPick === "Bao" && botPick === "Búa")
  ) {
    result = "THẮNG";
  } else if (userPick !== botPick) {
    result = "THUA";
  }

  let rewardNote = result === "THẮNG" ? "Chúc mừng bạn đã thắng Bot!" : result === "HÒA" ? "Bất phân thắng bại!" : "Thử lại ván mới nhé!";
  const lastReward = rpsRewardAt.get(ctx.uid) || 0;
  const onCooldown = Date.now() - lastReward < RPS_REWARD_COOLDOWN_MS;
  if (result === "THẮNG" && onCooldown) {
    rewardNote = `Thắng rồi! (Chờ ${Math.ceil((RPS_REWARD_COOLDOWN_MS - (Date.now() - lastReward)) / 1000)}s nữa để nhận thưởng tiếp)`;
  } else if (result === "THẮNG") {
    rpsRewardAt.set(ctx.uid, Date.now());
    if (rpsRewardAt.size > 5000) rpsRewardAt.clear();
    const bonus = await rewardIfRegistered(ctx.uid, 1200, { win: true, xp: 15, name: ctx.name });
    rewardNote = bonus.registered
      ? `Thưởng tài khoản game: +${fmtCoins(bonus.reward)} (Số dư: ${fmtCoins(bonus.coins)})`
      : `Thắng rồi! Gõ ${ctx.prefix}dangky để tích lũy tiền VNĐ & đua top!`;
  }

  const caption = [
    `✊✌️✋ KÉO BÚA BAO (Mini-Game Tự Do)`,
    `• Bạn: ${icons[userPick]} ${userPick}  vs  Bot: ${icons[botPick]} ${botPick}`,
    `• Kết quả: ${result}`,
    `• ${rewardNote}`,
  ].join("\n");

  await sendRpsVideo(
    ctx,
    { userName: ctx.name || "Bạn", userPick, botPick, result, rewardNote },
    caption,
    () => renderRpsCard({ userName: ctx.name || "Bạn", userPick, botPick, result, rewardNote }),
  );
}

/** !daptrung [1|2|3] [cược] [BẮT BUỘC ĐĂNG KÝ] */
export async function eggSmashCommand(ctx) {
  const egg = Math.min(3, Math.max(1, parseInt(ctx.args[0], 10) || Math.floor(Math.random() * 3) + 1));
  const { bet } = await resolveBet(ctx, ctx.args[1], 1000, "Đập Trứng May Mắn");
  const pool = [0, 0, 0.5, 1.5, 2, 3, 5];
  const eggs = [0, 1, 2].map(() => pool[Math.floor(Math.random() * pool.length)]);
  const chosenIdx = egg - 1;
  const mult = eggs[chosenIdx];
  const payout = Math.floor(bet * mult);
  const delta = payout - bet;
  const next = await changeCoins(ctx.uid, delta, { win: delta > 0, loss: delta < 0, xp: mult >= 3 ? 30 : 10, name: ctx.name });
  const caption = [
    `🥚 ĐẬP TRỨNG MAY MẮN (Quả #${egg})`,
    `• Mở ra hệ số: x${mult}${mult === 5 ? " 🔥 TRỨNG VÀNG!" : mult === 0 ? " 💥 TRỨNG THỐI!" : ""}`,
    `• 3 quả trứng: ${eggs.map((m, i) => `#${i + 1}(x${m})`).join(" | ")}`,
    `• Biến động: ${delta >= 0 ? `+${fmtCoins(delta)}` : `-${fmtCoins(-delta)}`}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");

  await sendEggSmashVideo(ctx, {
    eggs,
    chosenIdx,
    mult,
    delta,
    balance: next.coins,
    caption,
    fallbackRenderFn: () => renderEggSmashCard({ eggs, chosenIdx, mult, delta, balance: next.coins }),
  });
}

/** !vietlott655 <6 số 1-55 | random> [cược] [BẮT BUỘC ĐĂNG KÝ] */
export async function vietlottCommand(ctx) {
  const p = ctx.prefix;
  if (!ctx.args.length) {
    return ctx.fail(`Dùng: ${p}vietlott655 <random | 6 số từ 1-55> [cược]\nVí dụ: ${p}vietlott655 random 5000`);
  }
  let picks = [], betArg;
  if (["random", "rd"].includes(ctx.args[0].toLowerCase())) {
    picks = shuffled(Array.from({ length: 55 }, (_, i) => i + 1)).slice(0, 6).sort((a, b) => a - b);
    betArg = ctx.args[1];
  } else {
    picks = [...new Set(ctx.args.slice(0, 6).map((n) => parseInt(n, 10)).filter((n) => n >= 1 && n <= 55))].sort((a, b) => a - b);
    if (picks.length !== 6) return ctx.fail("Phải chọn đúng 6 số khác nhau từ 1 đến 55 (hoặc gõ random).");
    betArg = ctx.args[6];
  }
  const { bet } = await resolveBet(ctx, betArg, 2000, "Vietlott 6/55");
  const drawPool = shuffled(Array.from({ length: 55 }, (_, i) => i + 1));
  const draw = drawPool.slice(0, 6).sort((a, b) => a - b);
  const bonus = drawPool[6];
  const matched = picks.filter((n) => draw.includes(n)).length;
  const hitBonus = picks.includes(bonus);
  let mult = 0, prize = "Không trúng";
  if (matched === 6) { mult = 1000; prize = "JACKPOT 1 (x1000)"; }
  else if (matched === 5 && hitBonus) { mult = 200; prize = "JACKPOT 2 (x200)"; }
  else if (matched === 5) { mult = 50; prize = "Giải Nhất (x50)"; }
  else if (matched === 4) { mult = 10; prize = "Giải Nhì (x10)"; }
  else if (matched === 3) { mult = 3; prize = "Giải Ba (x3)"; }
  else if (matched === 2) { mult = 1; prize = "Hoàn vé (x1)"; }
  const delta = bet * mult - bet;
  const next = await changeCoins(ctx.uid, delta, { win: delta > 0, loss: delta < 0, xp: 15, name: ctx.name });
  const fmt = (a) => a.map((n) => String(n).padStart(2, "0")).join(" - ");
  const caption = [
    `🎟️ VIETLOTT POWER 6/55`,
    `• Vé của bạn: ${fmt(picks)}`,
    `• Kết quả quay: ${fmt(draw)} | Số đặc biệt: ${String(bonus).padStart(2, "0")}`,
    `• Trùng: ${matched} số${hitBonus ? " (+ số đặc biệt)" : ""} → ${prize}`,
    `• Biến động: ${delta >= 0 ? `+${fmtCoins(delta)}` : `-${fmtCoins(-delta)}`} | Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");

  await sendVietlottVideo(
    ctx,
    { picks, draw, bonus, matched, hitBonus, prize, delta, balance: next.coins },
    caption,
    () => renderVietlottCard({ picks, draw, bonus, matched, hitBonus, prize, delta, balance: next.coins }),
  );
}

// --- Stateful Card Games (Cao Thấp & Xì Dách — support direct replies!) ---
const caoThapSessions = new Map();
const xiDachSessions = new Map();

setInterval(() => {
  const cutoff = Date.now() - 10 * 60_000;
  for (const [k, v] of caoThapSessions) if (v.ts < cutoff) caoThapSessions.delete(k);
  for (const [k, v] of xiDachSessions) if (v.ts < cutoff) xiDachSessions.delete(k);
}, 5 * 60_000).unref();

async function processCaoThapAction(ctx, arg) {
  const s = caoThapSessions.get(ctx.uid);
  if (!s) return false;
  if (["dung", "dừng", "stop"].includes(arg)) {
    caoThapSessions.delete(ctx.uid);
    const payout = Math.floor(s.bet * s.mult);
    const next = await changeCoins(ctx.uid, payout, { win: payout > s.bet, xp: 20, name: ctx.name });
    const caption = `🃏 CAO THẤP — CHỐT LỜI!\n• Chuỗi thắng: ${s.streak} | Hệ số: x${s.mult.toFixed(2)}\n• Nhận về: +${fmtCoins(payout)}\n• Số dư: ${fmtCoins(next.coins)}`;
    await sendCardShowdownVideo(
      ctx,
      { mode: "caothap", card: s.card, streak: s.streak, mult: s.mult, bet: s.bet, statusText: "CHỐT LỜI THÀNH CÔNG!", statusColor: "#2ecc71", balance: next.coins },
      caption,
      () => renderCaoThapCard({ card: s.card, streak: s.streak, mult: s.mult, bet: s.bet, statusText: "CHỐT LỜI THÀNH CÔNG!", statusColor: "#2ecc71", balance: next.coins }),
    );
    return true;
  }
  if (!["cao", "thap", "thấp"].includes(arg)) return false;
  const prevCard = s.card;
  const nextCard = newDeck()[0];
  const guessHigh = arg === "cao";
  const tie = nextCard.pokerRank === prevCard.pokerRank;
  const won = tie || (guessHigh ? nextCard.pokerRank > prevCard.pokerRank : nextCard.pokerRank < prevCard.pokerRank);
  if (!won) {
    caoThapSessions.delete(ctx.uid);
    const next = await changeCoins(ctx.uid, 0, { loss: true, xp: 5, name: ctx.name });
    const caption = `🃏 CAO THẤP — THUA!\n• Lá trước: ${fmtCard(prevCard)} → Lá mới: ${fmtCard(nextCard)}\n• Mất cược ${fmtCoins(s.bet)} | Số dư: ${fmtCoins(next.coins)}`;
    await sendCardShowdownVideo(
      ctx,
      { mode: "caothap", prevCard, card: nextCard, streak: s.streak, mult: 0, bet: s.bet, statusText: "ĐOÁN SAI — THUA!", statusColor: "#ff5c6c", balance: next.coins },
      caption,
      () => renderCaoThapCard({ prevCard, card: nextCard, streak: s.streak, mult: 0, bet: s.bet, statusText: "ĐOÁN SAI — THUA!", statusColor: "#ff5c6c", balance: next.coins }),
    );
    return true;
  }
  s.card = nextCard;
  if (!tie) {
    s.streak += 1;
    s.mult = Number((s.mult * 1.45).toFixed(2));
  }
  s.ts = Date.now();
  const caption = [
    `🃏 CAO THẤP — ${tie ? "HÒA LÁ!" : "ĐÚNG RỒI!"}`,
    `• ${fmtCard(prevCard)} → ${fmtCard(s.card)} | Chuỗi: ${s.streak} | Thưởng: ${fmtCoins(Math.floor(s.bet * s.mult))} (x${s.mult})`,
    `👉 Nhắn trực tiếp: cao | thap | dung`,
  ].join("\n");
  await sendCardShowdownVideo(
    ctx,
    { mode: "caothap", prevCard, card: s.card, streak: s.streak, mult: s.mult, bet: s.bet, statusText: tie ? "HÒA LÁ!" : "CHÍNH XÁC!", statusColor: "#2ecc71", balance: null },
    caption,
    () => renderCaoThapCard({ prevCard, card: s.card, streak: s.streak, mult: s.mult, bet: s.bet, statusText: tie ? "HÒA LÁ!" : "CHÍNH XÁC!", statusColor: "#2ecc71" }),
  );
  return true;
}

/** !caothap <cược> | cao|thap|dung [BẮT BUỘC ĐĂNG KÝ] */
export async function caoThapCommand(ctx) {
  const arg = (ctx.args[0] || "").toLowerCase();
  const s = caoThapSessions.get(ctx.uid);
  if (s && (await processCaoThapAction(ctx, arg))) return;
  if (s) return ctx.fail(`Bạn đang có ván Cao Thấp (lá ${fmtCard(s.card)}). Nhắn trực tiếp: cao | thap | dung.`);
  const { bet } = await resolveBet(ctx, ctx.args[0], 1000, "Bài Cao Thấp");
  await changeCoins(ctx.uid, -bet, { name: ctx.name });
  const card = newDeck()[0];
  caoThapSessions.set(ctx.uid, { card, bet, streak: 0, mult: 1.0, ts: Date.now() });
  const caption = [
    `🃏 BẮT ĐẦU CAO THẤP (Cược ${fmtCoins(bet)})`,
    `• Lá bài mở đầu: ${fmtCard(card)}`,
    `👉 Nhắn trực tiếp: cao | thap | dung`,
  ].join("\n");
  await sendGameCanvas(
    ctx,
    () => renderCaoThapCard({ card, streak: 0, mult: 1.0, bet, statusText: "CHỌN CAO HAY THẤP?", statusColor: "#fde08d" }),
    caption,
  );
}

function baccaratScore(cards) {
  return cards.reduce((s, c) => s + (c.value >= 10 ? 0 : c.value), 0) % 10;
}

/** !baccarat [tao | <player|banker|tie> <cược> | thamgia | mo | huy] [BẮT BUỘC ĐĂNG KÝ] */
export async function baccaratCommand(ctx) {
  if (await tryHandleBetTableCommand(ctx, "baccarat")) return;
  const side = (ctx.args[0] || "").toLowerCase();
  const choice = ["player", "p", "con"].includes(side) ? "player"
    : ["banker", "b", "cai", "cái"].includes(side) ? "banker"
    : ["tie", "t", "hoa", "hòa"].includes(side) ? "tie" : "";
  if (!choice) return ctx.fail(`Dùng:\n• Mở sòng nhóm: ${ctx.prefix}baccarat\n• Chơi nhanh solo: ${ctx.prefix}baccarat <player|banker|tie> <số tiền>`);
  const { bet } = await resolveBet(ctx, ctx.args[1], 1000, "Baccarat");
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
  let delta = -bet;
  if (choice === winner) delta = winner === "tie" ? bet * 8 : winner === "banker" ? Math.floor(bet * 0.95) : bet;
  else if (winner === "tie") delta = 0;
  const next = await changeCoins(ctx.uid, delta, { win: delta > 0, loss: delta < 0, xp: delta > 0 ? 25 : 5, name: ctx.name });
  const caption = [
    `🎴 BACCARAT`,
    `• Player: ${fmtHand(player)} → ${pScore} điểm`,
    `• Banker: ${fmtHand(banker)} → ${bScore} điểm`,
    `• Kết quả: ${winner.toUpperCase()} | Bạn đặt: ${choice.toUpperCase()}`,
    `• ${delta > 0 ? `🎉 THẮNG +${fmtCoins(delta)}` : delta === 0 ? "🤝 HÒA — Hoàn cược" : `😢 THUA -${fmtCoins(bet)}`}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");

  await sendCardShowdownVideo(
    ctx,
    {
      mode: "baccarat",
      title: "BACCARAT CASINO VIP",
      leftTitle: "PLAYER",
      rightTitle: "BANKER",
      leftCards: player,
      rightCards: banker,
      leftLabel: `${pScore} ĐIỂM`,
      rightLabel: `${bScore} ĐIỂM`,
      leftWin: winner === "player",
      rightWin: winner === "banker",
      delta,
      balance: next.coins,
    },
    caption,
    () => renderBaccaratCard({ playerCards: player, bankerCards: banker, pScore, bScore, winner, choice, delta, balance: next.coins }),
  );
}

function xiDachTotal(cards) {
  let sum = 0, aces = 0;
  for (const c of cards) {
    if (c.rank === "A") { aces++; sum += 11; }
    else if (["10", "J", "Q", "K"].includes(c.rank)) sum += 10;
    else sum += c.value;
  }
  while (sum > 21 && aces > 0) { sum -= 10; aces--; }
  return sum;
}

async function settleXiDach(ctx, session) {
  xiDachSessions.delete(ctx.uid);
  const pTotal = xiDachTotal(session.player);
  while (xiDachTotal(session.dealer) < 16 && session.dealer.length < 5) session.dealer.push(session.deck.pop());
  const dTotal = xiDachTotal(session.dealer);
  const pNguLinh = session.player.length === 5 && pTotal <= 21;
  const dNguLinh = session.dealer.length === 5 && dTotal <= 21;
  let mult = 0, verdict = "HÒA";
  if (pTotal > 21 && dTotal > 21) { mult = 1; verdict = "CẢ HAI QUẮC — HÒA"; }
  else if (pTotal > 21) { mult = 0; verdict = "BẠN QUẮC — THUA"; }
  else if (dTotal > 21) { mult = 2; verdict = "NHÀ CÁI QUẮC — THẮNG"; }
  else if (pNguLinh && !dNguLinh) { mult = 3; verdict = "NGŨ LINH — THẮNG x2"; }
  else if (dNguLinh && !pNguLinh) { mult = 0; verdict = "NHÀ CÁI NGŨ LINH — THUA"; }
  else if (pTotal > dTotal) { mult = 2; verdict = "CHIẾN THẮNG"; }
  else if (pTotal < dTotal) { mult = 0; verdict = "THUA CƯỢC"; }
  else { mult = 1; verdict = "HÒA CƯỢC"; }
  const payout = session.bet * mult;
  const delta = payout - session.bet;
  const next = await changeCoins(ctx.uid, payout, { win: mult > 1, loss: mult === 0, xp: mult > 1 ? 25 : 5, name: ctx.name });
  const caption = [
    `🃏 XÌ DÁCH — KẾT QUẢ`,
    `• Bài bạn: ${fmtHand(session.player)} (${pTotal} điểm)`,
    `• Nhà cái: ${fmtHand(session.dealer)} (${dTotal} điểm)`,
    `• ${verdict} (${delta > 0 ? `+${fmtCoins(delta)}` : delta === 0 ? "Hoàn cược" : `-${fmtCoins(session.bet)}`})`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");
  await sendCardShowdownVideo(
    ctx,
    { mode: "xidach", playerCards: session.player, dealerCards: session.dealer, pTotal, dTotal, verdict, bet: session.bet, delta, balance: next.coins },
    caption,
    () => renderXiDachCard({ playerCards: session.player, dealerCards: session.dealer, pTotal, dTotal, hideDealer: false, verdict, bet: session.bet, delta, balance: next.coins }),
  );
}

async function processXiDachAction(ctx, arg) {
  const s = xiDachSessions.get(ctx.uid);
  if (!s) return false;
  if (["rut", "rút", "hit"].includes(arg)) {
    s.player.push(s.deck.pop());
    s.ts = Date.now();
    const total = xiDachTotal(s.player);
    if (total >= 21 || s.player.length >= 5) { await settleXiDach(ctx, s); return true; }
    const caption = `🃏 XÌ DÁCH\n• Bài bạn: ${fmtHand(s.player)} (${total} điểm)\n👉 Nhắn trực tiếp: rut | dan`;
    await sendGameCanvas(
      ctx,
      () => renderXiDachCard({ playerCards: s.player, dealerCards: s.dealer, pTotal: total, dTotal: 0, hideDealer: true, verdict: `${total} ĐIỂM`, bet: s.bet }),
      caption,
    );
    return true;
  }
  if (["dan", "dằn", "stand"].includes(arg)) {
    if (xiDachTotal(s.player) < 16) { await ctx.fail("Chưa đủ tuổi (tối thiểu 16 điểm) để dằn bài! Nhắn 'rut'."); return true; }
    await settleXiDach(ctx, s);
    return true;
  }
  return false;
}

/** !xidach <cược> | rut|dan [BẮT BUỘC ĐĂNG KÝ] */
export async function xiDachCommand(ctx) {
  const arg = (ctx.args[0] || "").toLowerCase();
  const s = xiDachSessions.get(ctx.uid);
  if (s && (await processXiDachAction(ctx, arg))) return;
  if (s) return ctx.fail(`Bạn đang có ván Xì Dách (${fmtHand(s.player)}). Nhắn trực tiếp: rut | dan.`);
  const { bet } = await resolveBet(ctx, ctx.args[0], 1000, "Xì Dách");
  await changeCoins(ctx.uid, -bet, { name: ctx.name });
  const deck = newDeck();
  const player = [deck.pop(), deck.pop()];
  const dealer = [deck.pop(), deck.pop()];
  const pTotal = xiDachTotal(player);
  const xiBang = player[0].rank === "A" && player[1].rank === "A";
  const xiDach = pTotal === 21;
  if (xiBang || xiDach) {
    const payout = Math.floor(bet * (xiBang ? 3 : 2.5));
    const delta = payout - bet;
    const next = await changeCoins(ctx.uid, payout, { win: true, xp: 40, name: ctx.name });
    const verdict = xiBang ? "XÌ BÀNG! (x2)" : "XÌ DÁCH! (x1.5)";
    const dTotal = xiDachTotal(dealer);
    const caption = `🃏 ${verdict}\n• Bài bạn: ${fmtHand(player)}\n• Thắng ngay +${fmtCoins(delta)} | Số dư: ${fmtCoins(next.coins)}`;
    return sendCardShowdownVideo(
      ctx,
      { mode: "xidach", playerCards: player, dealerCards: dealer, pTotal, dTotal, verdict, bet, delta, balance: next.coins },
      caption,
      () => renderXiDachCard({ playerCards: player, dealerCards: dealer, pTotal, dTotal, hideDealer: false, verdict, bet, delta, balance: next.coins }),
    );
  }
  xiDachSessions.set(ctx.uid, { deck, player, dealer, bet, ts: Date.now() });
  const caption = [
    `🃏 XÌ DÁCH (Cược ${fmtCoins(bet)})`,
    `• Bài bạn: ${fmtHand(player)} (${pTotal} điểm)`,
    `• Nhà cái: ${fmtCard(dealer[0])} 🂠`,
    `👉 Nhắn trực tiếp: rut (rút thêm) | dan (dằn bài)`,
  ].join("\n");
  await sendGameCanvas(
    ctx,
    () => renderXiDachCard({ playerCards: player, dealerCards: dealer, pTotal, dTotal: 0, hideDealer: true, verdict: `${pTotal} ĐIỂM`, bet }),
    caption,
  );
}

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

/** !lieng [phong [cược] | <cược> | thamgia | batdau | huy] [BẮT BUỘC ĐĂNG KÝ] */
export async function liengCommand(ctx) {
  if (await tryHandlePotRoomCommand(ctx, "lieng")) return;
  const { bet } = await resolveBet(ctx, ctx.args[0], 1000, "Liêng 3 Lá");
  const deck = newDeck();
  const pCards = [deck.pop(), deck.pop(), deck.pop()];
  const bCards = [deck.pop(), deck.pop(), deck.pop()];
  const pe = evalThreeCard(pCards, true), be = evalThreeCard(bCards, true);
  const delta = pe.score > be.score ? bet : pe.score < be.score ? -bet : 0;
  const next = await changeCoins(ctx.uid, delta, { win: delta > 0, loss: delta < 0, xp: delta > 0 ? 20 : 5, name: ctx.name });
  const caption = [
    `🃏 LIÊNG 3 LÁ`,
    `• Bài bạn: ${fmtHand(pCards)} (${pe.label})`,
    `• Bài Bot: ${fmtHand(bCards)} (${be.label})`,
    `• ${delta > 0 ? `🎉 THẮNG +${fmtCoins(bet)}` : delta < 0 ? `😢 THUA -${fmtCoins(bet)}` : "🤝 HÒA — Hoàn cược"}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");
  await sendCardShowdownVideo(
    ctx,
    { mode: "threecard", title: "LIÊNG 3 LÁ", leftTitle: "BÀI BẠN", rightTitle: "BÀI BOT", leftCards: pCards, rightCards: bCards, leftLabel: pe.label, rightLabel: be.label, leftWin: delta > 0, rightWin: delta < 0, delta, balance: next.coins },
    caption,
    () => renderThreeCardCard({ title: "LIÊNG 3 LÁ", playerCards: pCards, botCards: bCards, playerLabel: pe.label, botLabel: be.label, delta, balance: next.coins }),
  );
}

/** !baicao [phong [cược] | <cược> | thamgia | batdau | huy] [BẮT BUỘC ĐĂNG KÝ] */
export async function baiCaoCommand(ctx) {
  if (await tryHandlePotRoomCommand(ctx, "baicao")) return;
  const { bet } = await resolveBet(ctx, ctx.args[0], 1000, "Bài Cào 3 Lá");
  const deck = newDeck();
  const pCards = [deck.pop(), deck.pop(), deck.pop()];
  const bCards = [deck.pop(), deck.pop(), deck.pop()];
  const pe = evalThreeCard(pCards, false), be = evalThreeCard(bCards, false);
  const delta = pe.score > be.score ? bet : pe.score < be.score ? -bet : 0;
  const next = await changeCoins(ctx.uid, delta, { win: delta > 0, loss: delta < 0, xp: delta > 0 ? 20 : 5, name: ctx.name });
  const caption = [
    `🃏 BÀI CÀO 3 LÁ`,
    `• Bài bạn: ${fmtHand(pCards)} (${pe.label})`,
    `• Bài Bot: ${fmtHand(bCards)} (${be.label})`,
    `• ${delta > 0 ? `🎉 THẮNG +${fmtCoins(bet)}` : delta < 0 ? `😢 THUA -${fmtCoins(bet)}` : "🤝 HÒA — Hoàn cược"}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");
  await sendCardShowdownVideo(
    ctx,
    { mode: "threecard", title: "BÀI CÀO 3 LÁ", leftTitle: "BÀI BẠN", rightTitle: "BÀI BOT", leftCards: pCards, rightCards: bCards, leftLabel: pe.label, rightLabel: be.label, leftWin: delta > 0, rightWin: delta < 0, delta, balance: next.coins },
    caption,
    () => renderThreeCardCard({ title: "BÀI CÀO 3 LÁ", playerCards: pCards, botCards: bCards, playerLabel: pe.label, botLabel: be.label, delta, balance: next.coins }),
  );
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
  if (flush && straightHigh) return { score: encode(8, [straightHigh]), label: straightHigh === 14 ? "Sảnh Chúa (Royal Flush)" : "Thùng Phá Sảnh" };
  if (groups[0][1] === 4) return { score: encode(7, [groups[0][0], groups[1][0]]), label: "Tứ Quý" };
  if (groups[0][1] === 3 && groups[1][1] === 2) return { score: encode(6, [groups[0][0], groups[1][0]]), label: "Cù Lũ" };
  if (flush) return { score: encode(5, ranks), label: "Thùng (Flush)" };
  if (straightHigh) return { score: encode(4, [straightHigh]), label: "Sảnh (Straight)" };
  if (groups[0][1] === 3) return { score: encode(3, [groups[0][0], ...groups.slice(1).map((g) => g[0])]), label: "Sám Cô" };
  if (groups[0][1] === 2 && groups[1][1] === 2) return { score: encode(2, [groups[0][0], groups[1][0], groups[2][0]]), label: "Thú (2 Đôi)" };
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

/** !poker [phong [cược] | <cược> | thamgia | batdau | huy] [BẮT BUỘC ĐĂNG KÝ] */
export async function pokerCommand(ctx) {
  if (await tryHandlePotRoomCommand(ctx, "poker")) return;
  const { bet } = await resolveBet(ctx, ctx.args[0], 1000, "Texas Hold'em Poker");
  const deck = newDeck();
  const player = [deck.pop(), deck.pop()];
  const dealer = [deck.pop(), deck.pop()];
  const board = [deck.pop(), deck.pop(), deck.pop(), deck.pop(), deck.pop()];
  const pBest = bestOf7([...player, ...board]);
  const dBest = bestOf7([...dealer, ...board]);
  const delta = pBest.score > dBest.score ? bet : pBest.score < dBest.score ? -bet : 0;
  const next = await changeCoins(ctx.uid, delta, { win: delta > 0, loss: delta < 0, xp: delta > 0 ? 30 : 5, name: ctx.name });
  const caption = [
    `♠️ TEXAS HOLD'EM POKER`,
    `• Bàn chung: ${fmtHand(board)}`,
    `• Tay bạn: ${fmtHand(player)} → ${pBest.label}`,
    `• Tay Bot: ${fmtHand(dealer)} → ${dBest.label}`,
    `• ${delta > 0 ? `🎉 THẮNG +${fmtCoins(bet)}` : delta < 0 ? `😢 THUA -${fmtCoins(bet)}` : "🤝 HÒA — Chia pot"}`,
    `• Số dư: ${fmtCoins(next.coins)}`,
  ].join("\n");
  await sendCardShowdownVideo(
    ctx,
    { mode: "poker", board, player, dealer, pLabel: pBest.label, dLabel: dBest.label, delta, balance: next.coins },
    caption,
    () => renderPokerCard({ board, player, dealer, pLabel: pBest.label, dLabel: dBest.label, delta, balance: next.coins }),
  );
}

/** Handles direct prefix-free replies for active Cao Thap / Xi Dach sessions. */
export async function handleActiveCasinoGame(ctx, raw) {
  const arg = String(raw || "").trim().toLowerCase();
  if (!arg || arg.length > 12) return false;
  if (caoThapSessions.has(ctx.uid) && ["cao", "thap", "thấp", "dung", "dừng", "stop"].includes(arg)) {
    return processCaoThapAction(ctx, arg);
  }
  if (xiDachSessions.has(ctx.uid) && ["rut", "rút", "hit", "dan", "dằn", "stand"].includes(arg)) {
    return processXiDachAction(ctx, arg);
  }
  return false;
}
