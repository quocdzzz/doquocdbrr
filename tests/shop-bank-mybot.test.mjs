// End-to-end check of zalobotsell commands against a throwaway MySQL database, with a fake Zalo api.
import assert from "node:assert/strict";
const R = new URL("../src/", import.meta.url).href;
const { initDatabase, db } = await import(R + "database/db.js");
const { handleMessage } = await import(R + "commands/index.js");
const { applySepayTransfer, getBankSettings } = await import(R + "services/sepay-server.js");
const { getBalance } = await import(R + "database/wallet.js");
const { getRentBot } = await import(R + "database/rent.js");
const { releaseExpiredOrders } = await import(R + "database/shop.js");

await initDatabase();
const OWNER = "1000000001", ADMIN = "2000000002", BUYER = "3000000003", BUYER2 = "4000000004";
const sent = [];
const api = {
  botConfig: { prefix: "!", ownerId: OWNER, isMain: true, nameServer: "Shop" },
  getBotId: () => "9999999999",
  sendMessage: async (msg, threadId, type) => { sent.push({ text: msg.msg, threadId, type }); return { message: { msgId: "1" } }; },
};
(await import(R + "services/bots.js")).setMainApi(api);
async function say(uid, content, { group = false, mentions = [] } = {}) {
  sent.length = 0;
  await handleMessage(api, { type: group ? 1 : 0, threadId: group ? "5555555555" : uid, isSelf: false,
    data: { uidFrom: uid, dName: `User${uid.slice(0, 1)}`, content, mentions } });
  return sent.map((s) => s.text).join("\n---\n");
}

// !bot on|off like the old bot: groups start off for members; "off group" silences even admins until "bot on".
assert.equal(await say("8800000088", "!shop", { group: true }), "", "group off by default");
assert.match(await say(BUYER, "!bot on", { group: true }), /^$|không có quyền/);
assert.match(await say(OWNER, "!bot on", { group: true }), /kích hoạt tương tác với bot/);
assert.match(await say("8800000088", "!shop", { group: true }), /Chưa có hàng|SHOP/i);
assert.match(await say(OWNER, "!bot off group", { group: true }), /tắt hoàn toàn bot/);
assert.equal(await say("8700000087", "!shop", { group: true }), "", "closed group: members get nothing");
assert.match(await say(OWNER, "!help", { group: true }), /Danh sách lệnh/, "the leader is always answered");
assert.match(await say(OWNER, "!bot on", { group: true }), /kích hoạt/);
assert.match(await say(OWNER, "!bot privatebot off"), /vô hiệu hóa tương tác lệnh trong tin nhắn riêng/);
assert.equal(await say("8900000089", "!shop"), "", "private commands off for members");
assert.match(await say(OWNER, "!bot privatebot on"), /kích hoạt/);
assert.match(await say(OWNER, "!bot"), /Hướng dẫn[\s\S]*bot off group/);

// Roles
assert.match(await say(BUYER, "!hang list"), /không có quyền/);
assert.match(await say(ADMIN, "!admin add 2000000002"), /không có quyền/);
assert.match(await say(OWNER, "!admin add 2000000002"), /Đã thêm admin/);
assert.match(await say(ADMIN, "!hang list"), /Chưa có hàng/);
// Extra leaders: full owner rights, added only by a leader.
const LEAD = "5100000051";
assert.match(await say(ADMIN, "!admin leader 5100000051"), /không có quyền/);
assert.match(await say(LEAD, "!bank info"), /không có quyền/);
assert.match(await say(OWNER, "!admin leader @Lead", { mentions: [{ uid: LEAD, pos: 14, len: 5 }] }), /Đã thêm leader: Lead/);
assert.match(await say(LEAD, "!bank info"), /CÀI ĐẶT NGÂN HÀNG/);
assert.match(await say(OWNER, "!admin leader"), /LEADER \(2\)[\s\S]*Lead - 5100000051/);
assert.match(await say(OWNER, "!admin leader remove 5100000051"), /Đã xoá leader/);
assert.match(await say(LEAD, "!bank info"), /không có quyền/);
assert.match(await say(OWNER, `!admin leader ${OWNER}`), /leader chính trong config/);
// High admin: all commands like a leader, but cannot hand out leader / high-admin rights.
const HIGH = "5200000052";
assert.match(await say(OWNER, `!admin cao ${HIGH}`), /Đã thêm admin cấp cao/);
assert.match(await say(HIGH, "!bank info"), /CÀI ĐẶT NGÂN HÀNG/);
assert.match(await say(HIGH, "!admin leader 5300000053"), /Chỉ leader được thêm/);
assert.match(await say(OWNER, "!admin leader"), /LEADER \(1\)/, "a high admin is not listed as leader");
assert.match(await say(OWNER, "!admin cao"), /ADMIN CẤP CAO \(1\)[\s\S]*5200000052/);
assert.match(await say(OWNER, `!admin cao remove ${HIGH}`), /Đã xoá admin cấp cao/);
assert.match(await say(HIGH, "!bank info"), /không có quyền/);

// Bank + SePay
// Only the leader may change where money goes.
assert.match(await say(ADMIN, "!bank set MB 999 hacker"), /không có quyền/);
assert.match(await say(OWNER, "!bank set MB 0123456789 nguyen van a"), /MB - 0123456789 - NGUYEN VAN A/);
assert.match(await say(OWNER, "!bank key abcdefghijklmnop"), /Đã lưu API key/);
const bank = await getBankSettings();
let r = await applySepayTransfer({ id: 1, transferType: "in", transferAmount: 100000, content: `CK nap${BUYER} thanks`, accountNumber: "0123456789" }, bank);
assert.equal(r.credited, 100000);
r = await applySepayTransfer({ id: 1, transferType: "in", transferAmount: 100000, content: `NAP${BUYER}` }, bank);
assert.equal(r.ignored, "duplicate", "same SePay id must not credit twice");
assert.equal((await applySepayTransfer({ id: 2, transferType: "out", transferAmount: 5, content: `NAP${BUYER}` }, bank)).ignored, "not_incoming");
assert.equal((await applySepayTransfer({ id: 3, transferAmount: 5, content: "hello" }, bank)).ignored, "no_code");
assert.equal(await getBalance(BUYER), 100000);

// Products
assert.match(await say(ADMIN, "!hang them nf1 | Netflix 1 tháng | 30k | Dùng chung"), /Đã thêm hàng \[NF1\]/);
assert.match(await say(ADMIN, "!hang them NF1 | Trùng | 1k"), /đã tồn tại/);
assert.match(await say(ADMIN, "!hang nhap NF1\nacc1|pass1\nacc2|pass2\n\nacc3|pass3"), /Đã nhập 3 sản phẩm.*Kho còn: 3/s);
assert.match(await say(BUYER, "!shop"), /\[NF1\] Netflix 1 tháng[\s\S]*30\.000đ \| Còn: 3/);

// Buying
assert.match(await say(BUYER, "!mua nf1 2"), /ĐƠN HÀNG #1[\s\S]*acc1\|pass1[\s\S]*acc2\|pass2/);
assert.equal(await getBalance(BUYER), 40000);
assert.match(await say(BUYER, "!mua NF1 2"), /chỉ còn 1/);
// Bank is set up, so a short wallet gets a QR for this order (held 30 min); expire it to free the item again.
assert.match(await say(BUYER2, "!mua NF1"), /ĐƠN CHỜ THANH TOÁN #1/);
await db().query("UPDATE pending_orders SET expires_at = 0");
await releaseExpiredOrders();
assert.match(await say(BUYER, "!mua NF1", { group: true }), /gửi vào tin nhắn riêng/);
assert.ok(sent.some((s) => s.threadId === BUYER && s.type === 0 && s.text.includes("acc3|pass3")), "group purchase delivered by DM");
assert.ok(!sent.some((s) => s.threadId === "5555555555" && s.text.includes("acc3")), "items never posted in group");
assert.equal(await getBalance(BUYER), 10000);
assert.match(await say(BUYER, "!donhang 1"), /acc1\|pass1/);
assert.match(await say(BUYER2, "!donhang 1"), /Không tìm thấy/);

// Concurrent buyers must not get the same item or overdraw.
await say(ADMIN, "!hang nhap NF1\nx1\nx2");
await say(ADMIN, `!congtien ${BUYER2} 100k`);
await Promise.all([say(BUYER2, "!mua NF1"), say(BUYER2, "!mua NF1"), say(BUYER2, "!mua NF1")]);
const [[{ sold }]] = await db().query("SELECT COUNT(*) sold FROM product_stock WHERE content IN ('x1','x2') AND order_id IS NOT NULL");
assert.equal(Number(sold), 2);
assert.equal(await getBalance(BUYER2), 40000);

// Money admin
assert.match(await say(ADMIN, "!congtien @Buyer 5k", { mentions: [{ uid: BUYER, pos: 10, len: 6 }] }), /Đã cộng 5\.000đ[\s\S]*15\.000đ/);
assert.ok(sent.some((s) => s.threadId === OWNER && /Admin .* đã cộng 5\.000đ/.test(s.text)), "leader is told when an admin credits a wallet");
// With a log group set, leader news goes to that group instead of the DM.
assert.match(await say(ADMIN, "!log on", { group: true }), /không có quyền/);
assert.match(await say(OWNER, "!log on", { group: true }), /Đã chọn nhóm này nhận log/);
await say(ADMIN, `!congtien ${BUYER} 1k`);
assert.ok(sent.some((s) => s.threadId === "5555555555" && s.type === 1 && /đã cộng 1\.000đ/.test(s.text)), "log goes to the log group");
assert.ok(!sent.some((s) => s.threadId === OWNER && s.text.includes("1.000đ")), "no DM once a log group is set");
assert.match(await say(OWNER, "!log off"), /Đã tắt nhóm log/);
assert.match(await say(ADMIN, `!trutien ${BUYER} 1k`), /Đã trừ/);
assert.match(await say(ADMIN, `!trutien ${BUYER} 1tr`), /Không đủ để trừ/);
assert.match(await say(BUYER, "!lichsu"), /Mua hàng/);
assert.match(await say(BUYER2, "!history"), /GIAO DỊCH GẦN NHẤT/);
// !sodu / !mycard: an account card image, with the balance in the caption.
{
  const { statSync } = await import("node:fs");
  let image = 0;
  const send = api.sendMessage;
  api.sendMessage = async (msg, ...rest) => { if (msg.attachments?.[0]) image = statSync(msg.attachments[0]).size; return send(msg, ...rest); };
  assert.match(await say(BUYER, "!mycard"), /Ví của bạn: 15\.000đ/);
  assert.ok(image > 20000, "account card rendered");
  assert.match(await say(ADMIN, `!sodu ${BUYER}`), /Ví của 3000000003: 15\.000đ/);
  api.sendMessage = send;
}

// Rental: packages, pay, manual approve
assert.match(await say(ADMIN, "!mybot themgoi 7 10k"), /Đã thêm gói 1: 7 ngày - 10\.000đ/);
assert.match(await say(BUYER, "!mybot thue", { group: true }), /Nhắn riêng/);
assert.match(await say(BUYER, "!mybot giahan 1"), /chưa có bot/);
await db().query("INSERT INTO rent_bots (owner_id, imei, cookie, user_agent, created_at, updated_at) VALUES (?, 'i', 'c', 'u', 0, 0)", [BUYER]);
assert.match(await say(BUYER, "!mybot giahan 1"), /Đã gia hạn 7 ngày[\s\S]*Chưa chạy được bot/);
assert.equal((await getRentBot(BUYER)).status, "active");
assert.equal(await getBalance(BUYER), 5000);
assert.match(await say(BUYER, "!mybot giahan 1"), /Số dư không đủ/);
assert.match(await say(ADMIN, `!mybot settime ${BUYER} -1`), /Vĩnh viễn/);
assert.match(await say(ADMIN, `!mybot subtime ${BUYER} 1d`), /Không thể trừ thời gian vô hạn/);
assert.match(await say(ADMIN, `!mybot duyet ${BUYER} 2h`), /1 giờ|2 giờ/);
assert.match(await say(ADMIN, `!mybot tuchoi ${BUYER}`), /từ chối/);
assert.match(await say(BUYER, "!mybot giahan 1"), /bị từ chối|Số dư/);
assert.match(await say(ADMIN, "!mybot list"), /Bị từ chối/);

// Help, unknown commands, rented-bot isolation
// !help is an image; its file is removed after sending.
assert.match(await say(OWNER, "!help"), /Danh sách lệnh/);
const { createHelpImage } = await import(R + "utils/help-canvas.js");
const img = await createHelpImage({ title: "DANH SÁCH LỆNH", members: [{ command: "!shop", description: "Xem hàng" }], admins: [{ command: "!bot rs", description: "Khởi động lại" }] });
const { statSync, unlinkSync } = await import("node:fs");
assert.ok(statSync(img).size > 10000, "help image rendered");
unlinkSync(img);
const reply = await say(OWNER, "!cmd map admin");
assert.match(reply, /bot: Bật\/tắt bot, đổi tên bot, khởi động lại/);
assert.match(reply, /admin: Quản lý admin, admin cấp cao, leader/);
assert.match(await say(BUYER, "!cmd"), /⭐ Lệnh: help\n   📎 alias: menu[\s\S]*Trang 1\//);
// Different users: !cmd has a 5 s cooldown per user.
assert.match(await say(BUYER2, "!cmd find weplay"), /Lệnh: xu[\s\S]*alias: weplay, muaxu, xuweplay/);
assert.match(await say("6000000006", "!cmd admin"), /không có quyền/);
assert.doesNotMatch(await say("7000000007", "!cmd map"), /congtien/, "members do not see admin commands");
assert.equal(await say(BUYER, "!cmd"), "", "second !cmd within the cooldown waits");
// Admins may restart the main bot (not run here: it would exit the test); a rented bot cannot restart the process.
api.botConfig.isMain = false;
// Main-bot admins are plain users on a rented bot, so the role check refuses first.
assert.match(await say(ADMIN, "!bot rs"), /Chỉ admin bot chính được khởi động lại bot|không có quyền/);
api.botConfig.isMain = true;
assert.match(await say(OWNER, "!bot"), /Hướng dẫn[\s\S]*!bot rs/);
// Bare prefix: pointer to the main commands, once per 30 s per user.
assert.match(await say(BUYER, "!"), /Bạn đang tìm kiếm sự trợ giúp\?[\s\S]*!help/);
assert.equal(await say(BUYER, "!"), "");
assert.equal(await say(BUYER, "!khongcolenh"), "");
// !bot nameserver: leader only, saved to config.json (spaces kept), shown at once.
{
  const fs = await import("node:fs");
  const saved = fs.readFileSync("config.json", "utf8");
  assert.match(await say(ADMIN, "!bot nameserver X"), /^$|Chỉ leader|không có quyền/);
  assert.match(await say(OWNER, "!bot nameserver admin : 0961347977"), /Đã đổi tên bot thành: admin : 0961347977/);
  assert.equal(api.botConfig.nameServer, "admin : 0961347977");
  assert.equal(JSON.parse(fs.readFileSync("config.json", "utf8")).nameServer, "admin : 0961347977");
  assert.equal(JSON.parse(fs.readFileSync("config.json", "utf8")).database.database, "zalobotsell_test", "other keys kept");
  fs.writeFileSync("config.json", saved);
  api.botConfig.nameServer = "Shop";
}
api.botConfig.isMain = false;
assert.equal(await say(BUYER, "!shop"), "", "shop is main-bot only");
console.log("ALL TESTS PASSED");
process.exit(0);
