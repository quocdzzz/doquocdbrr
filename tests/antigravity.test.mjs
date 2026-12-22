import assert from "node:assert/strict";
import { COMMANDS } from "../src/commands/index.js";
import { antigravityCommand, buildAgyArgs, resolveAgyBinary } from "../src/commands/antigravity.js";

// 1. Registered in COMMANDS with owner + mainOnly
assert.ok(COMMANDS.icl, "icl command should be registered");
assert.equal(COMMANDS.icl.role, "owner");
assert.equal(COMMANDS.icl.mainOnly, true);
assert.ok(COMMANDS.icl.aliases.includes("antigravity"));
assert.ok(COMMANDS.icl.aliases.includes("agy"));
assert.ok(COMMANDS.icl.aliases.includes("fixbot"));

// 2. buildAgyArgs builds full-permission non-interactive flags (fast default: effort low + disable-slash-commands)
const args1 = buildAgyArgs("fix bug", { continueSession: false, timeoutSec: 120, platform: "win32" });
assert.deepEqual(args1, [
  "--dangerously-skip-permissions",
  "--mode",
  "auto",
  "--effort",
  "low",
  "--output-format",
  "text",
  "--print-timeout",
  "120s",
  "--disable-slash-commands",
  "--print",
  "fix bug",
]);

const argsAndroid = buildAgyArgs("/plan fix bug", { continueSession: false, timeoutSec: 120, platform: "android", effort: "high" });
assert.ok(!argsAndroid.includes("--mode"), "android should omit --mode auto");
assert.ok(!argsAndroid.includes("--disable-slash-commands"), "slash prompt should keep slash commands enabled");
assert.ok(argsAndroid.includes("high"), "custom effort should be passed");

const args2 = buildAgyArgs("tiep tuc", { continueSession: true, timeoutSec: 300 });
assert.ok(args2.includes("--continue"));
assert.equal(args2[args2.length - 2], "--print");
assert.equal(args2[args2.length - 1], "tiep tuc");

// 3. resolveAgyBinary returns a non-empty string
const bin = await resolveAgyBinary();
assert.ok(typeof bin === "string" && bin.length > 0);

function makeCtx({ args = [], rest = "", isOwner = true, isMain = true } = {}) {
  const replies = [];
  return {
    replies,
    prefix: "!",
    args,
    rest,
    isOwner,
    api: { botConfig: { isMain } },
    message: { threadId: "123", type: 0, data: {} },
    ok: async (msg) => { replies.push({ ok: true, msg }); },
    fail: async (msg) => { replies.push({ ok: false, msg }); },
  };
}

// 4. Rejects non-owner or child bot
const nonOwner = makeCtx({ isOwner: false, isMain: true, args: ["test"], rest: "test" });
await antigravityCommand(nonOwner);
assert.equal(nonOwner.replies[0].ok, false);

const childBot = makeCtx({ isOwner: true, isMain: false, args: ["test"], rest: "test" });
await antigravityCommand(childBot);
assert.equal(childBot.replies[0].ok, false);

// 5. Usage and status work cleanly
const usageCtx = makeCtx({ args: [], rest: "" });
await antigravityCommand(usageCtx);
assert.equal(usageCtx.replies[0].ok, true);
assert.match(usageCtx.replies[0].msg, /ANTIGRAVITY CLI/);

const statusCtx = makeCtx({ args: ["status"], rest: "status" });
await antigravityCommand(statusCtx);
assert.equal(statusCtx.replies[0].ok, true);
assert.match(statusCtx.replies[0].msg, /Đang rảnh/);

console.log("antigravity.test.mjs: ALL PASSED");
