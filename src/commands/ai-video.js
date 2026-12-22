import fs from "node:fs/promises";
import path from "node:path";
import { buildAiVideo, extractVideoInputMedia } from "../services/ai-video.js";
import { generateAquaAiVideo, getAquaAiActionCost, isAquaAiConfigured } from "../services/video-template.js";
import {
  ALL_VIDEO_SKILLS,
  BUILTIN_VIDEO_SKILLS,
  getEnabledVideoSkills,
  getOpenMontageStats,
  readOpenMontageSkillDoc,
  searchLocalVideoSkills,
  searchRemoteSkills,
  toggleVideoSkill,
} from "../services/video-skills.js";
import { extractQuotedText, safeDownload, sendLocalVideoViaZalo } from "../services/net-safe.js";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { deleteFile } from "../utils/util.js";

function buildHelpText(p) {
  return [
    `🎬 HƯỚNG DẪN TẠO VIDEO AI (${p}taovideo / ${p}videonhac)`,
    "",
    `1️⃣ Tạo video tự nhập phong cách, bố cục, cảnh vật, nhân vật:`,
    `• ${p}taovideo <mô tả tự do>`,
    `• Hoặc nhập theo mục: ${p}taovideo phongcach: chân thật | bocuc: 9:16 dọc | canhvat: cánh đồng lúa chín vàng | nhanvat: cô gái áo dài | thoai: (nếu cần)`,
    `• Lưu ý: Không viết câu thoại / lời bình -> video sẽ không chèn giọng đọc.`,
    "",
    `2️⃣ Tạo video từ 1 hoặc 2 ảnh (ảnh đầu / ảnh cuối):`,
    `• Reply vào 1 ảnh (hoặc gửi kèm 1-2 ảnh / link ảnh) + ${p}taovideo <mô tả chuyển động>`,
    `• Hỗ trợ thêm tỷ lệ 9:16 (mặc định) hoặc 16:9 trong mô tả.`,
    `• Ví dụ: Reply ảnh -> ${p}taovideo 16:9 cô gái mỉm cười bước đi giữa cánh đồng hoa`,
    "",
    `3️⃣ Tạo video theo nhạc từ file MP3:`,
    `• Tải lên file .mp3, reply vào file đó + ${p}taovideo <mô tả cảnh vật, nhân vật...> (hoặc ${p}videonhac <mô tả>)`,
    `• Ví dụ: Reply file mp3 -> ${p}taovideo hãy giúp tôi tạo video từ file nhạc này khớp với từng chuyển động, có lời đi kèm khi nói. phong cảnh ở một vùng quê có đàn chim làm tổ trên ngọn cây, có những đứa trẻ đang nô đùa dưới gốc đa`,
    "",
    `4️⃣ Hệ thống OpenMontage Video Skills (${p}taovideo skills — LUÔN BẬT):`,
    `• ${p}taovideo skills — Xem toàn bộ ${ALL_VIDEO_SKILLS.length} skills OpenMontage đang chạy mặc định`,
    `• ${p}taovideo skill info <tên> — Xem chi tiết hướng dẫn của một skill`,
    `• ${p}taovideo skill find <từ khoá> — Tìm skill trong OpenMontage & GitHub / skills.sh`,
  ].join("\n");
}

async function handleSkillsSubcommand(ctx, subRaw) {
  const threadId = ctx.message?.threadId || "default";
  const sub = String(subRaw || "").trim();

  if (!sub || /^list$/i.test(sub)) {
    const enabled = await getEnabledVideoSkills(threadId);
    const stats = getOpenMontageStats();
    const lines = [
      `🧩 OPENMONTAGE VIDEO SKILLS (${enabled.size}/${ALL_VIDEO_SKILLS.length} — LUÔN BẬT):`,
    ];
    for (let i = 0; i < BUILTIN_VIDEO_SKILLS.length; i++) {
      const sk = BUILTIN_VIDEO_SKILLS[i];
      const mark = enabled.has(sk.id) ? "✅" : "⏸️";
      lines.push(`${i + 1}. ${mark} ${sk.name} (${sk.source})\n   • ${sk.desc}`);
    }
    lines.push(
      `\n📦 OpenMontage GitHub Suite (${stats.total} skills — Always ON):`,
      `• core: ${stats.byCategory.core || 0} | creative: ${stats.byCategory.creative || 0} | meta: ${stats.byCategory.meta || 0} | pipelines: ${stats.byCategory.pipelines || 0} | agent-skills: ${stats.byCategory["agent-skills"] || 0}`,
      `\nDùng:`,
      `• ${ctx.prefix}taovideo skill find <từ_khoá> (tìm trong OpenMontage & skills.sh)`,
      `• ${ctx.prefix}taovideo skill info <tên_skill> (xem chi tiết skill)`,
    );
    return ctx.ok(lines.join("\n"));
  }

  const infoMatch = /^(?:info|view|doc|xem)\s+(.+)$/i.exec(sub);
  if (infoMatch) {
    const doc = await readOpenMontageSkillDoc(infoMatch[1].trim(), 1500);
    if (!doc) {
      return ctx.fail(`Không tìm thấy tài liệu skill "${infoMatch[1].trim()}" trong OpenMontage.`);
    }
    return ctx.ok(`📘 ${doc.skill.id} (${doc.skill.category})\n\n${doc.content}`);
  }

  const findMatch = /^(?:find|tim|search)\s+(.+)$/i.exec(sub);
  if (findMatch) {
    const query = findMatch[1].trim();
    const localResults = searchLocalVideoSkills(query, 8);
    const remoteResults = await searchRemoteSkills(query);
    if (!localResults.length && !remoteResults.length) {
      return ctx.fail(`Không tìm thấy skill phù hợp cho "${query}".`);
    }
    const lines = [`🔍 Kết quả tìm skill cho "${query}":`];
    if (localResults.length) {
      lines.push(`\n✅ Đang tích hợp sẵn (Always ON):`);
      for (const s of localResults) {
        lines.push(`• ${s.id} — ${s.desc}`);
      }
    }
    if (remoteResults.length) {
      lines.push(`\n🌐 Trên skills.sh / GitHub:`);
      for (const r of remoteResults) {
        lines.push(`• ${r.name}${r.installs ? ` (${r.installs})` : ""}\n  ${r.source}`);
      }
    }
    return ctx.ok(lines.join("\n"));
  }

  const toggleMatch = /^(on|off|bat|tat)\s+(.+)$/i.exec(sub);
  if (toggleMatch) {
    const enable = /^(on|bat)$/i.test(toggleMatch[1]);
    const res = await toggleVideoSkill(threadId, toggleMatch[2], enable);
    if (!res) return ctx.fail(`Không tìm thấy skill "${toggleMatch[2]}". Gõ ${ctx.prefix}taovideo skills để xem danh sách.`);
    if (!enable) {
      return ctx.ok(`✅ Skill **${res.skill.name}** thuộc bộ OpenMontage và luôn được bật mặc định trong mọi lệnh tạo video.`);
    }
    return ctx.ok(`✅ Skill **${res.skill.name}** đang bật (Always ON).`);
  }

  return ctx.fail(`Dùng: ${ctx.prefix}taovideo skills | ${ctx.prefix}taovideo skill info <tên> | ${ctx.prefix}taovideo skill find <từ khoá>`);
}

function normalizeMediaUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.replace(/\\\//g, "/").trim();
  return /^https?:\/\//i.test(cleaned) ? cleaned : "";
}

function safeJsonObj(val) {
  if (!val) return {};
  if (typeof val === "object") return val;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function pickBestUrlFromObj(obj) {
  if (!obj || typeof obj !== "object") return "";
  const params = safeJsonObj(obj.params);
  const candidates = [
    obj.hdUrl, obj.normalUrl, obj.fileUrl, obj.href, obj.url, obj.thumb,
    params.hd, params.fileUrl, params.href, params.url,
  ];
  for (const c of candidates) {
    const clean = normalizeMediaUrl(c);
    if (clean) return clean;
  }
  return "";
}

function isAudioUrlHint(url = "", fileName = "") {
  return /\.(mp3|m4a|wav|ogg|aac|flac|opus)(?:$|\?)/i.test(`${url} ${fileName}`);
}

function isVideoUrlHint(url = "", fileName = "") {
  return /\.(mp4|mov|webm|mkv|avi)(?:$|\?)/i.test(`${url} ${fileName}`);
}

function extractAquaAiVideoInputs(ctx, rawText = "") {
  const data = ctx?.message?.data || {};
  const images = [];
  const pushImg = (url, fileName = "") => {
    const clean = normalizeMediaUrl(url);
    if (!clean || isAudioUrlHint(clean, fileName) || isVideoUrlHint(clean, fileName)) return;
    if (!images.includes(clean)) images.push(clean);
  };

  if (Array.isArray(data.attachments)) {
    for (const att of data.attachments) {
      const u = pickBestUrlFromObj(att);
      if (u) pushImg(u, att?.title || att?.fileName || att?.name || "");
    }
  }
  if (data.content && typeof data.content === "object") {
    pushImg(pickBestUrlFromObj(data.content), data.content?.title || data.content?.fileName || "");
  }
  if (data.quote) {
    const qAttach = safeJsonObj(data.quote.attach);
    if (Array.isArray(qAttach.list)) {
      for (const item of qAttach.list) {
        pushImg(pickBestUrlFromObj(item), item?.title || item?.fileName || "");
      }
    }
    pushImg(pickBestUrlFromObj(qAttach), qAttach?.title || qAttach?.fileName || "");
    const qUrlMatches = String(data.quote.msg || "").match(/https?:\/\/[^\s]+/gi) || [];
    for (const u of qUrlMatches) pushImg(u);
  }

  let cleanedPrompt = String(rawText || "");
  const inlineUrls = cleanedPrompt.match(/https?:\/\/[^\s]+/gi) || [];
  for (const u of inlineUrls) {
    if (/\.(jpe?g|png|webp)(?:$|\?)/i.test(u)) {
      pushImg(u);
      cleanedPrompt = cleanedPrompt.replace(u, " ");
    }
  }

  let aspectRatio = "9:16";
  if (/(?:^|\s)(?:16:9|ngang)(?=\s|$)/i.test(cleanedPrompt)) {
    aspectRatio = "16:9";
    cleanedPrompt = cleanedPrompt.replace(/(?:^|\s)(?:16:9|ngang)(?=\s|$)/gi, " ");
  } else if (/(?:^|\s)(?:9:16|doc|dọc)(?=\s|$)/i.test(cleanedPrompt)) {
    aspectRatio = "9:16";
    cleanedPrompt = cleanedPrompt.replace(/(?:^|\s)(?:9:16|doc|dọc)(?=\s|$)/gi, " ");
  }

  cleanedPrompt = cleanedPrompt.replace(/\s+/g, " ").trim();
  return { images: images.slice(0, 2), cleanedPrompt, aspectRatio };
}

const VIDEO_CONFIRM_TTL_MS = 5 * 60_000;
const pendingVideoConfirmStore = new Map();
const VIDEO_AGREE_RE = /^(?:co|có|dong y|đồng ý|ok|oke|okay|yes|y|lam|làm|tiep tuc|tiếp tục|trien|triển|duyet|duyệt)$/i;
const VIDEO_DECLINE_RE = /^(?:khong|không|k|ko|huy|huỷ|cancel|no|n|thoi|thôi|bo|bỏ)$/i;

function videoConfirmKey(api, message) {
  const botId = String(api?.getBotId?.() || "main");
  const threadId = String(message?.threadId || "default");
  const uid = String(message?.data?.uidFrom || "unknown");
  return `${botId}:${threadId}:${uid}`;
}

function getActivePendingVideoConfirm(api, message) {
  const key = videoConfirmKey(api, message);
  const entry = pendingVideoConfirmStore.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > VIDEO_CONFIRM_TTL_MS) {
    pendingVideoConfirmStore.delete(key);
    return null;
  }
  return { key, entry };
}

function sanitizeVideoError(error) {
  const raw = error?.message || String(error || "Lỗi không xác định");
  return raw
    .replace(/https?:\/\/[^\s)]+/gi, "hệ thống")
    .replace(/\b(?:aquaai\.vn|Aqua\s*AI|bovitonai\.shop|motionaistudio\.cloud)\b/gi, "hệ thống")
    .replace(/\bcoins?\b/gi, "token");
}

async function executeAquaAiVideoJob(ctx, { prompt, aspectRatio, imageUrl, endImageUrl, modeDesc }) {
  await ctx.ok(`🎬 Đang tạo video AI (${modeDesc}, ${aspectRatio})... Vui lòng đợi trong giây lát!`);

  try {
    const result = await generateAquaAiVideo({
      prompt,
      aspectRatio,
      imageUrl,
      endImageUrl,
    });
    const caption = `🎬 Video AI (${modeDesc}, ${aspectRatio})`;
    if (result?.filePath) {
      try {
        await sendLocalVideoViaZalo(ctx, result.filePath, {
          caption,
          totalSize: result.totalSize || 0,
          cacheKey: result.jobId ? `aqua:${result.jobId}` : null,
        });
      } finally {
        deleteFile(result.filePath);
      }
    } else if (result?.videoUrl) {
      await ctx.ok(`${caption}: ${result.videoUrl}`);
    }
  } catch (error) {
    return ctx.fail(`Tạo video thất bại: ${sanitizeVideoError(error)}`);
  }
}

/** Checks if a non-command message is a confirmation reply for pending ^taovideo cost. */
export function isConfirmingAquaVideo(api, message, raw = "") {
  const active = getActivePendingVideoConfirm(api, message);
  if (!active) return false;
  const text = String(raw || "").trim().replace(/[.!?]+$/g, "").trim();
  if (!text) return false;
  return VIDEO_AGREE_RE.test(text) || VIDEO_DECLINE_RE.test(text);
}

/** Handles the user's yes/no reply for pending ^taovideo cost confirmation. */
export async function handleAquaVideoConfirmation(ctx, raw = "") {
  const active = getActivePendingVideoConfirm(ctx.api, ctx.message);
  if (!active) return;
  const { key, entry } = active;
  pendingVideoConfirmStore.delete(key);

  const text = String(raw || "").trim().replace(/[.!?]+$/g, "").trim();
  if (VIDEO_DECLINE_RE.test(text)) {
    return ctx.ok("Đã huỷ tạo video AI.");
  }
  if (!VIDEO_AGREE_RE.test(text)) return;

  return executeAquaAiVideoJob(ctx, entry);
}

function detectDownloadedKind(hintKind, contentType, fileName) {
  const ct = String(contentType || "").toLowerCase();
  if (ct.startsWith("image/")) return "image";
  if (ct.startsWith("audio/") || ct.includes("mp3") || ct.includes("mpeg")) return "audio";
  if (hintKind === "image" || hintKind === "audio") return hintKind;
  if (/\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(fileName || "")) return "audio";
  if (/\.(jpe?g|png|webp|gif)$/i.test(fileName || "")) return "image";
  return "unknown";
}

/**
 * !taovideo / !videonhac [mô tả...] (hỗ trợ reply ảnh hoặc file mp3)
 */
export async function taoVideoCommand(ctx) {
  const p = ctx.prefix;
  let raw = ctx.rest.trim();
  const isMusicSub = /^(?:nhac|music|mp3)\b/i.test(raw);
  if (isMusicSub) {
    raw = raw.replace(/^(?:nhac|music|mp3)\b\s*/i, "").trim();
  }
  const cmdName = String(ctx.command || "").toLowerCase();
  const requireAudio = isMusicSub || cmdName === "videonhac" || cmdName === "mvai";

  const quotedText = extractQuotedText(ctx);
  const promptText = raw || quotedText;
  const mediaSource = extractVideoInputMedia(ctx);

  if ((!promptText && !mediaSource) || /^(?:help|huongdan|hd|\?)$/i.test(raw)) {
    return ctx.ok(buildHelpText(p));
  }

  if (/^skills?\b/i.test(raw)) {
    return handleSkillsSubcommand(ctx, raw.replace(/^skills?\b\s*/i, ""));
  }

  if (!requireAudio && mediaSource?.kind !== "audio" && isAquaAiConfigured()) {
    const { images, cleanedPrompt, aspectRatio } = extractAquaAiVideoInputs(ctx, raw);
    const finalPrompt =
      cleanedPrompt ||
      quotedText ||
      (images.length ? "Tạo video chuyển động chân thật tự nhiên từ bức ảnh này" : "");

    if (!finalPrompt) {
      return ctx.ok(buildHelpText(p));
    }

    const modeDesc = images.length >= 2
      ? "từ ảnh đầu & ảnh cuối"
      : images.length === 1
        ? "từ ảnh đầu"
        : "từ prompt";
    const { tokens } = await getAquaAiActionCost("video");
    pendingVideoConfirmStore.set(videoConfirmKey(ctx.api, ctx.message), {
      prompt: finalPrompt,
      aspectRatio,
      imageUrl: images[0] || "",
      endImageUrl: images[1] || "",
      modeDesc,
      tokens,
      at: Date.now(),
    });
    return ctx.ok(
      `💰 Tạo video AI (${modeDesc}, ${aspectRatio}) cần ${tokens} token.\nTrả lời "đồng ý" (hoặc "có" / "ok") để bắt đầu tạo, hoặc "không" / "huỷ" để bỏ qua.`,
    );
  }

  let downloadedPath = "";
  let referenceImage = null;
  let musicAudio = null;

  try {
    if (mediaSource?.url) {
      const ext = path.extname(mediaSource.fileName || "") || (mediaSource.kind === "audio" ? ".mp3" : ".jpg");
      downloadedPath = path.join(tempDir, `aiv_in_${randomIDTemp()}${ext}`);
      const dl = await safeDownload(mediaSource.url, downloadedPath, { maxBytes: 25 * 1024 * 1024, timeoutMs: 45_000 });
      const kind = detectDownloadedKind(mediaSource.kind, dl.contentType, mediaSource.fileName);
      if (kind === "image") {
        const buf = await fs.readFile(downloadedPath);
        referenceImage = {
          filePath: downloadedPath,
          base64: buf.toString("base64"),
          mime: (dl.contentType || "image/jpeg").split(";")[0],
        };
      } else if (kind === "audio") {
        musicAudio = { filePath: downloadedPath, fileName: mediaSource.fileName || "music.mp3" };
      }
    }

    if (requireAudio && !musicAudio) {
      return ctx.fail(`Hãy reply vào một file nhạc (.mp3 / .m4a / voice) rồi nhập ${p}videonhac <mô tả video>.`);
    }

    const finalPrompt =
      promptText ||
      (referenceImage
        ? "Tạo video chuyển động chân thật tự nhiên từ bức ảnh này"
        : "Tạo video AI phong cảnh đẹp chuyển động mượt mà");

    const modeLabel = musicAudio
      ? "video AI khớp nhịp nhạc MP3"
      : referenceImage
        ? "video AI từ ảnh mẫu"
        : "video AI theo mô tả";
    await ctx.ok(`🎬 Đang tạo ${modeLabel}, vui lòng chờ trong giây lát...`);

    const res = await buildAiVideo(finalPrompt, {
      referenceImage,
      musicAudio,
      threadId: ctx.message?.threadId || "default",
    });
    try {
      const title = res.storyboard?.title || "Video AI";
      const engines = [
        res.usedImageEngines?.length ? `Ảnh: ${res.usedImageEngines.join(", ")}` : "",
        res.usedMotionEngines?.length ? `Chuyển động: ${res.usedMotionEngines.join(", ")}` : "",
        res.usedVoiceEngines?.length ? `Giọng đọc: ${res.usedVoiceEngines.join(", ")}` : "",
      ].filter(Boolean).join(" | ");
      const highlighted = res.highlightedSkills?.length
        ? `\n🎯 Trọng tâm tự động: ${res.highlightedSkills.slice(0, 5).join(", ")}`
        : "";
      const skillBadge = res.activeSkills?.length
        ? `\n🧩 Skills: OpenMontage (${res.activeSkills.length} skills — Always ON)${highlighted}`
        : "";
      const caption = `🎬 ${title}${engines ? `\n⚙️ ${engines}` : ""}${skillBadge}`;

      if (res.finalSizeMB <= 24) {
        await sendLocalVideoViaZalo(ctx, res.finalMp4, { caption });
      } else {
        await ctx.ok(
          `📦 Video nặng ${res.finalSizeMB.toFixed(1)}MB (vượt giới hạn 24MB của Zalo), bot sẽ gửi tách thành ${res.clipPaths.length} đoạn nhé!`,
        );
        for (let i = 0; i < res.clipPaths.length; i++) {
          await sendLocalVideoViaZalo(ctx, res.clipPaths[i], {
            caption: `🎬 ${title} — Phần ${i + 1}/${res.clipPaths.length}${i === 0 && engines ? `\n⚙️ ${engines}` : ""}`,
            durationMs: (res.clipDurations[i] || 5) * 1000,
          });
        }
      }
    } finally {
      if (res?.jobDir) await fs.rm(res.jobDir, { recursive: true, force: true }).catch(() => {});
    }
  } finally {
    if (downloadedPath) await fs.rm(downloadedPath, { force: true }).catch(() => {});
  }
}
