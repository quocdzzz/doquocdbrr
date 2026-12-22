import {
  changeCoins,
  fmtCoins,
  getPlayer,
  parseMoneyAmount,
  requireRegisteredPlayer,
  rewardIfRegistered,
  saveGameField,
} from "../database/game.js";
import { notifyUser } from "../services/bots.js";
import { askGeminiJson } from "../services/gemini.js";
import { pick } from "../services/net-safe.js";
import {
  bindRoomMessage,
  registerThreadRoom,
  unregisterThreadRoom,
} from "../services/game-rooms.js";
import {
  ALTP_BANK,
  DHBC_BANK,
  DOANTU_BANK,
  NOITU_BY_FIRST,
  NOITU_SET,
  NOITU_STARTERS,
  VUA_TIENG_VIET_BANK,
} from "../data/game-data.js";
import {
  renderAquariumCard,
  renderCandyCard,
  renderCaroCard,
  renderChessCard,
  renderDhbcCard,
  renderFarmCard,
  renderFarmShopCard,
  renderFishingCard,
  renderFishingShopCard,
  renderGuessNumberCard,
  renderHangmanCard,
  renderMillionaireCard,
  renderSnakeCard,
  renderTableLobbyCard,
  renderVuaTiengVietCard,
  renderWarriorCard,
  renderWerewolfCard,
  renderWordChainCard,
  renderZombieCard,
  sendGameCanvas,
} from "../utils/game-canvas.js";
import { sendBattleVideo } from "../utils/game-video-action.js";

// --- Active session stores (cleaned automatically to keep RAM low) ---
const numberGames = new Map(); // threadId -> { target, low, high, tries, ts }
const wordChainGames = new Map(); // threadId -> { mode, lastWord, lastUid, used: Set, streak, scores: Map, ts }
const wordGuessGames = new Map(); // threadId -> { word, display, hint, guessed: Set, wrong: Set, left, ts }
const vuaGames = new Map(); // threadId -> { answer, scrambled, hintUsed, ts }
const dhbcGames = new Map(); // threadId -> { clue, answer, hint, hintUsed, ts }
const altpGames = new Map(); // uid -> { step, pool, reserve, eliminated, used5050, usedAudience, usedSwap, ts }
const caroGames = new Map(); // threadId -> { board, turn, pX, pO, vsBot, lastMove, ts }
const chessGames = new Map(); // threadId -> { board, turn, pW, pB, vsBot, lastMove, ts }
const snakeGames = new Map(); // uid -> { snake, food, score, ts }
const zombieGames = new Map(); // uid -> { hp, maxHp, ammo, maxAmmo, wave, zHp, zMaxHp, zName, atk, kills, gold, ts }
const candyGames = new Map(); // uid -> { grid, score, moves, ts }
const werewolfGames = new Map(); // threadId -> { host, phase, players: Map, votes: Map, ts }

setInterval(() => {
  const cutoff = Date.now() - 25 * 60_000;
  for (const m of [
    numberGames, wordChainGames, wordGuessGames, vuaGames, dhbcGames, altpGames,
    caroGames, chessGames, snakeGames, zombieGames, candyGames, werewolfGames,
  ]) {
    for (const [k, v] of m) if ((v.ts || 0) < cutoff) m.delete(k);
  }
}, 5 * 60_000).unref();

const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const stripAccents = (s) =>
  norm(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]/g, "");

function formatFreeReward(res, prefix = "!") {
  if (res.registered && res.reward > 0) {
    return `• Thưởng tài khoản game: +${fmtCoins(res.reward)} | Số dư: ${fmtCoins(res.coins)}`;
  }
  return `• Mini-game miễn phí! (Gõ ${prefix}dangky nếu muốn tích lũy tiền VNĐ & đua top)`;
}

// =====================================================================
// 1. NỐI TỪ TIẾNG VIỆT [MINI-GAME KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
const aiRejectedNoitu = new Set();

function registerDynamicNoituWord(word) {
  const clean = norm(word);
  const parts = clean.split(" ");
  if (parts.length !== 2) return;
  NOITU_SET.add(clean);
  const arr = NOITU_BY_FIRST.get(parts[0]) || [];
  if (!arr.includes(clean)) {
    arr.push(clean);
    NOITU_BY_FIRST.set(parts[0], arr);
  }
}

async function isValidVietnameseChainWord(word) {
  if (NOITU_SET.has(word)) return true;
  if (aiRejectedNoitu.has(word)) return false;
  try {
    const res = await askGeminiJson(
      "Bạn là từ điển tiếng Việt chuẩn xác. Chỉ trả JSON {\"valid\": true/false}.",
      `Cụm từ "${word}" có phải là một từ ghép hoặc từ láy tiếng Việt 2 tiếng có nghĩa phổ thông (không phải tên riêng, không vô nghĩa, không viết tắt) không?`,
      { timeoutMs: 8000 },
    );
    if (res?.valid === true) {
      registerDynamicNoituWord(word);
      return true;
    }
    aiRejectedNoitu.add(word);
  } catch {
    // If Gemini is unavailable, fall back strictly to static dictionary
  }
  return false;
}

async function askBotChainWordFallback(tail, used) {
  try {
    const res = await askGeminiJson(
      "Bạn là cao thủ chơi nối từ tiếng Việt 2 tiếng. Chỉ trả JSON {\"word\": \"...\"}.",
      `Hãy đưa ra ĐÚNG 1 từ ghép hoặc từ láy tiếng Việt 2 tiếng có nghĩa, viết thường, bắt đầu bằng "${tail}" và KHÔNG nằm trong danh sách sau: ${[...used].slice(-40).join(", ")}. Nếu không có thì trả {"word": ""}.`,
      { timeoutMs: 8000 },
    );
    const w = norm(res?.word || "");
    const parts = w.split(" ");
    if (parts.length === 2 && parts[0] === tail && !used.has(w)) {
      registerDynamicNoituWord(w);
      return w;
    }
  } catch {
    // Ignore fallback failure
  }
  return null;
}

function pickBotChainWord(tail, used, streak = 0) {
  const candidates = (NOITU_BY_FIRST.get(tail) || []).filter((w) => !used.has(w));
  if (!candidates.length) return null;

  const scored = candidates.map((w) => {
    const nextTail = w.split(" ")[1];
    const nextMoves = (NOITU_BY_FIRST.get(nextTail) || []).filter((nw) => nw !== w && !used.has(nw));
    const oppCount = nextMoves.length;

    // Instant finisher ("từ độc") after a fair rally
    if (oppCount === 0) {
      return { w, score: streak >= 4 ? 1000 : -50 };
    }

    // Lookahead 1 step: how many of opponent's replies still leave bot a safe counter?
    let safeReplies = 0;
    const sample = nextMoves.slice(0, 12);
    for (const opp of sample) {
      const botNextTail = opp.split(" ")[1];
      const hasCounter = (NOITU_BY_FIRST.get(botNextTail) || []).some((bw) => bw !== w && bw !== opp && !used.has(bw));
      if (hasCounter) safeReplies++;
    }
    const safetyRatio = sample.length ? safeReplies / sample.length : 0;
    // Prefer tight traps (1-4 opponent options) with high bot safety
    const trapBonus = oppCount <= 4 ? (6 - oppCount) * 20 : Math.max(0, 20 - oppCount);
    return { w, score: safetyRatio * 100 + trapBonus + Math.random() * 5 };
  });

  scored.sort((a, b) => b.score - a.score);
  const topPool = scored.slice(0, Math.min(3, scored.length));
  return pick(topPool).w;
}

function formatNoituSummary(g) {
  const entries = [...g.scores.values()].sort((a, b) => b.pts - a.pts);
  if (!entries.length) return "";
  const medals = ["🥇", "🥈", "🥉"];
  return "\n\n🏆 Bảng điểm ván vừa rồi:\n" + entries.slice(0, 5).map((e, i) => `${medals[i] || `${i + 1}.`} ${e.name}: ${e.pts} từ`).join("\n");
}

async function processWordChainMove(ctx, rawWord, { silentInvalid = false } = {}) {
  const tid = String(ctx.message.threadId);
  const g = wordChainGames.get(tid);
  if (!g) return false;
  const input = norm(rawWord);
  const parts = input.split(" ");
  if (parts.length !== 2) {
    if (!silentInvalid) await ctx.fail("Từ nối phải gồm đúng 2 tiếng (ví dụ: trời xanh).");
    return !silentInvalid;
  }
  const need = g.lastWord.split(" ")[1];
  if (parts[0] !== need) {
    if (silentInvalid) return false;
    await ctx.fail(`Sai chữ đầu! Từ của bạn phải bắt đầu bằng "${need}".`);
    return true;
  }
  if (!(await isValidVietnameseChainWord(input))) {
    await ctx.fail(`❌ "${input}" không phải từ nối tiếng Việt hợp lệ! Thử từ khác bắt đầu bằng "${need}" nhé.`);
    return true;
  }
  if (g.used.has(input)) {
    await ctx.fail(`⚠️ Từ "${input}" đã được dùng trong ván này rồi! Chọn từ khác bắt đầu bằng "${need}".`);
    return true;
  }
  if (g.mode === "pvp" && g.lastUid === ctx.uid) {
    await ctx.fail("⏳ Chờ thành viên khác nối tiếp trước khi bạn đánh lượt mới nhé!");
    return true;
  }

  g.used.add(input);
  g.streak += 1;
  g.lastWord = input;
  g.lastUid = ctx.uid;
  g.ts = Date.now();
  const prev = g.scores.get(ctx.uid) || { name: ctx.name || ctx.uid, pts: 0 };
  prev.pts += 1;
  prev.name = ctx.name || prev.name;
  g.scores.set(ctx.uid, prev);

  const stepReward = 300 + Math.min(1000, g.streak * 50);

  if (g.mode === "pvp") {
    const stepBonus = await rewardIfRegistered(ctx.uid, stepReward, { xp: 6, name: ctx.name });
    const nextNeed = parts[1];
    const remain = (NOITU_BY_FIRST.get(nextNeed) || []).filter((w) => !g.used.has(w)).length;
    if (remain === 0) {
      wordChainGames.delete(tid);
      const winBonus = 5000 + g.streak * 300;
      const res = await rewardIfRegistered(ctx.uid, winBonus, { win: true, xp: 40, name: ctx.name });
      const caption = `🏆 ĐÒN KẾT LIỄU! "${input}" không còn từ nối tiếp!\n• ${ctx.name} giành chiến thắng!\n${formatFreeReward(res, ctx.prefix)}${formatNoituSummary(g)}`;
      await sendGameCanvas(
        ctx,
        () => renderWordChainCard({ mode: "pvp", currentWord: input, needTail: nextNeed, streak: g.streak, remain: 0, playerName: ctx.name, finishText: `ĐÒN KẾT LIỄU! ${ctx.name} CHIẾN THẮNG!` }),
        caption,
      );
      return true;
    }
    const caption = `✅ ${ctx.name}: "${input}"${stepBonus.registered ? ` (+${fmtCoins(stepReward)})` : ""} | Chuỗi ${g.streak}\n👉 Nối tiếp từ bắt đầu bằng "${nextNeed}" (còn ${remain} từ hợp lệ — nhắn trực tiếp!)`;
    await sendGameCanvas(
      ctx,
      () => renderWordChainCard({ mode: "pvp", currentWord: input, needTail: nextNeed, streak: g.streak, remain, playerName: ctx.name }),
      caption,
    );
    return true;
  }

  // Mode: vs Bot
  const botWord = pickBotChainWord(parts[1], g.used, g.streak) || (await askBotChainWordFallback(parts[1], g.used));
  if (!botWord) {
    wordChainGames.delete(tid);
    const winBonus = 4000 + g.streak * 400;
    const res = await rewardIfRegistered(ctx.uid, winBonus, { win: true, xp: 35, name: ctx.name });
    const caption = `🏆 BOT CHỊU THUA! Không có từ nào nối tiếp "${parts[1]}" sau chuỗi ${g.streak} lượt!\n${formatFreeReward(res, ctx.prefix)}${formatNoituSummary(g)}`;
    await sendGameCanvas(
      ctx,
      () => renderWordChainCard({ mode: "bot", currentWord: input, needTail: parts[1], streak: g.streak, remain: 0, playerName: ctx.name, finishText: `BOT CHỊU THUA! ${ctx.name} THẮNG SAU ${g.streak} LƯỢT!` }),
      caption,
    );
    return true;
  }

  g.used.add(botWord);
  g.lastWord = botWord;
  g.lastUid = "BOT";
  const nextNeed = botWord.split(" ")[1];
  const playerOptions = (NOITU_BY_FIRST.get(nextNeed) || []).filter((w) => !g.used.has(w)).length;
  const stepBonus = await rewardIfRegistered(ctx.uid, stepReward, { xp: 5, name: ctx.name });

  if (playerOptions === 0) {
    wordChainGames.delete(tid);
    const caption = `🤖 Bot đáp trả: "${botWord}" — TỪ ĐỘC! Hết đường nối tiếp rồi!\n• Kết thúc sau chuỗi ${g.streak} lượt.${formatNoituSummary(g)}`;
    await sendGameCanvas(
      ctx,
      () => renderWordChainCard({ mode: "bot", prevWord: input, currentWord: botWord, needTail: nextNeed, streak: g.streak, remain: 0, playerName: ctx.name, finishText: `BOT RA TỪ ĐỘC "${botWord.toUpperCase()}"!` }),
      caption,
    );
    return true;
  }

  const caption = `✅ "${input}" chuẩn${stepBonus.registered ? ` (+${fmtCoins(stepReward)})` : ""} | Chuỗi ${g.streak}\n🤖 Bot nối: "${botWord}"\n👉 Lượt bạn: nhắn trực tiếp từ bắt đầu bằng "${nextNeed}" (${ctx.prefix}noitu goiy để xem gợi ý)`;
  await sendGameCanvas(
    ctx,
    () => renderWordChainCard({ mode: "bot", prevWord: input, currentWord: botWord, needTail: nextNeed, streak: g.streak, remain: playerOptions, playerName: ctx.name }),
    caption,
  );
  return true;
}

/** !noitu [pvp|goiy|dung|<từ 2 tiếng>] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function wordChainCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const p = ctx.prefix;
  const input = norm(ctx.rest);

  if (["dung", "stop", "thoat"].includes(input)) {
    const g = wordChainGames.get(tid);
    if (!g) return ctx.fail("Hiện không có ván Nối Từ nào đang chạy.");
    wordChainGames.delete(tid);
    return ctx.ok(`🛑 Đã dừng ván Nối Từ (tổng ${g.streak} lượt).${formatNoituSummary(g)}`);
  }

  if (["goiy", "hint", "gy"].includes(input)) {
    const g = wordChainGames.get(tid);
    if (!g) return ctx.fail(`Chưa có ván Nối Từ nào. Gõ ${p}noitu để bắt đầu!`);
    const need = g.lastWord.split(" ")[1];
    const pool = (NOITU_BY_FIRST.get(need) || []).filter((w) => !g.used.has(w));
    if (!pool.length) return ctx.fail("Hết từ nối hợp lệ rồi!");
    const sample = pick(pool);
    const second = sample.split(" ")[1];
    return ctx.ok(`💡 Gợi ý cho "${need}": "${need} ${second[0]}${"•".repeat(Math.max(1, second.length - 1))}" (còn ${pool.length} từ trong từ điển)`);
  }

  let g = wordChainGames.get(tid);
  if (!g || !input || ["bot", "solo", "pvp", "nhom", "moi"].includes(input)) {
    const mode = ["pvp", "nhom"].includes(input) ? "pvp" : "bot";
    const start = pick(NOITU_STARTERS);
    g = { mode, lastWord: start, lastUid: "BOT", used: new Set([start]), streak: 0, scores: new Map(), ts: Date.now() };
    wordChainGames.set(tid, g);
    const tail = start.split(" ")[1];
    const remain = (NOITU_BY_FIRST.get(tail) || []).length;
    const caption = [
      `🔤 NỐI TỪ TIẾNG VIỆT (${mode === "pvp" ? "CHẾ ĐỘ CẢ NHÓM PVP" : "ĐẤU VỚI BOT"} | ${NOITU_SET.size.toLocaleString("vi-VN")} từ điển)`,
      `• Mini-Game Tự Do (Không cần đăng ký)`,
      `• Từ mở màn: "${start}"`,
      `• Nối tiếp bằng từ 2 tiếng bắt đầu với: "${tail}"`,
      `• Nhắn trực tiếp luôn (không cần gõ ${p}noitu)!`,
      `• Lệnh phụ: ${p}noitu goiy | ${p}noitu pvp | ${p}noitu dung`,
    ].join("\n");
    return sendGameCanvas(
      ctx,
      () => renderWordChainCard({ mode, currentWord: start, needTail: tail, streak: 0, remain }),
      caption,
    );
  }

  await processWordChainMove(ctx, input, { silentInvalid: false });
}

// =====================================================================
// 2. ĐOÁN SỐ [MINI-GAME KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
async function processGuessNumber(ctx, num) {
  const tid = String(ctx.message.threadId);
  const g = numberGames.get(tid);
  if (!g) return false;
  if (!Number.isInteger(num) || num < 1 || num > 100) return false;
  g.tries++;
  g.ts = Date.now();
  if (num === g.target) {
    numberGames.delete(tid);
    const reward = Math.max(2000, 8000 - (g.tries - 1) * 700);
    const res = await rewardIfRegistered(ctx.uid, reward, { win: true, xp: 25, name: ctx.name });
    const caption = `🎉 CHÍNH XÁC! ${ctx.name} đoán đúng số ${g.target} sau ${g.tries} lượt!\n${formatFreeReward(res, ctx.prefix)}`;
    await sendGameCanvas(
      ctx,
      () => renderGuessNumberCard({
        low: g.target, high: g.target, tries: g.tries, won: true, target: g.target,
        footer: res.registered ? `${ctx.name} thắng +${fmtCoins(res.reward)}!` : `${ctx.name} chiến thắng sau ${g.tries} lượt!`,
      }),
      caption,
    );
    return true;
  }
  if (num < g.target) g.low = Math.max(g.low, num + 1);
  else g.high = Math.min(g.high, num - 1);
  const diff = Math.abs(num - g.target);
  const heat = diff <= 3 ? "CỰC NÓNG!" : diff <= 10 ? "RẤT GẦN!" : "CÒN XA";
  const direction = num < g.target ? "LỚN HƠN" : "NHỎ HƠN";
  const caption = `${num < g.target ? "⬆️ LỚN HƠN" : "⬇️ NHỎ HƠN"} ${num}! (${heat})\n• Khoảng gợi ý: ${g.low} – ${g.high} (Lượt ${g.tries})`;
  await sendGameCanvas(
    ctx,
    () => renderGuessNumberCard({ low: g.low, high: g.high, tries: g.tries, lastGuess: num, direction, heat }),
    caption,
  );
  return true;
}

/** !doanso [số 1-100 | dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function guessNumberCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const arg = (ctx.args[0] || "").toLowerCase();
  if (["dung", "stop"].includes(arg)) { numberGames.delete(tid); return ctx.ok("🛑 Đã dừng Đoán Số."); }
  let g = numberGames.get(tid);
  if (!g) {
    g = { target: Math.floor(Math.random() * 100) + 1, low: 1, high: 100, tries: 0, ts: Date.now() };
    numberGames.set(tid, g);
    if (!arg) {
      const caption = `🔢 ĐOÁN SỐ BÍ MẬT (1 – 100) — Mini-Game Tự Do\nNhắn trực tiếp 1 số bất kỳ (không cần prefix) để đoán!\n• Đoán càng nhanh càng đỉnh!`;
      return sendGameCanvas(ctx, () => renderGuessNumberCard({ low: 1, high: 100, tries: 0 }), caption);
    }
  }
  const n = parseInt(arg, 10);
  if (!Number.isInteger(n) || n < 1 || n > 100) return ctx.fail("Nhập số nguyên từ 1 đến 100.");
  await processGuessNumber(ctx, n);
}

// =====================================================================
// 3. ĐOÁN TỪ (HANGMAN) [MINI-GAME KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
const maskWord = (g) => [...g.word].map((ch) => (g.guessed.has(ch) ? ch.toUpperCase() : "_")).join(" ");

async function processGuessWord(ctx, rawInput) {
  const tid = String(ctx.message.threadId);
  const g = wordGuessGames.get(tid);
  if (!g) return false;
  const clean = stripAccents(rawInput);
  if (!clean) return false;
  g.ts = Date.now();
  if (clean === g.word) {
    wordGuessGames.delete(tid);
    const reward = 4500 + g.left * 300;
    const res = await rewardIfRegistered(ctx.uid, reward, { win: true, xp: 25, name: ctx.name });
    const caption = `🎉 TUYỆT VỜI! ${ctx.name} giải ra "${g.display}"!\n${formatFreeReward(res, ctx.prefix)}`;
    await sendGameCanvas(
      ctx,
      () => renderHangmanCard({ ...g, won: true, footer: res.registered ? `${ctx.name} nhận +${fmtCoins(res.reward)}!` : `${ctx.name} đã giải ra từ bí mật!` }),
      caption,
    );
    return true;
  }
  if (clean.length === 1) {
    if (g.guessed.has(clean) || g.wrong.has(clean)) {
      await ctx.fail(`Chữ "${clean.toUpperCase()}" đã đoán rồi!`);
      return true;
    }
    if (g.word.includes(clean)) {
      g.guessed.add(clean);
      if ([...g.word].every((ch) => g.guessed.has(ch))) {
        wordGuessGames.delete(tid);
        const reward = 4500 + g.left * 300;
        const res = await rewardIfRegistered(ctx.uid, reward, { win: true, xp: 25, name: ctx.name });
        const caption = `🎉 HOÀN THÀNH! Đáp án là "${g.display}"!\n${formatFreeReward(res, ctx.prefix)}`;
        await sendGameCanvas(
          ctx,
          () => renderHangmanCard({ ...g, won: true, footer: res.registered ? `${ctx.name} nhận +${fmtCoins(res.reward)}!` : "Hoàn thành xuất sắc!" }),
          caption,
        );
        return true;
      }
      const caption = `✅ Có chữ "${clean.toUpperCase()}"!\n• ${maskWord(g)}\n• Mạng: ${"❤️".repeat(g.left)}${"🖤".repeat(6 - g.left)}`;
      await sendGameCanvas(ctx, () => renderHangmanCard({ ...g, footer: `Chính xác! Có chữ "${clean.toUpperCase()}" — Tiếp tục đoán nào!` }), caption);
      return true;
    }
    g.wrong.add(clean);
  }
  g.left--;
  if (g.left <= 0) {
    wordGuessGames.delete(tid);
    const caption = `💀 HẾT MẠNG! Đáp án là "${g.display}". Gõ ${ctx.prefix}doantu để chơi ván mới!`;
    await sendGameCanvas(ctx, () => renderHangmanCard({ ...g, lost: true, footer: `Hết mạng! Đáp án đúng là: ${g.display}` }), caption);
    return true;
  }
  const caption = `❌ Chưa đúng!\n• ${maskWord(g)}\n• Đã đoán sai: ${[...g.wrong].map((x) => x.toUpperCase()).join(", ") || "—"}\n• Mạng: ${"❤️".repeat(g.left)}${"🖤".repeat(6 - g.left)}`;
  await sendGameCanvas(ctx, () => renderHangmanCard({ ...g, footer: `Sai mất 1 mạng! Còn ${g.left}/6 mạng — Thử chữ khác nhé.` }), caption);
  return true;
}

/** !doantu [chữ | từ | dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function guessWordCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const raw = norm(ctx.rest);
  if (["dung", "stop"].includes(raw)) { wordGuessGames.delete(tid); return ctx.ok("🛑 Đã dừng Đoán Từ."); }
  let g = wordGuessGames.get(tid);
  if (!g || raw === "moi") {
    const item = pick(DOANTU_BANK);
    g = { ...item, guessed: new Set(), wrong: new Set(), left: 6, ts: Date.now() };
    wordGuessGames.set(tid, g);
    const caption = [
      `🔡 ĐOÁN TỪ BÍ MẬT (${g.word.length} chữ cái, không dấu) — Mini-Game Tự Do`,
      `• Từ: ${maskWord(g)}`,
      `• Gợi ý: ${g.hint}`,
      `👉 Nhắn trực tiếp 1 chữ cái hoặc cả từ để đoán!`,
    ].join("\n");
    return sendGameCanvas(ctx, () => renderHangmanCard({ ...g }), caption);
  }
  if (!raw) return sendGameCanvas(ctx, () => renderHangmanCard({ ...g }), `🔡 ${maskWord(g)} | Gợi ý: ${g.hint} | Còn ${g.left}/6 mạng`);
  await processGuessWord(ctx, raw);
}

// =====================================================================
// 4. VUA TIẾNG VIỆT [MINI-GAME KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
async function winVuaTiengViet(ctx, tid, g) {
  vuaGames.delete(tid);
  const reward = g.hintUsed ? 3500 : 5000;
  const res = await rewardIfRegistered(ctx.uid, reward, { win: true, xp: 30, name: ctx.name });
  const caption = `🎉 XỨNG DANH VUA TIẾNG VIỆT!\n• ${ctx.name} giải đúng: "${g.answer}"\n${formatFreeReward(res, ctx.prefix)}`;
  await sendGameCanvas(
    ctx,
    () => renderVuaTiengVietCard({
      scrambled: g.scrambled,
      wordCount: g.answer.split(" ").length,
      solvedAnswer: g.answer,
      footer: res.registered ? `${ctx.name} nhận +${fmtCoins(res.reward)}!` : `Chúc mừng ${ctx.name} giải đúng!`,
    }),
    caption,
  );
}

/** !vuatiengviet [đáp án | goiy | dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function vuaTiengVietCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const ans = norm(ctx.rest);
  if (["dung", "stop"].includes(ans)) { vuaGames.delete(tid); return ctx.ok("🛑 Đã dừng Vua Tiếng Việt."); }
  let g = vuaGames.get(tid);
  if (!g || ans === "moi") {
    const phrase = pick(VUA_TIENG_VIET_BANK);
    const words = phrase.split(" ");
    let scrambled = [...words].sort(() => Math.random() - 0.5).join(" / ");
    if (scrambled.replace(/ \/ /g, " ") === phrase) scrambled = [...words].reverse().join(" / ");
    g = { answer: phrase, scrambled, hintUsed: false, ts: Date.now() };
    vuaGames.set(tid, g);
    const text = `👑 VUA TIẾNG VIỆT (Mini-Game Tự Do)\n👉 ${scrambled}\nNhắn trực tiếp câu đúng vào chat! (${ctx.prefix}vuatiengviet goiy để xem gợi ý)`;
    return sendGameCanvas(
      ctx,
      () => renderVuaTiengVietCard({ scrambled, wordCount: words.length }),
      text,
    );
  }
  if (["goiy", "hint"].includes(ans)) {
    const w = g.answer.split(" ");
    g.hintUsed = true;
    const hintText = `Bắt đầu bằng "${w[0]} ${w[1]} ..." và kết thúc bằng "... ${w.at(-1)}"`;
    return sendGameCanvas(
      ctx,
      () => renderVuaTiengVietCard({ scrambled: g.scrambled, wordCount: w.length, hint: `Gợi ý: ${hintText}` }),
      `💡 Gợi ý: ${hintText}`,
    );
  }
  if (!ans) return ctx.ok(`👑 Đề hiện tại: ${g.scrambled}`);
  if (ans === g.answer || stripAccents(ans) === stripAccents(g.answer)) {
    return winVuaTiengViet(ctx, tid, g);
  }
  return ctx.fail("Chưa chính xác! Thử sắp xếp lại nhé.");
}

// =====================================================================
// 5. ĐUỔI HÌNH BẮT CHỮ [MINI-GAME KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
async function winDhbc(ctx, tid, g) {
  dhbcGames.delete(tid);
  const reward = g.hintUsed ? 2500 : 4000;
  const res = await rewardIfRegistered(ctx.uid, reward, { win: true, xp: 20, name: ctx.name });
  const caption = `🎉 ĐÚNG RỒI! ${ctx.name} đoán chuẩn "${g.answer}"!\n${formatFreeReward(res, ctx.prefix)}`;
  await sendGameCanvas(
    ctx,
    () => renderDhbcCard({
      clue: g.clue, answer: g.answer, hint: g.hint, solved: true,
      footer: res.registered ? `${ctx.name} nhận +${fmtCoins(res.reward)}!` : `${ctx.name} đoán chuẩn không cần chỉnh!`,
    }),
    caption,
  );
}

/** !duoihinhbatchu [đáp án | goiy | dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function dhbcCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const ans = norm(ctx.rest);
  if (["dung", "stop"].includes(ans)) { dhbcGames.delete(tid); return ctx.ok("🛑 Đã dừng Đuổi Hình Bắt Chữ."); }
  let g = dhbcGames.get(tid);
  if (!g || ans === "moi") {
    const item = pick(DHBC_BANK);
    g = { ...item, hintUsed: false, ts: Date.now() };
    dhbcGames.set(tid, g);
    const caption = [
      `🖼️ ĐUỔI HÌNH BẮT CHỮ (Mini-Game Tự Do)`,
      `👉 ${g.clue}  (${g.answer.split(" ").length} từ)`,
      `• Nhắn trực tiếp đáp án vào chat!`,
      `• Bí quá gõ ${ctx.prefix}duoihinhbatchu goiy`,
    ].join("\n");
    return sendGameCanvas(ctx, () => renderDhbcCard({ clue: g.clue, answer: g.answer, hint: g.hint }), caption);
  }
  if (["goiy", "hint"].includes(ans)) {
    g.hintUsed = true;
    const caption = `💡 Gợi ý: ${g.hint} (Chữ đầu: "${g.answer[0].toUpperCase()}...")`;
    return sendGameCanvas(
      ctx,
      () => renderDhbcCard({ clue: g.clue, answer: g.answer, hint: `${g.hint} (Chữ đầu: "${g.answer[0].toUpperCase()}...")`, showHint: true }),
      caption,
    );
  }
  if (!ans) return ctx.ok(`🖼️ Câu đố hiện tại: ${g.clue} (${g.answer.split(" ").length} từ)`);
  if (ans === g.answer || stripAccents(ans) === stripAccents(g.answer)) {
    return winDhbc(ctx, tid, g);
  }
  return ctx.fail("Sai rồi! Nhìn kỹ biểu tượng và đoán lại nhé.");
}

// =====================================================================
// 6. AI LÀ TRIỆU PHÚ (15 MỐC + 50:50 + KHÁN GIẢ + ĐỔI CÂU) [MINI-GAME TỰ DO]
// =====================================================================
const ALTP_PRIZES = [1000, 2000, 3000, 5000, 8000, 12000, 18000, 25000, 35000, 50000, 70000, 90000, 110000, 130000, 150000];

async function sendAltpStage(ctx, s, { audience = null, statusNote = "", prefixText = "", final = false } = {}) {
  const q = s.pool[s.step];
  const caption = final
    ? [prefixText, `Gõ ${ctx.prefix}ailatrieuphu để chơi ván mới!`].filter(Boolean).join("\n")
    : [
        prefixText,
        `💡 AI LÀ TRIỆU PHÚ — Câu ${s.step + 1}/${s.pool.length} (Mốc ${fmtCoins(ALTP_PRIZES[s.step])})`,
        q.q,
        ...q.opts.filter((o) => !s.eliminated.includes(o[0].toLowerCase())),
        `👉 Nhắn trực tiếp: a | b | c | d | 5050 | khangia | doicau | dung`,
      ].filter(Boolean).join("\n");

  await sendGameCanvas(
    ctx,
    () => renderMillionaireCard({
      step: s.step,
      totalSteps: s.pool.length,
      prize: ALTP_PRIZES[s.step],
      question: q.q,
      opts: q.opts,
      eliminated: s.eliminated,
      audience,
      used5050: s.used5050,
      usedAudience: s.usedAudience,
      usedSwap: s.usedSwap,
      statusNote,
    }),
    caption,
  );
}

async function processMillionaireMove(ctx, arg) {
  const s = altpGames.get(ctx.uid);
  if (!s) return false;
  const cur = s.pool[s.step];
  if (["dung", "stop"].includes(arg)) {
    altpGames.delete(ctx.uid);
    const prize = s.step > 0 ? ALTP_PRIZES[s.step - 1] : 0;
    const res = prize > 0 ? await rewardIfRegistered(ctx.uid, prize, { win: true, xp: 15, name: ctx.name }) : { registered: false };
    await sendAltpStage(ctx, s, {
      statusNote: `Dừng cuộc chơi — Mang về ${prize.toLocaleString("vi-VN")} VNĐ`,
      prefixText: `🛑 Bạn dừng cuộc chơi ở câu ${s.step + 1} (Đạt mốc ${fmtCoins(prize)})!\n${formatFreeReward(res, ctx.prefix)}`,
      final: true,
    });
    return true;
  }
  if (arg === "5050") {
    if (s.used5050) { await ctx.fail("Bạn đã dùng trợ giúp 50:50 rồi!"); return true; }
    s.used5050 = true;
    const wrongKeys = ["a", "b", "c", "d"].filter((k) => k !== cur.a).sort(() => Math.random() - 0.5);
    s.eliminated = wrongKeys.slice(0, 2);
    await sendAltpStage(ctx, s, { statusNote: "Đã dùng 50:50 — Loại bỏ 2 đáp án sai!" });
    return true;
  }
  if (["khangia", "kg"].includes(arg)) {
    if (s.usedAudience) { await ctx.fail("Bạn đã hỏi ý kiến khán giả rồi!"); return true; }
    s.usedAudience = true;
    const rightPct = 55 + Math.floor(Math.random() * 28);
    let rem = 100 - rightPct;
    const keys = ["a", "b", "c", "d"];
    const pcts = {};
    pcts[cur.a] = rightPct;
    const others = keys.filter((k) => k !== cur.a);
    others.forEach((k, idx) => {
      const v = idx === others.length - 1 ? rem : Math.floor(Math.random() * (rem + 1));
      pcts[k] = v; rem -= v;
    });
    await sendAltpStage(ctx, s, { audience: pcts, statusNote: "Biểu đồ khảo sát ý kiến khán giả trường quay!" });
    return true;
  }
  if (["doicau", "swap"].includes(arg)) {
    if (s.usedSwap) { await ctx.fail("Bạn đã dùng quyền Đổi câu hỏi rồi!"); return true; }
    if (!s.reserve.length) { await ctx.fail("Không còn câu hỏi dự phòng!"); return true; }
    s.usedSwap = true;
    s.pool[s.step] = s.reserve.pop();
    s.eliminated = [];
    await sendAltpStage(ctx, s, { statusNote: "Đã đổi sang câu hỏi mới!" });
    return true;
  }
  if (!["a", "b", "c", "d"].includes(arg)) return false;
  s.ts = Date.now();
  if (arg !== cur.a) {
    altpGames.delete(ctx.uid);
    const safePrize = s.step >= 10 ? ALTP_PRIZES[9] : s.step >= 5 ? ALTP_PRIZES[4] : 0;
    const res = safePrize > 0 ? await rewardIfRegistered(ctx.uid, safePrize, { loss: true, xp: 10, name: ctx.name }) : { registered: false };
    await sendAltpStage(ctx, s, {
      statusNote: `SAI! Đáp án đúng: ${cur.a.toUpperCase()} — Mốc bảo toàn ${safePrize.toLocaleString("vi-VN")} VNĐ`,
      prefixText: `❌ RẤT TIẾC! Bạn chọn ${arg.toUpperCase()}, đáp án đúng là ${cur.a.toUpperCase()}.\n• Mốc bảo toàn: ${fmtCoins(safePrize)}\n${formatFreeReward(res, ctx.prefix)}`,
      final: true,
    });
    return true;
  }
  s.step++;
  s.eliminated = [];
  if (s.step >= s.pool.length) {
    altpGames.delete(ctx.uid);
    const prize = ALTP_PRIZES[s.pool.length - 1];
    const res = await rewardIfRegistered(ctx.uid, prize, { win: true, xp: 120, name: ctx.name });
    s.step = s.pool.length - 1;
    await sendAltpStage(ctx, s, {
      statusNote: `TRIỆU PHÚ! Mang về ${prize.toLocaleString("vi-VN")} VNĐ`,
      prefixText: `🏆 CHÚC MỪNG TRIỆU PHÚ ${ctx.name}! Vượt qua toàn bộ ${s.pool.length} câu hỏi!\n${formatFreeReward(res, ctx.prefix)}`,
      final: true,
    });
    return true;
  }
  await sendAltpStage(ctx, s, {
    prefixText: `✅ CHÍNH XÁC! (Đã vượt mốc ${fmtCoins(ALTP_PRIZES[s.step - 1])})`,
    statusNote: `Chính xác! Đã đạt mốc ${ALTP_PRIZES[s.step - 1].toLocaleString("vi-VN")} VNĐ`,
  });
  return true;
}

/** !ailatrieuphu [a|b|c|d|5050|khangia|doicau|dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function millionaireCommand(ctx) {
  const arg = (ctx.args[0] || "").toLowerCase();
  let s = altpGames.get(ctx.uid);
  if (!s) {
    const shuffled = [...ALTP_BANK].sort(() => Math.random() - 0.5);
    s = {
      step: 0,
      pool: shuffled.slice(0, 15),
      reserve: shuffled.slice(15),
      eliminated: [],
      used5050: false,
      usedAudience: false,
      usedSwap: false,
      ts: Date.now(),
    };
    altpGames.set(ctx.uid, s);
    return sendAltpStage(ctx, s);
  }
  if (!arg) return sendAltpStage(ctx, s);
  if (!(await processMillionaireMove(ctx, arg))) {
    return ctx.fail("Nhắn a, b, c, d, 5050, khangia, doicau hoặc dung.");
  }
}

// =====================================================================
// 7. CỜ CARO 10x10 [MINI-GAME KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
const CARO_N = 10;
const CARO_DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];

function findCaroWinLine(b, r, c, ch) {
  for (const [dr, dc] of CARO_DIRS) {
    const cells = [[r, c]];
    for (let s = 1; s < 5; s++) {
      if (b[r + dr * s]?.[c + dc * s] === ch) cells.push([r + dr * s, c + dc * s]);
      else break;
    }
    for (let s = 1; s < 5; s++) {
      if (b[r - dr * s]?.[c - dc * s] === ch) cells.unshift([r - dr * s, c - dc * s]);
      else break;
    }
    if (cells.length >= 5) return cells;
  }
  return null;
}

function scoreCaroCell(b, r, c, ch) {
  let score = 0;
  for (const [dr, dc] of CARO_DIRS) {
    let f = 0, bk = 0;
    while (b[r + dr * (f + 1)]?.[c + dc * (f + 1)] === ch) f++;
    while (b[r - dr * (bk + 1)]?.[c - dc * (bk + 1)] === ch) bk++;
    const len = 1 + f + bk;
    const openF = b[r + dr * (f + 1)]?.[c + dc * (f + 1)] === "";
    const openB = b[r - dr * (bk + 1)]?.[c - dc * (bk + 1)] === "";
    const opens = (openF ? 1 : 0) + (openB ? 1 : 0);
    if (len >= 5) score += 100000;
    else if (len === 4 && opens === 2) score += 15000;
    else if (len === 4 && opens === 1) score += 3000;
    else if (len === 3 && opens === 2) score += 1200;
    else if (len === 3 && opens === 1) score += 250;
    else if (len === 2 && opens === 2) score += 90;
    else if (len === 2 && opens === 1) score += 20;
  }
  return score;
}

function chooseBestCaroBotMove(b) {
  let best = null, bestScore = -1;
  for (let r = 0; r < CARO_N; r++) {
    for (let c = 0; c < CARO_N; c++) {
      if (b[r][c]) continue;
      const atk = scoreCaroCell(b, r, c, "O");
      const def = scoreCaroCell(b, r, c, "X") * 0.92;
      const centerBias = 10 - (Math.abs(r - 4.5) + Math.abs(c - 4.5));
      const total = Math.max(atk, def) + (atk + def) * 0.15 + centerBias + Math.random() * 2;
      if (total > bestScore) { bestScore = total; best = [r, c]; }
    }
  }
  return best;
}

async function processCaroMove(ctx, coordStr) {
  const tid = String(ctx.message.threadId);
  const g = caroGames.get(tid);
  if (!g) return false;
  const m = /^([a-j])(10|[1-9])$/i.exec(coordStr);
  if (!m) return false;
  const col = m[1].toUpperCase().charCodeAt(0) - 65;
  const row = Number(m[2]) - 1;
  const curPlayer = g.turn === "X" ? g.pX : g.pO;
  if (curPlayer !== ctx.uid) { await ctx.fail(`Chưa tới lượt bạn! Đang là lượt của ${g.turn}.`); return true; }
  if (g.board[row][col]) { await ctx.fail("Ô này đã có quân rồi!"); return true; }

  g.board[row][col] = g.turn;
  g.lastMove = [row, col];
  g.ts = Date.now();
  let status = "";
  let winLine = findCaroWinLine(g.board, row, col, g.turn);
  if (winLine) {
    caroGames.delete(tid);
    const res = await rewardIfRegistered(ctx.uid, 6000, { win: true, xp: 45, name: ctx.name });
    status = `🏆 ${ctx.name} (${g.turn}) THẮNG CỜ CARO!\n${formatFreeReward(res, ctx.prefix)}`;
  } else if (g.vsBot) {
    const move = chooseBestCaroBotMove(g.board);
    if (!move) {
      caroGames.delete(tid);
      status = "🤝 HÒA CỜ!";
    } else {
      const [br, bc] = move;
      g.board[br][bc] = "O";
      g.lastMove = [br, bc];
      const bCoord = `${String.fromCharCode(65 + bc)}${br + 1}`;
      winLine = findCaroWinLine(g.board, br, bc, "O");
      if (winLine) {
        caroGames.delete(tid);
        status = `🤖 Bot đánh ${bCoord} và CHIẾN THẮNG! Gõ ${ctx.prefix}caro để tái đấu.`;
      } else {
        status = `🤖 Bot đánh ${bCoord}. Tới lượt bạn — nhắn trực tiếp tọa độ (vd: e5):`;
      }
    }
  } else {
    g.turn = g.turn === "X" ? "O" : "X";
    status = `✅ ${ctx.name} đánh ${coordStr.toUpperCase()}. Tới lượt ${g.turn}!`;
  }
  await sendGameCanvas(
    ctx,
    () => renderCaroCard({ board: g.board, lastMove: g.lastMove, winLine, title: `CỜ CARO 10x10 (${g.vsBot ? "VS BOT" : "PVP"})`, subtitle: status.split("\n")[0] }),
    status,
  );
  return true;
}

/** !caro [bot | phong | pvp | @tag | A1..J10 | dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function caroCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const arg = (ctx.args[0] || "").toLowerCase();
  if (["dung", "stop", "huy"].includes(arg)) {
    caroGames.delete(tid);
    unregisterThreadRoom(tid, "caro");
    return ctx.ok("🛑 Đã kết thúc ván Cờ Caro.");
  }
  if (["phong", "pvp", "tao", "lobby"].includes(arg)) {
    const lobby = { hostUid: ctx.uid, hostName: ctx.name || ctx.uid, oppUid: null, oppName: "" };
    const renderCaroLobby = async (lCtx, headline) => {
      const members = [
        { name: lobby.hostName, rightText: "QUÂN X (CHỦ)", color: "#ef4444" },
        ...(lobby.oppUid ? [{ name: lobby.oppName, rightText: "QUÂN O", color: "#38bdf8" }] : []),
      ];
      const sent = await sendGameCanvas(
        lCtx,
        () => renderTableLobbyCard({
          title: "PHÒNG CỜ CARO 10x10 PVP",
          hostName: lobby.hostName,
          badge: lobby.oppUid ? "ĐỦ 2 NGƯỜI" : "CHỜ ĐỐI THỦ",
          members,
          guide: lobby.oppUid ? `Đủ 2 người! Chủ phòng (${lobby.hostName}) gõ "batdau" để mở bàn cờ!` : `Thả tim ❤️ vào tin này hoặc gõ "thamgia" để đấu với ${lobby.hostName}!`,
          accent: "#38bdf8",
        }),
        headline,
      );
      bindRoomMessage(tid, sent, "caro");
    };
    registerThreadRoom(tid, {
      game: "caro",
      hostUid: ctx.uid,
      onJoin: async (jCtx) => {
        if (jCtx.uid === lobby.hostUid) { await jCtx.ok("Bạn là chủ phòng (quân X), chờ người khác thả tim ❤️ hoặc gõ thamgia nhé!"); return; }
        if (lobby.oppUid) { await jCtx.fail(`Phòng đã đủ 2 người (${lobby.hostName} vs ${lobby.oppName})!`); return; }
        lobby.oppUid = jCtx.uid;
        lobby.oppName = jCtx.name || jCtx.uid;
        await renderCaroLobby(jCtx, `❤️ ${lobby.oppName} đã tham gia Cờ Caro PvP! Chủ phòng (${lobby.hostName}) gõ "batdau" để vào trận!`);
      },
      onStart: async (sCtx) => {
        if (sCtx.uid !== lobby.hostUid && !sCtx.isAdmin) { await sCtx.fail(`Chỉ chủ phòng (${lobby.hostName}) mới được bắt đầu!`); return; }
        if (!lobby.oppUid) { await sCtx.fail("Chưa có đối thủ tham gia! Mời ai đó thả tim ❤️ vào tin nhắn phòng hoặc gõ thamgia."); return; }
        unregisterThreadRoom(tid, "caro");
        const g = { board: Array.from({ length: CARO_N }, () => Array(CARO_N).fill("")), turn: "X", pX: lobby.hostUid, pO: lobby.oppUid, vsBot: false, lastMove: null, ts: Date.now() };
        caroGames.set(tid, g);
        await sendGameCanvas(
          sCtx,
          () => renderCaroCard({ board: g.board, title: `CỜ CARO PVP: ${lobby.hostName} (X) vs ${lobby.oppName} (O)`, subtitle: "Lượt X đi trước — Nhắn tọa độ (vd: e5)" }),
          `⭕❌ BẮT ĐẦU CỜ CARO PVP: ${lobby.hostName} (X) vs ${lobby.oppName} (O)!\nLượt X đi trước — nhắn trực tiếp tọa độ (vd: e5)!`,
        );
      },
      onCancel: async (cCtx) => {
        unregisterThreadRoom(tid, "caro");
        await cCtx.ok("🛑 Đã hủy phòng chờ Cờ Caro PvP.");
      },
    });
    return renderCaroLobby(ctx, `⭕❌ ĐÃ MỞ PHÒNG CỜ CARO PVP!\n❤️ Thả tim vào tin nhắn này hoặc gõ "thamgia" để đấu với ${lobby.hostName}!`);
  }
  let g = caroGames.get(tid);
  if (!g || arg === "bot" || ctx.message.data.mentions?.length) {
    const opp = ctx.message.data.mentions?.[0]?.uid ? String(ctx.message.data.mentions[0].uid) : null;
    g = {
      board: Array.from({ length: CARO_N }, () => Array(CARO_N).fill("")),
      turn: "X", pX: ctx.uid, pO: opp || "BOT", vsBot: !opp, lastMove: null, ts: Date.now(),
    };
    caroGames.set(tid, g);
    const caption = `⭕❌ CỜ CARO 10x10 (${g.vsBot ? "Đấu với Bot AI" : "PvP"}) — Mini-Game Tự Do!\nLượt X đi trước — nhắn trực tiếp tọa độ (vd: e5)!\n💡 Mẹo: Gõ ${ctx.prefix}caro phong để mở phòng cho người khác thả tim ❤️ tham gia!`;
    return sendGameCanvas(
      ctx,
      () => renderCaroCard({ board: g.board, title: `CỜ CARO 10x10 (${g.vsBot ? "VS BOT" : "PVP"})`, subtitle: "Lượt X đi trước — Nhắn tọa độ (vd: e5)" }),
      caption,
    );
  }
  if (!(await processCaroMove(ctx, arg))) {
    return ctx.fail(`Gõ tọa độ A1–J10 (vd: e5) hoặc ${ctx.prefix}caro dung.`);
  }
}

// =====================================================================
// 8. CỜ VUA [MINI-GAME KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
const CHESS_INIT = [
  ["r", "n", "b", "q", "k", "b", "n", "r"],
  ["p", "p", "p", "p", "p", "p", "p", "p"],
  ["", "", "", "", "", "", "", ""],
  ["", "", "", "", "", "", "", ""],
  ["", "", "", "", "", "", "", ""],
  ["", "", "", "", "", "", "", ""],
  ["P", "P", "P", "P", "P", "P", "P", "P"],
  ["R", "N", "B", "Q", "K", "B", "N", "R"],
];
const PIECE_VALUE = { p: 10, n: 30, b: 32, r: 50, q: 90, k: 900 };

function isLegalBasicMove(board, r1, c1, r2, c2, isWhite) {
  const piece = board[r1][c1];
  if (!piece || isWhite !== (piece === piece.toUpperCase())) return false;
  const target = board[r2][c2];
  if (target && (target === target.toUpperCase()) === isWhite) return false;
  const dr = r2 - r1, dc = c2 - c1, adr = Math.abs(dr), adc = Math.abs(dc);
  const clearPath = () => {
    const sr = Math.sign(dr), sc = Math.sign(dc);
    let r = r1 + sr, c = c1 + sc;
    while (r !== r2 || c !== c2) { if (board[r][c]) return false; r += sr; c += sc; }
    return true;
  };
  switch (piece.toLowerCase()) {
    case "p": {
      const dir = isWhite ? -1 : 1, startRow = isWhite ? 6 : 1;
      if (dc === 0 && !target && dr === dir) return true;
      if (dc === 0 && !target && r1 === startRow && dr === 2 * dir && !board[r1 + dir][c1]) return true;
      return adc === 1 && dr === dir && Boolean(target);
    }
    case "n": return (adr === 2 && adc === 1) || (adr === 1 && adc === 2);
    case "r": return (dr === 0 || dc === 0) && clearPath();
    case "b": return adr === adc && clearPath();
    case "q": return (dr === 0 || dc === 0 || adr === adc) && clearPath();
    case "k": return adr <= 1 && adc <= 1;
    default: return false;
  }
}

async function sendChessBoard(ctx, board, caption, lastMove = null) {
  await sendGameCanvas(
    ctx,
    () => renderChessCard({ board, lastMove, title: "CỜ VUA ĐẤU TRÍ", subtitle: `${caption.split("\n")[0]}` }),
    `${caption}\n(V=Vua, H=Hậu, X=Xe, T=Tượng, M=Mã, C=Tốt)`,
  );
}

async function processChessMove(ctx, moveStr) {
  const tid = String(ctx.message.threadId);
  const g = chessGames.get(tid);
  if (!g) return false;
  const m = /^([a-h])([1-8])([a-h])([1-8])$/i.exec(moveStr);
  if (!m) return false;
  const c1 = m[1].toLowerCase().charCodeAt(0) - 97, r1 = 8 - Number(m[2]);
  const c2 = m[3].toLowerCase().charCodeAt(0) - 97, r2 = 8 - Number(m[4]);
  const isWhite = g.turn === "w";
  if ((isWhite ? g.pW : g.pB) !== ctx.uid) { await ctx.fail(`Chưa tới lượt bạn! Đang là lượt ${isWhite ? "Trắng" : "Đen"}.`); return true; }
  if (!isLegalBasicMove(g.board, r1, c1, r2, c2, isWhite)) { await ctx.fail("Nước đi không hợp lệ!"); return true; }

  const captured = g.board[r2][c2];
  g.board[r2][c2] = g.board[r1][c1];
  g.board[r1][c1] = "";
  if (g.board[r2][c2] === "P" && r2 === 0) g.board[r2][c2] = "Q";
  if (g.board[r2][c2] === "p" && r2 === 7) g.board[r2][c2] = "q";
  g.lastMove = [r1, c1, r2, c2];
  g.ts = Date.now();

  if (captured && captured.toLowerCase() === "k") {
    chessGames.delete(tid);
    const res = await rewardIfRegistered(ctx.uid, 10000, { win: true, xp: 60, name: ctx.name });
    await sendChessBoard(ctx, g.board, `🏆 CHIẾU HẾT! ${ctx.name} chiến thắng!\n${formatFreeReward(res, ctx.prefix)}`, g.lastMove);
    return true;
  }

  if (g.vsBot) {
    const moves = [];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
      if (g.board[r][c] && g.board[r][c] === g.board[r][c].toLowerCase()) {
        for (let nr = 0; nr < 8; nr++) for (let nc = 0; nc < 8; nc++) {
          if (isLegalBasicMove(g.board, r, c, nr, nc, false)) {
            const capVal = g.board[nr][nc] ? (PIECE_VALUE[g.board[nr][nc].toLowerCase()] || 10) : 0;
            const center = 4 - (Math.abs(nr - 3.5) + Math.abs(nc - 3.5)) * 0.5;
            moves.push({ r, c, nr, nc, score: capVal * 10 + center + Math.random() * 2 });
          }
        }
      }
    }
    if (!moves.length) {
      chessGames.delete(tid);
      await sendChessBoard(ctx, g.board, "🏆 Bot hết nước đi — Bạn thắng!", g.lastMove);
      return true;
    }
    moves.sort((a, b) => b.score - a.score);
    const mv = moves[0];
    const capPiece = g.board[mv.nr][mv.nc];
    g.board[mv.nr][mv.nc] = g.board[mv.r][mv.c];
    g.board[mv.r][mv.c] = "";
    if (g.board[mv.nr][mv.nc] === "p" && mv.nr === 7) g.board[mv.nr][mv.nc] = "q";
    g.lastMove = [mv.r, mv.c, mv.nr, mv.nc];
    const notation = `${String.fromCharCode(97 + mv.c)}${8 - mv.r}${String.fromCharCode(97 + mv.nc)}${8 - mv.nr}`;
    if (capPiece === "K") {
      chessGames.delete(tid);
      await sendChessBoard(ctx, g.board, `🤖 Bot đi ${notation} và ăn Vua! Bạn thua rồi.`, g.lastMove);
      return true;
    }
    await sendChessBoard(ctx, g.board, `🤖 Bot đáp trả: ${notation}. Tới lượt Trắng (nhắn trực tiếp vd: d2d4):`, g.lastMove);
    return true;
  }

  g.turn = isWhite ? "b" : "w";
  await sendChessBoard(ctx, g.board, `✅ Đã đi ${moveStr.toLowerCase()}. Tới lượt ${g.turn === "w" ? "Trắng" : "Đen"}!`, g.lastMove);
  return true;
}

/** !chess [bot | phong | pvp | @tag | e2e4 | dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function chessCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const arg = (ctx.args[0] || "").toLowerCase();
  if (["dung", "stop", "huy"].includes(arg)) {
    chessGames.delete(tid);
    unregisterThreadRoom(tid, "chess");
    return ctx.ok("🛑 Đã kết thúc ván Cờ Vua.");
  }
  if (["phong", "pvp", "tao", "lobby"].includes(arg)) {
    const lobby = { hostUid: ctx.uid, hostName: ctx.name || ctx.uid, oppUid: null, oppName: "" };
    const renderChessLobby = async (lCtx, headline) => {
      const members = [
        { name: lobby.hostName, rightText: "QUÂN TRẮNG", color: "#fde08d" },
        ...(lobby.oppUid ? [{ name: lobby.oppName, rightText: "QUÂN ĐEN", color: "#94a3b8" }] : []),
      ];
      const sent = await sendGameCanvas(
        lCtx,
        () => renderTableLobbyCard({
          title: "PHÒNG CỜ VUA PVP",
          hostName: lobby.hostName,
          badge: lobby.oppUid ? "ĐỦ 2 NGƯỜI" : "CHỜ ĐỐI THỦ",
          members,
          guide: lobby.oppUid ? `Đủ 2 người! Chủ phòng (${lobby.hostName}) gõ "batdau" để mở bàn cờ!` : `Thả tim ❤️ vào tin này hoặc gõ "thamgia" để đấu Cờ Vua với ${lobby.hostName}!`,
          accent: "#fbbf24",
        }),
        headline,
      );
      bindRoomMessage(tid, sent, "chess");
    };
    registerThreadRoom(tid, {
      game: "chess",
      hostUid: ctx.uid,
      onJoin: async (jCtx) => {
        if (jCtx.uid === lobby.hostUid) { await jCtx.ok("Bạn là chủ phòng (quân Trắng), chờ đối thủ thả tim ❤️ hoặc gõ thamgia nhé!"); return; }
        if (lobby.oppUid) { await jCtx.fail(`Phòng đã đủ 2 người (${lobby.hostName} vs ${lobby.oppName})!`); return; }
        lobby.oppUid = jCtx.uid;
        lobby.oppName = jCtx.name || jCtx.uid;
        await renderChessLobby(jCtx, `❤️ ${lobby.oppName} đã tham gia Cờ Vua PvP! Chủ phòng (${lobby.hostName}) gõ "batdau" để vào trận!`);
      },
      onStart: async (sCtx) => {
        if (sCtx.uid !== lobby.hostUid && !sCtx.isAdmin) { await sCtx.fail(`Chỉ chủ phòng (${lobby.hostName}) mới được bắt đầu!`); return; }
        if (!lobby.oppUid) { await sCtx.fail("Chưa có đối thủ tham gia! Mời ai đó thả tim ❤️ vào tin nhắn phòng hoặc gõ thamgia."); return; }
        unregisterThreadRoom(tid, "chess");
        const g = { board: CHESS_INIT.map((r) => [...r]), turn: "w", pW: lobby.hostUid, pB: lobby.oppUid, vsBot: false, lastMove: null, ts: Date.now() };
        chessGames.set(tid, g);
        await sendChessBoard(sCtx, g.board, `♟️ BẮT ĐẦU CỜ VUA PVP: ${lobby.hostName} (Trắng) vs ${lobby.oppName} (Đen)! Trắng đi trước — nhắn trực tiếp vd: e2e4`);
      },
      onCancel: async (cCtx) => {
        unregisterThreadRoom(tid, "chess");
        await cCtx.ok("🛑 Đã hủy phòng chờ Cờ Vua PvP.");
      },
    });
    return renderChessLobby(ctx, `♟️ ĐÃ MỞ PHÒNG CỜ VUA PVP!\n❤️ Thả tim vào tin nhắn này hoặc gõ "thamgia" để đấu với ${lobby.hostName}!`);
  }
  let g = chessGames.get(tid);
  if (!g || arg === "bot" || ctx.message.data.mentions?.length) {
    const opp = ctx.message.data.mentions?.[0]?.uid ? String(ctx.message.data.mentions[0].uid) : null;
    g = { board: CHESS_INIT.map((r) => [...r]), turn: "w", pW: ctx.uid, pB: opp || "BOT", vsBot: !opp, lastMove: null, ts: Date.now() };
    chessGames.set(tid, g);
    await sendChessBoard(ctx, g.board, `♟️ CỜ VUA (${g.vsBot ? "Đấu với Bot" : "PvP"}) — Mini-Game Tự Do! Trắng đi trước — nhắn trực tiếp vd: e2e4\n💡 Mẹo: Gõ ${ctx.prefix}chess phong để mở phòng thả tim ❤️ tham gia!`);
    return;
  }
  if (!(await processChessMove(ctx, arg))) {
    return ctx.fail(`Gõ nước đi chuẩn (vd: e2e4) hoặc ${ctx.prefix}chess dung.`);
  }
}

// =====================================================================
// 9. RẮN SĂN MỒI ARCADE 8x8 [MINI-GAME KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
const SNAKE_N = 8;
function spawnSnakeFood(snake) {
  const free = [];
  for (let r = 0; r < SNAKE_N; r++) for (let c = 0; c < SNAKE_N; c++) if (!snake.some(([sr, sc]) => sr === r && sc === c)) free.push([r, c]);
  return free.length ? pick(free) : null;
}

async function sendSnakeView(ctx, g, { gameOver = false, caption = "" } = {}) {
  const text = caption || `🐍 RẮN SĂN MỒI (Điểm: ${g.score} | Dài: ${g.snake.length})\n👉 Nhắn trực tiếp: w | a | s | d (hoặc dung)`;
  await sendGameCanvas(
    ctx,
    () => renderSnakeCard({ size: SNAKE_N, snake: g.snake, food: g.food, score: g.score, gameOver, statusText: gameOver ? caption.split("\n")[0] : "" }),
    text,
  );
}

async function processSnakeMove(ctx, dir) {
  const g = snakeGames.get(ctx.uid);
  if (!g) return false;
  if (["dung", "stop"].includes(dir)) { snakeGames.delete(ctx.uid); await ctx.ok("🛑 Đã thoát Rắn Săn Mồi."); return true; }
  const deltaMap = { w: [-1, 0], len: [-1, 0], s: [1, 0], xuong: [1, 0], a: [0, -1], trai: [0, -1], d: [0, 1], phai: [0, 1] };
  const d = deltaMap[dir];
  if (!d) return false;
  const [nr, nc] = [g.snake[0][0] + d[0], g.snake[0][1] + d[1]];
  // Ignore reversing straight into the neck (classic snake rule) instead of instant death
  if (g.snake.length > 1 && nr === g.snake[1][0] && nc === g.snake[1][1]) {
    await ctx.fail("↩️ Rắn không thể quay đầu ngược lại! Chọn hướng khác nhé.");
    return true;
  }
  if (nr < 0 || nr >= SNAKE_N || nc < 0 || nc >= SNAKE_N || g.snake.some(([r, c]) => r === nr && c === nc)) {
    snakeGames.delete(ctx.uid);
    const reward = g.score * 700;
    const res = reward > 0 ? await rewardIfRegistered(ctx.uid, reward, { win: true, xp: g.score * 5, name: ctx.name }) : { registered: false };
    const caption = `💥 RẮN ĐỤNG TƯỜNG/THÂN! Điểm cuối: ${g.score}\n${formatFreeReward(res, ctx.prefix)}`;
    await sendSnakeView(ctx, g, { gameOver: true, caption });
    return true;
  }
  g.snake.unshift([nr, nc]);
  if (g.food && nr === g.food[0] && nc === g.food[1]) {
    g.score++;
    g.food = spawnSnakeFood(g.snake);
    if (!g.food) {
      snakeGames.delete(ctx.uid);
      const res = await rewardIfRegistered(ctx.uid, 35000, { win: true, xp: 100, name: ctx.name });
      await sendSnakeView(ctx, g, { gameOver: true, caption: `🏆 PHÁ ĐẢO RẮN SĂN MỒI!\n${formatFreeReward(res, ctx.prefix)}` });
      return true;
    }
  } else {
    g.snake.pop();
  }
  g.ts = Date.now();
  await sendSnakeView(ctx, g);
  return true;
}

/** !ransanmoi [w|a|s|d | len|xuong|trai|phai | dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function snakeCommand(ctx) {
  const dir = (ctx.args[0] || "").toLowerCase();
  if (["dung", "stop"].includes(dir)) { snakeGames.delete(ctx.uid); return ctx.ok("🛑 Đã thoát Rắn Săn Mồi."); }
  let g = snakeGames.get(ctx.uid);
  if (!g) {
    const snake = [[4, 4], [4, 3]];
    g = { snake, food: spawnSnakeFood(snake), score: 0, ts: Date.now() };
    snakeGames.set(ctx.uid, g);
    return sendSnakeView(ctx, g);
  }
  if (!dir) return sendSnakeView(ctx, g);
  if (!(await processSnakeMove(ctx, dir))) return sendSnakeView(ctx, g);
}

// =====================================================================
// 10. SINH TỒN ZOMBIE (TỰ DO — NÂNG SÚNG BẰNG VÀNG CHIẾN TRƯỜNG)
// =====================================================================
async function processZombieAction(ctx, act) {
  const g = zombieGames.get(ctx.uid);
  if (!g) return false;
  if (["dung", "stop"].includes(act)) { zombieGames.delete(ctx.uid); await ctx.ok("🛑 Đã thoát Sinh Tồn Zombie."); return true; }
  if (!["ban", "shoot", "nap", "reload", "hoi", "heal", "nangcap", "up"].includes(act)) return false;
  g.ts = Date.now();
  let log = "";
  if (act === "ban" || act === "shoot") {
    if (g.ammo <= 0) { await ctx.fail("Hết đạn! Nhắn 'nap' để nạp đạn."); return true; }
    g.ammo--;
    const crit = Math.random() < 0.25;
    const dmg = Math.round((g.atk + Math.floor(Math.random() * 14)) * (crit ? 1.8 : 1));
    g.zHp -= dmg;
    log = `Bạn bắn${crit ? " CHÍ MẠNG" : ""} gây ${dmg} sát thương!`;
    if (g.zHp <= 0) {
      g.kills++;
      const wasBoss = g.wave % 3 === 0;
      const goldDrop = (wasBoss ? 180 : 75) + g.wave * 25;
      g.gold += goldDrop;
      const reward = (wasBoss ? 3000 : 1000) + g.wave * 500;
      const res = await rewardIfRegistered(ctx.uid, reward, { win: true, xp: wasBoss ? 30 : 15, name: ctx.name });
      g.wave++;
      const isBoss = g.wave % 3 === 0;
      g.zName = isBoss ? "BOSS Bạo Chúa" : pick(["Zombie Chạy Nhanh", "Zombie Khổng Lồ", "Zombie Độc"]);
      g.zMaxHp = (isBoss ? 110 : 45) + g.wave * (isBoss ? 25 : 18);
      g.zHp = g.zMaxHp;
      const caption = [
        `🔫 ${log}`,
        `💥 Hạ gục mục tiêu! Nhận +${goldDrop}G vàng chiến trường${res.registered ? ` & +${fmtCoins(res.reward)}` : ""}!`,
        `🧟 ĐỢT ${g.wave}: ${g.zName} (${g.zHp} HP) | HP bạn: ${g.hp}/${g.maxHp} | Đạn: ${g.ammo}/${g.maxAmmo}`,
        `👉 Nhắn: ban | nap | hoi | nangcap | dung`,
      ].join("\n");
      await sendGameCanvas(ctx, () => renderZombieCard({ g, log: `Hạ gục quái! +${goldDrop}G -> Đợt ${g.wave}: ${g.zName}` }), caption);
      return true;
    }
  } else if (act === "nap" || act === "reload") {
    g.ammo = g.maxAmmo;
    log = `Đã nạp đầy ${g.maxAmmo} viên đạn!`;
  } else if (act === "hoi" || act === "heal") {
    g.hp = Math.min(g.maxHp, g.hp + 40);
    log = `Hồi +40 HP (${g.hp}/${g.maxHp}).`;
  } else if (act === "nangcap" || act === "up") {
    const cost = g.atk * 5;
    if (g.gold < cost) { await ctx.fail(`Cần ${cost}G vàng chiến trường để nâng súng (bạn đang có ${g.gold}G — hạ zombie để kiếm thêm)!`); return true; }
    g.gold -= cost;
    g.atk += 12;
    g.maxAmmo = Math.min(12, g.maxAmmo + 1);
    g.ammo = g.maxAmmo;
    log = `Nâng súng thành công (-${cost}G)! Sát thương: ${g.atk}, Băng đạn: ${g.maxAmmo}.`;
  }
  const zDmg = 10 + g.wave * 4 + Math.floor(Math.random() * 8);
  g.hp -= zDmg;
  if (g.hp <= 0) {
    zombieGames.delete(ctx.uid);
    const caption = `${log}\n🧟 ${g.zName} tấn công -${zDmg} HP — BẠN ĐÃ HY SINH ở đợt ${g.wave} (hạ ${g.kills} zombie)!`;
    await sendGameCanvas(ctx, () => renderZombieCard({ g: { ...g, hp: 0 }, log: `Bạn đã hy sinh ở đợt ${g.wave} (Hạ ${g.kills} quái)!`, gameOver: true }), caption);
    return true;
  }
  const caption = `${log}\n🧟 ${g.zName} phản công -${zDmg} HP!\n• HP bạn: ${g.hp}/${g.maxHp} | Đạn: ${g.ammo}/${g.maxAmmo} | Vàng: ${g.gold}G | Quái: ${g.zHp}/${g.zMaxHp} HP`;
  await sendGameCanvas(ctx, () => renderZombieCard({ g, log: `${log} | Quái phản công -${zDmg} HP!` }), caption);
  return true;
}

/** !zombie [ban|nap|hoi|nangcap|dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function zombieCommand(ctx) {
  const act = (ctx.args[0] || "").toLowerCase();
  let g = zombieGames.get(ctx.uid);
  if (!g) {
    g = { hp: 100, maxHp: 100, ammo: 6, maxAmmo: 6, wave: 1, zName: "Zombie Lang Thang", zHp: 50, zMaxHp: 50, atk: 26, kills: 0, gold: 0, ts: Date.now() };
    zombieGames.set(ctx.uid, g);
    const caption = `🧟 SINH TỒN ZOMBIE — ĐỢT 1 (Mini-Game Tự Do)\n• HP: 100/100 | Đạn: 6/6 | Súng: 26 DMG | Vàng: 0G\n• Quái: ${g.zName} (50 HP)\n👉 Nhắn trực tiếp: ban | nap | hoi | nangcap | dung`;
    return sendGameCanvas(ctx, () => renderZombieCard({ g }), caption);
  }
  if (!act) {
    const caption = `🧟 Đợt ${g.wave}: ${g.zName} (${g.zHp}/${g.zMaxHp} HP) | HP bạn: ${g.hp}/${g.maxHp} | Đạn: ${g.ammo}/${g.maxAmmo} | Vàng: ${g.gold}G`;
    return sendGameCanvas(ctx, () => renderZombieCard({ g }), caption);
  }
  await processZombieAction(ctx, act);
}

// =====================================================================
// 11. CANDY MATCH-3 [MINI-GAME KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
const GEMS = ["🍬", "🍭", "🍫", "🍩", "🍪"];
const newCandyGrid = () => Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => pick(GEMS)));

function clearMatchesCascade(grid) {
  let total = 0, chains = 0;
  for (let pass = 0; pass < 4; pass++) {
    const mark = Array.from({ length: 5 }, () => Array(5).fill(false));
    let hit = 0;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) {
      if (grid[r][c] === grid[r][c + 1] && grid[r][c] === grid[r][c + 2]) mark[r][c] = mark[r][c + 1] = mark[r][c + 2] = true;
    }
    for (let c = 0; c < 5; c++) for (let r = 0; r < 3; r++) {
      if (grid[r][c] === grid[r + 1][c] && grid[r][c] === grid[r + 2][c]) mark[r][c] = mark[r + 1][c] = mark[r + 2][c] = true;
    }
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
      if (mark[r][c]) { hit++; grid[r][c] = pick(GEMS); }
    }
    if (!hit) break;
    total += hit; chains++;
  }
  return { total, chains };
}

async function processCandySwap(ctx, a, b) {
  const g = candyGames.get(ctx.uid);
  if (!g) return false;
  if (!/^[1-5]{2}$/.test(a || "") || !/^[1-5]{2}$/.test(b || "")) return false;
  const [r1, c1] = [Number(a[0]) - 1, Number(a[1]) - 1];
  const [r2, c2] = [Number(b[0]) - 1, Number(b[1]) - 1];
  if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) { await ctx.fail("Chỉ được đổi 2 ô nằm cạnh nhau!"); return true; }
  [g.grid[r1][c1], g.grid[r2][c2]] = [g.grid[r2][c2], g.grid[r1][c1]];
  const { total, chains } = clearMatchesCascade(g.grid);
  g.moves--;
  const gained = total * 100 * Math.max(1, chains);
  g.score += gained;
  g.ts = Date.now();
  const comboText = total ? `Combo x${chains} nổ ${total} viên (+${gained} điểm)!` : "Không tạo được hàng 3.";
  if (g.moves <= 0) {
    candyGames.delete(ctx.uid);
    const reward = g.score * 6;
    const res = reward > 0 ? await rewardIfRegistered(ctx.uid, reward, { win: true, xp: 20, name: ctx.name }) : { registered: false };
    const caption = `🍬 CANDY MATCH — HẾT LƯỢT!\n• Tổng điểm: ${g.score}\n${formatFreeReward(res, ctx.prefix)}`;
    await sendGameCanvas(ctx, () => renderCandyCard({ grid: g.grid, score: g.score, moves: 0, comboText: `HẾT LƯỢT! Tổng điểm: ${g.score}` }), caption);
    return true;
  }
  const caption = `🍬 ${comboText}\n• Điểm: ${g.score} | Còn ${g.moves} lượt\n👉 Nhắn trực tiếp 2 ô kề nhau (vd: 11 12)`;
  await sendGameCanvas(ctx, () => renderCandyCard({ grid: g.grid, score: g.score, moves: g.moves, comboText }), caption);
  return true;
}

/** !candy [11 12 | dung] [MINI-GAME KHÔNG CẦN ĐĂNG KÝ] */
export async function candyCommand(ctx) {
  if (["dung", "stop"].includes((ctx.args[0] || "").toLowerCase())) { candyGames.delete(ctx.uid); return ctx.ok("🛑 Đã thoát Candy."); }
  let g = candyGames.get(ctx.uid);
  if (!g) {
    g = { grid: newCandyGrid(), score: 0, moves: 8, ts: Date.now() };
    clearMatchesCascade(g.grid);
    candyGames.set(ctx.uid, g);
    return sendGameCanvas(
      ctx,
      () => renderCandyCard({ grid: g.grid, score: 0, moves: g.moves }),
      `🍬 CANDY MATCH-3 (Mini-Game Tự Do)\n• Điểm: 0 | Còn ${g.moves} lượt\n👉 Nhắn trực tiếp 2 ô kề nhau (vd: 11 12)`,
    );
  }
  if (ctx.args.length >= 2 && (await processCandySwap(ctx, ctx.args[0], ctx.args[1]))) return;
  return sendGameCanvas(
    ctx,
    () => renderCandyCard({ grid: g.grid, score: g.score, moves: g.moves }),
    `🍬 CANDY MATCH-3 | Điểm: ${g.score} | Còn ${g.moves} lượt`,
  );
}

// =====================================================================
// 12. MA SÓI [MINI-GAME NHÓM KHÔNG CẦN ĐĂNG KÝ]
// =====================================================================
/** !masoi <tao|vao|batdau|trangthai|vote @tag|dung> */
export async function werewolfCommand(ctx) {
  if (!ctx.isGroup) return ctx.fail("Lệnh !masoi chỉ chơi trong nhóm chat.");
  const tid = String(ctx.message.threadId);
  const p = ctx.prefix;
  const sub = (ctx.args[0] || "").toLowerCase();
  let g = werewolfGames.get(tid);

  if (!sub || sub === "help") {
    return ctx.ok([
      `🐺 MA SÓI (Mini-Game Nhóm Tự Do — Không cần đăng ký)`,
      `• ${p}masoi tao — Mở phòng`,
      `• ${p}masoi vao — Tham gia (tối thiểu 4 người)`,
      `• ${p}masoi batdau — Chia vai bí mật (Sói, Tiên Tri, Bảo Vệ, Dân)`,
      `• ${p}masoi trangthai — Xem bảng ảnh ai còn sống`,
      `• ${p}masoi vote @tag — Bỏ phiếu treo cổ ban ngày`,
      `• ${p}masoi dung — Đóng phòng`,
    ].join("\n"));
  }
  if (["dung", "stop", "huy"].includes(sub)) {
    werewolfGames.delete(tid);
    unregisterThreadRoom(tid, "masoi");
    return ctx.ok("🐺 Đã đóng phòng Ma Sói.");
  }

  const doJoinWerewolf = async (jCtx, gRef) => {
    if (gRef.phase !== "lobby") return jCtx.fail("Ván chơi đã bắt đầu rồi!");
    const already = gRef.players.has(jCtx.uid);
    gRef.players.set(jCtx.uid, { name: jCtx.name || jCtx.uid, role: "", alive: true });
    gRef.ts = Date.now();
    const caption = already
      ? `✅ ${jCtx.name} đã có mặt trong phòng Ma Sói (${gRef.players.size} người chơi).`
      : `❤️ ${jCtx.name} đã vào phòng Ma Sói (${gRef.players.size} người chơi)!\n👉 Đủ từ 4 người, chủ phòng gõ "batdau" để chia vai!`;
    const sent = await sendGameCanvas(
      jCtx,
      () => renderWerewolfCard({ phase: gRef.phase, players: gRef.players, votes: gRef.votes, headline: `${gRef.players.size} người chơi • Thả tim ❤️ hoặc gõ "thamgia"!` }),
      caption,
    );
    bindRoomMessage(tid, sent, "masoi");
  };

  const doStartWerewolf = async (sCtx, gRef) => {
    if (gRef.phase !== "lobby") return sCtx.fail("Ván Ma Sói đang diễn ra rồi!");
    if (gRef.players.size < 4) return sCtx.fail(`Cần ít nhất 4 người chơi (hiện có ${gRef.players.size}). Mời mọi người thả tim ❤️ hoặc gõ "thamgia"!`);
    unregisterThreadRoom(tid, "masoi");
    const ids = [...gRef.players.keys()].sort(() => Math.random() - 0.5);
    const wolfCount = ids.length >= 7 ? 2 : 1;
    const roles = [...Array(wolfCount).fill("Ma Sói 🐺"), "Tiên Tri 🔮", "Bảo Vệ 🛡️", ...Array(Math.max(0, ids.length - wolfCount - 2)).fill("Dân Làng 🧑‍🌾")];
    for (let i = 0; i < ids.length; i++) {
      gRef.players.get(ids[i]).role = roles[i];
      await notifyUser(ids[i], `🐺 VAI TRÒ MA SÓI CỦA BẠN: ${roles[i]}\nHãy giữ bí mật vai trò của mình!`).catch(() => {});
    }
    gRef.phase = "day";
    gRef.votes.clear();
    const caption = `🌙 VÁN MA SÓI BẮT ĐẦU (${ids.length} người: ${wolfCount} Sói, 1 Tiên Tri, 1 Bảo Vệ)!\nBot đã gửi vai trò vào tin nhắn riêng từng người.\nThảo luận và dùng ${p}masoi vote @tag để bỏ phiếu treo cổ!`;
    return sendGameCanvas(sCtx, () => renderWerewolfCard({ phase: gRef.phase, players: gRef.players, votes: gRef.votes, headline: `${ids.length} người chơi • ${wolfCount} Ma Sói ẩn mình!` }), caption);
  };

  if (sub === "tao") {
    g = { host: ctx.uid, phase: "lobby", players: new Map([[ctx.uid, { name: ctx.name, role: "", alive: true }]]), votes: new Map(), ts: Date.now() };
    werewolfGames.set(tid, g);
    registerThreadRoom(tid, {
      game: "masoi",
      hostUid: ctx.uid,
      onJoin: (jCtx) => doJoinWerewolf(jCtx, g),
      onStart: (sCtx) => doStartWerewolf(sCtx, g),
      onCancel: async (cCtx) => {
        werewolfGames.delete(tid);
        unregisterThreadRoom(tid, "masoi");
        await cCtx.ok("🐺 Đã đóng phòng Ma Sói.");
      },
    });
    const caption = `🐺 Đã tạo phòng Ma Sói!\n❤️ Thả tim vào tin nhắn này hoặc gõ "thamgia" để vào phòng (tối thiểu 4 người).\n👉 Khi đủ người, chủ phòng gõ "batdau" để chia vai!`;
    const sent = await sendGameCanvas(ctx, () => renderWerewolfCard({ phase: g.phase, players: g.players, votes: g.votes, headline: `Chủ phòng: ${ctx.name} • Thả tim ❤️ hoặc gõ "thamgia"!` }), caption);
    bindRoomMessage(tid, sent, "masoi");
    return;
  }
  if (!g) return ctx.fail(`Chưa có phòng Ma Sói. Gõ ${p}masoi tao để mở phòng.`);
  g.ts = Date.now();
  if (sub === "trangthai" || sub === "list") {
    const lines = [...g.players.values()].map((pl, i) => `${i + 1}. ${pl.name} — ${pl.alive ? "🟢 Còn sống" : `💀 Đã loại (${pl.role})`}`);
    const caption = `🐺 PHÒNG MA SÓI (${g.phase === "lobby" ? "Đang chờ" : "Đang chơi"}):\n${lines.join("\n")}`;
    const sent = await sendGameCanvas(ctx, () => renderWerewolfCard({ phase: g.phase, players: g.players, votes: g.votes }), caption);
    if (g.phase === "lobby") bindRoomMessage(tid, sent, "masoi");
    return;
  }
  if (["vao", "join", "thamgia"].includes(sub)) {
    return doJoinWerewolf(ctx, g);
  }
  if (["batdau", "start"].includes(sub)) {
    return doStartWerewolf(ctx, g);
  }
  if (sub === "vote") {
    if (g.phase === "lobby") return ctx.fail("Ván chưa bắt đầu.");
    const me = g.players.get(ctx.uid);
    if (!me?.alive) return ctx.fail("Bạn không ở trong ván hoặc đã bị loại.");
    const targetUid = String(ctx.message.data.mentions?.[0]?.uid || "");
    const target = g.players.get(targetUid);
    if (!target?.alive) return ctx.fail(`Hãy @tag một người chơi còn sống: ${p}masoi vote @ten`);
    g.votes.set(ctx.uid, targetUid);
    const aliveCount = [...g.players.values()].filter((x) => x.alive).length;
    if (g.votes.size >= Math.ceil(aliveCount / 2)) {
      const tally = new Map();
      for (const t of g.votes.values()) tally.set(t, (tally.get(t) || 0) + 1);
      const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1]);
      if (ranked.length > 1 && ranked[0][1] === ranked[1][1]) {
        g.votes.clear();
        const caption = `⚖️ HÒA PHIẾU (${ranked[0][1]}-${ranked[1][1]})! Không ai bị treo cổ — làng thảo luận lại và bỏ phiếu lần nữa bằng ${p}masoi vote @tag.`;
        return sendGameCanvas(ctx, () => renderWerewolfCard({ phase: g.phase, players: g.players, votes: g.votes, headline: "Hòa phiếu — Bỏ phiếu lại!" }), caption);
      }
      const [outUid] = ranked[0];
      const outPlayer = g.players.get(outUid);
      outPlayer.alive = false;
      g.votes.clear();
      const wolvesLeft = [...g.players.values()].filter((x) => x.alive && x.role.includes("Ma Sói")).length;
      const villagersLeft = [...g.players.values()].filter((x) => x.alive && !x.role.includes("Ma Sói")).length;
      if (wolvesLeft === 0) {
        werewolfGames.delete(tid);
        const caption = `⚖️ Dân làng treo cổ ${outPlayer.name} (${outPlayer.role})!\n🎉 PHE DÂN LÀNG CHIẾN THẮNG!`;
        return sendGameCanvas(ctx, () => renderWerewolfCard({ phase: "ended", players: g.players, votes: g.votes, headline: "PHE DÂN LÀNG CHIẾN THẮNG!" }), caption);
      }
      if (wolvesLeft >= villagersLeft) {
        werewolfGames.delete(tid);
        const caption = `⚖️ ${outPlayer.name} (${outPlayer.role}) bị loại!\n🐺 PHE MA SÓI CHIẾN THẮNG!`;
        return sendGameCanvas(ctx, () => renderWerewolfCard({ phase: "ended", players: g.players, votes: g.votes, headline: "PHE MA SÓI CHIẾN THẮNG!" }), caption);
      }
      const caption = `⚖️ ${outPlayer.name} bị treo cổ (Vai: ${outPlayer.role}). Ván đấu tiếp tục!`;
      return sendGameCanvas(ctx, () => renderWerewolfCard({ phase: g.phase, players: g.players, votes: g.votes, headline: `${outPlayer.name} đã bị treo cổ!` }), caption);
    }
    const caption = `🗳️ ${ctx.name} bỏ phiếu cho ${target.name} (${g.votes.size}/${Math.ceil(aliveCount / 2)} phiếu cần thiết).`;
    return sendGameCanvas(ctx, () => renderWerewolfCard({ phase: g.phase, players: g.players, votes: g.votes, headline: `Đang bỏ phiếu (${g.votes.size}/${Math.ceil(aliveCount / 2)})` }), caption);
  }
  return ctx.fail(`Gõ ${p}masoi help để xem hướng dẫn.`);
}

// =====================================================================
// 13. NÔNG TRẠI & CHĂN NUÔI GIA CẦM [GAME BẮT BUỘC ĐĂNG KÝ !dangky]
// =====================================================================
const CROPS = {
  lua: { name: "Cây Lúa", cost: 500, sell: 1300, mins: 3 },
  ngo: { name: "Cây Ngô", cost: 1200, sell: 3200, mins: 6 },
  cachua: { name: "Cà Chua", cost: 2500, sell: 6800, mins: 12 },
  dau: { name: "Dâu Tây", cost: 5000, sell: 14500, mins: 22 },
  xoai: { name: "Xoài Cát", cost: 8000, sell: 24000, mins: 35 },
  saurieng: { name: "Sầu Riêng", cost: 15000, sell: 46000, mins: 55 },
  nhan: { name: "Nhân Sâm", cost: 30000, sell: 98000, mins: 90 },
};

const ANIMALS = {
  ga: { name: "Gà Mái", cost: 5000, sell: 13500, mins: 15, product: "Trứng Gà" },
  vit: { name: "Vịt Bầu", cost: 9000, sell: 24500, mins: 22, product: "Trứng Vịt" },
  tho: { name: "Thỏ Trắng", cost: 16000, sell: 44000, mins: 32, product: "Lông Thỏ" },
  heo: { name: "Heo Hồng", cost: 28000, sell: 78000, mins: 45, product: "Thịt Heo" },
  cuu: { name: "Cừu Bông", cost: 45000, sell: 128000, mins: 60, product: "Len Cừu" },
  bo: { name: "Bò Sữa", cost: 75000, sell: 220000, mins: 80, product: "Sữa Bò" },
};

// Pending P2P livestock trade offers: `${threadId}:${buyerUid}` -> { sellerUid, sellerName, buyerUid, animalKey, price, ts }
const farmTradeOffers = new Map();
const FARM_TRADE_TTL_MS = 5 * 60_000;

function normalizeFarm(raw) {
  const f = raw && typeof raw === "object" ? { ...raw } : { plots: 4, slots: [] };
  if (!Number.isFinite(f.plots) || f.plots < 4) f.plots = 4;
  if (!Array.isArray(f.slots)) f.slots = [];
  if (!Number.isFinite(f.barnPlots) || f.barnPlots < 4) f.barnPlots = 4;
  if (!Array.isArray(f.animals)) f.animals = [];
  return f;
}

/** !nongtrai [shop | trong <cây> [sl] | nuoi <con> [sl] | tuoi | choan | thuhoach | ban [@tag] <con> [giá] | dongy | tuchoi | morong] */
export async function farmCommand(ctx) {
  const p = ctx.prefix;
  const player = await requireRegisteredPlayer(ctx.uid, ctx.name, p, "Nông Trại VNĐ");
  const farm = normalizeFarm(player.farm);
  const sub = (ctx.args[0] || "").toLowerCase();

  if (["shop", "cua", "cuahang"].includes(sub)) {
    const caption = `🏡 SHOP NÔNG TRẠI • Trồng: ${p}nongtrai trong <mã> [sl] | Nuôi: ${p}nongtrai nuoi <mã> [sl] | Mở rộng: ${p}nongtrai morong chuong <số>`;
    return sendGameCanvas(
      ctx,
      () => renderFarmShopCard({ userName: ctx.name || "Bạn", crops: CROPS, animals: ANIMALS, balance: player.coins, level: player.level, farm, prefix: p }),
      caption,
    );
  }

  if (["trong", "plant"].includes(sub)) {
    const key = (ctx.args[1] || "lua").toLowerCase();
    const crop = CROPS[key];
    if (!crop) return ctx.fail(`Không có hạt giống "${key}". Gõ ${p}nongtrai shop để xem.`);
    const free = farm.plots - farm.slots.length;
    if (free <= 0) return ctx.fail(`Hết đất trống! Gõ ${p}nongtrai thuhoach hoặc ${p}nongtrai morong.`);
    const qty = Math.min(free, Math.max(1, parseInt(ctx.args[2], 10) || free));
    const totalCost = crop.cost * qty;
    if (player.coins < totalCost) return ctx.fail(`Không đủ tiền VNĐ (cần ${fmtCoins(totalCost)}, hiện có ${fmtCoins(player.coins)}).`);
    const next = await changeCoins(ctx.uid, -totalCost, { name: ctx.name });
    const readyAt = Date.now() + crop.mins * 60_000;
    for (let i = 0; i < qty; i++) farm.slots.push({ key, readyAt, watered: false });
    await saveGameField(ctx.uid, "farm_json", farm);
    const caption = `🌱 Đã trồng ${qty} ô ${crop.name} (-${fmtCoins(totalCost)}). Thu hoạch sau ${crop.mins} phút! (Gõ ${p}nongtrai tuoi để rút ngắn 50% thời gian.)`;
    return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: next.coins, subtitle: `Vừa trồng ${qty} ô ${crop.name}` }), caption);
  }

  if (["nuoi", "mua", "muacon", "channuoi"].includes(sub)) {
    const key = (ctx.args[1] || "ga").toLowerCase();
    const animal = ANIMALS[key];
    if (!animal) return ctx.fail(`Không có vật nuôi "${key}". Gõ ${p}nongtrai shop để xem (ga, vit, tho, heo, cuu, bo).`);
    const free = farm.barnPlots - farm.animals.length;
    if (free <= 0) return ctx.fail(`Chuồng đã đầy (${farm.animals.length}/${farm.barnPlots})! Gõ ${p}nongtrai thuhoach, ${p}nongtrai ban hoặc ${p}nongtrai morong.`);
    const qty = Math.min(free, Math.max(1, parseInt(ctx.args[2], 10) || 1));
    const totalCost = animal.cost * qty;
    if (player.coins < totalCost) return ctx.fail(`Không đủ tiền VNĐ (cần ${fmtCoins(totalCost)}, hiện có ${fmtCoins(player.coins)}).`);
    const next = await changeCoins(ctx.uid, -totalCost, { name: ctx.name });
    const readyAt = Date.now() + animal.mins * 60_000;
    for (let i = 0; i < qty; i++) farm.animals.push({ key, readyAt, fed: false });
    await saveGameField(ctx.uid, "farm_json", farm);
    const caption = `🐾 Đã mua nuôi ${qty} ${animal.name} (-${fmtCoins(totalCost)})! Thu hoạch ${animal.product} sau ${animal.mins} phút (gõ ${p}nongtrai choan để lớn nhanh x2, hoặc ${p}nongtrai ban @tag ${key} <giá> để bán cho người khác).`;
    return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: next.coins, subtitle: `Vừa thả ${qty} ${animal.name} vào chuồng!` }), caption);
  }

  if (["tuoi", "water"].includes(sub)) {
    const now = Date.now();
    const unwatered = farm.slots.filter((s) => !s.watered && s.readyAt > now);
    if (!unwatered.length) return ctx.fail("Không có cây nào cần tưới nước lúc này!");
    if (player.coins < 1000) return ctx.fail("Cần 1 nghìn VNĐ để mua bình nước tưới.");
    const next = await changeCoins(ctx.uid, -1000, { name: ctx.name });
    for (const s of unwatered) {
      s.readyAt = now + Math.floor((s.readyAt - now) / 2);
      s.watered = true;
    }
    await saveGameField(ctx.uid, "farm_json", farm);
    const caption = `💧 Đã tưới nước cho ${unwatered.length} ô cây (-1 nghìn VNĐ)! Thời gian chờ giảm một nửa.`;
    return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: next.coins, subtitle: `Đã tưới nước ${unwatered.length} ô cây!` }), caption);
  }

  if (["choan", "feed"].includes(sub)) {
    const now = Date.now();
    const hungry = farm.animals.filter((a) => !a.fed && a.readyAt > now);
    if (!hungry.length) return ctx.fail("Không có vật nuôi nào cần cho ăn lúc này!");
    if (player.coins < 2000) return ctx.fail("Cần 2 nghìn VNĐ để mua thức ăn chăn nuôi.");
    const next = await changeCoins(ctx.uid, -2000, { name: ctx.name });
    for (const a of hungry) {
      a.readyAt = now + Math.floor((a.readyAt - now) / 2);
      a.fed = true;
    }
    await saveGameField(ctx.uid, "farm_json", farm);
    const caption = `🌾 Đã cho ${hungry.length} vật nuôi ăn (-2 nghìn VNĐ)! Thời gian lớn giảm một nửa.`;
    return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: next.coins, subtitle: `Đã cho ${hungry.length} vật nuôi ăn!` }), caption);
  }

  if (["thuhoach", "harvest"].includes(sub)) {
    const now = Date.now();
    const readyCrops = farm.slots.filter((s) => s.readyAt <= now);
    const readyAnimals = farm.animals.filter((a) => a.readyAt <= now);
    if (!readyCrops.length && !readyAnimals.length) return ctx.fail("Chưa có cây trồng hay vật nuôi nào đến kỳ thu hoạch!");
    let earned = 0;
    for (const s of readyCrops) earned += CROPS[s.key]?.sell || 1000;
    for (const a of readyAnimals) earned += ANIMALS[a.key]?.sell || 5000;
    farm.slots = farm.slots.filter((s) => s.readyAt > now);
    farm.animals = farm.animals.filter((a) => a.readyAt > now);
    await saveGameField(ctx.uid, "farm_json", farm);
    const totalCount = readyCrops.length + readyAnimals.length;
    const next = await changeCoins(ctx.uid, earned, { win: true, xp: totalCount * 12, name: ctx.name });
    const parts = [];
    if (readyCrops.length) parts.push(`${readyCrops.length} ô cây`);
    if (readyAnimals.length) parts.push(`${readyAnimals.length} vật nuôi`);
    const caption = `🌾 THU HOẠCH THÀNH CÔNG ${parts.join(" & ")}!\n• Thu về: +${fmtCoins(earned)} | Số dư: ${fmtCoins(next.coins)}`;
    return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: next.coins, subtitle: `Thu hoạch +${fmtCoins(earned)}!` }), caption);
  }

  // P2P Animal Selling: ^nongtrai ban @tag <con> <giá>  OR quick-sell: ^nongtrai ban <con>
  if (["ban", "sell"].includes(sub)) {
    const buyerUid = String(ctx.message.data.mentions?.[0]?.uid || "");
    const nonMentionArgs = ctx.args.slice(1).filter((t) => !t.startsWith("@"));
    // Find animal key among remaining args
    const animalKey = nonMentionArgs.find((t) => ANIMALS[t.toLowerCase()])?.toLowerCase();
    if (!animalKey) {
      return ctx.fail(`Dùng:\n• Bán cho người chơi khác: ${p}nongtrai ban @tag <ga|vit|tho|heo|cuu|bo> <giá>\n• Bán nhanh cho shop: ${p}nongtrai ban <ga|vit|tho|heo|cuu|bo>`);
    }
    const idx = farm.animals.findIndex((a) => a.key === animalKey);
    if (idx === -1) return ctx.fail(`Chuồng của bạn không có ${ANIMALS[animalKey].name} để bán!`);

    if (!buyerUid) {
      // Quick-sell 1 animal to system
      const item = farm.animals[idx];
      const info = ANIMALS[animalKey];
      const isReady = item.readyAt <= Date.now();
      const refund = isReady ? info.sell : Math.round(info.cost * 0.8);
      farm.animals.splice(idx, 1);
      await saveGameField(ctx.uid, "farm_json", farm);
      const next = await changeCoins(ctx.uid, refund, { name: ctx.name });
      const caption = `💰 Đã bán nhanh 1 ${info.name} ${isReady ? "(đã trưởng thành)" : "(đang lớn)"} thu về +${fmtCoins(refund)}!\n• Số dư: ${fmtCoins(next.coins)}`;
      return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: next.coins, subtitle: `Bán 1 ${info.name} +${fmtCoins(refund)}` }), caption);
    }

    if (buyerUid === ctx.uid) return ctx.fail("Không thể tự bán vật nuôi cho chính mình!");
    const buyer = await getPlayer(buyerUid);
    if (!buyer) return ctx.fail(`Người được tag chưa đăng ký tài khoản game (${p}dangky).`);

    const priceArg = nonMentionArgs.find((t) => t.toLowerCase() !== animalKey && parseMoneyAmount(t, 100));
    const price = parseMoneyAmount(priceArg, 100);
    if (!price) return ctx.fail(`Hãy nhập giá bán hợp lệ (>= 1 trăm VNĐ). Ví dụ: ${p}nongtrai ban @ten ${animalKey} 10k`);

    const tid = String(ctx.message.threadId);
    const offerKey = `${tid}:${buyerUid}`;
    farmTradeOffers.set(offerKey, {
      sellerUid: ctx.uid,
      sellerName: ctx.name || "Người bán",
      buyerUid,
      animalKey,
      price,
      ts: Date.now(),
    });
    const info = ANIMALS[animalKey];
    const isReady = farm.animals[idx].readyAt <= Date.now();
    return ctx.ok([
      `🤝 ĐỀ NGHỊ MUA BÁN VẬT NUÔI NÔNG TRẠI`,
      `• Người bán: ${ctx.name} → Người mua: ${buyer.name || buyerUid}`,
      `• Vật nuôi: 1 ${info.name} ${isReady ? "(✅ Đã lớn, thu hoạch ngay!)" : "(⏳ Đang lớn)"}`,
      `• Giá đề nghị: ${fmtCoins(price)}`,
      `👉 Người mua gõ ${p}nongtrai dongy để xác nhận mua, hoặc ${p}nongtrai tuchoi để hủy (hiệu lực 5 phút).`,
    ].join("\n"));
  }

  if (["dongy", "accept", "muaok"].includes(sub)) {
    const tid = String(ctx.message.threadId);
    const offerKey = `${tid}:${ctx.uid}`;
    const offer = farmTradeOffers.get(offerKey);
    if (!offer || Date.now() - offer.ts > FARM_TRADE_TTL_MS) {
      farmTradeOffers.delete(offerKey);
      return ctx.fail("Bạn không có lời mời mua vật nuôi nào đang chờ (hoặc đã hết hạn 5 phút).");
    }
    if (farm.animals.length >= farm.barnPlots) {
      return ctx.fail(`Chuồng của bạn đã đầy (${farm.animals.length}/${farm.barnPlots})! Hãy gõ ${p}nongtrai morong trước.`);
    }
    if (player.coins < offer.price) {
      return ctx.fail(`Bạn không đủ tiền VNĐ để mua (cần ${fmtCoins(offer.price)}, hiện có ${fmtCoins(player.coins)}).`);
    }
    const seller = await getPlayer(offer.sellerUid);
    const sellerFarm = normalizeFarm(seller?.farm);
    const sIdx = sellerFarm.animals.findIndex((a) => a.key === offer.animalKey);
    if (sIdx === -1) {
      farmTradeOffers.delete(offerKey);
      return ctx.fail("Người bán không còn vật nuôi này trong chuồng nữa!");
    }
    const [movedAnimal] = sellerFarm.animals.splice(sIdx, 1);
    farm.animals.push(movedAnimal);
    await saveGameField(offer.sellerUid, "farm_json", sellerFarm);
    await saveGameField(ctx.uid, "farm_json", farm);
    const buyerNext = await changeCoins(ctx.uid, -offer.price, { name: ctx.name });
    await changeCoins(offer.sellerUid, offer.price, { name: offer.sellerName });
    farmTradeOffers.delete(offerKey);
    const info = ANIMALS[offer.animalKey];
    const caption = `🎉 GIAO DỊCH THÀNH CÔNG!\n• ${ctx.name} đã mua 1 ${info.name} từ ${offer.sellerName} với giá ${fmtCoins(offer.price)}!\n• Số dư của bạn: ${fmtCoins(buyerNext.coins)}`;
    return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: buyerNext.coins, subtitle: `Vừa mua 1 ${info.name} từ ${offer.sellerName}!` }), caption);
  }

  if (["tuchoi", "decline", "huy"].includes(sub)) {
    const tid = String(ctx.message.threadId);
    const offerKey = `${tid}:${ctx.uid}`;
    if (!farmTradeOffers.delete(offerKey)) return ctx.fail("Không có đề nghị mua bán nào để từ chối.");
    return ctx.ok("❌ Đã từ chối đề nghị mua vật nuôi.");
  }

  if (["morong", "upgrade"].includes(sub)) {
    const MAX_SLOTS = 24;
    const mode = (ctx.args[1] || "").toLowerCase();
    const isChuong = ["chuong", "vatnuoi", "barn"].includes(mode);
    const isDat = ["dat", "ruong", "plot"].includes(mode);
    const targetArg = isChuong || isDat ? parseInt(ctx.args[2], 10) : parseInt(ctx.args[1], 10);

    if (isChuong) {
      const target = Math.min(MAX_SLOTS, Number.isFinite(targetArg) && targetArg > farm.barnPlots ? targetArg : farm.barnPlots + 1);
      if (farm.barnPlots >= MAX_SLOTS || target <= farm.barnPlots) {
        return ctx.fail(`Chuồng đã có ${farm.barnPlots}/${MAX_SLOTS} chỗ! Nhập số lớn hơn (vd: ${p}nongtrai morong chuong ${Math.min(MAX_SLOTS, farm.barnPlots + 4)}).`);
      }
      let totalCost = 0;
      for (let k = farm.barnPlots; k < target; k++) totalCost += k * 10000;
      if (player.coins < totalCost) return ctx.fail(`Cần ${fmtCoins(totalCost)} để mở rộng chuồng từ ${farm.barnPlots} → ${target} chỗ (hiện có ${fmtCoins(player.coins)}).`);
      const next = await changeCoins(ctx.uid, -totalCost, { name: ctx.name });
      farm.barnPlots = target;
      await saveGameField(ctx.uid, "farm_json", farm);
      const caption = `🏠 Đã mở rộng chuồng nuôi lên ${farm.barnPlots} chỗ (-${fmtCoins(totalCost)})!`;
      return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: next.coins, level: next.level, subtitle: `Mở rộng chuồng → ${farm.barnPlots} chỗ!` }), caption);
    }

    if (isDat) {
      const target = Math.min(MAX_SLOTS, Number.isFinite(targetArg) && targetArg > farm.plots ? targetArg : farm.plots + 1);
      if (farm.plots >= MAX_SLOTS || target <= farm.plots) {
        return ctx.fail(`Đất trồng đã có ${farm.plots}/${MAX_SLOTS} ô! Nhập số lớn hơn (vd: ${p}nongtrai morong dat ${Math.min(MAX_SLOTS, farm.plots + 4)}).`);
      }
      let totalCost = 0;
      for (let k = farm.plots; k < target; k++) totalCost += k * 10000;
      if (player.coins < totalCost) return ctx.fail(`Cần ${fmtCoins(totalCost)} để mở rộng đất từ ${farm.plots} → ${target} ô (hiện có ${fmtCoins(player.coins)}).`);
      const next = await changeCoins(ctx.uid, -totalCost, { name: ctx.name });
      farm.plots = target;
      await saveGameField(ctx.uid, "farm_json", farm);
      const caption = `🚜 Đã mở rộng đất trồng lên ${farm.plots} ô (-${fmtCoins(totalCost)})!`;
      return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: next.coins, level: next.level, subtitle: `Mở rộng đất → ${farm.plots} ô!` }), caption);
    }

    const target = Math.min(MAX_SLOTS, Number.isFinite(targetArg) && targetArg > farm.plots ? targetArg : farm.plots + 1);
    if (farm.plots >= MAX_SLOTS && farm.barnPlots >= MAX_SLOTS) return ctx.fail(`Nông trại đã đạt tối đa ${MAX_SLOTS} ô đất & ${MAX_SLOTS} chuồng!`);
    let totalCost = 0;
    for (let k = farm.plots; k < target; k++) totalCost += k * 15000;
    if (totalCost <= 0) totalCost = farm.plots * 15000;
    if (player.coins < totalCost) return ctx.fail(`Cần ${fmtCoins(totalCost)} để mở rộng lên ${target} ô đất & chuồng.`);
    const next = await changeCoins(ctx.uid, -totalCost, { name: ctx.name });
    farm.plots = Math.max(farm.plots, target);
    farm.barnPlots = Math.max(farm.barnPlots, target);
    await saveGameField(ctx.uid, "farm_json", farm);
    const caption = `🚜 Đã mở rộng nông trại lên ${farm.plots} ô đất & ${farm.barnPlots} chuồng (-${fmtCoins(totalCost)})!`;
    return sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: next.coins, level: next.level, subtitle: `Mở rộng → ${farm.plots} đất • ${farm.barnPlots} chuồng!` }), caption);
  }

  const caption = `🏡 NÔNG TRẠI ${ctx.name} (🌱 ${farm.slots.length}/${farm.plots} đất • 🐾 ${farm.animals.length}/${farm.barnPlots} chuồng)\n• ${p}nongtrai shop | trong | nuoi | tuoi | choan | thuhoach | morong chuong <số>`;
  await sendGameCanvas(ctx, () => renderFarmCard({ userName: ctx.name || "Bạn", farm, crops: CROPS, animals: ANIMALS, balance: player.coins, level: player.level }), caption);
}

// =====================================================================
// =====================================================================
// 14. CÂU CÁ ĐẠI DƯƠNG — CẦN, CƯỚC, MỒI, BỂ CÁ & MUA BÁN P2P
// =====================================================================
const FISH_POOL = [
  { name: "Giày cũ", val: 50, rarity: "Rác", w: 8, minKg: 0.3, maxKg: 0.8 },
  { name: "Cá rô đồng", val: 900, rarity: "Thường", w: 28, minKg: 0.4, maxKg: 1.8 },
  { name: "Cá lóc bông", val: 1600, rarity: "Thường", w: 20, minKg: 1.0, maxKg: 4.0 },
  { name: "Cá chép vàng", val: 2800, rarity: "Khá", w: 16, minKg: 1.5, maxKg: 6.0 },
  { name: "Mực ống khổng lồ", val: 4800, rarity: "Hiếm", w: 10, minKg: 4.0, maxKg: 14.0 },
  { name: "Tôm hùm Alaska", val: 7200, rarity: "Hiếm", w: 7, minKg: 2.5, maxKg: 10.0 },
  { name: "Cá ngừ đại dương", val: 14000, rarity: "Sử thi", w: 5, minKg: 18.0, maxKg: 70.0 },
  { name: "Cá mập trắng", val: 28000, rarity: "Sử thi", w: 3, minKg: 90.0, maxKg: 280.0 },
  { name: "Cá voi xanh", val: 55000, rarity: "Huyền thoại", w: 1.8, minKg: 420.0, maxKg: 1200.0 },
  { name: "Thủy Long Cổ Đại", val: 120000, rarity: "Thần thoại", w: 0.9, minKg: 850.0, maxKg: 2600.0 },
];

const FISHING_RODS = {
  tre: { name: "Cần Tre Cổ Điển", cost: 5000, maxKg: 15, rareBonus: 0, tier: 1 },
  carbon: { name: "Cần Carbon Pro 7ft", cost: 25000, maxKg: 85, rareBonus: 0.2, tier: 2 },
  biensau: { name: "Cần Biển Sâu VIP", cost: 120000, maxKg: 450, rareBonus: 0.45, tier: 3 },
  huyenthoai: { name: "Cần Long Vương 24K", cost: 500000, maxKg: 3000, rareBonus: 0.85, tier: 4 },
};

const FISHING_LINES = {
  cuoc1: { name: "Cước Nilon 15kg", cost: 3000, maxKg: 15, qty: 2 },
  cuoc2: { name: "Cước PE Siêu Bền 100kg", cost: 15000, maxKg: 100, qty: 2 },
  cuoc3: { name: "Cước Thép Carbon 500kg", cost: 60000, maxKg: 500, qty: 2 },
  cuoc4: { name: "Cước Rồng Thần 3000kg", cost: 220000, maxKg: 3000, qty: 2 },
};

const FISHING_BAITS = {
  giun: { name: "Mồi Giun Đất", cost: 100, qty: 1, rareBoost: 0, missRate: 0.22 },
  tom: { name: "Mồi Tôm Sống", cost: 700, qty: 1, rareBoost: 0.45, missRate: 0.15 },
  thuonghang: { name: "Mồi Thượng Hạng", cost: 4000, qty: 1, rareBoost: 1.15, missRate: 0.08 },
};

// Pending P2P fish aquarium trade offers: `${threadId}:${buyerUid}` -> { sellerUid, sellerName, buyerUid, fishIdx, fishName, price, ts }
const fishTradeOffers = new Map();
const FISH_TRADE_TTL_MS = 5 * 60_000;

function normalizeFish(raw) {
  const f = raw && typeof raw === "object" ? { ...raw } : {};
  if (!Number.isFinite(f.rodLevel) || f.rodLevel < 1) f.rodLevel = 1;
  if (!f.rodKey || !FISHING_RODS[f.rodKey]) f.rodKey = "tre";
  if (!Number.isFinite(f.rodDurability)) f.rodDurability = 100;
  if (!f.lineKey || !FISHING_LINES[f.lineKey]) f.lineKey = "cuoc1";
  if (!Number.isFinite(f.lineLeft)) f.lineLeft = 2;
  if (!f.baitKey || !FISHING_BAITS[f.baitKey]) f.baitKey = "giun";
  if (!Number.isFinite(f.baitQty)) f.baitQty = 10;
  if (!Array.isArray(f.bag)) f.bag = [];
  if (!Array.isArray(f.tank)) f.tank = [];
  if (!Number.isFinite(f.tankSize) || f.tankSize < 6) f.tankSize = 6;
  if (!Number.isFinite(f.lastCast)) f.lastCast = 0;
  if (!Number.isFinite(f.lastFeed)) f.lastFeed = 0;
  return f;
}

/** !cauca [shop | mua <mã> | sua | tui | be | tha <stt> | choan | morong | ban [@tag <stt> <giá> | be <stt>] | dongy | tuchoi | nangcap] */
export async function fishingCommand(ctx) {
  const p = ctx.prefix;
  const player = await requireRegisteredPlayer(ctx.uid, ctx.name, p, "Câu Cá Đại Dương");
  const fish = normalizeFish(player.fish);
  const rod = FISHING_RODS[fish.rodKey];
  const line = FISHING_LINES[fish.lineKey];
  const bait = FISHING_BAITS[fish.baitKey];
  const sub = (ctx.args[0] || "").toLowerCase();

  // 1. SHOP ĐỒ CÂU (rút gọn caption)
  if (["shop", "cua", "cuahang"].includes(sub)) {
    const caption = `🎣 CỬA HÀNG ĐỒ CÂU • Mua: ${p}cauca mua <mã> [sl] (vd: ${p}cauca mua thuonghang 50) | Sửa cần: ${p}cauca sua`;
    return sendGameCanvas(
      ctx,
      () => renderFishingShopCard({ userName: ctx.name || "Cần Thủ", rods: FISHING_RODS, lines: FISHING_LINES, baits: FISHING_BAITS, fish, balance: player.coins, prefix: p }),
      caption,
    );
  }

  // 2. MUA CẦN / CƯỚC / MỒI (CÓ SỐ LƯỢNG CHÍNH XÁC CHO MỒI & CƯỚC!)
  if (["mua", "buy"].includes(sub)) {
    const code = (ctx.args[1] || "").toLowerCase();
    const qtyArg = Math.max(1, Math.min(500, parseInt(ctx.args[2], 10) || (FISHING_BAITS[code] ? 10 : 1)));
    if (FISHING_RODS[code]) {
      const item = FISHING_RODS[code];
      if (player.coins < item.cost) return ctx.fail(`Không đủ VNĐ (cần ${fmtCoins(item.cost)}, có ${fmtCoins(player.coins)}).`);
      const next = await changeCoins(ctx.uid, -item.cost, { name: ctx.name });
      fish.rodKey = code;
      fish.rodDurability = 100;
      await saveGameField(ctx.uid, "fish_json", fish);
      return ctx.ok(`🎣 Đã mua **${item.name}** (-${fmtCoins(item.cost)}) • Tải ${item.maxKg}kg • Số dư: ${fmtCoins(next.coins)}`);
    }
    if (FISHING_LINES[code]) {
      const item = FISHING_LINES[code];
      const rolls = Math.max(1, Math.min(100, parseInt(ctx.args[2], 10) || 1));
      const totalCost = item.cost * rolls;
      if (player.coins < totalCost) return ctx.fail(`Không đủ VNĐ (cần ${fmtCoins(totalCost)}, có ${fmtCoins(player.coins)}).`);
      const next = await changeCoins(ctx.uid, -totalCost, { name: ctx.name });
      const prevLeft = fish.lineKey === code ? fish.lineLeft : 0;
      fish.lineKey = code;
      fish.lineLeft = prevLeft + item.qty * rolls;
      await saveGameField(ctx.uid, "fish_json", fish);
      return ctx.ok(`🧵 Đã mua ${item.qty * rolls} cuộn **${item.name}** (-${fmtCoins(totalCost)}) • Tổng: ${fish.lineLeft} cuộn • Dư: ${fmtCoins(next.coins)}`);
    }
    if (FISHING_BAITS[code]) {
      const item = FISHING_BAITS[code];
      const totalCost = item.cost * qtyArg;
      if (player.coins < totalCost) return ctx.fail(`Không đủ VNĐ (cần ${fmtCoins(totalCost)} cho ${qtyArg} ${item.name}, có ${fmtCoins(player.coins)}).`);
      const next = await changeCoins(ctx.uid, -totalCost, { name: ctx.name });
      if (fish.baitKey !== code) fish.baitQty = 0;
      fish.baitKey = code;
      fish.baitQty += qtyArg;
      await saveGameField(ctx.uid, "fish_json", fish);
      return ctx.ok(`🪱 Đã mua **${qtyArg} ${item.name}** (-${fmtCoins(totalCost)}) • Hiện có: ${fish.baitQty} mồi (câu được ${fish.baitQty} lần) • Dư: ${fmtCoins(next.coins)}`);
    }
    return ctx.fail(`Không có mã "${code}". Gõ ${p}cauca shop để xem mã!`);
  }

  // 3. SỬA CẦN CÂU
  if (["sua", "repair"].includes(sub)) {
    if (fish.rodDurability >= 100) return ctx.fail(`${rod.name} vẫn đang nguyên vẹn 100%!`);
    const cost = Math.max(2000, Math.round(rod.cost * 0.3));
    if (player.coins < cost) return ctx.fail(`Cần ${fmtCoins(cost)} để sửa ${rod.name}.`);
    const next = await changeCoins(ctx.uid, -cost, { name: ctx.name });
    fish.rodDurability = 100;
    await saveGameField(ctx.uid, "fish_json", fish);
    return ctx.ok(`🔧 Đã sửa **${rod.name}** về 100% độ bền (-${fmtCoins(cost)})!\n• Số dư: ${fmtCoins(next.coins)}`);
  }

  // 4. TÚI CÁ & TRANG BỊ
  if (["tui", "bag"].includes(sub)) {
    const total = fish.bag.reduce((s, f) => s + f.val, 0);
    const list = fish.bag.slice(0, 15).map((f, i) => `  ${i + 1}. ${f.name} [${f.rarity || "Thường"}] (${f.kg} kg) — ${fmtCoins(f.val)}`);
    return ctx.ok([
      `🎒 TÚI CÁ & TRANG BỊ CỦA ${ctx.name}`,
      `• Cần: ${rod.name} (Lv.${fish.rodLevel} • Bền ${fish.rodDurability}% • Tải ${rod.maxKg}kg)`,
      `• Dây: ${line.name} (Còn ${fish.lineLeft} cuộn • Tải ${line.maxKg}kg)`,
      `• Mồi: ${bait.name} (Còn ${fish.baitQty})`,
      `• Túi cá (${fish.bag.length} con — Tổng ${fmtCoins(total)}):`,
      ...(list.length ? list : ["  (Túi đang trống)"]),
      `\n👉 Thả vào bể nuôi: ${p}cauca tha <stt> | Bán toàn bộ túi: ${p}cauca ban | Xem bể cá: ${p}cauca be`,
    ].join("\n"));
  }

  // 5. BỂ CÁ RIÊNG (caption gọn)
  if (["be", "beca", "tank", "aquarium"].includes(sub)) {
    const tankTotal = fish.tank.reduce((s, f) => s + f.val, 0);
    const caption = `🐠 BỂ CÁ ${ctx.name} (${fish.tank.length}/${fish.tankSize} con • ${fmtCoins(tankTotal)})\n• ${p}cauca choan | tha <stt> | banbe <stt|all> | ban @tag <stt> <giá> | morong <số>`;
    return sendGameCanvas(
      ctx,
      () => renderAquariumCard({ userName: ctx.name || "Cần Thủ", fish, balance: player.coins, prefix: p }),
      caption,
    );
  }

  // 6. THẢ CÁ TỪ TÚI VÀO BỂ NUÔI
  if (["tha", "nuoi", "put"].includes(sub)) {
    if (!fish.bag.length) return ctx.fail("Túi cá đang trống! Hãy đi câu trước.");
    if (fish.tank.length >= fish.tankSize) return ctx.fail(`Bể cá đã đầy (${fish.tank.length}/${fish.tankSize})! Gõ ${p}cauca morong hoặc ${p}cauca ban.`);
    const idx = (parseInt(ctx.args[1], 10) || 1) - 1;
    if (idx < 0 || idx >= fish.bag.length) return ctx.fail(`Số thứ tự không hợp lệ (1 - ${fish.bag.length}). Gõ ${p}cauca tui để xem.`);
    const [picked] = fish.bag.splice(idx, 1);
    if (picked.rarity === "Rác") return ctx.fail("Không thể thả rác vào bể cá!");
    fish.tank.push({ ...picked, addedAt: Date.now(), feeds: 0 });
    await saveGameField(ctx.uid, "fish_json", fish);
    const caption = `🐠 Đã thả **${picked.name}** (${picked.kg} kg) vào bể cá riêng!\n• Bể hiện có: ${fish.tank.length}/${fish.tankSize} con. Gõ ${p}cauca choan để nuôi cá lớn & tăng giá bán!`;
    return sendGameCanvas(ctx, () => renderAquariumCard({ userName: ctx.name || "Cần Thủ", fish, balance: player.coins, prefix: p }), caption);
  }

  // 7. CHO CÁ TRONG BỂ ĂN (TĂNG CÂN & GIÁ TRỊ)
  if (["choan", "feed"].includes(sub)) {
    if (!fish.tank.length) return ctx.fail("Bể cá đang trống! Gõ ^cauca tha <stt> để thả cá vào nuôi.");
    const cdFeed = 30 * 60_000 - (Date.now() - (fish.lastFeed || 0));
    if (cdFeed > 0) return ctx.fail(`Cá vừa ăn no! Đợi ${Math.ceil(cdFeed / 60_000)} phút nữa để cho ăn tiếp.`);
    if (player.coins < 3000) return ctx.fail("Cần 3 nghìn VNĐ để mua thức ăn cho cá.");
    const next = await changeCoins(ctx.uid, -3000, { name: ctx.name });
    for (const f of fish.tank) {
      f.kg = Number((f.kg * 1.15).toFixed(2));
      f.val = Math.round(f.val * 1.2);
      f.feeds = (f.feeds || 0) + 1;
    }
    fish.lastFeed = Date.now();
    await saveGameField(ctx.uid, "fish_json", fish);
    const caption = `🍤 Đã cho ${fish.tank.length} con cá trong bể ăn (-3 nghìn VNĐ)!\n• Toàn bộ cá tăng +15% cân nặng & +20% giá trị!`;
    return sendGameCanvas(ctx, () => renderAquariumCard({ userName: ctx.name || "Cần Thủ", fish, balance: next.coins, prefix: p }), caption);
  }

  // 8. MỞ RỘNG BỂ CÁ (hỗ trợ chọn số chỗ: ^cauca morong 12 hoặc ^cauca morong be 12)
  if (["morong", "expand", "morongbe"].includes(sub)) {
    const MAX_TANK = 24;
    const rawNum = ["be", "beca", "tank"].includes((ctx.args[1] || "").toLowerCase()) ? ctx.args[2] : ctx.args[1];
    const parsed = parseInt(rawNum, 10);
    const target = Math.min(MAX_TANK, Number.isFinite(parsed) && parsed > fish.tankSize ? parsed : fish.tankSize + 2);
    if (fish.tankSize >= MAX_TANK || target <= fish.tankSize) {
      return ctx.fail(`Bể cá đã có ${fish.tankSize}/${MAX_TANK} chỗ! Nhập số lớn hơn (vd: ${p}cauca morong ${Math.min(MAX_TANK, fish.tankSize + 4)}).`);
    }
    let totalCost = 0;
    for (let k = fish.tankSize; k < target; k++) totalCost += k * 6000;
    if (player.coins < totalCost) return ctx.fail(`Cần ${fmtCoins(totalCost)} để mở rộng bể ${fish.tankSize} → ${target} chỗ (có ${fmtCoins(player.coins)}).`);
    const next = await changeCoins(ctx.uid, -totalCost, { name: ctx.name });
    fish.tankSize = target;
    await saveGameField(ctx.uid, "fish_json", fish);
    const caption = `🐠 Đã mở rộng bể cá lên **${fish.tankSize} chỗ** (-${fmtCoins(totalCost)}) • Dư: ${fmtCoins(next.coins)}`;
    return sendGameCanvas(ctx, () => renderAquariumCard({ userName: ctx.name || "Cần Thủ", fish, balance: next.coins, prefix: p }), caption);
  }

  // 8b. BÁN CÁ TRONG BỂ TRỰC TIẾP (^cauca banbe <stt | all>)
  if (["banbe", "banca", "sellbe"].includes(sub)) {
    if (!fish.tank.length) return ctx.fail("Bể cá đang trống!");
    const arg = (ctx.args[1] || "all").toLowerCase();
    if (["all", "het", "tat"].includes(arg)) {
      const total = fish.tank.reduce((s, f) => s + Number(f.val || 0), 0);
      const count = fish.tank.length;
      fish.tank = [];
      await saveGameField(ctx.uid, "fish_json", fish);
      const next = await changeCoins(ctx.uid, total, { win: true, xp: count * 10, name: ctx.name });
      return ctx.ok(`💰 Đã bán toàn bộ ${count} con cá trong bể thu về +${fmtCoins(total)} • Dư: ${fmtCoins(next.coins)}`);
    }
    const idx = (parseInt(arg, 10) || 1) - 1;
    if (idx < 0 || idx >= fish.tank.length) return ctx.fail(`Bể cá không có vị trí #${idx + 1} (1 - ${fish.tank.length}).`);
    const [sold] = fish.tank.splice(idx, 1);
    await saveGameField(ctx.uid, "fish_json", fish);
    const next = await changeCoins(ctx.uid, sold.val, { win: true, xp: 12, name: ctx.name });
    return ctx.ok(`💰 Đã bán **${sold.name}** (${sold.kg} kg) trong bể thu về +${fmtCoins(sold.val)} • Dư: ${fmtCoins(next.coins)}`);
  }

  // 9. BÁN CÁ (P2P @tag từ bể cá | bán 1 con trong bể | bán toàn bộ túi)
  if (["ban", "sell"].includes(sub)) {
    const buyerUid = String(ctx.message.data.mentions?.[0]?.uid || "");
    if (buyerUid) {
      if (buyerUid === ctx.uid) return ctx.fail("Không thể tự bán cá cho chính mình!");
      if (!fish.tank.length) return ctx.fail(`Bể cá của bạn đang trống! Hãy thả cá vào bể (${p}cauca tha <stt>) rồi mới bán cho người khác.`);
      const buyer = await getPlayer(buyerUid);
      if (!buyer) return ctx.fail(`Người được tag chưa đăng ký tài khoản game (${p}dangky).`);
      const nonMention = ctx.args.slice(1).filter((t) => !t.startsWith("@"));
      const idx = (parseInt(nonMention[0], 10) || 1) - 1;
      const price = parseMoneyAmount(nonMention[1], 100);
      if (idx < 0 || idx >= fish.tank.length || !price) {
        return ctx.fail(`Dùng: ${p}cauca ban @tag <stt_cá_trong_bể> <giá>\nVí dụ: ${p}cauca ban @ten 1 50k`);
      }
      const targetFish = fish.tank[idx];
      const tid = String(ctx.message.threadId);
      fishTradeOffers.set(`${tid}:${buyerUid}`, {
        sellerUid: ctx.uid,
        sellerName: ctx.name || "Người bán",
        buyerUid,
        fishIdx: idx,
        fishName: targetFish.name,
        price,
        ts: Date.now(),
      });
      return ctx.ok([
        `🤝 ĐỀ NGHỊ MUA BÁN CÁ BỂ NUÔI`,
        `• Người bán: ${ctx.name} → Người mua: ${buyer.name || buyerUid}`,
        `• Cá giao dịch: #${idx + 1} **${targetFish.name}** [${targetFish.rarity || "Thường"}] (${targetFish.kg} kg)`,
        `• Giá đề nghị: ${fmtCoins(price)}`,
        `👉 Người mua gõ ${p}cauca dongy để nhận cá vào bể & thanh toán, hoặc ${p}cauca tuchoi để hủy (5 phút).`,
      ].join("\n"));
    }

    // Bán 1 con trong bể cho hệ thống: ^cauca ban be <stt>
    if (["be", "tank"].includes((ctx.args[1] || "").toLowerCase())) {
      const idx = (parseInt(ctx.args[2], 10) || 1) - 1;
      if (idx < 0 || idx >= fish.tank.length) return ctx.fail(`Bể cá không có vị trí #${idx + 1}.`);
      const [sold] = fish.tank.splice(idx, 1);
      await saveGameField(ctx.uid, "fish_json", fish);
      const next = await changeCoins(ctx.uid, sold.val, { win: true, xp: 12, name: ctx.name });
      return ctx.ok(`💰 Đã bán **${sold.name}** (${sold.kg} kg) từ bể cá thu về +${fmtCoins(sold.val)}!\n• Số dư: ${fmtCoins(next.coins)}`);
    }

    // Bán toàn bộ túi cá
    if (!fish.bag.length) return ctx.fail("Túi cá đang trống!");
    const total = fish.bag.reduce((s, f) => s + f.val, 0);
    const count = fish.bag.length;
    fish.bag = [];
    await saveGameField(ctx.uid, "fish_json", fish);
    const next = await changeCoins(ctx.uid, total, { win: true, xp: count * 6, name: ctx.name });
    return ctx.ok(`💰 Đã bán ${count} con cá trong túi thu về +${fmtCoins(total)}!\n• Số dư: ${fmtCoins(next.coins)}`);
  }

  // 10. ĐỒNG Ý / TỪ CHỐI GIAO DỊCH CÁ P2P
  if (["dongy", "accept"].includes(sub)) {
    const tid = String(ctx.message.threadId);
    const key = `${tid}:${ctx.uid}`;
    const offer = fishTradeOffers.get(key);
    if (!offer || Date.now() - offer.ts > FISH_TRADE_TTL_MS) {
      fishTradeOffers.delete(key);
      return ctx.fail("Bạn không có đề nghị mua cá nào đang chờ (hoặc đã hết hạn 5 phút).");
    }
    if (fish.tank.length >= fish.tankSize) return ctx.fail(`Bể cá của bạn đã đầy (${fish.tank.length}/${fish.tankSize})! Gõ ${p}cauca morong trước.`);
    if (player.coins < offer.price) return ctx.fail(`Bạn không đủ tiền VNĐ (cần ${fmtCoins(offer.price)}, hiện có ${fmtCoins(player.coins)}).`);
    const seller = await getPlayer(offer.sellerUid);
    const sellerFish = normalizeFish(seller?.fish);
    const sIdx = sellerFish.tank.findIndex((f, i) => i === offer.fishIdx && f.name === offer.fishName);
    const realIdx = sIdx >= 0 ? sIdx : sellerFish.tank.findIndex((f) => f.name === offer.fishName);
    if (realIdx === -1) {
      fishTradeOffers.delete(key);
      return ctx.fail("Người bán không còn con cá này trong bể nữa!");
    }
    const [moved] = sellerFish.tank.splice(realIdx, 1);
    fish.tank.push(moved);
    await saveGameField(offer.sellerUid, "fish_json", sellerFish);
    await saveGameField(ctx.uid, "fish_json", fish);
    const buyerNext = await changeCoins(ctx.uid, -offer.price, { name: ctx.name });
    await changeCoins(offer.sellerUid, offer.price, { name: offer.sellerName });
    fishTradeOffers.delete(key);
    const caption = `🎉 GIAO DỊCH CÁ THÀNH CÔNG!\n• ${ctx.name} đã mua **${moved.name}** (${moved.kg} kg) từ ${offer.sellerName} với giá ${fmtCoins(offer.price)}!\n• Cá đã được thả vào bể riêng của bạn.`;
    return sendGameCanvas(ctx, () => renderAquariumCard({ userName: ctx.name || "Cần Thủ", fish, balance: buyerNext.coins, prefix: p }), caption);
  }
  if (["tuchoi", "decline", "huy"].includes(sub)) {
    const key = `${ctx.message.threadId}:${ctx.uid}`;
    if (!fishTradeOffers.delete(key)) return ctx.fail("Không có đề nghị mua cá nào để từ chối.");
    return ctx.ok("❌ Đã từ chối đề nghị mua cá.");
  }

  // 11. NÂNG CẤP CẤP CẦN CÂU
  if (["nangcap", "upgrade"].includes(sub)) {
    const cost = fish.rodLevel * 20000;
    if (player.coins < cost) return ctx.fail(`Cần ${fmtCoins(cost)} để nâng kỹ năng cần lên cấp ${fish.rodLevel + 1}.`);
    await changeCoins(ctx.uid, -cost, { name: ctx.name });
    fish.rodLevel += 1;
    await saveGameField(ctx.uid, "fish_json", fish);
    return ctx.ok(`🎣 Đã nâng cấp kỹ năng cần lên cấp ${fish.rodLevel} (+25% giá trị cá & tăng độ chính xác)!`);
  }

  // 12. THẢ CÂU CHÍNH (CÓ GIỰT HỤT MẤT MỒI, ĐỨT DÂY CƯỚC, GÃY CẦN KHI GẶP CÁ KHỦNG!)
  const cd = 8_000 - (Date.now() - (fish.lastCast || 0));
  if (cd > 0) return ctx.fail(`Đợi ${Math.ceil(cd / 1000)} giây nữa để thả câu tiếp nhé!`);
  if (fish.rodDurability <= 0) {
    return ctx.fail(`💥 **${rod.name}** của bạn đã bị GÃY! Gõ ${p}cauca sua để sửa cần hoặc ${p}cauca shop mua cần mới.`);
  }
  if (fish.lineLeft <= 0) {
    return ctx.fail(`🧵 Bạn đã hết dây cước (**${line.name}** bị đứt hết)! Gõ ${p}cauca shop hoặc ${p}cauca mua cuoc1 để mua dây cước mới.`);
  }
  if (fish.baitQty <= 0) {
    return ctx.fail(`🪱 Bạn đã hết mồi câu! Gõ ${p}cauca shop hoặc ${p}cauca mua giun để mua thêm mồi.`);
  }

  // Consume 1 bait & set cooldown
  fish.baitQty -= 1;
  fish.lastCast = Date.now();

  // Check miss (giựt hụt -> mất mồi!)
  const missChance = Math.max(0.05, bait.missRate - (fish.rodLevel - 1) * 0.01);
  if (Math.random() < missChance) {
    await saveGameField(ctx.uid, "fish_json", fish);
    const bagValue = fish.bag.reduce((s, f) => s + f.val, 0);
    const caption = `💨 GIỰT HỤT RỒI! Cá đã rỉa mất 1 ${bait.name} và bơi đi mất!\n• Mồi còn lại: ${fish.baitQty} | Cần: ${rod.name} (${fish.rodDurability}%) | Cước: ${line.name} (${fish.lineLeft} cuộn)`;
    return sendGameCanvas(
      ctx,
      () => renderFishingCard({
        userName: ctx.name || "Cần Thủ",
        caughtName: "GIỰT HỤT — MẤT MỒI!",
        rarity: "Hụt",
        weightKg: 0,
        value: 0,
        rodLevel: fish.rodLevel,
        bagCount: fish.bag.length,
        bagValue,
        outcome: "miss",
        gearNote: `${rod.name} (${fish.rodDurability}%) • ${line.name} (${fish.lineLeft}) • Mồi: ${fish.baitQty}`,
      }),
      caption,
    );
  }

  // Roll fish with bait & rod rarity boost
  const boost = 1 + bait.rareBoost + rod.rareBonus;
  const weighted = FISH_POOL.map((f, idx) => ({
    ...f,
    effW: idx >= 4 ? f.w * boost : f.w,
  }));
  const totalW = weighted.reduce((s, f) => s + f.effW, 0);
  let r = Math.random() * totalW;
  let caught = weighted[0];
  for (const f of weighted) { r -= f.effW; if (r <= 0) { caught = f; break; } }
  const weightKg = caught.minKg + Math.random() * (caught.maxKg - caught.minKg);

  // Check LINE BREAK if monster fish exceeds line maxKg!
  if (weightKg > line.maxKg) {
    const overload = weightKg / Math.max(1, line.maxKg);
    const breakProb = Math.min(0.92, 0.45 + (overload - 1) * 0.25);
    if (Math.random() < breakProb) {
      fish.lineLeft = Math.max(0, fish.lineLeft - 1);
      fish.rodDurability = Math.max(0, fish.rodDurability - 12);
      await saveGameField(ctx.uid, "fish_json", fish);
      const bagValue = fish.bag.reduce((s, f) => s + f.val, 0);
      const caption = `⚡ ĐỨT DÂY CƯỚC!! Bạn vừa câu dính **${caught.name}** (${weightKg.toFixed(1)} kg) vượt quá sức chịu tải ${line.maxKg}kg của **${line.name}**!\n• Mất cá & đứt 1 cuộn cước (còn ${fish.lineLeft} cuộn). Hãy nâng cấp dây cước tại ${p}cauca shop!`;
      return sendGameCanvas(
        ctx,
        () => renderFishingCard({
          userName: ctx.name || "Cần Thủ",
          caughtName: `ĐỨT DÂY! (${caught.name} ${weightKg.toFixed(1)}kg)`,
          rarity: caught.rarity,
          weightKg,
          value: 0,
          rodLevel: fish.rodLevel,
          bagCount: fish.bag.length,
          bagValue,
          outcome: "line_break",
          gearNote: `${rod.name} (${fish.rodDurability}%) • ${line.name} (còn ${fish.lineLeft}) • Mồi: ${fish.baitQty}`,
        }),
        caption,
      );
    }
  }

  // Check ROD BREAK if monster fish exceeds rod maxKg!
  if (weightKg > rod.maxKg * 1.15) {
    const dmg = Math.min(100, Math.round(35 + (weightKg / Math.max(1, rod.maxKg)) * 18));
    fish.rodDurability = Math.max(0, fish.rodDurability - dmg);
    if (fish.rodDurability <= 0) {
      await saveGameField(ctx.uid, "fish_json", fish);
      const bagValue = fish.bag.reduce((s, f) => s + f.val, 0);
      const caption = `💥 GÃY CẦN CÂU!! **${caught.name}** (${weightKg.toFixed(1)} kg) quá khủng so với tải ${rod.maxKg}kg của **${rod.name}**!\n• Cần đã gãy (0%) & sổng cá. Gõ ${p}cauca sua để sửa hoặc ${p}cauca shop mua cần xịn hơn!`;
      return sendGameCanvas(
        ctx,
        () => renderFishingCard({
          userName: ctx.name || "Cần Thủ",
          caughtName: `GÃY CẦN! (${caught.name} ${weightKg.toFixed(1)}kg)`,
          rarity: caught.rarity,
          weightKg,
          value: 0,
          rodLevel: fish.rodLevel,
          bagCount: fish.bag.length,
          bagValue,
          outcome: "rod_break",
          gearNote: `${rod.name} (0% GÃY!) • ${line.name} (${fish.lineLeft}) • Mồi: ${fish.baitQty}`,
        }),
        caption,
      );
    }
  } else {
    // Normal light wear on rod
    fish.rodDurability = Math.max(1, fish.rodDurability - (weightKg > 15 ? 6 : 3));
  }

  // SUCCESSFUL CATCH!
  const weightMult = 0.85 + ((weightKg - caught.minKg) / Math.max(0.1, caught.maxKg - caught.minKg)) * 0.4;
  const value = Math.round(caught.val * (1 + (fish.rodLevel - 1) * 0.25) * weightMult);
  fish.bag.push({ name: caught.name, rarity: caught.rarity, val: value, kg: Number(weightKg.toFixed(2)) });
  await saveGameField(ctx.uid, "fish_json", fish);
  const bagValue = fish.bag.reduce((s, f) => s + f.val, 0);
  const caption = `🎣 **${caught.name}** [${caught.rarity}] (${weightKg.toFixed(2)} kg) • +${fmtCoins(value)}\n• ${p}cauca tha ${fish.bag.length} (vào bể) | ${p}cauca be | ${p}cauca shop | ${p}cauca ban`;
  await sendGameCanvas(
    ctx,
    () => renderFishingCard({
      userName: ctx.name || "Cần Thủ",
      caughtName: caught.name,
      rarity: caught.rarity,
      weightKg,
      value,
      rodLevel: fish.rodLevel,
      bagCount: fish.bag.length,
      bagValue,
      outcome: "caught",
      gearNote: `${rod.name} (${fish.rodDurability}%) • ${line.name} (${fish.lineLeft}) • Mồi: ${fish.baitQty}`,
    }),
    caption,
  );
}

// =====================================================================
// 15. ZACL WARRIOR RPG [GAME BẮT BUỘC ĐĂNG KÝ !dangky]
// =====================================================================
// Anti-farm: PvP always pays out (even on loss), so throttle it per user.
const WARRIOR_PVP_COOLDOWN_MS = 60_000;
const warriorPvpAt = new Map();
setInterval(() => {
  const cutoff = Date.now() - WARRIOR_PVP_COOLDOWN_MS;
  for (const [k, v] of warriorPvpAt) if (v < cutoff) warriorPvpAt.delete(k);
}, 5 * 60_000).unref();
/** !zaclwarrior [san | boss | pvp @tag | hoi | nangcap] [BẮT BUỘC ĐĂNG KÝ] */
export async function zaclWarriorCommand(ctx) {
  const p = ctx.prefix;
  const player = await requireRegisteredPlayer(ctx.uid, ctx.name, p, "Zacl Warrior RPG");
  const w = player.warrior || { lv: 1, hp: 120, maxHp: 120, atk: 22, def: 8, exp: 0, kills: 0 };
  const sub = (ctx.args[0] || "").toLowerCase();

  if (["hoi", "heal"].includes(sub)) {
    const cost = 1000;
    if (player.coins < cost) return ctx.fail(`Cần ${fmtCoins(cost)} để hồi đầy máu.`);
    const next = await changeCoins(ctx.uid, -cost, { name: ctx.name });
    w.hp = w.maxHp;
    await saveGameField(ctx.uid, "warrior_json", w);
    const caption = `💚 Chiến binh đã hồi đầy ${w.hp}/${w.maxHp} HP (-${fmtCoins(cost)})!`;
    return sendGameCanvas(ctx, () => renderWarriorCard({ userName: ctx.name || "Chiến Binh", w, balance: next.coins }), caption);
  }
  if (["nangcap", "upgrade"].includes(sub)) {
    const cost = w.lv * 8000;
    if (player.coins < cost) return ctx.fail(`Cần ${fmtCoins(cost)} để rèn trang bị cấp ${w.lv + 1}.`);
    const next = await changeCoins(ctx.uid, -cost, { name: ctx.name });
    w.lv++; w.maxHp += 35; w.hp = w.maxHp; w.atk += 9; w.def += 4;
    await saveGameField(ctx.uid, "warrior_json", w);
    const caption = `⚔️ RÈN TRANG BỊ THÀNH CÔNG! Chiến binh lên Lv.${w.lv} (HP ${w.maxHp} | ATK ${w.atk} | DEF ${w.def})`;
    return sendGameCanvas(ctx, () => renderWarriorCard({ userName: ctx.name || "Chiến Binh", w, balance: next.coins }), caption);
  }
  if (sub === "pvp") {
    const oppUid = String(ctx.message.data.mentions?.[0]?.uid || "");
    if (!oppUid || oppUid === ctx.uid) return ctx.fail(`Dùng: ${p}zaclwarrior pvp @đối_thủ`);
    const pvpWait = WARRIOR_PVP_COOLDOWN_MS - (Date.now() - (warriorPvpAt.get(ctx.uid) || 0));
    if (pvpWait > 0) return ctx.fail(`⏳ Chiến binh đang nghỉ sau trận PvP! Quay lại sau ${Math.ceil(pvpWait / 1000)} giây.`);
    const opp = await getPlayer(oppUid);
    if (!opp) return ctx.fail(`Đối thủ chưa đăng ký tài khoản game (${p}dangky)!`);
    warriorPvpAt.set(ctx.uid, Date.now());
    const ow = opp.warrior || { lv: 1, hp: 120, maxHp: 120, atk: 22, def: 8 };
    let hp1 = w.maxHp, hp2 = ow.maxHp, pvpRounds = 0;
    while (hp1 > 0 && hp2 > 0) {
      pvpRounds++;
      hp2 -= Math.max(5, w.atk - ow.def + Math.floor(Math.random() * 12));
      if (hp2 <= 0) break;
      hp1 -= Math.max(5, ow.atk - w.def + Math.floor(Math.random() * 12));
    }
    const won = hp1 > 0;
    const reward = won ? 3000 : 500;
    const next = await changeCoins(ctx.uid, reward, { win: won, loss: !won, xp: won ? 30 : 10, name: ctx.name });
    const oppName = opp.name || oppUid;
    const lootText = `PHẦN THƯỞNG: +${Math.trunc(reward).toLocaleString("vi-VN")} VNĐ  •  Số dư: ${Math.trunc(next.coins).toLocaleString("vi-VN")} VNĐ`;
    const caption = `⚔️ ĐẤU TRƯỜNG PVP ZACL WARRIOR\n• ${ctx.name} (Lv.${w.lv}) vs ${oppName} (Lv.${ow.lv})\n• Kết quả: ${won ? `🏆 ${ctx.name} CHIẾN THẮNG!` : `💀 ${oppName} giành chiến thắng!`}\n• Nhận: +${fmtCoins(reward)} | Số dư: ${fmtCoins(next.coins)}`;
    return sendBattleVideo(
      ctx,
      {
        prefix: "warrior_pvp",
        title: "ĐẤU TRƯỜNG PVP ZACL WARRIOR",
        subtitle: `${ctx.name} (Lv.${w.lv}) vs ${oppName} (Lv.${ow.lv})`,
        leftName: ctx.name || "Chiến Binh",
        leftColor: "#38bdf8",
        leftMaxHp: w.maxHp,
        leftHpStart: w.maxHp,
        leftHpEnd: Math.max(0, hp1),
        rightName: oppName,
        rightColor: "#f43f5e",
        rightMaxHp: ow.maxHp,
        rightHpStart: ow.maxHp,
        rightHpEnd: Math.max(0, hp2),
        isBoss: false,
        won,
        lootText,
        rounds: pvpRounds,
        critHit: won,
      },
      caption,
      () => renderWarriorCard({
        userName: ctx.name || "Chiến Binh",
        w: { ...w, hp: Math.max(0, hp1) },
        balance: next.coins,
        battle: {
          mode: "ĐẤU TRƯỜNG PVP",
          won,
          enemyName: `${oppName} (Lv.${ow.lv})`,
          enemyHpLeft: Math.max(0, hp2),
          enemyMaxHp: ow.maxHp,
          summary: won ? `${ctx.name} áp đảo và hạ gục ${oppName}!` : `${oppName} ra đòn chí mạng giành chiến thắng!`,
          lootText,
        },
      }),
    );
  }
  if (["san", "hunt", "boss"].includes(sub)) {
    if (w.hp <= 10) return ctx.fail(`HP quá thấp (${w.hp}/${w.maxHp})! Gõ ${p}zaclwarrior hoi để hồi máu.`);
    const isBoss = sub === "boss";
    const mName = isBoss ? pick(["Rồng Bóng Tối", "Ma Vương Zacl", "Phượng Hoàng Lửa"]) : pick(["Slime Độc", "Sói Hoang", "Yêu Tinh Rừng", "Kỵ Sĩ Xương"]);
    const mMaxHp = (isBoss ? 150 : 55) + w.lv * (isBoss ? 38 : 16);
    let mHp = mMaxHp;
    const mAtk = (isBoss ? 24 : 11) + w.lv * (isBoss ? 5 : 3);
    const hpStart = w.hp;
    let myHp = hpStart, crits = 0, rounds = 0;
    while (mHp > 0 && myHp > 0) {
      rounds++;
      const isCrit = Math.random() < 0.25;
      if (isCrit) crits++;
      mHp -= Math.max(5, Math.round((w.atk + Math.floor(Math.random() * 10)) * (isCrit ? 1.6 : 1)));
      if (mHp <= 0) break;
      myHp -= Math.max(3, mAtk - w.def + Math.floor(Math.random() * 6));
    }
    w.hp = Math.max(1, myHp);
    if (mHp <= 0) {
      const reward = (isBoss ? 14000 : 2800) + w.lv * (isBoss ? 2200 : 500);
      w.kills++; w.exp += isBoss ? 80 : 25;
      let leveled = "";
      if (w.exp >= w.lv * 100) {
        w.exp -= w.lv * 100; w.lv++; w.maxHp += 30; w.hp = w.maxHp; w.atk += 7; w.def += 3;
        leveled = ` | LÊN CẤP Lv.${w.lv}!`;
      }
      await saveGameField(ctx.uid, "warrior_json", w);
      const next = await changeCoins(ctx.uid, reward, { win: true, xp: isBoss ? 40 : 15, name: ctx.name });
      const lootText = `THƯỞNG: +${Math.trunc(reward).toLocaleString("vi-VN")} VNĐ  •  +${isBoss ? 80 : 25} EXP`;
      const caption = `⚔️ ZACL WARRIOR — HẠ GỤC ${mName}!\n• Thưởng: +${fmtCoins(reward)} | HP còn: ${w.hp}/${w.maxHp}${leveled}\n• Số dư: ${fmtCoins(next.coins)}`;
      return sendBattleVideo(
        ctx,
        {
          prefix: isBoss ? "warrior_boss" : "warrior_hunt",
          title: isBoss ? "ĐẠI CHIẾN BOSS ZACL WARRIOR" : "SĂN QUÁI VẬT ZACL WARRIOR",
          subtitle: `${ctx.name} (Lv.${w.lv}) vs ${mName}`,
          leftName: ctx.name || "Chiến Binh",
          leftColor: "#38bdf8",
          leftMaxHp: w.maxHp,
          leftHpStart: hpStart,
          leftHpEnd: w.hp,
          rightName: mName,
          rightColor: isBoss ? "#a855f7" : "#ef4444",
          rightMaxHp: mMaxHp,
          rightHpStart: mMaxHp,
          rightHpEnd: 0,
          isBoss,
          won: true,
          lootText,
          rounds,
          critHit: crits > 0,
        },
        caption,
        () => renderWarriorCard({
          userName: ctx.name || "Chiến Binh",
          w,
          balance: next.coins,
          battle: {
            mode: isBoss ? "SĂN BOSS" : "SĂN QUÁI",
            won: true,
            enemyName: mName,
            enemyHpLeft: 0,
            enemyMaxHp: mMaxHp,
            summary: `Hạ gục sau ${rounds} hiệp (${crits} đòn chí mạng)!${leveled}`,
            lootText,
          },
        }),
      );
    }
    await saveGameField(ctx.uid, "warrior_json", w);
    const lootText = `Gõ ${p}zaclwarrior hoi để hồi máu hoặc ${p}zaclwarrior nangcap!`;
    const caption = `💀 Bạn bại trận trước ${mName}! HP còn ${w.hp}/${w.maxHp}. Gõ ${p}zaclwarrior hoi hoặc nangcap!`;
    return sendBattleVideo(
      ctx,
      {
        prefix: isBoss ? "warrior_boss" : "warrior_hunt",
        title: isBoss ? "ĐẠI CHIẾN BOSS ZACL WARRIOR" : "SĂN QUÁI VẬT ZACL WARRIOR",
        subtitle: `${ctx.name} (Lv.${w.lv}) vs ${mName}`,
        leftName: ctx.name || "Chiến Binh",
        leftColor: "#38bdf8",
        leftMaxHp: w.maxHp,
        leftHpStart: hpStart,
        leftHpEnd: w.hp,
        rightName: mName,
        rightColor: isBoss ? "#a855f7" : "#ef4444",
        rightMaxHp: mMaxHp,
        rightHpStart: mMaxHp,
        rightHpEnd: Math.max(1, mHp),
        isBoss,
        won: false,
        lootText,
        rounds,
        critHit: crits > 0,
      },
      caption,
      () => renderWarriorCard({
        userName: ctx.name || "Chiến Binh",
        w,
        balance: player.coins,
        battle: {
          mode: isBoss ? "SĂN BOSS" : "SĂN QUÁI",
          won: false,
          enemyName: mName,
          enemyHpLeft: Math.max(1, mHp),
          enemyMaxHp: mMaxHp,
          summary: `${mName} quá mạnh sau ${rounds} hiệp! Hãy hồi máu hoặc rèn trang bị.`,
          lootText,
        },
      }),
    );
  }
  const caption = [
    `🛡️ ZACL WARRIOR — ${ctx.name}`,
    `• Cấp độ: Lv.${w.lv} (EXP ${w.exp}/${w.lv * 100})`,
    `• HP: ${w.hp}/${w.maxHp} | Công: ${w.atk} | Thủ: ${w.def} | Đã hạ: ${w.kills} quái`,
    `• Lệnh: ${p}zaclwarrior san | boss | pvp @tag | hoi | nangcap`,
  ].join("\n");
  await sendGameCanvas(ctx, () => renderWarriorCard({ userName: ctx.name || "Chiến Binh", w, balance: player.coins }), caption);
}

// =====================================================================
// DIRECT PREFIX-FREE GAME ROUTER (called from chatWithoutCommand)
// =====================================================================
export async function handleActiveWordGame(ctx, raw) {
  const tid = String(ctx.message.threadId);
  const text = norm(raw);
  if (!text || text.length > 80) return false;

  // 1. Personal active games (scoped to ctx.uid)
  if (altpGames.has(ctx.uid) && ["a", "b", "c", "d", "5050", "khangia", "kg", "doicau", "swap", "dung"].includes(text)) {
    return processMillionaireMove(ctx, text);
  }
  if (snakeGames.has(ctx.uid) && ["w", "a", "s", "d", "len", "xuong", "trai", "phai", "dung"].includes(text)) {
    return processSnakeMove(ctx, text);
  }
  if (zombieGames.has(ctx.uid) && ["ban", "shoot", "nap", "reload", "hoi", "heal", "nangcap", "up", "dung"].includes(text)) {
    return processZombieAction(ctx, text);
  }
  if (candyGames.has(ctx.uid)) {
    const parts = text.split(" ");
    if (parts.length === 2 && /^[1-5]{2}$/.test(parts[0]) && /^[1-5]{2}$/.test(parts[1])) {
      return processCandySwap(ctx, parts[0], parts[1]);
    }
  }

  // 2. Thread-scoped active games
  if (caroGames.has(tid) && /^[a-j](10|[1-9])$/i.test(text)) {
    return processCaroMove(ctx, text);
  }
  if (chessGames.has(tid) && /^[a-h][1-8][a-h][1-8]$/i.test(text)) {
    return processChessMove(ctx, text);
  }
  if (numberGames.has(tid) && /^\d{1,3}$/.test(text)) {
    const n = parseInt(text, 10);
    if (n >= 1 && n <= 100) return processGuessNumber(ctx, n);
  }
  if (wordChainGames.has(tid)) {
    if (text.split(" ").length === 2) {
      return processWordChainMove(ctx, text, { silentInvalid: true });
    }
  }
  if (vuaGames.has(tid)) {
    const g = vuaGames.get(tid);
    if (text === g.answer || stripAccents(text) === stripAccents(g.answer)) {
      await winVuaTiengViet(ctx, tid, g);
      return true;
    }
  }
  if (dhbcGames.has(tid)) {
    const g = dhbcGames.get(tid);
    if (text === g.answer || stripAccents(text) === stripAccents(g.answer)) {
      await winDhbc(ctx, tid, g);
      return true;
    }
  }
  if (wordGuessGames.has(tid)) {
    const clean = stripAccents(text);
    const g = wordGuessGames.get(tid);
    if (clean.length === 1 || clean === g.word) {
      return processGuessWord(ctx, text);
    }
  }
  return false;
}
