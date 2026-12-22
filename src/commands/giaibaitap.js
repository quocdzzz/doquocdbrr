import fs from "node:fs/promises";
import path from "node:path";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { deleteFile, noJxl } from "../utils/util.js";
import {
  extractMediaUrl,
  extractQuotedText,
  parseQuoteAttach,
  safeDownload,
  uploadToZaloCloud,
} from "../services/net-safe.js";
import { solveDocxBuffer, buildSolvedDocxFromText, HOMEWORK_EXPLANATION_RULES } from "../services/docx-solver.js";
import { extractHomeworkFromBuffer } from "../services/file-homework-extractor.js";
import { askGeminiText, geminiKey, HOMEWORK_GEMINI_MODELS } from "../services/gemini.js";
import { openaiKey } from "../services/openai.js";

const PENDING_TTL_MS = 2 * 60_000;
const RECENT_FILE_TTL_MS = 10 * 60_000;
const pendingFileRequests = new Map(); // `${threadId}:${uid}` -> expiresAt
const recentFilesByThread = new Map(); // threadId -> { url, fileName, at }

function pendingKey(message) {
  return `${message?.threadId || ""}:${message?.data?.uidFrom || ""}`;
}

export function isWaitingDocx(message) {
  const key = pendingKey(message);
  const exp = pendingFileRequests.get(key);
  if (!exp) return false;
  if (Date.now() > exp) {
    pendingFileRequests.delete(key);
    return false;
  }
  return true;
}

export const isWaitingHomeworkFile = isWaitingDocx;

function normalizeUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.replace(/\\\//g, "/").trim();
  if (!/^https?:\/\//i.test(cleaned)) return "";
  try {
    return noJxl(decodeURIComponent(cleaned));
  } catch {
    return noJxl(cleaned);
  }
}

function inferFileName(attach, url, fallback = "baitap") {
  const candidate = String(attach?.title || attach?.fileName || attach?.name || "").trim();
  if (candidate && !/^https?:\/\//i.test(candidate)) return candidate;
  try {
    const pathname = new URL(url).pathname;
    const base = path.basename(pathname);
    if (base && base.includes(".")) return decodeURIComponent(base);
  } catch {
    // ignore invalid URL
  }
  return fallback;
}

function safeParseJsonObj(val) {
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

function pickUrlFromObj(obj) {
  if (!obj || typeof obj !== "object") return "";
  const params = safeParseJsonObj(obj.params);
  for (const candidate of [
    obj.href,
    obj.fileUrl,
    obj.url,
    obj.hdUrl,
    obj.normalUrl,
    obj.videoUrl,
    obj.voiceUrl,
    obj.m4aUrl,
    obj.thumb,
    params.fileUrl,
    params.href,
    params.url,
    params.hd,
  ]) {
    const u = normalizeUrl(candidate);
    if (u) return u;
  }
  return "";
}

/** Extracts { url, fileName } from direct file/media message, quoted message, or URL in command args. */
export function extractFileSource(message, rest = "") {
  const urlMatch = /(?:https?:\/\/)[^\s]+/i.exec(rest || "");
  if (urlMatch) {
    const url = normalizeUrl(urlMatch[0]);
    return { url, fileName: inferFileName(null, url) };
  }

  const content = message?.data?.content;
  if (content && typeof content === "object") {
    const url = pickUrlFromObj(content);
    if (url) return { url, fileName: inferFileName(content, url) };
  }

  const firstAtt = Array.isArray(message?.data?.attachments) ? message.data.attachments[0] : null;
  if (firstAtt && typeof firstAtt === "object") {
    const url = pickUrlFromObj(firstAtt);
    if (url) return { url, fileName: inferFileName(firstAtt, url) };
  }

  const quote = message?.data?.quote;
  if (quote) {
    const attach = quote.attach ? safeParseJsonObj(quote.attach) : parseQuoteAttach(message);
    const url = pickUrlFromObj(attach);
    if (url) return { url, fileName: inferFileName(attach, url) };

    const qUrl = /(?:https?:\/\/)[^\s]+/i.exec(String(quote.msg || ""))?.[0];
    if (qUrl) {
      const nUrl = normalizeUrl(qUrl);
      return { url: nUrl, fileName: inferFileName(attach, nUrl) };
    }
  }

  return null;
}

export const extractDocxSource = extractFileSource;

/** Records any file or media sent in the thread so a follow-up command without quote still finds it. */
export function recordRecentFileMessage(message) {
  const threadId = String(message?.threadId || "");
  if (!threadId) return;
  const source = extractFileSource(message, "");
  if (!source) return;
  const msgType = String(message?.data?.msgType || "");
  const hasExt = Boolean(path.extname(source.fileName || ""));
  const isMediaOrFile =
    hasExt ||
    msgType === "share.file" ||
    msgType === "chat.photo" ||
    msgType === "chat.video.msg" ||
    msgType === "chat.voice";
  if (!isMediaOrFile) return;
  recentFilesByThread.set(threadId, { ...source, at: Date.now() });
}

export function getRecentFile(threadId) {
  const key = String(threadId || "");
  const entry = recentFilesByThread.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > RECENT_FILE_TTL_MS) {
    recentFilesByThread.delete(key);
    return null;
  }
  return { url: entry.url, fileName: entry.fileName };
}

export const getRecentDocx = getRecentFile;

function buildOutputFileName(originalName) {
  const clean = path.basename(String(originalName || "baitap.docx")).replace(/[<>:"/\\|?*\x00-\x1F]/g, "_");
  const ext = path.extname(clean).toLowerCase();
  const stem = ext ? clean.slice(0, -ext.length) : clean;
  return `${stem || "baitap"}_dalgiai.docx`;
}

const TEXT_HOMEWORK_SYSTEM_PROMPT = `Bạn là giáo viên / chuyên gia giải bài tập mọi môn học (Toán, Lý, Hóa, Sinh, Sử, Địa, Văn, Anh, Tin học, Kinh tế, GDCD...).
Nhiệm vụ: Đọc kỹ toàn bộ đề bài từ văn bản, hình ảnh, file PDF, Word, Excel, PowerPoint, mã nguồn hoặc âm thanh/video; nhận diện đúng dạng bài và giải CHÍNH XÁC 100%, PHÂN TÍCH SÂU, GIẢI THÍCH CỤ THỂ DỄ HIỂU cho người học.

${HOMEWORK_EXPLANATION_RULES}

Định dạng trình bày rõ ràng, thân thiện để đọc trên tin nhắn Zalo (không dùng markdown phức tạp như ** hay #):
Với mỗi câu hỏi trong đề, trình bày đầy đủ theo cấu trúc:
📌 Câu ... [Dạng: Trắc nghiệm A/B/C/D | Đúng/Sai | Trả lời ngắn | Tự luận]
✅ Đáp án chốt: ...
🔍 Phân tích đề & Kiến thức áp dụng: ...
📝 Lời giải chi tiết từng bước:
• Bước 1: ...
• Bước 2: ...
💡 Giải thích rõ & Lưu ý (vì sao chọn đáp án này, vì sao các phương án khác sai, kiểm tra lại điều kiện/đơn vị): ...`;

async function solveDocxBufferAndReply(ctx, inputBuffer, fileName, solveBufferFn = solveDocxBuffer) {
  const id = randomIDTemp();
  const outFileName = buildOutputFileName(fileName);
  const outPath = path.join(tempDir, `gbt_out_${id}_${outFileName}`);
  try {
    const { buffer, stats } = await solveBufferFn(inputBuffer);
    await fs.writeFile(outPath, buffer);
    const fileUrl = await uploadToZaloCloud(ctx, outPath);
    await ctx.api.sendFile(ctx.message, fileUrl, 0, outFileName, buffer.length, "docx");

    const lines = [
      `✅ Đã giải xong bài tập trong "${fileName}"!`,
      `• Trắc nghiệm A/B/C/D (bôi vàng): ${stats.mcq} câu`,
      `• Trắc nghiệm Đúng/Sai (bôi vàng): ${stats.tf} ý`,
      ...(stats.shortAnswer > 0 ? [`• Trả lời ngắn / điền khuyết: ${stats.shortAnswer} câu`] : []),
      ...(stats.essay > 0 ? [`• Tự luận (phân tích & giải chi tiết): ${stats.essay} câu`] : []),
      ...(stats.inserted > 0 ? [`• Câu hỏi ảnh / khác: ${stats.inserted} câu`] : []),
      ...(stats.explained > 0 ? [`• Đã chèn giải thích chi tiết: ${stats.explained} câu`] : []),
      `📎 File đã giải: ${outFileName}`,
    ];
    if (stats.total === 0) {
      lines.push("⚠️ Không nhận diện được câu hỏi nào để giải trong file này.");
    }
    return ctx.ok(lines.join("\n"));
  } finally {
    await deleteFile(outPath);
  }
}

async function sendSolvedTextAsDocx(ctx, answerText, { originalName = "baitap", label = "" } = {}) {
  const id = randomIDTemp();
  const outFileName = buildOutputFileName(originalName);
  const outPath = path.join(tempDir, `gbt_out_${id}_${outFileName}`);
  try {
    const buffer = await buildSolvedDocxFromText(answerText, {
      title: "BÀI GIẢI CHI TIẾT",
      sourceName: originalName !== "baitap" ? originalName : label,
    });
    await fs.writeFile(outPath, buffer);
    const fileUrl = await uploadToZaloCloud(ctx, outPath);
    await ctx.api.sendFile(ctx.message, fileUrl, 0, outFileName, buffer.length, "docx");
    const desc = label ? `${label}${originalName && originalName !== "baitap" ? ` - ${originalName}` : ""}` : originalName;
    return ctx.ok(`✅ Đã giải xong bài tập (${desc})!\n📎 File đã giải: ${outFileName}`);
  } finally {
    await deleteFile(outPath);
  }
}

async function processAnyFileHomework(ctx, source, { textPrompt = "", solveBufferFn = solveDocxBuffer } = {}) {
  if (!geminiKey() && !openaiKey()) {
    return ctx.fail("Chưa cài gemini.apiKey hoặc openai.apiKey trong config.json nên chưa thể giải bài tập.");
  }

  await ctx.ok(`⏳ Đang tải và nhận dạng file "${source.fileName || "bài tập"}", phân tích & giải chi tiết chuẩn xác...`).catch(() => {});

  const id = randomIDTemp();
  const ext = path.extname(source.fileName || "").toLowerCase().replace(/[^a-z0-9.]/g, "");
  const inPath = path.join(tempDir, `gbt_in_${id}${ext || ".bin"}`);

  try {
    const dl = await safeDownload(source.url, inPath, { maxBytes: 25 * 1024 * 1024, timeoutMs: 60_000 });
    const buffer = await fs.readFile(inPath);
    const extracted = await extractHomeworkFromBuffer(buffer, {
      fileName: source.fileName,
      contentType: dl.contentType,
    });

    if (extracted.kind === "docx") {
      return await solveDocxBufferAndReply(ctx, buffer, extracted.fileName || source.fileName, solveBufferFn);
    }

    const promptParts = [];
    if (extracted.textContent) {
      promptParts.push(
        `Nội dung trích xuất từ file "${source.fileName}" (${extracted.label}):\n\n${extracted.textContent}`,
      );
    }
    if (textPrompt) {
      promptParts.push(`Yêu cầu / nội dung kèm theo từ người dùng:\n${textPrompt}`);
    }
    if (!promptParts.length) {
      promptParts.push(
        `Hãy đọc kỹ toàn bộ nội dung trong file "${source.fileName || "đề bài"}" (${extracted.label}), nhận diện từng câu hỏi và giải chi tiết từng bước thật rõ ràng, kiểm tra chéo để đảm bảo chính xác 100%.`,
      );
    }

    const answer = await askGeminiText(promptParts.join("\n\n"), {
      system: TEXT_HOMEWORK_SYSTEM_PROMPT,
      parts: extracted.parts,
      models: HOMEWORK_GEMINI_MODELS,
      timeoutMs: 120_000,
      maxOutputTokens: 16384,
      temperature: 0.1,
    });

    return await sendSolvedTextAsDocx(ctx, answer, {
      originalName: source.fileName || "baitap",
      label: extracted.label,
    });
  } catch (error) {
    return ctx.fail(`Không thể giải file "${source.fileName || ""}": ${error.message || "Lỗi không xác định"}`);
  } finally {
    await deleteFile(inPath);
  }
}

async function processTextOnlyHomework(ctx, textPrompt) {
  if (!geminiKey() && !openaiKey()) {
    return ctx.fail("Chưa cài gemini.apiKey hoặc openai.apiKey trong config.json nên chưa thể giải bài tập.");
  }
  await ctx.ok("⏳ Đang phân tích đề bài và xuất file bài giải chi tiết, chờ một chút nhé...").catch(() => {});

  try {
    const answer = await askGeminiText(
      `Hãy nhận diện dạng bài và giải chi tiết từng bước, giải thích rõ ràng và kiểm tra chéo để đảm bảo chính xác 100% bài tập sau:\n\n${textPrompt}`,
      {
        system: TEXT_HOMEWORK_SYSTEM_PROMPT,
        models: HOMEWORK_GEMINI_MODELS,
        timeoutMs: 90_000,
        maxOutputTokens: 16384,
        temperature: 0.1,
      },
    );

    return await sendSolvedTextAsDocx(ctx, answer, {
      originalName: "baitap.docx",
      label: "Đề văn bản",
    });
  } catch (error) {
    return ctx.fail(`Không thể giải bài tập: ${error.message || "Lỗi không xác định"}`);
  }
}

/** !giaibaitap (nhận dạng mọi loại file: Word, PDF, Excel, PowerPoint, Ảnh, Audio, Video, Code/Text, ZIP | hoặc nhập/reply đề trực tiếp) */
export async function giaiBaiTapCommand(ctx) {
  const directSource = extractFileSource(ctx.message, ctx.rest);
  const mediaUrl = !directSource ? extractMediaUrl(ctx) : "";
  const recentSource = !directSource && !mediaUrl ? getRecentFile(ctx.message?.threadId) : null;
  const fileSource = directSource || (mediaUrl ? { url: mediaUrl, fileName: inferFileName(null, mediaUrl, "baitap") } : recentSource);

  const quotedText = extractQuotedText(ctx);
  const rawRest = String(ctx.rest || "").trim();
  const restWithoutUrl = rawRest.replace(/(?:https?:\/\/)[^\s]+/gi, "").trim();
  const textPrompt = quotedText && restWithoutUrl ? `${quotedText}\n\nYêu cầu thêm: ${restWithoutUrl}` : restWithoutUrl || quotedText;

  if (fileSource) {
    pendingFileRequests.delete(pendingKey(ctx.message));
    recentFilesByThread.delete(String(ctx.message?.threadId || ""));
    return processAnyFileHomework(ctx, fileSource, { textPrompt });
  }

  if (textPrompt) {
    pendingFileRequests.delete(pendingKey(ctx.message));
    return processTextOnlyHomework(ctx, textPrompt);
  }

  pendingFileRequests.set(pendingKey(ctx.message), Date.now() + PENDING_TTL_MS);
  return ctx.ok(
    [
      "📚 HƯỚNG DẪN GIẢI BÀI TẬP ĐA ĐỊNH DẠNG (CHUẨN 100%):",
      `• Nhận dạng mọi loại file: Word (.docx, .doc), PDF (.pdf), Ảnh (.png, .jpg, .webp, .heic...), Excel (.xlsx, .ods), PowerPoint (.pptx, .odp), Văn bản/Code (.txt, .py, .js, .cpp, .csv, .html, .rtf...), Âm thanh/Video (.mp3, .wav, .mp4...), Tệp nén (.zip).`,
      `1. Gửi/reply file hoặc ảnh bất kỳ rồi gõ ${ctx.prefix}giaibaitap (hoặc gửi file ngay sau tin nhắn này trong 2 phút).`,
      `2. Dán link file công khai: ${ctx.prefix}giaibaitap <link_file>.`,
      `3. Nhập đề trực tiếp: ${ctx.prefix}giaibaitap <nội dung câu hỏi> (hoặc reply tin nhắn đề bài).`,
      "✨ File .docx sẽ được bôi vàng đáp án & chèn giải thích trực tiếp vào file Word; các định dạng khác được giải & giải thích từng bước cực kỳ chi tiết!",
    ].join("\n"),
  );
}

/** Handles a follow-up file/media sent right after !giaibaitap without needing to reply. */
export async function handlePendingDocxMessage(ctx) {
  if (!isWaitingDocx(ctx.message)) return false;
  const source = extractFileSource(ctx.message, "");
  if (!source) return false;
  pendingFileRequests.delete(pendingKey(ctx.message));
  await processAnyFileHomework(ctx, source);
  return true;
}

export const handlePendingHomeworkMessage = handlePendingDocxMessage;
