import {
  listProducts, getProduct, addProduct, updateProduct, deleteProduct, addStock, clearStock, buyProduct, getOrders, getOrderItems,
  createPendingOrder,
} from "../database/shop.js";
import { getBankSettings } from "../services/sepay-server.js";
import { sendTransferQr } from "../services/payment-qr.js";
import { deliverOrder, receiptText } from "../services/delivery.js";
import { notifyLeader } from "../services/bots.js";
import { formatMoney, parseMoney } from "../utils/money.js";

const CODE = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_BUY = 50;

export async function shopCommand(ctx) {
  const products = await listProducts();
  if (!products.length) return ctx.ok("Cửa hàng chưa có mặt hàng nào.");
  const lines = products.map((p) =>
    `[${p.code}] ${p.name}\n   Giá: ${formatMoney(p.price)} | Còn: ${p.stock}${p.description ? `\n   ${p.description}` : ""}`);
  return ctx.ok(`CỬA HÀNG\n\n${lines.join("\n\n")}\n\nMua: ${ctx.prefix}mua <mã> [số lượng]\nNạp tiền: ${ctx.prefix}nap <số tiền>`);
}

export async function buyCommand(ctx) {
  const code = (ctx.args[0] || "").toUpperCase();
  const quantity = ctx.args[1] ? Number(ctx.args[1]) : 1;
  if (!CODE.test(code) || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_BUY) {
    return ctx.fail(`Dùng: ${ctx.prefix}mua <mã hàng> [số lượng 1-${MAX_BUY}]\nXem mã hàng: ${ctx.prefix}shop`);
  }
  let order;
  try {
    order = await buyProduct(ctx.uid, ctx.name, code, quantity);
  } catch (error) {
    if (error.code === "INSUFFICIENT") return payByTransfer(ctx, code, quantity, error.balance);
    throw error;
  }
  await notifyLeader(ctx.api, `ĐƠN MỚI #${order.orderId} (trả bằng ví)\nKhách: ${ctx.name || ctx.uid}\n${quantity} x [${order.product.code}] ${order.product.name}\nTổng: ${formatMoney(order.total)}`);
  if (!ctx.isGroup) return ctx.ok(receiptText(order, quantity));
  const sent = await deliverOrder(ctx.api, { uid: ctx.uid, prefix: ctx.prefix }, order, quantity);
  return ctx.ok(sent
    ? `Mua thành công đơn #${order.orderId}. Hàng đã gửi vào tin nhắn riêng của bạn.`
    : `Mua thành công đơn #${order.orderId} nhưng bot chưa nhắn riêng được cho bạn.\nHãy kết bạn hoặc nhắn riêng cho bot: ${ctx.prefix}donhang ${order.orderId}`);
}

/**
 * Hold the items and show a QR; the SePay webhook delivers when the money arrives. Used when the
 * wallet is short (balance given) and for orders guessed from chat (balance null), which must
 * never spend wallet money without the customer typing the command themselves.
 */
export async function payByTransfer(ctx, code, quantity, balance = null) {
  const bank = await getBankSettings();
  if (!bank.bankCode || !bank.accountNumber || !bank.apiKey) {
    return ctx.fail(balance === null
      ? `Để mua, gõ: ${ctx.prefix}mua ${code} ${quantity} (trừ tiền trong ví)`
      : `Số dư không đủ (đang có ${formatMoney(balance)}).\nNạp thêm: ${ctx.prefix}nap <số tiền>`);
  }
  const pending = await createPendingOrder({
    uid: ctx.uid, name: ctx.name, code, quantity, threadId: ctx.message.threadId, threadType: ctx.message.type,
  });
  await notifyLeader(ctx.api, `ĐƠN CHỜ THANH TOÁN ${bank.orderPrefix}${pending.id}\nKhách: ${ctx.name || ctx.uid}\n${quantity} x [${pending.product.code}] ${pending.product.name}\nCần chuyển: ${formatMoney(pending.amount)}`);
  return sendTransferQr(ctx, bank, {
    amount: pending.amount,
    content: `${bank.orderPrefix}${pending.id}`,
    title: `ĐƠN CHỜ THANH TOÁN #${pending.id}\n${quantity} x ${pending.product.name}${balance === null ? "" : `\n(Ví đang có ${formatMoney(balance)}, chưa đủ)`}`,
    footer: `Chuyển ĐÚNG số tiền và nội dung trong 30 phút. Thanh toán xong bot tự gửi hàng vào tin nhắn riêng của bạn.`,
  });
}

export async function ordersCommand(ctx) {
  const orderId = Number(ctx.args[0]);
  if (orderId) {
    if (ctx.isGroup) return ctx.fail(`Xem hàng của đơn trong tin nhắn riêng với bot: ${ctx.prefix}donhang ${orderId}`);
    const items = await getOrderItems(ctx.uid, orderId);
    if (!items.length) return ctx.fail("Không tìm thấy đơn này của bạn.");
    return ctx.ok(`HÀNG CỦA ĐƠN #${orderId}\n${items.map((item, i) => `${i + 1}. ${item}`).join("\n")}`);
  }
  const orders = await getOrders(ctx.uid, 10);
  if (!orders.length) return ctx.ok("Bạn chưa mua đơn nào.");
  const lines = orders.map((o) => `#${o.id} | ${o.quantity} x ${o.code || "(đã xoá)"} | ${formatMoney(o.total)} | ${new Date(Number(o.created_at)).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`);
  return ctx.ok(`ĐƠN HÀNG GẦN NHẤT\n${lines.join("\n")}\n\nXem lại hàng: ${ctx.prefix}donhang <mã đơn> (nhắn riêng)`);
}

const HANG_HELP = (p) => [
  "QUẢN LÝ HÀNG HOÁ",
  `${p}hang them <mã> | <tên> | <giá> | [mô tả]`,
  `${p}hang nhap <mã>  (xuống dòng, mỗi dòng 1 sản phẩm: acc|pass, key...)`,
  `${p}hang list`,
  `${p}hang gia <mã> <giá>`,
  `${p}hang ten <mã> <tên mới>`,
  `${p}hang mota <mã> <mô tả>`,
  `${p}hang tat <mã> / ${p}hang bat <mã>`,
  `${p}hang xoakho <mã>  (xoá hàng chưa bán)`,
  `${p}hang xoa <mã>`,
].join("\n");

export async function productCommand(ctx) {
  const action = (ctx.args[0] || "").toLowerCase();
  const code = (ctx.args[1] || "").toUpperCase();
  const needCode = () => {
    if (!CODE.test(code)) throw Object.assign(new Error(), { userMessage: `Mã hàng chỉ gồm chữ, số, - và _ (tối đa 32 ký tự).\n\n${HANG_HELP(ctx.prefix)}` });
  };

  switch (action) {
    case "them": {
      // Fields are separated by "|" so names and descriptions may contain spaces.
      const [rawCode, name, rawPrice, description = ""] = ctx.rest.replace(/^them\s*/i, "").split("\n")[0].split("|").map((s) => s.trim());
      const price = parseMoney(rawPrice);
      if (!CODE.test(rawCode || "") || !name || !price) return ctx.fail(`Dùng: ${ctx.prefix}hang them <mã> | <tên> | <giá> | [mô tả]\nVí dụ: ${ctx.prefix}hang them NETFLIX1 | Netflix 1 tháng | 50k | Tài khoản dùng chung`);
      await addProduct({ code: rawCode.toUpperCase(), name: name.slice(0, 200), price, description: description.slice(0, 1000) });
      return ctx.ok(`Đã thêm hàng [${rawCode.toUpperCase()}] ${name} - ${formatMoney(price)}\nNhập kho: ${ctx.prefix}hang nhap ${rawCode.toUpperCase()} rồi xuống dòng ghi từng sản phẩm.`);
    }
    case "nhap": {
      needCode();
      if (!ctx.lines.length) return ctx.fail(`Dùng:\n${ctx.prefix}hang nhap ${code}\ntaikhoan1|matkhau1\ntaikhoan2|matkhau2`);
      const stock = await addStock(code, ctx.lines.map((line) => line.slice(0, 5000)));
      return ctx.ok(`Đã nhập ${ctx.lines.length} sản phẩm vào [${code}]. Kho còn: ${stock}`);
    }
    case "list": {
      const products = await listProducts({ onlyActive: false });
      if (!products.length) return ctx.ok(`Chưa có hàng.\n\n${HANG_HELP(ctx.prefix)}`);
      return ctx.ok(products.map((p) => `[${p.code}] ${p.name} | ${formatMoney(p.price)} | kho ${p.stock}${p.active ? "" : " | ĐANG TẮT"}`).join("\n"));
    }
    case "gia": {
      needCode();
      const price = parseMoney(ctx.args[2]);
      if (!price) return ctx.fail(`Dùng: ${ctx.prefix}hang gia <mã> <giá>`);
      return (await updateProduct(code, { price })) ? ctx.ok(`Giá [${code}] mới: ${formatMoney(price)}`) : ctx.fail(`Không có mã ${code}.`);
    }
    case "ten": case "mota": {
      needCode();
      const value = ctx.args.slice(2).join(" ");
      if (!value) return ctx.fail(`Dùng: ${ctx.prefix}hang ${action} <mã> <nội dung>`);
      const field = action === "ten" ? { name: value.slice(0, 200) } : { description: value.slice(0, 1000) };
      return (await updateProduct(code, field)) ? ctx.ok(`Đã cập nhật [${code}].`) : ctx.fail(`Không có mã ${code}.`);
    }
    case "bat": case "tat": {
      needCode();
      return (await updateProduct(code, { active: action === "bat" ? 1 : 0 }))
        ? ctx.ok(`[${code}] đã ${action === "bat" ? "mở bán" : "tạm ngừng bán"}.`) : ctx.fail(`Không có mã ${code}.`);
    }
    case "xoakho": {
      needCode();
      return ctx.ok(`Đã xoá ${await clearStock(code)} sản phẩm chưa bán của [${code}].`);
    }
    case "xoa": {
      needCode();
      return (await deleteProduct(code)) ? ctx.ok(`Đã xoá mặt hàng [${code}].`) : ctx.fail(`Không có mã ${code}.`);
    }
    case "xem": {
      needCode();
      const p = await getProduct(code);
      if (!p) return ctx.fail(`Không có mã ${code}.`);
      return ctx.ok(`[${p.code}] ${p.name}\nGiá: ${formatMoney(p.price)}\nKho: ${p.stock}\nTrạng thái: ${p.active ? "đang bán" : "tạm ngừng"}\n${p.description}`);
    }
    default:
      return ctx.ok(HANG_HELP(ctx.prefix));
  }
}
