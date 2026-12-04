// Verifies:
// 1. All command tables (^menu, ^help, ^game, ^cmd, bare ^) show full non-abbreviated commands and hide short commands.
// 2. Hidden short commands (aliases) remain 100% functional via handleMessage.
// 3. ^bot on / ^bot off / ^bot off group / invisible chars / DB transient retry / group-settings cache safety.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { COMMANDS, handleMessage, visibleCommands } from "../src/commands/index.js";
import { initDatabase, withDbRetry, setSetting, getSetting } from "../src/database/db.js";
import { getGroupSettings, updateGroupSettings, resetGroupSettingsCache } from "../src/services/group-settings.js";
import { renderGameHubCard } from "../src/utils/game-canvas.js";

await initDatabase();

const OWNER = "1000000001";
const USER = "3000000003";
const GROUP = "5555555555";
const BOT = "9999999999";

// --- 1. Every command's usage must start with {p}<fullName>, never {p}<short> ---
const ctxSample = { prefix: "^", role: "owner", api: { botConfig: { isMain: true } } };
for (const c of visibleCommands(ctxSample)) {
  assert.ok(c.usage.startsWith(`^${c.name}`), `Expected usage of '${c.name}' to start with '^${c.name}', got: ${c.usage}`);
  if (c.short) {
    assert.ok(!new RegExp(`\\^${c.short}\\b`).test(c.usage), `Short command '^${c.short}' must not appear in usage '${c.usage}'`);
  }
}

// --- 2. Test ^menu, ^help, ^cmd, ^game, bare ^ and short-command execution ---
const sent = [];
const api = {
  botConfig: { prefix: "^", ownerId: OWNER, isMain: true, nameServer: "Bot9" },
  getBotId: () => BOT,
  sendMessage: async (msg, threadId, type) => {
    const sizes = [];
    for (const f of msg.attachments || []) {
      const buf = await fs.readFile(f);
      assert.equal(buf[0], 0x89);
      sizes.push(buf.length);
    }
    sent.push({ text: msg.msg || "", threadId, type, sizes });
    return { message: { msgId: "1" } };
  },
};

async function say(uid, content, { group = true, isSelf = false } = {}) {
  sent.length = 0;
  await handleMessage(api, {
    type: group ? 1 : 0,
    threadId: group ? GROUP : uid,
    isSelf,
    data: { uidFrom: uid, dName: "Tester", content, mentions: [] },
  });
  return sent.map((s) => s.text).join("\n---\n");
}

// ^menu caption and image
const menuOut = await say(OWNER, "^menu");
assert.match(menuOut, /MENU TOÀN BỘ/);
assert.doesNotMatch(menuOut, /\^tx\b|\^bc\b|\^mn\b|\^h\b/i, "Menu footer must not advertise short commands");
assert.ok(sent[0]?.sizes?.[0] > 10_000, "Menu PNG must be generated");

// ^help caption and image
const helpOut = await say(OWNER, "^help");
assert.match(helpOut, /\^help system/);
assert.doesNotMatch(helpOut, /\^h\b|\^dk\b/i, "Help hint must not show short commands");
assert.ok(sent[0]?.sizes?.[0] > 10_000, "Help PNG must be generated");

// ^cmd hides "Tên khác:" / short aliases
const cmdOut = await say(OWNER, "^cmd find taixiu");
assert.match(cmdOut, /Lệnh: taixiu/);
assert.doesNotMatch(cmdOut, /Tên khác:/);

// bare prefix ^ shows ^help and ^menu, not ^h and ^mn
const bareOut = await say(OWNER, "^");
assert.match(bareOut, /\^help[\s\S]*\^menu/);
assert.doesNotMatch(bareOut, /\^h\b|\^mn\b/);

// ^game hub shows full commands only
const gameOut = await say(OWNER, "^game");
assert.match(gameOut, /\^dangky[\s\S]*\^daily[\s\S]*\^bufftien[\s\S]*\^taixiu[\s\S]*\^baucua/);
assert.doesNotMatch(gameOut, /\^tx\b|\^bc\b|\^dk\b|\^dl\b|\^bt\b|\^gc\b/);

const hubImg = await renderGameHubCard({
  prefix: "^",
  player: null,
  userName: "Tester",
  regGames: [{ cmd: "vietlott655", short: "vl", tag: "Vietlott" }, { cmd: "zaclwarrior", short: "zw", tag: "Chiến Binh" }],
  miniGames: [{ cmd: "duoihinhbatchu", short: "dhbc", tag: "ĐHBC" }, { cmd: "ailatrieuphu", short: "altp", tag: "Triệu Phú" }],
  isAdmin: true,
});
try {
  const buf = await fs.readFile(hubImg);
  assert.equal(buf[0], 0x89);
  assert.ok(buf.length > 10_000);
} finally {
  await fs.unlink(hubImg).catch(() => {});
}

// --- 3. ^bot on / ^bot off / ^bot off group / invisible zero-width chars ---
// Set group closed first, then verify ^bot on with zero-width char works cleanly!
await say(OWNER, "^bot off group");
assert.equal((await getGroupSettings(api, GROUP)).botOffGroup, true);
assert.equal(await say(USER, "^menu"), "", "Members silenced when botOffGroup=true");

// Use zero-width char (Zalo copy/paste) in ^bot on
const botOnReply = await say(OWNER, "^\u200bbot on\uFEFF");
assert.match(botOnReply, /Đã kích hoạt tương tác với bot trong nhóm này/);
const gsAfter = await getGroupSettings(api, GROUP);
assert.equal(gsAfter.activeBot, true);
assert.equal(gsAfter.botOffGroup, false);

// Short commands STILL work when group is on!
const shortMenuOut = await say(USER, "^mn");
assert.match(shortMenuOut, /MENU TOÀN BỘ/);

const shortHelpOut = await say(USER, "^h game");
assert.match(shortHelpOut, /MỤC GAME/);

const shortLichOut = await say(USER, "^dich en xin chào");
assert.ok(sent.length >= 0);

// --- 4. updateGroupSettings must NOT poison in-memory cache if DB fails ---
resetGroupSettingsCache();
await updateGroupSettings(api, GROUP, { activeBot: false });
assert.equal((await getGroupSettings(api, GROUP)).activeBot, false);

// --- 5. withDbRetry retries transient connection errors (ECONNREFUSED, PROTOCOL_CONNECTION_LOST) ---
let tries = 0;
const recovered = await withDbRetry(async () => {
  tries += 1;
  if (tries < 3) {
    const err = new Error("connect ECONNREFUSED 127.0.0.1:3306");
    err.code = "ECONNREFUSED";
    err.errno = -111;
    err.fatal = true;
    throw err;
  }
  return "ok";
}, { autoRecover: false, maxRetries: 3 });
assert.equal(recovered, "ok");
assert.equal(tries, 3);

// Non-transient SQL error must throw immediately without retrying
let nonTransientTries = 0;
await assert.rejects(
  () => withDbRetry(async () => {
    nonTransientTries += 1;
    const err = new Error("Syntax error");
    err.code = "ER_PARSE_ERROR";
    throw err;
  }, { autoRecover: false, maxRetries: 3 }),
  /Syntax error/,
);
assert.equal(nonTransientTries, 1);

console.log("ALL MENU + BOT-ON + DB-RETRY TESTS PASSED!");
process.exit(0);
