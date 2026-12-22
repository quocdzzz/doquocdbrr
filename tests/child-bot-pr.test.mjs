import test from "node:test";
import assert from "node:assert/strict";

const R = new URL("../src/", import.meta.url).href;
const { initDatabase } = await import(R + "database/db.js");
const { setMainApi, allApis } = await import(R + "services/bots.js");
const { registerApiManager, deleteApiManager } = await import(R + "manager-bot/runtime.js");
const { getPr, savePr, syncPrGroupsIfEmpty, isDue, sendPr, sendPrDm, vietnamClock } = await import(R + "services/pr.js");
const { MessageType } = await import(R + "api-zalo/index.js");

await initDatabase();

test("allApis includes child bots and syncPrGroupsIfEmpty populates groups for prs", async () => {
  const mainId = "9000000001";
  const childId = "9000000002";
  const sentImages = [];

  const mainApi = {
    botConfig: { prefix: "!", ownerId: "1000000001", isMain: true },
    getBotId: () => mainId,
  };
  const childApi = {
    botConfig: { prefix: "!", ownerId: "2000000002", isMain: false },
    getBotId: () => childId,
    getAllGroups: async () => ({ gridVerMap: { "111111": 1, "222222": 1, "333333": 1 } }),
    sendImage: async (url, target, caption, ttl) => {
      sentImages.push({ url, threadId: target.threadId, caption, ttl });
    },
  };

  setMainApi(mainApi);
  registerApiManager(childApi, { ownerId: "2000000002", isMainBot: false, dataConfig: childApi.botConfig });

  try {
    const apis = allApis();
    assert.equal(apis.filter((a) => a.getBotId() === mainId).length, 1);
    assert.ok(apis.some((a) => a.getBotId() === childId), "allApis must include registered child bots");

    await savePr(childApi, {
      active: true,
      autoAdd: true,
      content: "Test PR",
      times: [],
      every: 30,
      images: ["https://img.example/pr.jpg"],
      videos: [],
      card: null,
      groups: [],
      whitelist: ["222222"],
    });

    const cfg = await getPr(childApi);
    await syncPrGroupsIfEmpty(childApi, cfg);
    assert.deepEqual(cfg.groups, ["111111", "333333"]);

    // Simulate a minute divisible by 30 (e.g., 20:30 VN = 1230 min).
    const clock = vietnamClock(Date.UTC(2026, 0, 1, 13, 30, 0));
    assert.equal(isDue(cfg, clock), true);

    const count = await sendPr(childApi, cfg, 30 * 60_000);
    assert.equal(count, 2);
    assert.deepEqual(
      sentImages.map((x) => x.threadId),
      ["111111", "333333"],
    );
  } finally {
    deleteApiManager(childId);
    deleteApiManager(mainId);
    setMainApi(null);
  }
});

test("sendPrDm sends prs content via DirectMessage to unique members across groups", async () => {
  const botId = "9000000003";
  const sentDms = [];
  const api = {
    getBotId: () => botId,
    getGroupInfo: async (gid) => ({
      gridInfoMap: {
        [gid]: {
          memVerList:
            gid === "g1"
              ? [`${botId}_0`, "1001_0", "1002_0"]
              : ["1002_0", "1003_0"],
        },
      },
    }),
    sendMessage: async (payload, threadId, type) => {
      sentDms.push({ kind: "msg", text: payload.msg, threadId, type });
    },
    sendBusinessCard: async (_p, uid, text, type, threadId) => {
      sentDms.push({ kind: "card", uid, text, threadId, type });
    },
  };

  const result = await sendPrDm(
    api,
    { content: "Hello from prs", images: [], videos: [], card: { uid: "888", text: "Card" } },
    ["g1", "g2"],
    { delayMs: 0 },
  );

  assert.equal(result.total, 3);
  assert.equal(result.sent, 3);
  assert.equal(result.failed, 0);
  assert.deepEqual(
    sentDms.filter((x) => x.kind === "msg").map((x) => x.threadId),
    ["1001", "1002", "1003"],
  );
  assert.ok(sentDms.every((x) => x.type === MessageType.DirectMessage));
  assert.equal(sentDms.filter((x) => x.kind === "card").length, 3);
});

test.after(() => process.exit(0));
