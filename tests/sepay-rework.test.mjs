// Comprehensive tests for SePay rework: webhook formats, normalization, API polling fallback,
// tunnel URL resolution, bank commands, webhook audit logs, and Web Admin SePay Hub.
// Run from tests/: node sepay-rework.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const R = new URL("../src/", import.meta.url).href;
const savedConfig = fs.readFileSync("config.json", "utf8");

try {
  const { initDatabase, db } = await import(R + "database/db.js");
  const { handleMessage } = await import(R + "commands/index.js");
  const {
    startSepayServer, applySepayTransfer, getBankSettings, saveBankSettings,
    normalizeSepayPayload, listSepayLogs, syncSepayTransactions,
  } = await import(R + "services/sepay-server.js");
  const { effectiveWebBase, configuredWebBase } = await import(R + "services/web-tunnel.js");
  const { getBalance, adjustBalance } = await import(R + "database/wallet.js");
  const { getTopupOrder } = await import(R + "database/topup.js");
  const { setMainApi } = await import(R + "services/bots.js");

  await initDatabase();
  assert.match((await getBankSettings()).accountName || "", /^(SHOP TEST)?$/, "must run against throwaway tests/config.json");

  const KEY = "reworkkey1234567";
  const OWNER = "1000000001";
  const BUYER = "7700000077";
  const ADMIN_HIGH = "5200000052";

  await saveBankSettings({
    bankCode: "MB",
    accountNumber: "145556",
    accountName: "DO DONG QUOC",
    apiKey: KEY,
    prefix: "NAP",
    orderPrefix: "DH",
    topupPrefix: "XU",
    userApiToken: "",
  });

  const sent = [];
  const api = {
    botConfig: {
      prefix: "!",
      ownerId: OWNER,
      isMain: true,
      nameServer: "Shop Test",
      webUrl: "https://thuebotzalodoquoc.click",
      webhookUrl: "https://thuebotzalodoquoc.click",
      tunnel: false,
      tunnelToken: "",
    },
    getBotId: () => "9999999999",
    sendMessage: async (msg, threadId, type) => {
      sent.push({ text: msg.msg, threadId: String(threadId), type });
      return {};
    },
  };
  setMainApi(api);

  const say = async (uid, content) => {
    sent.length = 0;
    await handleMessage(api, {
      type: 0,
      threadId: uid,
      isSelf: false,
      data: { uidFrom: uid, dName: `User${uid.slice(-3)}`, content, mentions: [] },
    });
    return sent.map((s) => `${s.threadId}: ${s.text}`).join("\n");
  };

  // 1. Tunnel base URL resolution
  assert.equal(configuredWebBase({ webUrl: "https://thuebotzalodoquoc.click/" }), "https://thuebotzalodoquoc.click");
  assert.equal(effectiveWebBase({ webUrl: "https://thuebotzalodoquoc.click", tunnel: true, tunnelToken: "tok_abc" }), "https://thuebotzalodoquoc.click");
  assert.equal(effectiveWebBase({ webUrl: "https://thuebotzalodoquoc.click", tunnel: true, tunnelToken: "" }), "");
  assert.equal(effectiveWebBase({ webhookUrl: "https://thuebotzalodoquoc.click/", tunnel: false }), "https://thuebotzalodoquoc.click");

  // 2. Payload normalization (Webhook + User API formats)
  const apiNorm = normalizeSepayPayload({
    id: "49682",
    bank_brand_name: "MBBank",
    account_number: "145-556",
    sub_account: "",
    transaction_date: "2026-12-01 10:00:00",
    amount_in: "50000.00",
    amount_out: "0.00",
    transaction_content: "0961347977NAP7700000077",
    reference_number: "FT26001",
  });
  assert.equal(apiNorm.transferType, "in");
  assert.equal(apiNorm.transferAmount, 50000);
  assert.equal(apiNorm.gateway, "MBBank");
  assert.equal(apiNorm.content, "0961347977NAP7700000077");

  // 3. Account space/dash normalization, subAccount match, and concatenated prefix match
  const bank = await getBankSettings();
  const r1 = await applySepayTransfer({
    id: "rw-1",
    transferType: "in",
    transferAmount: 25000,
    accountNumber: "145 556",
    content: `0961347977NAP${BUYER}`,
  }, bank);
  assert.equal(r1.credited, 25000);
  // False prefix inside word must not match
  const rFalse = await applySepayTransfer({
    id: "rw-false",
    transferType: "in",
    transferAmount: 25000,
    accountNumber: "145556",
    content: `CHUYENNAP${BUYER}`,
  }, bank);
  assert.equal(rFalse.ignored, "no_code");
  // SubAccount matching
  const rSub = await applySepayTransfer({
    id: "rw-sub",
    transferType: "in",
    transferAmount: 5000,
    accountNumber: "VQR9999",
    subAccount: "145556",
    content: `IBFT nap${BUYER}`,
  }, bank);
  assert.equal(rSub.credited, 5000);

  // 4. Start live SePay HTTP server & test GET/HEAD/POST auth variants + audit logs
  const server = startSepayServer(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, body = null, headers = {}) => {
    const res = await fetch(base + p, {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const ct = res.headers.get("content-type") || "";
    return { status: res.status, body: ct.includes("json") ? await res.json() : await res.text() };
  };

  const getHook = await call("/sepay");
  assert.equal(getHook.status, 200);
  assert.equal(getHook.body.ready, true);
  assert.equal(getHook.body.bankCode, "MB");

  // Auth variants: Bearer, x-api-key, query ?key=, and 401 bad key
  assert.equal((await call("/sepay", { id: "rw-bad" }, { Authorization: "Apikey wrongkey123456" })).status, 401);
  const resBearer = await call("/sepay", { id: "rw-bearer", transferType: "in", transferAmount: 10000, accountNumber: "145556", content: `NAP${BUYER}` }, { Authorization: `Bearer ${KEY}` });
  assert.equal(resBearer.body.credited, 10000);
  const resXKey = await call("/sepay", { id: "rw-xkey", transferType: "in", transferAmount: 10000, accountNumber: "145556", content: `NAP${BUYER}` }, { "x-api-key": KEY });
  assert.equal(resXKey.body.credited, 10000);
  const resQuery = await call(`/sepay?key=${KEY}`, { id: "rw-qkey", transferType: "in", transferAmount: 10000, accountNumber: "145556", content: `NAP${BUYER}` });
  assert.equal(resQuery.body.credited, 10000);

  // Unmatched webhook logs + leader warning once
  sent.length = 0;
  const resNoCode = await call("/sepay", { id: "rw-nocode", transferType: "in", transferAmount: 55000, gateway: "MB", accountNumber: "145556", content: "chuyen khoan mua do" }, { Authorization: `Apikey ${KEY}` });
  assert.equal(resNoCode.body.ignored, "no_code");
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(sent.some((s) => s.threadId === OWNER && /CHƯA TỰ ĐỘNG CỘNG[\s\S]*55\.000đ/.test(s.text)), "leader notified of unmatched transfer");

  const logs = await listSepayLogs(20);
  assert.ok(logs.some((l) => l.tx_id === "rw-bearer" && l.status === "credited:wallet"));
  assert.ok(logs.some((l) => l.status === "rejected:bad_key"));
  assert.ok(logs.some((l) => l.tx_id === "rw-nocode" && l.status === "ignored:no_code"));

  // 5. SePay API Polling fallback + idempotency with Webhook
  const fakeFetch = async (url) => {
    assert.match(url, /my\.sepay\.vn\/userapi\/transactions\/list/);
    assert.match(url, /account_number=145556/);
    return {
      ok: true,
      json: async () => ({
        status: 200,
        transactions: [
          // Already credited via webhook above -> must be skipped!
          { id: "rw-bearer", account_number: "145556", amount_in: "10000.00", amount_out: "0.00", transaction_content: `NAP${BUYER}` },
          // New transaction only seen via API polling -> must be credited!
          { id: "api-9001", bank_brand_name: "MB", account_number: "145556", amount_in: "20000.00", amount_out: "0.00", transaction_content: `MBVCB NAP${BUYER}` },
          // Outgoing transaction -> must be skipped!
          { id: "api-out1", account_number: "145556", amount_in: "0.00", amount_out: "50000.00", transaction_content: `NAP${BUYER}` },
        ],
      }),
    };
  };
  const pollSummary = await syncSepayTransactions({
    fetchImpl: fakeFetch,
    bank: { ...bank, userApiToken: "user_api_token_12345" },
  });
  assert.equal(pollSummary.checkedAccounts, 1);
  assert.equal(pollSummary.fetched, 3);
  assert.equal(pollSummary.credited, 1);
  assert.equal(await getBalance(BUYER), 80000);
  // Repeating webhook with same id "api-9001" after polling must NOT double-credit!
  const dupAfterPoll = await call("/sepay", { id: "api-9001", transferType: "in", transferAmount: 20000, accountNumber: "145556", content: `NAP${BUYER}` }, { Authorization: `Apikey ${KEY}` });
  assert.equal(dupAfterPoll.body.ignored, "duplicate");
  assert.equal(await getBalance(BUYER), 80000);

  // 6. Bank commands: domain, tunnel, log, check, info
  assert.match(await say(BUYER, "!bank domain evil.com"), /không có quyền/);
  assert.match(await say(OWNER, "!bank domain thuebotzalodoquoc.click"), /https:\/\/thuebotzalodoquoc\.click\/sepay/);
  assert.match(await say(OWNER, "!bank info"), /thuebotzalodoquoc\.click\/sepay/);
  assert.match(await say(OWNER, "!bank log 5"), /NHẬT KÝ SEPAY/);
  assert.match(await say(OWNER, "!bank tunnel status"), /TRẠNG THÁI CLOUDFLARE TUNNEL/);
  assert.match(await say(OWNER, "!bank check"), /KIỂM TRA KẾT NỐI WEB & SEPAY/);

  // 7. Web Admin SePay Hub authorization & endpoints
  const ownerWebReply = await say(OWNER, "!web");
  const ownerTok = decodeURIComponent(/\?k=(\S+)/.exec(ownerWebReply)[1]);
  const buyerWebReply = await say(BUYER, "!web");
  const buyerTok = decodeURIComponent(/\?k=(\S+)/.exec(buyerWebReply)[1]);

  // Normal buyer cannot access /api/admin/*
  assert.equal((await call("/api/me", null, { Authorization: `Bearer ${buyerTok}` })).body.isAdmin, false);
  assert.equal((await call("/api/admin/sepay", null, { Authorization: `Bearer ${buyerTok}` })).status, 403);

  // Owner & high-admin can access /api/admin/*
  const meOwner = await call("/api/me", null, { Authorization: `Bearer ${ownerTok}` });
  assert.equal(meOwner.body.isAdmin, true);
  await say(OWNER, `!admin cao ${ADMIN_HIGH}`);
  const highTok = decodeURIComponent(/\?k=(\S+)/.exec(await say(ADMIN_HIGH, "!web"))[1]);
  assert.equal((await call("/api/admin/sepay", null, { Authorization: `Bearer ${highTok}` })).status, 200);
  await say(OWNER, `!admin cao remove ${ADMIN_HIGH}`);

  const admOverview = await call("/api/admin/sepay", null, { Authorization: `Bearer ${ownerTok}` });
  assert.equal(admOverview.status, 200);
  assert.equal(admOverview.body.config.webhookEndpoint, "https://thuebotzalodoquoc.click/sepay");
  assert.ok(admOverview.body.webhooks.length >= 1);

  // Admin dry webhook test against live test server
  const testRes = await call("/api/admin/sepay/test", {}, { Authorization: `Bearer ${ownerTok}` });
  assert.equal(testRes.status, 200);
  assert.equal(testRes.body.ok, true);
  assert.equal(testRes.body.response.ignored, "no_code");

  // Admin approve order from Web Hub
  const orderCreate = await call("/api/xu/order", { service: "WEPLAY", quantity: 1000, account: "TestAdminWeb" }, { Authorization: `Bearer ${buyerTok}` });
  assert.equal(orderCreate.status, 200);
  const admApprove = await call("/api/admin/orders/action", { code: orderCreate.body.content, action: "approve" }, { Authorization: `Bearer ${ownerTok}` });
  assert.equal(admApprove.status, 200);
  assert.equal((await getTopupOrder(orderCreate.body.id)).status, "paid");

  // Admin save config from Web Hub (keep tunnel disabled in test so no child cloudflared spawns)
  const savedCfgRes = await call("/api/admin/sepay/config", {
    bankCode: "MB",
    accountNumber: "145556",
    accountName: "DO DONG QUOC",
    webUrl: "https://thuebotzalodoquoc.click",
    tunnel: false,
    applyTunnel: false,
  }, { Authorization: `Bearer ${ownerTok}` });
  assert.equal(savedCfgRes.status, 200);
  assert.equal(savedCfgRes.body.config.accountNumber, "145556");

  // Public catalog includes configured info safely without secrets
  const pub = await call("/api/xu");
  assert.equal(pub.status, 200);
  assert.equal(pub.body.configuredBase, "https://thuebotzalodoquoc.click");
  assert.ok(!JSON.stringify(pub.body).includes(KEY), "public catalog must never leak API key");

  // Cleanup wallet & close server
  await adjustBalance(BUYER, -(await getBalance(BUYER)), "admin", { note: "test cleanup" });
  await db().query("DELETE FROM sepay_webhooks WHERE tx_id LIKE 'rw-%' OR tx_id LIKE 'api-%'");
  server.close();
  console.log("sepay-rework OK");
  process.exit(0);
} finally {
  fs.writeFileSync("config.json", savedConfig);
}
