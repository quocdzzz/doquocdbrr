import dns from "node:dns/promises";
import net from "node:net";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import axios from "axios";
import ffmpeg from "fluent-ffmpeg";
import { getVideoMetadata } from "../api-zalo/utils.js";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { deleteFile, noJxl } from "../utils/util.js";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";

export const netOptions = { allowPrivateHosts: false };

export const USER_AGENT =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36";

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 10 || a === 127 || a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  const v6 = String(ip || "").toLowerCase();
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80") || v6.startsWith("::ffff:127.");
}

export async function assertSafeUrl(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl).trim());
  } catch {
    throw new Error("URL không hợp lệ.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Chỉ hỗ trợ liên kết http/https.");
  const addresses = await dns.lookup(url.hostname, { all: true }).catch(() => []);
  if (!addresses.length || (!netOptions.allowPrivateHosts && addresses.some((a) => isPrivateIp(a.address)))) {
    throw new Error("Không thể truy cập địa chỉ nội bộ hoặc tên miền không tồn tại.");
  }
  return url;
}

export async function safeDownload(rawUrl, targetPath, { maxBytes = 25 * 1024 * 1024, timeoutMs = 30_000, headers = {} } = {}) {
  const url = await assertSafeUrl(rawUrl);
  const res = await fetch(url.href, {
    redirect: "follow",
    headers: { "user-agent": USER_AGENT, ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const contentLength = Number(res.headers.get("content-length") || 0);
  if (contentLength > maxBytes) {
    try { await res.body?.cancel(); } catch {}
    throw new Error(`File quá lớn (tối đa ${Math.round(maxBytes / 1024 / 1024)}MB).`);
  }
  await fsp.mkdir(path.dirname(targetPath), { recursive: true });
  if (res.body) {
    let downloaded = 0;
    const ws = fs.createWriteStream(targetPath);
    try {
      for await (const chunk of Readable.fromWeb(res.body)) {
        downloaded += chunk.length;
        if (downloaded > maxBytes) {
          ws.destroy();
          await fsp.unlink(targetPath).catch(() => {});
          throw new Error(`File quá lớn (tối đa ${Math.round(maxBytes / 1024 / 1024)}MB).`);
        }
        if (!ws.write(chunk)) {
          await new Promise((resolve) => ws.once("drain", resolve));
        }
      }
      await new Promise((resolve, reject) => {
        ws.on("finish", resolve);
        ws.on("error", reject);
        ws.end();
      });
    } catch (err) {
      ws.destroy();
      await fsp.unlink(targetPath).catch(() => {});
      throw err;
    }
    return { filePath: targetPath, contentType: String(res.headers.get("content-type") || ""), size: downloaded };
  }
  const ab = await res.arrayBuffer();
  if (ab.byteLength > maxBytes) {
    throw new Error(`File quá lớn (tối đa ${Math.round(maxBytes / 1024 / 1024)}MB).`);
  }
  const buf = Buffer.from(ab);
  await fsp.writeFile(targetPath, buf);
  return { filePath: targetPath, contentType: String(res.headers.get("content-type") || ""), size: buf.length };
}

export async function fetchJson(rawUrl, { timeoutMs = 15_000, headers = {}, method = "GET", body } = {}) {
  const res = await fetch(rawUrl, {
    method,
    headers: { "user-agent": USER_AGENT, accept: "application/json", ...headers },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchText(rawUrl, { timeoutMs = 15_000, headers = {} } = {}) {
  const res = await fetch(rawUrl, {
    headers: { "user-agent": USER_AGENT, ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export function parseQuoteAttach(message) {
  try {
    return JSON.parse(message?.data?.quote?.attach || "{}") || {};
  } catch {
    return {};
  }
}

export function extractMediaUrl(ctx) {
  const urlMatch = /(?:https?:\/\/)[^\s]+/i.exec(ctx.rest || "");
  if (urlMatch) return urlMatch[0];
  const quote = ctx.message?.data?.quote;
  if (!quote) return null;
  const attach = parseQuoteAttach(ctx.message);
  const raw = attach.hdUrl || attach.href || attach.voiceUrl || attach.m4aUrl || attach.videoUrl || attach.thumb || attach.title || /(?:https?:\/\/)[^\s]+/i.exec(quote.msg || "")?.[0];
  if (!raw) return null;
  try {
    return noJxl(decodeURIComponent(String(raw).replace(/\\\//g, "/")));
  } catch {
    return noJxl(String(raw).replace(/\\\//g, "/"));
  }
}

export function extractQuotedText(ctx) {
  const quote = ctx.message?.data?.quote;
  if (!quote) return "";
  return String(quote.msg || quote.title || "").trim();
}

/** Sends a remote image safely by downloading to temp and uploading through Zalo. */
export async function sendRemoteImage(ctx, imageUrl, caption = "", ttl = 0) {
  const out = path.join(tempDir, `img_${randomIDTemp()}.jpg`);
  try {
    await safeDownload(imageUrl, out, { maxBytes: 15 * 1024 * 1024 });
    await sendMessageImageNotQuote(ctx.api, { message: caption }, ctx.message.threadId, out, ttl, true, false, ctx.message.type);
  } finally {
    await deleteFile(out);
  }
}

/** Converts any local audio/video file to AAC m4a, uploads to Zalo cloud, and sends as a voice message. */
export async function sendLocalAsVoice(ctx, inputPath, { audioFilters = [], ttl = 0 } = {}) {
  const out = path.join(tempDir, `voice_${randomIDTemp()}.m4a`);
  try {
    await new Promise((resolve, reject) => {
      let cmd = ffmpeg(inputPath).noVideo().audioCodec("aac").audioBitrate("96k").audioChannels(1).audioFrequency(44100);
      if (audioFilters.length) cmd = cmd.audioFilters(audioFilters);
      cmd.format("ipod").on("end", resolve).on("error", reject).save(out);
    });
    const [uploaded] = await ctx.api.uploadAttachment([out], ctx.message.threadId, ctx.message.type, { uploadCloud: true });
    const voiceUrl = uploaded?.fileUrl || uploaded?.normalUrl;
    if (!voiceUrl) throw new Error("Không tải được file voice lên Zalo.");
    await ctx.api.sendVoice(ctx.message, voiceUrl, ttl);
    return voiceUrl;
  } finally {
    await deleteFile(out);
  }
}

// Cache of remote videos already uploaded to Zalo Host per bot: `${botId}:${cacheKey}` -> { videoUrl, thumbnail, duration, metaData, at }
const zaloHostVideoCache = new Map();
const ZALO_HOST_CACHE_TTL_MS = 45 * 60_000;
const inFlightZaloUploads = new Map(); // `${botId}:${cacheKey}` -> Promise<entry>

function getZaloVideoCacheKey(api, key) {
  const botId = typeof api?.getBotId === "function" ? api.getBotId() : "default";
  return `${botId}:${key}`;
}

export function getCachedZaloVideo(api, key) {
  if (!key) return null;
  const fullKey = getZaloVideoCacheKey(api, key);
  const entry = zaloHostVideoCache.get(fullKey);
  if (!entry) return null;
  if (Date.now() - entry.at > ZALO_HOST_CACHE_TTL_MS) {
    zaloHostVideoCache.delete(fullKey);
    return null;
  }
  return entry;
}

export function setCachedZaloVideo(api, key, entry) {
  if (!key || !entry?.videoUrl) return;
  const fullKey = getZaloVideoCacheKey(api, key);
  zaloHostVideoCache.set(fullKey, { ...entry, at: Date.now() });
  if (zaloHostVideoCache.size > 200) {
    const oldestKey = zaloHostVideoCache.keys().next().value;
    zaloHostVideoCache.delete(oldestKey);
  }
}

/** Uploads a local file to Zalo cloud and sends it via api.sendVideo or api.sendFile. */
export async function uploadToZaloCloud(ctx, filePath, options = {}) {
  const threadId = ctx.message?.threadId || ctx.api?.getBotId?.() || "0";
  const threadType = ctx.message?.type ?? 0;
  const [uploaded] = await ctx.api.uploadAttachment([filePath], threadId, threadType, {
    uploadCloud: true,
    confirmationTimeoutMs: options.confirmationTimeoutMs || 180_000,
    ...options,
  });
  const url = uploaded?.fileUrl || uploaded?.normalUrl || uploaded?.hdUrl;
  if (!url) throw new Error("Tải file lên Zalo thất bại.");
  return url;
}

/**
 * Uploads a local MP4 video + thumbnail to Zalo host and returns { videoUrl, thumbnail, duration, metaData }.
 * Skips ffprobe when durationMs, width, height, and totalSize are already known!
 */
export async function prepareLocalVideoOnZalo(
  ctx,
  localVideoPath,
  {
    coverPath = null,
    coverUrl = null,
    durationMs = 0,
    width = 0,
    height = 0,
    totalSize = 0,
    cacheKey = null,
  } = {},
) {
  if (cacheKey) {
    const cached = getCachedZaloVideo(ctx.api, cacheKey);
    if (cached) return cached;
  }

  let tmpCoverPath = null;
  try {
    const needProbe = !durationMs || !width || !height;
    const [, coverDl, probe, fileStat] = await Promise.all([
      Promise.resolve(),
      !coverPath && coverUrl
        ? (async () => {
            tmpCoverPath = path.join(tempDir, `vid_cov_${randomIDTemp()}.jpg`);
            return safeDownload(coverUrl, tmpCoverPath, { maxBytes: 3 * 1024 * 1024, timeoutMs: 5_000 }).catch(() => null);
          })()
        : Promise.resolve(null),
      needProbe ? getVideoMetadata(localVideoPath).catch(() => null) : Promise.resolve(null),
      !totalSize ? fsp.stat(localVideoPath).catch(() => null) : Promise.resolve(null),
    ]);

    const thumbSource = coverPath || coverDl?.filePath || localVideoPath;
    const [uploadedVideoUrl, thumbRes] = await Promise.all([
      uploadToZaloCloud(ctx, localVideoPath),
      typeof ctx.api?.uploadThumbnailVideo === "function"
        ? ctx.api.uploadThumbnailVideo(thumbSource).catch(() => null)
        : Promise.resolve(null),
    ]);

    const finalDuration = Math.max(1000, Math.round(durationMs || probe?.duration || 10_000));
    const finalWidth = Number(width || probe?.width || 576);
    const finalHeight = Number(height || probe?.height || 1024);
    const finalSize = Number(totalSize || probe?.totalSize || fileStat?.size || 0);
    const thumbnail = thumbRes?.url || thumbRes?.hdUrl || coverUrl || null;
    const prepared = {
      videoUrl: uploadedVideoUrl,
      thumbnail,
      duration: finalDuration,
      metaData: {
        duration: finalDuration,
        width: finalWidth,
        height: finalHeight,
        totalSize: finalSize,
      },
    };
    if (cacheKey) setCachedZaloVideo(ctx.api, cacheKey, prepared);
    return prepared;
  } finally {
    if (tmpCoverPath) await deleteFile(tmpCoverPath);
  }
}

/**
 * Downloads a remote MP4 video to local temp file and uploads it + thumbnail to Zalo host.
 * Deduplicates concurrent uploads of the same video and caches the Zalo host result.
 */
export async function prepareRemoteVideoOnZalo(
  ctx,
  remoteVideoUrl,
  {
    coverUrl = null,
    durationMs = 0,
    width = 0,
    height = 0,
    totalSize = 0,
    maxBytes = 512 * 1024 * 1024,
    timeoutMs = 180_000,
    headers = {},
    cacheKey = null,
  } = {},
) {
  const key = cacheKey || remoteVideoUrl;
  const cached = getCachedZaloVideo(ctx.api, key);
  if (cached) return cached;

  const flightKey = getZaloVideoCacheKey(ctx.api, key);
  if (inFlightZaloUploads.has(flightKey)) {
    return inFlightZaloUploads.get(flightKey);
  }

  const task = (async () => {
    const id = randomIDTemp();
    const tmpVideoPath = path.join(tempDir, `vid_${id}.mp4`);
    const tmpCoverPath = coverUrl ? path.join(tempDir, `vid_cov_${id}.jpg`) : null;
    try {
      const [dl, coverDl] = await Promise.all([
        safeDownload(remoteVideoUrl, tmpVideoPath, { maxBytes, timeoutMs, headers }),
        tmpCoverPath
          ? safeDownload(coverUrl, tmpCoverPath, { maxBytes: 3 * 1024 * 1024, timeoutMs: 5_000 }).catch(() => null)
          : Promise.resolve(null),
      ]);
      return await prepareLocalVideoOnZalo(ctx, tmpVideoPath, {
        coverPath: coverDl?.filePath || null,
        coverUrl,
        durationMs,
        width,
        height,
        totalSize: dl.size || totalSize,
        cacheKey: key,
      });
    } finally {
      await deleteFile(tmpVideoPath);
      if (tmpCoverPath) await deleteFile(tmpCoverPath);
    }
  })();

  inFlightZaloUploads.set(flightKey, task);
  try {
    return await task;
  } finally {
    inFlightZaloUploads.delete(flightKey);
  }
}

/**
 * Uploads a local MP4 video + thumbnail to Zalo host and sends via api.sendVideo.
 */
export async function sendLocalVideoViaZalo(
  ctx,
  localVideoPath,
  {
    caption = "",
    coverPath = null,
    coverUrl = null,
    durationMs = 0,
    width = 0,
    height = 0,
    totalSize = 0,
    ttl = 0,
    cacheKey = null,
  } = {},
) {
  const prepared = await prepareLocalVideoOnZalo(ctx, localVideoPath, {
    coverPath,
    coverUrl,
    durationMs,
    width,
    height,
    totalSize,
    cacheKey,
  });

  return await ctx.api.sendVideo({
    videoUrl: prepared.videoUrl,
    thumbnail: prepared.thumbnail,
    duration: prepared.duration,
    metaData: prepared.metaData,
    threadId: ctx.message.threadId,
    threadType: ctx.message.type,
    message: { text: caption },
    ttl,
  });
}

/**
 * Downloads a remote MP4 video to local temp file, uploads to Zalo host (or uses pre-uploaded Zalo host URL), and sends via api.sendVideo.
 */
export async function sendRemoteVideoViaZalo(
  ctx,
  remoteVideoUrl,
  {
    caption = "",
    coverUrl = null,
    durationMs = 0,
    width = 0,
    height = 0,
    totalSize = 0,
    ttl = 0,
    maxBytes = 512 * 1024 * 1024,
    timeoutMs = 180_000,
    headers = {},
    cacheKey = null,
  } = {},
) {
  const prepared = await prepareRemoteVideoOnZalo(ctx, remoteVideoUrl, {
    coverUrl,
    durationMs,
    width,
    height,
    totalSize,
    maxBytes,
    timeoutMs,
    headers,
    cacheKey,
  });

  return await ctx.api.sendVideo({
    videoUrl: prepared.videoUrl,
    thumbnail: prepared.thumbnail,
    duration: prepared.duration,
    metaData: prepared.metaData,
    threadId: ctx.message.threadId,
    threadType: ctx.message.type,
    message: { text: caption },
    ttl,
  });
}

export const LOCAL_ASSETS_DIR = path.join(process.cwd(), "assets", "local");

export async function listLocalFiles(category) {
  const dir = path.join(LOCAL_ASSETS_DIR, category);
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isFile()).map((e) => path.join(dir, e.name));
  } catch {
    return [];
  }
}

export async function readLocalUrlList(category) {
  const file = path.join(LOCAL_ASSETS_DIR, `${category}.txt`);
  try {
    const txt = await fsp.readFile(file, "utf8");
    return txt.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^https?:\/\//i.test(l));
  } catch {
    return [];
  }
}

export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const stripHtml = (s) =>
  String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
