import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const R = new URL("../src/", import.meta.url).href;
const { createChoicePicker, parseChoiceNumbers } = await import(R + "utils/choice-picker.js");
const { createTikTokSearchCard } = await import(R + "utils/music-canvas.js");

test("parseChoiceNumbers and multi-select choicePicker preserve user order (1 3 2 5)", async () => {
  assert.deepEqual(parseChoiceNumbers(null, "1 3 2 5", 20), [1, 3, 2, 5]);
  assert.deepEqual(parseChoiceNumbers(null, "1, 3, 2, 5", 20), [1, 3, 2, 5]);
  assert.deepEqual(parseChoiceNumbers(null, "1 21", 20), []);

  const deleted = [];
  const picker = createChoicePicker({ allowMulti: true });
  const api = {
    getBotId: () => "bot1",
    deleteMessage: async (msgDel) => { deleted.push(msgDel); },
  };
  const msg = { type: 1, threadId: "grp1", data: { uidFrom: "u1" } };
  const items = Array.from({ length: 20 }, (_, i) => ({ id: `v${i + 1}`, title: `Video ${i + 1}` }));

  picker.set(api, msg, items, {
    keyword: "@_iam.vuong_",
    sentResult: { message: null, attachment: [{ msgId: "999", clientId: "888" }] },
  });
  assert.equal(picker.isPicking(api, msg, "1 3 2 5"), true);
  assert.equal(picker.isPicking(api, msg, "1 99"), false);

  const consumed = await picker.consume({ api, message: msg }, "1 3 2 5");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(deleted.length, 1);
  assert.equal(deleted[0].data.msgId, "999");
  assert.equal(deleted[0].data.cliMsgId, "888");
  assert.deepEqual(consumed.indices, [0, 2, 1, 4]);
  assert.deepEqual(consumed.items.map((x) => x.id), ["v1", "v3", "v2", "v5"]);
  assert.equal(picker.isPicking(api, msg, "1"), false, "picker is cleared after consume");
});

test("createTikTokSearchCard renders a 20-video card image", async () => {
  const videos = Array.from({ length: 20 }, (_, i) => ({
    title: `Video mẫu số ${i + 1} của _iam.vuong_`,
    authorName: "_iam.vuong_",
    durationSec: 15 + i,
    likes: 1000 + i * 50,
    cover: "",
  }));
  const imgPath = await createTikTokSearchCard({
    query: "@_iam.vuong_",
    videos,
    prefix: "^",
    heading: "TIKTOK USER VIDEOS",
  });
  try {
    assert.ok(fs.existsSync(imgPath));
    assert.ok(fs.statSync(imgPath).size > 10_000);
  } finally {
    fs.rmSync(imgPath, { force: true });
  }
});

test.after(() => process.exit(0));
