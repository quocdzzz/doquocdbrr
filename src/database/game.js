import { db, getSetting, setSetting, transaction } from "./db.js";
import { formatShortMoney } from "../utils/money.js";

export const START_COINS = 50_000;
export const DAILY_COINS = 25_000;
export const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function fmtCoins(n) {
  return `${formatShortMoney(n)} VNĐ`;
}

export function getPlayerRank(level = 1, totalCoins = 0) {
  const lv = Number(level || 1);
  const total = Number(totalCoins || 0);
  if (total >= 10_000_000 || lv >= 30) return { title: "Thần Bài Huyền Thoại", color: "#fbbf24" };
  if (total >= 2_000_000 || lv >= 20) return { title: "Tỷ Phú VNĐ", color: "#f59e0b" };
  if (total >= 500_000 || lv >= 12) return { title: "Đại Gia Sòng Bạc", color: "#a78bfa" };
  if (total >= 150_000 || lv >= 6) return { title: "Cao Thủ Minigame", color: "#38bdf8" };
  if (lv >= 3) return { title: "Chiến Binh Tập Sự", color: "#34d399" };
  return { title: "Tân Thủ Khởi Nghiệp", color: "#cbd5e1" };
}

export function createNotRegisteredError(prefix = "!", gameLabel = "trò chơi này") {
  const err = new Error(
    `🔐 ${gameLabel} thuộc nhóm GAME BẮT BUỘC ĐĂNG KÝ!\n• Gõ ${prefix}dangky để đăng ký tài khoản game miễn phí và nhận ngay ${fmtCoins(START_COINS)} khởi nghiệp.\n• Hoặc chơi ngay nhóm Mini-Game không cần đăng ký: ${prefix}help minigame`,
  );
  err.code = "NOT_REGISTERED";
  return err;
}

/** Parses human money strings like "50k", "1.5m", "2b", "500000" (min >= 0). */
export function parseMoneyAmount(raw, minVal = 1) {
  let s = String(raw || "").trim().toLowerCase().replace(/[_\s]/g, "").replace(/(vnđ|vnd|đ|d)$/i, "");
  if (!s) return null;
  if (/[kmb]$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/[.,]/g, "");
  const m = /^(\d+(?:\.\d+)?)(k|m|b)?$/.exec(s);
  if (!m) return null;
  const mult = m[2] === "k" ? 1_000 : m[2] === "m" ? 1_000_000 : m[2] === "b" ? 1_000_000_000 : 1;
  const val = Math.floor(Number(m[1]) * mult);
  if (!Number.isSafeInteger(val) || val < minVal) return null;
  return val;
}

export function parseBet(raw, currentCoins, minBet = 100) {
  let s = String(raw || "").trim().toLowerCase().replace(/[_\s]/g, "");
  if (!s) return null;
  if (["all", "allin", "tat", "het"].includes(s)) return Math.max(0, Math.trunc(currentCoins));
  if (["half", "nua"].includes(s)) return Math.max(0, Math.floor(currentCoins / 2));
  if (/[kmb]$/.test(s)) s = s.replace(",", ".");
  else s = s.replace(/[.,]/g, "");
  const m = /^(\d+(?:\.\d+)?)(k|m|b)?$/.exec(s);
  if (!m) return null;
  const mult = m[2] === "k" ? 1_000 : m[2] === "m" ? 1_000_000 : m[2] === "b" ? 1_000_000_000 : 1;
  const val = Math.floor(Number(m[1]) * mult);
  if (!Number.isSafeInteger(val) || val < minBet) return null;
  return val;
}

export async function getPlayer(uid) {
  const [rows] = await db().query("SELECT * FROM game_players WHERE uid = ?", [String(uid)]);
  if (!rows.length) return null;
  const r = rows[0];
  return {
    ...r,
    coins: Number(r.coins),
    bank: Number(r.bank),
    xp: Number(r.xp),
    level: Number(r.level),
    wins: Number(r.wins),
    losses: Number(r.losses),
    daily_at: Number(r.daily_at),
    farm: r.farm_json ? JSON.parse(r.farm_json) : null,
    fish: r.fish_json ? JSON.parse(r.fish_json) : null,
    warrior: r.warrior_json ? JSON.parse(r.warrior_json) : null,
  };
}

export async function registerPlayer(uid, name = "") {
  uid = String(uid);
  const existing = await getPlayer(uid);
  if (existing) return { created: false, player: existing };
  const now = Date.now();
  await db().query(
    `INSERT IGNORE INTO game_players (uid, name, coins, bank, xp, level, wins, losses, daily_at, created_at, updated_at)
     VALUES (?, ?, ?, 0, 0, 1, 0, 0, 0, ?, ?)`,
    [uid, String(name).slice(0, 100), START_COINS, now, now],
  );
  return { created: true, player: await getPlayer(uid) };
}

export async function ensurePlayer(uid, name = "") {
  const res = await registerPlayer(uid, name);
  if (name && res.player && res.player.name !== name) {
    await db().query("UPDATE game_players SET name = ?, updated_at = ? WHERE uid = ?", [String(name).slice(0, 100), Date.now(), String(uid)]).catch(() => {});
    res.player.name = name;
  }
  return res.player;
}

/**
 * Strictly requires an existing registered game account (!dangky).
 * Throws NOT_REGISTERED if the user has not registered yet.
 */
export async function requireRegisteredPlayer(uid, name = "", prefix = "!", gameLabel = "Trò chơi này") {
  uid = String(uid);
  const player = await getPlayer(uid);
  if (!player) throw createNotRegisteredError(prefix, gameLabel);
  if (name && player.name !== name) {
    await db().query("UPDATE game_players SET name = ?, updated_at = ? WHERE uid = ?", [String(name).slice(0, 100), Date.now(), uid]).catch(() => {});
    player.name = name;
  }
  return player;
}

/**
 * Optional reward for free mini-games (no registration required):
 * - If the player already registered (!dangky), credits virtual coins & XP.
 * - If not registered (or DB unavailable), silently returns { registered: false } so mini-games never block.
 */
export async function rewardIfRegistered(uid, delta, { win = false, loss = false, xp = 0, name = "" } = {}) {
  try {
    const existing = await getPlayer(uid);
    if (!existing) return { registered: false, reward: 0, coins: 0, level: 0 };
    const next = await changeCoins(uid, delta, { win, loss, xp, name });
    return { registered: true, reward: Math.trunc(Number(delta || 0)), coins: next.coins, level: next.level };
  } catch {
    return { registered: false, reward: 0, coins: 0, level: 0 };
  }
}

/**
 * Adjusts virtual game coins atomically. Never touches real money `wallets`.
 * @param {string} uid
 * @param {number} delta positive to credit, negative to debit
 * @param {{ win?: boolean, loss?: boolean, xp?: number, name?: string }} opts
 */
export async function changeCoins(uid, delta, { win = false, loss = false, xp = 0, name = "" } = {}) {
  uid = String(uid);
  delta = Math.trunc(Number(delta || 0));
  if (!Number.isSafeInteger(delta)) throw new Error("Số tiền không hợp lệ.");
  await ensurePlayer(uid, name);
  return transaction(async (conn) => {
    const [[row]] = await conn.query("SELECT coins, xp, level, wins, losses FROM game_players WHERE uid = ? FOR UPDATE", [uid]);
    const nextCoins = Number(row.coins) + delta;
    if (nextCoins < 0) throw Object.assign(new Error("Bạn không đủ tiền VNĐ để thực hiện!"), { code: "INSUFFICIENT_COINS", coins: Number(row.coins) });
    const nextXp = Number(row.xp) + Math.max(0, Math.trunc(xp));
    const nextLevel = Math.max(1, Math.floor(Math.sqrt(nextXp / 100)) + 1);
    const nextWins = Number(row.wins) + (win ? 1 : 0);
    const nextLosses = Number(row.losses) + (loss ? 1 : 0);
    await conn.query(
      `UPDATE game_players SET coins = ?, xp = ?, level = ?, wins = ?, losses = ?, updated_at = ?${name ? ", name = ?" : ""} WHERE uid = ?`,
      name ? [nextCoins, nextXp, nextLevel, nextWins, nextLosses, Date.now(), String(name).slice(0, 100), uid]
        : [nextCoins, nextXp, nextLevel, nextWins, nextLosses, Date.now(), uid],
    );
    return { coins: nextCoins, xp: nextXp, level: nextLevel, wins: nextWins, losses: nextLosses };
  });
}

export async function transferCoins(fromUid, toUid, amount, fromName = "", toName = "", prefix = "!") {
  fromUid = String(fromUid);
  toUid = String(toUid);
  amount = Math.trunc(Number(amount || 0));
  if (fromUid === toUid) throw new Error("Không thể tự chuyển tiền cho chính mình.");
  if (!Number.isSafeInteger(amount) || amount < 100) throw new Error("Số tiền chuyển tối thiểu là 100 VNĐ.");
  await requireRegisteredPlayer(fromUid, fromName, prefix, "Chuyển tiền game VNĐ");
  const receiver = await getPlayer(toUid);
  if (!receiver) throw new Error(`Người nhận (UID ${toUid}) chưa đăng ký tài khoản game (${prefix}dangky).`);
  return transaction(async (conn) => {
    const [first, second] = fromUid < toUid ? [fromUid, toUid] : [toUid, fromUid];
    await conn.query("SELECT coins FROM game_players WHERE uid IN (?, ?) ORDER BY uid FOR UPDATE", [first, second]);
    const [[sender]] = await conn.query("SELECT coins FROM game_players WHERE uid = ?", [fromUid]);
    if (Number(sender.coins) < amount) throw new Error(`Không đủ tiền VNĐ (hiện có ${fmtCoins(sender.coins)}).`);
    const now = Date.now();
    await conn.query("UPDATE game_players SET coins = coins - ?, updated_at = ? WHERE uid = ?", [amount, now, fromUid]);
    await conn.query("UPDATE game_players SET coins = coins + ?, updated_at = ? WHERE uid = ?", [amount, now, toUid]);
    return { fromBalance: Number(sender.coins) - amount, toName: receiver.name || toName || toUid };
  });
}

export async function bankTransfer(uid, deltaBank, name = "", prefix = "!") {
  uid = String(uid);
  deltaBank = Math.trunc(Number(deltaBank || 0));
  await requireRegisteredPlayer(uid, name, prefix, "Ngân hàng game");
  return transaction(async (conn) => {
    const [[row]] = await conn.query("SELECT coins, bank FROM game_players WHERE uid = ? FOR UPDATE", [uid]);
    const nextCoins = Number(row.coins) - deltaBank;
    const nextBank = Number(row.bank) + deltaBank;
    if (nextCoins < 0) throw new Error("Không đủ tiền VNĐ trên người để gửi ngân hàng.");
    if (nextBank < 0) throw new Error("Không đủ tiền VNĐ trong ngân hàng để rút.");
    await conn.query("UPDATE game_players SET coins = ?, bank = ?, updated_at = ? WHERE uid = ?", [nextCoins, nextBank, Date.now(), uid]);
    return { coins: nextCoins, bank: nextBank };
  });
}

/**
 * Admin-only buff / deduct / set virtual game VND for a player.
 * Automatically creates the player's game account if not yet registered.
 */
export async function adminBuffCoins(targetUid, amount, { mode = "add", name = "" } = {}) {
  targetUid = String(targetUid);
  amount = Math.trunc(Number(amount || 0));
  if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("Số tiền không hợp lệ.");
  if (mode !== "set" && amount <= 0) throw new Error("Số tiền phải lớn hơn 0 VNĐ.");
  await ensurePlayer(targetUid, name);
  return transaction(async (conn) => {
    const [[row]] = await conn.query("SELECT name, coins, level FROM game_players WHERE uid = ? FOR UPDATE", [targetUid]);
    const before = Number(row.coins);
    let after = before;
    if (mode === "add") after = before + amount;
    else if (mode === "sub") after = Math.max(0, before - amount);
    else if (mode === "set") after = amount;
    else throw new Error("Chế độ buff không hợp lệ.");
    await conn.query(
      `UPDATE game_players SET coins = ?, updated_at = ?${name ? ", name = ?" : ""} WHERE uid = ?`,
      name ? [after, Date.now(), String(name).slice(0, 100), targetUid] : [after, Date.now(), targetUid],
    );
    return { uid: targetUid, name: name || row.name || targetUid, level: Number(row.level), before, after, delta: after - before };
  });
}

/** Admin-only: buff game VND to every registered player. */
export async function adminBuffAllCoins(amount) {
  amount = Math.trunc(Number(amount || 0));
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Số tiền buff phải > 0 VNĐ.");
  const [res] = await db().query("UPDATE game_players SET coins = coins + ?, updated_at = ?", [amount, Date.now()]);
  return { count: Number(res.affectedRows || 0), amount };
}

export async function claimDaily(uid, name = "", prefix = "!") {
  uid = String(uid);
  await requireRegisteredPlayer(uid, name, prefix, "Điểm danh hằng ngày");
  return transaction(async (conn) => {
    const [[row]] = await conn.query("SELECT coins, level, daily_at FROM game_players WHERE uid = ? FOR UPDATE", [uid]);
    const now = Date.now();
    const elapsed = now - Number(row.daily_at || 0);
    if (elapsed < DAILY_COOLDOWN_MS) {
      return { ok: false, waitMs: DAILY_COOLDOWN_MS - elapsed };
    }
    const reward = DAILY_COINS + (Number(row.level) - 1) * 2_000;
    const nextCoins = Number(row.coins) + reward;
    await conn.query("UPDATE game_players SET coins = ?, daily_at = ?, xp = xp + 50, updated_at = ? WHERE uid = ?", [nextCoins, now, now, uid]);
    return { ok: true, reward, coins: nextCoins, level: Number(row.level) };
  });
}

export async function saveGameField(uid, field, value) {
  if (!["farm_json", "fish_json", "warrior_json"].includes(field)) throw new Error("Invalid field");
  await db().query(`UPDATE game_players SET ${field} = ?, updated_at = ? WHERE uid = ?`, [JSON.stringify(value), Date.now(), String(uid)]);
}

export async function topGamePlayers(limit = 10) {
  const [rows] = await db().query(
    "SELECT uid, name, coins, bank, (coins + bank) AS total, level, wins, losses FROM game_players ORDER BY total DESC LIMIT ?",
    [limit],
  );
  return rows.map((r) => ({
    ...r,
    coins: Number(r.coins),
    bank: Number(r.bank),
    total: Number(r.total),
    level: Number(r.level),
    wins: Number(r.wins),
    losses: Number(r.losses || 0),
  }));
}

export async function deleteGamePlayers(uids = []) {
  const list = [...new Set(uids.map((u) => String(u || "").trim()).filter(Boolean))];
  if (!list.length) return 0;
  const ph = list.map(() => "?").join(",");
  await db().query(`DELETE FROM game_loans WHERE uid IN (${ph})`, list).catch(() => {});
  const [res] = await db().query(`DELETE FROM game_players WHERE uid IN (${ph})`, list);
  return Number(res.affectedRows || 0);
}

export async function resetGameData(uids = null) {
  const now = Date.now();
  if (Array.isArray(uids) && uids.length) {
    const list = [...new Set(uids.map((u) => String(u || "").trim()).filter(Boolean))];
    if (!list.length) return 0;
    const ph = list.map(() => "?").join(",");
    await db().query(`DELETE FROM game_loans WHERE uid IN (${ph})`, list).catch(() => {});
    const [res] = await db().query(
      `UPDATE game_players
       SET coins = ?, bank = 0, xp = 0, level = 1, wins = 0, losses = 0, daily_at = 0,
           farm_json = NULL, fish_json = NULL, warrior_json = NULL, updated_at = ?
       WHERE uid IN (${ph})`,
      [START_COINS, now, ...list],
    );
    return Number(res.affectedRows || 0);
  }
  await db().query("DELETE FROM game_loans").catch(() => {});
  const [res] = await db().query(
    `UPDATE game_players
     SET coins = ?, bank = 0, xp = 0, level = 1, wins = 0, losses = 0, daily_at = 0,
         farm_json = NULL, fish_json = NULL, warrior_json = NULL, updated_at = ?`,
    [START_COINS, now],
  );
  return Number(res.affectedRows || 0);
}

export async function createGiftcode(code, reward, maxUses = 50, createdBy = "") {
  code = String(code || "").trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new Error("Mã giftcode chỉ gồm chữ, số, _, - (3-30 ký tự).");
  reward = Math.trunc(Number(reward));
  maxUses = Math.max(1, Math.trunc(Number(maxUses) || 1));
  if (!Number.isSafeInteger(reward) || reward <= 0) throw new Error("Số tiền thưởng phải > 0 VNĐ.");
  await db().query(
    `INSERT INTO game_giftcodes (code, reward, max_uses, used_count, expires_at, created_by, created_at)
     VALUES (?, ?, ?, 0, 0, ?, ?) ON DUPLICATE KEY UPDATE reward = VALUES(reward), max_uses = VALUES(max_uses)`,
    [code, reward, maxUses, String(createdBy), Date.now()],
  );
  return { code, reward, maxUses };
}

export async function listGiftcodes() {
  const [rows] = await db().query("SELECT * FROM game_giftcodes ORDER BY created_at DESC LIMIT 30");
  return rows.map((r) => ({ ...r, reward: Number(r.reward), max_uses: Number(r.max_uses), used_count: Number(r.used_count) }));
}

export async function deleteGiftcode(code) {
  const [res] = await db().query("DELETE FROM game_giftcodes WHERE code = ?", [String(code || "").trim().toUpperCase()]);
  return res.affectedRows > 0;
}

export async function redeemGiftcode(uid, code, name = "", prefix = "!") {
  uid = String(uid);
  code = String(code || "").trim().toUpperCase();
  await requireRegisteredPlayer(uid, name, prefix, "Nhập Giftcode");
  return transaction(async (conn) => {
    const [codes] = await conn.query("SELECT * FROM game_giftcodes WHERE code = ? FOR UPDATE", [code]);
    if (!codes.length) throw new Error("Mã giftcode không tồn tại.");
    const gc = codes[0];
    if (Number(gc.expires_at) > 0 && Date.now() > Number(gc.expires_at)) throw new Error("Mã giftcode đã hết hạn.");
    if (Number(gc.used_count) >= Number(gc.max_uses)) throw new Error("Mã giftcode đã hết lượt sử dụng.");
    const [claimed] = await conn.query("SELECT 1 FROM game_giftcode_claims WHERE code = ? AND uid = ?", [code, uid]);
    if (claimed.length) throw new Error("Bạn đã nhận mã giftcode này rồi.");
    const now = Date.now();
    await conn.query("INSERT INTO game_giftcode_claims (code, uid, claimed_at) VALUES (?, ?, ?)", [code, uid, now]);
    await conn.query("UPDATE game_giftcodes SET used_count = used_count + 1 WHERE code = ?", [code]);
    const reward = Number(gc.reward);
    await conn.query("UPDATE game_players SET coins = coins + ?, updated_at = ? WHERE uid = ?", [reward, now, uid]);
    const [[player]] = await conn.query("SELECT coins FROM game_players WHERE uid = ?", [uid]);
    return { code, reward, coins: Number(player.coins) };
  });
}

// --- Group chat activity tracker for !topchat ---
export async function recordGroupMessage(threadId, uid, name = "") {
  if (!threadId || !uid) return;
  await db().query(
    `INSERT INTO chat_stats (thread_id, uid, name, msg_count, updated_at)
     VALUES (?, ?, ?, 1, ?)
     ON DUPLICATE KEY UPDATE msg_count = msg_count + 1, name = IF(VALUES(name) != '', VALUES(name), name), updated_at = VALUES(updated_at)`,
    [String(threadId), String(uid), String(name || "").slice(0, 100), Date.now()],
  );
}

export async function getTopChat(threadId, limit = 15) {
  const [rows] = await db().query(
    "SELECT uid, name, msg_count FROM chat_stats WHERE thread_id = ? ORDER BY msg_count DESC LIMIT ?",
    [String(threadId), limit],
  );
  return rows.map((r) => ({ uid: r.uid, name: r.name, count: Number(r.msg_count) }));
}

// --- Game VND Loan system (10.000 VNĐ / 1 tiếng, hạn trả 2 tiếng) ---
export const LOAN_INTEREST_PER_HOUR = 10_000;
export const LOAN_TERM_MS = 2 * 3_600_000;
export const MAX_SYSTEM_LOAN = 5_000_000;
const LOANS_KEY = "game_loans";

export function calcLoanInterest(loan, now = Date.now()) {
  const elapsedMs = Math.max(0, now - Number(loan.createdAt || now));
  const hours = Math.max(1, Math.ceil(elapsedMs / 3_600_000));
  const interest = hours * LOAN_INTEREST_PER_HOUR;
  const principal = Math.trunc(Number(loan.principal || 0));
  const dueAt = Number(loan.dueAt || (Number(loan.createdAt || now) + LOAN_TERM_MS));
  const overdue = now >= dueAt;
  return { hours, interest, principal, total: principal + interest, dueAt, overdue };
}

export async function getPlayerLoans(uid) {
  uid = String(uid);
  const all = await getSetting(LOANS_KEY, []);
  const list = Array.isArray(all) ? all : [];
  return {
    borrowed: list.filter((l) => String(l.borrowerUid) === uid),
    lent: list.filter((l) => String(l.lenderUid) === uid),
  };
}

export async function createGameLoan({ borrowerUid, borrowerName = "", lenderUid = "SYSTEM", lenderName = "Ngân hàng Bot", amount, prefix = "!" }) {
  borrowerUid = String(borrowerUid);
  lenderUid = String(lenderUid);
  amount = Math.trunc(Number(amount || 0));
  if (!Number.isSafeInteger(amount) || amount < 10_000) {
    throw new Error("Số tiền vay tối thiểu là 10.000 VNĐ.");
  }
  await requireRegisteredPlayer(borrowerUid, borrowerName, prefix, "Vay tiền game VNĐ");
  if (lenderUid !== "SYSTEM") {
    if (lenderUid === borrowerUid) throw new Error("Không thể tự cho chính mình vay tiền.");
    await requireRegisteredPlayer(lenderUid, lenderName, prefix, "Cho vay tiền game VNĐ");
  } else if (amount > MAX_SYSTEM_LOAN) {
    throw new Error(`Vay từ hệ thống tối đa ${fmtCoins(MAX_SYSTEM_LOAN)} mỗi lần.`);
  }

  const all = await getSetting(LOANS_KEY, []);
  const list = Array.isArray(all) ? [...all] : [];
  if (lenderUid === "SYSTEM" && list.some((l) => String(l.borrowerUid) === borrowerUid && l.lenderUid === "SYSTEM")) {
    throw new Error(`Bạn đang có khoản vay chưa trả. Gõ ${prefix}trano để thanh toán trước khi vay tiếp.`);
  }

  const result = await transaction(async (conn) => {
    const now = Date.now();
    if (lenderUid !== "SYSTEM") {
      const [first, second] = lenderUid < borrowerUid ? [lenderUid, borrowerUid] : [borrowerUid, lenderUid];
      await conn.query("SELECT coins FROM game_players WHERE uid IN (?, ?) ORDER BY uid FOR UPDATE", [first, second]);
      const [[lender]] = await conn.query("SELECT coins FROM game_players WHERE uid = ?", [lenderUid]);
      if (Number(lender.coins) < amount) {
        throw new Error(`Bạn không đủ tiền VNĐ để cho vay (hiện có ${fmtCoins(lender.coins)}).`);
      }
      await conn.query("UPDATE game_players SET coins = coins - ?, updated_at = ? WHERE uid = ?", [amount, now, lenderUid]);
      await conn.query("UPDATE game_players SET coins = coins + ?, updated_at = ? WHERE uid = ?", [amount, now, borrowerUid]);
    } else {
      await conn.query("SELECT coins FROM game_players WHERE uid = ? FOR UPDATE", [borrowerUid]);
      await conn.query("UPDATE game_players SET coins = coins + ?, updated_at = ? WHERE uid = ?", [amount, now, borrowerUid]);
    }
    const [[borrower]] = await conn.query("SELECT name, coins FROM game_players WHERE uid = ?", [borrowerUid]);
    return { borrowerCoins: Number(borrower.coins), borrowerName: borrower.name || borrowerName || borrowerUid };
  });

  const now = Date.now();
  const loan = {
    id: `${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    borrowerUid,
    borrowerName: result.borrowerName,
    lenderUid,
    lenderName,
    principal: amount,
    ratePerHour: LOAN_INTEREST_PER_HOUR,
    createdAt: now,
    dueAt: now + LOAN_TERM_MS,
    remindedAt: 0,
  };
  list.push(loan);
  await setSetting(LOANS_KEY, list);
  return { loan, borrowerCoins: result.borrowerCoins };
}

export async function repayGameLoan(borrowerUid, indexOrId = null, prefix = "!") {
  borrowerUid = String(borrowerUid);
  await requireRegisteredPlayer(borrowerUid, "", prefix, "Trả nợ game VNĐ");
  const all = await getSetting(LOANS_KEY, []);
  const list = Array.isArray(all) ? [...all] : [];
  const mine = list.filter((l) => String(l.borrowerUid) === borrowerUid);
  if (!mine.length) throw new Error("Bạn hiện không có khoản vay nào cần trả.");

  let targetLoan = mine[0];
  if (indexOrId !== null && indexOrId !== undefined && indexOrId !== "") {
    const idx = Number(indexOrId);
    if (Number.isInteger(idx) && idx >= 1 && idx <= mine.length) targetLoan = mine[idx - 1];
    else {
      const byId = mine.find((l) => l.id === String(indexOrId));
      if (!byId) throw new Error(`Không tìm thấy khoản vay số ${indexOrId}.`);
      targetLoan = byId;
    }
  }

  const calc = calcLoanInterest(targetLoan);
  const afterCoins = await transaction(async (conn) => {
    const now = Date.now();
    if (targetLoan.lenderUid !== "SYSTEM") {
      const [first, second] = borrowerUid < targetLoan.lenderUid
        ? [borrowerUid, targetLoan.lenderUid]
        : [targetLoan.lenderUid, borrowerUid];
      await conn.query("SELECT coins FROM game_players WHERE uid IN (?, ?) ORDER BY uid FOR UPDATE", [first, second]);
    } else {
      await conn.query("SELECT coins FROM game_players WHERE uid = ? FOR UPDATE", [borrowerUid]);
    }
    const [[borrower]] = await conn.query("SELECT coins FROM game_players WHERE uid = ?", [borrowerUid]);
    if (Number(borrower.coins) < calc.total) {
      throw new Error(
        `Không đủ tiền trả nợ!\n• Gốc: ${fmtCoins(calc.principal)} + Lãi (${calc.hours}h × 10k): ${fmtCoins(calc.interest)}\n• Tổng cần trả: ${fmtCoins(calc.total)} (hiện có ${fmtCoins(borrower.coins)}).`,
      );
    }
    await conn.query("UPDATE game_players SET coins = coins - ?, updated_at = ? WHERE uid = ?", [calc.total, now, borrowerUid]);
    if (targetLoan.lenderUid !== "SYSTEM") {
      await conn.query("UPDATE game_players SET coins = coins + ?, updated_at = ? WHERE uid = ?", [calc.total, now, targetLoan.lenderUid]);
    }
    return Number(borrower.coins) - calc.total;
  });

  const remaining = list.filter((l) => l.id !== targetLoan.id);
  await setSetting(LOANS_KEY, remaining);
  return { loan: targetLoan, ...calc, afterCoins };
}

/** Sends a private message (DM) to borrowers whose 2-hour loan term has expired and remains unpaid. */
export async function processOverdueLoanReminders(api, now = Date.now()) {
  if (!api?.sendMessage) return 0;
  const all = await getSetting(LOANS_KEY, []);
  const list = Array.isArray(all) ? [...all] : [];
  if (!list.length) return 0;

  const prefix = api.botConfig?.prefix || "!";
  let changed = false;
  let sentCount = 0;

  for (const loan of list) {
    const dueAt = Number(loan.dueAt || (Number(loan.createdAt || now) + LOAN_TERM_MS));
    if (now < dueAt) continue;
    // Send right after 2h overdue, then re-remind every 1h until repaid
    if (loan.remindedAt && now - Number(loan.remindedAt) < 3_600_000) continue;

    const calc = calcLoanInterest(loan, now);
    const text = [
      `📩 THÔNG BÁO ĐÒI NỢ GAME VNĐ (QUÁ HẠN 2 TIẾNG)`,
      `• Người vay: ${loan.borrowerName || loan.borrowerUid}`,
      `• Chủ nợ: ${loan.lenderName || "Ngân hàng Bot"}`,
      `• Tiền gốc: ${fmtCoins(calc.principal)}`,
      `• Lãi đã tính (${calc.hours} tiếng × 10.000đ): ${fmtCoins(calc.interest)}`,
      `• Tổng cần trả: ${fmtCoins(calc.total)}`,
      `👉 Vui lòng gõ ${prefix}trano để thanh toán nợ ngay!`,
    ].join("\n");

    try {
      await api.sendMessage({ msg: text }, String(loan.borrowerUid), 0);
      loan.remindedAt = now;
      changed = true;
      sentCount++;
    } catch (error) {
      console.warn(`[LoanReminder] Không nhắn riêng được cho ${loan.borrowerUid}: ${error.message}`);
    }
  }

  if (changed) await setSetting(LOANS_KEY, list);
  return sentCount;
}

export function startLoanReminderScheduler(getApis) {
  const tick = async () => {
    const apis = typeof getApis === "function" ? getApis() : [];
    const main = apis.find((a) => a?.botConfig?.isMain) || apis[0];
    if (!main) return;
    try {
      await processOverdueLoanReminders(main);
    } catch (error) {
      console.error("[LoanReminder]", error.message);
    }
  };
  setInterval(() => tick(), 60_000).unref();
}
