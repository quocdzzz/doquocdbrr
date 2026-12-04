import http from "node:http";
import crypto from "node:crypto";
import { db } from "../database/db.js";
import { readConfig, updateConfig } from "../utils/io-json.js";
import { adjustBalance } from "../database/wallet.js";
import { notifyUser, notifyLeader, notifyBuyer, getMainApi } from "./bots.js";
import { getTopupOrder, payTopupOrder } from "../database/topup.js";
import { announcePaidTopup } from "./topup-flow.js";
import { formatMoney } from "../utils/money.js";
import { getPendingOrder, buyProduct } from "../database/shop.js";
import { deliverOrder } from "./delivery.js";
import { shopRoute } from "./web-shop.js";

export const DEFAULT_DEPOSIT_PREFIX = "NAP";
export const DEFAULT_ORDER_PREFIX = "DH";
export const DEFAULT_TOPUP_PREFIX = "XU";
const MAX_BODY = 64 * 1024;
const MAX_WEBHOOK_LOGS = 400;
const SEPAY_API_URL = "https://my.sepay.vn/userapi/transactions/list";

let pollTimer = null;
let polling = false;
let activeServerPort = null;
const notifiedUnmatched = new Set();
const runtimeStats = {
  lastWebhookAt: null,
  lastWebhookStatus: null,
  lastPollAt: null,
  lastPollError: null,
  lastPollCredited: 0,
  pollerRunning: false,
};

// Bank account and SePay keys live in config.json ("bank"), not the database.
export async function getBankSettings() {
  return { prefix: DEFAULT_DEPOSIT_PREFIX, orderPrefix: DEFAULT_ORDER_PREFIX, topupPrefix: DEFAULT_TOPUP_PREFIX, ...readConfig().bank };
}

export async function saveBankSettings(bank) {
  updateConfig({ bank });
  const main = getMainApi();
  if (main?.botConfig) main.botConfig.bank = bank;
}

function sameSecret(supplied, secret) {
  const a = Buffer.from(String(supplied)), b = Buffer.from(String(secret));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error("Body quá lớn")); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const normAcc = (v) => String(v || "").replace(/[\s-]/g, "");
const escRx = (s) => String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Normalizes both SePay Webhook payloads and SePay User API transaction items into one shape.
 */
export function normalizeSepayPayload(raw = {}) {
  const amountIn = Number(raw.amount_in ?? 0);
  const amountOut = Number(raw.amount_out ?? 0);
  let transferType = raw.transferType;
  if (transferType === undefined || transferType === null || transferType === "") {
    if (amountIn > 0) transferType = "in";
    else if (amountOut > 0) transferType = "out";
  }
  const transferAmount = raw.transferAmount ?? raw.amount ?? (amountIn > 0 ? amountIn : amountOut);
  return {
    ...raw,
    id: raw.id ?? raw.referenceCode ?? raw.reference_number,
    gateway: raw.gateway ?? raw.bank_brand_name ?? "",
    accountNumber: raw.accountNumber ?? raw.account_number ?? "",
    subAccount: raw.subAccount ?? raw.sub_account ?? "",
    transferType,
    transferAmount,
    content: raw.content ?? raw.transaction_content ?? "",
    description: raw.description ?? "",
    code: raw.code ?? "",
    referenceCode: raw.referenceCode ?? raw.reference_number ?? "",
    transactionDate: raw.transactionDate ?? raw.transaction_date ?? "",
  };
}

/**
 * Every SePay account whose webhook the bot accepts: the main one (also shown on QR codes) plus
 * extra accounts added with "!bank sepay add". All of them post to the same /sepay link.
 */
export function sepayAccounts(bank) {
  const main = bank.apiKey ? [{ name: "chinh", apiKey: bank.apiKey, accountNumber: bank.accountNumber || "", userApiToken: bank.userApiToken || "" }] : [];
  return [...main, ...(bank.accounts || [])];
}

/** The account whose API key was sent, or null. Compares every key in constant time. */
export function accountForKey(bank, supplied) {
  let found = null;
  for (const account of sepayAccounts(bank)) if (sameSecret(supplied, account.apiKey) && !found) found = account;
  return found;
}

/** Runtime counters/timestamps for diagnostics and the admin web panel. */
export function getSepayRuntimeStats() {
  return { ...runtimeStats, activePort: activeServerPort };
}

export const getActiveServerPort = () => activeServerPort;

/** Writes one entry to sepay_webhooks (best-effort; never throws so payment paths stay safe). */
async function logSepayEvent({ txId = "", accountName = "", body = {}, status = "", uid = "", note = "" }) {
  try {
    const amount = Math.trunc(Number(body.transferAmount ?? body.amount ?? 0)) || 0;
    const content = String(body.content || body.description || body.code || "").trim().slice(0, 500);
    const rawJson = JSON.stringify(body).slice(0, 8000);
    await db().query(
      `INSERT INTO sepay_webhooks (tx_id, account_name, gateway, account_number, sub_account, transfer_type, amount, content, reference_code, status, uid, note, raw_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(txId || "").slice(0, 120),
        String(accountName || "").slice(0, 64),
        String(body.gateway || "").slice(0, 64),
        String(body.accountNumber || "").slice(0, 40),
        String(body.subAccount || "").slice(0, 40),
        String(body.transferType || "").slice(0, 16),
        amount,
        content,
        String(body.referenceCode || "").slice(0, 120),
        String(status || "").slice(0, 40),
        String(uid || "").slice(0, 32),
        String(note || "").slice(0, 300),
        rawJson,
        Date.now(),
      ],
    );
    // Keep audit log bounded so storage on Android/Termux never bloats.
    const [[{ oldest }]] = await db().query(
      `SELECT id AS oldest FROM sepay_webhooks ORDER BY id DESC LIMIT 1 OFFSET ${MAX_WEBHOOK_LOGS}`,
    );
    if (oldest) await db().query("DELETE FROM sepay_webhooks WHERE id <= ?", [oldest]);
  } catch {}
}

/** Lists recent SePay webhook & sync audit rows for bot diagnostics and web admin panel. */
export async function listSepayLogs(limit = 30) {
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 30));
  try {
    const [rows] = await db().query(
      "SELECT id, tx_id, account_name, gateway, account_number, sub_account, transfer_type, amount, content, reference_code, status, uid, note, created_at FROM sepay_webhooks ORDER BY id DESC LIMIT ?",
      [safeLimit],
    );
    return rows.map((r) => ({ ...r, amount: Number(r.amount), created_at: Number(r.created_at) }));
  } catch {
    return [];
  }
}

function noteUnmatchedTransfer(txId, body, reason) {
  const amount = Math.trunc(Number(body.transferAmount ?? body.amount ?? 0));
  if (!(amount > 0)) return;
  const key = `${reason}:${txId}`;
  if (notifiedUnmatched.has(key)) return;
  if (notifiedUnmatched.size >= 200) notifiedUnmatched.clear();
  notifiedUnmatched.add(key);
  const content = String(body.content || body.description || "").trim() || "(trống)";
  const why = reason === "other_account"
    ? `Sai số TK (${body.accountNumber || "?"})`
    : "Không thấy mã NAP/XU/DH trong nội dung";
  notifyLeader(null, [
    `⚠️ SEPAY NHẬN TIỀN CHƯA TỰ ĐỘNG CỘNG (#${txId})`,
    `Số tiền: ${formatMoney(amount)} | NH: ${body.gateway || "?"}`,
    `Nội dung: ${content}`,
    `Lý do: ${why}`,
    `Nếu là khách mua đơn chờ, kiểm tra rồi duyệt tay bằng lệnh duyet hoặc cộng ví bằng congtien.`,
  ].join("\n")).catch(() => {});
}

/**
 * Credits a SePay transfer whose content carries "<prefix><uid>" (or an order code). Transfers to a
 * bank account other than the one registered with this API key are ignored.
 */
export async function applySepayTransfer(rawBody, bank, account = sepayAccounts(bank)[0] || {}) {
  const body = normalizeSepayPayload(rawBody);
  if (!["in", "incoming", "credit"].includes(String(body.transferType || "in").toLowerCase())) return { ignored: "not_incoming" };
  const id = String(body.id ?? body.referenceCode ?? "").trim();
  if (!id) throw new Error("Thiếu mã giao dịch.");

  const expectedAcc = normAcc(account.accountNumber);
  const actualAcc = normAcc(body.accountNumber);
  const actualSub = normAcc(body.subAccount);
  if (expectedAcc && (actualAcc || actualSub) && actualAcc !== expectedAcc && actualSub !== expectedAcc) {
    return { ignored: "other_account" };
  }

  const amount = Math.trunc(Number(body.transferAmount ?? body.amount));
  if (!Number.isSafeInteger(amount) || amount <= 0) return { ignored: "bad_amount" };
  const content = `${body.content || ""} ${body.description || ""} ${body.code || ""}`;
  // Banks may strip spaces or change case in the transfer content; allow digits right before prefix (e.g. phone+XU12).
  const codeOf = (prefix) => (prefix ? new RegExp(`(?<![a-z])${escRx(prefix)}\\s*(\\d{1,15})(?!\\d)`, "i").exec(content)?.[1] : null);
  const orderId = codeOf(bank.orderPrefix);
  const pending = orderId ? await getPendingOrder(orderId) : null;
  const topupId = pending ? null : codeOf(bank.topupPrefix);
  const topup = topupId ? await getTopupOrder(topupId) : null;
  const uid = pending?.uid || topup?.uid || (bank.prefix ? new RegExp(`(?<![a-z])${escRx(bank.prefix)}\\s*(\\d{5,30})(?!\\d)`, "i").exec(content)?.[1] : null);
  if (!uid) return { ignored: "no_code" };
  let balance;
  try {
    // The money always lands in the wallet first, so it is never lost if the order cannot complete.
    balance = await adjustBalance(uid, amount, "deposit", {
      ref: `SEPAY:${id}`, name: pending?.name || topup?.name, note: `Nạp qua ngân hàng (SePay #${id})${pending ? ` cho đơn chờ ${bank.orderPrefix}${pending.id}` : ""}`,
    });
  } catch (error) {
    if (error.code === "DUPLICATE" || error.code === "ER_DUP_ENTRY") return { ignored: "duplicate" };
    throw error;
  }
  if (pending) return completePendingOrder(pending, amount, balance);
  if (topup) return payTopup(topup, amount, balance);
  await notifyUser(uid, `Nạp tiền thành công: +${formatMoney(amount)}\nSố dư hiện tại: ${formatMoney(balance)}`).catch(() => {});
  return { credited: amount, uid };
}

/** A transfer for a coin (xu) order: pay it from the wallet, then hand it to the leader to fulfil. */
async function payTopup(topup, amount, balance) {
  try {
    const { order } = await payTopupOrder(topup.id);
    await announcePaidTopup(order, { via: `chuyển khoản ${formatMoney(amount)}`, received: amount });
    return { credited: amount, uid: order.uid, topupOrder: order.id, paid: true };
  } catch (error) {
    const reason = error.code === "INSUFFICIENT" ? `chuyển thiếu (cần ${formatMoney(topup.amount)})` : error.message;
    await notifyBuyer(topup, `Đã nhận ${formatMoney(amount)} cho đơn xu #${topup.id} nhưng chưa thanh toán được: ${reason}\nTiền đã vào ví (số dư ${formatMoney(balance)}).`, false);
    await notifyLeader(null, `Đơn xu #${topup.id} nhận ${formatMoney(amount)} nhưng CHƯA thanh toán: ${reason}. Tiền nằm trong ví khách ${topup.uid}.`);
    return { credited: amount, uid: topup.uid, topupOrder: topup.id, paid: false };
  }
}

/** Buys the held items of a paid pending order from the wallet and sends them to the buyer privately. */
async function completePendingOrder(pending, amount, balance) {
  const api = getMainApi();
  const prefix = api?.botConfig?.prefix || "!";
  let order;
  try {
    order = await buyProduct(pending.uid, pending.name, pending.code, pending.quantity, { pendingId: pending.id });
  } catch (error) {
    const reason = error.code === "INSUFFICIENT" ? `chuyển thiếu (cần ${formatMoney(pending.amount)})` : error.message;
    await notifyUser(pending.uid,
      `Đã nhận ${formatMoney(amount)} cho đơn chờ #${pending.id} nhưng chưa giao được hàng: ${reason}\nTiền đã vào ví (số dư ${formatMoney(balance)}). Bạn có thể ${prefix}mua lại hoặc liên hệ admin.`, false).catch(() => {});
    await notifyLeader(api, `Đơn chờ #${pending.id} đã nhận ${formatMoney(amount)} nhưng CHƯA giao: ${reason}\nKhách: ${pending.name} (${pending.uid}), tiền nằm trong ví khách.`);
    return { credited: amount, uid: pending.uid, pendingOrder: pending.id, delivered: false };
  }
  const delivered = api ? await deliverOrder(api, {
    uid: pending.uid, threadId: pending.thread_id, threadType: pending.thread_type, prefix,
  }, order, pending.quantity, `Đã nhận ${formatMoney(amount)}. Thanh toán thành công!\n\n`) : false;
  await notifyLeader(api, `ĐÃ THANH TOÁN đơn #${order.orderId} (chuyển khoản, đơn chờ #${pending.id})\nKhách: ${pending.name} (${pending.uid})\n${pending.quantity} x [${order.product.code}] ${order.product.name}\nNhận: ${formatMoney(amount)}\nGiao hàng: ${delivered ? "đã gửi tin riêng" : "CHƯA nhắn riêng được, khách cần nhắn bot để xem"}`);
  return { credited: amount, uid: pending.uid, pendingOrder: pending.id, orderId: order.orderId, delivered };
}

function resultStatusLabel(result) {
  if (result.credited) return result.topupOrder ? "credited:topup" : result.pendingOrder ? "credited:shop" : "credited:wallet";
  if (result.ignored) return `ignored:${result.ignored}`;
  return "processed";
}

function resultNote(result) {
  if (result.topupOrder) return `Đơn xu #${result.topupOrder}${result.paid ? " (đã thanh toán)" : " (chưa đủ tiền)"}`;
  if (result.pendingOrder) return `Đơn hàng chờ #${result.pendingOrder}${result.delivered ? " (đã giao)" : " (chờ giao)"}`;
  if (result.credited) return `Cộng ví +${formatMoney(result.credited)}`;
  if (result.ignored) return result.ignored;
  return "";
}

/**
 * Backup sync via SePay User API (my.sepay.vn/userapi/transactions/list) for accounts with userApiToken.
 * Runs safely alongside webhooks thanks to SEPAY:<id> idempotency in transactions.ref.
 */
export async function syncSepayTransactions({ fetchImpl = fetch, bank: customBank = null } = {}) {
  const bank = customBank || (await getBankSettings());
  const candidates = [...sepayAccounts(bank)];
  if (bank.userApiToken && !candidates.some((a) => a.name === "chinh")) {
    candidates.unshift({ name: "chinh", apiKey: bank.apiKey || "", accountNumber: bank.accountNumber || "", userApiToken: bank.userApiToken });
  }
  const targets = [];
  const seenKey = new Set();
  for (const acc of candidates) {
    const token = String(acc.userApiToken || "").trim();
    if (!token) continue;
    const dedup = `${token}:${normAcc(acc.accountNumber)}`;
    if (seenKey.has(dedup)) continue;
    seenKey.add(dedup);
    targets.push({ ...acc, userApiToken: token });
  }

  const summary = { checkedAccounts: targets.length, fetched: 0, credited: 0, skipped: 0, results: [], errors: [] };
  if (!targets.length) return summary;

  for (const acc of targets) {
    try {
      const qs = new URLSearchParams({ limit: "20" });
      if (acc.accountNumber) qs.set("account_number", String(acc.accountNumber));
      const res = await fetchImpl(`${SEPAY_API_URL}?${qs}`, {
        headers: { Authorization: `Bearer ${acc.userApiToken}`, "content-type": "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const rows = Array.isArray(data?.transactions) ? data.transactions : [];
      summary.fetched += rows.length;

      for (const rawTx of rows) {
        const body = normalizeSepayPayload(rawTx);
        const txId = String(body.id ?? body.referenceCode ?? "").trim();
        if (!txId || !["in", "incoming", "credit"].includes(String(body.transferType || "").toLowerCase())) {
          summary.skipped++;
          continue;
        }
        // Skip already credited transactions before hitting applySepayTransfer.
        const [[existingTx]] = await db().query("SELECT id FROM transactions WHERE ref = ? LIMIT 1", [`SEPAY:${txId}`]).catch(() => [[null]]);
        if (existingTx) {
          summary.skipped++;
          continue;
        }
        const result = await applySepayTransfer(body, bank, acc);
        if (result.credited) summary.credited++;
        else summary.skipped++;
        summary.results.push({ txId, account: acc.name, ...result });

        if (result.ignored !== "duplicate") {
          const [[alreadyLogged]] = await db().query("SELECT id FROM sepay_webhooks WHERE tx_id = ? LIMIT 1", [txId]).catch(() => [[null]]);
          if (!alreadyLogged) {
            await logSepayEvent({
              txId,
              accountName: `${acc.name}:api`,
              body,
              status: resultStatusLabel(result),
              uid: result.uid || "",
              note: `API Sync | ${resultNote(result)}`,
            });
            if (result.ignored === "no_code" || result.ignored === "other_account") {
              noteUnmatchedTransfer(txId, body, result.ignored);
            }
          }
        }
      }
    } catch (error) {
      summary.errors.push(`${acc.name}: ${error.message}`);
    }
  }

  runtimeStats.lastPollAt = Date.now();
  runtimeStats.lastPollError = summary.errors.length ? summary.errors.join("; ").slice(0, 220) : null;
  runtimeStats.lastPollCredited = summary.credited;
  return summary;
}

/** Starts periodic SePay API polling fallback (no-op unless userApiToken is configured). */
export function startSepayPoller(intervalMs = 25_000) {
  stopSepayPoller();
  runtimeStats.pollerRunning = true;
  const tick = async () => {
    if (polling) return;
    polling = true;
    try {
      const bank = await getBankSettings();
      const hasToken = Boolean(bank.userApiToken || (bank.accounts || []).some((a) => a.userApiToken));
      if (hasToken) await syncSepayTransactions({ bank });
    } catch (error) {
      runtimeStats.lastPollError = error.message;
    } finally {
      polling = false;
    }
  };
  pollTimer = setInterval(tick, intervalMs);
  pollTimer.unref?.();
  // Initial check 5s after startup so missed transfers during downtime catch up right away.
  setTimeout(tick, 5_000).unref?.();
}

export function stopSepayPoller() {
  runtimeStats.pollerRunning = false;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

export function startSepayServer(port) {
  const server = http.createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(req.method === "HEAD" ? undefined : JSON.stringify(data));
    };
    try {
      const url = new URL(req.url, "http://localhost");
      if ((req.method === "GET" || req.method === "HEAD") && url.pathname === "/health") {
        return send(200, { success: true, port: server.address()?.port ?? port, uptimeSec: Math.round(process.uptime()) });
      }
      const page = await shopRoute(req, url, readBody);
      if (page) {
        res.writeHead(page.status, { "content-type": page.type });
        return res.end(req.method === "HEAD" ? undefined : page.body);
      }
      // "/sepay" for every account; "/sepay/<anything>" is accepted too so each account can have its own label.
      const isSepayPath = /^\/sepay(\/[\w-]{1,40})?\/?$/.test(url.pathname);
      if (!isSepayPath) return send(404, { success: false });

      const bank = await getBankSettings();
      if (req.method === "GET" || req.method === "HEAD") {
        return send(200, {
          success: true,
          service: "SePay Webhook",
          endpoint: url.pathname,
          ready: Boolean(sepayAccounts(bank).length),
          bankCode: bank.bankCode || null,
          accountMasked: bank.accountNumber ? `***${String(bank.accountNumber).slice(-4)}` : null,
          message: "Endpoint sẵn sàng nhận POST webhook từ SePay (my.sepay.vn).",
        });
      }
      if (req.method !== "POST") return send(405, { success: false, message: "Chỉ hỗ trợ POST/GET." });

      if (!sepayAccounts(bank).length) return send(503, { success: false, message: "Chưa cài API key SePay (lệnh bank key)." });
      const headerAuth = String(req.headers.authorization || "").replace(/^(apikey|bearer)\s+/i, "").trim() || String(req.headers["x-api-key"] || "").trim();
      const auth = headerAuth || String(url.searchParams.get("apikey") || url.searchParams.get("key") || "").trim();
      const account = accountForKey(bank, auth);
      if (!account) {
        await logSepayEvent({ status: "rejected:bad_key", note: `Sai API key tại ${url.pathname}` });
        return send(401, { success: false, message: "Sai API key." });
      }
      const rawBody = JSON.parse(await readBody(req));
      const body = normalizeSepayPayload(rawBody);
      const txId = String(body.id ?? body.referenceCode ?? "").trim();
      const result = await applySepayTransfer(body, bank, account);
      const status = resultStatusLabel(result);
      runtimeStats.lastWebhookAt = Date.now();
      runtimeStats.lastWebhookStatus = status;

      if (!rawBody._dryTest) {
        await logSepayEvent({
          txId,
          accountName: account.name,
          body,
          status,
          uid: result.uid || "",
          note: resultNote(result),
        });
        if (result.ignored === "no_code" || result.ignored === "other_account") {
          noteUnmatchedTransfer(txId, body, result.ignored);
        }
      }
      return send(200, { success: true, account: account.name, ...result });
    } catch (error) {
      console.error("[SePay] Lỗi webhook:", error);
      await logSepayEvent({ status: "error", note: error.message });
      return send(400, { success: false, message: error.message });
    }
  });
  server.listen(port, "0.0.0.0", () => {
    activeServerPort = server.address()?.port ?? port;
    console.log(`[SePay] Webhook: http://<IP-máy>:${activeServerPort}/sepay | Web mua xu: http://<IP-máy>:${activeServerPort}/`);
  });
  server.once("close", () => { activeServerPort = null; });
  return server;
}
