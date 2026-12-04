import { db, transaction } from "./db.js";
import { changeBalance } from "./wallet.js";

const DAY_MS = 86_400_000;

export async function listPackages() {
  const [rows] = await db().query("SELECT * FROM rent_packages ORDER BY days");
  return rows.map((row) => ({ ...row, price: Number(row.price) }));
}

export async function addPackage(days, price) {
  const [result] = await db().query("INSERT INTO rent_packages (days, price) VALUES (?, ?)", [days, price]);
  return result.insertId;
}

export async function deletePackage(id) {
  const [result] = await db().query("DELETE FROM rent_packages WHERE id = ?", [id]);
  return result.affectedRows > 0;
}

const toBot = (row) => row && { ...row, expires_at: Number(row.expires_at) };

export async function getRentBot(ownerId) {
  const [rows] = await db().query("SELECT * FROM rent_bots WHERE owner_id = ?", [String(ownerId)]);
  return toBot(rows[0]) || null;
}

export async function listRentBots(status = null) {
  const [rows] = await db().query(
    `SELECT * FROM rent_bots ${status ? "WHERE status = ?" : ""} ORDER BY created_at`, status ? [status] : []);
  return rows.map(toBot);
}

/** New QR login for an owner. A re-login keeps the remaining time and status. */
export async function saveRentLogin(ownerId, ownerName, { imei, cookie, userAgent, botName }) {
  const now = Date.now();
  await db().query(
    `INSERT INTO rent_bots (owner_id, owner_name, bot_name, imei, cookie, user_agent, status, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)
     ON DUPLICATE KEY UPDATE owner_name = VALUES(owner_name), bot_name = VALUES(bot_name), imei = VALUES(imei),
       cookie = VALUES(cookie), user_agent = VALUES(user_agent), updated_at = VALUES(updated_at)`,
    [String(ownerId), ownerName, botName, imei, cookie, userAgent, now, now],
  );
  return getRentBot(ownerId);
}

export async function updateRentBot(ownerId, fields) {
  const keys = Object.keys(fields);
  await db().query(`UPDATE rent_bots SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE owner_id = ?`,
    [...keys.map((k) => fields[k]), Date.now(), String(ownerId)]);
}

export async function deleteRentBot(ownerId) {
  const [result] = await db().query("DELETE FROM rent_bots WHERE owner_id = ?", [String(ownerId)]);
  return result.affectedRows > 0;
}

/** New expiry after adding ms (-1 = unlimited) to a bot that may already have time left. */
export function extendExpiry(current, ms, now = Date.now()) {
  if (ms === -1 || current === -1) return -1;
  return Math.max(now, current) + ms;
}

/** Manual approve/addtime/subtime/settime by an admin. Returns the updated bot. */
export async function changeRentTime(ownerId, action, ms) {
  const bot = await getRentBot(ownerId);
  if (!bot) throw new Error("Không có bot thuê của người này.");
  const now = Date.now();
  let expires;
  if (action === "sub") {
    if (ms === -1 || bot.expires_at === -1) throw new Error("Không thể trừ thời gian vô hạn, hãy dùng settime.");
    expires = Math.max(now, bot.expires_at - ms);
  } else if (action === "set") {
    expires = ms === -1 ? -1 : now + ms;
  } else {
    expires = extendExpiry(bot.expires_at, ms, now);
  }
  const active = expires === -1 || expires > now;
  await updateRentBot(ownerId, { expires_at: expires, status: active ? "active" : "expired" });
  return getRentBot(ownerId);
}

/** Pays a package from the wallet and activates/extends the bot at once (auto approve). */
export async function payRentPackage(ownerId, ownerName, packageId) {
  return transaction(async (conn) => {
    const [[pkg]] = await conn.query("SELECT * FROM rent_packages WHERE id = ?", [packageId]);
    if (!pkg) throw new Error("Gói thuê không tồn tại.");
    const [[bot]] = await conn.query("SELECT * FROM rent_bots WHERE owner_id = ? FOR UPDATE", [String(ownerId)]);
    if (!bot) throw new Error("Bạn chưa có bot. Dùng lệnh mybot thue để quét QR trước.");
    if (bot.status === "reject") throw new Error("Bot của bạn đã bị từ chối, liên hệ admin.");
    const price = Number(pkg.price);
    const balance = await changeBalance(conn, ownerId, -price, "rent", { name: ownerName, note: `Thuê bot gói ${pkg.days} ngày` });
    const expires = extendExpiry(Number(bot.expires_at), pkg.days * DAY_MS);
    await conn.query("UPDATE rent_bots SET status = 'active', expires_at = ?, updated_at = ? WHERE owner_id = ?",
      [expires, Date.now(), String(ownerId)]);
    return { days: pkg.days, price, balance, expires };
  });
}
