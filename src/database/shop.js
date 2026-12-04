import { db, transaction } from "./db.js";
import { changeBalance } from "./wallet.js";

// Items held for an unpaid bank-transfer order are not counted as available.
const STOCK_COUNT = "(SELECT COUNT(*) FROM product_stock s WHERE s.product_id = p.id AND s.order_id IS NULL AND s.pending_id IS NULL)";
export const PENDING_ORDER_MS = 30 * 60_000;

export async function listProducts({ onlyActive = true } = {}) {
  const [rows] = await db().query(
    `SELECT p.*, ${STOCK_COUNT} AS stock FROM products p ${onlyActive ? "WHERE p.active = 1" : ""} ORDER BY p.id`,
  );
  return rows.map((row) => ({ ...row, price: Number(row.price), stock: Number(row.stock) }));
}

export async function getProduct(code) {
  const [rows] = await db().query(`SELECT p.*, ${STOCK_COUNT} AS stock FROM products p WHERE p.code = ?`, [code]);
  return rows.length ? { ...rows[0], price: Number(rows[0].price), stock: Number(rows[0].stock) } : null;
}

export async function addProduct({ code, name, price, description = "" }) {
  try {
    await db().query("INSERT INTO products (code, name, price, description, created_at) VALUES (?, ?, ?, ?, ?)",
      [code, name, price, description, Date.now()]);
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") throw new Error(`Mã hàng ${code} đã tồn tại.`);
    throw error;
  }
}

export async function updateProduct(code, fields) {
  const allowed = ["name", "price", "description", "active"].filter((key) => fields[key] !== undefined);
  if (!allowed.length) return false;
  const [result] = await db().query(
    `UPDATE products SET ${allowed.map((key) => `${key} = ?`).join(", ")} WHERE code = ?`,
    [...allowed.map((key) => fields[key]), code],
  );
  return result.affectedRows > 0;
}

/** Deletes the product and its unsold stock; sold items stay in orders history. */
export async function deleteProduct(code) {
  return transaction(async (conn) => {
    const [[product]] = await conn.query("SELECT id FROM products WHERE code = ? FOR UPDATE", [code]);
    if (!product) return false;
    await conn.query("DELETE FROM product_stock WHERE product_id = ? AND order_id IS NULL", [product.id]);
    await conn.query("DELETE FROM products WHERE id = ?", [product.id]);
    return true;
  });
}

export async function addStock(code, items) {
  const product = await getProduct(code);
  if (!product) throw new Error(`Không có mã hàng ${code}.`);
  const now = Date.now();
  await db().query("INSERT INTO product_stock (product_id, content, created_at) VALUES ?",
    [items.map((content) => [product.id, content, now])]);
  return product.stock + items.length;
}

export async function clearStock(code) {
  const product = await getProduct(code);
  if (!product) throw new Error(`Không có mã hàng ${code}.`);
  const [result] = await db().query("DELETE FROM product_stock WHERE product_id = ? AND order_id IS NULL AND pending_id IS NULL", [product.id]);
  return result.affectedRows;
}

/**
 * Charges the wallet and takes `quantity` items from stock in one transaction, so a buyer
 * is never charged without receiving items and two buyers never get the same item.
 * With pendingId it completes that bank-transfer order: its held items are used first, and the
 * pending order is marked paid in the same transaction so a second transfer cannot buy it again.
 */
export async function buyProduct(uid, name, code, quantity, { pendingId = null } = {}) {
  return transaction(async (conn) => {
    let quotedAmount = null;
    if (pendingId) {
      const [[pending]] = await conn.query("SELECT status, amount FROM pending_orders WHERE id = ? FOR UPDATE", [pendingId]);
      if (!pending || pending.status === "paid") throw new Error("Đơn chờ thanh toán này đã được xử lý.");
      // The customer pays what the QR said, even if the price changed since.
      quotedAmount = Number(pending.amount);
    }
    const [[product]] = await conn.query("SELECT * FROM products WHERE code = ? AND active = 1", [code]);
    if (!product) throw new Error(`Không có mã hàng ${code} hoặc hàng đang tạm ngừng bán.`);
    // Ordering by an expression makes MariaDB lock every candidate row, which would stop parallel
    // buyers from skipping each other's rows, so only a held order uses it.
    const [items] = await conn.query(pendingId
      ? `SELECT id, content FROM product_stock WHERE product_id = ? AND order_id IS NULL AND (pending_id IS NULL OR pending_id = ?)
         ORDER BY (pending_id = ?) DESC, id LIMIT ? FOR UPDATE SKIP LOCKED`
      : "SELECT id, content FROM product_stock WHERE product_id = ? AND order_id IS NULL AND pending_id IS NULL ORDER BY id LIMIT ? FOR UPDATE SKIP LOCKED",
    pendingId ? [product.id, pendingId, pendingId, quantity] : [product.id, quantity]);
    if (items.length < quantity) throw new Error(`Kho ${code} chỉ còn ${items.length} sản phẩm.`);
    const total = quotedAmount ?? Number(product.price) * quantity;
    if (!Number.isSafeInteger(total)) throw new Error("Số lượng quá lớn.");
    const now = Date.now();
    const [order] = await conn.query("INSERT INTO orders (uid, product_id, quantity, total, created_at) VALUES (?, ?, ?, ?, ?)",
      [String(uid), product.id, quantity, total, now]);
    const balance = await changeBalance(conn, uid, -total, "buy", { name, note: `Mua ${quantity} x ${product.code} (đơn #${order.insertId})` });
    await conn.query("UPDATE product_stock SET order_id = ?, pending_id = NULL WHERE id IN (?)", [order.insertId, items.map((item) => item.id)]);
    if (pendingId) {
      await conn.query("UPDATE product_stock SET pending_id = NULL WHERE pending_id = ? AND order_id IS NULL", [pendingId]);
      await conn.query("UPDATE pending_orders SET status = 'paid', order_id = ? WHERE id = ?", [order.insertId, pendingId]);
    }
    return { orderId: order.insertId, product: { ...product, price: Number(product.price) }, items: items.map((item) => item.content), total, balance };
  });
}

/** Holds stock for a buyer who will pay by bank transfer. Returns the pending order. */
export async function createPendingOrder({ uid, name, code, quantity, threadId, threadType }) {
  return transaction(async (conn) => {
    // One open order per customer: a new one replaces the old, so nobody can hold the whole stock
    // by ordering again and again without paying. A late transfer for the old code still lands in the wallet.
    const [open] = await conn.query("SELECT id FROM pending_orders WHERE uid = ? AND status = 'pending' FOR UPDATE", [String(uid)]);
    if (open.length) {
      const ids = open.map((row) => row.id);
      await conn.query("UPDATE pending_orders SET status = 'cancelled' WHERE id IN (?)", [ids]);
      await conn.query("UPDATE product_stock SET pending_id = NULL WHERE pending_id IN (?) AND order_id IS NULL", [ids]);
    }
    const [[product]] = await conn.query("SELECT * FROM products WHERE code = ? AND active = 1", [code]);
    if (!product) throw new Error(`Không có mã hàng ${code} hoặc hàng đang tạm ngừng bán.`);
    const [items] = await conn.query(
      "SELECT id FROM product_stock WHERE product_id = ? AND order_id IS NULL AND pending_id IS NULL ORDER BY id LIMIT ? FOR UPDATE SKIP LOCKED",
      [product.id, quantity],
    );
    if (items.length < quantity) throw new Error(`Kho ${code} chỉ còn ${items.length} sản phẩm.`);
    const amount = Number(product.price) * quantity;
    const now = Date.now();
    const [result] = await conn.query(
      `INSERT INTO pending_orders (uid, name, product_id, quantity, amount, thread_id, thread_type, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [String(uid), String(name).slice(0, 100), product.id, quantity, amount, String(threadId), threadType, now, now + PENDING_ORDER_MS],
    );
    await conn.query("UPDATE product_stock SET pending_id = ? WHERE id IN (?)", [result.insertId, items.map((item) => item.id)]);
    return { id: result.insertId, amount, quantity, product: { ...product, price: Number(product.price) }, expiresAt: now + PENDING_ORDER_MS };
  });
}

export async function getPendingOrder(id) {
  const [[row]] = await db().query(
    "SELECT o.*, p.code, p.name AS product_name FROM pending_orders o LEFT JOIN products p ON p.id = o.product_id WHERE o.id = ?", [id]);
  return row ? { ...row, amount: Number(row.amount), expires_at: Number(row.expires_at) } : null;
}

/** Gives held stock back once an unpaid order passes its deadline. A late payment can still buy if stock is left. */
export async function releaseExpiredOrders(now = Date.now()) {
  const [expired] = await db().query("SELECT id FROM pending_orders WHERE status = 'pending' AND expires_at <= ?", [now]);
  if (!expired.length) return 0;
  const ids = expired.map((row) => row.id);
  await db().query("UPDATE pending_orders SET status = 'expired' WHERE id IN (?) AND status = 'pending'", [ids]);
  await db().query("UPDATE product_stock SET pending_id = NULL WHERE pending_id IN (?) AND order_id IS NULL", [ids]);
  return ids.length;
}

export async function getOrders(uid, limit = 10) {
  const [rows] = await db().query(
    `SELECT o.id, o.quantity, o.total, o.created_at, p.code, p.name FROM orders o
     LEFT JOIN products p ON p.id = o.product_id WHERE o.uid = ? ORDER BY o.id DESC LIMIT ?`,
    [String(uid), limit],
  );
  return rows;
}

export async function getOrderItems(uid, orderId) {
  const [rows] = await db().query(
    `SELECT s.content FROM product_stock s JOIN orders o ON o.id = s.order_id WHERE o.id = ? AND o.uid = ?`,
    [orderId, String(uid)],
  );
  return rows.map((row) => row.content);
}
