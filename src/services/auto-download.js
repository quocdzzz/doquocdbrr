import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { getSetting, setSetting } from "../database/db.js";
import { MessageType } from "../api-zalo/index.js";
import { getVideoMetadata } from "../api-zalo/utils.js";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { deleteFile } from "../utils/util.js";
import {
  assertSafeUrl,
  fetchJson,
  fetchText,
  safeDownload,
  sendLocalAsVoice,
  sendLocalVideoViaZalo,
  sendRemoteImage,
  sendRemoteVideoViaZalo,
  stripHtml,
} from "./net-safe.js";

const COOLDOWN_MS = 30_000;
const recentLinks = new Map(); // `${botId}:${threadId}:${url}` -> expiresAt
setInterval(() => {
  const now = Date.now();
  for (const [k, until] of recentLinks) if (until <= now) recentLinks.delete(k);
}, 60_000).unref();

const settingKey = (api) => `autodown:${api.getBotId()}`;

/** { all: bool, threads: { [threadId]: bool } }. Per-thread false overrides "all". */
export async function getAutoDown(api) {
  return { all: false, threads: {}, ...(await getSetting(settingKey(api), {})) };
}

export async function setAutoDown(api, change) {
  const current = await getAutoDown(api);
  const next = { ...current, ...change, threads: { ...current.threads, ...(change.threads || {}) } };
  await setSetting(settingKey(api), next);
  return next;
}

export function isAutoDownEnabled(config, threadId) {
  const flag = config.threads[String(threadId)];
  return flag === false ? false : Boolean(flag || config.all);
}

const PLATFORM_PATTERNS = [
  { name: "tiktok", re: /https?:\/\/(?:(?:www|m|vt|vm)\.)?tiktok\.com\/[^\s]+/i },
  { name: "douyin", re: /https?:\/\/(?:(?:www|v)\.)?douyin\.com\/[^\s]+/i },
  { name: "capcut", re: /https?:\/\/(?:www\.)?capcut\.com\/[^\s]+/i },
  { name: "facebook", re: /https?:\/\/(?:(?:www|m|web|mbasic)\.)?(?:facebook\.com\/(?:reel|reels|watch|share\/[vr]|video|[^/\s]+\/videos)|fb\.watch)\/[^\s]+/i },
  { name: "instagram", re: /https?:\/\/(?:www\.)?instagram\.com\/(?:reel|reels|p|tv)\/[^\s]+/i },
  { name: "twitter", re: /https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com)\/[a-zA-Z0-9_]+\/status\/\d+[^\s]*/i },
  { name: "pinterest", re: /https?:\/\/(?:(?:www|vn)\.)?(?:pinterest\.com\/pin|pin\.it)\/[^\s]+/i },
  { name: "youtube", re: /https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:shorts|watch|live)\S+|youtu\.be\/[^\s]+)/i },
  { name: "soundcloud", re: /https?:\/\/(?:(?:www|m|on)\.)?soundcloud\.com\/[^\s]+/i },
  { name: "spotify", re: /https?:\/\/open\.spotify\.com\/track\/[^\s]+/i },
];

export function detectDownloadableLink(text) {
  const raw = String(text || "");
  for (const p of PLATFORM_PATTERNS) {
    const m = p.re.exec(raw);
    if (m) {
      const url = m[0].replace(/[),.;!?]+$/, "");
      return { platform: p.name, url };
    }
  }
  return null;
}

function messageText(message) {
  const content = message?.data?.content;
  if (typeof content === "string") return content;
  return [content?.title, content?.href, content?.description].filter((v) => typeof v === "string").join(" ");
}

async function downloadTikTokOrDouyin(url) {
  const res = await fetchJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`, { timeoutMs: 18_000 });
  const d = res?.data;
  if (!d) throw new Error("Không lấy được dữ liệu TikTok/Douyin.");
  const caption = [
    `🎵 ${d.title || "Video TikTok"}`,
    d.author?.nickname ? `👤 ${d.author.nickname}` : "",
    d.digg_count !== undefined ? `❤️ ${Number(d.digg_count || 0).toLocaleString("vi-VN")} | 💬 ${Number(d.comment_count || 0).toLocaleString("vi-VN")}` : "",
  ].filter(Boolean).join("\n");
  // Photo-mode slideshow
  if (Array.isArray(d.images) && d.images.length) {
    return { type: "images", images: d.images.slice(0, 8), audioUrl: d.music || "", caption };
  }
  const videoUrl = d.hdplay || d.play;
  if (!videoUrl) throw new Error("Không tìm thấy video không logo.");
  return {
    type: "video",
    videoUrl,
    thumbnail: d.cover || d.origin_cover || null,
    duration: Number(d.duration || 10) * 1000,
    caption,
  };
}

async function downloadTwitter(url) {
  const vxUrl = url.replace(/https?:\/\/(?:www\.|mobile\.)?(?:twitter\.com|x\.com)/i, "https://api.vxtwitter.com");
  const data = await fetchJson(vxUrl, { timeoutMs: 15_000 });
  const media = data?.media_extended || [];
  const caption = `𝕏 ${data.user_name || ""} (@${data.user_screen_name || ""})\n${(data.text || "").slice(0, 300)}`;
  const video = media.find((m) => m.type === "video" || m.type === "gif");
  if (video?.url) {
    return { type: "video", videoUrl: video.url, thumbnail: video.thumbnail_url || null, duration: Number(video.duration_millis || 10_000), caption };
  }
  const imgs = media.filter((m) => m.type === "image" && m.url).map((m) => m.url);
  if (imgs.length) return { type: "images", images: imgs.slice(0, 6), caption };
  throw new Error("Bài đăng X/Twitter không chứa ảnh hoặc video.");
}

async function downloadCapCut(url) {
  await assertSafeUrl(url);
  const html = await fetchText(url, { timeoutMs: 15_000 });
  const title = stripHtml(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i.exec(html)?.[1] || "");
  const videoUrl = /"video_url":"(https:[^"]+)"/.exec(html)?.[1]?.replace(/\\u002F/g, "/");
  if (!videoUrl) throw new Error("Không trích xuất được video CapCut.");
  return { type: "video", videoUrl, thumbnail: null, duration: 15_000, caption: `✂️ CapCut: ${title || "Mẫu CapCut"}` };
}

function runYtDlp(args, timeoutMs = 300_000) {
  return new Promise((resolve, reject) => {
    const proc = spawn("yt-dlp", args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error("yt-dlp timeout"));
    }, timeoutMs);
    proc.stdout.on("data", (d) => { stdout += d.toString(); });
    proc.stderr.on("data", (d) => { stderr += d.toString(); });
    proc.on("error", (err) => { clearTimeout(timer); reject(err); });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(`yt-dlp lỗi (${code}): ${stderr.slice(-240)}`));
    });
  });
}

async function downloadWithYtDlp(url, label) {
  await assertSafeUrl(url);
  const outMp4 = path.join(tempDir, `ytdlp_${randomIDTemp()}.mp4`);
  const ffmpegPath = ffmpegInstaller?.path || "";
  try {
    const args = [
      "-f", "bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b",
      "--merge-output-format", "mp4",
      "--max-filesize", "500M",
      "--no-playlist",
      "--no-warnings",
      "--no-simulate",
      "--js-runtimes", `node:${process.execPath}`,
      ...(ffmpegPath ? ["--ffmpeg-location", path.dirname(ffmpegPath)] : []),
      "--print", "%(title)s|||%(duration)s",
      "-o", outMp4,
      url,
    ];
    const info = await runYtDlp(args);
    const st = await fs.stat(outMp4).catch(() => null);
    if (!st || st.size <= 0) {
      throw new Error("Video vượt quá giới hạn dung lượng hoặc không tải được file MP4.");
    }
    const [rawTitle = "", rawDur = "15"] = info.split("\n").pop().split("|||");
    const durationSec = Number(rawDur) || 15;
    return {
      type: "local_video",
      filePath: outMp4,
      duration: Math.max(1, durationSec) * 1000,
      caption: `${label}: ${rawTitle.trim() || url}`,
    };
  } catch (err) {
    await deleteFile(outMp4);
    throw err;
  }
}

async function downloadFacebook(url) {
  await assertSafeUrl(url);
  let title = "";
  let ogImg = "";
  try {
    const html = await fetchText(url, {
      timeoutMs: 12_000,
      headers: {
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
        "sec-fetch-mode": "navigate",
        "sec-fetch-site": "none",
      },
    });
    const unescapeJson = (s) => s.replace(/\\\//g, "/").replace(/\\u0025/g, "%").replace(/\\u0026/g, "&").replace(/&amp;/g, "&");
    const hd = /"(?:browser_native_hd_url|playable_url_quality_hd|hd_src_no_ratelimit|hd_src)":"(https:[^"]+)"/.exec(html)?.[1];
    const sd = /"(?:browser_native_sd_url|playable_url|sd_src_no_ratelimit|sd_src)":"(https:[^"]+)"/.exec(html)?.[1];
    const ogVideo = /<meta[^>]*property="og:video(?::secure_url|:url)?"[^>]*content="([^"]+)"/i.exec(html)?.[1];
    const videoUrl = hd ? unescapeJson(hd) : sd ? unescapeJson(sd) : ogVideo ? unescapeJson(ogVideo) : "";
    title = stripHtml(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i.exec(html)?.[1] || "");
    const rawOgImg = /<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i.exec(html)?.[1];
    if (rawOgImg) ogImg = unescapeJson(rawOgImg);
    if (videoUrl) {
      return {
        type: "video",
        videoUrl,
        sourceUrl: url,
        sourceLabel: "📘 Facebook",
        thumbnail: ogImg || null,
        duration: 15_000,
        caption: `📘 Facebook: ${title || "Video Facebook"}`,
      };
    }
  } catch {
    // Fallback to yt-dlp below
  }

  try {
    return await downloadWithYtDlp(url, "📘 Facebook");
  } catch (ytErr) {
    if (ogImg) {
      return {
        type: "images",
        images: [ogImg],
        caption: `📘 Facebook: ${title || url}`,
      };
    }
    throw new Error(`Không tải được video Facebook (${ytErr?.message || "riêng tư hoặc không hỗ trợ"}).`);
  }
}

async function downloadInstagram(url) {
  await assertSafeUrl(url);
  const html = await fetchText(url, { timeoutMs: 15_000 });
  const unescapeJson = (s) => s.replace(/\\\//g, "/").replace(/\\u0026/g, "&").replace(/&amp;/g, "&");
  const vid = /"video_url":"(https:[^"]+)"/.exec(html)?.[1] || /<meta[^>]*property="og:video"[^>]*content="([^"]+)"/i.exec(html)?.[1];
  const title = stripHtml(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i.exec(html)?.[1] || "");
  if (vid) return { type: "video", videoUrl: unescapeJson(vid), thumbnail: null, duration: 15_000, caption: `📸 Instagram: ${title || "Reels"}` };
  const img = /<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i.exec(html)?.[1];
  if (img) return { type: "images", images: [unescapeJson(img)], caption: `📸 Instagram: ${title || url}` };
  throw new Error("Không trích được media từ link Instagram này.");
}

async function downloadPinterest(url) {
  await assertSafeUrl(url);
  const html = await fetchText(url, { timeoutMs: 15_000 });
  const vid = /"(?:url)":"(https:\/\/v1\.pinimg\.com\/videos\/[^"]+\.mp4)"/.exec(html)?.[1];
  const title = stripHtml(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i.exec(html)?.[1] || "");
  if (vid) return { type: "video", videoUrl: vid, thumbnail: null, duration: 15_000, caption: `📌 Pinterest: ${title || "Video"}` };
  const img = /<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i.exec(html)?.[1];
  if (img) return { type: "images", images: [img], caption: `📌 Pinterest: ${title || "Ảnh"}` };
  throw new Error("Không lấy được media từ Pinterest.");
}

async function downloadYouTube(url) {
  try {
    return await downloadWithYtDlp(url, "▶️ YouTube");
  } catch {
    const oembed = await fetchJson(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, { timeoutMs: 10_000 });
    return {
      type: "images",
      images: oembed.thumbnail_url ? [oembed.thumbnail_url] : [],
      caption: `▶️ YOUTUBE\n• Tiêu đề: ${oembed.title}\n• Kênh: ${oembed.author_name}\n• Link: ${url}`,
    };
  }
}

async function downloadMusicLink(platform, url) {
  let title = "";
  if (platform === "spotify") {
    const oe = await fetchJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`, { timeoutMs: 10_000 });
    title = oe?.title || "";
  } else {
    const oe = await fetchJson(`https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(url)}`, { timeoutMs: 10_000 });
    title = oe?.title || "";
  }
  if (!title) throw new Error("Không đọc được tên bài hát.");
  const itunes = await fetchJson(`https://itunes.apple.com/search?term=${encodeURIComponent(title)}&country=VN&media=music&limit=1`, { timeoutMs: 10_000 }).catch(() => null);
  const track = itunes?.results?.[0];
  return {
    type: "audio",
    audioUrl: track?.previewUrl || "",
    caption: `🎧 ${platform === "spotify" ? "SPOTIFY" : "SOUNDCLOUD"}: ${title}${track?.artistName ? ` — ${track.artistName}` : ""}`,
  };
}

export async function resolveDownload(platform, url) {
  if (platform === "tiktok" || platform === "douyin") return downloadTikTokOrDouyin(url);
  if (platform === "twitter") return downloadTwitter(url);
  if (platform === "capcut") return downloadCapCut(url);
  if (platform === "facebook") return downloadFacebook(url);
  if (platform === "instagram") return downloadInstagram(url);
  if (platform === "pinterest") return downloadPinterest(url);
  if (platform === "youtube") return downloadYouTube(url);
  if (platform === "spotify" || platform === "soundcloud") return downloadMusicLink(platform, url);
  throw new Error("Chưa hỗ trợ nền tảng này.");
}

export async function sendDownloadedMedia(api, message, media) {
  const ctxLike = { api, message };
  if (media.type === "local_video") {
    try {
      await sendLocalVideoViaZalo(ctxLike, media.filePath, {
        caption: media.caption || "",
        durationMs: media.duration || 10_000,
      });
    } finally {
      await deleteFile(media.filePath);
    }
    return;
  }
  if (media.type === "video") {
    try {
      await sendRemoteVideoViaZalo(ctxLike, media.videoUrl, {
        caption: media.caption || "",
        coverUrl: media.thumbnail || null,
        durationMs: media.duration || 10_000,
        maxBytes: 512 * 1024 * 1024,
        timeoutMs: 180_000,
      });
      return;
    } catch (err) {
      if (!media.sourceUrl) throw err;
      const localMedia = await downloadWithYtDlp(media.sourceUrl, media.sourceLabel || "🎬 Video");
      try {
        await sendLocalVideoViaZalo(ctxLike, localMedia.filePath, {
          caption: localMedia.caption || media.caption || "",
          durationMs: localMedia.duration || media.duration || 10_000,
        });
      } finally {
        await deleteFile(localMedia.filePath);
      }
      return;
    }
  }
  if (media.type === "images" && media.images?.length) {
    for (let i = 0; i < media.images.length; i++) {
      await sendRemoteImage(ctxLike, media.images[i], i === 0 ? media.caption || "" : "");
    }
    if (media.audioUrl) {
      const tmp = path.join(tempDir, `ad_aud_${randomIDTemp()}.mp3`);
      try {
        await safeDownload(media.audioUrl, tmp, { maxBytes: 8 * 1024 * 1024 });
        await sendLocalAsVoice(ctxLike, tmp);
      } catch {} finally {
        await deleteFile(tmp);
      }
    }
    return;
  }
  if (media.type === "audio") {
    if (media.caption) await api.sendMessage({ msg: media.caption, quote: message }, message.threadId, message.type).catch(() => {});
    if (media.audioUrl) {
      const tmp = path.join(tempDir, `ad_mus_${randomIDTemp()}.m4a`);
      try {
        await safeDownload(media.audioUrl, tmp, { maxBytes: 8 * 1024 * 1024 });
        await sendLocalAsVoice(ctxLike, tmp);
      } finally {
        await deleteFile(tmp);
      }
    }
  }
}

/** Called on non-command messages: automatically downloads supported social media links when enabled. */
export async function autoDownloadFromMessage(api, message) {
  if (message.isSelf) return false;
  const text = messageText(message);
  const detected = detectDownloadableLink(text);
  if (!detected) return false;

  const cfg = await getAutoDown(api);
  if (!isAutoDownEnabled(cfg, message.threadId)) return false;

  const dedupKey = `${api.getBotId()}:${message.threadId}:${detected.url.toLowerCase()}`;
  if ((recentLinks.get(dedupKey) || 0) > Date.now()) return false;
  recentLinks.set(dedupKey, Date.now() + COOLDOWN_MS);

  try {
    api.addReaction?.("OK", { type: message.type, threadId: message.threadId, data: { ...message.data } }).catch(() => {});
    const media = await resolveDownload(detected.platform, detected.url);
    await sendDownloadedMedia(api, message, media);
    return true;
  } catch (error) {
    console.warn(`[AutoDown ${detected.platform}] ${error.message}`);
    return false;
  }
}
