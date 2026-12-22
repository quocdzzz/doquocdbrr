// Natural Vietnamese AI conversation handler for plain messages when !reply is enabled.
import { askGeminiText, geminiKey } from "../services/gemini.js";
import { readConfig } from "../utils/io-json.js";

const MEMORY_MS = 10 * 60_000;
const MAX_TURNS = 6;
const MAX_PER_MINUTE = 12;
const conversations = new Map(); // uid -> { turns: [{ who, text }], at, queue, recent }

setInterval(() => {
  const now = Date.now();
  for (const [uid, memory] of conversations) if (now - memory.at > MEMORY_MS) conversations.delete(uid);
}, MEMORY_MS).unref();

function memoryOf(uid) {
  const now = Date.now();
  let memory = conversations.get(uid);
  if (!memory || now - memory.at > MEMORY_MS) memory = { turns: [], at: 0, queue: null, recent: [] };
  memory.at = now;
  conversations.set(uid, memory);
  return memory;
}

function remember(memory, who, text) {
  memory.turns.push({ who, text: String(text).slice(0, 300) });
  memory.turns = memory.turns.slice(-MAX_TURNS);
}

const RENT_BOT_RE = /(?:thuê\s*bot|thue\s*bot|muốn\s*thuê|muon\s*thue|cách\s*thuê|cach\s*thue|giá\s*thuê|gia\s*thue|tạo\s*bot|tao\s*bot|bảng\s*giá\s*bot|bang\s*gia\s*bot|liên\s*hệ\s*admin|lien\s*he\s*admin|ib\s*admin|tư\s*vấn\s*thuê)/i;

function getHighestAdminUid(ctx) {
  let cfgOwnerId = "";
  try {
    cfgOwnerId = String(readConfig()?.ownerId || "").trim();
  } catch {}
  return cfgOwnerId || String(ctx.api?.botConfig?.ownerId || "").trim();
}

async function sendAdminCard(ctx) {
  const adminUid = getHighestAdminUid(ctx);
  if (!adminUid || typeof ctx.api?.sendBusinessCard !== "function") return;
  try {
    await ctx.api.sendBusinessCard(ctx.message, adminUid, null, ctx.message.type, ctx.message.threadId);
  } catch (err) {
    console.warn("[Chat] Không gửi được danh thiếp admin:", err?.message || err);
  }
}

function buildSystemPrompt(prefix) {
  const p = prefix || "^";
  return [
    "Bạn là trợ lý bot Zalo thân thiện, lịch sự, thông minh và trả lời đúng trọng tâm câu hỏi của người nhắn.",
    "Trò chuyện tự nhiên bằng tiếng Việt, ngắn gọn (1-4 câu), xưng 'em' hoặc 'mình' tùy ngữ cảnh, trả lời đúng những thứ liên quan đến nội dung người ta hỏi.",
    `Nếu người ta hỏi về thuê bot / giá thuê bot / tạo bot, hãy trả lời rõ: lệnh thuê bot của bên em là ${p}mybot, hãy gửi ${p}mybot lên để xem hướng dẫn; và nếu muốn tư vấn cụ thể hơn hãy nhắn tin Zalo: Đỗ Quốc (Admin cao nhất của bot).`,
    `Có thể gợi ý thêm các lệnh phù hợp nếu cần (${p}help, ${p}menu, ${p}game, ${p}soundcloud, ${p}mybot).`,
    "KHÔNG đóng vai shop bán hàng hay bán xu WePlay.",
  ].join("\n");
}

/**
 * Handles a non-command message when !reply is enabled.
 * In groups it stays quiet (`quiet: true`) unless the member is replying directly to the bot.
 */
export function handleBotChat(ctx, text, options = {}) {
  text = String(text || "").trim();
  if (!text) return Promise.resolve(false);
  const memory = memoryOf(ctx.uid);
  memory.recent = (memory.recent || []).filter((t) => Date.now() - t < 60_000).concat(Date.now());
  if (memory.recent.length > MAX_PER_MINUTE) return Promise.resolve(false);
  const next = (memory.queue || Promise.resolve()).then(() => answerChat(ctx, text, options, memory));
  memory.queue = next.catch(() => {});
  return next;
}

export const handleShopChat = handleBotChat;

async function answerChat(ctx, text, { quotedBotText = "", quiet = false }, memory) {
  if (quiet) return false;
  remember(memory, "user", text);

  const p = ctx.prefix || "^";
  if (RENT_BOT_RE.test(text)) {
    const rentReply =
      `Lệnh thuê bot của bên em là ${p}mybot, bạn hãy gửi ${p}mybot lên để xem hướng dẫn chi tiết nhé!\n` +
      `Nếu muốn tư vấn cụ thể hơn, hãy ib Zalo: Đỗ Quốc (Admin cao nhất của bot) qua danh thiếp bên dưới ạ.`;
    remember(memory, "bot", rentReply);
    await ctx.ok(rentReply);
    await sendAdminCard(ctx);
    return true;
  }

  let replyText = "";
  if (geminiKey()) {
    try {
      const history = memory.turns.map((t) => `${t.who === "bot" ? "Bot" : "Bạn"}: ${t.text}`).join("\n");
      const prompt = [
        history && `Hội thoại trước:\n${history}`,
        quotedBotText && `Người dùng đang reply tin của bot: "${quotedBotText.slice(0, 300)}"`,
        `Tin nhắn mới: "${text.slice(0, 600)}"`,
      ].filter(Boolean).join("\n\n");
      replyText = await askGeminiText(prompt, { system: buildSystemPrompt(p), timeoutMs: 15_000 });
    } catch (error) {
      console.warn("[Chat] Gemini không trả lời được, dùng fallback:", error.message);
    }
  }

  const finalReply = String(
    replyText || `Em nghe rồi nè! Bạn gõ ${p}menu để xem toàn bộ lệnh, hoặc cần thuê bot thì gửi ${p}mybot nhé.`,
  ).trim().slice(0, 1200);
  remember(memory, "bot", finalReply);
  await ctx.ok(finalReply);
  if (/(?:mybot|thuê\s*bot|Đỗ Quốc)/i.test(finalReply)) {
    await sendAdminCard(ctx);
  }
  return true;
}
