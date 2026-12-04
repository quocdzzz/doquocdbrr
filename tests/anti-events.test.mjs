// Antilink, antispam and group event images against a throwaway DB with a fake Zalo api.
// Run from this folder: node anti-events.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
const R = new URL("../src/", import.meta.url).href;
const { initDatabase } = await import(R + "database/db.js");
const { handleMessage } = await import(R + "commands/index.js");
const { handleGroupEvent } = await import(R + "services/group-events.js");
const { spamType, updateAntiLinkWindow } = await import(R + "services/anti.js");
await initDatabase();

const OWNER = "1000000001", USER = "3000000003", USER2 = "3100000031", GADMIN = "4000000004", GROUP = "5555555555", BOT = "9999999999";
const calls = [];
const sent = [];
const api = {
  botConfig: { prefix: "!", ownerId: OWNER, isMain: true, nameServer: "Shop" },
  getBotId: () => BOT,
  sendMessage: async (msg, threadId, type) => {
    sent.push({ text: msg.msg, threadId, type, attachments: msg.attachments });
    // Event images are deleted after sending: check the file really exists now.
    for (const file of msg.attachments || []) assert.ok(fs.statSync(file).size > 10000, "image rendered");
    return {};
  },
  getGroupInfo: async (id) => ({ gridInfoMap: { [id]: { name: "Nhóm Test", type: 1, creatorId: GADMIN, adminIds: [BOT] } } }),
  getUserInfo: async (uid) => ({ changed_profiles: { [uid]: { zaloName: `Người ${uid.slice(0, 2)}`, avatar: "", gender: 0 } } }),
  deleteMessage: async (m) => { calls.push(["delete", m.data.msgId]); },
  blockUsers: async (groupId, ids) => { calls.push(["block", groupId, ...ids]); },
  removeGroupAdmins: async (groupId, id) => { calls.push(["unadmin", groupId, id]); },
};
let n = 0;
async function say(uid, content, extra = {}) {
  sent.length = 0;
  n++;
  await handleMessage(api, { type: 1, threadId: GROUP, isSelf: false,
    data: { uidFrom: uid, dName: `Tester${uid.slice(0, 1)}`, content, mentions: [], msgId: `m${n}`, cliMsgId: `c${n}`, ts: String(Date.now()), ...extra } });
  return sent.map((s) => s.text).join("\n---\n");
}
const has = (name) => calls.filter((c) => c[0] === name);

// --- helpers
assert.equal(updateAntiLinkWindow([], 1).exceeded, false);
assert.equal(updateAntiLinkWindow([1, 2, 3].map(() => Date.now()), 1).exceeded, true, "4th link in 24h blocks");
const now = Date.now();
assert.equal(spamType([0, 1, 2, 3, 4].map((i) => ({ time: now - 500 + i * 100, text: `x${i}` })), now), "RAPID");
assert.equal(spamType([0, 1, 2, 3, 4].map((i) => ({ time: now - 12000 + i * 2500, text: "mua acc gia re" })), now), "REPEATED");
assert.equal(spamType([0, 1, 2, 3].map((i) => ({ time: now - 1000 + i * 100, text: "a" })), now), null);

// --- antilink
await say(OWNER, "!bot on");
assert.match(await say(USER, "!antilink on"), /không có quyền/);
assert.match(await say(OWNER, "!antilink on"), /xóa link đã được bật/);
await say(USER, "vào xem shopabc.com nhé");
assert.deepEqual(has("delete").at(-1), ["delete", `m${n}`]);
assert.match(sent[0].text, /Cảnh cáo Tester3!\nNhóm không cho phép gửi link này\./);
await say(USER, "https://evil.vn/a");
assert.match(sent[0].text, /Gửi quá 3 link trong 24 giờ/);
assert.equal(has("delete").length, 2);
calls.length = 0;
await say(USER, "hôm nay 10.000 vnd, ok không");
assert.equal(has("delete").length, 0, "plain chat untouched");

// QR code in a photo carrying a link (qrcode lib borrowed from the old bot only for this test).
{
  const QRCode = (await import("file:///C:/Users/Administrator/Desktop/zalobot-dqtV203-botbox-chinhthuc/node_modules/qrcode/lib/index.js")).default;
  const qrPng = await QRCode.toBuffer("https://lua-dao.vn/nap", { width: 400 });
  const plainPng = await QRCode.toBuffer("chao ca nha", { width: 400 });
  const { scanQr } = await import(R + "services/anti.js");
  // scanQr only fetches https: serve the images through a stub fetch.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => new Response(url.includes("plain") ? plainPng : qrPng, { headers: { "content-type": "image/png" } });
  assert.equal(await scanQr("https://img/qr.png"), "https://lua-dao.vn/nap");
  calls.length = 0;
  await say(USER2, { href: "https://img/qr.png", title: "" }, { msgType: "chat.photo" });
  assert.equal(has("delete").length, 1, "QR with a link is deleted");
  await say(USER2, { href: "https://img/plain.png", title: "" }, { msgType: "chat.photo" });
  assert.equal(has("delete").length, 1, "QR without a link is kept");
  globalThis.fetch = realFetch;
  calls.length = 0;
}
// whitelist
assert.match(await say(OWNER, "!antilink add zalo.me"), /Đã thêm link: zalo.me/);
assert.match(await say(OWNER, "!antilink list"), /1\. zalo\.me/);
await say(USER, "nhóm mình https://zalo.me/g/abc");
assert.equal(has("delete").length, 0, "whitelisted link stays");
// group admin and bot admin are never touched
await say(GADMIN, "spam.com");
await say(OWNER, "owner.com");
assert.equal(has("delete").length, 0);
// 3rd and 4th link within 24h -> block
await say(USER, "a1.com");
await say(USER, "a2.com");
assert.deepEqual(has("block").at(-1), ["block", GROUP, USER]);
assert.match(sent.map((s) => s.text).join("\n"), /KHÔNG CHO PHÉP QUẢNG CÁO[\s\S]*4 link trong 24 giờ/);
assert.match(await say(OWNER, "!antilink remove zalo.me"), /Đã xóa link/);
assert.match(await say(OWNER, "!antilink off"), /tắt/);

// --- antispam: 5 fast messages -> warning, next -> warning 2, next -> block + image + burst deleted
calls.length = 0;
assert.match(await say(OWNER, "!antispam on"), /Đã bật chức năng chống spam/);
const texts = [];
for (let i = 0; i < 7; i++) texts.push(await say(USER2, `tin ${i}`));
assert.match(texts[4], /nhắn quá nhanh/);
assert.match(texts[5], /lần nhắc thứ 2/);
assert.deepEqual(has("block").at(-1), ["block", GROUP, USER2]);
assert.ok(sent.some((s) => s.attachments?.length), "block-spam image sent");
assert.ok(has("delete").length >= 5, "burst deleted");
assert.match(await say(OWNER, "!antispam off"), /tắt/);

// --- welcome / bye images
const join = (type, members, sourceId) => handleGroupEvent(api, { type, threadId: GROUP, data: { groupName: "Nhóm Test", groupType: 1, sourceId, creatorId: GADMIN, updateMembers: members } });
sent.length = 0;
await join(1, [{ id: "8888888888", dName: "Mới" }], GADMIN);
assert.equal(sent.length, 0, "welcome off by default");
assert.match(await say(OWNER, "!welcome on"), /Đã bật chức năng chào mừng thành viên mới/);
sent.length = 0;
await join(1, [{ id: "8888888888", dName: "Mới" }], GADMIN);
assert.equal(sent.length, 1);
assert.ok(sent[0].attachments[0].includes("welcome_"));
assert.ok(!fs.existsSync(sent[0].attachments[0]), "temp image removed");
await say(OWNER, "!bye on");
sent.length = 0;
await join(2, [{ id: "8888888888" }], "8888888888");
assert.ok(sent[0]?.attachments[0].includes("goodbye_"));
// non-admin removing a member is a bug kick: blocked
calls.length = 0;
await join(3, [{ id: "7777777777" }], "6666666666");
assert.deepEqual(has("block").at(-1), ["block", GROUP, "6666666666"]);

// --- mute (câm, nín) & unmute
calls.length = 0;
assert.match(await say(USER, `!câm ${USER2}`), /không có quyền/);
assert.match(await say(OWNER, "!câm @Tester3 10m spam", { mentions: [{ uid: USER, pos: 5, len: 8 }] }), /Đã mute Tester3 \(10 phút\)/);
assert.match(await say(OWNER, "!mute list"), /Tester3/);
await say(USER, "alo tôi nói thử");
assert.deepEqual(has("delete").at(-1), ["delete", `m${n}`], "muted user message is deleted");
assert.match(await say(OWNER, "!unmute @Tester3", { mentions: [{ uid: USER, pos: 8, len: 8 }] }), /Đã gỡ mute cho Tester3/);
calls.length = 0;
await say(USER, "nói lại bình thường");
assert.equal(has("delete").length, 0, "unmuted user message is kept");
assert.match(await say(OWNER, `!nín ${USER2}`), /Đã mute/);
assert.match(await say(OWNER, "!unmute all"), /gỡ mute cho toàn bộ 1 thành viên/);

console.log("ALL TESTS PASSED (anti-events)");
process.exit(0);
