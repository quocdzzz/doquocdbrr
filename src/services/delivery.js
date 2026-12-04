import { MessageType } from "../api-zalo/index.js";
import { formatMoney } from "../utils/money.js";

export function receiptText(order, quantity) {
  const items = order.items.map((item, i) => `${i + 1}. ${item}`).join("\n");
  return `ĐƠN HÀNG #${order.orderId}\n${quantity} x ${order.product.name}\nTổng: ${formatMoney(order.total)}\nSố dư còn: ${formatMoney(order.balance)}\n\nHÀNG CỦA BẠN:\n${items}`;
}

/**
 * Sends the purchased items to the buyer's private chat. Zalo may refuse a DM to someone who is
 * not a friend; then the chat where they ordered is told how to read the items privately.
 * Returns true when the DM went through.
 */
export async function deliverOrder(api, { uid, threadId, threadType, prefix = "!" }, order, quantity, header = "") {
  try {
    await api.sendMessage({ msg: `${header}${receiptText(order, quantity)}`, linkOn: false }, String(uid), MessageType.DirectMessage);
    return true;
  } catch (error) {
    console.warn(`[Giao hàng] Không nhắn riêng được ${uid}: ${error.message}`);
    if (threadId && String(threadId) !== String(uid)) {
      await api.sendMessage({
        msg: `Đơn #${order.orderId} đã thanh toán xong nhưng bot chưa nhắn riêng được cho bạn.\nHãy kết bạn hoặc nhắn riêng cho bot: ${prefix}donhang ${order.orderId}`,
        mentions: [], linkOn: false,
      }, String(threadId), threadType).catch(() => {});
    }
    return false;
  }
}
