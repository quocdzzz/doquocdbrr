// Verification tests for upgraded games: registration split + Canvas image generation.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { COMMANDS } from "../src/commands/index.js";
import { getPlayerRank, createNotRegisteredError, parseMoneyAmount, fmtCoins } from "../src/database/game.js";
import { handleGameRoomReaction, isHeartReaction } from "../src/services/game-rooms.js";
import { handleActiveGroupRoomMessage } from "../src/commands/games-casino-tables.js";
import {
  renderAdminBuffCard,
  renderGroupBetResultCard,
  renderTableLobbyCard,
  renderGameHubCard,
  renderPlayerProfileCard,
  renderDailyCard,
  renderGameTopCard,
  renderTaiXiuCard,
  renderBauCuaCard,
  renderChanLeCard,
  renderEggSmashCard,
  renderVietlottCard,
  renderCaoThapCard,
  renderBaccaratCard,
  renderXiDachCard,
  renderThreeCardCard,
  renderPokerCard,
  renderFarmCard,
  renderFishingCard,
  renderWarriorCard,
  renderRpsCard,
  renderGuessNumberCard,
  renderWordChainCard,
  renderHangmanCard,
  renderVuaTiengVietCard,
  renderDhbcCard,
  renderMillionaireCard,
  renderCaroCard,
  renderChessCard,
  renderSnakeCard,
  renderZombieCard,
  renderCandyCard,
  renderWerewolfCard,
} from "../src/utils/game-canvas.js";

// 1. Verify strict split across DangKy, Daily, Admin Buff, Registered Games (VND), and Free Mini-Games
const EXPECTED_GAME_REG = ["dangky", "hoso", "game", "thamgia", "batdau", "huyphong", "giftcode"];
const EXPECTED_GAME_DAILY = ["daily"];
const EXPECTED_ADMIN_BUFF = ["bufftien"];
const EXPECTED_REGISTERED = [
  "taixiu", "baucua", "chanle", "daptrung", "vietlott655",
  "caothap", "baccarat", "xidach", "lieng", "baicao", "poker",
  "nongtrai", "cauca", "zaclwarrior",
];
const EXPECTED_FREE_MINI = [
  "keobuabao", "doanso", "noitu", "doantu", "vuatiengviet",
  "duoihinhbatchu", "ailatrieuphu", "caro", "chess",
  "ransanmoi", "zombie", "candy", "masoi",
];

for (const name of EXPECTED_GAME_REG) assert.equal(COMMANDS[name]?.cat, "game_reg", `Expected ${name} in 'game_reg'`);
for (const name of EXPECTED_GAME_DAILY) assert.equal(COMMANDS[name]?.cat, "game_daily", `Expected ${name} in 'game_daily'`);
for (const name of EXPECTED_ADMIN_BUFF) {
  assert.equal(COMMANDS[name]?.cat, "admin_buff", `Expected ${name} in 'admin_buff'`);
  assert.equal(COMMANDS[name]?.role, "admin", `Expected ${name} to require admin role`);
}
for (const name of EXPECTED_REGISTERED) {
  assert.equal(COMMANDS[name]?.cat, "game", `Expected ${name} to be in registered category 'game'`);
}
for (const name of EXPECTED_FREE_MINI) {
  assert.equal(COMMANDS[name]?.cat, "minigame", `Expected ${name} to be in free category 'minigame'`);
}

// 2. Verify VND formatting, money parsing, rank & registration error helpers
assert.equal(fmtCoins(150000), "150 nghìn VNĐ");
assert.equal(parseMoneyAmount("500k"), 500_000);
assert.equal(parseMoneyAmount("1.5m"), 1_500_000);
assert.equal(parseMoneyAmount("200000vnd"), 200_000);
assert.equal(getPlayerRank(1, 50_000).title, "Tân Thủ Khởi Nghiệp");
assert.equal(getPlayerRank(15, 600_000).title, "Đại Gia Sòng Bạc");
assert.equal(getPlayerRank(35, 12_000_000).title, "Thần Bài Huyền Thoại");
const regErr = createNotRegisteredError("!", "Tài Xỉu");
assert.equal(regErr.code, "NOT_REGISTERED");
assert.match(regErr.message, /!dangky/);
assert.match(regErr.message, /VNĐ/);

// 3. Verify ALL 13 free mini-games execute without registration AND send image attachments
const sentImages = [];
const sentTexts = [];
const makeCtx = (args = [], rest = "", uid = "777001", tid = "888001") => ({
  prefix: "!",
  uid,
  name: "Người Chơi Tự Do",
  args,
  rest,
  isGroup: true,
  isAdmin: false,
  isOwner: false,
  message: { threadId: tid, type: 1, data: { uidFrom: uid, dName: "Người Chơi Tự Do", content: "", mentions: [] } },
  api: {
    getBotId: () => "999",
    botConfig: { prefix: "!", isMain: true, nameServer: "Bot9" },
    sendMessage: async (payload) => {
      if (payload.attachments?.length) {
        for (const p of payload.attachments) {
          const buf = await fs.readFile(p);
          assert.equal(buf[0], 0x89, `Expected PNG signature for ${p}`);
          assert.equal(buf[1], 0x50);
          assert.ok(buf.length > 3000, `Expected rich PNG > 3KB for ${p}, got ${buf.length}`);
        }
        sentImages.push({ msg: payload.msg, count: payload.attachments.length });
      }
      return { ok: true };
    },
  },
  ok: async (m) => { sentTexts.push({ ok: true, m }); },
  fail: async (m) => { sentTexts.push({ ok: false, m }); },
});

const freeCalls = [
  ["keobuabao", ["keo"], "keo"],
  ["doanso", [], ""],
  ["noitu", [], ""],
  ["doantu", [], ""],
  ["vuatiengviet", [], ""],
  ["duoihinhbatchu", [], ""],
  ["ailatrieuphu", [], ""],
  ["caro", [], ""],
  ["chess", [], ""],
  ["ransanmoi", [], ""],
  ["zombie", [], ""],
  ["candy", [], ""],
  ["masoi", ["tao"], "tao"],
];

for (const [cmd, args, rest] of freeCalls) {
  const before = sentImages.length;
  await COMMANDS[cmd].run(makeCtx(args, rest));
  assert.equal(sentImages.length, before + 1, `Expected free mini-game '${cmd}' to send a Canvas PNG image`);
}

// Verify !game hub works even without registration and sends Dashboard PNG
const beforeHub = sentImages.length;
await COMMANDS.game.run(makeCtx([], ""));
assert.equal(sentImages.length, beforeHub + 1, "Expected !game hub to send Dashboard PNG");

// Verify !help dangky, !help daily, !help game, !help minigame, !help buff (admin), and !menu all produce images cleanly
const beforeHelp = sentImages.length;
const adminCtx = (args, rest) => ({ ...makeCtx(args, rest), isAdmin: true, isOwner: true });
await COMMANDS.help.run(makeCtx(["dangky"], "dangky"));
await COMMANDS.help.run(makeCtx(["daily"], "daily"));
await COMMANDS.help.run(makeCtx(["game"], "game"));
await COMMANDS.help.run(makeCtx(["minigame"], "minigame"));
await COMMANDS.help.run(adminCtx(["buff"], "buff"));
await COMMANDS.menu.run(adminCtx([], ""));
assert.equal(sentImages.length, beforeHelp + 6, "Expected all separated help & menu views to send images");

// 4. Verify EVERY Canvas renderer in src/utils/game-canvas.js renders valid PNGs cleanly
const sampleCard = (rank, suit) => ({ rank, suit, value: 10, pokerRank: 10 });
const sampleBoard = Array.from({ length: 10 }, () => Array(10).fill(""));
sampleBoard[4][4] = "X"; sampleBoard[4][5] = "O";
const sampleChess = [
  ["r", "n", "b", "q", "k", "b", "n", "r"],
  ["p", "p", "p", "p", "p", "p", "p", "p"],
  ["", "", "", "", "", "", "", ""],
  ["", "", "", "", "", "", "", ""],
  ["", "", "", "", "P", "", "", ""],
  ["", "", "", "", "", "", "", ""],
  ["P", "P", "P", "P", "", "P", "P", "P"],
  ["R", "N", "B", "Q", "K", "B", "N", "R"],
];

const renderers = [
  ["AdminBuff", () => renderAdminBuffCard({ adminName: "Leader", targetName: "Minh Anh", mode: "add", delta: 500000, before: 50000, after: 550000 })],
  ["TableLobby", () => renderTableLobbyCard({ title: "SÒNG TÀI XỈU NHÓM (VNĐ)", hostName: "Admin", pot: 250000, bets: [{ name: "Minh", rightText: "TÀI 150.000", color: "#f59e0b" }, { name: "Lan", rightText: "XỈU 100.000", color: "#38bdf8" }] })],
  ["GroupBetResult", () => renderGroupBetResultCard({ title: "KẾT QUẢ SÒNG TÀI XỈU", headline: "14 ĐIỂM — TÀI", dice: [5, 5, 4], results: [{ name: "Minh", detail: "TÀI 150.000", net: 150000 }, { name: "Lan", detail: "XỈU 100.000", net: -100000 }], totalPot: 250000 })],
  ["GameHub", () => renderGameHubCard({ prefix: "!", player: null, userName: "Khách", regGames: [{ cmd: "taixiu", tag: "Tài Xỉu" }], miniGames: [{ cmd: "caro", tag: "Caro" }], isAdmin: true })],
  ["Profile", () => renderPlayerProfileCard({ player: { uid: "123", name: "An", coins: 50000, bank: 20000, xp: 120, level: 2, wins: 5, losses: 2 }, userName: "An", rank: getPlayerRank(2, 70000), isNew: true })],
  ["Daily", () => renderDailyCard({ userName: "An", reward: 27000, coins: 77000, level: 2 })],
  ["Top", () => renderGameTopCard({ rows: [{ uid: "1", name: "Minh", level: 12, wins: 88, total: 980000 }, { uid: "2", name: "Lan", level: 9, wins: 55, total: 420000 }] })],
  ["TaiXiu", () => renderTaiXiuCard({ dice: [6, 5, 4], sum: 15, label: "TÀI", choice: "TÀI", won: true, delta: 5000, balance: 55000, history: ["T", "X", "T", "B", "T"] })],
  ["BauCua", () => renderBauCuaCard({ rolls: [{ key: "cua", name: "Cua" }, { key: "bau", name: "Bầu" }, { key: "cua", name: "Cua" }], pickedKey: "cua", pickedName: "Cua", hits: 2, delta: 4000, balance: 54000 })],
  ["ChanLe", () => renderChanLeCard({ num: 88, even: true, choiceLabel: "CHẴN", won: true, jackpot: false, delta: 2000, balance: 52000 })],
  ["EggSmash", () => renderEggSmashCard({ eggs: [0, 5, 1.5], chosenIdx: 1, mult: 5, delta: 4000, balance: 54000 })],
  ["Vietlott", () => renderVietlottCard({ picks: [1, 7, 15, 22, 39, 55], draw: [1, 7, 15, 30, 41, 50], bonus: 55, matched: 3, hitBonus: true, prize: "Giải Ba (x3)", delta: 4000, balance: 54000 })],
  ["CaoThap", () => renderCaoThapCard({ prevCard: sampleCard("7", "♠️"), card: sampleCard("K", "♥️"), streak: 2, mult: 2.1, bet: 2000, statusText: "CHÍNH XÁC!" })],
  ["Baccarat", () => renderBaccaratCard({ playerCards: [sampleCard("9", "♥️"), sampleCard("K", "♣️")], bankerCards: [sampleCard("4", "♦️"), sampleCard("3", "♠️")], pScore: 9, bScore: 7, winner: "player", choice: "player", delta: 3000, balance: 53000 })],
  ["XiDach", () => renderXiDachCard({ playerCards: [sampleCard("A", "♠️"), sampleCard("Q", "♥️")], dealerCards: [sampleCard("9", "♦️"), sampleCard("8", "♣️")], pTotal: 21, dTotal: 17, hideDealer: false, verdict: "XÌ DÁCH!", bet: 2000, delta: 3000, balance: 53000 })],
  ["ThreeCard", () => renderThreeCardCard({ title: "LIÊNG 3 LÁ", playerCards: [sampleCard("Q", "♥️"), sampleCard("K", "♠️"), sampleCard("A", "♦️")], botCards: [sampleCard("2", "♣️"), sampleCard("5", "♠️"), sampleCard("9", "♥️")], playerLabel: "Liêng", botLabel: "6 điểm", delta: 2000, balance: 52000 })],
  ["Poker", () => renderPokerCard({ board: [sampleCard("A", "♠️"), sampleCard("K", "♠️"), sampleCard("Q", "♠️"), sampleCard("5", "♦️"), sampleCard("2", "♣️")], player: [sampleCard("J", "♠️"), sampleCard("10", "♠️")], dealer: [sampleCard("9", "♥️"), sampleCard("9", "♣️")], pLabel: "Sảnh Chúa (Royal Flush)", dLabel: "Một Đôi", delta: 5000, balance: 55000 })],
  ["Farm", () => renderFarmCard({ userName: "An", farm: { plots: 6, slots: [{ key: "lua", readyAt: Date.now() - 1000, watered: true }, { key: "dau", readyAt: Date.now() + 600000, watered: false }] }, crops: { lua: { name: "Lúa", mins: 3 }, dau: { name: "Dâu Tây", mins: 22 } }, balance: 50000 })],
  ["Fishing", () => renderFishingCard({ userName: "An", caughtName: "Cá mập trắng", rarity: "Sử thi", weightKg: 142.5, value: 18500, rodLevel: 2, bagCount: 4, bagValue: 26000 })],
  ["Warrior", () => renderWarriorCard({ userName: "An", w: { lv: 3, hp: 140, maxHp: 190, atk: 40, def: 16, exp: 120, kills: 15 }, balance: 62000, battle: { mode: "SĂN BOSS", won: true, enemyName: "Rồng Bóng Tối", enemyHpLeft: 0, enemyMaxHp: 264, summary: "Hạ gục sau 6 hiệp!", lootText: "THƯỞNG: +20.600 XU ẢO" } })],
  ["RPS", () => renderRpsCard({ userName: "An", userPick: "Búa", botPick: "Kéo", result: "THẮNG", rewardNote: "Chúc mừng bạn!" })],
  ["GuessNumber", () => renderGuessNumberCard({ low: 42, high: 68, tries: 3, lastGuess: 41, direction: "LỚN HƠN", heat: "RẤT GẦN!" })],
  ["WordChain", () => renderWordChainCard({ mode: "bot", prevWord: "bầu trời", currentWord: "trời xanh", needTail: "xanh", streak: 5, remain: 18, playerName: "An" })],
  ["Hangman", () => renderHangmanCard({ word: "vietnam", display: "Việt Nam", hint: "Đất nước hình chữ S", guessed: new Set(["v", "n"]), wrong: new Set(["k", "z"]), left: 4 })],
  ["VuaTV", () => renderVuaTiengVietCard({ scrambled: "nước / nhớ / uống / nguồn", wordCount: 4 })],
  ["DHBC", () => renderDhbcCard({ clue: "🌧️ + 🌈", answer: "cầu vồng", hint: "7 sắc sau mưa" })],
  ["Millionaire", () => renderMillionaireCard({ step: 4, totalSteps: 15, prize: 8000, question: "Thủ đô của Việt Nam là thành phố nào?", opts: ["A. TP.HCM", "B. Hà Nội", "C. Đà Nẵng", "D. Huế"], eliminated: ["a", "d"], audience: { a: 5, b: 78, c: 12, d: 5 }, used5050: true, usedAudience: true, usedSwap: false })],
  ["Caro", () => renderCaroCard({ board: sampleBoard, lastMove: [4, 5], winLine: [[4, 4], [4, 5]] })],
  ["Chess", () => renderChessCard({ board: sampleChess, lastMove: [6, 4, 4, 4] })],
  ["Snake", () => renderSnakeCard({ size: 8, snake: [[4, 4], [4, 3], [4, 2]], food: [2, 6], score: 3 })],
  ["Zombie", () => renderZombieCard({ g: { hp: 82, maxHp: 100, ammo: 4, maxAmmo: 6, wave: 3, zName: "BOSS Bạo Chúa", zHp: 110, zMaxHp: 185, atk: 38, kills: 2, gold: 180 }, log: "Bạn bắn CHÍ MẠNG gây 75 sát thương!" })],
  ["Candy", () => renderCandyCard({ grid: Array.from({ length: 5 }, () => ["🍬", "🍭", "🍫", "🍩", "🍪"]), score: 1200, moves: 5, comboText: "Combo x2!" })],
  ["Werewolf", () => renderWerewolfCard({ phase: "day", players: new Map([["1", { name: "An", role: "Dân", alive: true }], ["2", { name: "Bình", role: "Ma Sói", alive: false }]]), votes: new Map([["1", "2"]]) })],
];

for (const [label, fn] of renderers) {
  const filePath = await fn();
  try {
    const buf = await fs.readFile(filePath);
    assert.equal(buf[0], 0x89, `${label} must produce valid PNG`);
    assert.equal(buf[1], 0x50);
    assert.ok(buf.length > 3000, `${label} PNG too small: ${buf.length}`);
  } finally {
    await fs.unlink(filePath).catch(() => {});
  }
}

console.log(`ALL GAME UPGRADE CHECKS PASSED! Registered games: ${EXPECTED_REGISTERED.length}, Free mini-games: ${EXPECTED_FREE_MINI.length}, Visual cards verified: ${renderers.length}`);

// 5. Verify Heart Reaction ❤️ Join + `thamgia` + `batdau` room flow end-to-end
assert.equal(isHeartReaction({ data: { content: { rType: 5, rIcon: "/-heart" } } }), true);
assert.equal(isHeartReaction({ data: { content: { rType: -1, rIcon: "/-heart" } } }), false);
assert.equal(isHeartReaction({ data: { content: { rType: 20, rIcon: ":-h" } } }), false);

let seqMsgId = 9000;
const roomEvents = [];
const fakeRoomApi = {
  getBotId: () => "999",
  botConfig: { prefix: "^", isMain: true, nameServer: "Bot9" },
  getUserInfo: async (uid) => ({ changed_profiles: { [uid]: { displayName: `User_${uid}` } } }),
  sendMessage: async (payload) => {
    seqMsgId++;
    roomEvents.push({ msg: payload.msg, msgId: String(seqMsgId), hasImg: Boolean(payload.attachments?.length) });
    return { message: { msgId: String(seqMsgId), cliMsgId: String(seqMsgId) } };
  },
};
const mkRoomCtx = (uid, name, tid, args = [], rest = "") => ({
  prefix: "^", uid, name, args, rest, isGroup: true, isAdmin: false, isOwner: false,
  message: { threadId: tid, type: 1, data: { uidFrom: uid, dName: name, content: "", mentions: [] } },
  api: fakeRoomApi,
  ok: async (m) => { seqMsgId++; roomEvents.push({ msg: m, msgId: String(seqMsgId) }); return { message: { msgId: String(seqMsgId) } }; },
  fail: async (m) => { roomEvents.push({ fail: m }); },
});

// Caro PvP room: open -> opponent reacts ❤️ -> host types "batdau"
await COMMANDS.caro.run(mkRoomCtx("1001", "HostCaro", "room_caro_1", ["phong"], "phong"));
const caroLobbyMsgId = roomEvents.at(-1).msgId;
const joinedByHeart = await handleGameRoomReaction(fakeRoomApi, {
  isGroup: true,
  isSelf: false,
  threadId: "1002",
  data: {
    uidFrom: "1002",
    idTo: "room_caro_1",
    content: { rType: 5, rIcon: "/-heart", rMsg: [{ gMsgID: caroLobbyMsgId, cMsgID: caroLobbyMsgId }] },
  },
});
assert.equal(joinedByHeart, true, "Opponent should join Caro PvP via Heart reaction");
const startedCaro = await handleActiveGroupRoomMessage(mkRoomCtx("1001", "HostCaro", "room_caro_1"), "batdau");
assert.equal(startedCaro, true, "Host should start Caro PvP via direct 'batdau'");
assert.match(roomEvents.at(-1).msg, /BẮT ĐẦU CỜ CARO PVP/);

// Werewolf room: create -> 2 join via ❤️ + 1 via 'thamgia' -> host types 'batdau'
await COMMANDS.masoi.run(mkRoomCtx("2001", "HostWolf", "room_wolf_1", ["tao"], "tao"));
const wolfMsgId = roomEvents.at(-1).msgId;
for (const uid of ["2002", "2003"]) {
  const ok = await handleGameRoomReaction(fakeRoomApi, {
    isGroup: true, isSelf: false, threadId: uid,
    data: { uidFrom: uid, idTo: "room_wolf_1", content: { rType: 5, rIcon: "/-heart", rMsg: [{ gMsgID: wolfMsgId }] } },
  });
  assert.equal(ok, true);
}
await handleActiveGroupRoomMessage(mkRoomCtx("2004", "Player4", "room_wolf_1"), "thamgia");
await handleActiveGroupRoomMessage(mkRoomCtx("2001", "HostWolf", "room_wolf_1"), "batdau");
assert.match(roomEvents.at(-1).msg, /VÁN MA SÓI BẮT ĐẦU/);

console.log("HEART REACTION + MULTIPLAYER ROOM FLOW PASSED!");
