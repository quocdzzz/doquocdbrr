import { db, transaction } from "./db.js";
import { changeBalance } from "./wallet.js";

export const TOPUP_PAY_MS = 30 * 60_000;

/** packages: [qty] at the base rate, or [{ qty, price }] for a discounted tier. */
function toService(row) {
  if (!row) return null;
  const packages = JSON.parse(row.packages || "[]").map((p) => (typeof p === "number" ? { qty: p, price: null } : p));
  return { ...row, price_per_1000: Number(row.price_per_1000), packages: packages.sort((a, b) => a.qty - b.qty) };
}

export async function getService(code) {
  const [[row]] = await db().query("SELECT * FROM topup_services WHERE code = ?", [code]);
  return toService(row);
}

export async function listServices() {
  const [rows] = await db().query("SELECT * FROM topup_services ORDER BY code");
  return rows.map(toService);
}

export async function updateService(code, fields) {
  const keys = Object.keys(fields);
  const values = keys.map((k) => (k === "packages" ? JSON.stringify(fields[k]) : fields[k]));
  const [result] = await db().query(`UPDATE topup_services SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE code = ?`, [...values, code]);
  return result.affectedRows > 0;
}

/** Price of `qty` units: a package's own price if it has one, else the base rate. */
export function priceFor(service, qty) {
  const pkg = service.packages.find((p) => p.qty === qty && p.price);
  return pkg ? pkg.price : Math.round((qty * service.price_per_1000) / 1000);
}

/** Error message when qty is not allowed, or null. */
export function quantityError(service, qty) {
  if (!Number.isSafeInteger(qty) || qty <= 0) return "Số lượng không hợp lệ.";
  if (qty < service.min_qty) return `Tối thiểu ${service.min_qty.toLocaleString("vi-VN")} ${service.unit}.`;
  if (qty > service.max_qty) return `Tối đa ${service.max_qty.toLocaleString("vi-VN")} ${service.unit} mỗi đơn.`;
  if (qty % service.step) return `Số ${service.unit} phải là bội của ${service.step.toLocaleString("vi-VN")}.`;
  return null;
}

const toOrder = (row) => row && { ...row, quantity: Number(row.quantity), amount: Number(row.amount), expires_at: Number(row.expires_at) };

export async function getTopupOrder(id) {
  const [[row]] = await db().query("SELECT * FROM topup_orders WHERE id = ?", [id]);
  return toOrder(row) || null;
}

export async function listTopupOrders({ status = null, uid = null, limit = 20 } = {}) {
  const where = [], args = [];
  if (status) { where.push("status = ?"); args.push(status); }
  if (uid) { where.push("uid = ?"); args.push(String(uid)); }
  const [rows] = await db().query(
    `SELECT * FROM topup_orders ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ?`, [...args, limit]);
  return rows.map(toOrder);
}

/**
 * Creates an order. With payFromWallet it is charged at once (throws INSUFFICIENT if the wallet
 * is short); otherwise it waits for a bank transfer until expires_at.
 */
export async function createTopupOrder({ uid, name, service, quantity, account, threadId, threadType, payFromWallet, buyerNote = "" }) {
  return transaction(async (conn) => {
    const amount = priceFor(service, quantity);
    const now = Date.now();
    const [result] = await conn.query(
      `INSERT INTO topup_orders (uid, name, service_code, quantity, amount, account, status, thread_id, thread_type, created_at, expires_at, paid_at, buyer_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [String(uid), String(name).slice(0, 100), service.code, quantity, amount, account, payFromWallet ? "paid" : "unpaid",
        String(threadId), threadType, now, now + TOPUP_PAY_MS, payFromWallet ? now : null, String(buyerNote).slice(0, 300)],
    );
    let balance = null;
    if (payFromWallet) {
      balance = await changeBalance(conn, uid, -amount, "topup", { name, note: `${quantity} ${service.unit} ${service.name} (đơn XU${result.insertId})` });
    }
    return { id: result.insertId, amount, balance, status: payFromWallet ? "paid" : "unpaid" };
  });
}

/** Pays an unpaid (or expired) order from the wallet after its transfer was credited there. */
export async function payTopupOrder(id) {
  return transaction(async (conn) => {
    const [[order]] = await conn.query("SELECT * FROM topup_orders WHERE id = ? FOR UPDATE", [id]);
    if (!order || !["unpaid", "expired"].includes(order.status)) throw new Error("Đơn xu này đã được xử lý.");
    const balance = await changeBalance(conn, order.uid, -Number(order.amount), "topup", {
      note: `${order.quantity} ${order.service_code} (đơn XU${order.id})`,
    });
    await conn.query("UPDATE topup_orders SET status = 'paid', paid_at = ? WHERE id = ?", [Date.now(), id]);
    return { order: toOrder({ ...order, status: "paid" }), balance };
  });
}

/** A deliverer takes a paid order so two people do not go into the room for it. */
export async function claimTopupOrder(id, uid, name) {
  const [result] = await db().query(
    "UPDATE topup_orders SET claimed_by = ?, claimed_name = ? WHERE id = ? AND status = 'paid' AND claimed_by IS NULL",
    [String(uid), String(name).slice(0, 100), id]);
  return result.affectedRows > 0;
}

export async function completeTopupOrder(id, note = "") {
  const [result] = await db().query("UPDATE topup_orders SET status = 'done', done_at = ?, note = ? WHERE id = ? AND status = 'paid'",
    [Date.now(), String(note).slice(0, 300), id]);
  return result.affectedRows > 0;
}

/** Cancels an order; a paid one is refunded to the wallet. Returns { order, refunded }. */
export async function cancelTopupOrder(id, note = "") {
  return transaction(async (conn) => {
    const [[order]] = await conn.query("SELECT * FROM topup_orders WHERE id = ? FOR UPDATE", [id]);
    if (!order || !["paid", "unpaid", "expired"].includes(order.status)) throw new Error("Không huỷ được đơn này (không có hoặc đã xong/đã huỷ).");
    const refunded = order.status === "paid" ? Number(order.amount) : 0;
    if (refunded) await changeBalance(conn, order.uid, refunded, "refund", { note: `Hoàn tiền đơn XU${id}${note ? `: ${note}` : ""}` });
    await conn.query("UPDATE topup_orders SET status = 'cancelled', note = ? WHERE id = ?", [String(note).slice(0, 300), id]);
    return { order: toOrder(order), refunded };
  });
}

export async function expireTopupOrders(now = Date.now()) {
  const [result] = await db().query("UPDATE topup_orders SET status = 'expired' WHERE status = 'unpaid' AND expires_at <= ?", [now]);
  return result.affectedRows;
}
