// Natural Vietnamese AI conversation handler for plain messages when !reply is enabled.
import { askGeminiText, geminiKey } from "../services/gemini.js";
import { mybotCommand } from "./mybot.js";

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

const run = (handler, ctx, args) => handler({ ...ctx, args: args.map(String).filter(Boolean) });

const SYSTEM_PROMPT = [
  "Bạn là trợ lý bot Zalo thân thiện, hài hước và thông minh tên là Zalo Bot.",
  "Trò chuyện tự nhiên bằng tiếng Việt như một người bạn: ngắn gọn (1-4 câu), xưng 'mình', gọi người nhắn là 'bạn'.",
  "Có thể trả lời mọi chủ đề: hỏi thăm, giải thích kiến thức, kể chuyện vui, gợi ý lệnh tiện ích (^help, ^menu, ^game, ^soundcloud, ^mybot thuê bot).",
  "KHÔNG đóng vai shop bán hàng hay bán xu WePlay.",
].join("\n");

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

  if (/\b(?:thuê\s*bot|thue\s*bot|muốn\s*thuê\s*bot)\b/i.test(text)) {
    await run(mybotCommand, ctx, ["goi"]);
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
      replyText = await askGeminiText(prompt, { system: SYSTEM_PROMPT, timeoutMs: 15_000 });
    } catch (error) {
      console.warn("[Chat] Gemini không trả lời được, dùng fallback:", error.message);
    }
  }

  const p = ctx.prefix || "^";
  const finalReply = String(
    replyText || `Mình nghe rồi nè! Bạn gõ ${p}menu để xem toàn bộ menu lệnh, ${p}game để chơi game, hoặc ${p}mybot để xem gói thuê bot nhé.`,
  ).trim().slice(0, 1200);
  remember(memory, "bot", finalReply);
  await ctx.ok(finalReply);
  return true;
}
