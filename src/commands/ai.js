import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { askGeminiText, generateGeminiImage, generateGeminiMusic, generateGeminiTts, geminiKey } from "../services/gemini.js";
import { askOpenAiText, openaiKey } from "../services/openai.js";
import { generateGeminiMusic as generateFallbackMusic } from "../services/suno.js";
import { readConfig, tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { deleteFile } from "../utils/util.js";
import { sendMessageImageNotQuote, sendReplyInChunks } from "../chat-style/chat-style.js";
import {
  extractMediaUrl,
  extractQuotedText,
  fetchJson,
  fetchText,
  pick,
  safeDownload,
  sendLocalAsVoice,
  stripHtml,
} from "../services/net-safe.js";

async function replyLong(ctx, text) {
  if (text.length <= 1600) return ctx.ok(text);
  await sendReplyInChunks(ctx.api, ctx.message, text, 0);
}

/** !gemini <câu hỏi> (hỗ trợ reply ảnh hoặc tin nhắn) */
export async function geminiCommand(ctx) {
  const quoted = extractQuotedText(ctx);
  const prompt = ctx.rest.trim() || quoted;
  if (!prompt) return ctx.fail(`Dùng: ${ctx.prefix}gemini <câu hỏi> (có thể reply ảnh hoặc tin nhắn).`);
  const mediaUrl = extractMediaUrl(ctx);
  let imageBase64 = "";
  let imageMime = "image/jpeg";
  if (mediaUrl) {
    const tmp = path.join(tempDir, `gem_in_${randomIDTemp()}.img`);
    try {
      const dl = await safeDownload(mediaUrl, tmp, { maxBytes: 8 * 1024 * 1024 });
      if (dl.contentType.startsWith("image/")) {
        imageBase64 = (await fs.readFile(tmp)).toString("base64");
        imageMime = dl.contentType.split(";")[0];
      }
    } catch {
      // Ignore non-image reply attachments
    } finally {
      await deleteFile(tmp);
    }
  }
  const fullPrompt = quoted && ctx.rest.trim() ? `Tin nhắn gốc: "${quoted}"\nYêu cầu: ${ctx.rest.trim()}` : prompt;
  const answer = await askGeminiText(fullPrompt, {
    system: "Bạn là trợ lý AI tiếng Việt thông minh, trả lời ngắn gọn, dễ hiểu, không dùng markdown phức tạp.",
    imageBase64,
    imageMime,
  });
  await replyLong(ctx, answer);
}

/** !geminiimage <mô tả ảnh> (hỗ trợ reply ảnh để chỉnh sửa/biến tấu bằng Gemini Pro Image) */
export async function geminiImageCommand(ctx) {
  const prompt = ctx.rest.trim() || extractQuotedText(ctx);
  if (!prompt) return ctx.fail(`Dùng: ${ctx.prefix}geminiimage <mô tả ảnh muốn vẽ> (có thể reply ảnh để chỉnh sửa)`);

  const mediaUrl = extractMediaUrl(ctx);
  const referenceImages = [];
  if (mediaUrl) {
    const tmpIn = path.join(tempDir, `gem_ref_${randomIDTemp()}.img`);
    try {
      const dl = await safeDownload(mediaUrl, tmpIn, { maxBytes: 10 * 1024 * 1024 });
      if (dl.contentType.startsWith("image/")) {
        referenceImages.push({
          base64: (await fs.readFile(tmpIn)).toString("base64"),
          mime: dl.contentType.split(";")[0],
        });
      }
    } catch {
      // Ignore non-image reply attachments
    } finally {
      await deleteFile(tmpIn);
    }
  }

  const out = path.join(tempDir, `gem_img_${randomIDTemp()}.png`);
  try {
    let caption = "";
    try {
      const result = await generateGeminiImage(prompt, { referenceImages });
      await fs.writeFile(out, result.buffer);
      caption = result.text || `🎨 Ảnh AI: ${prompt}`;
    } catch (gemErr) {
      if (referenceImages.length) throw gemErr;
      const fluxUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?model=flux&width=1280&height=720&nologo=true`;
      await safeDownload(fluxUrl, out, { maxBytes: 12 * 1024 * 1024, timeoutMs: 40_000 });
      caption = `🎨 Ảnh AI: ${prompt}`;
    }

    await sendMessageImageNotQuote(
      ctx.api,
      { message: caption },
      ctx.message.threadId,
      out,
      0,
      true,
      false,
      ctx.message.type,
    );
  } catch (error) {
    return ctx.fail(`Không tạo được ảnh AI (${error.message}).`);
  } finally {
    await deleteFile(out);
  }
}

/** !gpt <câu hỏi> */
export async function gptCommand(ctx) {
  const prompt = ctx.rest.trim() || extractQuotedText(ctx);
  if (!prompt) return ctx.fail(`Dùng: ${ctx.prefix}gpt <câu hỏi>`);
  const key = openaiKey();

  if (!key) {
    if (geminiKey()) {
      const answer = await askGeminiText(prompt, {
        system: "Bạn là trợ lý AI trả lời rõ ràng, ngắn gọn bằng tiếng Việt.",
      });
      return replyLong(ctx, answer);
    }
    return ctx.fail('Chưa cài đặt openai.apiKey trong config.json (ví dụ: "openai": { "apiKey": "sk-...", "model": "gpt-4o-mini" }).');
  }

  try {
    const text = await askOpenAiText(prompt, {
      system: "Bạn là trợ lý tiếng Việt ngắn gọn, hữu ích.",
      timeoutMs: 30_000,
      maxOutputTokens: 1200,
    });
    return replyLong(ctx, text);
  } catch (err) {
    if (geminiKey()) {
      const answer = await askGeminiText(prompt, {
        system: "Bạn là trợ lý AI trả lời rõ ràng, ngắn gọn bằng tiếng Việt.",
        fallbackOpenAi: false,
      });
      return replyLong(ctx, answer);
    }
    throw err;
  }
}

const SIM_RULES = [
  [/xin chào|hello|hi\b|chào|ê\b/i, ["Chào bạn nha, nay có chuyện gì vui kể nghe coi!", "Hế lô! Gọi Sim chi đó?", "Chào đằng ấy, ăn cơm chưa?"]],
  [/tên gì|bạn là ai|mày là ai/i, ["Mình là SimSimi, gà con lắm mồm nhất nhóm này nè!", "Gọi mình là bé Sim dễ thương nha."]],
  [/buồn|chán|mệt|khóc/i, ["Ôi thương thế, làm ly trà sữa rồi quẩy minigame cho đỡ buồn nha!", "Đừng buồn nữa, có Sim ở đây nói chuyện cùng nè!"]],
  [/yêu|thích|crush|ny\b|người yêu/i, ["U là trời, dính thính rồi hả? Thử lệnh !lovelink xem hợp không!", "Tình yêu là bể khổ, nhưng vẫn thích nhảy vô đúng không?"]],
  [/đẹp trai|xinh gái|xinh không/i, ["Đẹp nhất nhì cái nhóm này luôn, nói thật không nịnh!", "Nhìn là thấy tỏa sáng rồi, tự tin lên bạn ơi!"]],
  [/ăn gì|đói|trưa nay|tối nay/i, ["Bún đậu mắm tôm, phở bò hay cơm tấm sườn bì chả? Chọn lẹ kẻo đói!", "Làm tô mì cay hoặc trà sữa full topping cho đã nư!"]],
  [/ngu|ngáo|điên|khùng/i, ["Ủa nói mình hay tự nói mình vậy trời 😏", "Bình tĩnh nào, hít sâu thở đều kẻo tăng xông nha!"]],
  [/tiền|giàu|nghèo|nợ/i, ["Muốn giàu thì cày !ntr, !cc hoặc thử vận may !tx VNĐ ảo nè!", "Tiền không mua được tất cả, nhưng mua được rất nhiều trà sữa."]],
  [/ngủ|khuya|g9|ngủ ngon/i, ["Ngủ ngon nha, mơ thấy trúng số Vietlott 6/55!", "Đi ngủ sớm giữ nhan sắc nha, G9!"]],
];
const SIM_FALLBACK = [
  "Nghe thú vị đấy, kể thêm đi!",
  "Ủa thật hả? Sim nghe mà bất ngờ luôn á!",
  "Câu này hơi khó, nhưng mà bạn nói gì cũng đúng hết trơn!",
  "Haha đúng chuẩn dân chơi hệ Zalo luôn!",
  "Chờ xíu não gà con đang load... À rồi, hợp lý đó!",
  "Thế à? Nghe cứ cuốn cuốn sao ấy nhỉ!",
];

/** !simsimi <nội dung> */
export async function simsimiCommand(ctx) {
  const text = ctx.rest.trim();
  if (!text) return ctx.fail(`Dùng: ${ctx.prefix}simsimi <nội dung trò chuyện>`);
  if (geminiKey()) {
    try {
      const reply = await askGeminiText(text, {
        system: "Bạn là SimSimi — nhân vật gà con hài hước, lầy lội, dễ thương, trả lời 1-2 câu cực ngắn bằng tiếng Việt, lịch sự không tục tĩu.",
        timeoutMs: 8000,
      });
      return ctx.ok(`🐤 SimSimi: ${reply}`);
    } catch {
      // Fallback local rules
    }
  }
  for (const [re, answers] of SIM_RULES) {
    if (re.test(text)) return ctx.ok(`🐤 SimSimi: ${pick(answers)}`);
  }
  return ctx.ok(`🐤 SimSimi: ${pick(SIM_FALLBACK)}`);
}

/** !kiki <câu hỏi> */
export async function kikiCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}kiki <câu hỏi nhanh>`);
  const lower = q.toLowerCase();
  if (/mấy giờ|giờ rồi|hôm nay ngày/i.test(lower)) {
    const now = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
    return ctx.ok(`🤖 Kiki: Hiện tại ở Việt Nam là ${now}.`);
  }
  if (/^tính\s+|^[\d\s+\-*/().^%]+$/.test(lower)) {
    const expr = lower.replace(/^tính\s+/, "").replace(/\^/g, "**");
    if (/^[\d\s+\-*/().%]+$/.test(expr)) {
      try {
        const val = Function(`"use strict"; return (${expr});`)();
        if (Number.isFinite(val)) return ctx.ok(`🤖 Kiki: ${expr} = ${val.toLocaleString("vi-VN")}`);
      } catch {}
    }
  }
  if (geminiKey()) {
    try {
      const reply = await askGeminiText(q, {
        system: "Bạn là trợ lý Kiki tiếng Việt, trả lời súc tích, thân thiện trong 2-4 câu.",
        timeoutMs: 10_000,
      });
      return ctx.ok(`🤖 Kiki: ${reply}`);
    } catch {}
  }
  // Free Wikipedia Vietnamese fallback
  try {
    const wiki = await fetchJson(
      `https://vi.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=3&format=json`,
      { timeoutMs: 8000, headers: { "user-agent": "bot9-zalo/1.0" } },
    );
    if (wiki?.[1]?.length) {
      const lines = wiki[1].map((t, i) => `• ${t}${wiki[3]?.[i] ? `\n  ${wiki[3][i]}` : ""}`);
      return ctx.ok(`🤖 Kiki tìm thấy trên Wikipedia:\n${lines.join("\n")}`);
    }
  } catch {}
  return ctx.ok(`🤖 Kiki: Mình chưa có dữ liệu chính xác cho "${q}". Bạn có thể dùng ${ctx.prefix}google ${q} để tra cứu nhanh!`);
}

async function webSearch(query, limit = 6) {
  const results = [];
  // 1. Bing Search (free, reliable, returns VN results)
  try {
    const html = await fetchText(
      `https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=vi&cc=VN`,
      {
        timeoutMs: 10_000,
        headers: {
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
          "accept-language": "vi-VN,vi;q=0.9,en;q=0.8",
        },
      },
    );
    const algoRe = /<li class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
    let m;
    while ((m = algoRe.exec(html)) && results.length < limit) {
      const block = m[1];
      const linkMatch = /<h2[^>]*>[\s\S]*?<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(block);
      if (!linkMatch) continue;
      const snippetMatch = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(block);
      const decode = (s) => stripHtml(s).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
      const title = decode(linkMatch[2]);
      const snippet = decode(snippetMatch?.[1] || "");
      if (title) results.push({ title, url: linkMatch[1], snippet });
    }
  } catch {}
  // 2. DuckDuckGo HTML lite fallback
  if (!results.length) {
    try {
      const html = await fetchText(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
        timeoutMs: 12_000,
        headers: { "accept-language": "vi-VN,vi;q=0.9,en;q=0.8" },
      });
      const regex = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
      let m;
      while ((m = regex.exec(html)) && results.length < limit) {
        let url = m[1];
        const uddg = /[?&]uddg=([^&]+)/.exec(url);
        if (uddg) url = decodeURIComponent(uddg[1]);
        const title = stripHtml(m[2]);
        const snippet = stripHtml(m[3] || "");
        if (title && /^https?:\/\//i.test(url)) results.push({ title, url, snippet });
      }
    } catch {}
  }
  // 3. Fallback to Vietnamese Wikipedia
  if (!results.length) {
    try {
      const wiki = await fetchJson(
        `https://vi.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json`,
        { timeoutMs: 10_000, headers: { "user-agent": "bot9-zalo/1.0" } },
      );
      for (const item of wiki?.query?.search || []) {
        results.push({
          title: item.title,
          snippet: stripHtml(item.snippet),
          url: `https://vi.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, "_"))}`,
        });
      }
    } catch {}
  }
  return results;
}

/** !google <từ khoá> */
export async function googleCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}google <từ khoá cần tìm>`);
  const results = await webSearch(q, 6);
  if (!results.length) return ctx.fail(`Không tìm thấy kết quả nào cho "${q}".`);
  const lines = results.map((r, i) => `${i + 1}. ${r.title}${r.snippet ? `\n   ${r.snippet.slice(0, 140)}` : ""}\n   🔗 ${r.url}`);
  await replyLong(ctx, `🔎 KẾT QUẢ TÌM KIẾM: "${q}"\n\n${lines.join("\n\n")}`);
}

/** !googlenews [chủ đề] */
export async function googleNewsCommand(ctx) {
  const topic = ctx.rest.trim();
  const rssUrl = topic
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(topic)}&hl=vi&gl=VN&ceid=VN:vi`
    : "https://news.google.com/rss?hl=vi&gl=VN&ceid=VN:vi";
  const xml = await fetchText(rssUrl, { timeoutMs: 12_000 });
  const items = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/g;
  let m;
  while ((m = itemRe.exec(xml)) && items.length < 8) {
    const block = m[1];
    const title = stripHtml(/<title>([\s\S]*?)<\/title>/.exec(block)?.[1] || "");
    const link = stripHtml(/<link>([\s\S]*?)<\/link>/.exec(block)?.[1] || "");
    const pubDate = stripHtml(/<pubDate>([\s\S]*?)<\/pubDate>/.exec(block)?.[1] || "");
    if (title) items.push({ title, link, pubDate });
  }
  if (!items.length) return ctx.fail("Không lấy được tin tức lúc này.");
  const header = topic ? `📰 TIN TỨC GOOGLE: "${topic}"` : "📰 TIN TỨC NỔI BẬT VIỆT NAM";
  const body = items.map((it, i) => `${i + 1}. ${it.title}${it.pubDate ? `\n   🕒 ${it.pubDate}` : ""}\n   🔗 ${it.link}`).join("\n\n");
  await replyLong(ctx, `${header}\n\n${body}`);
}

/** !googleaisearch <câu hỏi> */
export async function googleAiSearchCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}googleaisearch <câu hỏi cần tổng hợp>`);
  const results = await webSearch(q, 5);
  const contextText = results.map((r, i) => `[${i + 1}] ${r.title}: ${r.snippet} (${r.url})`).join("\n");
  if (geminiKey()) {
    const answer = await askGeminiText(
      `Câu hỏi: ${q}\n\nNguồn tìm kiếm:\n${contextText || "(Không có kết quả web trực tiếp)"}`,
      { system: "Tổng hợp câu trả lời chính xác, súc tích bằng tiếng Việt dựa trên nguồn tìm kiếm. Cuối bài liệt kê 2-3 nguồn tham khảo." },
    );
    return replyLong(ctx, `✨ AI SEARCH: "${q}"\n\n${answer}`);
  }
  if (!results.length) return ctx.fail(`Không tìm thấy kết quả cho "${q}".`);
  const summary = results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.snippet || ""}\n   ${r.url}`).join("\n\n");
  await replyLong(ctx, `✨ KẾT QUẢ TỔNG HỢP: "${q}"\n\n${summary}`);
}

const LANG_CODES = new Set([
  "vi", "en", "ja", "ko", "zh", "zh-cn", "zh-tw", "fr", "de", "es", "ru", "th", "id", "ms", "it", "pt", "ar", "hi", "la",
]);

/** !dich [mã ngôn ngữ đích] <văn bản> (hoặc reply tin nhắn) */
export async function translateCommand(ctx) {
  let target = "vi";
  let text = ctx.rest.trim();
  const first = (ctx.args[0] || "").toLowerCase();
  if (LANG_CODES.has(first) && ctx.args.length > 1) {
    target = first === "zh" ? "zh-CN" : first;
    text = ctx.rest.trim().slice(first.length).trim();
  } else if (LANG_CODES.has(first) && !ctx.args[1] && extractQuotedText(ctx)) {
    target = first === "zh" ? "zh-CN" : first;
    text = extractQuotedText(ctx);
  }
  if (!text) text = extractQuotedText(ctx);
  if (!text) {
    return ctx.fail(`Dùng: ${ctx.prefix}dich [ngôn ngữ: vi|en|ja|ko|zh|fr|th...] <văn bản>\nHoặc reply tin nhắn rồi gõ ${ctx.prefix}dich [en]`);
  }
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text.slice(0, 2500))}`;
  const data = await fetchJson(url, { timeoutMs: 12_000 });
  const translated = (data?.[0] || []).map((seg) => seg?.[0] || "").join("");
  const detected = data?.[2] || "auto";
  if (!translated) throw new Error("Không dịch được nội dung này.");
  return ctx.ok(`🌐 Dịch (${detected} → ${target}):\n${translated}`);
}

function convertBufferToMp3(rawBuffer, mime, outMp3) {
  return new Promise(async (resolve, reject) => {
    const rawPath = `${outMp3}.raw`;
    try {
      await fs.writeFile(rawPath, rawBuffer);
      const isPcm = /L16|pcm/i.test(mime || "");
      const args = isPcm
        ? ["-y", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", rawPath, "-c:a", "libmp3lame", "-b:a", "128k", outMp3]
        : ["-y", "-i", rawPath, "-c:a", "libmp3lame", "-b:a", "128k", outMp3];
      const proc = spawn(ffmpegInstaller.path, args, { windowsHide: true });
      let stderr = "";
      proc.stderr.on("data", (d) => { stderr += d.toString(); });
      proc.on("error", reject);
      proc.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg lỗi (${code}): ${stderr.slice(-200)}`));
      });
    } catch (e) {
      reject(e);
    } finally {
      await deleteFile(rawPath);
    }
  });
}

/** !voice [nam|nu|mã ngôn ngữ] <văn bản> (ưu tiên Gemini Pro TTS, dự phòng Google TTS) */
export async function voiceCommand(ctx) {
  let lang = "vi";
  let voiceName = "Aoede";
  let text = ctx.rest.trim();
  const first = (ctx.args[0] || "").toLowerCase();

  if (first === "nam" || first === "male") {
    voiceName = "Charon";
    text = ctx.rest.trim().slice(first.length).trim() || extractQuotedText(ctx);
  } else if (first === "nu" || first === "nữ" || first === "female") {
    voiceName = "Aoede";
    text = ctx.rest.trim().slice(first.length).trim() || extractQuotedText(ctx);
  } else if (LANG_CODES.has(first) && (ctx.args.length > 1 || extractQuotedText(ctx))) {
    lang = first;
    text = ctx.rest.trim().slice(first.length).trim() || extractQuotedText(ctx);
  }

  if (!text) text = extractQuotedText(ctx);
  if (!text) return ctx.fail(`Dùng: ${ctx.prefix}voice [nam|nu|vi|en] <nội dung cần đọc>`);

  const tmpMp3 = path.join(tempDir, `tts_${randomIDTemp()}.mp3`);
  try {
    let synthesized = false;
    if (geminiKey()) {
      try {
        const gemAudio = await generateGeminiTts(text.slice(0, 800), { voiceName });
        await convertBufferToMp3(gemAudio.buffer, gemAudio.mime, tmpMp3);
        synthesized = true;
      } catch {
        // Fallback to Google Translate TTS below
      }
    }

    if (!synthesized) {
      const clipped = text.slice(0, 200);
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${encodeURIComponent(lang)}&client=tw-ob&q=${encodeURIComponent(clipped)}`;
      await safeDownload(ttsUrl, tmpMp3, { maxBytes: 5 * 1024 * 1024 });
    }

    await sendLocalAsVoice(ctx, tmpMp3);
  } finally {
    await deleteFile(tmpMp3);
  }
}

/** !lyria <mô tả bản nhạc> — Sáng tác nhạc không lời AI */
export async function taoNhacCommand(ctx) {
  const prompt = ctx.rest.trim() || extractQuotedText(ctx);
  if (!prompt) return ctx.fail(`Dùng: ${ctx.prefix}lyria <mô tả thể loại, nhạc cụ, tâm trạng bản nhạc>`);

  const tmpMp3 = path.join(tempDir, `lyria_${randomIDTemp()}.mp3`);
  try {
    await ctx.ok("🎵 Đang sáng tác nhạc AI, chờ một chút...");
    try {
      const res = await generateGeminiMusic(prompt);
      await convertBufferToMp3(res.buffer, res.mime, tmpMp3);
    } catch {
      // Fallback to local FFmpeg synth beat when Lyria quota is unavailable
      await generateFallbackMusic(
        { title: prompt.slice(0, 40), style: prompt, lyrics: "", instrumental: true },
        tmpMp3,
      );
    }
    await sendLocalAsVoice(ctx, tmpMp3);
  } catch (error) {
    return ctx.fail(`Không tạo được nhạc AI lúc này. Bạn có thể dùng ${ctx.prefix}nhac hoặc ${ctx.prefix}taonhac.`);
  } finally {
    await deleteFile(tmpMp3);
  }
}
