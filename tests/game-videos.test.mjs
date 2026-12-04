import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { COMMANDS } from "../src/commands/index.js";
import { handleActiveExtraGames } from "../src/commands/games-extra/index.js";
import { renderGameVideoMp4, sendGameVideo } from "../src/utils/game-canvas-extra.js";
import { buildSfxWav } from "../src/utils/game-video-sfx.js";
import {
  sendBauCuaVideo,
  sendCardShowdownVideo,
  sendChanLeVideo,
  sendEggSmashVideo,
  sendTaiXiuVideo,
  sendVietlottVideo,
} from "../src/utils/game-video-scenes.js";
import {
  sendBattleVideo,
  sendFishingVideo,
  sendMiningVideo,
} from "../src/utils/game-video-action.js";

// 1. Procedural SFX synthesizer (22050Hz mono PCM WAV)
const wav = buildSfxWav(1.5, (m) => {
  m.drumroll(0.05, 0.5, 0.22);
  m.impact(0.65, 1.1);
  m.fanfare(0.85, 0.25);
});
assert.equal(wav.subarray(0, 4).toString("ascii"), "RIFF");
assert.equal(wav.subarray(8, 12).toString("ascii"), "WAVE");
assert.ok(wav.length > 44 + 22050);

// 2. Direct MP4 H.264 + AAC + JPEG cover encode verification
const rendered = await renderGameVideoMp4({
  width: 640,
  height: 380,
  fps: 12,
  totalFrames: 18,
  prefix: "testvid",
  sfx: wav,
  drawFrame: (c, f, total, W, H) => {
    c.fillStyle = "#111827";
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#fbbf24";
    c.beginPath();
    c.arc(80 + (f / total) * 480, H / 2, 32, 0, Math.PI * 2);
    c.fill();
  },
});

try {
  const mp4 = await fs.readFile(rendered.videoPath);
  const cov = await fs.readFile(rendered.coverPath);
  assert.equal(mp4.subarray(4, 8).toString("ascii"), "ftyp", "Valid MP4 ftyp header");
  assert.ok(mp4.includes(Buffer.from("avc1")), "MP4 contains H.264 video stream (avc1)");
  assert.ok(mp4.includes(Buffer.from("mp4a")), "MP4 contains AAC audio stream (mp4a)");
  assert.equal(cov[0], 0xff, "Cover thumbnail JPEG SOI byte 0");
  assert.equal(cov[1], 0xd8, "Cover thumbnail JPEG SOI byte 1");
  assert.ok(mp4.length > 5000, `MP4 too small: ${mp4.length}`);
} finally {
  await fs.unlink(rendered.videoPath).catch(() => {});
  await fs.unlink(rendered.coverPath).catch(() => {});
}

// 3. End-to-end mock Zalo video pipeline across commands & scenes
const uploadedVideos = [];
const uploadedThumbs = [];
const sentVideos = [];
const fallbackMessages = [];
let seq = 1;

function makeVideoCtx(uid = "77001", tid = "88001", args = []) {
  const api = {
    getBotId: () => "999",
    botConfig: { prefix: "!", isMain: true, nameServer: "Bot9" },
    uploadAttachment: async (paths) => {
      const results = [];
      for (const p of paths) {
        const buf = await fs.readFile(p);
        assert.equal(buf.subarray(4, 8).toString("ascii"), "ftyp");
        assert.ok(buf.includes(Buffer.from("avc1")));
        assert.ok(buf.includes(Buffer.from("mp4a")));
        uploadedVideos.push({ path: p, bytes: buf.length });
        results.push({ fileUrl: `https://mock.zalo.local/${seq++}.mp4` });
      }
      return results;
    },
    uploadThumbnailVideo: async (thumbPath) => {
      const buf = await fs.readFile(thumbPath);
      assert.equal(buf[0], 0xff);
      assert.equal(buf[1], 0xd8);
      uploadedThumbs.push({ path: thumbPath, bytes: buf.length });
      return { url: `https://mock.zalo.local/${seq++}.jpg` };
    },
    sendVideo: async (payload) => {
      assert.ok(payload.videoUrl?.startsWith("https://"));
      assert.ok(payload.thumbnail?.startsWith("https://"));
      assert.ok(payload.metaData?.duration >= 1000);
      assert.ok(payload.metaData?.width >= 640);
      assert.ok(payload.metaData?.height >= 380);
      sentVideos.push(payload.message?.text || "");
      return { message: { msgId: String(seq++) } };
    },
    sendMessage: async (payload) => {
      for (const p of payload.attachments || []) {
        await fs.unlink(p).catch(() => {});
      }
      fallbackMessages.push(payload.msg || "");
      return { message: { msgId: String(seq++) } };
    },
  };
  return {
    prefix: "!",
    uid,
    name: "Tester VIP",
    args,
    rest: args.join(" "),
    isGroup: true,
    isAdmin: false,
    isOwner: false,
    message: { threadId: tid, type: 1, data: { uidFrom: uid, dName: "Tester VIP", content: "", mentions: [] } },
    api,
    ok: async () => ({ message: { msgId: String(seq++) } }),
    fail: async (m) => { throw new Error(`Unexpected fail: ${m}`); },
  };
}

// Free commands directly emitting videos
await COMMANDS.keobuabao.run(makeVideoCtx("77001", "88001", ["keo"]));
await COMMANDS.sungluc.run(makeVideoCtx("77002", "88002", ["solo"]));
const revolverHandled = await handleActiveExtraGames(makeVideoCtx("77002", "88002", []), "bop");
assert.equal(revolverHandled, true, "SungLuc trigger pull handled");

// Representative Casino, Showdown, Action & RPG video scenes
const vCtx = makeVideoCtx("77003", "88003");
const sampleCards = [
  { rank: "A", suit: "♠️", value: 1, pokerRank: 14 },
  { rank: "K", suit: "♥️", value: 13, pokerRank: 13 },
  { rank: "Q", suit: "♦️", value: 12, pokerRank: 12 },
  { rank: "J", suit: "♣️", value: 11, pokerRank: 11 },
  { rank: "10", suit: "♠️", value: 10, pokerRank: 10 },
];

await sendEggSmashVideo(vCtx, { eggs: [0, 5, 2], chosenIdx: 1, mult: 5, delta: 8000, balance: 28000, caption: "🥚 ĐẬP TRỨNG" });
await sendTaiXiuVideo(vCtx, { dice: [6, 5, 4], sum: 15, label: "TÀI", choice: "TÀI", won: true, delta: 5000, balance: 33000, history: ["T", "X"] }, "🎲 TÀI XỈU");
await sendBauCuaVideo(vCtx, { rolls: [{ key: "bau" }, { key: "cua" }, { key: "tom" }], pickedKey: "bau", pickedName: "Bầu", hits: 1, delta: 2000, balance: 35000 }, "🦀 BẦU CUA");
await sendChanLeVideo(vCtx, { num: 42, even: true, choiceLabel: "CHẴN", won: true, jackpot: false, delta: 2000, balance: 37000 }, "🎯 CHẴN LẺ");
await sendVietlottVideo(vCtx, { picks: [3, 12, 19, 28, 41, 55], draw: [3, 12, 19, 30, 41, 50], bonus: 55, matched: 4, hitBonus: true, prize: "Giải Nhì", delta: 18000, balance: 55000 }, "🎟️ VIETLOTT");
await sendCardShowdownVideo(vCtx, { mode: "poker", board: sampleCards, player: sampleCards.slice(0, 2), dealer: sampleCards.slice(2, 4), pLabel: "Thùng Phá Sảnh", dLabel: "Một Đôi", delta: 5000, balance: 60000 }, "♠️ POKER");
await sendBattleVideo(vCtx, {
  prefix: "zacl_test", title: "SĂN BOSS", subtitle: "Chiến Binh vs Rồng",
  leftName: "Chiến Binh", leftColor: "#38bdf8", leftMaxHp: 150, leftHpStart: 150, leftHpEnd: 90,
  rightName: "Rồng Lửa", rightColor: "#a855f7", rightMaxHp: 220, rightHpStart: 220, rightHpEnd: 0,
  isBoss: true, won: true, lootText: "+14,000 VNĐ", rounds: 4, critHit: true,
}, "⚔️ BOSS BATTLE");
await sendFishingVideo(vCtx, { userName: "Tester", caughtName: "Cá Mập Vàng", rarity: "Huyền thoại", weightKg: 48.5, value: 18000, rodLevel: 3, bagCount: 2 }, "🎣 CÂU CÁ");
await sendMiningVideo(vCtx, { userName: "Tester", pickLv: 3, lastOre: { name: "Kim Cương", color: "#38bdf8" }, qty: 2, valTotal: 27000, balance: 87000 }, "⛏️ ĐÀO MỎ");

assert.equal(sentVideos.length, 11, `Expected 11 sent videos, got ${sentVideos.length}`);
assert.equal(uploadedVideos.length, 11);
assert.equal(uploadedThumbs.length, 11);

// 4. Fallback verification: if uploadAttachment throws, sendGameVideo falls back cleanly to PNG
let pngFallbackCalled = false;
const errCtx = makeVideoCtx("77004", "88004");
errCtx.api.uploadAttachment = async () => { throw new Error("Simulated upload error"); };
await sendGameVideo(errCtx, {
  prefix: "fallback_test",
  caption: "Fallback PNG check",
  totalFrames: 12,
  fps: 12,
  drawFrame: (c, f, total, W, H) => {
    c.fillStyle = "#0f172a";
    c.fillRect(0, 0, W, H);
  },
  fallbackRenderFn: async () => {
    pngFallbackCalled = true;
    const { saveCanvas, createCanvas } = await import("../src/utils/game-canvas-extra.js");
    const cv = createCanvas(320, 180);
    cv.getContext("2d").fillRect(0, 0, 320, 180);
    return saveCanvas(cv, "fallback_png");
  },
});
assert.equal(pngFallbackCalled, true, "sendGameVideo falls back to PNG when video upload fails");

console.log(`ALL GAME VIDEO + SFX CHECKS PASSED! Videos uploaded & sent: ${sentVideos.length}, Thumbs: ${uploadedThumbs.length}, Fallback verified.`);
