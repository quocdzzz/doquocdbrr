import assert from "node:assert/strict";
import { handleMessage } from "../src/commands/index.js";
import { initDatabase } from "../src/database/db.js";
import { updateGroupSettings } from "../src/services/group-settings.js";

await initDatabase();

const OWNER = "1000000001";
const USER = "3000000003";
const GROUP = "5555555599";
const BOT = "9999999999";

const sent = [];
const api = {
  botConfig: { prefix: "!", ownerId: OWNER, isMain: true, nameServer: "Bot9" },
  getBotId: () => BOT,
  getGroupInfo: async () => ({ gridInfoMap: {} }),
  sendMessage: async (msg, threadId, type) => {
    sent.push({ text: msg.msg || "", threadId, type });
    return { message: { msgId: "1" } };
  },
};

async function say(uid, content, { group = true } = {}) {
  sent.length = 0;
  await handleMessage(api, {
    type: group ? 1 : 0,
    threadId: group ? GROUP : uid,
    isSelf: false,
    data: { uidFrom: uid, dName: "Tester", content, mentions: [] },
  });
  return sent.map((s) => s.text).join("\n");
}

const DENY_MSG = /chỉ admin dùng được hoặc khi admin đã bật bot on trong nhóm/;

// 1. Group with bot OFF (default): member gets no reply, owner/admin can run
await updateGroupSettings(api, GROUP, { activeBot: false, botOffGroup: false });

for (const cmd of ["!themcookie", "!themuid", "!capnhatfake", "!checkfb"]) {
  assert.equal(await say(USER, cmd, { group: true }), "", `Member in OFF group should get no reply for ${cmd}`);
}

const ownerGroupOff = await say(OWNER, "!themcookie", { group: true });
assert.match(ownerGroupOff, /HƯỚNG DẪN LƯU COOKIE CLONE/);

// 2. Private chat (DM): member is denied, owner/admin is allowed
for (const cmd of ["!themcookie", "!themuid", "!capnhatfake", "!checkfb", "!cfb"]) {
  const dmRes = await say(USER, cmd, { group: false });
  assert.match(dmRes, DENY_MSG, `Member in DM should be denied for ${cmd}`);
}

const ownerDm = await say(OWNER, "!themcookie", { group: false });
assert.match(ownerDm, /HƯỚNG DẪN LƯU COOKIE CLONE/);

// 3. Group with bot ON (!bot on): member can use all 4 commands
await say(OWNER, "!bot on", { group: true });

const memberCookie = await say(USER, "!themcookie", { group: true });
assert.match(memberCookie, /HƯỚNG DẪN LƯU COOKIE CLONE/);

const memberUid = await say(USER, "!themuid", { group: true });
assert.match(memberUid, /Dùng: !themuid/);

const memberUpdate = await say(USER, "!capnhatfake", { group: true });
assert.match(memberUpdate, /Chưa|chưa lưu Cookie/i);

const memberCheckFb = await say(USER, "!checkfb", { group: true });
assert.match(memberCheckFb, /Dùng: !checkfb/);

// 4. Group turned back OFF (!bot off): member is blocked again
await say(OWNER, "!bot off", { group: true });
for (const cmd of ["!themcookie", "!themuid", "!capnhatfake", "!checkfb"]) {
  assert.equal(await say(USER, cmd, { group: true }), "", `Member should be blocked after !bot off for ${cmd}`);
}

console.log("ALL_FB_PERMISSION_TESTS_PASSED");
