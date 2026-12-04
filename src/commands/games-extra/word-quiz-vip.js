// VIP Word & Brain Pack (Free Mini-Games): Giải Mã Wordle (giaima), Toán Thần Tốc (toanhoc), Lật Thẻ Trí Nhớ (latthe)
import {
  formatFreeReward,
  nameOf,
  norm,
  pick,
  rand,
  rewardIfRegistered,
  sessionStore,
  shuffle,
  stripAccents,
  takeCooldown,
} from "./common.js";
import {
  createCanvas,
  drawBackdrop,
  drawFooter,
  drawHeader,
  drawPanel,
  drawStat,
  FONT_MONO,
  FONT_UI,
  PALETTE,
  roundRect,
  saveCanvas,
  sendGameCanvas,
} from "../../utils/game-canvas-extra.js";

// =====================================================================
// 1. GIẢI MÃ TỪ KHÓA 5 CHỮ (Wordle Tiếng Việt không dấu)
// =====================================================================
const WORDLE_WORDS = [
  "NHATB", "TRONG", "NUOCT", "NGUOI", "THANH", "KHONG", "CHUON", "TRANG", "VUONG", "HOANG",
  "CUOIC", "PHONG", "BONGD", "CHIEN", "THIEN", "QUANG", "TRINH", "SANGS", "THUON", "KHOAN",
  "GIANG", "DUONG", "CHINH", "HUONG", "MUONG", "NHANH", "DOANH", "HANHP", "PHUOC", "CHUAT",
  "SUONG", "THUOC", "QUYEN", "CHIEM", "THANG", "CHUOT", "BUOIS", "RANGD", "THUON", "VUONA",
].map((w) => w.slice(0, 5));

// Curated real 5-letter Vietnamese (accent-stripped) words for great gameplay:
const WORDLE_BANK = [
  "TRANG", "KHONG", "NGUOI", "THANH", "HOANG", "PHONG", "TRINH", "QUANG", "GIANG", "DUONG",
  "CHINH", "HUONG", "NHANH", "DOANH", "PHUOC", "SUONG", "THUOC", "QUYEN", "THANG", "CHUOT",
  "TRONG", "VUONG", "CHIEN", "THIEN", "CHUOI", "BUOIS", "NUOIC", "TUONG", "LUONG", "CUONG",
  "MANGS", "THIEU", "NGHIA", "TRUYEN".slice(0, 5), "MUONS", "KHACH", "SACHV", "TRACH", "CHUON",
].filter((w, i, a) => w.length === 5 && a.indexOf(w) === i);

const wordleSessions = sessionStore(20 * 60_000);

function evalWordleGuess(guess, target) {
  const states = Array(5).fill("miss");
  const remain = target.split("");
  for (let i = 0; i < 5; i++) {
    if (guess[i] === target[i]) {
      states[i] = "hit";
      remain[i] = null;
    }
  }
  for (let i = 0; i < 5; i++) {
    if (states[i] === "hit") continue;
    const idx = remain.indexOf(guess[i]);
    if (idx !== -1) {
      states[i] = "near";
      remain[idx] = null;
    }
  }
  return states;
}

export async function renderWordleCard({ userName, guesses, target, status }) {
  const W = 740, H = 680;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#131722", "#07090e", "rgba(167,139,250,0.22)");
  drawHeader(c, W, "GIẢI MÃ TỪ KHÓA (5 CHỮ)", `Người chơi: ${userName} • Lượt ${guesses.length}/6`, status || "ĐANG ĐOÁN", status === "THẮNG!" ? PALETTE.emerald : PALETTE.violet);

  const gx = 195, gy = 138, sz = 62, gap = 10;
  for (let r = 0; r < 6; r++) {
    const entry = guesses[r];
    for (let col = 0; col < 5; col++) {
      const x = gx + col * (sz + gap);
      const y = gy + r * (sz + gap);
      const ch = entry ? entry.word[col] : "";
      const st = entry ? entry.states[col] : "empty";
      roundRect(c, x, y, sz, sz, 10);
      c.fillStyle = st === "hit" ? "#16a34a" : st === "near" ? "#ca8a04" : st === "miss" ? "#334155" : "rgba(255,255,255,0.05)";
      c.fill();
      c.strokeStyle = st === "empty" ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.35)";
      c.lineWidth = 2;
      c.stroke();
      if (ch) {
        c.fillStyle = "#ffffff";
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.font = `900 30px ${FONT_MONO}`;
        c.fillText(ch, x + sz / 2, y + sz / 2 + 2);
      }
    }
  }

  drawFooter(c, W, H, status === "THUA" ? `Đáp án đúng: ${target} • Chơi lại: !giaima` : "Xanh lá: đúng vị trí | Vàng: có chữ nhưng sai chỗ | Nhắn từ 5 chữ!", PALETTE.goldA);
  return saveCanvas(canvas, "wordle");
}

async function processWordleGuess(ctx, raw) {
  const s = wordleSessions.get(ctx.uid);
  if (!s) return false;
  const clean = stripAccents(raw).replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{5}$/.test(clean)) return false;

  s.ts = Date.now();
  const states = evalWordleGuess(clean, s.target);
  s.guesses.push({ word: clean, states });
  const won = clean === s.target;
  const lost = !won && s.guesses.length >= 6;
  if (won || lost) wordleSessions.delete(ctx.uid);

  let rwLine = "";
  if (won && takeCooldown(`giaima:${ctx.uid}`, 40_000) === 0) {
    const res = await rewardIfRegistered(ctx.uid, 2000, { win: true, xp: 25, name: nameOf(ctx) });
    rwLine = `\n${formatFreeReward(res, ctx.prefix)}`;
  }
  const caption = won
    ? `🧩 CHÍNH XÁC! Từ khóa là ${s.target} (sau ${s.guesses.length} lượt)!${rwLine}`
    : lost
      ? `😢 HẾT LƯỢT! Từ khóa đúng là: ${s.target}`
      : `🧩 Lượt ${s.guesses.length}/6: ${clean} — Nhắn tiếp từ 5 chữ cái không dấu!`;
  await sendGameCanvas(ctx, () => renderWordleCard({ userName: nameOf(ctx), guesses: s.guesses, target: s.target, status: won ? "THẮNG!" : lost ? "THUA" : "" }), caption);
  return true;
}

async function giaiMaCommand(ctx) {
  const arg = norm(ctx.args[0]);
  if (wordleSessions.has(ctx.uid) && /^[a-z]{5}$/i.test(stripAccents(arg))) {
    if (await processWordleGuess(ctx, arg)) return;
  }
  const target = pick(WORDLE_BANK);
  wordleSessions.set(ctx.uid, { target, guesses: [], ts: Date.now() });
  const caption = `🧩 GIẢI MÃ TỪ KHÓA 5 CHỮ (Wordle Tiếng Việt)\n• Có 6 lượt đoán từ 5 chữ cái không dấu (vd: TRANG, HOANG, PHONG...)\n👉 Nhắn trực tiếp từ 5 chữ cái để đoán!`;
  return sendGameCanvas(ctx, () => renderWordleCard({ userName: nameOf(ctx), guesses: [], target, status: "" }), caption);
}

// =====================================================================
// 2. TOÁN HỌC THẦN TỐC (Combo Streak)
// =====================================================================
const mathSessions = sessionStore(10 * 60_000);

function genMathQuestion(streak = 0) {
  const tier = streak >= 6 ? 3 : streak >= 3 ? 2 : 1;
  const ops = tier === 1 ? ["+", "-"] : ["+", "-", "*"];
  const op = pick(ops);
  let a = rand(tier === 1 ? 30 : tier === 2 ? 80 : 150) + 5;
  let b = rand(tier === 1 ? 25 : tier === 2 ? 40 : 25) + 2;
  if (op === "*") { a = rand(18) + 3; b = rand(14) + 2; }
  const ans = op === "+" ? a + b : op === "-" ? a - b : a * b;
  return { expr: `${a} ${op === "*" ? "×" : op} ${b} = ?`, ans, tier };
}

export async function renderMathCard({ userName, expr, streak, lastResult, rewardNote }) {
  const W = 860, H = 500;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#0e1d26", "#070a0f", "rgba(34,211,238,0.24)");
  drawHeader(c, W, "TOÁN HỌC THẦN TỐC", `Người chơi: ${userName} • Trả lời đúng liên tiếp để tăng Combo!`, `COMBO x${streak}`, PALETTE.cyan);

  drawPanel(c, 44, 134, W - 88, 174, PALETTE.cyan, "rgba(12,18,28,0.94)");
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = PALETTE.goldA;
  c.font = `900 54px ${FONT_MONO}`;
  c.fillText(expr, W / 2, 222);

  drawStat(c, 44, 326, 376, 94, "CHUỖI ĐÚNG LIÊN TIẾP", `${streak} câu`, PALETTE.emerald);
  drawStat(c, 440, 326, 376, 94, "KẾT QUẢ VỪA RỒI", lastResult || "Sẵn sàng!", PALETTE.amber);
  drawFooter(c, W, H, rewardNote || "Nhắn trực tiếp đáp án số nguyên (vd: 42 hoặc -5)!", PALETTE.goldA);
  return saveCanvas(canvas, "toanhoc");
}

async function processMathAnswer(ctx, raw) {
  const tid = String(ctx.message.threadId);
  const s = mathSessions.get(tid);
  if (!s) return false;
  if (!/^-?\d+$/.test(raw.trim())) return false;
  const val = Number(raw.trim());
  if (val !== s.q.ans) {
    s.streak = 0;
    const caption = `❌ Sai rồi! ${s.q.expr.replace("?", String(s.q.ans))} — Chuỗi reset về 0!\n👉 Câu mới đang chờ!`;
    s.q = genMathQuestion(0);
    s.ts = Date.now();
    await sendGameCanvas(ctx, () => renderMathCard({ userName: nameOf(ctx), expr: s.q.expr, streak: 0, lastResult: "SAI RỒI!", rewardNote: "Thử lại câu mới ngay!" }), caption);
    return true;
  }

  s.streak += 1;
  s.ts = Date.now();
  let rwNote = "Trả lời nhanh câu tiếp theo!";
  if (s.streak % 3 === 0 && takeCooldown(`toan:${ctx.uid}`, 30_000) === 0) {
    const rw = await rewardIfRegistered(ctx.uid, 1200 + s.streak * 150, { win: true, xp: 15, name: nameOf(ctx) });
    rwNote = formatFreeReward(rw, ctx.prefix);
  }
  const prevExpr = s.q.expr.replace("?", String(s.q.ans));
  s.q = genMathQuestion(s.streak);
  const caption = `✅ CHÍNH XÁC (${prevExpr})! Combo ${s.streak}!\n• Câu tiếp theo: ${s.q.expr}\n${rwNote}`;
  await sendGameCanvas(ctx, () => renderMathCard({ userName: nameOf(ctx), expr: s.q.expr, streak: s.streak, lastResult: `ĐÚNG! (${prevExpr})`, rewardNote: rwNote }), caption);
  return true;
}

async function toanHocCommand(ctx) {
  const tid = String(ctx.message.threadId);
  const q = genMathQuestion(0);
  mathSessions.set(tid, { q, streak: 0, ts: Date.now() });
  const caption = `🧮 ĐẤU TRÍ TOÁN HỌC THẦN TỐC!\n• Câu hỏi: ${q.expr}\n👉 Nhắn trực tiếp con số đáp án!`;
  return sendGameCanvas(ctx, () => renderMathCard({ userName: nameOf(ctx), expr: q.expr, streak: 0, lastResult: "BẮT ĐẦU!" }), caption);
}

// =====================================================================
// 3. LẬT THẺ TRÍ NHỚ 4x4 (Memory Match)
// =====================================================================
const memSessions = sessionStore(15 * 60_000);
const MEM_SYMBOLS = ["SAO", "VANG", "TIM", "KIEM", "TRANG", "LUA", "SET", "KHIEN"];

export async function renderMemoryCard({ userName, cards, matched, revealed = [], turns, lastMsg }) {
  const W = 760, H = 680;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#1a132a", "#07080d", "rgba(244,114,182,0.22)");
  drawHeader(c, W, "LẬT THẺ TRÍ NHỚ 4x4", `Người chơi: ${userName} • Lượt: ${turns} | Đã ghép: ${matched.size / 2}/8 cặp`, "MEMORY VIP", PALETTE.pink);

  const gx = 130, gy = 136, sz = 110, gap = 14;
  cards.forEach((sym, idx) => {
    const r = Math.floor(idx / 4), col = idx % 4;
    const x = gx + col * (sz + gap);
    const y = gy + r * (sz + gap);
    const open = matched.has(idx) || revealed.includes(idx);
    roundRect(c, x, y, sz, sz, 14);
    c.fillStyle = matched.has(idx) ? "rgba(46,204,113,0.28)" : open ? "rgba(244,114,182,0.28)" : "rgba(255,255,255,0.06)";
    c.fill();
    c.strokeStyle = matched.has(idx) ? PALETTE.emerald : open ? PALETTE.pink : "rgba(255,255,255,0.16)";
    c.lineWidth = 2.5;
    c.stroke();

    c.textAlign = "center";
    c.textBaseline = "middle";
    if (open) {
      c.fillStyle = PALETTE.goldA;
      c.font = `800 20px ${FONT_UI}`;
      c.fillText(sym, x + sz / 2, y + sz / 2);
    } else {
      c.fillStyle = PALETTE.muted;
      c.font = `800 24px ${FONT_MONO}`;
      c.fillText(String(idx + 1), x + sz / 2, y + sz / 2);
    }
  });

  drawFooter(c, W, H, lastMsg || "Nhắn 2 số thẻ cần lật (vd: 1 5) để tìm cặp giống nhau!", PALETTE.goldA);
  return saveCanvas(canvas, "latthe");
}

async function processMemoryMove(ctx, raw) {
  const s = memSessions.get(ctx.uid);
  if (!s) return false;
  const m = /^(\d{1,2})\s+(\d{1,2})$/.exec(raw.trim());
  if (!m) return false;
  const i1 = Number(m[1]) - 1, i2 = Number(m[2]) - 1;
  if (i1 === i2 || i1 < 0 || i1 >= 16 || i2 < 0 || i2 >= 16) {
    await ctx.fail("Chọn 2 số thẻ khác nhau từ 1 đến 16 (vd: 1 7)!");
    return true;
  }
  if (s.matched.has(i1) || s.matched.has(i2)) {
    await ctx.fail("Một trong 2 thẻ đã được ghép trước đó rồi!");
    return true;
  }
  s.turns += 1;
  s.ts = Date.now();
  const isPair = s.cards[i1] === s.cards[i2];
  if (isPair) {
    s.matched.add(i1);
    s.matched.add(i2);
  }
  const done = s.matched.size === 16;
  if (done) memSessions.delete(ctx.uid);

  let rwNote = "";
  if (done && takeCooldown(`latthe:${ctx.uid}`, 45_000) === 0) {
    const rw = await rewardIfRegistered(ctx.uid, Math.max(1500, 4000 - s.turns * 100), { win: true, xp: 30, name: nameOf(ctx) });
    rwNote = `\n${formatFreeReward(rw, ctx.prefix)}`;
  }
  const msg = done
    ? `HOÀN THÀNH 8 CẶP SAU ${s.turns} LƯỢT!`
    : isPair
      ? `TRÚNG CẶP ${s.cards[i1]}! (${s.matched.size / 2}/8)`
      : `Không khớp: #${i1 + 1}=${s.cards[i1]} vs #${i2 + 1}=${s.cards[i2]}`;
  const caption = `🃏 LẬT THẺ TRÍ NHỚ — ${msg}${rwNote}`;
  await sendGameCanvas(ctx, () => renderMemoryCard({ userName: nameOf(ctx), cards: s.cards, matched: s.matched, revealed: [i1, i2], turns: s.turns, lastMsg: msg }), caption);
  return true;
}

async function latTheCommand(ctx) {
  const cards = shuffle([...MEM_SYMBOLS, ...MEM_SYMBOLS]);
  memSessions.set(ctx.uid, { cards, matched: new Set(), turns: 0, ts: Date.now() });
  const caption = `🃏 LẬT THẺ TRÍ NHỚ 4x4 (16 thẻ • 8 cặp)\n👉 Nhắn trực tiếp 2 số từ 1 đến 16 để lật (vd: 1 12)!`;
  return sendGameCanvas(ctx, () => renderMemoryCard({ userName: nameOf(ctx), cards, matched: new Set(), revealed: [], turns: 0 }), caption);
}

export async function handleActiveWordQuizVip(ctx, raw) {
  const tid = String(ctx.message.threadId);
  const t = norm(raw);
  if (!t || t.length > 30) return false;
  if (wordleSessions.has(ctx.uid) && /^[a-z]{5}$/i.test(stripAccents(t))) return processWordleGuess(ctx, t);
  if (memSessions.has(ctx.uid) && /^\d{1,2}\s+\d{1,2}$/.test(t)) return processMemoryMove(ctx, t);
  if (mathSessions.has(tid) && /^-?\d+$/.test(t)) return processMathAnswer(ctx, t);
  return false;
}

export const COMMANDS = {
  giaima: { run: giaiMaCommand, cat: "minigame", cooldown: 2, role: "user", short: "gm", aliases: ["gm", "matma", "wordle"], usage: "{p}giaima [từ 5 chữ]", desc: "[Tự do] Giải Mã Từ Khóa 5 chữ (Wordle VN)" },
  toanhoc: { run: toanHocCommand, cat: "minigame", cooldown: 2, role: "user", short: "th", aliases: ["th", "tinhnhanh", "math"], usage: "{p}toanhoc", desc: "[Tự do] Đấu trí Toán Học Thần Tốc combo streak" },
  latthe: { run: latTheCommand, cat: "minigame", cooldown: 2, role: "user", short: "lt", aliases: ["lt", "memory", "trinho"], usage: "{p}latthe", desc: "[Tự do] Lật Thẻ Trí Nhớ 4x4 tìm 8 cặp giống nhau" },
};
