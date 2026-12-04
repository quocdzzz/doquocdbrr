// !myacc (bot account management) against a throwaway MySQL database, with a fake Zalo api (no real calls).
import assert from "node:assert/strict";
import { statSync } from "node:fs";
const R = new URL("../src/", import.meta.url).href;
const { initDatabase } = await import(R + "database/db.js");
const { handleMessage } = await import(R + "commands/index.js");

await initDatabase();
const OWNER = "1000000001", ADMIN = "2000000002", MEMBER = "3000000003";
const sent = [], calls = [];
const call = (name, result) => async (...args) => { calls.push([name, ...args]); return typeof result === "function" ? result(...args) : result; };
const api = {
  botConfig: { prefix: "!", ownerId: OWNER, isMain: true, nameServer: "Shop" },
  getBotId: () => "9999999999",
  sendMessage: async (msg, threadId, type) => {
    sent.push({ text: msg.msg, threadId, type, image: msg.attachments?.[0] ? statSync(msg.attachments[0]).size : 0 });
    return { message: { msgId: "1" } };
  },
  getUserInfo: async () => { throw new Error("offline"); },
  getProfileMe: call("getProfileMe", { profile: { dob: "1999-05-06", gender: "1" } }),
  updateProfile: call("updateProfile", {}),
  updateSettings: call("updateSettings", {}),
  getFriendRequestList: call("getFriendRequestList", { data: [
    { uid: "1110000001", displayName: "Alice", recommTime: 1700000000 },
    { uid: "1110000002", zaloName: "Bob" },
  ] }),
  acceptFriendRequest: call("acceptFriendRequest", {}),
  getFriendBlockList: call("getFriendBlockList", { data: [{ uid: "1220000001", displayName: "Spam" }], hasMore: false }),
  getAvatarList: call("getAvatarList", { photos: [{ photoId: "p1" }, { photoId: "p2" }] }),
  reuseAvatar: call("reuseAvatar", {}),
};
(await import(R + "services/bots.js")).setMainApi(api);
async function say(uid, content, { mentions = [], ...extra } = {}) {
  sent.length = 0;
  calls.length = 0;
  await handleMessage(api, { type: 0, threadId: uid, isSelf: false, data: { uidFrom: uid, dName: `User${uid[0]}`, content, mentions, ...extra } });
  return sent.map((s) => s.text).join("\n---\n");
}
const called = (name) => calls.filter((c) => c[0] === name).map((c) => c.slice(1));

// Help, and owner-only
assert.match(await say(OWNER, "!myacc"), /Quản lý tài khoản:[\s\S]*Đổi tên: !myacc setting \[tên\][\s\S]*!myacc settings để xem danh sách cài đặt/);
assert.match(await say(MEMBER, "!myacc"), /không có quyền/);
assert.match(await say(OWNER, `!admin add ${ADMIN}`), /Đã thêm admin/);
assert.match(await say(ADMIN, "!myacc setting Hacker"), /không có quyền/);
assert.equal(called("updateProfile").length, 0);
assert.match(await say(OWNER, "!myacc linhtinh"), /Cú pháp không hợp lệ/);
assert.match(await say(OWNER, "!myacc friend xyz"), /Các lệnh friend/);

// setting: name only keeps birthday/gender; full form sets all three.
assert.match(await say(OWNER, "!myacc setting Bot Mới"), /Đã cập nhật tên: Bot Mới/);
assert.deepEqual(called("updateProfile"), [[{ profile: { name: "Bot Mới", dob: "1999-05-06", gender: 1 } }]]);
assert.match(await say(OWNER, "!myacc setting Tên A 2001-02-03 0"), /Tên: Tên A\n- Ngày sinh: 2001-02-03\n- Giới tính: Nam/);
assert.deepEqual(called("updateProfile"), [[{ profile: { name: "Tên A", dob: "2001-02-03", gender: 0 } }]]);
assert.match(await say(OWNER, "!myacc setting Tên 2001-02-03"), /Vui lòng nhập đủ/);

// friend list renders an image; "accept 1" takes the first person on it.
await say(OWNER, "!myacc friend list");
assert.ok(sent.some((s) => s.image > 10000 && s.text.includes("Danh sách lời mời kết bạn")), "friend request image sent");
assert.match(await say(OWNER, "!myacc friend accept 1"), /Đã chấp nhận kết bạn với: Alice/);
assert.deepEqual(called("acceptFriendRequest"), [["1110000001"]]);
assert.match(await say(OWNER, "!myacc friend accept 9"), /từ 1 đến 2/);
await say(OWNER, "!myacc friend listblock");
assert.ok(sent.some((s) => s.image > 5000), "block list image sent");
await say(OWNER, "!myacc avatarOld");
assert.ok(sent.some((s) => s.image > 5000 && s.text.includes("avatarOld [index]")), "avatar grid sent");
assert.match(await say(OWNER, "!myacc avatarOld 2"), /Đã đặt lại avatar cũ/);
assert.deepEqual(called("reuseAvatar"), [["p2"]]);

// settings: list with current values, change one, list shows the new value.
assert.match(await say(OWNER, "!myacc settings"), /Danh sách cài đặt[\s\S]*2\. Trạng Thái Truy Cập: 1\n   Giá trị:\n   0 -> Tắt\n『 1 -> Mở 』[\s\S]*12\. Chia mục Ưu tiên và Khác: 0/);
assert.match(await say(OWNER, "!myacc settings 2 0"), /Đã cập nhật cài đặt "Trạng Thái Truy Cập" thành Tắt/);
assert.deepEqual(called("updateSettings"), [["show_online_status", 0]]);
assert.match(await say(OWNER, "!myacc settings"), /2\. Trạng Thái Truy Cập: 0\n   Giá trị:\n『 0 -> Tắt 』/);
assert.match(await say(OWNER, "!myacc settings 2 7"), /Giá trị không hợp lệ! Các giá trị hợp lệ: 0, 1/);

// avatar / cover: image from a replied-to image, an attachment or a URL; downloaded (fetch stubbed), temp file removed.
{
  const { existsSync } = await import("node:fs");
  const fetched = [];
  globalThis.fetch = async (url) => { fetched.push(String(url)); return new Response(Buffer.from("fake-jpeg")); };
  const files = [];
  api.changeAccountAvatar = call("changeAccountAvatar", (file) => { files.push(file); assert.ok(existsSync(file)); });
  const quote = { ownerId: MEMBER, attach: JSON.stringify({ href: "https://img.test/a.jpg", params: JSON.stringify({ hd: "https://img.test/hd.jpg" }) }) };
  assert.match(await say(OWNER, "!myacc avatar", { quote }), /Đã đổi ảnh đại diện tài khoản thành công/);
  assert.deepEqual(fetched, ["https://img.test/hd.jpg"]);
  assert.equal(called("changeAccountAvatar").length, 1);
  assert.match(await say(OWNER, "!myacc avatar https://img.test/u.png"), /Đã đổi ảnh đại diện/);
  assert.equal(fetched.at(-1), "https://img.test/u.png");
  assert.match(await say(OWNER, "!myacc avatar"), /Vui lòng reply vào tin nhắn có ảnh/);
  // A Zalo .../jxl/<id>.jxl HD link is fetched as .../jpg/<id>.jpg (a real JPEG).
  const jxl = { ownerId: MEMBER, attach: JSON.stringify({ href: "https://img.test/a.jpg", params: JSON.stringify({ hd: "https://img.test/jxl/hd.jxl" }) }) };
  assert.match(await say(OWNER, "!myacc avatar", { quote: jxl }), /Đã đổi ảnh đại diện/);
  assert.equal(fetched.at(-1), "https://img.test/jpg/hd.jpg");
  assert.ok(files.every((f) => !existsSync(f)), "temp avatar files removed");

  // No cover endpoint in api-zalo: a clear refusal, and no download.
  fetched.length = 0;
  assert.match(await say(OWNER, "!myacc cover", { quote }), /chưa hỗ trợ đổi ảnh bìa/);
  assert.equal(fetched.length, 0);
  // Once an api.changeAccountCover exists it is used, with every alias.
  api.changeAccountCover = call("changeAccountCover", (file) => { files.push(file); });
  for (const word of ["cover", "bia", "anhbia", "background"]) {
    assert.match(await say(OWNER, `!myacc ${word}`, { quote }), /Đã đổi ảnh bìa tài khoản thành công/);
    assert.equal(called("changeAccountCover").length, 1);
  }
  assert.match(await say(OWNER, "!myacc bia", { attachments: [{ url: "https://img.test/att.jpg" }] }), /Đã đổi ảnh bìa/);
  assert.equal(fetched.at(-1), "https://img.test/att.jpg");
  assert.ok(files.every((f) => !existsSync(f)), "temp cover files removed");
  assert.match(await say(OWNER, "!myacc"), /Đổi ảnh bìa: !myacc cover/);
}

console.log("ALL TESTS PASSED");
process.exit(0);
