// Checks sticker, join/autojoin, prs and pr against a throwaway DB with a fake Zalo api.
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const R = new URL("../src/", import.meta.url).href;
const require = createRequire(new URL("../package.json", import.meta.url));
const sharp = require("sharp");
const ffmpegPath = require("@ffmpeg-installer/ffmpeg").path;

const { initDatabase } = await import(R + "database/db.js");
const { handleMessage } = await import(R + "commands/index.js");
// The test serves its media from 127.0.0.1, which the sticker command blocks for real users.
(await import(R + "commands/sticker.js")).stickerOptions.allowPrivateHosts = true;
const { extractGroupLinks, classifyJoinError, chatLocked, getAutoJoin } = await import(R + "services/auto-join.js");
const { isDue, minutesToNext, getPr, sendPrTo } = await import(R + "services/pr.js");
const { handleGroupEvent, getWelcomePm, isJoinSpam } = await import(R + "services/group-events.js");
await initDatabase();

const OWNER = "1000000001", USER = "3000000003", GROUP = "5555555555", BOT = "9999999999";
const calls = [];
const sent = [];
const fake = {
  groupByLink: { groupId: "7777777777", name: "Nhóm Test", totalMember: 10, setting: { lockSendMsg: 0 } },
  joinError: null,
};
const api = {
  botConfig: { prefix: "!", ownerId: OWNER, isMain: true, nameServer: "Shop" },
  getBotId: () => BOT,
  sendMessage: async (msg, threadId, type) => { sent.push({ text: msg.msg, threadId, type }); return {}; },
  getGroupInfoByLink: async (link) => { calls.push(["info", link]); if (link.includes("none")) throw new Error("not found"); return fake.groupByLink; },
  getGroupInfo: async () => ({ gridInfoMap: {} }),
  joinGroup: async (link) => { calls.push(["join", link]); if (link.includes("none")) throw new Error("not found"); if (fake.joinError) throw fake.joinError; return {}; },
  setMute: async (...a) => { calls.push(["mute", ...a]); },
  getAllGroups: async () => ({ gridVerMap: { [GROUP]: 1, "6666666666": 1 } }),
  leaveGroup: async (id) => { calls.push(["leave", id]); },
  sendImage: async (url, target, caption, ttl) => { calls.push(["image", url, target.threadId, caption, ttl]); },
  sendVideo: async (o) => { calls.push(["video", o.videoUrl, o.threadId]); },
  sendBusinessCard: async (_m, uid, text, type, threadId) => { calls.push(["card", uid, text, type, threadId]); },
  uploadAttachment: async (paths) => { calls.push(["upload", paths[0], fs.statSync(paths[0]).size]); return [{ fileUrl: "https://f1.dlfl.vn/x/sticker" }]; },
  sendCustomSticker: async (_m, a, b, w, h) => { calls.push(["customSticker", a, w, h]); },
  getStickersByKeyword: async (k) => [{ id: 11, cateId: 22, type: 7, k }],
  getStickersDetail: async ([id]) => [{ id, cateId: 33, type: 7, stickerUrl: "u" }],
  sendSticker: async (s, threadId) => { calls.push(["sticker", s.id, s.cateId, threadId]); },
};
async function say(uid, content, { group = true, mentions = [], quote } = {}) {
  sent.length = 0;
  await handleMessage(api, { type: group ? 1 : 0, threadId: group ? GROUP : uid, isSelf: false,
    data: { uidFrom: uid, dName: "Tester", content, mentions, ...(quote ? { quote } : {}) } });
  await new Promise((r) => setTimeout(r, 50));
  return sent.map((s) => s.text).join("\n---\n");
}
const has = (name) => calls.filter((c) => c[0] === name);

// --- link helpers
assert.deepEqual(extractGroupLinks("vào đây zalo.me/g/abc123 và https://zalo.me/g/abc123 x"), ["https://zalo.me/g/abc123"]);
assert.deepEqual(extractGroupLinks("abczalo.me/g/xyz"), []);
assert.equal(classifyJoinError(new Error("Waiting for approve")), "waiting");
assert.equal(classifyJoinError({ code: 221, message: "x" }), "limit_day");
assert.equal(chatLocked({ setting: { lockSendMsg: 1 } }), true);
assert.equal(chatLocked({ setting: { lockSendMsg: 0 } }), false);
assert.equal(chatLocked({}), null);

// --- join
await say(OWNER, "!bot on");
assert.match(await say(USER, "!join https://zalo.me/g/abc"), /không có quyền/);
assert.match(await say(OWNER, "!join https://zalo.me/g/abc"), /Nhóm Test[\s\S]*tham gia vào nhóm thành công/);
assert.equal(has("join").length, 1);
assert.equal(has("mute").at(-1)[1], "7777777777");
assert.deepEqual((await getPr(api)).groups, ["7777777777"], "a joined group goes on the PR list (auto add is on by default)");
fake.joinError = new Error("Bạn đã là thành viên của nhóm");
assert.match(await say(OWNER, "!join zalo.me/g/abc"), /Đã là thành viên/);
fake.joinError = null;
fake.groupByLink = { ...fake.groupByLink, setting: { lockSendMsg: 1 } };
assert.match(await say(OWNER, "!join zalo.me/g/abc"), /đang khóa chat/);
fake.groupByLink = { ...fake.groupByLink, setting: { lockSendMsg: 0 } };
assert.match(await say(OWNER, "!join https://zalo.me/g/none"), /không tồn tại/);
{
  const realInfo = api.getGroupInfoByLink;
  api.getGroupInfoByLink = async () => { throw new Error("ginfo failed"); };
  assert.match(await say(OWNER, "!join https://zalo.me/g/fallback"), /tham gia vào nhóm thành công/);
  api.getGroupInfoByLink = realInfo;
}

// --- autojoin
calls.length = 0;
await say(USER, "mời vào https://zalo.me/g/auto1");
assert.equal(has("join").length, 0, "off by default");
assert.match(await say(OWNER, "!autojoin on"), /Đã bật AutoJoin/);
assert.match(await say(OWNER, "!autojoin on"), /đã bật từ trước/);
await say(USER, "mời vào https://zalo.me/g/auto1");
await new Promise((r) => setTimeout(r, 100));
assert.equal(has("join").length, 1, "joins link posted in enabled group");
await say(USER, "lại https://zalo.me/g/auto1");
await new Promise((r) => setTimeout(r, 100));
assert.equal(has("join").length, 1, "cooldown prevents rejoin spam");
assert.match(await say(OWNER, "!autojoin off all"), /tắt AutoJoin cho tất cả/);
assert.equal((await getAutoJoin(api)).groups[GROUP], false);
assert.match(await say(OWNER, "!join auto on"), /bật AutoJoin cho tất cả/);
assert.equal((await getAutoJoin(api)).all, true);

// --- prs
assert.match(await say(OWNER, "!prs group add"), /thêm 1 nhóm/);
assert.match(await say(OWNER, "!prs edit noidung Dòng 1\nDòng 2"), /cập nhật nội dung/);
assert.match(await say(OWNER, "!prs edit thoigian add 8:00 20:30 25:00"), /08:00, 20:30/);
assert.match(await say(OWNER, "!prs edit image add", { quote: { attach: JSON.stringify({ hdUrl: "https://img/1.jpg" }) } }), /thêm ảnh \(1\)/);
assert.match(await say(OWNER, "!prs edit card add me Liên hệ shop"), /danh thiếp/);
assert.match(await say(OWNER, "!prs edit lap 5"), /từ 30 đến 1440/);
assert.match(await say(OWNER, "!prs on"), /bật gửi/);
let pr = await getPr(api);
assert.equal(pr.content, "Dòng 1\nDòng 2");
assert.deepEqual(pr.card, { uid: OWNER, text: "Liên hệ shop" });
assert.ok(isDue(pr, { hhmm: "20:30", minute: 1230 }));
assert.ok(!isDue(pr, { hhmm: "20:31", minute: 1231 }));
assert.equal(minutesToNext(pr, 8 * 60), 750);
assert.equal(minutesToNext(pr, 20 * 60 + 30), 690);
calls.length = 0;
await sendPrTo(api, pr, GROUP, 1000);
assert.deepEqual(calls.map((c) => c[0]), ["image", "card"]);
assert.equal(calls[0][3], "Dòng 1\nDòng 2", "single image carries the text");
assert.match(await say(OWNER, "!prs show"), /ĐANG BẬT[\s\S]*08:00, 20:30/);

// --- lgr + PR whitelist: listed groups by number, "lgr add 2" stops PR to that group.
{
  const { sendPr } = await import(R + "services/pr.js");
  const realInfo = api.getGroupInfo;
  api.getGroupInfo = async () => ({ gridInfoMap: {
    [GROUP]: { name: "Nhóm A", totalMember: 5, creatorId: "1234_0" },
    "6666666666": { name: "Nhóm B", totalMember: 8, creatorId: "" },
  } });
  api.getUserInfo = async () => ({ changed_profiles: { "1234_0": { zaloName: "Chủ A" } } });
  assert.match(await say(USER, "!lgr"), /không có quyền/);
  assert.match(await say(OWNER, "!lgr add 1"), /Gõ !lgr trước/);
  assert.match(await say(OWNER, "!lgr load"), /Số nhóm đã tham gia là 2/);
  assert.match(await say(OWNER, "!listgroups"), /1\. Nhóm A \(5 thành viên\)\n - Trưởng nhóm: Chủ A\n - ID: 5555555555[\s\S]*2\. Nhóm B \(8 thành viên\)[\s\S]*!lgr add <số/);
  assert.match(await say(OWNER, "!lgr add 9"), /từ 1 đến 2/);
  assert.match(await say(OWNER, "!lgr add 2"), /Đã thêm 1 nhóm vào danh sách trắng PR/);
  assert.deepEqual((await getPr(api)).whitelist, ["6666666666"]);
  assert.match(await say(OWNER, "!lgr"), /Nhóm B \(8 thành viên\) 🚫 không nhận PR/);
  assert.match(await say(OWNER, "!lgr nhóm a"), /1\. Nhóm A/, "filter by name");
  assert.match(await say(OWNER, "!prs group add 6666666666"), /thêm 1 nhóm/);
  calls.length = 0;
  const prNow = await getPr(api);
  assert.equal(await sendPr(api, prNow, 1000), prNow.groups.length - 1, "whitelisted group skipped");
  assert.ok(has("image").length && has("image").every((c) => c[2] !== "6666666666"));
  assert.match(await say(OWNER, "!prs whitelist"), /DANH SÁCH TRẮNG PR \(1\)[\s\S]*6666666666/);
  assert.match(await say(OWNER, "!prs show"), new RegExp(`Nhóm nhận: ${prNow.groups.length - 1} \\| Danh sách trắng \\(không gửi\\): 1`));
  assert.match(await say(OWNER, "!prs wl remove 6666666666"), /Đã xoá 1 nhóm khỏi danh sách trắng/);
  assert.match(await say(OWNER, "!prs whitelist add"), /Đã thêm 1 nhóm/, "empty = this group");
  assert.match(await say(OWNER, "!lgr remove 1"), /Đã xoá 1 nhóm/);
  await say(OWNER, "!prs group remove 6666666666");
  api.getGroupInfo = realInfo;
}

// --- pr (welcome DM)
assert.match(await say(OWNER, "!pr"), /bật chức năng gửi tin nhắn riêng/);
assert.match(await say(OWNER, "!pr set Chào bạn đến {groupName}"), /cập nhật/);
sent.length = 0; calls.length = 0;
await handleGroupEvent(api, { type: 1, threadId: GROUP, data: { groupName: "Nhóm A", updateMembers: [{ id: "8888888888" }, { id: BOT }] } });
assert.deepEqual(sent.map((s) => [s.threadId, s.text, s.type]), [["8888888888", "Chào bạn đến Nhóm A", 0]]);
assert.equal(has("card").length, 0);
for (let i = 0; i < 6; i++) isJoinSpam("g", "m");
assert.ok(isJoinSpam("g", "m"), "6th join within 5 min blocks the member");
assert.match(await say(OWNER, "!pr all off"), /tắt[\s\S]*2 nhóm/);
assert.equal((await getWelcomePm(api)).groups[GROUP], false);
// Bot added to a group (join event) goes on the PR list too; "!prs auto off" stops that.
await handleGroupEvent(api, { type: 1, threadId: "4444444444", data: { updateMembers: [{ id: BOT }] } });
assert.ok((await getPr(api)).groups.includes("4444444444"));
await say(OWNER, "!prs auto off");
await handleGroupEvent(api, { type: 1, threadId: "4444444445", data: { updateMembers: [{ id: BOT }] } });
assert.ok(!(await getPr(api)).groups.includes("4444444445"));
await say(OWNER, "!prs auto on");

// --- stkzalo
calls.length = 0;
await say(OWNER, "!stkzalo mèo");
assert.deepEqual(has("sticker")[0], ["sticker", 11, 22, GROUP]);
await say(OWNER, "!stkzalo 123");
assert.deepEqual(has("sticker")[1], ["sticker", 123, 33, GROUP]);

// --- reactions: 👌 on a command; again within the 5 s cooldown -> CLOCK countdown, then it runs.
api.addReaction = async (icon, target) => { calls.push(["react", icon, Array.isArray(target) ? target.length : 1]); };
calls.length = 0;
const msg = (id) => ({ type: 1, threadId: GROUP, isSelf: false, data: { uidFrom: USER, dName: "Tester", content: "!stkzalo 77", mentions: [], msgId: id, cliMsgId: id } });
await handleMessage(api, msg("m1"));
assert.deepEqual(has("react")[0], ["react", "OK", 1]);
assert.equal(has("sticker").length, 1);
await handleMessage(api, msg("m2"));
await new Promise((r) => setTimeout(r, 300));
assert.ok(has("react").some((c) => c[1] === "CLOCK" && c[2] >= 4 && c[2] <= 5), "clock shows the seconds left");
assert.equal(has("sticker").length, 1, "waits for the cooldown");
await new Promise((r) => setTimeout(r, 5200));
assert.equal(has("sticker").length, 2, "runs after the countdown");
assert.ok(has("react").some((c) => c[1] === "UNDO"), "clock cleared");
delete api.addReaction;

// --- sticker: real image, gif and video served over local http
const dir = new URL("./media", import.meta.url).pathname.slice(1);
fs.mkdirSync(dir, { recursive: true });
await sharp({ create: { width: 800, height: 600, channels: 3, background: "#ff0000" } }).png().toFile(`${dir}/a.png`);
execFileSync(ffmpegPath, ["-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10", "-t", "2", `${dir}/a.gif`], { stdio: "ignore" });
execFileSync(ffmpegPath, ["-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10", "-t", "2", "-pix_fmt", "yuv420p", `${dir}/a.mp4`], { stdio: "ignore" });
const server = http.createServer((req, res) => {
  const file = `${dir}${req.url}`;
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": { ".png": "image/png", ".gif": "image/gif", ".mp4": "video/mp4" }[req.url.slice(-4)] });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
}).listen(3498);
const base = "http://127.0.0.1:3498";
calls.length = 0;
assert.match(await say(OWNER, "!stk"), /reply vào tin nhắn/);
// Real users cannot make the server fetch its own private addresses.
const stickerModule = await import(R + "commands/sticker.js");
stickerModule.stickerOptions.allowPrivateHosts = false;
assert.match(await say(OWNER, "!stk http://127.0.0.1:3498/a.png"), /Link không hợp lệ/);
stickerModule.stickerOptions.allowPrivateHosts = true;
await say(OWNER, "!stk -r20", { quote: { attach: JSON.stringify({ hdUrl: `${base}/a.png` }), msg: "" } });
let sticker = has("customSticker").at(-1);
assert.ok(sticker, "png sticker sent: " + sent.map((s) => s.text).join(" | "));
assert.equal(sticker[1], "https://f1.dlfl.vn/x/sticker.webp");
assert.deepEqual([sticker[2], sticker[3]], [512, 384]);
await say(OWNER, `!stk ${base}/a.gif`);
sticker = has("customSticker").at(-1);
assert.equal(has("customSticker").length, 2, "gif sticker sent");
await say(OWNER, `!stk ${base}/a.mp4`);
assert.equal(has("customSticker").length, 3, "video sticker sent: " + sent.map((s) => s.text).join(" | "));
assert.deepEqual(has("customSticker").at(-1).slice(2), [512, 384]);
for (const [, path, size] of has("upload")) assert.ok(path.endsWith(".webp") && size > 100);
server.close();
console.log("ALL TESTS PASSED (part 2)");
process.exit(0);
