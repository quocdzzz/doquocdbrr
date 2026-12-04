import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { COMMANDS } from "../src/commands/index.js";
import { EXTRA_GAME_COMMANDS, handleActiveExtraGames } from "../src/commands/games-extra/index.js";
import { renderNoHuCard, renderRouletteCard, renderXocDiaCard, renderCrashCard, renderDoMinCard } from "../src/commands/games-extra/casino-vip.js";
import { renderVipCard, renderQuestCard, renderWheelCard, renderRaceCard, renderDaGaCard } from "../src/commands/games-extra/vip-systems.js";
import { renderRevolverCard, renderMonopolyCard, renderUnoCard, render2048Card } from "../src/commands/games-extra/pvp-arena.js";
import { renderWordleCard, renderMathCard, renderMemoryCard } from "../src/commands/games-extra/word-quiz-vip.js";
import { renderPetCard, renderMineCard } from "../src/commands/games-extra/rpg-empire.js";
import { handleGameRoomReaction } from "../src/services/game-rooms.js";
import { handleActiveGroupRoomMessage } from "../src/commands/games-casino-tables.js";

// 1. Check all extra commands registered & no alias collision
const seen = new Map();
for (const [name, cmd] of Object.entries(COMMANDS)) {
  assert.ok(!seen.has(name), `Duplicate command/alias '${name}' (with ${seen.get(name)})`);
  seen.set(name, name);
  for (const a of cmd.aliases || []) {
    assert.ok(!seen.has(a), `Duplicate alias '${a}' on '${name}' (with ${seen.get(a)})`);
    seen.set(a, `${name}(alias)`);
  }
}

for (const name of Object.keys(EXTRA_GAME_COMMANDS)) {
  assert.ok(COMMANDS[name], `Missing ${name} in COMMANDS`);
  assert.ok(["game", "game_reg", "minigame"].includes(COMMANDS[name].cat), `Bad cat on ${name}`);
}

// 2. Verify all 19 new Canvas renderers produce valid PNGs > 3KB
const sampleCards = [
  ["NoHu", () => renderNoHuCard({ userName: "An", grid: Array(3).fill(0).map(() => Array(3).fill({ id: "777", name: "Siêu 777", color: "#fbbf24" })), bet: 2000, winLines: [], payout: 50000, jackpot: 200000, hitJackpot: true, balance: 250000 })],
  ["Roulette", () => renderRouletteCard({ userName: "An", num: 17, bet: 2000, betLabel: "MÀU ĐEN", won: true, delta: 2000, balance: 52000 })],
  ["XocDia", () => renderXocDiaCard({ userName: "An", coins4: [true, true, false, false], redCount: 2, choiceLabel: "CHẴN", bet: 2000, won: true, delta: 1840, balance: 51840, history: ["C(2Đ)"] })],
  ["Crash", () => renderCrashCard({ userName: "An", mult: 2.85, crashAt: 4.5, status: "FLYING", bet: 2000, payout: 5700, balance: null })],
  ["DoMin", () => renderDoMinCard({ userName: "An", mines: 3, opened: new Set(["0,0", "1,2"]), hitMine: new Set(), mult: 1.32, bet: 2000, payout: 2640, status: "PLAY", balance: null })],
  ["VIP", () => renderVipCard({ player: { coins: 900000, bank: 500000, level: 12, wins: 30 }, userName: "An", vipInfo: { tier: 2, name: "VIP VÀNG", color: "#f59e0b", cashback: 15000, nextAt: 2500000 }, claimedAmount: 15000 })],
  ["Quest", () => renderQuestCard({ userName: "An", quests: [{ title: "Chơi 3 ván", cur: 3, target: 3, reward: 12000 }], totalReward: 12000, claimedToday: true, balance: 62000 })],
  ["Wheel", () => renderWheelCard({ userName: "An", winIdx: 7, bet: 2000, payout: 20000, delta: 18000, balance: 68000 })],
  ["Race", () => renderRaceCard({ userName: "An", pickId: 2, winnerId: 2, progress: [80, 100, 91, 74], bet: 2000, delta: 5200, balance: 55200 })],
  ["DaGa", () => renderDaGaCard({ userName: "An", pickSide: "do", winnerSide: "do", redHp: 38, blueHp: 0, rounds: 5, bet: 2000, delta: 1880, balance: 51880 })],
  ["Revolver", () => renderRevolverCard({ players: [{ uid: "1", name: "An", alive: true }, { uid: "2", name: "Bot", alive: true, isBot: true }], turnIdx: 0, chamber: 2, bulletSlot: 4, deadUid: null, log: "An toàn!", started: true })],
  ["Monopoly", () => renderMonopolyCard({ players: [{ uid: "1", name: "An", pos: 2, cash: 8000, color: "#38bdf8" }], owners: { 2: 0 }, turnIdx: 0, dice: 4, log: "Mua Hạ Long!" })],
  ["UNO", () => renderUnoCard({ players: [{ uid: "1", name: "An", hand: [{ color: "R", val: "5" }] }], turnIdx: 0, topCard: { color: "R", val: "9" }, activeColor: "R", myHand: [{ color: "R", val: "5" }], log: "Lượt An" })],
  ["2048", () => render2048Card({ userName: "An", board: [[2, 4, 8, 16], [32, 64, 128, 256], [512, 1024, 2048, 0], [0, 0, 0, 0]], score: 4096, bestTile: 2048 })],
  ["Wordle", () => renderWordleCard({ userName: "An", guesses: [{ word: "TRANG", states: ["hit", "near", "miss", "miss", "hit"] }], target: "THANG" })],
  ["Math", () => renderMathCard({ userName: "An", expr: "15 × 12 = ?", streak: 4, lastResult: "ĐÚNG!" })],
  ["Memory", () => renderMemoryCard({ userName: "An", cards: Array(16).fill("SAO"), matched: new Set([0, 1]), revealed: [2, 3], turns: 3 })],
  ["Pet", () => renderPetCard({ userName: "An", pet: { species: "rong", lv: 6, exp: 40, mood: 90, atk: 45, hp: 220 }, actionMsg: "Tiến hóa!", balance: 50000 })],
  ["Mine", () => renderMineCard({ userName: "An", mine: { pickLv: 2, digs: 14, bag: { kimcuong: 2 } }, lastOre: { name: "Kim Cương", color: "#38bdf8" }, actionMsg: "Trúng Kim Cương!", balance: 50000 })],
];

for (const [label, fn] of sampleCards) {
  const filePath = await fn();
  try {
    const buf = await fs.readFile(filePath);
    assert.equal(buf[0], 0x89, `${label} PNG header`);
    assert.equal(buf[1], 0x50);
    assert.ok(buf.length > 3000, `${label} PNG too small: ${buf.length}`);
  } finally {
    await fs.unlink(filePath).catch(() => {});
  }
}

// 3. Test free mini-games + prefix-free interactive moves (no DB needed)
const sentImages = [];
let seqId = 100;
const fakeApi = {
  getBotId: () => "999",
  botConfig: { prefix: "!", isMain: true, nameServer: "Bot9" },
  getUserInfo: async (uid) => ({ changed_profiles: { [uid]: { displayName: `User_${uid}` } } }),
  sendMessage: async (payload) => {
    seqId++;
    if (payload.attachments?.length) {
      for (const p of payload.attachments) {
        const buf = await fs.readFile(p);
        assert.equal(buf[0], 0x89);
        assert.ok(buf.length > 3000);
        await fs.unlink(p).catch(() => {});
      }
      sentImages.push(payload.msg);
    }
    return { message: { msgId: String(seqId), cliMsgId: String(seqId) } };
  },
};
const mkCtx = (args = [], rest = "", uid = "55501", tid = "66601") => ({
  prefix: "!", uid, name: "Khách VIP", args, rest, isGroup: true, isAdmin: false, isOwner: false,
  message: { threadId: tid, type: 1, data: { uidFrom: uid, dName: "Khách VIP", content: "", mentions: [] } },
  api: fakeApi,
  ok: async () => ({ message: { msgId: String(++seqId) } }),
  fail: async () => ({ message: { msgId: String(++seqId) } }),
});

for (const cmd of ["sungluc", "typhu", "uno", "game2048", "giaima", "toanhoc", "latthe"]) {
  const before = sentImages.length;
  await COMMANDS[cmd].run(mkCtx([], "", "55501", `tid_${cmd}`));
  assert.equal(sentImages.length, before + 1, `Free VIP mini-game '${cmd}' must send PNG`);
}

// Prefix-free moves
assert.equal(await handleActiveExtraGames(mkCtx([], "", "55501", "tid_sungluc"), "bop"), true);
assert.equal(await handleActiveExtraGames(mkCtx([], "", "55501", "tid_typhu"), "tung"), true);
assert.equal(await handleActiveExtraGames(mkCtx([], "", "55501", "tid_uno"), "boc"), true);
assert.equal(await handleActiveExtraGames(mkCtx([], "", "55501", "tid_game2048"), "w"), true);
assert.equal(await handleActiveExtraGames(mkCtx([], "", "55501", "tid_giaima"), "THANG"), true);
assert.equal(await handleActiveExtraGames(mkCtx([], "", "55501", "tid_toanhoc"), "42"), true);
assert.equal(await handleActiveExtraGames(mkCtx([], "", "55501", "tid_latthe"), "1 2"), true);

// 4. Multiplayer room ❤️ join + batdau on UNO
await COMMANDS.uno.run(mkCtx(["phong"], "phong", "7001", "tid_uno_pvp"));
const unoLobbyId = String(seqId);
const joined = await handleGameRoomReaction(fakeApi, {
  isGroup: true, isSelf: false, threadId: "7002",
  data: { uidFrom: "7002", idTo: "tid_uno_pvp", content: { rType: 5, rIcon: "/-heart", rMsg: [{ gMsgID: unoLobbyId }] } },
});
assert.equal(joined, true);
assert.equal(await handleActiveGroupRoomMessage(mkCtx([], "", "7001", "tid_uno_pvp"), "batdau"), true);

console.log(`ALL ${Object.keys(EXTRA_GAME_COMMANDS).length} VIP EXTRA GAMES + ${sampleCards.length} RENDERERS PASSED!`);
