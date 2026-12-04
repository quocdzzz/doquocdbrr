// Automated unit tests for angry-reaction auto-delete / recall (no live Zalo login required).
import assert from "node:assert/strict";
import { MessageType } from "../src/api-zalo/index.js";
import { Reaction } from "../src/api-zalo/models/Reaction.js";
import { COMMANDS } from "../src/commands/index.js";
import {
  isAngryReaction,
  reactionThreadId,
  rememberMessage,
  clearMessageCache,
  handleAngryReaction,
} from "../src/services/angry-delete.js";

// 1. Reaction detection
assert.equal(isAngryReaction({ data: { content: { rType: 20, rIcon: ":-h" } } }), true);
assert.equal(isAngryReaction({ data: { content: { rType: 99, rIcon: "😡" } } }), true);
assert.equal(isAngryReaction({ data: { content: { rType: 99, rIcon: "😠" } } }), true);
assert.equal(isAngryReaction({ data: { content: { rType: 99, rIcon: "/-angry" } } }), true);
assert.equal(isAngryReaction({ data: { content: { rType: 3, rIcon: "/-strong" } } }), false);
assert.equal(isAngryReaction({ data: { content: { rType: 5, rIcon: "/-heart" } } }), false);
assert.equal(isAngryReaction({ data: { content: { rType: -1, rIcon: ":-h" } } }), false);

// 2. Group Reaction threadId resolution (Reaction.js quirk when owner != bot)
const groupReact = new Reaction(
  { uidFrom: "3635991320865770085", idTo: "999888777", content: { rType: 20, rIcon: ":-h", rMsg: [{ gMsgID: 1001, cMsgID: 2001 }] } },
  true,
  { uid: "630244113264540335" },
);
assert.equal(reactionThreadId(groupReact), "999888777");

// 3. Non-owner angry reaction MUST be ignored
clearMessageCache();
let calls = [];
const makeApi = (overrides = {}) => ({
  getBotId: () => "630244113264540335",
  botConfig: { ownerId: "3635991320865770085", ownerIsSelf: true, isMain: false },
  undoMessage: async (m) => { calls.push({ op: "undo", m }); },
  deleteMessage: async (m, onlyMe) => { calls.push({ op: "delete", m, onlyMe }); },
  getRecentMessages: async () => ({ groupMsgs: [] }),
  ...overrides,
});

const api1 = makeApi();
const strangerReact = new Reaction(
  { uidFrom: "555555", idTo: "999888777", content: { rType: 20, rIcon: ":-h", rMsg: [{ gMsgID: 1001, cMsgID: 2001 }] } },
  true,
  { uid: "630244113264540335" },
);
assert.equal(await handleAngryReaction(api1, strangerReact), false);
assert.equal(calls.length, 0);

// 4. Owner angry reaction on ANOTHER MEMBER'S cached group message -> deleteMessage(onlyMe=false) with original ownerId
clearMessageCache();
calls = [];
const api2 = makeApi();
rememberMessage(api2, {
  type: MessageType.GroupMessage,
  threadId: "999888777",
  isSelf: false,
  data: { msgId: "1001", cliMsgId: "2001", uidFrom: "777777" },
});
assert.equal(await handleAngryReaction(api2, groupReact), true);
assert.equal(calls.length, 1);
assert.equal(calls[0].op, "delete");
assert.equal(calls[0].onlyMe, false);
assert.equal(calls[0].m.threadId, "999888777");
assert.equal(calls[0].m.data.msgId, "1001");
assert.equal(calls[0].m.data.cliMsgId, "2001");
assert.equal(calls[0].m.data.uidFrom, "777777");

// 5. Owner angry reaction on BOT'S OWN message -> undoMessage (recall for everyone)
clearMessageCache();
calls = [];
const api3 = makeApi();
rememberMessage(api3, {
  type: MessageType.GroupMessage,
  threadId: "999888777",
  isSelf: true,
  data: { msgId: "3001", cliMsgId: "4001", uidFrom: "630244113264540335" },
});
const botMsgReact = new Reaction(
  { uidFrom: "3635991320865770085", idTo: "999888777", content: { rType: 20, rIcon: ":-h", rMsg: [{ gMsgID: 3001, cMsgID: 4001 }] } },
  true,
  { uid: "630244113264540335" },
);
assert.equal(await handleAngryReaction(api3, botMsgReact), true);
assert.equal(calls.length, 1);
assert.equal(calls[0].op, "undo");
assert.equal(calls[0].m.threadId, "999888777");
assert.equal(calls[0].m.data.quote.globalMsgId, "3001");
assert.equal(calls[0].m.data.quote.cliMsgId, "4001");

// 6. Owner angry reaction on UNCACHED older group message -> fallback to getRecentMessages then deleteMessage(onlyMe=false)
clearMessageCache();
calls = [];
const api4 = makeApi({
  getRecentMessages: async () => ({
    groupMsgs: [{ msgId: "5001", cliMsgId: "6001", uidFrom: "888888" }],
  }),
});
const oldReact = new Reaction(
  { uidFrom: "3635991320865770085", idTo: "999888777", content: { rType: 20, rIcon: ":-h", rMsg: [{ gMsgID: 5001, cMsgID: 6001 }] } },
  true,
  { uid: "630244113264540335" },
);
assert.equal(await handleAngryReaction(api4, oldReact), true);
assert.equal(calls.length, 1);
assert.equal(calls[0].op, "delete");
assert.equal(calls[0].onlyMe, false);
assert.equal(calls[0].m.data.uidFrom, "888888");

// 7. Command registered
assert.ok(COMMANDS.angrydel, "angrydel command should be registered");

console.log("ALL ANGRY-DELETE TESTS PASSED!");
