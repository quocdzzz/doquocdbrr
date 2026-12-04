// Bank-transfer orders with automatic private delivery, WePlay coin orders and the deposit leaderboard.
// Run from this folder: node payments.test.mjs (uses the throwaway database in tests/config.json).
import assert from "node:assert/strict";
const R = new URL("../src/", import.meta.url).href;
const { initDatabase, db } = await import(R + "database/db.js");
const { handleMessage } = await import(R + "commands/index.js");
const { applySepayTransfer, getBankSettings } = await import(R + "services/sepay-server.js");
const { setMainApi } = await import(R + "services/bots.js");
const { getBalance } = await import(R + "database/wallet.js");
const { getProduct, releaseExpiredOrders } = await import(R + "database/shop.js");
const { getTopupOrder, expireTopupOrders } = await import(R + "database/topup.js");
const { periodStart } = await import(R + "commands/top.js");
const { askGeminiJson } = await import(R + "services/gemini.js");
const { quantityInText } = await import(R + "commands/chat.js");

await initDatabase();
const OWNER = "1000000001", BUYER = "3000000003", BUYER2 = "4000000004", GROUP = "5555555555";
const sent = [];
let dmBlocked = new Set();
const staffMentions = [];
const api = {
  botConfig: { prefix: "!", ownerId: OWNER, isMain: true, nameServer: "Shop" },
  getBotId: () => "9999999999",
  sendMessage: async (msg, threadId, type) => {
    if (type === 0 && dmBlocked.has(String(threadId))) throw new Error("Không thể gửi tin nhắn cho người lạ (240)");
    // Images are deleted after sending: note their size now.
    const image = msg.attachments?.[0] ? (await import("node:fs")).statSync(msg.attachments[0]).size : 0;
    sent.push({ text: msg.msg + (image > 10000 ? "\n[ẢNH]" : ""), threadId: String(threadId), type });
    if (String(threadId) === "6666666666") staffMentions.push(msg.mentions);
    return {};
  },
};
setMainApi(api);
async function say(uid, content, { group = false, thread = null } = {}) {
  sent.length = 0;
  const inGroup = group || Boolean(thread);
  await handleMessage(api, { type: inGroup ? 1 : 0, threadId: thread || (group ? GROUP : uid), isSelf: false,
    data: { uidFrom: uid, dName: `Khach${uid.slice(0, 1)}`, content, mentions: [] } });
  return sent.filter((s) => s.threadId === (thread || (group ? GROUP : uid))).map((s) => s.text).join("\n---\n");
}
const to = (uid) => sent.filter((s) => s.threadId === uid).map((s) => s.text).join("\n---\n");
let txId = 100;
const transfer = (content, amount) => { sent.length = 0; return applySepayTransfer({ id: ++txId, transferType: "in", transferAmount: amount, content }, bankCache); };

// Groups are off for members until "!bot on", like the old bot.
assert.equal(await say(BUYER, "!shop", { group: true }), "", "group off by default");
await say(OWNER, "!bot on", { group: true });
await say(OWNER, "!bot on", { thread: "6666666666" });
await say(OWNER, "!bank set MB 0123456789 SHOP TEST");
await say(OWNER, "!bank key abcdefghijklmnop");
const bankCache = await getBankSettings();
await say(OWNER, "!hang them NF1 | Netflix 1 tháng | 30k");
await say(OWNER, "!hang nhap NF1\nacc1|p1\nacc2|p2");

// --- Goods: not enough in wallet -> held stock + QR with DH code, leader told.
let reply = await say(BUYER, "!mua NF1", { group: true });
assert.match(reply, /ĐƠN CHỜ THANH TOÁN #1[\s\S]*\[ẢNH\]/);
assert.doesNotMatch(reply, /Số TK|Chủ TK/, "only the QR, no account details in the text");
assert.match(to(OWNER), /ĐƠN CHỜ THANH TOÁN DH1[\s\S]*Cần chuyển: 30\.000đ/);
assert.equal((await getProduct("NF1")).stock, 1, "held item is not for sale");
await say(OWNER, "!congtien 4000000004 100k");
await say(BUYER2, "!mua NF1");
assert.match(await say(BUYER2, "!mua NF1"), /chỉ còn 0|ĐƠN CHỜ/, "second buyer cannot take the held item");

// Payment arrives (bank lowercases/strips spaces) -> delivered privately + leader told.
let result = await transfer("MBVCB.123 dh 1 chuyen tien", 30000);
assert.equal(result.delivered, true);
assert.match(to(BUYER), /Thanh toán thành công[\s\S]*ĐƠN HÀNG #\d+[\s\S]*acc1\|p1/);
assert.match(to(OWNER), /ĐÃ THANH TOÁN đơn #\d+[\s\S]*đã gửi tin riêng/);
assert.ok(!sent.some((s) => s.threadId === GROUP && s.text.includes("acc1")), "items never posted in the group");
assert.equal(await getBalance(BUYER), 0);
result = await transfer("DH1", 30000);
assert.equal(result.delivered, false, "a second transfer for a paid order only tops up the wallet");
assert.equal(await getBalance(BUYER), 30000);
await say(OWNER, "!trutien 3000000003 30k");

// Underpaid transfer: money kept in wallet, order not delivered.
await say(OWNER, "!hang nhap NF1\nacc3|p3");
await say(BUYER, "!mua NF1");
const [[{ maxId }]] = await db().query("SELECT MAX(id) maxId FROM pending_orders");
result = await transfer(`DH${maxId}`, 10000);
assert.equal(result.delivered, false);
assert.match(to(BUYER), /chuyển thiếu[\s\S]*Tiền đã vào ví/);
assert.equal(await getBalance(BUYER), 10000);

// DM refused by Zalo -> told in the chat where they ordered.
await say(OWNER, "!hang nhap NF1\nacc4|p4");
await say(BUYER, "!mua NF1 1", { group: true });
const [[{ lastId }]] = await db().query("SELECT MAX(id) lastId FROM pending_orders");
dmBlocked = new Set([BUYER]);
result = await transfer(`DH${lastId}`, 30000);
dmBlocked = new Set();
assert.equal(result.delivered, false);
assert.match(sent.find((s) => s.threadId === GROUP)?.text || "", /chưa nhắn riêng được[\s\S]*!donhang/);

// One open order per customer: ordering again replaces the old hold instead of locking more stock.
await say(OWNER, "!hang nhap NF1\nacc5|p5\nacc6|p6");
const free = (await getProduct("NF1")).stock;
await say(BUYER, "!mua NF1");
await say(BUYER, "!mua NF1");
await say(BUYER, "!mua NF1");
assert.equal((await getProduct("NF1")).stock, free - 1, "three orders in a row hold only one item");
// Expiry gives held stock back.
await db().query("UPDATE pending_orders SET expires_at = 0 WHERE status = 'pending'");
await releaseExpiredOrders();
assert.equal((await getProduct("NF1")).stock, free);

// The QR price is honoured even if the leader changes the price before the customer pays.
await say(BUYER, "!trutien 3000000003 10k");
await say(OWNER, "!trutien 3000000003 10k");
const priced = /ĐƠN CHỜ THANH TOÁN #(\d+)/.exec(await say(BUYER, "!mua NF1"))?.[1];
await say(OWNER, "!hang gia NF1 60k");
result = await transfer(`DH${priced}`, 30000);
assert.equal(result.delivered, true, "30k QR still buys after a price rise to 60k");
assert.equal(await getBalance(BUYER), 0);
await say(OWNER, "!hang gia NF1 30k");

// --- WePlay coins: setup by the leader
const STAFF_GROUP = "6666666666", SHIPPER = "7000000007", BUYER3 = "6000000006";
assert.match(await say(OWNER, "!xu room 889911"), /room 889911/);
assert.match(await say(BUYER, "!xu add box", { thread: STAFF_GROUP }), /không có quyền/);
assert.match(await say(OWNER, "!xu add box", { thread: STAFF_GROUP }), /Đã chọn nhóm giao Xu WePlay: 6666666666/);
assert.match(to(STAFF_GROUP), /Nhóm này sẽ nhận đơn Xu WePlay đã thanh toán và ID game khách gửi/);
reply = await say(BUYER, "!xu");
assert.match(reply, /bao nhiêu xu[\s\S]*\[ẢNH\]/, "price list is an image");
const { priceTable } = await import(R + "commands/topup.js");
assert.match(priceTable(await (await import(R + "database/topup.js")).getService("WEPLAY"), "!", "xu mua"),
  /Gói 1: 1\.000 xu - 22\.000đ[\s\S]*Gói 3: 5\.000 xu - 110\.000đ[\s\S]*Gói 7: 100\.000 xu - 2\.200\.000đ[\s\S]*bước 100/);
assert.match(await say(BUYER, "!xu mua 500"), /Tối thiểu 1\.000/);
assert.match(await say(BUYER, "!xu mua 1050"), /bội của 100/);

// Paid from wallet (WePlay ID is optional): buyer told the room, staff group and leader told.
await say(OWNER, "!congtien 3000000003 200k");
reply = await say(BUYER, "!xu mua g3 12345678 vi");
assert.match(reply, /Đã trừ 110\.000đ[\s\S]*5\.000 xu Xu WePlay[\s\S]*ID WePlay: 12345678/);
assert.match(to(BUYER), /Đơn #1 đã thanh toán: 5\.000 xu\.\n📝 Bạn có ghi chú gì cho người giao không\?/);
assert.doesNotMatch(to(BUYER), /889911/, "the room is told only when a deliverer takes the order");
assert.doesNotMatch(to(STAFF_GROUP), /ĐƠN XU MỚI/, "deliverers wait for the note");
assert.match(to(OWNER), /ĐƠN XU #1 ĐÃ THANH TOÁN \(ví\)[\s\S]*Chờ khách gửi ghi chú/);
assert.match(await say(BUYER, "giao nhanh giúp em nha"), /Đã ghi chú cho đơn #1: giao nhanh giúp em nha\nVui lòng vào room ID này[\s\S]*ID room: 889911\nMật khẩu room: 0303$/);
assert.match(to(STAFF_GROUP), /^@All ĐƠN XU MỚI #1\nSố lượng: 5\.000 xu\nKhách: Khach3\nID WePlay: 12345678\nGhi chú: giao nhanh giúp em nha\nRoom: 889911$/m);
assert.equal(await say(BUYER, "cảm ơn shop"), "", "only one note per order");
assert.equal(await getBalance(BUYER), 200000 - 110000);

// The conversation from the leader's example, in private, without Gemini (fallback wording).
assert.equal(await say(BUYER3, "chào shop"), "", "chit-chat without Gemini gets no reply");
assert.match(await say(BUYER3, "shop ơi bán xu weplay ko"), /bạn muốn mua bao nhiêu xu/i);
reply = await say(BUYER3, "e mua 1k ạ");
const xu = /ĐƠN #(\d+): 1\.000 xu Xu WePlay = 22\.000đ/.exec(reply)?.[1];
assert.ok(xu, reply);
assert.match(reply, /\[ẢNH\]/);
assert.match(to(OWNER), new RegExp(`ĐƠN XU CHỜ THANH TOÁN #${xu}`));
result = await transfer(`chuyen tien XU${xu}`, 22000);
assert.equal(result.paid, true);
assert.match(to(BUYER3), new RegExp(`Đã nhận 22\\.000đ\\. Đơn #${xu} đã thanh toán: 1\\.000 xu\\.\\n👉 Gửi ID WePlay của bạn`));
assert.doesNotMatch(to(STAFF_GROUP), /ĐƠN XU MỚI/, "deliverers are called only once the game ID is known");
assert.match(await say(BUYER3, "55556666"), /Đã nhận ID WePlay: 55556666[\s\S]*ghi chú/);
assert.match(await say(BUYER3, "Không"), new RegExp(`Đơn #${xu}: không có ghi chú`));
assert.match(to(STAFF_GROUP), new RegExp(`^@All ĐƠN XU MỚI #${xu}\\nSố lượng: 1\\.000 xu\\nKhách: Khach6\\nID WePlay: 55556666\\nRoom`));
// Groups are ignored until an admin turns reply on there; then chit-chat stays quiet but xu questions get answered.
assert.equal(await say(BUYER3, "bán xu k a", { group: true }), "");
assert.match(await say(BUYER3, "!reply on", { group: true }), /không có quyền/);
assert.match(await say(OWNER, "!reply on", { group: true }), /Đã bật reply ở nhóm này/);
assert.match(await say(BUYER3, "bán xu k a", { group: true }), /Shop có bán Xu WePlay[\s\S]*bao nhiêu xu[\s\S]*\[ẢNH\]/);
assert.equal(await say(BUYER3, "hôm nay trời đẹp ghê", { group: true }), "");
assert.match(await say(BUYER3, "lấy 2k nha", { group: true }), /2\.000 xu Xu WePlay = 44\.000đ[\s\S]*\[ẢNH\]/);
assert.match(await say(OWNER, "!reply status"), /Số nhóm đang bật: 1/);
await say(OWNER, "!reply rieng off");
assert.equal(await say(BUYER3, "bán xu k a"), "", "private reply turned off");
await say(OWNER, "!reply rieng on");


// Deliverers in the staff group take and finish orders; one order, one deliverer.
const inStaff = (uid, text) => say(uid, text, { thread: STAFF_GROUP });
assert.match(await inStaff(SHIPPER, "!xu don"), /CHỜ GIAO \(2\)/);
// Plain "nhận <mã>" / "xong <mã>" in the deliverers' group, no "!xu" needed.
assert.match(await inStaff(SHIPPER, `nhận ${xu}`), new RegExp(`đã nhận đơn #${xu}, vào room 889911`));
assert.match(to(BUYER3), new RegExp(`Đơn #${xu} đã có người nhận\\.\\nVui lòng vào room ID này, đợi tầm 1-5 phút sẽ có người giao xu\\.\\nID room: 889911\\nMật khẩu room: 0303$`));
assert.equal(await say(SHIPPER, `nhận ${xu}`, { group: true }), "", "only in the deliverers' group");
assert.match(await inStaff("7100000071", `!xu nhan ${xu}`), /đã có Khach7 nhận/);
assert.match(await inStaff("7100000071", `!xu xong ${xu}`), /do Khach7 nhận/);
assert.match(await inStaff(SHIPPER, `!xu huy ${xu}`), /Chỉ admin/);
await inStaff(SHIPPER, `xong ${xu}`);
assert.match(to(BUYER3), new RegExp(`ĐƠN #${xu} ĐÃ GIAO XONG[\\s\\S]*1\\.000 xu`));
assert.match(to(OWNER), new RegExp(`#${xu} đã giao xong bởi Khach7`));
assert.match(await say(SHIPPER, "!xu don"), /chưa có đơn xu/, "outside the staff group a deliverer is just a customer");

// Leader completes / cancels with refund.
await say(OWNER, "!xu xong 1 đã nạp lúc 10h");
assert.match(to(BUYER), /ĐƠN #1 ĐÃ GIAO XONG[\s\S]*5\.000 xu vào ID WePlay 12345678[\s\S]*đã nạp lúc 10h/);
assert.match(await say(OWNER, "!xu xong 1"), /Chỉ hoàn tất được đơn đã thanh toán/);
reply = await say(BUYER, "!xu mua 2k vi");
const second = /Đã trừ/.test(reply) ? (await db().query("SELECT MAX(id) id FROM topup_orders"))[0][0].id : null;
const before = await getBalance(BUYER);
await say(OWNER, `!xu huy ${second} sai ID`);
assert.match(to(BUYER), /ĐÃ BỊ HUỶ[\s\S]*sai ID[\s\S]*hoàn 44\.000đ/);
assert.equal(await getBalance(BUYER), before + 44000);
assert.match(await say(OWNER, `!xu huy ${second}`), /Không huỷ được/);

// Unpaid coin order expires.
const unpaid = /ĐƠN #(\d+)/.exec(await say(BUYER2, "!xu mua 100000"))?.[1];
await db().query("UPDATE topup_orders SET expires_at = 0 WHERE status = 'unpaid'");
await expireTopupOrders();
assert.equal((await getTopupOrder(unpaid)).status, "expired");

// Review fixes: upper-case subcommands, order commands without an id.
assert.match(await say(OWNER, "!xu TAT"), /tạm ngừng/);
assert.match(await say(OWNER, "!xu BAT"), /mở bán/);
assert.match(await say(OWNER, "!xu MIN 1000"), /min = 1\.000/);
assert.match(await say(OWNER, "!xu nhan"), /Thiếu mã đơn/);
assert.match(await say(OWNER, "!xu check"), /ĐƠN CHỜ DUYỆT|Không có đơn nào đang chờ/);
assert.match(await say(BUYER, "!xu check"), /ĐƠN XU CỦA BẠN|chưa có đơn xu/);

// Leader tunes prices: discounted higher tier.
assert.match(await say(OWNER, "!xu goi add 200000 4200k"), /Gói 8: 200\.000 xu - 4\.200\.000đ/);
assert.match(await say(OWNER, "!xu gia 21000"), /21\.000đ \/ 1\.000 xu/);
assert.match(await say(BUYER, "!xu"), /\[ẢNH\]/);
assert.match(priceTable(await (await import(R + "database/topup.js")).getService("WEPLAY"), "!", "xu mua"), /Gói 1: 1\.000 xu - 21\.000đ[\s\S]*Gói 8: 200\.000 xu - 4\.200\.000đ/);
assert.match(await say(BUYER, "!xu gia 1"), /không có quyền/);

// --- Gemini: model fallback and JSON parsing (fake server, no real key needed).
const asked = [];
const fakeFetch = async (url) => {
  const model = /models\/([^:]+):/.exec(url)[1];
  asked.push(model);
  if (model === "gemini-flash-lite-latest") return { ok: false, status: 429, text: async () => '{"retryDelay": "30s"}' };
  return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: '```json\n{"intent":"buy_xu","quantity":1000}\n```' }] } }] }) };
};
const answer = await askGeminiJson("sys", "e mua 1k xu", { fetchImpl: fakeFetch, key: "k" });
assert.deepEqual(answer, { intent: "buy_xu", quantity: 1000 });
assert.deepEqual(asked, ["gemini-flash-lite-latest", "gemini-3.1-flash-lite"]);
await askGeminiJson("sys", "x", { fetchImpl: fakeFetch, key: "k" });
assert.equal(asked.at(-1), "gemini-3.1-flash-lite", "a model out of quota rests until its retry time");
await assert.rejects(askGeminiJson("s", "x", { key: "k", fetchImpl: async () => ({ ok: false, status: 403, text: async () => "" }) }), /không hợp lệ/);
assert.equal(quantityInText("e mua 1k xu ạ"), 1000);
assert.equal(quantityInText("cho 2 nghìn xu"), 2000);
assert.equal(quantityInText("1.500 xu"), 1500);

// --- A second SePay account: its own key and bank account, same webhook link.
assert.match(await say(OWNER, "!bank sepay add shop2 9988776655 zyxwvutsrqponm"), /Đã thêm tài khoản SePay "shop2"[\s\S]*\/sepay\/shop2/);
assert.match(await say(OWNER, "!bank sepay add x 9988776655 zyxwvutsrqponm"), /đã được dùng/);
assert.match(await say(OWNER, "!bank sepay list"), /chinh: STK 0123456789[\s\S]*shop2: STK 9988776655/);
const { startSepayServer } = await import(R + "services/sepay-server.js");
const server = startSepayServer(3497);
await new Promise((r) => setTimeout(r, 200));
const hook = (path, key, body) => fetch(`http://127.0.0.1:3497${path}`, {
  method: "POST", headers: { Authorization: `Apikey ${key}`, "content-type": "application/json" }, body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, ...(await r.json()) }));
const b2 = await getBalance(BUYER2);
let res = await hook("/sepay/shop2", "zyxwvutsrqponm", { id: 9001, transferType: "in", transferAmount: 15000, accountNumber: "9988776655", content: `NAP${BUYER2}` });
assert.deepEqual([res.status, res.account, res.credited], [200, "shop2", 15000]);
res = await hook("/sepay", "zyxwvutsrqponm", { id: 9002, transferType: "in", transferAmount: 15000, accountNumber: "0123456789", content: `NAP${BUYER2}` });
assert.equal(res.ignored, "other_account", "shop2's key cannot credit transfers into the main account");
res = await hook("/sepay", "abcdefghijklmnop", { id: 9003, transferType: "in", transferAmount: 1000, accountNumber: "0123456789", content: `NAP${BUYER2}` });
assert.deepEqual([res.account, res.credited], ["chinh", 1000]);
assert.equal((await hook("/sepay", "wrong-key-123456", { id: 9004 })).status, 401);
assert.equal(await getBalance(BUYER2), b2 + 16000);
assert.match(await say(OWNER, "!bank sepay remove shop2"), /Đã xoá/);
assert.equal((await hook("/sepay/shop2", "zyxwvutsrqponm", { id: 9005 })).status, 401);
server.close();

// --- Top deposits (only real bank deposits count, not admin credits).
reply = await say(BUYER2, "!topnap all");
assert.match(reply, /TOP NẠP MỌI THỜI ĐIỂM[\s\S]*1\. Khach3 - 130\.000đ[\s\S]*2\. Khach6 - 22\.000đ/);
assert.match(reply, /Khach4 \(bạn\) - 16\.000đ/, "only Khach4's two bank deposits count, not the 100k admin credit");
assert.match(await say(BUYER, "!topnap thang"), /THÁNG NÀY[\s\S]*\(bạn\)/);
const monday = new Date(periodStart("tuan", Date.UTC(2026, 10, 19, 5)) + 7 * 3_600_000);
assert.equal(monday.getUTCDay(), 1);
assert.equal(monday.toISOString().slice(0, 16), "2026-11-16T00:00");
// After !xu, a bare "1" / "gói 2" / "3k" places the order with a QR (no prefix, no reply, even with reply off).
{
  const B = "8100000081";
  await say(OWNER, "!xu gia 22000");
  await say(OWNER, "!reply rieng off");
  assert.equal(await say(B, "1"), "", "a number means nothing before the price list");
  await say(B, "!xu");
  // The choice is saved in MySQL, so it survives a bot restart.
  const { flushChoices } = await import(R + "commands/topup.js");
  await flushChoices();
  const { getSetting } = await import(R + "database/db.js");
  assert.ok(Object.keys(await getSetting("xuChoices", {})).some((k) => k.endsWith(`:${B}:${B}`)), "choice saved");
  assert.match(await say(B, "500"), /Tối thiểu 1\.000[\s\S]*Nhắn lại/);
  reply = await say(B, "1");
  const id = /ĐƠN #(\d+): 1\.000 xu Xu WePlay = 22\.000đ/.exec(reply)?.[1];
  assert.ok(id, reply);
  assert.match(reply, /\[ẢNH\]/);
  assert.equal(await say(B, "2"), "", "choice used up once the order is placed");
  await say(B, "!xu");
  assert.match(await say(B, "gói 2"), /2\.000 xu Xu WePlay = 44\.000đ/);
  await say(B, "!xu");
  assert.match(await say(B, "3k"), /3\.000 xu Xu WePlay = 66\.000đ/);
  // "0" -> a step asking for the quantity; then any number is a quantity (not a package).
  await say(B, "!xu");
  assert.match(await say(B, "0"), /Nhập số xu bạn muốn mua \(từ 1\.000, bước 100\)/);
  assert.match(await say(B, "5"), /Tối thiểu 1\.000/);
  assert.match(await say(B, "2500"), /2\.500 xu Xu WePlay = 55\.000đ/);
  await say(B, "!xu");
  assert.match(await say(B, "tự nhập"), /Nhập số xu/);
  assert.match(await say(B, "1.5k"), /1\.500 xu Xu WePlay = 33\.000đ/);
  // Own price for one package: choosing it charges that price.
  assert.match(await say(OWNER, "!xu goi 1 20k"), /Gói 1 \(1\.000 xu\): 20\.000đ/);
  assert.match(await say(OWNER, "!xu goi 1 abc"), /CÀI ĐẶT XU/);
  await say(B, "!xu");
  assert.match(await say(B, "1"), /1\.000 xu Xu WePlay = 20\.000đ/);
  assert.match(await say(OWNER, "!xu goi 1 0"), /Gói 1 \(1\.000 xu\): 22\.000đ/);
  // Paying the QR approves the order straight away.
  assert.equal((await transfer(`XU${id}`, 22000)).paid, true);
  await say(OWNER, "!reply rieng on");
}
// The price list is not sent again and again: once, then a short pointer; unrelated chat gets no xu answer.
{
  const C = "8200000082";
  assert.match(await say(C, "bán xu ko shop"), /Shop có bán[\s\S]*\[ẢNH\]/);
  reply = await say(C, "còn xu k ad");
  assert.doesNotMatch(reply, /\[ẢNH\]|Shop có bán/);
  assert.match(reply, /Bạn nhắn số gói/);
  assert.doesNotMatch(await say(C, "trời hôm nay đẹp ghê"), /Shop có bán|\[ẢNH\]/);
}
// Wallet top-up: !nap shows only the QR; the bank transfer NAP<uid> credits that uid, and the
// customer's name (saved when they used a command) shows on the deposit leaderboard.
{
  const D = "9100000091";
  reply = await say(D, "!nap 50k");
  assert.match(reply, /NẠP TIỀN VÀO VÍ[\s\S]*\[ẢNH\]/);
  assert.doesNotMatch(reply, /Số TK|Chủ TK/);
  assert.equal((await transfer(`MBVCB.123 NAP${D} chuyen tien`, 50000)).credited, 50000);
  assert.equal(await getBalance(D), 50000);
  const [[w]] = await db().query("SELECT name FROM wallets WHERE uid = ?", [D]);
  assert.equal(w.name, "Khach9");
  assert.match(await say(D, "!topnap all"), /Khach9 \(bạn\) - 50\.000đ/);
}
// After paying, the buyer is asked for the game ID; a plain number is saved on the order and sent to the deliverers.
{
  const G = "9200000092";
  await say(OWNER, "!reply rieng off"); // works even without AI reply
  await say(G, "!xu");
  const id = /ĐƠN #(\d+)/.exec(await say(G, "1"))?.[1];
  assert.ok(id);
  await transfer(`XU${id}`, 22000);
  assert.match(to(G), /đã thanh toán[\s\S]*👉 Gửi ID WePlay của bạn/);
  assert.doesNotMatch(to("6666666666"), /ĐƠN XU MỚI/, "no call before the ID");
  assert.equal(await say(G, "id mình đây nha"), "", "text with spaces is not taken as an ID");
  sent.length = 0;
  reply = await say(G, "Ab_12#x.y@!");
  assert.match(reply, new RegExp(`Đã nhận ID WePlay: Ab_12#x\\.y@! cho đơn #${id}`));
  assert.doesNotMatch(to("6666666666"), /ĐƠN XU MỚI/, "no call before the note");
  await say(G, "k");
  assert.match(to("6666666666"), new RegExp(`^@All ĐƠN XU MỚI #${id}\\nSố lượng: 1\\.000 xu\\nKhách: Khach9\\nID WePlay: Ab_12#x\\.y@!`));
  assert.doesNotMatch(to("6666666666"), /Nhận đơn|Giao xong|nhận \d/, "no instruction lines at the end");
  assert.deepEqual(staffMentions.at(-1), [{ pos: 0, uid: "-1", len: 4 }], "tags everyone in the deliverers' group");
  assert.equal((await getTopupOrder(Number(id))).account, "Ab_12#x.y@!");
  assert.equal(await say(G, "11112222"), "", "only once: the order has its ID now");
  await say(OWNER, "!reply rieng on");
}
// !duyet: waiting orders, manual approval (same path as SePay, once only), cancel, history.
{
  const M = "9300000093";
  await say(M, "!xu");
  const id = /ĐƠN #(\d+)/.exec(await say(M, "1"))?.[1];
  assert.ok(id);
  assert.match(await say(M, "!duyet"), /không có quyền/);
  assert.match(await say(OWNER, "!duyet"), new RegExp(`ĐƠN CHỜ DUYỆT[\\s\\S]*XU${id} \\| Khach9 \\| 1\\.000 xu \\| 22\\.000đ \\| Chờ CK`));
  assert.match(await say(OWNER, `!duyet xu${id}`), new RegExp(`Đã duyệt tay XU${id} \\(22\\.000đ\\)`));
  assert.equal((await getTopupOrder(Number(id))).status, "paid");
  assert.match(to(M), /đã thanh toán[\s\S]*👉 Gửi ID WePlay/);
  assert.match(await say(M, "WP_M1"), /Đã nhận ID WePlay: WP_M1/);
  await say(M, "không có");
  assert.match(await say(OWNER, `!duyet XU${id}`), /đã được xử lý/);
  assert.equal(await getBalance(M), 0, "credited then spent on the order: not paid twice");
  assert.match(await say(OWNER, "!duyet lichsu"), new RegExp(`XU${id} \\| Khach9 \\| 22\\.000đ`));
  await say(M, "!xu");
  const id2 = /ĐƠN #(\d+)/.exec(await say(M, "2"))?.[1];
  assert.match(await say(OWNER, `!duyet huy XU${id2}`), new RegExp(`Đã huỷ đơn XU${id2}`));
  assert.equal((await getTopupOrder(Number(id2))).status, "cancelled");

  // !xu check (admin): numbered list with transfer code and amount; answering "1" approves that order.
  await say(M, "!xu");
  const id3 = /ĐƠN #(\d+)/.exec(await say(M, "3"))?.[1];
  await db().query("UPDATE topup_orders SET status = 'cancelled' WHERE status IN ('unpaid', 'expired') AND id <> ?", [id3]);
  await db().query("UPDATE pending_orders SET status = 'cancelled' WHERE status IN ('pending', 'expired')");
  reply = await say(OWNER, "!xu check donhang");
  assert.match(reply, new RegExp(`ĐƠN CHỜ DUYỆT \\(1\\)[\\s\\S]*1\\. XU${id3} \\| Khach9 \\| 5\\.000 xu \\| 110\\.000đ \\| Chờ CK[\\s\\S]*Nhắn số thứ tự`));
  assert.equal(await say(M, "1"), "", "a customer's number does not approve anything");
  assert.match(await say(OWNER, "1"), new RegExp(`Đã duyệt tay XU${id3} \\(110\\.000đ\\)`));
  assert.equal((await getTopupOrder(Number(id3))).status, "paid");
  assert.match(await say(OWNER, "1"), /Không có số 1/, "the same number does not approve twice");
  assert.match(await say(OWNER, "5"), /Không có số 5/);

  // "all" after the list approves every listed order; "!duyet huy all" cancels every waiting one.
  const N = "9400000094", N2 = "9500000095";
  await say(N, "!xu");
  const a = /ĐƠN #(\d+)/.exec(await say(N, "1"))?.[1];
  await say(N2, "!xu");
  const b = /ĐƠN #(\d+)/.exec(await say(N2, "2"))?.[1];
  assert.match(await say(OWNER, "!xu check"), /ĐƠN CHỜ DUYỆT \(2\)[\s\S]*Nhắn "all"/);
  assert.match(await say(OWNER, "all"), new RegExp(`Đã duyệt 2 đơn: XU${b}, XU${a}`));
  assert.equal((await getTopupOrder(Number(a))).status, "paid");
  assert.equal((await getTopupOrder(Number(b))).status, "paid");
  assert.match(await say(OWNER, "all"), /Không còn đơn nào/);
  await say(N, "!xu");
  const c = /ĐƠN #(\d+)/.exec(await say(N, "1"))?.[1];
  assert.match(await say(OWNER, "!duyet huy all"), new RegExp(`Đã huỷ 1 đơn: XU${c}`));
  assert.match(await say(OWNER, "!xu help"), /HƯỚNG DẪN LỆNH XU[\s\S]*!xu add box[\s\S]*!duyet all/);
  reply = await say(N, "!xu help");
  assert.match(reply, /KHÁCH HÀNG/);
  assert.doesNotMatch(reply, /add box|CÀI ĐẶT/, "customers only see their part");
  assert.equal((await getTopupOrder(Number(c))).status, "cancelled");
}
console.log("ALL TESTS PASSED (payments)");
process.exit(0);

