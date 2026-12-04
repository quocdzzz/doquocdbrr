import assert from "node:assert/strict";
import test from "node:test";
import { MessageType } from "../src/api-zalo/index.js";
import { db, initDatabase } from "../src/database/db.js";
import { setLeader } from "../src/database/admins.js";
import { handleMessage } from "../src/commands/index.js";
import { setMainApi } from "../src/services/bots.js";
import { registerApiManager, isAdmin as isManagerAdmin, refreshCachedAdminIds } from "../src/manager-bot/runtime.js";
import { handleManagerBot, store } from "../src/manager-bot/index.js";

function makeFakeApi(botId, botConfig, extra = {}) {
  const sent = [];
  const api = {
    getBotId: () => String(botId),
    getGroupInfo: async () => ({ gridInfoMap: {} }),
    getUserInfo: async (uid) => ({ changed_profiles: { [uid]: { displayName: `User ${uid}`, zaloName: `User ${uid}` } } }),
    addReaction: async () => {},
    sendMessage: async (msg, threadId, type) => {
      sent.push({ text: typeof msg === "string" ? msg : msg?.msg || "", threadId, type });
      return {};
    },
    botConfig,
    sent,
    ...extra,
  };
  return api;
}

function makeMessage(uidFrom, content, { threadId = "group-test-child", type = MessageType.GroupMessage } = {}) {
  return {
    type,
    threadId,
    isSelf: false,
    data: {
      uidFrom: String(uidFrom),
      dName: `User ${uidFrom}`,
      content,
      msgId: `msg-${Date.now()}-${Math.random()}`,
      cliMsgId: "1",
      ts: String(Date.now()),
    },
  };
}

test("child bot: none prefix + main owner/leader/main-bot full permissions", async () => {
  await initDatabase();

  const MAIN_BOT_ID = "900000001";
  const MAIN_OWNER_ID = "900000002";
  const LEADER_ID = "900000003";
  const CHILD_OWNER_ID = "900000004";
  const CHILD_BOT_ID = "900000005";
  const NORMAL_USER_ID = "900000006";

  const mainApi = makeFakeApi(MAIN_BOT_ID, { prefix: "!", ownerId: MAIN_OWNER_ID, isMain: true, ownerIsSelf: true });
  setMainApi(mainApi);

  await setLeader(LEADER_ID, "Leader Test", true);
  await refreshCachedAdminIds();

  // 1. Simulate registering & approving a new child bot via store + approve
  const prevRecord = store.get(CHILD_OWNER_ID);
  try {
    store.set(CHILD_OWNER_ID, {
      ownerId: CHILD_OWNER_ID,
      idBot: CHILD_BOT_ID,
      nameBot: "ChildBotTest",
      status: "pending",
      timeRemaining: 0,
      cookie: "c",
      imei: "i",
      infoOwner: { typePlatform: "web" },
    });
    const idx = Object.keys(store.getAll()).indexOf(CHILD_OWNER_ID) + 1;
    await handleManagerBot(mainApi, makeMessage(MAIN_OWNER_ID, `!mybot approve ${idx} 24h`, { type: MessageType.DirectMessage, threadId: MAIN_OWNER_ID }), "mybot", true);
    const approved = store.get(CHILD_OWNER_ID);
    assert.equal(approved.prefix, "none", "Approved child bot should default to prefix 'none'");

    // 2. Create child bot runtime with prefix 'none' and idBotMainWithBot = MAIN_BOT_ID
    const childApi = makeFakeApi(CHILD_BOT_ID, {
      prefix: approved.prefix,
      nameServer: "ChildBotTest",
      ownerId: CHILD_OWNER_ID,
      isMain: false,
    });
    registerApiManager(childApi, {
      ownerId: CHILD_OWNER_ID,
      isMainBot: false,
      dataConfig: childApi.botConfig,
      dataManager: { ...approved, idBotMainWithBot: MAIN_BOT_ID },
    });

    // isAdmin() in manager-bot/runtime.js must recognize main owner, main bot, leader, and child owner
    assert.equal(isManagerAdmin(CHILD_BOT_ID, MAIN_OWNER_ID), true);
    assert.equal(isManagerAdmin(CHILD_BOT_ID, MAIN_BOT_ID), true);
    assert.equal(isManagerAdmin(CHILD_BOT_ID, LEADER_ID), true);
    assert.equal(isManagerAdmin(CHILD_BOT_ID, CHILD_OWNER_ID), true);
    assert.equal(isManagerAdmin(CHILD_BOT_ID, NORMAL_USER_ID), false);

    // 3. In an inactive group, normal user sending "bot on" (no prefix) is ignored
    const group = `grp-${Date.now()}`;
    await handleMessage(childApi, makeMessage(NORMAL_USER_ID, "bot on", { threadId: group }));
    assert.equal(childApi.sent.length, 0);

    // 4. Leader (added via !admin leader) sending "bot on" WITHOUT prefix works!
    await handleMessage(childApi, makeMessage(LEADER_ID, "bot on", { threadId: group }));
    assert.match(childApi.sent.at(-1)?.text || "", /kích hoạt/i);

    // 5. Main Bot account itself (idBotMainWithBot) sending "mybot prefix" WITHOUT prefix works!
    const beforeCount = childApi.sent.length;
    await handleMessage(childApi, makeMessage(MAIN_BOT_ID, "mybot prefix", { threadId: group }));
    assert.ok(childApi.sent.length > beforeCount, "Main bot should receive a response from child bot");
    assert.match(childApi.sent.at(-1)?.text || "", /none/i);

    // 6. Main Owner sending "mybot info" WITHOUT prefix works!
    await handleMessage(childApi, makeMessage(MAIN_OWNER_ID, "mybot info", { threadId: group }));
    assert.match(childApi.sent.at(-1)?.text || "", /Prefix: none/i);

    // 7. Normal text without command does NOT trigger barePrefix when prefix is 'none'
    const countBeforeChat = childApi.sent.length;
    await handleMessage(childApi, makeMessage(NORMAL_USER_ID, "xin chào mọi người", { threadId: group }));
    assert.equal(childApi.sent.length, countBeforeChat);
  } finally {
    await setLeader(LEADER_ID, "Leader Test", false).catch(() => {});
    await refreshCachedAdminIds().catch(() => {});
    if (prevRecord) store.set(CHILD_OWNER_ID, prevRecord);
    else store.delete(CHILD_OWNER_ID);
    store.saveOrThrow();
    await db().end().catch(() => {});
  }
});
