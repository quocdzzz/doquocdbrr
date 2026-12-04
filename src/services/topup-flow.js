import { MessageType } from "../api-zalo/index.js";
import { getService } from "../database/topup.js";
import { db } from "../database/db.js";
import { getMainApi, notifyBuyer, notifyLeader } from "./bots.js";
import { formatMoney } from "../utils/money.js";

const num = (n) => Number(n).toLocaleString("vi-VN");
/** thread_id of orders placed on the website (ID + note already given there); news still goes to the buyer's Zalo DM. */
export const WEB_THREAD = "web";

// shortcut: room password is fixed (owner's request); make it a "!xu mkroom" setting if it ever changes.
export const ROOM_PASSWORD = "0303";
/** Where the buyer waits for the coins: room ID + password, sent as soon as the order is complete. */
export const roomText = (service) => (service?.room
  ? `Vui lòng vào room ID này, đợi tầm 1-5 phút sẽ có người giao xu.\nID room: ${service.room}\nMật khẩu room: ${ROOM_PASSWORD}`
  : "Đợi tầm 1-5 phút sẽ có người giao xu.");

/** Sends a message to the deliverers' Zalo group of a service, if one is set. Never throws. */
export async function notifyStaff(service, text, { tagAll = false } = {}) {
  const api = getMainApi();
  if (!api || !service?.staff_group) return false;
  const send = (msg, mentions) => api.sendMessage({ msg, mentions, linkOn: false }, service.staff_group, MessageType.GroupMessage);
  try {
    // "@All" with uid "-1" is Zalo's mention of every member, so every deliverer gets a notification.
    if (tagAll) {
      try {
        await send(`@All ${text}`, [{ pos: 0, uid: "-1", len: 4 }]);
        return true;
      } catch (error) {
        // Zalo may refuse @All (e.g. bot not a group admin): the order must still reach the group.
        console.warn(`[Giao xu] Không tag @All được nhóm ${service.staff_group}, gửi không tag: ${error.message}`);
        await notifyLeader(null, `Bot không tag @All được nhóm giao xu (${error.message}). Hãy cho bot làm phó nhóm.`).catch(() => {});
      }
    }
    await send(text);
    return true;
  } catch (error) {
    console.warn(`[Giao xu] Không nhắn được nhóm giao ${service.staff_group}: ${error.message}`);
    return false;
  }
}

// Game IDs can hold letters and special characters; only a space marks normal chat. Max 100 = DB column.
export const GAME_ID = /^\S{1,100}$/;
const ASK_ID_MS = 24 * 3_600_000;

/**
 * After payment the buyer is asked for their game ID: a plain message that looks like an ID, from a
 * buyer with a paid order still missing one (last 24 h), is saved on that order and sent to the
 * deliverers' group. Kept in MySQL, so it still works after a restart. Returns true if handled.
 */
export async function takeGameId(ctx, text) {
  const id = String(text).trim();
  if (!GAME_ID.test(id)) return false;
  const [[order]] = await db().query(
    `SELECT * FROM topup_orders WHERE uid = ? AND status = 'paid' AND (account = '' OR account IS NULL) AND paid_at > ?
     ORDER BY id DESC LIMIT 1`, [String(ctx.uid), Date.now() - ASK_ID_MS]);
  if (!order) return false;
  // Only fill it if nobody else did in the meantime.
  const [result] = await db().query("UPDATE topup_orders SET account = ? WHERE id = ? AND (account = '' OR account IS NULL)", [id, order.id]);
  if (!result.affectedRows) return false;
  const service = await getService(order.service_code);
  const label = service?.account_label || "ID";
  await askNote(order.id);
  await ctx.ok(`Đã nhận ${label}: ${id} cho đơn #${order.id}.\n${ASK_NOTE}`);
  return true;
}

const NOTE_WAIT_MS = 5 * 60_000;
const ASK_NOTE = `Bạn có ghi chú gì cho người giao không? Nhắn ghi chú, hoặc nhắn "không".`;
const NO_NOTE = /^(k|ko|kh[oô]ng|hong|no|0)( c[oó])?[.!]*$/i;

/** With the game ID known, the buyer is asked for a note; the deliverers are called once it comes (or after NOTE_WAIT_MS). */
async function askNote(orderId) {
  await db().query("UPDATE topup_orders SET buyer_note = NULL WHERE id = ?", [orderId]);
  // shortcut: in-memory timer, lost on restart (that order then waits for the buyer's answer); persist an asked_at column and sweep it if that bites.
  setTimeout(() => finishNote(orderId, "").catch((error) => console.error("[Ghi chú]", error)), NOTE_WAIT_MS).unref();
}

/** Saves the note once and calls the deliverers (tag all) with ID + note. False if already done or no longer paid. */
async function finishNote(orderId, note) {
  const [result] = await db().query(
    "UPDATE topup_orders SET buyer_note = ? WHERE id = ? AND buyer_note IS NULL AND status = 'paid'", [note, orderId]);
  if (!result.affectedRows) return false;
  const [[order]] = await db().query("SELECT * FROM topup_orders WHERE id = ?", [orderId]);
  const service = await getService(order.service_code);
  await notifyStaff(service, staffOrderText(order, service), { tagAll: true });
  await notifyLeader(null, `Đơn xu #${order.id}: ${service?.account_label || "ID"}: ${order.account}${note ? `\nGhi chú: ${note}` : ""}`);
  return true;
}

/**
 * The buyer's answer to ASK_NOTE: any text in private or in the order's chat. "không"/"k" = no note.
 * Returns true if handled.
 */
export async function takeNote(ctx, text) {
  const [[order]] = await db().query(
    "SELECT id, thread_id, service_code FROM topup_orders WHERE uid = ? AND status = 'paid' AND buyer_note IS NULL ORDER BY id DESC LIMIT 1", [String(ctx.uid)]);
  if (!order) return false;
  // In other groups the buyer's chit-chat is not a note.
  if (ctx.message.type !== MessageType.DirectMessage && String(ctx.message.threadId) !== String(order.thread_id)) return false;
  const clean = String(text).trim();
  const note = NO_NOTE.test(clean) ? "" : clean.slice(0, 300);
  if (!(await finishNote(order.id, note))) return false;
  await ctx.ok(`${note ? `Đã ghi chú cho đơn #${order.id}: ${note}` : `Đơn #${order.id}: không có ghi chú.`}\n${roomText(await getService(order.service_code))}`);
  return true;
}

/** The order as the deliverers see it. They answer "nhận <mã>" / "xong <mã>" in the group. */
function staffOrderText(order, service) {
  return [
    `ĐƠN XU MỚI #${order.id}`,
    `Số lượng: ${num(order.quantity)} ${service?.unit || ""}`.trim(),
    `Khách: ${order.name || order.uid}`,
    `${service?.account_label || "ID"}: ${order.account}`,
    order.buyer_note ? `Ghi chú: ${order.buyer_note}` : "",
    service?.room ? `Room: ${service.room}` : "",
  ].filter(Boolean).join("\n");
}

/**
 * A coin order was paid (wallet or transfer): tell the buyer which room to wait in, call the
 * deliverers' group, and tell the leader.
 */
export async function announcePaidTopup(order, { via, received = null } = {}) {
  const service = await getService(order.service_code);
  const prefix = getMainApi()?.botConfig?.prefix || "!";
  const what = `${num(order.quantity)} ${service?.unit || ""}`.trim();
  const label = service?.account_label || "ID";
  const idLine = `\n${label}: ${order.account || "(chờ khách gửi)"}`;
  const room = service?.room;

  // The room is told only once a deliverer takes the order (topupOrdersCommand "nhan").
  await notifyBuyer(order, [
    `${received ? `Đã nhận ${formatMoney(received)}. ` : ""}Đơn #${order.id} đã thanh toán: ${what}.`,
    // No game ID yet: ask for it; the next message that looks like an ID is saved (takeGameId).
    order.thread_id === WEB_THREAD ? roomText(service) : order.account ? ASK_NOTE : `Gửi ${label} của bạn (nhắn liền, không có dấu cách).`,
  ].join("\n"));

  // The deliverers are called (tag all) once ID and note are known (finishNote). A website order already has both.
  if (order.thread_id === WEB_THREAD) await notifyStaff(service, staffOrderText(order, service), { tagAll: true });
  else if (order.account) await askNote(order.id);
  const staffSent = Boolean(service?.staff_group);

  await notifyLeader(null, [
    `ĐƠN XU #${order.id} ĐÃ THANH TOÁN (${via})`,
    `Khách: ${order.name || order.uid}`,
    `${what}${idLine}`,
    `Tiền: ${formatMoney(order.amount)}`,
    !staffSent ? `Chưa có nhóm giao xu (${prefix}xu add box).` : order.thread_id === WEB_THREAD ? "Đơn từ website: đã báo nhóm giao xu."
      : order.account ? "Chờ khách gửi ghi chú rồi báo nhóm giao xu." : "Chờ khách gửi ID + ghi chú rồi báo nhóm giao xu.",
    `Giao xong: ${prefix}xu xong ${order.id} | Huỷ + hoàn tiền: ${prefix}xu huy ${order.id} <lý do>`,
  ].join("\n"));
}
