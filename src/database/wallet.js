import { db, transaction } from "./db.js";

export async function getBalance(uid) {
  const [rows] = await db().query("SELECT balance FROM wallets WHERE uid = ?", [String(uid)]);
  return rows.length ? Number(rows[0].balance) : 0;
}

/**
 * Adds amount (negative to subtract) inside an open transaction. Throws "INSUFFICIENT" if the
 * balance would go below 0 and "DUPLICATE" if ref was already used. Returns the new balance.
 */
export async function changeBalance(conn, uid, amount, type, { ref = null, note = "", name = "" } = {}) {
  uid = String(uid);
  if (!Number.isSafeInteger(amount)) throw new Error("Số tiền không hợp lệ.");
  if (ref) {
    const [dup] = await conn.query("SELECT id FROM transactions WHERE ref = ? FOR UPDATE", [ref]);
    if (dup.length) throw Object.assign(new Error("Giao dịch đã được xử lý."), { code: "DUPLICATE" });
  }
  const now = Date.now();
  await conn.query(
    "INSERT INTO wallets (uid, name, balance, updated_at) VALUES (?, ?, 0, ?) ON DUPLICATE KEY UPDATE uid = uid",
    [uid, String(name).slice(0, 100), now],
  );
  const [[wallet]] = await conn.query("SELECT balance FROM wallets WHERE uid = ? FOR UPDATE", [uid]);
  const next = Number(wallet.balance) + amount;
  if (next < 0) throw Object.assign(new Error("Số dư không đủ."), { code: "INSUFFICIENT", balance: Number(wallet.balance) });
  await conn.query(
    `UPDATE wallets SET balance = ?, updated_at = ?${name ? ", name = ?" : ""} WHERE uid = ?`,
    name ? [next, now, String(name).slice(0, 100), uid] : [next, now, uid],
  );
  await conn.query(
    "INSERT INTO transactions (uid, amount, balance_after, type, ref, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [uid, amount, next, type, ref, String(note).slice(0, 500), now],
  );
  return next;
}

export function adjustBalance(uid, amount, type, options) {
  return transaction((conn) => changeBalance(conn, uid, amount, type, options));
}

/** Bank deposits only (not admin credits or refunds) since `since`, biggest first. */
export async function topDepositors(since, limit = 10) {
  const [rows] = await db().query(
    `SELECT t.uid, COALESCE(NULLIF(w.name, ''), '') AS name, SUM(t.amount) AS total
     FROM transactions t LEFT JOIN wallets w ON w.uid = t.uid
     WHERE t.type = 'deposit' AND t.created_at >= ? GROUP BY t.uid, w.name ORDER BY total DESC LIMIT ?`,
    [since, limit],
  );
  return rows.map((row) => ({ ...row, total: Number(row.total) }));
}

/** Remembers a user's display name so leaderboards can show it (bank deposits arrive without one). */
export async function rememberName(uid, name) {
  if (!name) return;
  await db().query(
    "INSERT INTO wallets (uid, name, balance, updated_at) VALUES (?, ?, 0, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)",
    [String(uid), String(name).slice(0, 100), Date.now()],
  );
}

export async function getTransactions(uid, limit = 10) {
  const [rows] = await db().query(
    "SELECT amount, balance_after, type, note, created_at FROM transactions WHERE uid = ? ORDER BY id DESC LIMIT ?",
    [String(uid), limit],
  );
  return rows;
}
