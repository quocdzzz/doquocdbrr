// Shop website: login link from !web, same wallet / SePay / xu orders / top as the bot.
// Run from this folder: node web-shop.test.mjs (uses the throwaway database in tests/config.json).
import assert from "node:assert/strict";
const R = new URL("../src/", import.meta.url).href;
const { initDatabase } = await import(R + "database/db.js");
const { startSepayServer, getBankSettings, saveBankSettings } = await import(R + "services/sepay-server.js");
const { getTopupOrder } = await import(R + "database/topup.js");
const { getBalance, adjustBalance } = await import(R + "database/wallet.js");
const { setMainApi } = await import(R + "services/bots.js");
const { handleMessage } = await import(R + "commands/index.js");

await initDatabase();
assert.match((await getBankSettings()).accountName || "", /^(SHOP TEST)?$/, "must run from tests/, not on the shop's config.json");
const KEY = "webtestkey123456", OWNER = "1000000001", U = `77${String(Date.now()).slice(-8)}`, OTHER = `78${String(Date.now()).slice(-8)}`;
await saveBankSettings({ bankCode: "MB", accountNumber: "0123456789", accountName: "SHOP TEST", apiKey: KEY, prefix: "NAP", orderPrefix: "DH", topupPrefix: "XU" });

const sent = [];
const api = {
  botConfig: { prefix: "!", ownerId: OWNER, isMain: true, nameServer: "Shop", webhookUrl: "https://shop.example/zbs/" },
  getBotId: () => "9999999999",
  sendMessage: async (msg, threadId, type) => { sent.push({ text: msg.msg, threadId: String(threadId), type }); return {}; },
};
setMainApi(api);
const say = async (uid, content, group = false) => {
  sent.length = 0;
  await handleMessage(api, { type: group ? 1 : 0, threadId: group ? "5555555555" : uid, isSelf: false, data: { uidFrom: uid, dName: "KhachWeb", content, mentions: [] } });
  return sent.map((s) => `${s.threadId}: ${s.text}`).join("\n");
};

// !web in private: the login link (on the configured domain, path prefix kept).
let reply = await say(U, "!web");
const link = /https:\/\/shop\.example\/zbs\/\?k=(\S+)/.exec(reply);
assert.ok(link, reply);
const token = decodeURIComponent(link[1]);
assert.ok(token.startsWith(`${U}.`), "token names the Zalo user");
// Asking again while that link still works sends the same link.
reply = await say(U, "!web");
assert.match(reply, /vẫn còn dùng được/);
assert.equal(/\?k=(\S+)/.exec(reply)?.[1], link[1], "same link again");
// In a group the link (a password) goes to the DM only.
await say(OWNER, "!bot on", true);
reply = await say(U, "!web", true);
assert.match(reply, new RegExp(`^${U}: [\\s\\S]*\\?k=`, "m"), "link sent privately");
assert.doesNotMatch(reply, /5555555555: [^\n]*\?k=/, "never in the group");

const server = startSepayServer(0);
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}`;
const call = async (p, body, tok = token, headers = {}) => {
  const r = await fetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: r.headers.get("content-type").includes("json") ? await r.json() : await r.text() };
};
const sepay = (id, amount, content) => call("/sepay", { id, transferType: "in", transferAmount: amount, content, accountNumber: "0123456789" }, null, { authorization: `Apikey ${KEY}` });

assert.match((await call("/", null, null)).body, /<title>Nạp xu WePlay<\/title>/);
const svc = (await call("/api/xu", null, null)).body.services.find((s) => s.code === "WEPLAY");
assert.ok(svc?.packages.length);
assert.equal((await call("/api/me", null, null)).status, 401, "login required");
assert.equal((await call("/api/me", null, token.replace(/.$/, (c) => (c === "A" ? "B" : "A")))).status, 401, "forged token");
assert.equal((await call("/api/me", null, `${OTHER}.${token.split(".").slice(1).join(".")}`)).status, 401, "token of another uid");

let me = (await call("/api/me")).body;
assert.equal(me.uid, U);
assert.equal(me.name, "KhachWeb", "name from Zalo");
assert.equal(me.balance, 0);

// Wallet top-up: NAP<uid>, the same transfer as !nap; credited by SePay into the bot's wallet.
const nap = (await call("/api/nap", { amount: 50000 })).body;
assert.equal(nap.content, `NAP${U}`);
assert.match(nap.qr, /MB-0123456789/);
assert.equal((await sepay(`w1-${U}`, 50000, `IBFT NAP${U}`)).body.credited, 50000);
me = (await call("/api/me")).body;
assert.equal(me.balance, 50000);
assert.equal(me.history[0].type, "deposit");
assert.ok(me.rank >= 1, "counts in the deposit ranking");
const top = (await call("/api/top?period=ngay")).body;
assert.ok(top.rows.some((r) => r.me && r.total === 50000 && r.name === "KhachWeb"), "on today's top");

// Buy xu with the wallet: paid at once, staff called with ID + note, buyer told on Zalo.
const price1k = svc.packages.find((p) => p.qty === 1000).price;
sent.length = 0;
let r = await call("/api/xu/order", { service: "WEPLAY", quantity: 1000, account: "WebID_77", note: "online sau 9h", wallet: true });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(r.body.status, "paid");
assert.equal(await getBalance(U), 50000 - price1k, "same wallet as the bot");
const o1 = await getTopupOrder(r.body.id);
assert.equal(o1.uid, U);
assert.equal(o1.buyer_note, "online sau 9h", "note from the site, not asked again on Zalo");
assert.ok(sent.some((s) => s.threadId === U && /Đơn #\d+ đã thanh toán[\s\S]*(Vui lòng vào room ID này|Đợi tầm 1-5 phút)/.test(s.text)), "buyer told on Zalo");
assert.ok(!sent.some((s) => /ghi chú gì/.test(s.text)), "no note question");
assert.equal((await call(`/api/xu/order/${r.body.id}`)).body.status, "paid");

// Not enough in the wallet.
r = await call("/api/xu/order", { service: "WEPLAY", quantity: 100000, account: "WebID_77", wallet: true });
assert.equal(r.status, 400);
assert.match(r.body.error, /chưa đủ/);

// Bank transfer: XU<id>, paid by SePay.
r = await call("/api/xu/order", { service: "WEPLAY", quantity: 1000, account: "WebID_77", note: "" });
assert.equal(r.body.content, `XU${r.body.id}`);
assert.equal((await sepay(`w2-${U}`, r.body.amount, `MBVCB ${r.body.content}`)).body.paid, true);
assert.equal((await call(`/api/xu/order/${r.body.id}`)).body.status, "paid");
// Another user cannot see this order.
await say(OTHER, "!web");
const otherToken = decodeURIComponent(/\?k=(\S+)/.exec(sent.find((s) => s.threadId === OTHER).text)[1]);
assert.equal((await call(`/api/xu/order/${r.body.id}`, null, otherToken)).status, 404);
assert.equal((await call("/api/me")).body.orders.length, 2, "both orders in the site history");

// Bad input.
assert.equal((await call("/api/xu/order", { service: "WEPLAY", quantity: 1050, account: "1" })).status, 400);
assert.equal((await call("/api/xu/order", { service: "WEPLAY", quantity: 1000, account: "1 2" })).status, 400);
assert.equal((await call("/api/nap", { amount: 5 })).status, 400);

await adjustBalance(U, -(await getBalance(U)), "admin", { note: "test cleanup" });
server.close();
console.log("web-shop OK");
process.exit(0);
