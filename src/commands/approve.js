// !duyet: orders waiting for a bank transfer, and manual approval when the customer paid but SePay did not
// report it. Approval runs the same path as a real SePay transfer (applySepayTransfer) with a "MANUAL-<code>"
// transaction id, so the customer, the deliverers and the leader are told exactly as usual, and the same
// order can never be approved twice.
import { db } from "../database/db.js";
import { cancelTopupOrder } from "../database/topup.js";
import { applySepayTransfer, getBankSettings } from "../services/sepay-server.js";
import { notifyLeader } from "../services/bots.js";
import { formatMoney } from "../utils/money.js";

const LIST_HOURS = 48;
const num = (n) => Number(n).toLocaleString("vi-VN");
const when = (ms) => new Date(Number(ms)).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
const STATUS = { unpaid: "Chờ CK", pending: "Chờ CK", expired: "Hết hạn" };

// After a numbered list, an admin may answer just "1" to approve order 1 (10 minutes, per admin and chat).
const PICK_MS = 10 * 60_000;
const picking = new Map(); // "bot:thread:uid" -> { codes, until }
const pickKey = (ctx) => `${ctx.api.getBotId()}:${ctx.message.threadId}:${ctx.uid}`;

const PICK_TEXT = /^(\d{1,2}|(?:duy[eệ]t\s*)?all|h[uủ]y\s*all)$/i;

/** Cheap check before building a context: is this admin answering a numbered list right now? */
export function isPicking(api, message, text) {
  const p = picking.get(`${api.getBotId()}:${message.threadId}:${message.data.uidFrom}`);
  return Boolean(p && p.until > Date.now() && PICK_TEXT.test(text.trim()));
}

/** Approve (or cancel) every code in the list; one summary reply. */
async function approveMany(ctx, codes, cancel) {
  const quiet = { ...ctx, ok: async () => {}, fail: async () => {} };
  const done = [], failed = [];
  for (const code of codes.filter(Boolean)) {
    try {
      (await approveOrder(quiet, code, { cancel, report: true })) ? done.push(code) : failed.push(code);
    } catch (error) {
      console.error(`[Duyệt] ${code}:`, error.message);
      failed.push(code);
    }
  }
  if (!done.length && !failed.length) return ctx.fail("Không còn đơn nào trong danh sách.");
  const verb = cancel ? "huỷ" : "duyệt";
  return ctx.ok(`Đã ${verb} ${done.length} đơn${done.length ? `: ${done.join(", ")}` : ""}.${failed.length ? `\nKhông ${verb} được: ${failed.join(", ")} (đã xử lý trước đó hoặc lỗi).` : ""}`);
}

/** "1", "all" or "huỷ all" after the numbered list. */
export async function handlePick(ctx, text) {
  const p = picking.get(pickKey(ctx));
  const t = text.trim();
  if (!/^\d+$/.test(t)) {
    const codes = p.codes;
    p.codes = p.codes.map(() => null); // the list is used up
    return approveMany(ctx, codes, /^h/i.test(t));
  }
  const code = p?.codes[Number(t) - 1];
  if (!code) return ctx.fail(`Không có số ${text.trim()}. Nhắn số từ 1 đến ${p?.codes.length || 0}.`);
  p.codes[Number(text.trim()) - 1] = null; // one number, one approval
  return approveOrder(ctx, code);
}

/** Numbered list of waiting orders; the admin then answers a number to approve. */
export async function sendWaitingList(ctx) {
  const bank = await getBankSettings();
  const orders = await listWaitingOrders(bank);
  if (!orders.length) return ctx.ok("Không có đơn nào đang chờ chuyển khoản.");
  picking.set(pickKey(ctx), { codes: orders.map((o) => o.code), until: Date.now() + PICK_MS });
  const lines = orders.map((o, i) => `${i + 1}. ${o.code} | ${o.name || o.uid} | ${o.what} | ${formatMoney(o.amount)} | ${STATUS[o.status] || o.status} | ${when(o.created_at)}`);
  return ctx.ok(`ĐƠN CHỜ DUYỆT (${orders.length})\nSTT. Mã CK | Khách | Hàng | Số tiền | Trạng thái | Lúc tạo\n${lines.join("\n")}\n\nNhắn số thứ tự (vd: 1) để duyệt đơn đã nhận tiền.\nNhắn "all" để duyệt tất cả, "huỷ all" để huỷ tất cả.\nHuỷ một đơn: ${ctx.prefix}duyet huy <mã>`);
}

/** Unpaid / expired xu and goods orders of the last 48 h, newest first. */
export async function listWaitingOrders(bank = null) {
  const settings = bank || (await getBankSettings());
  const since = Date.now() - LIST_HOURS * 3_600_000;
  const [xu] = await db().query(
    "SELECT id, uid, name, quantity, amount, status, created_at FROM topup_orders WHERE status IN ('unpaid', 'expired') AND created_at > ? ORDER BY id DESC LIMIT 30", [since]);
  const [dh] = await db().query(
    `SELECT o.id, o.uid, o.name, o.quantity, o.amount, o.status, o.created_at, p.name AS product FROM pending_orders o
     LEFT JOIN products p ON p.id = o.product_id WHERE o.status IN ('pending', 'expired') AND o.created_at > ? ORDER BY o.id DESC LIMIT 30`, [since]);
  return [
    ...xu.map((o) => ({ ...o, amount: Number(o.amount), quantity: Number(o.quantity), created_at: Number(o.created_at), kind: "topup", code: `${settings.topupPrefix}${o.id}`, what: `${num(o.quantity)} xu` })),
    ...dh.map((o) => ({ ...o, amount: Number(o.amount), quantity: Number(o.quantity), created_at: Number(o.created_at), kind: "shop", code: `${settings.orderPrefix}${o.id}`, what: `${o.quantity} x ${o.product || "hàng"}` })),
  ].sort((a, b) => b.created_at - a.created_at);
}

/** !duyet | !duyet <XU12|DH5> | !duyet huy <XU12|DH5> | !duyet lichsu */
export async function approveCommand(ctx) {
  const p = ctx.prefix;
  const bank = await getBankSettings();
  const [first = "", second = ""] = ctx.args;
  const usage = [
    `${p}duyet - đơn đang chờ chuyển khoản (${LIST_HOURS} giờ gần nhất)`,
    `${p}duyet <mã> - xác nhận đã nhận tiền, duyệt tay (vd: ${p}duyet ${bank.topupPrefix}12)`,
    `${p}duyet huy <mã> - huỷ đơn chờ`,
    `${p}duyet all | ${p}duyet huy all - duyệt / huỷ tất cả đơn đang chờ`,
    `${p}duyet lichsu - các đơn đã duyệt tay`,
  ].join("\n");

  if (!first) return sendWaitingList(ctx);

  if (first.toLowerCase() === "lichsu") {
    const [rows] = await db().query(
      "SELECT t.uid, w.name, t.amount, t.ref, t.created_at FROM transactions t LEFT JOIN wallets w ON w.uid = t.uid WHERE t.ref LIKE 'SEPAY:MANUAL-%' ORDER BY t.id DESC LIMIT 20");
    if (!rows.length) return ctx.ok("Chưa có đơn nào được duyệt tay.");
    return ctx.ok(`ĐÃ DUYỆT TAY (20 gần nhất)\n${rows.map((r) => `${r.ref.slice("SEPAY:MANUAL-".length).replace(/-\d+$/, "")} | ${r.name || r.uid} | ${formatMoney(r.amount)} | ${when(r.created_at)}`).join("\n")}`);
  }

  const cancel = first.toLowerCase() === "huy";
  const target = (cancel ? second : first).toUpperCase();
  // "!duyet all" / "!duyet huy all": every order waiting right now.
  if (target === "ALL") return approveMany(ctx, (await listWaitingOrders(bank)).map((o) => o.code), cancel);
  return approveOrder(ctx, target, { cancel, usage });
}

/**
 * Approve (or cancel) one waiting order by its transfer code, e.g. "XU12" or "DH5".
 * With report: true it sends nothing and returns whether it succeeded (for "all").
 */
export async function approveOrder(ctx, code, { cancel = false, report = false, usage = `Dùng: ${ctx.prefix}duyet <mã>` } = {}) {
  const outcome = await processOrderApproval(code, { cancel, actorName: ctx.name || ctx.uid, api: ctx.api, usage });
  if (report) return outcome.ok;
  return outcome.ok ? ctx.ok(outcome.text) : ctx.fail(outcome.text);
}

/** Shared approval/cancellation helper used by both `!duyet` and the web admin panel. */
export async function processOrderApproval(code, { cancel = false, actorName = "Admin", api = null, usage = "Mã đơn không hợp lệ." } = {}) {
  const bank = await getBankSettings();
  const normalized = String(code || "").trim().toUpperCase();
  const xuId = new RegExp(`^${bank.topupPrefix}(\\d+)$`).exec(normalized)?.[1];
  const dhId = new RegExp(`^${bank.orderPrefix}(\\d+)$`).exec(normalized)?.[1];
  if (!xuId && !dhId) return { ok: false, text: usage };
  const [[order]] = xuId
    ? await db().query("SELECT id, uid, name, amount, status FROM topup_orders WHERE id = ?", [xuId])
    : await db().query("SELECT id, uid, name, amount, status FROM pending_orders WHERE id = ?", [dhId]);
  if (!order) return { ok: false, text: `Không có đơn ${normalized}.` };
  if (!["unpaid", "pending", "expired"].includes(order.status)) return { ok: false, text: `Đơn ${normalized} đã được xử lý (${order.status}).` };

  if (cancel) {
    if (xuId) await cancelTopupOrder(Number(xuId), `Huỷ bởi ${actorName}`);
    else {
      await db().query("UPDATE pending_orders SET status = 'cancelled' WHERE id = ? AND status IN ('pending', 'expired')", [dhId]);
      await db().query("UPDATE product_stock SET pending_id = NULL WHERE pending_id = ? AND order_id IS NULL", [dhId]);
    }
    return { ok: true, text: `Đã huỷ đơn ${normalized}.` };
  }

  // Same as a SePay transfer of the exact amount with the order code as content. The id makes it idempotent.
  const result = await applySepayTransfer({ id: `MANUAL-${normalized}-${order.id}`, transferType: "in", transferAmount: Number(order.amount), content: normalized }, bank);
  if (result.ignored === "duplicate") return { ok: false, text: `Đơn ${normalized} đã được duyệt rồi.` };
  if (result.ignored) return { ok: false, text: `Không duyệt được ${normalized}: ${result.ignored}.` };
  const done = result.paid || result.delivered || result.orderId;
  await notifyLeader(api, `Admin ${actorName} DUYỆT TAY đơn ${normalized}: ${formatMoney(order.amount)} của ${order.name || order.uid}.`);
  return done
    ? { ok: true, text: `Đã duyệt tay ${normalized} (${formatMoney(order.amount)}). Khách và nhóm giao đã được báo.` }
    : { ok: false, text: `Đã cộng ${formatMoney(order.amount)} vào ví khách nhưng đơn ${normalized} chưa hoàn tất (có thể hết hàng). Xem tin báo leader.` };
}
