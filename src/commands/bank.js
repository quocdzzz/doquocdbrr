import fs from "fs/promises";
import { db } from "../database/db.js";
import { isAdmin } from "../database/admins.js";
import { getUserInfoData } from "../services/group-settings.js";
import { createAccountCard } from "../utils/card-canvas.js";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { getBalance, adjustBalance, getTransactions, rememberName } from "../database/wallet.js";
import {
  getBankSettings, saveBankSettings, sepayAccounts, listSepayLogs, syncSepayTransactions, getSepayRuntimeStats,
} from "../services/sepay-server.js";
import { sendTransferQr } from "../services/payment-qr.js";
import { notifyLeader, notifyUser, getMainApi } from "../services/bots.js";
import { webLoginUrl } from "../services/web-shop.js";
import {
  configuredWebBase, effectiveWebBase, tunnelStatus, restartTunnel, stopTunnel, checkDomainConnectivity,
} from "../services/web-tunnel.js";
import { readConfig, updateConfig } from "../utils/io-json.js";
import { formatMoney, parseMoney } from "../utils/money.js";
import { targetOf } from "./index.js";

// Public base of the webhook: configured webUrl/webhookUrl, else active tunnel or raw port.
const webhookBase = (ctx) => {
  const cfg = ctx.api?.botConfig || readConfig();
  return configuredWebBase(cfg) || effectiveWebBase(cfg) || `http://<IP hoặc tên miền>:${cfg.sepayPort || 3457}`;
};

function applyConfigChanges(ctx, changes) {
  updateConfig(changes);
  if (ctx.api?.botConfig) Object.assign(ctx.api.botConfig, changes);
  const main = getMainApi();
  if (main?.botConfig) Object.assign(main.botConfig, changes);
}

const TYPE_NAMES = { deposit: "Nạp", buy: "Mua hàng", rent: "Thuê bot", admin: "Admin", topup: "Mua xu", refund: "Hoàn tiền" };

/** Admin: bank set | key | prefix | info | sepay | domain | tunnel | token | sync | log | check */
export async function bankCommand(ctx) {
  const action = (ctx.args[0] || "info").toLowerCase();
  const bank = await getBankSettings();
  const save = (changes) => saveBankSettings({ ...bank, ...changes });

  if (action === "set") {
    const [bankCode, accountNumber, ...nameParts] = ctx.args.slice(1);
    const accountName = nameParts.join(" ").toUpperCase();
    if (!bankCode || !/^\d{4,30}$/.test(accountNumber || "") || !accountName) {
      return ctx.fail(`Dùng: ${ctx.prefix}bank set <mã NH> <số TK> <tên chủ TK>\nVí dụ: ${ctx.prefix}bank set MB 0123456789 NGUYEN VAN A\nMã NH theo VietQR: MB, VCB, ACB, TCB, ICB (VietinBank), BIDV, TPB...`);
    }
    await save({ bankCode: bankCode.toUpperCase(), accountNumber, accountName });
    return ctx.ok(`Đã lưu tài khoản nhận tiền:\n${bankCode.toUpperCase()} - ${accountNumber} - ${accountName}`);
  }
  if (action === "key") {
    const apiKey = ctx.args[1] || "";
    if (apiKey.length < 12) return ctx.fail(`Dùng: ${ctx.prefix}bank key <API key webhook SePay> (ít nhất 12 ký tự)`);
    await save({ apiKey });
    // Do not echo the key back into a chat others may read.
    return ctx.ok("Đã lưu API key SePay. Nên xoá tin nhắn chứa key vừa gửi.");
  }
  if (action === "domain" || action === "url") {
    const raw = (ctx.args[1] || "").trim();
    if (!raw) {
      const cfg = ctx.api?.botConfig || readConfig();
      return ctx.ok([
        `Tên miền cấu hình: ${configuredWebBase(cfg) || "(chưa cài)"}`,
        `URL web đang hoạt động: ${effectiveWebBase(cfg) || "(chưa sẵn sàng)"}`,
        `Đổi tên miền: ${ctx.prefix}bank domain <tenmien.click>`,
      ].join("\n"));
    }
    let cleanUrl;
    try {
      const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      cleanUrl = new URL(withProto).toString().replace(/\/+$/, "");
    } catch {
      return ctx.fail(`Tên miền / URL không hợp lệ.\nVí dụ: ${ctx.prefix}bank domain thuebotzalodoquoc.click`);
    }
    applyConfigChanges(ctx, { webUrl: cleanUrl, webhookUrl: cleanUrl });
    const cfg = readConfig();
    if (cfg.tunnel && cfg.tunnelToken) {
      restartTunnel(Number(cfg.sepayPort) || 3457, { token: cfg.tunnelToken, publicUrl: cleanUrl });
    }
    return ctx.ok([
      `Đã lưu tên miền website & webhook: ${cleanUrl}`,
      `Link khai báo Webhook trên SePay: ${cleanUrl}/sepay`,
      cfg.tunnel && !cfg.tunnelToken ? "Lưu ý: chưa cài Cloudflare Tunnel Token (lệnh bank tunnel <token>), bot vẫn chạy tạm Quick Tunnel." : "",
    ].filter(Boolean).join("\n"));
  }
  if (action === "tunnel") {
    const sub = (ctx.args[1] || "status").trim();
    const lower = sub.toLowerCase();
    const cfg = { ...readConfig(), ...(ctx.api?.botConfig || {}) };
    const port = Number(cfg.sepayPort) || 3457;
    if (lower === "status") {
      const st = tunnelStatus();
      const base = configuredWebBase(cfg);
      return ctx.ok([
        "TRẠNG THÁI CLOUDFLARE TUNNEL",
        `Chế độ: ${st.mode === "named" ? "Named Tunnel (tên miền riêng)" : st.mode === "quick" ? "Quick Tunnel (tạm)" : "Tắt"}`,
        `Tiến trình: ${st.running ? "đang chạy" : "không chạy"} | Kết nối: ${st.connected ? "ĐÃ KẾT NỐI" : "chưa kết nối"}`,
        `URL hiện tại: ${st.url || "(chưa có)"}`,
        `Tên miền cấu hình: ${base || "(chưa đặt)"}`,
        st.lastError ? `Lỗi gần nhất: ${st.lastError}` : "",
        "",
        `Cài Named Tunnel: ${ctx.prefix}bank tunnel <CF_TUNNEL_TOKEN>`,
        `Chuyển Quick Tunnel: ${ctx.prefix}bank tunnel quick | Tắt: ${ctx.prefix}bank tunnel off`,
      ].filter(Boolean).join("\n"));
    }
    if (lower === "off") {
      applyConfigChanges(ctx, { tunnel: false });
      stopTunnel();
      return ctx.ok("Đã tắt Cloudflare Tunnel. Web dùng trực tiếp webUrl trong config.json.");
    }
    if (lower === "quick") {
      applyConfigChanges(ctx, { tunnel: true, tunnelToken: "" });
      restartTunnel(port, { token: "", publicUrl: "" });
      return ctx.ok("Đã chuyển sang Cloudflare Quick Tunnel miễn phí (tên miền tạm trycloudflare.com).");
    }
    if (sub.length < 20) return ctx.fail(`Token Cloudflare Tunnel không hợp lệ.\nDùng: ${ctx.prefix}bank tunnel <token> | quick | off | status`);
    applyConfigChanges(ctx, { tunnel: true, tunnelToken: sub });
    const pub = configuredWebBase(readConfig());
    const started = restartTunnel(port, { token: sub, publicUrl: pub });
    return ctx.ok([
      "Đã lưu Cloudflare Named Tunnel Token. Nên xoá tin nhắn chứa token vừa gửi.",
      started ? `Đang kết nối Named Tunnel tới ${pub || "(domain trên Cloudflare)"}...` : "Không tìm thấy binary cloudflared.",
    ].join("\n"));
  }
  if (action === "token") {
    const tok = (ctx.args[1] || "").trim();
    if (!tok) return ctx.fail(`Dùng: ${ctx.prefix}bank token <SePay User API Token> | off\n(Dùng để bot tự đối soát giao dịch mỗi 25s làm dự phòng ngoài webhook.)`);
    if (tok.toLowerCase() === "off") {
      await save({ userApiToken: "" });
      return ctx.ok("Đã tắt đối soát dự phòng SePay API Token.");
    }
    if (tok.length < 12) return ctx.fail("SePay API Token quá ngắn (ít nhất 12 ký tự).");
    await save({ userApiToken: tok });
    const sync = await syncSepayTransactions({ bank: { ...bank, userApiToken: tok } });
    return ctx.ok([
      "Đã lưu SePay User API Token (bật đối soát dự phòng). Nên xoá tin nhắn chứa token vừa gửi.",
      `Kiểm tra ngay: lấy ${sync.fetched} giao dịch, cộng mới ${sync.credited}${sync.errors.length ? ` (lỗi: ${sync.errors.join("; ")})` : ""}.`,
    ].join("\n"));
  }
  if (action === "sync") {
    const sync = await syncSepayTransactions({ bank });
    if (!sync.checkedAccounts) return ctx.fail(`Chưa cài SePay User API Token.\nCài bằng: ${ctx.prefix}bank token <API_Token_tu_my.sepay.vn>`);
    return ctx.ok([
      "ĐỒNG BỘ SEPAY API",
      `Tài khoản kiểm tra: ${sync.checkedAccounts} | Giao dịch đọc được: ${sync.fetched}`,
      `Đã cộng mới: ${sync.credited} | Bỏ qua (đã xử lý / không phải tiền vào): ${sync.skipped}`,
      sync.errors.length ? `Lỗi: ${sync.errors.join("; ")}` : "",
    ].filter(Boolean).join("\n"));
  }
  if (action === "log" || action === "logs") {
    const limit = Math.min(20, Math.max(1, Number(ctx.args[1]) || 10));
    const rows = await listSepayLogs(limit);
    if (!rows.length) return ctx.ok("Chưa có nhật ký webhook SePay nào.");
    const lines = rows.map((r) => {
      const t = new Date(r.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
      return `• ${t} | ${r.status} | #${r.tx_id || "-"} | ${r.amount ? formatMoney(r.amount) : "-"} | ${r.content || r.note || "-"}`;
    });
    return ctx.ok(`NHẬT KÝ SEPAY (${rows.length} gần nhất)\n${lines.join("\n")}`);
  }
  if (action === "check") {
    const cfg = { ...readConfig(), ...(ctx.api?.botConfig || {}) };
    const d = await checkDomainConnectivity(cfg);
    return ctx.ok([
      "KIỂM TRA KẾT NỐI WEB & SEPAY",
      `Chẩn đoán: ${d.diagnosis}`,
      `• Local server: ${d.localHealth?.ok ? "OK (200)" : "Lỗi"}`,
      `• Tên miền (${d.hostname || "-"}): ${d.dns?.resolved ? `DNS OK (${d.dns.records.join(", ")})` : `Chưa có DNS (${d.dns?.error || "?"})`}`,
      d.dns?.nameservers?.length ? `• Nameserver: ${d.dns.nameservers.join(", ")}` : "",
      d.publicHealth ? `• HTTPS /health: ${d.publicHealth.ok ? "OK (200)" : (d.publicHealth.error || `HTTP ${d.publicHealth.status}`)}` : "",
      d.publicSepay ? `• HTTPS /sepay: ${d.publicSepay.ok ? "OK (200)" : (d.publicSepay.error || `HTTP ${d.publicSepay.status}`)}` : "",
      d.tunnelHealth ? `• Tunnel tạm: ${d.tunnelHealth.ok ? `OK (${d.effective})` : "Chưa sẵn sàng"}` : "",
    ].filter(Boolean).join("\n"));
  }
  if (action === "sepay") {
    // Extra SePay accounts: each has its own API key and bank account, all post to the same link.
    const op = (ctx.args[1] || "list").toLowerCase();
    const accounts = bank.accounts || [];
    const base = webhookBase(ctx);
    const usage = `Dùng:\n${ctx.prefix}bank sepay add <tên> <số TK> <API key>\n${ctx.prefix}bank sepay remove <tên>\n${ctx.prefix}bank sepay list`;
    if (op === "add") {
      const [name = "", accountNumber = "", apiKey = ""] = ctx.args.slice(2);
      if (!/^[\w-]{1,40}$/.test(name) || name === "chinh" || !/^\d{4,30}$/.test(accountNumber) || apiKey.length < 12) return ctx.fail(usage);
      if (sepayAccounts(bank).some((a) => a.apiKey === apiKey && a.name !== name)) return ctx.fail("API key này đã được dùng cho tài khoản khác.");
      await save({ accounts: [...accounts.filter((a) => a.name !== name), { name, accountNumber, apiKey }] });
      return ctx.ok([
        `Đã thêm tài khoản SePay "${name}" (STK ${accountNumber}). Nên xoá tin nhắn chứa API key vừa gửi.`,
        "",
        "Trên tài khoản SePay đó, vào Tích hợp Webhooks > Thêm webhook:",
        `- URL: ${base}/sepay/${name}`,
        "- Kiểu xác thực: API Key, dán đúng API key vừa nhập",
        "- Sự kiện: tiền vào; tài khoản: STK trên",
      ].join("\n"));
    }
    if (op === "remove") {
      const name = ctx.args[2] || "";
      if (!accounts.some((a) => a.name === name)) return ctx.fail(`Không có tài khoản SePay "${name}".`);
      await save({ accounts: accounts.filter((a) => a.name !== name) });
      return ctx.ok(`Đã xoá tài khoản SePay "${name}".`);
    }
    const list = sepayAccounts(bank).map((a) => `- ${a.name}: STK ${a.accountNumber || "(mọi STK)"} | link ${base}/sepay${a.name === "chinh" ? "" : `/${a.name}`}`);
    return ctx.ok(`TÀI KHOẢN SEPAY NHẬN WEBHOOK\n${list.join("\n") || "(chưa có)"}\n\n${usage}`);
  }
  if (action === "prefix") {
    const prefix = (ctx.args[1] || "").toUpperCase();
    if (!/^[A-Z]{2,10}$/.test(prefix)) return ctx.fail(`Dùng: ${ctx.prefix}bank prefix <2-10 chữ cái>, ví dụ NAP`);
    await save({ prefix });
    return ctx.ok(`Nội dung chuyển khoản sẽ là: ${prefix}<uid>`);
  }
  if (action === "info") {
    const cfg = { ...readConfig(), ...(ctx.api?.botConfig || {}) };
    const base = webhookBase(ctx);
    const effective = effectiveWebBase(cfg);
    const st = tunnelStatus();
    const rt = getSepayRuntimeStats();
    const tunnelDesc = st.mode === "named"
      ? `Named Tunnel (${st.connected ? "đã kết nối" : "đang kết nối"})`
      : st.mode === "quick"
        ? `Quick Tunnel tạm (${st.connected ? effective || "đã kết nối" : "đang khởi động"})`
        : cfg.tunnel ? "Chưa bật tiến trình tunnel" : "Tắt (chạy trực tiếp tên miền)";
    return ctx.ok([
      "CÀI ĐẶT NGÂN HÀNG / SEPAY",
      `Ngân hàng: ${bank.bankCode || "(chưa cài)"}`,
      `Số TK: ${bank.accountNumber || "(chưa cài)"}`,
      `Chủ TK: ${bank.accountName || "(chưa cài)"}`,
      `API key SePay: ${bank.apiKey ? "đã cài" : "(chưa cài)"}`,
      `SePay User API Token (dự phòng): ${bank.userApiToken ? "đã bật" : "(chưa cài)"}`,
      `Nội dung CK: ${bank.prefix}<uid> | ${bank.topupPrefix}<mã> | ${bank.orderPrefix}<mã>`,
      `Tên miền Web: ${configuredWebBase(cfg) || "(chưa cài)"}`,
      `Webhook cần khai trên SePay: ${base}/sepay (kiểu xác thực: API Key)`,
      `Cloudflare Tunnel: ${tunnelDesc}`,
      rt.lastWebhookAt ? `Webhook gần nhất: ${new Date(rt.lastWebhookAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} (${rt.lastWebhookStatus})` : "",
      `Tài khoản SePay thêm: ${(bank.accounts || []).map((a) => a.name).join(", ") || "(không)"}`,
      "",
      `Lệnh: ${ctx.prefix}bank set | key | prefix | info | sepay | domain | tunnel | token | sync | log | check`,
    ].filter(Boolean).join("\n"));
  }
  return ctx.fail(`Dùng: ${ctx.prefix}bank set | key | prefix | info | sepay | domain | tunnel | token | sync | log | check`);
}

/** User: nap [số tiền] -> bank info + VietQR with the transfer content that credits this user. */
export async function napCommand(ctx) {
  const bank = await getBankSettings();
  if (!bank.bankCode || !bank.accountNumber) return ctx.fail("Admin chưa cài tài khoản ngân hàng.");
  // Without the webhook key no transfer can be credited automatically, so do not promise it.
  if (!bank.apiKey) return ctx.fail("Shop chưa bật nạp tự động. Liên hệ admin để nạp tiền.");
  const amount = ctx.args[0] ? parseMoney(ctx.args[0]) : null;
  if (ctx.args[0] && !amount) return ctx.fail(`Số tiền không hợp lệ. Ví dụ: ${ctx.prefix}nap 50k`);
  await rememberName(ctx.uid, ctx.name);
  await sendTransferQr(ctx, bank, {
    amount, content: `${bank.prefix}${ctx.uid}`, title: "NẠP TIỀN VÀO VÍ",
    footer: "Ghi ĐÚNG nội dung chuyển khoản. Tiền vào ví tự động sau 1-2 phút.",
  });
}

/** !web: private login link to the website (same wallet, deposits, xu orders and top as the bot). The link is a password: never posted in a group. */
export async function webCommand(ctx) {
  await rememberName(ctx.uid, ctx.name);
  const link = await webLoginUrl(ctx.api, ctx.uid);
  if (!link) {
    return ctx.fail(ctx.api.botConfig.tunnel ? "Website đang khởi động, thử lại sau 1 phút." : "Admin chưa cài địa chỉ website (webUrl trong config.json).");
  }
  const text = [
    link.reused ? "Link website của bạn vẫn còn dùng được, gửi lại đây:" : "Link vào website mua xu, nạp ví, xem lịch sử và top nạp:",
    link.url,
    "",
    "Link như mật khẩu: đừng gửi cho ai.",
  ].join("\n");
  if (!ctx.isGroup) return ctx.ok(text);
  try {
    await notifyUser(ctx.uid, text);
    return ctx.ok("Đã gửi link website vào tin nhắn riêng của bạn.");
  } catch {
    return ctx.fail(`Bot chưa nhắn riêng được cho bạn. Nhắn ${ctx.prefix}web cho bot trong tin nhắn riêng nhé.`);
  }
}

const ROLE_LABEL = { owner: "BOT LEADER", admin: "ADMIN", user: "THÀNH VIÊN" };

/** !sodu / !mycard / !vi [@tag (admin)]: account card image with ID, balance and totals; text if the image fails. */
export async function walletCommand(ctx) {
  const target = ctx.isAdmin ? targetOf(ctx) : null;
  const uid = target?.uid || ctx.uid;
  const balance = await getBalance(uid);
  const text = `${target ? `Ví của ${target.name || uid}` : "Ví của bạn"}: ${formatMoney(balance)}\nNạp tiền: ${ctx.prefix}nap <số tiền>`;
  let imagePath = null;
  try {
    const [[{ deposited }]] = await db().query("SELECT COALESCE(SUM(amount), 0) deposited FROM transactions WHERE uid = ? AND type = 'deposit'", [uid]);
    const [[{ orders }]] = await db().query("SELECT COUNT(*) orders FROM orders WHERE uid = ?", [uid]);
    const [[{ xu }]] = await db().query("SELECT COUNT(*) xu FROM topup_orders WHERE uid = ? AND status IN ('paid', 'done')", [uid]);
    // Deposit rank (same total as !topnap all) and the first time this customer had any transaction.
    const [[{ ahead }]] = await db().query(
      "SELECT COUNT(*) ahead FROM (SELECT uid, SUM(amount) s FROM transactions WHERE type = 'deposit' GROUP BY uid HAVING s > ?) t", [Number(deposited)]);
    const [[{ since }]] = await db().query("SELECT MIN(created_at) since FROM transactions WHERE uid = ?", [uid]);
    const date = (ms) => new Date(Number(ms)).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    const now = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
    const profile = await getUserInfoData(ctx.api, uid, { name: target?.name || (uid === ctx.uid ? ctx.name : "") });
    const role = uid === ctx.uid ? ctx.role : (uid === String(ctx.api.botConfig.ownerId) ? "owner" : (await isAdmin(uid)) ? "admin" : "user");
    imagePath = await createAccountCard({
      name: profile.name, uid, avatar: profile.avatar, role: ROLE_LABEL[role], balance: formatMoney(balance),
      shop: ctx.api.botConfig.nameServer && ctx.api.botConfig.nameServer !== "Bot" ? ctx.api.botConfig.nameServer : "",
      stats: [
        { label: "Tổng nạp", value: formatMoney(Number(deposited)) },
        { label: "Hạng nạp", value: Number(deposited) > 0 ? `#${Number(ahead) + 1}` : "—" },
        { label: "Đơn hàng", value: String(orders) },
        { label: "Đơn xu", value: String(xu) },
      ],
      footer: `${since ? `Thành viên từ ${date(since)}  •  ` : ""}Cập nhật ${now}`,
    });
    await sendMessageImageNotQuote(ctx.api, { message: text }, ctx.message.threadId, imagePath, 0, true, false, ctx.message.type);
  } catch (error) {
    console.error("[sodu] Không gửi được ảnh, gửi chữ:", error.message);
    await ctx.ok(text);
  } finally {
    if (imagePath) await fs.unlink(imagePath).catch(() => {});
  }
}

export async function historyCommand(ctx) {
  const rows = await getTransactions(ctx.uid, 10);
  if (!rows.length) return ctx.ok("Bạn chưa có giao dịch nào.");
  const lines = rows.map((row) => {
    const time = new Date(Number(row.created_at)).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    const amount = Number(row.amount);
    return `${time} | ${amount > 0 ? "+" : ""}${formatMoney(amount)} | ${TYPE_NAMES[row.type] || row.type}${row.note ? ` - ${row.note}` : ""}`;
  });
  return ctx.ok(`10 GIAO DỊCH GẦN NHẤT\n${lines.join("\n")}`);
}

/** Admin: congtien/trutien @tag <số tiền> [ghi chú] */
export async function addMoneyCommand(ctx, sign) {
  const target = targetOf(ctx);
  const amountIndex = ctx.message.data.mentions?.length ? 0 : 1;
  const amount = parseMoney(ctx.args[amountIndex]);
  const verb = sign > 0 ? "congtien" : "trutien";
  if (!target || !amount) return ctx.fail(`Dùng: ${ctx.prefix}${verb} @tag <số tiền> [ghi chú]  (hoặc uid thay cho @tag)`);
  const note = ctx.args.slice(amountIndex + 1).join(" ") || `${sign > 0 ? "Cộng" : "Trừ"} tiền bởi admin ${ctx.uid}`;
  try {
    const balance = await adjustBalance(target.uid, sign * amount, "admin", { note });
    if (!ctx.isOwner) {
      await notifyLeader(ctx.api, `Admin ${ctx.name || ctx.uid} đã ${sign > 0 ? "cộng" : "trừ"} ${formatMoney(amount)} ví ${target.name || target.uid}.\nGhi chú: ${note}`);
    }
    return ctx.ok(`${sign > 0 ? "Đã cộng" : "Đã trừ"} ${formatMoney(amount)} cho ${target.name || target.uid}.\nSố dư mới: ${formatMoney(balance)}`);
  } catch (error) {
    if (error.code === "INSUFFICIENT") return ctx.fail(`Không đủ để trừ. Số dư hiện tại: ${formatMoney(error.balance)}`);
    throw error;
  }
}
