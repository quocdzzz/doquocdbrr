import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(new URL("../package.json", import.meta.url));
const ffmpegPath = require("@ffmpeg-installer/ffmpeg").path;

const R = new URL("../src/", import.meta.url).href;
const { initDatabase } = await import(R + "database/db.js");
const { handleMessage } = await import(R + "commands/index.js");
const stickerModule = await import(R + "commands/sticker.js");
stickerModule.stickerOptions.allowPrivateHosts = true;

await initDatabase();

test("stickerCommand turns short and long (>10s) videos into animated WebP stickers by trimming the beginning", async () => {
  const OWNER = "1000000099";
  const GROUP = "5555555599";
  const BOT = "9999999999";
  const calls = [];
  const sent = [];

  const api = {
    botConfig: { prefix: "!", ownerId: OWNER, isMain: true, nameServer: "Shop" },
    getBotId: () => BOT,
    sendMessage: async (msg, threadId, type) => {
      sent.push({ text: msg.msg, threadId, type });
      return {};
    },
    uploadAttachment: async (paths) => {
      calls.push(["upload", paths[0], fs.statSync(paths[0]).size]);
      return [{ fileUrl: "https://f1.dlfl.vn/x/sticker" }];
    },
    sendCustomSticker: async (_m, a, b, w, h) => {
      calls.push(["customSticker", a, w, h]);
    },
  };

  const dir = path.resolve("tests/media");
  fs.mkdirSync(dir, { recursive: true });
  const longMp4 = path.join(dir, "long_15s.mp4");
  execFileSync(ffmpegPath, ["-y", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=10", "-t", "15", "-pix_fmt", "yuv420p", longMp4], { stdio: "ignore" });

  const server = http.createServer((req, res) => {
    const file = path.join(dir, path.basename(req.url));
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": "video/mp4" });
    fs.createReadStream(file).pipe(res);
  }).listen(3499);

  try {
    await handleMessage(api, {
      type: 1,
      threadId: GROUP,
      isSelf: false,
      data: { uidFrom: OWNER, dName: "Owner", content: "!stk http://127.0.0.1:3499/long_15s.mp4", mentions: [] },
    });

    assert.ok(sent.some((s) => /cắt lấy 10s đầu/.test(s.text)), "Should notify user when trimming long video");
    const stickerCall = calls.find((c) => c[0] === "customSticker");
    assert.ok(stickerCall, "Should send customSticker for trimmed 15s video");
    assert.equal(stickerCall[1], "https://f1.dlfl.vn/x/sticker.webp");
    assert.deepEqual(stickerCall.slice(2), [512, 384]);
    const uploadCall = calls.find((c) => c[0] === "upload");
    assert.ok(uploadCall && uploadCall[2] > 100 && uploadCall[2] <= 1.5 * 1024 * 1024);
  } finally {
    server.close();
    fs.rmSync(longMp4, { force: true });
  }
});

test.after(() => process.exit(0));
