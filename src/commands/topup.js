import {
  getService, listServices, updateService, priceFor, quantityError, createTopupOrder, getTopupOrder, listTopupOrders,
  completeTopupOrder, cancelTopupOrder, claimTopupOrder,
} from "../database/topup.js";
import { getBankSettings } from "../services/sepay-server.js";
import { sendTransferQr } from "../services/payment-qr.js";
import { notifyLeader, notifyBuyer } from "../services/bots.js";
import { announcePaidTopup, notifyStaff, roomText } from "../services/topup-flow.js";
import { formatMoney, parseMoney } from "../utils/money.js";
import { createPriceImage } from "../utils/price-canvas.js";
import { getSetting, setSetting } from "../database/db.js";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { sendWaitingList } from "./approve.js";
import fs from "fs/promises";

const ACCOUNT = /^[A-Za-z0-9._-]{3,50}$/;
const STATUS = { unpaid: "Chờ thanh toán", paid: "Đã thanh toán, chờ giao", done: "Đã giao xong", cancelled: "Đã huỷ", expired: "Hết hạn thanh toán" };
const num = (n) => Number(n).toLocaleString("vi-VN");

export function priceTable(service, prefix, command) {
  return [
    `BẢNG GIÁ ${service.name.toUpperCase()}`,
    ...service.packages.map((p, i) => `Gói ${i + 1}: ${num(p.qty)} ${service.unit} - ${formatMoney(priceFor(service, p.qty))}`),
    `Tự nhập số lượng: từ ${num(service.min_qty)} ${service.unit}, bước ${num(service.step)}, giá ${formatMoney(service.price_per_1000)}/1.000 ${service.unit}`,
    "",
    "CÁCH MUA: nhắn riêng cho bot, ví dụ \"mua 1k xu\", hoặc gõ:",
    `${prefix}${command} <số ${service.unit}|g<số gói>> [${service.account_label}]   ví dụ: ${prefix}${command} 1k (bot gửi QR)`,
    `Trả bằng ví: thêm chữ vi, ví dụ ${prefix}${command} 1k vi`,
    `Xem đơn: ${prefix}xu check`,
  ].join("\n");
}

// After the price list, the buyer may just send "1" (package 1), "gói 3", "2k" or "5000": no prefix, no reply.
const CHOICE_MS = 10 * 60_000;
const choosing = new Map(); // "bot:thread:uid" -> { code, until }
const choiceKey = (api, message) => `${api.getBotId()}:${message.threadId}:${message.data.uidFrom}`;
const CHOICE_TEXT = /^(?:(g|goi|gói)\s*)?(\d[\d.,]*\s*k?)\s*(?:xu)?$/i;
// "0" / "tự nhập" / "khác": the next step asks for a quantity.
const CUSTOM_TEXT = /^(0|t[ựu] ?nh[ậa]p|kh[áa]c|s[ốo] ?l[ưu][ợo]ng|sl)$/i;

export function rememberChoice(ctx, code, mode = "menu") {
  const now = Date.now();
  for (const [key, c] of choosing) if (c.until < now) choosing.delete(key);
  choosing.set(choiceKey(ctx.api, ctx.message), { code, mode, until: now + CHOICE_MS });
  saveChoices();
}

// Kept in MySQL too, so a customer who saw the price list can still answer "1" after a bot restart.
let savingChoices = Promise.resolve();
function saveChoices() {
  // One write at a time, each with the latest state, so an older write never lands last.
  savingChoices = savingChoices
    .then(() => setSetting("xuChoices", Object.fromEntries(choosing)))
    .catch((error) => console.error("[xu] Không lưu được lựa chọn:", error.message));
  return savingChoices;
}
export const flushChoices = () => savingChoices;

export async function loadChoices() {
  const now = Date.now();
  for (const [key, c] of Object.entries(await getSetting("xuChoices", {}))) if (c?.until > now) choosing.set(key, c);
}

/** Cheap check before building a context: is this person choosing from a price list right now? */
export function isChoosing(api, message, text) {
  const c = choosing.get(choiceKey(api, message));
  const t = text.trim();
  return Boolean(c && c.until > Date.now() && (CHOICE_TEXT.test(t) || CUSTOM_TEXT.test(t)));
}

/**
 * After the price list: "1" / "gói 2" buys that package; "0" / "tự nhập" asks for a quantity, and the
 * next number is that many units; "2k" buys 2.000 at once. Then the order is placed and its QR sent.
 */
export async function handlePriceChoice(ctx, text) {
  const key = choiceKey(ctx.api, ctx.message);
  const state = choosing.get(key);
  if (!state) return; // already taken by a message sent right before this one
  // Take the choice now, before any await: "1" sent twice must not make two orders.
  choosing.delete(key);
  const retry = (mode = state.mode) => rememberChoice(ctx, state.code, mode);
  const service = await getService(state.code);
  if (!service?.active) return ctx.fail("Dịch vụ này đang tạm ngừng.");
  const t = text.trim();
  if (state.mode === "menu" && CUSTOM_TEXT.test(t)) {
    rememberChoice(ctx, service.code, "qty");
    return ctx.ok(`Nhập số ${service.unit} bạn muốn mua (từ ${num(service.min_qty)}, bước ${num(service.step)}).\nVí dụ: 2500 hoặc 2.5k`);
  }
  if (!CHOICE_TEXT.test(t)) { retry(); return ctx.fail(`Nhập số ${service.unit}, ví dụ 2500 hoặc 2.5k.`); }
  const [, pkgWord, rawText] = CHOICE_TEXT.exec(t);
  const raw = rawText.replace(/\s/g, "");
  // On the menu a small plain number is a package number; after "tự nhập" every number is a quantity.
  const isPackage = pkgWord || (state.mode === "menu" && /^\d+$/.test(raw) && Number(raw) >= 1 && Number(raw) <= service.packages.length);
  const quantity = isPackage ? service.packages[Number(raw) - 1]?.qty : parseMoney(raw);
  if (!quantity) { retry(); return ctx.fail(`Không có gói ${raw}. Nhắn số gói (1-${service.packages.length}) hoặc số ${service.unit}, ví dụ 2k.`); }
  const error = quantityError(service, quantity);
  if (error) { retry(); return ctx.fail(`${error}\nNhắn lại số gói hoặc số ${service.unit}.`); }
  saveChoices();
  return startTopupOrder(ctx, service, quantity, "", { fromChat: true });
}

/** Price list as an image (text price table if drawing or sending fails), with `caption` under it. */
export async function sendPriceTable(ctx, service, caption) {
  if (service.active) rememberChoice(ctx, service.code);
  let imagePath = null;
  try {
    imagePath = await createPriceImage({
      title: `BẢNG GIÁ ${service.name.toUpperCase()}`,
      subtitle: `${formatMoney(service.price_per_1000)} / 1.000 ${service.unit}`,
      cards: service.packages.map((p, i) => ({ label: `GÓI ${i + 1}`, qty: `${num(p.qty)} ${service.unit}`, price: formatMoney(priceFor(service, p.qty)) })),
      notes: [
        `Tự nhập số lượng: từ ${num(service.min_qty)} ${service.unit}, bước ${num(service.step)}`,
        `Mua: nhắn số gói (1-${service.packages.length}), hoặc nhắn 0 để tự nhập số ${service.unit}`,
        `Trả bằng ví: thêm chữ vi   |   Xem đơn: ${ctx.prefix}xu check`,
      ],
    });
    await sendMessageImageNotQuote(ctx.api, { message: caption }, ctx.message.threadId, imagePath, 0, true, false, ctx.message.type);
  } catch (error) {
    console.error("[xu] Không gửi được ảnh bảng giá, gửi chữ:", error.message);
    await ctx.ok(`${priceTable(service, ctx.prefix, "xu mua")}\n\n${caption}`);
  } finally {
    if (imagePath) await fs.unlink(imagePath).catch(() => {});
  }
}

/** !xu help: every xu command; staff and admin parts only for those who can use them. */
function xuHelp(ctx) {
  const p = ctx.prefix;
  const lines = [
    "HƯỚNG DẪN LỆNH XU",
    "",
    "KHÁCH HÀNG",
    `${p}xu - bảng giá (rồi nhắn số gói, hoặc 0 để tự nhập số xu)`,
    `${p}xu mua <số gói|số xu> [ID game] [vi] - mua ngay, vd: ${p}xu mua 2k`,
    `${p}xu check - đơn xu của bạn`,
    "Thanh toán xong, nhắn ID game (dãy số) để bot gửi cho người giao.",
  ];
  if (ctx.isAdmin) {
    lines.push(
      "",
      "NHÓM GIAO XU",
      `${p}xu add box - gõ trong nhóm giao xu: nhóm nhận đơn đã thanh toán + ID game (tag @All)`,
      `${p}xu box off - tắt gửi đơn vào nhóm`,
      `${p}xu don - đơn chờ giao | ${p}xu tatca - tất cả đơn`,
      `${p}xu nhan <mã> - nhận đơn | ${p}xu xong <mã> - báo giao xong`,
      `${p}xu xem <mã> | ${p}xu huy <mã> <lý do> - huỷ + hoàn tiền`,
      "",
      "DUYỆT ĐƠN CHUYỂN KHOẢN",
      `${p}xu check - danh sách đơn chờ có số thứ tự, rồi nhắn số (vd 1), "all" hoặc "huỷ all"`,
      `${p}duyet <mã> | ${p}duyet huy <mã> | ${p}duyet all | ${p}duyet lichsu`,
      "",
      "CÀI ĐẶT",
      `${p}xu caidat - xem cài đặt`,
      `${p}xu gia <giá/1.000> | ${p}xu goi <số gói> <giá> | ${p}xu goi add|remove <số lượng> [giá]`,
      `${p}xu min|max|buoc <số lượng>`,
      `${p}xu room <nội dung> - room báo cho khách`,
      `${p}xu bat | ${p}xu tat - mở / tạm ngừng bán`,
      `${p}log on - gõ trong nhóm muốn nhận log đơn/thanh toán của leader`,
    );
  }
  return lines.join("\n");
}

const STAFF_ACTIONS = ["don", "cho", "tatca", "xem", "nhan", "xong", "huy"];
const CONFIG_ACTIONS = ["caidat", "gia", "goi", "min", "max", "buoc", "room", "box", "bat", "tat"];

/**
 * One command for everything about coins: !xu (bảng giá) | mua <số> | check | staff: don/xem/nhan/xong/huy/tatca
 * | admin: caidat/gia/goi/min/max/buoc/room/box/bat/tat. "!xu 1k" also buys.
 */
export async function xuCommand(ctx, code = "WEPLAY") {
  const [raw = "", ...rest] = ctx.args;
  const action = raw.toLowerCase();
  const withArgs = (args) => ({ ...ctx, args });
  if (action === "help" || action === "huongdan") return ctx.ok(xuHelp(ctx));
  if (action === "mua") return topupCommand(withArgs(rest), code, "xu mua");
  // Admins: numbered list of orders waiting for a transfer, then answer a number to approve. Others: own orders.
  if (action === "check") return ctx.isAdmin ? sendWaitingList(ctx) : topupOrdersCommand(withArgs(["cua-toi"]));
  // "!xu add box" (typed in the deliverers' group): same as "!xu box", that group gets paid orders and game IDs.
  if (action === "add" && (rest[0] || "").toLowerCase() === "box") {
    if (!ctx.isAdmin) return ctx.fail("Bạn không có quyền dùng lệnh này.");
    return serviceConfigCommand(withArgs(["box", code, ...rest.slice(1)]));
  }
  if (STAFF_ACTIONS.includes(action)) return topupOrdersCommand(withArgs([action === "don" ? "cho" : action, ...rest]));
  if (CONFIG_ACTIONS.includes(action)) {
    if (!ctx.isAdmin) return ctx.fail("Bạn không có quyền dùng lệnh này.");
    return serviceConfigCommand(withArgs(action === "caidat" ? ["list"] : [action, code, ...rest]));
  }
  if (action) return topupCommand(ctx, code, "xu mua");
  const p = ctx.prefix;
  const staff = ctx.isAdmin ? [
    "", "QUẢN LÝ ĐƠN: " + `${p}xu don | xem <mã> | nhan <mã> | xong <mã> | huy <mã> <lý do> | tatca`,
    "CÀI ĐẶT: " + `${p}xu caidat | gia | goi | min | max | buoc | room | add box | bat | tat`,
  ] : [];
  return topupCommand(withArgs([]), code, "xu mua", staff.join("\n"));
}

/** "g3" -> package 3; "7500", "7.5k", "1k" -> units. */
export function parseQuantity(service, text) {
  const pkg = /^g(?:oi)?(\d+)$/i.exec(text || "");
  if (pkg) return service.packages[Number(pkg[1]) - 1]?.qty ?? null;
  // "!xu mua 3": a small plain number is a package number, as the price list says.
  if (/^\d+$/.test(text || "") && Number(text) >= 1 && Number(text) <= service.packages.length) return service.packages[Number(text) - 1].qty;
  return parseMoney(text);
}

const orderLine = (o, service) =>
  `#${o.id} | ${num(o.quantity)} ${service?.unit || ""} ${o.service_code}${o.account ? ` | ID ${o.account}` : ""} | ${formatMoney(o.amount)} | ${STATUS[o.status] || o.status}${o.claimed_name ? ` | ${o.claimed_name} nhận` : ""}`;

/**
 * Places a coin order and replies with a QR for its exact price; the SePay webhook turns the
 * transfer into a paid order. The wallet is used only when asked (useWallet) or when no bank is set up.
 */
export async function startTopupOrder(ctx, service, quantity, account = "", { useWallet = false, fromChat = false } = {}) {
  const qtyError = quantityError(service, quantity);
  if (qtyError) return ctx.fail(qtyError);
  if (account && !ACCOUNT.test(account)) return ctx.fail(`${service.account_label} không hợp lệ.`);
  // An order is placed (any way): the price-list choice is over, so the next number is a game ID, not a quantity.
  if (choosing.delete(choiceKey(ctx.api, ctx.message))) saveChoices();
  const base = { uid: ctx.uid, name: ctx.name, service, quantity, account, threadId: ctx.message.threadId, threadType: ctx.message.type };
  const what = `${num(quantity)} ${service.unit} ${service.name}${account ? `\n${service.account_label}: ${account}` : ""}`;
  const bank = await getBankSettings();
  const bankReady = Boolean(bank.bankCode && bank.accountNumber && bank.apiKey);
  // A guess from chat never spends wallet money; the customer confirms by typing the command.
  if (fromChat && !bankReady) {
    return ctx.ok(`${what} = ${formatMoney(priceFor(service, quantity))}.\nĐể mua bằng ví, gõ: ${ctx.prefix}xu mua ${quantity} vi`);
  }
  if (useWallet || !bankReady) {
    try {
      const paid = await createTopupOrder({ ...base, payFromWallet: true });
      await ctx.ok(`Đã trừ ${formatMoney(paid.amount)} trong ví (còn ${formatMoney(paid.balance)}) cho ${what}.`);
      await announcePaidTopup(await getTopupOrder(paid.id), { via: "ví" });
      return;
    } catch (error) {
      if (error.code !== "INSUFFICIENT") throw error;
      if (!bankReady) {
        return ctx.fail(`${what}\nGiá: ${formatMoney(priceFor(service, quantity))}. Số dư chưa đủ, nạp thêm: ${ctx.prefix}nap <số tiền>`);
      }
    }
  }
  const order = await createTopupOrder({ ...base, payFromWallet: false });
  await notifyLeader(ctx.api, `ĐƠN XU CHỜ THANH TOÁN #${order.id}\nKhách: ${ctx.name || ctx.uid}\n${what}\nCần chuyển: ${formatMoney(order.amount)}`);
  return sendTransferQr(ctx, bank, {
    amount: order.amount,
    content: `${bank.topupPrefix}${order.id}`,
    title: `ĐƠN #${order.id}: ${what} = ${formatMoney(order.amount)}`,
    footer: "Quét QR, chuyển ĐÚNG số tiền và nội dung trong 30 phút. Bot tự xác nhận khi nhận được tiền.",
  });
}

/** !xu mua: price table (and remembers the buyer is choosing), or buy "<qty|gN> [account id]". */
export async function topupCommand(ctx, code, command, extra = "") {
  const service = await getService(code);
  // Admins still reach the settings menu while the service is off.
  if (!service || (!service.active && !extra)) return ctx.fail("Dịch vụ này đang tạm ngừng.");
  if (!ctx.args.length) return sendPriceTable(ctx, service, `Bạn muốn mua bao nhiêu ${service.unit}?\nNhắn số gói (1-${service.packages.length}) hoặc nhắn 0 để tự nhập số ${service.unit}, bot gửi QR thanh toán ngay.${service.active ? "" : "\n(Đang tạm ngừng bán)"}${extra ? `\n${extra}` : ""}`);
  if (!service.active) return ctx.fail("Dịch vụ này đang tạm ngừng.");
  const quantity = parseQuantity(service, ctx.args[0]);
  if (!quantity) return ctx.fail(`Số lượng hoặc gói không hợp lệ.\n\n${priceTable(service, ctx.prefix, command)}`);
  // "vi"/"ví" anywhere after the quantity pays from the wallet instead of a QR.
  const rest = ctx.args.slice(1);
  const useWallet = rest.some((a) => /^v[iíì]$/i.test(a));
  return startTopupOrder(ctx, service, quantity, rest.find((a) => !/^v[iíì]$/i.test(a)) || "", { useWallet });
}

/** Is this group the deliverers' group of some service? */
export async function isStaffGroup(threadId) {
  return (await listServices()).some((s) => s.staff_group && String(s.staff_group) === String(threadId));
}

// "nhận 9", "nhận đơn #9", "xong 9 ghi chú", or a bare "nhận"/"xong" (code then comes from the quoted order message).
const STAFF_WORDS = /^(nh[ậa]n|xong)(?:\s+đ[ơo]n)?(?:\s*#?(\d+)(?:\s+([\s\S]*))?)?$/iu;
// NFC: some keyboards send "nhận" as base letters + combining marks, which the pattern would miss.
const staffText = (text) => String(text).normalize("NFC").trim();
export const isStaffWord = (text) => STAFF_WORDS.test(staffText(text));

/** "nhận 9" / "xong 9 [ghi chú]" typed in the deliverers' group, same as "!xu nhan 9" / "!xu xong 9". */
export async function handleStaffWord(ctx, text, quoted = "") {
  const [, word, idText, note = ""] = STAFF_WORDS.exec(staffText(text));
  const id = idText || /#(\d+)/.exec(quoted)?.[1];
  if (!id) return ctx.fail(`Thiếu mã đơn. Nhắn "nhận <mã>", ví dụ: nhận 19, hoặc trả lời tin báo đơn của bot bằng "nhận".`);
  const action = /^x/i.test(word) ? "xong" : "nhan";
  return topupOrdersCommand({ ...ctx, args: [action, id, ...note.split(/\s+/).filter(Boolean)] });
}

/** Staff of a service may handle its orders from inside the deliverers' group. */
async function canHandle(ctx, order) {
  if (ctx.isAdmin) return true;
  const service = await getService(order.service_code);
  return ctx.isGroup && service?.staff_group && String(ctx.message.threadId) === String(service.staff_group);
}

/** !xu check / don / nhan…: buyers see their orders; admins and the deliverers' group handle the queue. */
export async function topupOrdersCommand(ctx) {
  const [rawAction = "", idText = ""] = ctx.args;
  const action = rawAction.toLowerCase();
  const id = Number(idText);
  const services = Object.fromEntries((await listServices()).map((s) => [s.code, s]));
  const order = id ? await getTopupOrder(id) : null;
  const staffHere = order ? await canHandle(ctx, order) : ctx.isAdmin || (ctx.isGroup && Object.values(services).some((s) => s.staff_group === String(ctx.message.threadId)));

  if (!staffHere || action === "cua-toi") {
    const orders = await listTopupOrders({ uid: ctx.uid, limit: 10 });
    return ctx.ok(orders.length ? `ĐƠN XU CỦA BẠN\n${orders.map((o) => orderLine(o, services[o.service_code])).join("\n")}` : "Bạn chưa có đơn xu nào.");
  }
  if (["xem", "nhan", "xong", "huy"].includes(action) && !order) {
    return ctx.fail(id ? "Không có đơn này." : `Thiếu mã đơn. Ví dụ: ${ctx.prefix}xu ${action} 12`);
  }
  const note = ctx.args.slice(2).join(" ");

  switch (action) {
    case "": case "cho": {
      const orders = await listTopupOrders({ status: "paid", limit: 30 });
      return ctx.ok(orders.length
        ? `ĐƠN XU CHỜ GIAO (${orders.length})\n${orders.map((o) => `${orderLine(o, services[o.service_code])} | khách ${o.name}`).join("\n")}\n\n${ctx.prefix}xu nhan <mã> | xong <mã> | huy <mã> <lý do> | xem <mã> | tatca`
        : "Không có đơn xu nào đang chờ giao.");
    }
    case "tatca": {
      const orders = await listTopupOrders({ limit: 30 });
      return ctx.ok(orders.length ? orders.map((o) => orderLine(o, services[o.service_code])).join("\n") : "Chưa có đơn xu nào.");
    }
    case "xem":
      return ctx.ok(`${orderLine(order, services[order.service_code])}\nKhách: ${order.name || order.uid}\nGhi chú: ${order.note || "-"}`);
    case "nhan": {
      if (!(await claimTopupOrder(id, ctx.uid, ctx.name))) {
        return ctx.fail(order.claimed_name ? `Đơn #${id} đã có ${order.claimed_name} nhận.` : `Đơn #${id} không ở trạng thái chờ giao.`);
      }
      const room = services[order.service_code]?.room;
      // The buyer learns the room here, once someone is actually coming.
      await notifyBuyer(order, `Đơn #${id} đã có người nhận.\n${roomText(services[order.service_code])}`);
      return ctx.ok(`${ctx.name} đã nhận đơn #${id}${room ? `, vào room ${room} giao` : ""} ${num(order.quantity)} ${services[order.service_code]?.unit || ""} cho khách ${order.name}.`);
    }
    case "xong": {
      if (order.claimed_by && order.claimed_by !== ctx.uid && !ctx.isAdmin) return ctx.fail(`Đơn #${id} do ${order.claimed_name} nhận.`);
      if (!(await completeTopupOrder(id, note))) return ctx.fail("Chỉ hoàn tất được đơn đã thanh toán.");
      const service = services[order.service_code];
      await notifyBuyer(order, `ĐƠN #${id} ĐÃ GIAO XONG\n${num(order.quantity)} ${service?.unit || ""}${order.account ? ` vào ${service?.account_label || "ID"} ${order.account}` : ""}.${note ? `\n${note}` : ""}\nCảm ơn bạn đã mua hàng!`);
      await notifyLeader(ctx.api, `Đơn xu #${id} đã giao xong bởi ${ctx.name || ctx.uid}.`);
      return ctx.ok(`Đã hoàn tất đơn #${id} và báo cho khách.`);
    }
    case "huy": {
      if (!ctx.isAdmin) return ctx.fail("Chỉ admin được huỷ đơn.");
      const { refunded } = await cancelTopupOrder(id, note);
      await notifyBuyer(order, `ĐƠN #${id} ĐÃ BỊ HUỶ${note ? `\nLý do: ${note}` : ""}${refunded ? `\nĐã hoàn ${formatMoney(refunded)} vào ví của bạn (${ctx.prefix}vi).` : ""}`, false);
      return ctx.ok(`Đã huỷ đơn #${id}${refunded ? `, hoàn ${formatMoney(refunded)} vào ví khách` : ""}.`);
    }
    default:
      return ctx.fail(`Dùng: ${ctx.prefix}xu [don | tatca | xem <mã> | nhan <mã> | xong <mã> [ghi chú] | huy <mã> <lý do>]`);
  }
}

/** !xu caidat/gia/goi/… (admin, via xuCommand): prices, packages, limits, room and deliverers' group. */
export async function serviceConfigCommand(ctx) {
  const p = ctx.prefix;
  const [rawAction = "list", rawCode = "", ...rest] = ctx.args;
  const action = rawAction.toLowerCase();
  const help = [
    "CÀI ĐẶT XU",
    `${p}xu caidat - xem cài đặt`,
    `${p}xu gia <giá cho 1.000>   ví dụ: ${p}xu gia 22000`,
    `${p}xu goi add <số lượng> [giá riêng]   ví dụ: ${p}xu goi add 200000 4200k`,
    `${p}xu goi remove <số lượng>`,
    `${p}xu goi <số gói> <giá>   ví dụ: ${p}xu goi 1 20k (0 = về giá theo 1.000)`,
    `${p}xu min|max|buoc <số lượng>`,
    `${p}xu room <số room>   (khách được báo vào room này)`,
    `${p}xu add box   (gõ trong nhóm giao xu: nhóm nhận đơn đã thanh toán + ID game khách gửi)`,
    `${p}xu box [id nhóm|off]`,
    `${p}xu bat|tat - mở/tạm ngừng bán`,
  ].join("\n");
  if (action === "list") {
    const services = await listServices();
    return ctx.ok(services.map((s) => [
      priceTable(s, p, "xu mua").split("\n").slice(0, s.packages.length + 2).join("\n"),
      `Mã: ${s.code} | ${s.active ? "đang bán" : "đang tắt"} | Room: ${s.room || "(chưa đặt)"} | Nhóm giao: ${s.staff_group || "(chưa đặt)"}`,
    ].join("\n")).join("\n\n") || help);
  }
  const code = rawCode.toUpperCase();
  const service = await getService(code);
  if (!service) return ctx.fail(`Không có dịch vụ ${code || "?"}.\n\n${help}`);
  const amountArg = parseMoney(rest[0]);
  switch (action.toLowerCase()) {
    case "gia":
      if (!amountArg) return ctx.fail(help);
      await updateService(code, { price_per_1000: amountArg });
      return ctx.ok(`Giá ${service.name}: ${formatMoney(amountArg)} / 1.000 ${service.unit}`);
    case "min": case "max": case "buoc": {
      if (!amountArg) return ctx.fail(help);
      await updateService(code, { [{ min: "min_qty", max: "max_qty", buoc: "step" }[action]]: amountArg });
      return ctx.ok(`Đã cập nhật ${action} = ${num(amountArg)} ${service.unit}.`);
    }
    case "room": {
      const room = rest.join(" ").slice(0, 100);
      await updateService(code, { room });
      return ctx.ok(room ? `Khách mua ${service.name} sẽ được báo vào room ${room}.` : "Đã bỏ room.");
    }
    case "box": {
      const arg = (rest[0] || "").toLowerCase();
      const group = arg === "off" ? "" : /^\d{5,30}$/.test(arg) ? arg : ctx.isGroup ? String(ctx.message.threadId) : null;
      if (group === null) return ctx.fail(`Gõ lệnh này trong nhóm giao xu, hoặc ${p}xu box <id nhóm>`);
      await updateService(code, { staff_group: group });
      if (group) await notifyStaff({ staff_group: group }, `Nhóm này sẽ nhận đơn ${service.name} đã thanh toán và ID game khách gửi.\nNhận đơn: nhắn "nhận <mã>" | Giao xong: nhắn "xong <mã>"`);
      return ctx.ok(group ? `Đã chọn nhóm giao ${service.name}: ${group}` : "Đã tắt báo nhóm giao.");
    }
    case "bat": case "tat":
      await updateService(code, { active: action === "bat" ? 1 : 0 });
      return ctx.ok(`${service.name} đã ${action === "bat" ? "mở bán" : "tạm ngừng"}.`);
    case "goi": {
      const op = (rest[0] || "").toLowerCase();
      // !xu goi <số gói> <giá>: own price for that package (0 = back to the per-1.000 price).
      if (/^\d+$/.test(op) && Number(op) >= 1 && Number(op) <= service.packages.length && rest[1] !== undefined) {
        const reset = rest[1] === "0";
        const price = reset ? null : parseMoney(rest[1]);
        if (!reset && !price) return ctx.fail(help);
        const packages = service.packages.map((pkg, i) => (i === Number(op) - 1 ? (price ? { qty: pkg.qty, price } : pkg.qty) : (pkg.price ? pkg : pkg.qty)));
        await updateService(code, { packages });
        const updated = await getService(code);
        return ctx.ok(`Gói ${op} (${num(updated.packages[Number(op) - 1].qty)} ${service.unit}): ${formatMoney(priceFor(updated, updated.packages[Number(op) - 1].qty))}\n\n${priceTable(updated, p, "xu mua")}`);
      }
      const qty = parseMoney(rest[1]);
      if (!["add", "remove"].includes(op) || !qty) return ctx.fail(help);
      let packages = service.packages.filter((pkg) => pkg.qty !== qty);
      if (op === "add") packages.push({ qty, price: parseMoney(rest[2]) || null });
      packages = packages.sort((a, b) => a.qty - b.qty).map((pkg) => (pkg.price ? pkg : pkg.qty));
      await updateService(code, { packages });
      return ctx.ok(priceTable(await getService(code), p, "xu mua"));
    }
    default:
      return ctx.ok(help);
  }
}
