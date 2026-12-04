import fs from "node:fs/promises";
import crypto from "node:crypto";
import { db, getSetting, setSetting } from "../database/db.js";
import { isLeader, isHighAdmin } from "../database/admins.js";
import { listProducts, getOrders } from "../database/shop.js";
import { listServices, getService, createTopupOrder, getTopupOrder, listTopupOrders, quantityError, priceFor } from "../database/topup.js";
import { getBalance, getTransactions, topDepositors } from "../database/wallet.js";
import {
  getBankSettings, saveBankSettings, sepayAccounts, listSepayLogs, getSepayRuntimeStats, syncSepayTransactions, getActiveServerPort,
} from "./sepay-server.js";
import { listWaitingOrders, processOrderApproval } from "../commands/approve.js";
import { vietQrUrl } from "./payment-qr.js";
import { GAME_ID, WEB_THREAD, announcePaidTopup } from "./topup-flow.js";
import { notifyLeader, getMainApi } from "./bots.js";
import { formatMoney } from "../utils/money.js";
import { periodStart } from "../commands/top.js";
import { readConfig, updateConfig } from "../utils/io-json.js";
import {
  effectiveWebBase, configuredWebBase, tunnelStatus, restartTunnel, stopTunnel, checkDomainConnectivity,
} from "./web-tunnel.js";

/**
 * The shop website, served by the SePay server. A visitor is always a Zalo user: "!web" DMs them a
 * signed login link, so the site shares the bot's wallet, SePay deposits (NAP<uid>), coin orders
 * (XU<id>), history, deposit leaderboard, and (for owners/leaders) the SePay & Tunnel admin hub.
 */
const PAGE = new URL("../web/xu.html", import.meta.url);
const TOKEN_MS = 30 * 86_400_000;
const ORDER_LIMIT = 8, LIMIT_WINDOW_MS = 10 * 60_000;
const recentOrders = new Map(); // uid -> times of orders placed

const json = (status, data) => ({ status, type: "application/json; charset=utf-8", body: JSON.stringify(data) });
const maskSecret = (v) => {
  const s = String(v || "").trim();
  if (!s) return "";
  if (s.length <= 8) return "****";
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
};

let secret;
async function webSecret() {
  if (!secret) {
    secret = await getSetting("webSecret", null);
    if (!secret) await setSetting("webSecret", (secret = crypto.randomBytes(32).toString("hex")));
  }
  return secret;
}
const sign = (key, data) => crypto.createHmac("sha256", key).update(data).digest("base64url");

const issued = new Map(); // uid -> last link sent { url, expiresAt }
const REUSE_MIN_LEFT_MS = 86_400_000;

/**
 * Login link for a Zalo user: { url, expiresAt, reused } or null. The last link is sent again while the
 * site address is the same and it has over a day left.
 */
export async function webLoginUrl(api, uid) {
  const config = api?.botConfig || readConfig();
  const base = effectiveWebBase(config);
  if (!base) return null;
  const last = issued.get(String(uid));
  if (last && last.url.startsWith(`${base}/?k=`) && last.expiresAt - Date.now() > REUSE_MIN_LEFT_MS) return { ...last, reused: true };
  const expiresAt = Date.now() + TOKEN_MS;
  const data = `${uid}.${expiresAt}`;
  const link = { url: `${base}/?k=${encodeURIComponent(`${data}.${sign(await webSecret(), data)}`)}`, expiresAt };
  issued.set(String(uid), link);
  return { ...link, reused: false };
}

async function userOf(req) {
  const [uid, exp, sig] = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").split(".");
  if (!/^\d{5,32}$/.test(uid || "") || !sig || !(Number(exp) > Date.now())) return null;
  const good = Buffer.from(sign(await webSecret(), `${uid}.${exp}`)), given = Buffer.from(sig);
  return good.length === given.length && crypto.timingSafeEqual(good, given) ? uid : null;
}

/** Matches owner/leader/high-admin role from commands/index.js (`role: "owner"`). */
export async function isShopOwner(uid) {
  const id = String(uid || "");
  if (!id) return false;
  const main = getMainApi();
  const config = main?.botConfig || readConfig();
  if (config.ownerId && id === String(config.ownerId)) return true;
  if (main?.getBotId && id === String(main.getBotId())) return true;
  if (await isLeader(id)) return true;
  if (await isHighAdmin(id)) return true;
  return false;
}

const nameOf = async (uid) => (await db().query("SELECT name FROM wallets WHERE uid = ?", [uid]))[0][0]?.name || "";
const tooMany = (uid) => {
  const now = Date.now();
  const times = (recentOrders.get(uid) || []).filter((t) => now - t < LIMIT_WINDOW_MS);
  recentOrders.set(uid, [...times, now]);
  return times.length >= ORDER_LIMIT;
};

const publicService = (s) => ({
  code: s.code, name: s.name, unit: s.unit, label: s.account_label, rate: s.price_per_1000,
  min: s.min_qty, max: s.max_qty, step: s.step,
  packages: s.packages.map((p) => ({ qty: p.qty, price: priceFor(s, p.qty) })),
});

/** Returns null when the path is not the website's. */
export async function shopRoute(req, url, readBody) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const { method } = req;
  if (method === "GET" && path === "/") return { status: 200, type: "text/html; charset=utf-8", body: await fs.readFile(PAGE) };
  if (!path.startsWith("/api/")) return null;
  if (method === "GET" && path === "/api/xu") return publicCatalog();
  const uid = await userOf(req);
  if (!uid) return json(401, { error: "Phiên đăng nhập hết hạn. Nhắn lệnh web cho bot để lấy link mới." });
  const body = method === "POST" ? JSON.parse((await readBody(req)) || "{}") : {};
  if (method === "GET" && path === "/api/me") return me(uid);
  if (method === "GET" && path === "/api/top") return top(uid, url.searchParams.get("period"));
  if (method === "POST" && path === "/api/nap") return deposit(uid, body);
  if (method === "POST" && path === "/api/xu/order") return placeOrder(uid, body);
  const match = /^\/api\/xu\/order\/(\d{1,15})$/.exec(path);
  if (method === "GET" && match) return orderStatus(uid, match[1]);

  if (path.startsWith("/api/admin/")) {
    if (!(await isShopOwner(uid))) return json(403, { error: "Chỉ chủ shop / leader được truy cập mục quản trị." });
    if (method === "GET" && path === "/api/admin/sepay") return adminOverview();
    if (method === "POST" && path === "/api/admin/sepay/config") return adminSaveConfig(body);
    if (method === "POST" && path === "/api/admin/sepay/check") {
      return json(200, await checkDomainConnectivity(currentConfig(), { port: getActiveServerPort() }));
    }
    if (method === "POST" && path === "/api/admin/sepay/sync") return json(200, await syncSepayTransactions());
    if (method === "POST" && path === "/api/admin/sepay/test") return adminTestWebhook();
    if (method === "POST" && path === "/api/admin/orders/action") return adminOrderAction(uid, body);
  }
  return json(404, { error: "Không có trang này." });
}

function currentConfig() {
  const file = readConfig();
  const botCfg = getMainApi()?.botConfig || {};
  return { ...file, ...botCfg, bank: { ...file.bank, ...botCfg.bank } };
}

async function publicCatalog() {
  const config = currentConfig();
  const [services, products] = await Promise.all([
    listServices(),
    listProducts({ onlyActive: true }).catch(() => []),
  ]);
  const t = tunnelStatus();
  return json(200, {
    prefix: config.prefix || "!",
    shopName: config.nameServer || "Zalo Bot Shop",
    publicBase: effectiveWebBase(config),
    configuredBase: configuredWebBase(config),
    tunnel: { mode: t.mode, connected: t.connected },
    services: services.filter((s) => s.active).map(publicService),
    products: products.map((p) => ({ code: p.code, name: p.name, price: p.price, stock: p.stock, description: p.description })),
  });
}

async function me(uid) {
  const [[{ deposited }]] = await db().query("SELECT COALESCE(SUM(amount), 0) deposited FROM transactions WHERE uid = ? AND type = 'deposit'", [uid]);
  // Same rank as !sodu / !topnap all.
  const [[{ ahead }]] = await db().query(
    "SELECT COUNT(*) ahead FROM (SELECT uid, SUM(amount) s FROM transactions WHERE type = 'deposit' GROUP BY uid HAVING s > ?) t", [Number(deposited)]);
  const [orders, shopOrders, isAdmin] = await Promise.all([
    listTopupOrders({ uid, limit: 10 }),
    getOrders(uid, 10).catch(() => []),
    isShopOwner(uid),
  ]);
  return json(200, {
    uid, name: await nameOf(uid), balance: await getBalance(uid), isAdmin,
    deposited: Number(deposited), rank: Number(deposited) > 0 ? Number(ahead) + 1 : null,
    history: (await getTransactions(uid, 15)).map((t) => ({ amount: Number(t.amount), type: t.type, note: t.note, at: Number(t.created_at) })),
    orders: orders.map((o) => ({ id: o.id, quantity: o.quantity, service: o.service_code, account: o.account, amount: o.amount, status: o.status, claimed: Boolean(o.claimed_by), at: Number(o.created_at) })),
    shopOrders: shopOrders.map((o) => ({ id: o.id, quantity: o.quantity, code: o.code, name: o.name, total: Number(o.total), at: Number(o.created_at) })),
  });
}

async function top(uid, period) {
  const p = ["ngay", "tuan", "thang", "all"].includes(period) ? period : "thang";
  const rows = await topDepositors(periodStart(p), 10);
  // Same names as !topnap; a user without a known name shows only the last 4 digits of the ID.
  return json(200, { period: p, rows: rows.map((r) => ({ name: r.name || `Người dùng ...${String(r.uid).slice(-4)}`, total: r.total, me: r.uid === uid })) });
}

async function bankReady() {
  const bank = await getBankSettings();
  return bank.bankCode && bank.accountNumber && sepayAccounts(bank).length ? bank : null;
}
const bankInfo = (bank) => ({ code: bank.bankCode, number: bank.accountNumber, name: bank.accountName || "" });

/** Wallet top-up: the same NAP<uid> transfer as !nap, credited by the SePay webhook. */
async function deposit(uid, body) {
  const bank = await bankReady();
  if (!bank) return json(503, { error: "Shop chưa bật nạp tự động. Liên hệ admin để nạp tiền." });
  const amount = body.amount ? Math.trunc(Number(body.amount)) : null;
  if (amount !== null && !(amount >= 1000 && amount <= 500_000_000)) return json(400, { error: "Số tiền nạp từ 1.000đ." });
  const content = `${bank.prefix}${uid}`;
  return json(200, { amount, content, qr: vietQrUrl(bank, amount, content), bank: bankInfo(bank) });
}

async function placeOrder(uid, body) {
  const service = await getService(String(body.service || ""));
  if (!service?.active) return json(400, { error: "Không có dịch vụ này." });
  const quantity = Number(body.quantity);
  const qtyError = quantityError(service, quantity);
  if (qtyError) return json(400, { error: qtyError });
  const account = String(body.account || "").trim();
  if (!GAME_ID.test(account)) return json(400, { error: `Nhập ${service.account_label} viết liền, không có dấu cách.` });
  const bank = body.wallet ? null : await bankReady();
  if (!body.wallet && !bank) return json(503, { error: "Shop đang tạm ngưng chuyển khoản. Chọn trả bằng ví." });
  if (tooMany(uid)) return json(429, { error: "Bạn tạo nhiều đơn quá. Đợi 10 phút rồi thử lại." });

  const name = await nameOf(uid);
  const note = String(body.note || "").trim().slice(0, 300);
  const base = { uid, name, service, quantity, account, threadId: WEB_THREAD, threadType: 0, buyerNote: note };
  const what = `${quantity.toLocaleString("vi-VN")} ${service.unit} ${service.name}`;
  if (body.wallet) {
    let paid;
    try {
      paid = await createTopupOrder({ ...base, payFromWallet: true });
    } catch (error) {
      if (error.code === "INSUFFICIENT") return json(400, { error: `Ví còn ${formatMoney(error.balance)}, chưa đủ ${formatMoney(priceFor(service, quantity))}. Nạp thêm hoặc chọn chuyển khoản.` });
      throw error;
    }
    await announcePaidTopup(await getTopupOrder(paid.id), { via: "ví (website)" });
    return json(200, { id: paid.id, status: "paid", amount: paid.amount, balance: paid.balance });
  }
  const order = await createTopupOrder({ ...base, payFromWallet: false });
  const content = `${bank.topupPrefix}${order.id}`;
  await notifyLeader(null, [`ĐƠN XU CHỜ THANH TOÁN #${order.id} (website)`, `Khách: ${name || uid}`, what,
    `${service.account_label}: ${account}`, note ? `Ghi chú: ${note}` : "", `Cần chuyển: ${formatMoney(order.amount)}`].filter(Boolean).join("\n"));
  return json(200, {
    id: order.id, status: "unpaid", amount: order.amount, content, qr: vietQrUrl(bank, order.amount, content),
    bank: bankInfo(bank), expiresAt: (await getTopupOrder(order.id)).expires_at,
  });
}

async function orderStatus(uid, id) {
  const order = await getTopupOrder(Number(id));
  if (!order || order.uid !== uid) return json(404, { error: "Không tìm thấy đơn." });
  const claimed = order.status === "paid" && Boolean(order.claimed_by);
  const room = claimed ? (await getService(order.service_code))?.room || "" : "";
  return json(200, { id: order.id, status: order.status, claimed, room, expiresAt: order.expires_at });
}

// ---- Admin SePay & Tunnel Hub ----

async function adminOverview() {
  const config = currentConfig();
  const bank = await getBankSettings();
  const [webhooks, waitingOrders] = await Promise.all([listSepayLogs(40), listWaitingOrders(bank)]);
  const effectiveBase = effectiveWebBase(config);
  const configured = configuredWebBase(config);
  const webhookBase = configured || effectiveBase;

  return json(200, {
    config: {
      sepayPort: Number(config.sepayPort) || 3457,
      webUrl: String(config.webUrl || ""),
      webhookUrl: String(config.webhookUrl || ""),
      configuredBase: configured,
      effectiveBase,
      webhookEndpoint: webhookBase ? `${webhookBase}/sepay` : "",
      liveWebhookEndpoint: effectiveBase ? `${effectiveBase}/sepay` : "",
      tunnel: Boolean(config.tunnel),
      hasTunnelToken: Boolean(String(config.tunnelToken || "").trim()),
      tunnelTokenMasked: maskSecret(config.tunnelToken),
      bankCode: bank.bankCode || "",
      accountNumber: bank.accountNumber || "",
      accountName: bank.accountName || "",
      prefix: bank.prefix,
      orderPrefix: bank.orderPrefix,
      topupPrefix: bank.topupPrefix,
      hasApiKey: Boolean(bank.apiKey),
      apiKeyMasked: maskSecret(bank.apiKey),
      hasUserApiToken: Boolean(bank.userApiToken),
      userApiTokenMasked: maskSecret(bank.userApiToken),
      extraAccounts: (bank.accounts || []).map((a) => ({
        name: a.name,
        accountNumber: a.accountNumber,
        apiKeyMasked: maskSecret(a.apiKey),
        endpoint: webhookBase ? `${webhookBase}/sepay/${a.name}` : `/sepay/${a.name}`,
      })),
    },
    tunnel: tunnelStatus(),
    sepayRuntime: getSepayRuntimeStats(),
    webhooks,
    waitingOrders,
  });
}

function normalizeUrlInput(raw) {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return new URL(s).toString().replace(/\/+$/, "");
  return new URL(`https://${s}`).toString().replace(/\/+$/, "");
}

async function adminSaveConfig(body) {
  const bank = await getBankSettings();
  const nextBank = { ...bank };
  if (body.bankCode !== undefined) nextBank.bankCode = String(body.bankCode || "").trim().toUpperCase();
  if (body.accountNumber !== undefined) {
    const acc = String(body.accountNumber || "").trim();
    if (acc && !/^\d{4,30}$/.test(acc)) return json(400, { error: "Số tài khoản phải gồm 4-30 chữ số." });
    nextBank.accountNumber = acc;
  }
  if (body.accountName !== undefined) nextBank.accountName = String(body.accountName || "").trim().toUpperCase();
  if (body.prefix !== undefined) {
    const p = String(body.prefix || "").trim().toUpperCase();
    if (!/^[A-Z]{2,10}$/.test(p)) return json(400, { error: "Prefix nạp ví gồm 2-10 chữ cái (vd NAP)." });
    nextBank.prefix = p;
  }
  if (body.apiKey !== undefined && String(body.apiKey).trim()) {
    const key = String(body.apiKey).trim();
    if (key.length < 12) return json(400, { error: "API key webhook SePay phải dài ít nhất 12 ký tự." });
    nextBank.apiKey = key;
  }
  if (body.clearUserApiToken) nextBank.userApiToken = "";
  else if (body.userApiToken !== undefined && String(body.userApiToken).trim()) {
    nextBank.userApiToken = String(body.userApiToken).trim();
  }

  const prev = readConfig();
  const cfgChanges = {};
  if (body.webUrl !== undefined || body.webhookUrl !== undefined) {
    let url = "";
    try {
      url = normalizeUrlInput(body.webUrl ?? body.webhookUrl);
    } catch {
      return json(400, { error: "Tên miền / URL website không hợp lệ." });
    }
    cfgChanges.webUrl = url;
    cfgChanges.webhookUrl = url;
  }
  if (body.tunnel !== undefined) cfgChanges.tunnel = Boolean(body.tunnel);
  if (body.clearTunnelToken) cfgChanges.tunnelToken = "";
  else if (body.tunnelToken !== undefined && String(body.tunnelToken).trim()) {
    cfgChanges.tunnelToken = String(body.tunnelToken).trim();
  }

  await saveBankSettings(nextBank);
  if (Object.keys(cfgChanges).length) {
    updateConfig(cfgChanges);
    const main = getMainApi();
    if (main?.botConfig) Object.assign(main.botConfig, cfgChanges);
  }

  const updated = readConfig();
  const tunnelChanged =
    Boolean(prev.tunnel) !== Boolean(updated.tunnel) ||
    String(prev.tunnelToken || "") !== String(updated.tunnelToken || "") ||
    String(prev.webUrl || prev.webhookUrl || "") !== String(updated.webUrl || updated.webhookUrl || "");
  if (tunnelChanged && body.applyTunnel !== false) {
    const port = Number(updated.sepayPort) || 3457;
    if (updated.tunnel) restartTunnel(port, { token: updated.tunnelToken, publicUrl: updated.webUrl || updated.webhookUrl });
    else stopTunnel();
  }

  return adminOverview();
}

async function adminTestWebhook() {
  const config = currentConfig();
  const bank = await getBankSettings();
  const accounts = sepayAccounts(bank);
  if (!accounts.length) return json(400, { ok: false, error: "Chưa cài API key SePay." });
  const port = getActiveServerPort() || Number(config.sepayPort) || 3457;
  const endpoint = `http://127.0.0.1:${port}/sepay`;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Apikey ${accounts[0].apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        id: `DRYTEST-${Date.now()}`,
        transferType: "in",
        transferAmount: 1,
        accountNumber: accounts[0].accountNumber || bank.accountNumber || "",
        content: "PING_CHECK",
        _dryTest: true,
      }),
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json().catch(() => ({}));
    return json(200, { ok: res.ok && Boolean(data.success), status: res.status, endpoint, response: data });
  } catch (error) {
    return json(200, { ok: false, status: 0, endpoint, error: error.message });
  }
}

async function adminOrderAction(uid, body) {
  const code = String(body.code || "").trim();
  const action = String(body.action || "approve").toLowerCase();
  if (!code || !["approve", "cancel"].includes(action)) {
    return json(400, { error: "Thiếu mã đơn hoặc thao tác không hợp lệ." });
  }
  const actorName = (await nameOf(uid)) || uid;
  const result = await processOrderApproval(code, {
    cancel: action === "cancel",
    actorName: `${actorName} (web)`,
    api: getMainApi(),
  });
  return json(result.ok ? 200 : 400, result);
}
