import fs from "node:fs/promises";
import path from "node:path";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { extractVideoInputMedia } from "../services/ai-video.js";
import { geminiKey } from "../services/gemini.js";
import { extractQuotedText, parseQuoteAttach, safeDownload, sendLocalAsVoice, uploadToZaloCloud } from "../services/net-safe.js";
import {
  analyzeCustomVoiceAudio,
  composeSunoSongPlan,
  findVoiceByIdOrIndex,
  generateGeminiMusic,
  generateSunoMusic,
  getSunoConfig,
  getUserVoiceProfile,
  getVoiceBatch,
  inferVoiceNameFromDesc,
  parseMusicPromptSpec,
  saveSunoConfig,
  saveUserVoiceProfile,
  synthesizeVoiceSampleMp3,
  VOICE_SAMPLE_TEXT,
} from "../services/suno.js";
import { tempDir } from "../utils/io-json.js";
import { extractChoiceText, parseChoiceNumber } from "../utils/choice-picker.js";
import { randomIDTemp } from "../utils/format-util.js";
import { createNowPlayingCard } from "../utils/music-canvas.js";
import { deleteFile } from "../utils/util.js";

const VOICE_PICKER_TTL_MS = 5 * 60_000;
const voicePickerStore = new Map(); // `${botId}:${threadId}:${uid}` -> { page, voices, at }

function voicePickerKey(api, message) {
  return `${api?.getBotId?.() || ""}:${message?.threadId || ""}:${message?.data?.uidFrom || ""}`;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of voicePickerStore) {
    if (now - v.at > VOICE_PICKER_TTL_MS) voicePickerStore.delete(k);
  }
}, VOICE_PICKER_TTL_MS).unref?.();

function extractQuotedAudioUrl(ctx) {
  const media = extractVideoInputMedia(ctx);
  if (media?.url && media.kind === "audio") return media.url;
  const attach = parseQuoteAttach(ctx.message);
  const candidate = String(attach?.href || attach?.url || attach?.voiceUrl || "").trim();
  if (/^https?:\/\//i.test(candidate)) return candidate;
  if (media?.url && /\.(mp3|m4a|wav|ogg|aac|opus)(\?|$)/i.test(media.url)) return media.url;
  return "";
}

async function sendVoiceBatchPreview(ctx, page = 0) {
  const { page: curPage, totalPages, voices } = getVoiceBatch(page);
  const currentProfile = await getUserVoiceProfile(ctx.message?.data?.uidFrom);

  const lines = [
    `🎙️ CHỌN GIỌNG HÁT / ĐỌC NHẠC (Trang ${curPage + 1}/${totalPages})`,
    `• Giọng đang dùng: ${currentProfile.label || currentProfile.voiceName}`,
    `• Câu mẫu: "${VOICE_SAMPLE_TEXT}"`,
    "",
    ...voices.map((v, i) => `${i + 1}. ${v.label} (${v.id}) — ${v.desc}`),
    "",
    `👉 Cách chọn:`,
    `• Nhắn số 1-${voices.length} (vd: 1) để chọn giọng vừa nghe`,
    `• Nhắn "khac" (hoặc ${ctx.prefix}taonhac giong khac) để nghe 4 giọng khác`,
    `• Nhắn "mota <mô tả>" (vd: mota giọng nữ miền Nam ngọt ngào) để tự mô tả giọng`,
    `• Hoặc reply vào một file ghi âm/MP3 + ${ctx.prefix}taonhac giong file để dùng giọng mẫu của bạn`,
  ];

  await ctx.ok(lines.join("\n"));

  voicePickerStore.set(voicePickerKey(ctx.api, ctx.message), {
    page: curPage,
    voices,
    at: Date.now(),
  });

  for (let i = 0; i < voices.length; i++) {
    const v = voices[i];
    const tmpSample = path.join(tempDir, `vsample_${randomIDTemp()}.mp3`);
    try {
      await ctx.ok(`🔊 ${i + 1}. ${v.label} (${v.id}):`);
      await synthesizeVoiceSampleMp3(v.id, tmpSample, { sampleText: VOICE_SAMPLE_TEXT });
      await sendLocalAsVoice(ctx, tmpSample);
    } catch (error) {
      await ctx.fail(`Không phát được mẫu giọng ${v.id}: ${error.message}`);
    } finally {
      await deleteFile(tmpSample);
    }
  }
}

async function applyCustomAudioVoice(ctx, audioUrl) {
  const uid = String(ctx.message?.data?.uidFrom || "default");
  const tmpAudio = path.join(tempDir, `vcustom_${randomIDTemp()}.mp3`);
  try {
    await ctx.ok("🎧 Đang tải và phân tích chất giọng từ file âm thanh của bạn...");
    await safeDownload(audioUrl, tmpAudio, { maxBytes: 15 * 1024 * 1024, timeoutMs: 30_000 });
    const analyzed = await analyzeCustomVoiceAudio(tmpAudio, "audio/mpeg");
    const saved = await saveUserVoiceProfile(uid, {
      mode: "custom_audio",
      voiceName: analyzed.voiceName,
      label: `Giọng từ file mẫu (${analyzed.voiceName})`,
      stylePrompt: analyzed.stylePrompt,
    });
    return ctx.ok([
      `✅ Đã lưu giọng từ file âm thanh của bạn!`,
      `• Đặc điểm nhận diện: ${analyzed.summary}`,
      `• Giọng nền khớp nhất: ${saved.voiceName}`,
      `• Áp dụng ngay cho các lệnh ${ctx.prefix}taonhac tiếp theo.`,
    ].join("\n"));
  } catch (error) {
    return ctx.fail(`Không xử lý được file giọng (${error.message}).`);
  } finally {
    await deleteFile(tmpAudio);
  }
}

async function applyCustomDescVoice(ctx, desc) {
  const cleanDesc = String(desc || "").trim();
  if (cleanDesc.length < 3) {
    return ctx.fail(`Nhập mô tả giọng dài hơn (vd: ${ctx.prefix}taonhac giong mota giọng nữ trầm ấm, chậm rãi).`);
  }
  const uid = String(ctx.message?.data?.uidFrom || "default");
  const voiceName = inferVoiceNameFromDesc(cleanDesc);
  await saveUserVoiceProfile(uid, {
    mode: "custom_desc",
    voiceName,
    label: `Tuỳ chỉnh: ${cleanDesc.slice(0, 40)}`,
    stylePrompt: cleanDesc.slice(0, 180),
  });
  return ctx.ok(`✅ Đã lưu mô tả giọng: "${cleanDesc}" (giọng nền ${voiceName}).\nCác bài ${ctx.prefix}taonhac tiếp theo sẽ dùng giọng này!`);
}

export function isPickingVoice(api, message, raw = "") {
  const key = voicePickerKey(api, message);
  const entry = voicePickerStore.get(key);
  if (!entry) return false;
  if (Date.now() - entry.at > VOICE_PICKER_TTL_MS) {
    voicePickerStore.delete(key);
    return false;
  }
  const text = extractChoiceText(message, raw);
  if (!text) return false;
  if (parseChoiceNumber(message, raw, entry.voices.length) > 0) return true;
  if (/^(?:khac|doi|next|more|khong|khong hailong|khong hai long|chon lai)$/i.test(text)) return true;
  if (/^(?:mota|mô tả)\s*[:\s]\s*.+/i.test(text)) return true;
  return false;
}

export async function handleVoiceChoice(ctx, raw = "") {
  const key = voicePickerKey(ctx.api, ctx.message);
  const entry = voicePickerStore.get(key);
  if (!entry) return;
  const text = extractChoiceText(ctx.message, raw);
  const uid = String(ctx.message?.data?.uidFrom || "default");

  if (/^(?:khac|doi|next|more|khong|khong hailong|khong hai long|chon lai)$/i.test(text)) {
    return sendVoiceBatchPreview(ctx, entry.page + 1);
  }

  const descMatch = /^(?:mota|mô tả)\s*[:\s]\s*(.+)$/i.exec(text);
  if (descMatch) {
    voicePickerStore.delete(key);
    return applyCustomDescVoice(ctx, descMatch[1]);
  }

  const pickedNum = parseChoiceNumber(ctx.message, raw, entry.voices.length);
  if (pickedNum > 0) {
    const chosen = entry.voices[pickedNum - 1];
    voicePickerStore.delete(key);
    await saveUserVoiceProfile(uid, {
      mode: "prebuilt",
      voiceName: chosen.id,
      label: `${chosen.label} (${chosen.id})`,
      stylePrompt: chosen.desc,
    });
    return ctx.ok(`✅ Đã chọn giọng #${pickedNum}: ${chosen.label} (${chosen.id}).\nTừ giờ lệnh ${ctx.prefix}taonhac sẽ dùng giọng này!`);
  }
}

async function handleVoiceSubcommand(ctx, subRaw) {
  const sub = String(subRaw || "").trim();
  const uid = String(ctx.message?.data?.uidFrom || "default");
  const quotedAudio = extractQuotedAudioUrl(ctx);

  if (/^(?:file|audio|mp3|mau)$/i.test(sub) || (!sub && quotedAudio)) {
    if (!quotedAudio) {
      return ctx.fail(`Hãy reply vào một tin nhắn voice hoặc file MP3 rồi gõ ${ctx.prefix}taonhac giong file.`);
    }
    return applyCustomAudioVoice(ctx, quotedAudio);
  }

  if (!sub) {
    return sendVoiceBatchPreview(ctx, 0);
  }

  if (/^(?:khac|doi|next|more)$/i.test(sub)) {
    const entry = voicePickerStore.get(voicePickerKey(ctx.api, ctx.message));
    return sendVoiceBatchPreview(ctx, entry ? entry.page + 1 : 1);
  }

  if (/^\d+$/.test(sub)) {
    const n = Number(sub);
    const entry = voicePickerStore.get(voicePickerKey(ctx.api, ctx.message));
    if (entry && n >= 1 && n <= entry.voices.length) {
      const chosen = entry.voices[n - 1];
      voicePickerStore.delete(voicePickerKey(ctx.api, ctx.message));
      await saveUserVoiceProfile(uid, {
        mode: "prebuilt",
        voiceName: chosen.id,
        label: `${chosen.label} (${chosen.id})`,
        stylePrompt: chosen.desc,
      });
      return ctx.ok(`✅ Đã chọn giọng: ${chosen.label} (${chosen.id}).`);
    }
    return sendVoiceBatchPreview(ctx, Math.max(0, n - 1));
  }

  const descMatch = /^(?:mota|mô tả|custom|tu nhap)\s*[:\s]?\s*(.+)$/i.exec(sub);
  if (descMatch) {
    return applyCustomDescVoice(ctx, descMatch[1]);
  }

  const exactVoice = findVoiceByIdOrIndex(sub);
  if (exactVoice) {
    await saveUserVoiceProfile(uid, {
      mode: "prebuilt",
      voiceName: exactVoice.id,
      label: `${exactVoice.label} (${exactVoice.id})`,
      stylePrompt: exactVoice.desc,
    });
    return ctx.ok(`✅ Đã chọn giọng: ${exactVoice.label} (${exactVoice.id}).`);
  }

  return applyCustomDescVoice(ctx, sub);
}

function buildHelpText(p) {
  return [
    `🎵 TẠO NHẠC AI GIỐNG SUNO.COM (${p}taonhac / ${p}suno)`,
    "",
    `1️⃣ Tạo bài hát nhanh từ ý tưởng:`,
    `• ${p}taonhac một bài pop ballad buồn về mưa Sài Gòn`,
    `• ${p}taonhac instrumental lo-fi chill học bài buổi đêm`,
    "",
    `2️⃣ Nhập trực tiếp Phong cách nhạc - Lời bài hát:`,
    `• ${p}taonhac <phong cách nhạc> - <lời bài hát>`,
    `• Ví dụ: ${p}taonhac lo-fi chill, piano - Đêm nay mưa rơi ngoài hiên...`,
    `• Hoặc chi tiết hơn: ${p}taonhac title: Đêm Mưa | style: v-pop ballad, piano | lyrics: [Verse 1]...`,
    `• Có thể reply vào một đoạn thơ/lời bài hát rồi gõ ${p}taonhac`,
    "",
    `3️⃣ Chọn giọng hát / đọc nhạc (nghe thử 4 giọng mẫu):`,
    `• ${p}taonhac giong — Nghe thử 4 giọng mẫu ("xin chào, tôi là bot của Đỗ Quốc") & chọn`,
    `• ${p}taonhac giong khac — Đổi sang 4 giọng khác nếu chưa hài lòng`,
    `• ${p}taonhac giong mota <mô tả> — Tự mô tả giọng bạn muốn`,
    `• Reply file voice/MP3 + ${p}taonhac giong file — Dùng file giọng mẫu của bạn`,
    "",
    `4️⃣ Chỉ viết lời + gợi ý style Suno (miễn phí, không tốn credit):`,
    `• ${p}taonhac lyrics <ý tưởng bài hát>`,
    "",
    `5️⃣ Cấu hình Suno API (Admin):`,
    `• ${p}taonhac status — Xem trạng thái API`,
    `• ${p}taonhac setkey <API_KEY> [baseUrl] [model] — Lưu khoá Suno API`,
    `• ${p}taonhac provider <sunoapi|suno-api> — Đổi kiểu endpoint Suno`,
  ].join("\n");
}

function toSafeMp3FileName(title) {
  const base = String(title || "suno_music")
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return `${base || "suno_music"}.mp3`;
}

function formatDurationSec(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  if (!s) return "??:??";
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function formatPlanMessage(plan, { header, footer = "" }) {
  const lines = [
    header,
    `• Tên bài: ${plan.title}`,
    `• Style Suno: ${plan.style}`,
    `• Chế độ: ${plan.instrumental ? "Nhạc không lời (Instrumental)" : "Có lời hát (Vocal)"}`,
  ];
  if (plan.lyrics) {
    lines.push("", "📝 Lời bài hát:", plan.lyrics.slice(0, 1400));
  }
  if (footer) lines.push("", footer);
  return lines.join("\n");
}

/**
 * !taonhac / !suno — Tạo bài hát AI có lời, giai điệu và voice giống Suno.com.
 */
export async function taoNhacCommand(ctx) {
  const p = ctx.prefix;
  const raw = ctx.rest.trim();
  const quoted = extractQuotedText(ctx);

  if ((!raw && !quoted) || /^(?:help|huongdan|hd|\?)$/i.test(raw)) {
    return ctx.ok(buildHelpText(p));
  }

  if (/^(?:giong|chongiong|voice)\b/i.test(raw)) {
    return handleVoiceSubcommand(ctx, raw.replace(/^(?:giong|chongiong|voice)\b\s*/i, ""));
  }

  if (/^(?:status|trangthai|info)$/i.test(raw)) {
    const cfg = getSunoConfig();
    const gemReady = Boolean(geminiKey());
    return ctx.ok([
      `🎼 TRẠNG THÁI TẠO NHẠC AI`,
      `• Engine mặc định: ${cfg.apiKey ? `Suno API (${cfg.model})` : (gemReady ? "Gemini AI (gemini.apiKey trong config.json)" : "Chưa có API key")}`,
      `• Gemini API (mặc định): ${gemReady ? "Sẵn sàng (tạo lời + audio/MP3)" : "Chưa cài gemini.apiKey"}`,
      `• Suno API Key (tuỳ chọn): ${cfg.apiKey ? `Đã cài (***${cfg.apiKey.slice(-4)})` : "Chưa cài"}`,
      `• Suno Base URL: ${cfg.baseUrl} (${cfg.provider})`,
    ].join("\n"));
  }

  if (/^setkey\b/i.test(raw)) {
    if (!ctx.isAdmin && !ctx.isOwner) {
      return ctx.fail("Chỉ admin hoặc chủ bot mới được cài Suno API key.");
    }
    const parts = raw.replace(/^setkey\b\s*/i, "").trim().split(/\s+/).filter(Boolean);
    const apiKey = parts[0] || "";
    if (apiKey.length < 8) {
      return ctx.fail(`Dùng: ${p}taonhac setkey <API_KEY> [baseUrl] [model]`);
    }
    const baseUrl = parts[1] && /^https?:\/\//i.test(parts[1]) ? parts[1] : undefined;
    const model = baseUrl ? parts[2] : parts[1];
    const saved = saveSunoConfig({
      apiKey,
      ...(baseUrl ? { baseUrl } : {}),
      ...(model ? { model } : {}),
    });
    return ctx.ok(
      `✅ Đã lưu cấu hình Suno API.\n• Base URL: ${saved.baseUrl}\n• Model: ${saved.model}\n• Provider: ${saved.provider}`,
    );
  }

  if (/^provider\b/i.test(raw)) {
    if (!ctx.isAdmin && !ctx.isOwner) {
      return ctx.fail("Chỉ admin hoặc chủ bot mới được đổi provider Suno.");
    }
    const prov = raw.replace(/^provider\b\s*/i, "").trim().toLowerCase();
    if (prov !== "sunoapi" && prov !== "suno-api") {
      return ctx.fail(`Provider hợp lệ: sunoapi (sunoapi.org / kie.ai) hoặc suno-api (self-hosted).`);
    }
    const saved = saveSunoConfig({ provider: prov });
    return ctx.ok(`✅ Đã chuyển Suno provider sang: ${saved.provider}`);
  }

  const input = raw || quoted;
  const spec = parseMusicPromptSpec(input);
  if (!spec.prompt && !spec.title && !spec.lyrics && quoted) {
    spec.prompt = quoted;
  }

  await ctx.ok("🎼 Đang sáng tác lời bài hát & phong cách nhạc theo yêu cầu...");
  const plan = await composeSunoSongPlan(spec);

  if (spec.lyricsOnly) {
    return ctx.ok(
      formatPlanMessage(plan, {
        header: "✨ BẢN PHÁC THẢO BÀI HÁT SUNO",
        footer: `💡 Gõ ${p}taonhac title: ${plan.title} | style: ${plan.style} để tạo nhạc ngay.`,
      }),
    );
  }

  const sunoConfig = getSunoConfig();
  const hasGemini = Boolean(geminiKey());

  if (!sunoConfig.apiKey && !hasGemini) {
    return ctx.ok(
      formatPlanMessage(plan, {
        header: "✨ ĐÃ TẠO LỜI & STYLE CHUẨN SUNO.COM",
        footer: "⚠️ Chưa cài gemini.apiKey hoặc suno.apiKey trong config.json nên chưa thể xuất file MP3.",
      }),
    );
  }

  const tmpMp3 = path.join(tempDir, `music_${randomIDTemp()}.mp3`);
  let cardPath = "";
  let trackMeta = {
    title: plan.title,
    style: plan.style,
    durationSec: 0,
    audioUrl: "",
    secondaryUrl: "",
    imageUrl: "",
    providerLabel: "GEMINI AI",
  };

  try {
    if (sunoConfig.apiKey) {
      await ctx.ok(`🎧 Đang gửi yêu cầu lên Suno (${sunoConfig.model}) cho bài "${plan.title}"... Vui lòng chờ 30-90 giây.`);
      const tracks = await generateSunoMusic(plan, { sunoConfig });
      const primary = tracks[0];
      const secondary = tracks[1];
      trackMeta = {
        title: primary.title || plan.title,
        style: primary.tags || plan.style,
        durationSec: primary.durationSec || 0,
        audioUrl: primary.audioUrl,
        secondaryUrl: secondary?.audioUrl || "",
        imageUrl: primary.imageUrl || "",
        providerLabel: "SUNO AI",
      };
      await safeDownload(primary.audioUrl, tmpMp3, { maxBytes: 30 * 1024 * 1024, timeoutMs: 45_000 });
    } else {
      const voiceProfile = await getUserVoiceProfile(ctx.message?.data?.uidFrom);
      await ctx.ok(`🎧 Đang dùng Gemini API tạo nhạc & xuất file MP3 cho bài "${plan.title}" (giọng: ${voiceProfile.label || voiceProfile.voiceName})...`);
      const gemRes = await generateGeminiMusic(plan, tmpMp3, { voiceProfile });
      trackMeta.durationSec = gemRes.durationSec || 0;
      trackMeta.providerLabel = gemRes.providerLabel || "AI MUSIC";
    }

    cardPath = await createNowPlayingCard({
      track: {
        title: trackMeta.title,
        artist: `${trackMeta.providerLabel} • ${trackMeta.style.split(",")[0] || "AI Music"}`,
        artworkUrl: trackMeta.imageUrl,
        durationMs: trackMeta.durationSec * 1000,
      },
      provider: trackMeta.providerLabel,
    }).catch(() => "");

    const captionLines = [
      `🎵 ${trackMeta.title}`,
      `• Phong cách: ${trackMeta.style}`,
      ...(trackMeta.durationSec ? [`• Thời lượng: ${formatDurationSec(trackMeta.durationSec)}`] : []),
      ...(trackMeta.audioUrl ? [`• Link MP3: ${trackMeta.audioUrl}`] : []),
      ...(trackMeta.secondaryUrl ? [`• Phiên bản 2: ${trackMeta.secondaryUrl}`] : []),
      ...(plan.lyrics ? ["", "📝 Lời bài hát:", plan.lyrics.slice(0, 900)] : []),
    ];

    if (cardPath) {
      await sendMessageImageNotQuote(ctx.api, {
        msg: captionLines.join("\n"),
        imagePath: cardPath,
        ttl: 0,
      }, ctx.message).catch(async () => {
        await ctx.ok(captionLines.join("\n"));
      });
    } else {
      await ctx.ok(captionLines.join("\n"));
    }

    await sendLocalAsVoice(ctx, tmpMp3);

    const mp3FileName = toSafeMp3FileName(trackMeta.title);
    const stat = await fs.stat(tmpMp3);
    const fileUrl = await uploadToZaloCloud(ctx, tmpMp3);
    await ctx.api.sendFile(ctx.message, fileUrl, 0, mp3FileName, stat.size, "mp3");
  } catch (error) {
    const linkHint = trackMeta.audioUrl ? `\nNghe trực tiếp: ${trackMeta.audioUrl}` : "";
    await ctx.fail(`Không tạo/gửi được file nhạc MP3 (${error.message}).${linkHint}`);
  } finally {
    await deleteFile(tmpMp3);
    if (cardPath) await deleteFile(cardPath);
  }
}
