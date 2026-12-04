import os from "node:os";
import path from "node:path";
import { readConfig, tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { deleteFile } from "../utils/util.js";
import { getVideoMetadata } from "../api-zalo/utils.js";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import {
  assertSafeUrl,
  fetchJson,
  fetchText,
  getCachedZaloVideo,
  listLocalFiles,
  pick,
  prepareRemoteVideoOnZalo,
  readLocalUrlList,
  safeDownload,
  sendLocalAsVoice,
  sendLocalVideoViaZalo,
  sendRemoteImage,
  sendRemoteVideoViaZalo,
  stripHtml,
  uploadToZaloCloud,
} from "../services/net-safe.js";
import { getMainApi } from "../services/bots.js";
import {
  downloadSoundCloudToM4a,
  formatCount,
  formatDuration,
  resolveSoundCloudUrl,
  searchSoundCloud,
} from "../services/soundcloud.js";
import { createChartCard, createMusicSearchCard, createNowPlayingCard, createTikTokSearchCard } from "../utils/music-canvas.js";
import { createChoicePicker } from "../utils/choice-picker.js";

/** Searches safe public images via Wikimedia Commons API (free, no key, reliable). */
async function searchWikimediaImages(query, limit = 8) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=${limit}&prop=imageinfo&iiprop=url|mime&iiurlwidth=1024&format=json`;
  const data = await fetchJson(url, { timeoutMs: 12_000 });
  return Object.values(data?.query?.pages || [])
    .map((p) => p.imageinfo?.[0])
    .filter((ii) => ii?.thumburl && /^image\/(jpeg|png|webp)$/i.test(ii.mime || ""))
    .map((ii) => ii.thumburl);
}

/** !image <từ khoá> */
export async function imageSearchCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}image <từ khoá ảnh>`);
  // Try Pexels if configured first, then Wikimedia Commons
  const pexelsKey = String(readConfig().pexels?.apiKey || "").trim();
  if (pexelsKey) {
    try {
      const data = await fetchJson(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=10`, {
        headers: { authorization: pexelsKey },
        timeoutMs: 10_000,
      });
      const photos = (data?.photos || []).map((p) => p.src?.large || p.src?.medium).filter(Boolean);
      if (photos.length) return sendRemoteImage(ctx, pick(photos), `🖼️ Kết quả ảnh: ${q}`);
    } catch {}
  }
  const imgs = await searchWikimediaImages(q, 10);
  if (!imgs.length) return ctx.fail(`Không tìm thấy ảnh cho "${q}".`);
  await sendRemoteImage(ctx, pick(imgs), `🖼️ Kết quả ảnh: ${q}`);
}

/** !pinterest <từ khoá> */
export async function pinterestCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}pinterest <từ khoá>`);
  // Try Pinterest RSS / public search scrape, fallback to Wikimedia/Pexels
  try {
    const html = await fetchText(`https://www.pinterest.com/search/pins/?q=${encodeURIComponent(q)}`, { timeoutMs: 10_000 });
    const urls = [...new Set([...html.matchAll(/https:\/\/i\.pinimg\.com\/(?:736x|564x|originals)\/[a-zA-Z0-9/_-]+\.(?:jpg|png|webp)/g)].map((m) => m[0]))];
    if (urls.length) {
      await sendRemoteImage(ctx, pick(urls), `📌 Pinterest: ${q}`);
      return;
    }
  } catch {}
  const imgs = await searchWikimediaImages(q, 10);
  if (!imgs.length) return ctx.fail(`Không tìm thấy ảnh Pinterest cho "${q}".`);
  await sendRemoteImage(ctx, pick(imgs), `📌 Ảnh tham khảo: ${q}`);
}

/** !pexelsimage <từ khoá> */
export async function pexelsImageCommand(ctx) {
  const q = ctx.rest.trim() || "nature";
  const pexelsKey = String(readConfig().pexels?.apiKey || "").trim();
  if (pexelsKey) {
    const data = await fetchJson(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=15`, {
      headers: { authorization: pexelsKey },
      timeoutMs: 12_000,
    });
    const photos = data?.photos || [];
    if (photos.length) {
      const p = pick(photos);
      return sendRemoteImage(ctx, p.src?.large || p.src?.original, `📸 Pexels: ${q}\nTác giả: ${p.photographer || "Pexels"}`);
    }
  }
  const imgs = await searchWikimediaImages(q, 10);
  if (!imgs.length) return ctx.fail(`Không tìm thấy ảnh cho "${q}". (Có thể thêm pexels.apiKey vào config.json để tìm ảnh Pexels chuẩn.)`);
  await sendRemoteImage(ctx, pick(imgs), `📸 Ảnh chất lượng cao: ${q}`);
}

/** Sends a safe SFW photo from local assets/local/<cat>, URL list, or safe public source. */
export async function sfwPhotoCommand(ctx, category, label, fallbackQuery) {
  const localFiles = await listLocalFiles(category);
  if (localFiles.length) {
    await sendMessageImageNotQuote(ctx.api, { message: label }, ctx.message.threadId, pick(localFiles), 0, true, false, ctx.message.type);
    return;
  }
  const urlList = await readLocalUrlList(category);
  if (urlList.length) {
    await sendRemoteImage(ctx, pick(urlList), label);
    return;
  }
  if (category === "anime") {
    try {
      const data = await fetchJson("https://api.waifu.pics/sfw/waifu", { timeoutMs: 10_000 });
      if (data?.url) return sendRemoteImage(ctx, data.url, label);
    } catch {}
    try {
      const data = await fetchJson("https://nekos.best/api/v2/neko", { timeoutMs: 10_000 });
      const u = data?.results?.[0]?.url;
      if (u) return sendRemoteImage(ctx, u, label);
    } catch {}
  }
  const imgs = await searchWikimediaImages(fallbackQuery, 12);
  if (!imgs.length) return ctx.fail(`Kho "${category}" đang trống. Admin có thể thêm bằng: ${ctx.prefix}uplocal ${category} (reply ảnh)`);
  await sendRemoteImage(ctx, pick(imgs), label);
}

const TIKTOK_CATEGORY_KEYWORDS = {
  vdgirl: [
    "gái xinh việt nam",
    "gái xinh tiktok việt nam",
    "gái xinh áo dài việt nam",
    "visual gái xinh việt nam",
    "gái xinh nhảy trend việt nam",
    "gái xinh học sinh việt nam",
    "gái xinh dễ thương việt nam",
  ],
  vdgai: [
    "gái xinh việt nam",
    "gái xinh cực phẩm việt nam",
    "gái xinh tiktok việt nam",
    "gái xinh cười đẹp việt nam",
    "gái xinh áo dài học sinh việt nam",
    "hot girl tiktok việt nam",
  ],
  vdboy: [
    "trai đẹp việt nam",
    "trai đẹp tiktok việt nam",
    "boy phố trai đẹp việt nam",
    "nam thần việt nam",
    "trai đẹp edit visual việt nam",
    "trai đẹp học sinh việt nam",
    "trai đẹp sơ mi trắng việt nam",
  ],
  vdcos: [
    "cosplay việt nam",
    "cosplay anime việt nam",
    "fes cosplay việt nam",
    "cosplay genshin việt nam",
    "cosplay lễ hội fes việt nam",
    "cosplay biến hình việt nam",
  ],
  vdanime: [
    "anime edit việt sub",
    "anime amv edit việt nam",
    "one piece edit việt nam",
    "thanh gươm diệt quỷ edit",
    "jujutsu kaisen edit việt nam",
    "anime chill việt sub",
  ],
  vdchill: [
    "nhạc chill việt nam",
    "nhạc chill hoàng hôn đà lạt",
    "lofi chill tiếng việt",
    "nhạc chill đêm khuya việt nam",
    "acoustic chill việt nam",
    "video chill cảnh đẹp việt nam",
  ],
  vdsad: [
    "video tâm trạng việt nam",
    "video tâm trạng buồn việt nam",
    "video tâm trạng đêm khuya việt nam",
    "status video tâm trạng việt nam",
    "video tâm trạng chill buồn việt nam",
    "video tâm trạng suy tư việt nam",
  ],
  vdtet: [
    "nhạc tết việt nam",
    "không khí tết cổ truyền việt nam",
    "nhạc xuân remix việt nam",
    "tết đoàn viên việt nam",
    "đón tết quê hương việt nam",
  ],
};

const recentSentVideos = new Map(); // threadId -> Set<videoId>
const keywordUrlCache = new Map(); // keyword -> { urls, at }
const resolvedVideoCache = new Map(); // videoUrl -> { video, at }
const KEYWORD_CACHE_TTL_MS = 10 * 60_000;
const RESOLVED_CACHE_TTL_MS = 8 * 60_000;

function rememberSentVideo(threadId, videoId) {
  if (!threadId || !videoId) return;
  const key = String(threadId);
  let set = recentSentVideos.get(key);
  if (!set) {
    set = new Set();
    recentSentVideos.set(key, set);
  }
  set.add(String(videoId));
  if (set.size > 30) {
    const oldest = set.values().next().value;
    set.delete(oldest);
  }
}

function wasRecentlySent(threadId, videoId) {
  if (!threadId || !videoId) return false;
  return recentSentVideos.get(String(threadId))?.has(String(videoId)) || false;
}

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Ensures a search keyword targets Vietnam (VN) results. */
function ensureVietnamKeyword(keyword) {
  const kw = String(keyword || "").trim();
  if (!kw) return "việt nam";
  if (/việt\s*nam|viet\s*nam|\bvn\b|[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(kw)) {
    return /việt\s*nam|viet\s*nam/i.test(kw) ? kw : `${kw} việt nam`;
  }
  return `${kw} việt nam`;
}

function normalizeTikwmItem(d, fallbackUrl = "") {
  const playUrl = d?.play || d?.wmplay || d?.hdplay;
  if (!playUrl || Array.isArray(d?.images)) return null;
  const id = String(d.video_id || d.id || /\/video\/(\d{15,22})/.exec(fallbackUrl)?.[1] || playUrl);
  const authorId = d.author?.unique_id || "tiktok";
  const url = fallbackUrl || `https://www.tiktok.com/@${authorId}/video/${id}`;
  const fullPlayUrl = playUrl.startsWith("http") ? playUrl : `https://www.tikwm.com${playUrl}`;
  const rawCover = d.cover || d.origin_cover || null;
  const cover = rawCover
    ? (rawCover.startsWith("http") ? rawCover : `https://www.tikwm.com${rawCover}`)
    : null;
  return {
    id,
    url,
    playUrl: fullPlayUrl,
    cover,
    region: String(d.region || "VN").toUpperCase(),
    durationSec: Math.max(1, Number(d.duration || 12)),
    sizeBytes: Number(d.size || 0),
    title: String(d.title || "").trim(),
    authorName: d.author?.nickname || d.author?.unique_id || "",
    authorId,
    likes: Number(d.digg_count || 0),
  };
}

let tikwmSearchBlockedUntil = 0;
const keywordCardCache = new Map(); // keyword -> { cards, at }

function decodeHtmlEntities(s) {
  return String(s || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function parseBingDurationSec(text) {
  const s = String(text || "").toLowerCase();
  let total = 0;
  const h = /(\d+)\s*(?:giờ|hour|hr|h)/i.exec(s);
  const m = /(\d+)\s*(?:phút|minute|min|m)/i.exec(s);
  const sec = /(\d+)\s*(?:giây|second|sec|s)/i.exec(s);
  if (h) total += Number(h[1]) * 3600;
  if (m) total += Number(m[1]) * 60;
  if (sec) total += Number(sec[1]);
  return total || 15;
}

/** Direct 1-step TikTok search via tikwm feed/search API (returns MP4 playUrl + cover + size in a single HTTP request!). */
async function searchTikTokDirectVideos(keyword) {
  if (Date.now() < tikwmSearchBlockedUntil) return [];
  const kw = ensureVietnamKeyword(keyword);
  try {
    const res = await fetchJson("https://www.tikwm.com/api/feed/search", {
      method: "POST",
      timeoutMs: 5_000,
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "accept-language": "vi-VN,vi;q=0.9",
      },
      body: new URLSearchParams({
        keywords: kw,
        count: "15",
        cursor: "0",
        web: "0",
        hd: "0",
      }).toString(),
    });
    const list = res?.data?.videos;
    if (!Array.isArray(list) || !list.length) return [];
    const videos = [];
    const urls = [];
    const now = Date.now();
    for (const item of list) {
      const v = normalizeTikwmItem(item);
      if (!v) continue;
      if (v.durationSec > 55) continue;
      if (v.sizeBytes && v.sizeBytes > 8 * 1024 * 1024) continue;
      resolvedVideoCache.set(v.url, { video: v, at: now });
      videos.push(v);
      urls.push(v.url);
    }
    if (urls.length) {
      keywordUrlCache.set(kw.toLowerCase(), { urls, at: now });
    }
    return videos;
  } catch {
    tikwmSearchBlockedUntil = Date.now() + 10 * 60_000;
    return [];
  }
}

/** Free TikTok video search via Bing Videos async feed (no API key, returns rich card metadata + URLs). */
async function searchTikTokBingCards(keyword, limit = 15) {
  const kw = String(keyword || "").trim();
  if (!kw) return [];
  const cacheKey = kw.toLowerCase();
  const cached = keywordCardCache.get(cacheKey);
  if (cached && Date.now() - cached.at < KEYWORD_CACHE_TTL_MS && cached.cards.length) {
    return cached.cards.slice(0, limit);
  }

  const headers = {
    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "accept-language": "vi-VN,vi;q=0.9",
    cookie: "_EDGE_CD=m=vi-vn&u=vi-vn; SRCHHPGUSR=ULANG=vi&BRW=M",
  };
  const queries = [`site:tiktok.com ${kw}`, `tiktok.com/@ ${kw}`, `${kw} tiktok`, `tiktok ${kw} hay`];
  const pages = await Promise.all(
    queries.map((q) =>
      fetchText(
        `https://www.bing.com/videos/asyncv2?q=${encodeURIComponent(q)}&async=content&first=1&count=35&cc=VN&mkt=vi-VN&setlang=vi-VN`,
        { timeoutMs: 6_000, headers },
      ).catch(() => ""),
    ),
  );

  const seen = new Map();
  const cardRe = /mmeta="(\{[^"]*(?:&quot;[^"]*)*\})"[^>]*><a[^>]*aria-label="([^"]+)"/gi;
  for (const raw of pages) {
    if (!raw) continue;
    for (const m of raw.matchAll(cardRe)) {
      try {
        const meta = JSON.parse(decodeHtmlEntities(m[1]));
        const rawUrl = String(meta.murl || meta.pgurl || "").replace("://m.tiktok.com/", "://www.tiktok.com/");
        const idMatch = /https?:\/\/(?:www\.)?tiktok\.com\/@([\w.-]+)\/video\/(\d{15,22})/i.exec(rawUrl);
        if (!idMatch || seen.has(idMatch[2])) continue;
        const cleanUrl = idMatch[0];
        const aria = decodeHtmlEntities(m[2]);
        const parts = aria.split(" · ");
        const title = parts[0]?.replace(/\s+từ\s+TikTok$/i, "").trim() || "Video TikTok";
        const durText = parts.find((p) => /Thời lượng:/i.test(p))?.replace(/Thời lượng:\s*/i, "").trim() || "";
        const viewsText = parts.find((p) => /lượt xem/i.test(p))?.trim() || "";
        const authorName = parts.find((p) => /tải lên bởi/i.test(p))?.replace(/tải lên bởi\s*/i, "").trim() || idMatch[1];
        seen.set(idMatch[2], {
          id: idMatch[2],
          url: cleanUrl,
          playUrl: null,
          cover: meta.turl || null,
          region: "VN",
          durationSec: parseBingDurationSec(durText),
          sizeBytes: 0,
          title,
          authorName,
          authorId: idMatch[1],
          likes: 0,
          viewsText,
        });
      } catch {}
    }
    // Fallback for any URLs not matched by the card regex
    const normalized = raw.replace(/&amp;/g, "&").replace(/\\u002f/gi, "/").replace(/\\\//g, "/");
    for (const m of normalized.matchAll(/https?:\/\/(?:www\.|m\.)?tiktok\.com\/@([\w.-]+)\/video\/(\d{15,22})/gi)) {
      if (seen.has(m[2])) continue;
      seen.set(m[2], {
        id: m[2],
        url: m[0].replace("://m.tiktok.com/", "://www.tiktok.com/"),
        playUrl: null,
        cover: null,
        region: "VN",
        durationSec: 15,
        sizeBytes: 0,
        title: "Video TikTok",
        authorName: m[1],
        authorId: m[1],
        likes: 0,
        viewsText: "",
      });
    }
  }

  const cards = [...seen.values()];
  if (cards.length) {
    const now = Date.now();
    keywordCardCache.set(cacheKey, { cards, at: now });
    keywordUrlCache.set(cacheKey, { urls: cards.map((c) => c.url), at: now });
  }
  return cards.slice(0, limit);
}

/** Searches TikTok in Vietnam (cc=VN&mkt=vi-VN&setlang=vi-VN) by keyword and returns matching https://www.tiktok.com/@user/video/id URLs (cached 10m). */
export async function searchTikTokVideoUrls(keyword) {
  const kw = ensureVietnamKeyword(keyword);
  if (!kw) return [];
  const cacheKey = kw.toLowerCase();
  const cached = keywordUrlCache.get(cacheKey);
  if (cached && Date.now() - cached.at < KEYWORD_CACHE_TTL_MS && cached.urls.length) {
    return cached.urls;
  }

  // Fast path: 1-step direct search via TikWM API (already populates resolvedVideoCache & keywordUrlCache!)
  const directVideos = await searchTikTokDirectVideos(kw);
  if (directVideos.length) {
    return directVideos.map((v) => v.url);
  }

  const bingCards = await searchTikTokBingCards(kw, 20);
  if (bingCards.length) {
    return bingCards.map((c) => c.url);
  }
  return [];
}

/** Resolves a TikTok video URL into a playable MP4 URL and metadata (cached 8m). */
export async function resolveTikTokVideo(videoUrl) {
  const cleanUrl = String(videoUrl || "").trim();
  const cached = resolvedVideoCache.get(cleanUrl);
  if (cached && Date.now() - cached.at < RESOLVED_CACHE_TTL_MS) {
    return cached.video;
  }

  const tryTikwm = async () => {
    for (const attempt of [
      () => fetchJson(`https://www.tikwm.com/api/?url=${encodeURIComponent(cleanUrl)}`, { timeoutMs: 8_000 }),
      () =>
        fetchJson("https://www.tikwm.com/api/", {
          method: "POST",
          timeoutMs: 8_000,
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            "accept-language": "vi-VN,vi;q=0.9",
          },
          body: new URLSearchParams({ url: cleanUrl, web: "0", hd: "0" }).toString(),
        }),
    ]) {
      try {
        let res = await attempt();
        if (res?.code === -1 && /limit/i.test(String(res?.msg || ""))) {
          await new Promise((r) => setTimeout(r, 1_100));
          res = await attempt();
        }
        const video = normalizeTikwmItem(res?.data, cleanUrl);
        if (video) {
          resolvedVideoCache.set(cleanUrl, { video, at: Date.now() });
          return video;
        }
      } catch {}
    }
    return null;
  };

  return tryTikwm();
}

function rankTikTokCandidate(api, v) {
  // 0. Highest priority: already pre-uploaded to Zalo Host (0ms instant send!)
  const preUploaded = api && getCachedZaloVideo(api, `tt:${v.id}`) ? 0 : 1;
  // 1. Prefer Vietnam region
  const vn = v.region === "VN" ? 0 : 1;
  // 2. Prefer lightweight videos (<= 4MB, <= 25s) so download + Zalo chunk upload takes < 1s
  const size = v.sizeBytes || v.durationSec * 180_000 || 2_000_000;
  return { preUploaded, vn, size };
}

function compareTikTokCandidates(api, a, b) {
  const ra = rankTikTokCandidate(api, a);
  const rb = rankTikTokCandidate(api, b);
  if (ra.preUploaded !== rb.preUploaded) return ra.preUploaded - rb.preUploaded;
  if (ra.vn !== rb.vn) return ra.vn - rb.vn;
  return ra.size - rb.size;
}

/** Pre-uploads a resolved TikTok video to Zalo Host in the background so the next command sends in ~0.2s. */
async function preUploadTikTokToZaloHost(api, video) {
  if (!api || !video?.playUrl || typeof api.uploadAttachment !== "function") return;
  const cacheKey = `tt:${video.id}`;
  if (getCachedZaloVideo(api, cacheKey)) return;
  const dummyCtx = {
    api,
    message: { threadId: String(api.getBotId?.() || "0"), type: 0 },
  };
  await prepareRemoteVideoOnZalo(dummyCtx, video.playUrl, {
    coverUrl: video.cover || null,
    durationMs: Math.max(1000, Number(video.durationSec || 12) * 1000),
    width: 576,
    height: 1024,
    totalSize: Number(video.sizeBytes || 0),
    maxBytes: 12 * 1024 * 1024,
    timeoutMs: 18_000,
    headers: { referer: "https://www.tikwm.com/" },
    cacheKey,
  }).catch(() => {});
}

/** Searches TikTok in Vietnam by keyword and resolves a fast, lightweight playable video. */
async function searchAndResolveTikTokVideo(keyword, threadId, api = null) {
  const urls = await searchTikTokVideoUrls(keyword);
  if (!urls.length) return null;

  const freshUrls = urls.filter((u) => {
    const id = /\/video\/(\d{15,22})/.exec(u)?.[1] || resolvedVideoCache.get(u)?.video?.id || u;
    return !wasRecentlySent(threadId, id);
  });
  const pool = shuffleArray(freshUrls.length ? freshUrls : urls);

  // 1. Instant 0ms hit if any fresh candidate is already resolved in memory cache
  const cachedReady = [];
  for (const u of pool) {
    const c = resolvedVideoCache.get(u);
    if (c && Date.now() - c.at < RESOLVED_CACHE_TTL_MS && c.video?.playUrl) {
      cachedReady.push(c.video);
    }
  }
  if (cachedReady.length) {
    cachedReady.sort((a, b) => compareTikTokCandidates(api, a, b));
    const chosen = cachedReady[0];
    rememberSentVideo(threadId, chosen.id);
    // Pre-upload 1 next candidate to Zalo Host in background so the next command is 0.2s instant!
    const nextReady = cachedReady.find((v) => v.id !== chosen.id && (!api || !getCachedZaloVideo(api, `tt:${v.id}`)));
    if (nextReady && api) {
      setTimeout(() => preUploadTikTokToZaloHost(api, nextReady), 300).unref?.();
    }
    return chosen;
  }

  // 2. Resolve up to 2 candidates in parallel so we don't wait sequentially and can pick the fastest/smallest VN video
  const batch = pool.slice(0, 2);
  const resolvedBatch = (await Promise.all(batch.map((u) => resolveTikTokVideo(u).catch(() => null)))).filter(
    (v) => v?.playUrl && v.durationSec <= 60 && (!v.sizeBytes || v.sizeBytes <= 10 * 1024 * 1024),
  );
  // Warm 2 more candidates in the background immediately
  for (const nextUrl of pool.slice(2, 4)) {
    if (!resolvedVideoCache.has(nextUrl)) resolveTikTokVideo(nextUrl).catch(() => {});
  }

  if (resolvedBatch.length) {
    resolvedBatch.sort((a, b) => compareTikTokCandidates(api, a, b));
    const chosen = resolvedBatch[0];
    rememberSentVideo(threadId, chosen.id);
    if (resolvedBatch[1] && api) {
      setTimeout(() => preUploadTikTokToZaloHost(api, resolvedBatch[1]), 300).unref?.();
    }
    return chosen;
  }

  // Fallback to 3rd candidate if first 2 failed
  if (pool[2]) {
    const fallback = await resolveTikTokVideo(pool[2]).catch(() => null);
    if (fallback?.playUrl) {
      rememberSentVideo(threadId, fallback.id);
      return fallback;
    }
  }
  return null;
}

/** Downloads MP4 + Cover JPEG in parallel (or hits pre-uploaded Zalo Host cache in 0ms!), uploads to Zalo Host, and sends via api.sendVideo. */
async function sendTikTokVideoToZalo(ctx, video, caption) {
  const durationMs = Math.max(1000, Number(video.durationSec || 12) * 1000);
  await sendRemoteVideoViaZalo(ctx, video.playUrl, {
    caption,
    coverUrl: video.cover || null,
    durationMs,
    width: 576,
    height: 1024,
    totalSize: Number(video.sizeBytes || 0),
    maxBytes: 20 * 1024 * 1024,
    timeoutMs: 20_000,
    headers: { referer: "https://www.tikwm.com/" },
    cacheKey: video.id ? `tt:${video.id}` : video.playUrl,
  });
}

// Background pre-warmer: pre-searches Vietnam TikTok videos AND pre-uploads 1 lightweight video to Zalo Host (respecting low-RAM devices).
async function runBackgroundVideoPreWarmer() {
  const categories = ["vdgirl", "vdgai", "vdboy", "vdsad", "vdchill", "vdcos", "vdanime", "vdtet"];
  const preUploadSet = new Set(["vdgirl", "vdsad"]);
  let uploadedCount = 0;
  for (const cat of categories) {
    const kw = pick(TIKTOK_CATEGORY_KEYWORDS[cat] || []);
    if (!kw) continue;
    try {
      const urls = await searchTikTokVideoUrls(kw);
      const api = getMainApi?.();
      if (!api || !urls.length) continue;
      if (!preUploadSet.has(cat) && os.freemem() < 700 * 1024 * 1024) continue;
      if (uploadedCount >= 2 && os.freemem() < 700 * 1024 * 1024) continue;
      // Pick the lightest resolved candidate and pre-upload it to Zalo Host so the user's command is instant (~0.2s)
      const candidates = urls
        .map((u) => resolvedVideoCache.get(u)?.video)
        .filter((v) => v?.playUrl && (!v.sizeBytes || v.sizeBytes <= 4 * 1024 * 1024));
      if (candidates.length) {
        candidates.sort((a, b) => compareTikTokCandidates(api, a, b));
        await preUploadTikTokToZaloHost(api, candidates[0]);
        uploadedCount++;
      }
    } catch {}
  }
}

setTimeout(() => {
  runBackgroundVideoPreWarmer().catch(() => {});
  setInterval(() => runBackgroundVideoPreWarmer().catch(() => {}), 12 * 60_000).unref?.();
}, 3500).unref?.();

/** Sends a safe SFW short video by checking local/url list or searching TikTok, downloading and uploading to Zalo host. */
export async function sfwVideoCommand(ctx, category, label, searchKeyword) {
  const customQuery = String(ctx.rest || "").trim();
  if (!customQuery) {
    const localFiles = (await listLocalFiles(category)).filter((f) => /\.(?:mp4|mov|webm)$/i.test(f));
    if (localFiles.length) {
      await sendLocalVideoViaZalo(ctx, pick(localFiles), { caption: label });
      return;
    }
    const urlList = await readLocalUrlList(category);
    if (urlList.length) {
      const chosenUrl = pick(urlList);
      if (/tiktok\.com/i.test(chosenUrl)) {
        const video = await resolveTikTokVideo(chosenUrl).catch(() => null);
        if (video?.playUrl) {
          await sendTikTokVideoToZalo(ctx, video, label);
          return;
        }
      } else {
        await sendRemoteVideoViaZalo(ctx, chosenUrl, { caption: label });
        return;
      }
    }
  }

  const pool = TIKTOK_CATEGORY_KEYWORDS[category] || [searchKeyword];
  const baseKeyword = pick(pool);
  const activeKeyword = customQuery ? `${searchKeyword || baseKeyword} ${customQuery}`.trim() : baseKeyword;
  const fallbacks = shuffleArray(pool.filter((k) => k !== activeKeyword)).slice(0, 3);

  for (const kw of [activeKeyword, ...fallbacks]) {
    try {
      const video = await searchAndResolveTikTokVideo(kw, ctx.message?.threadId, ctx.api);
      if (video) {
        const captionLines = [
          `${label} • TikTok`,
          `🔍 Từ khoá: ${kw}`,
          ...(video.title ? [`📝 ${video.title.slice(0, 140)}`] : []),
          ...(video.authorName ? [`👤 ${video.authorName}${video.likes ? ` | ❤️ ${video.likes.toLocaleString("vi-VN")}` : ""}`] : []),
        ];
        await sendTikTokVideoToZalo(ctx, video, captionLines.join("\n"));
        return;
      }
    } catch {}
  }

  return ctx.fail(`Không tìm được video TikTok phù hợp cho "${activeKeyword}" lúc này. Vui lòng thử lại sau giây lát!`);
}

/** !facebookprofile <link hoặc username> */
export async function facebookProfileCommand(ctx) {
  const input = ctx.rest.trim();
  if (!input) return ctx.fail(`Dùng: ${ctx.prefix}facebookprofile <link Facebook hoặc username>`);
  const profileUrl = /^https?:\/\//i.test(input) ? input : `https://www.facebook.com/${encodeURIComponent(input.replace(/^@/, ""))}`;
  await assertSafeUrl(profileUrl);
  const parsed = await ctx.api.parseLink?.(profileUrl).catch(() => null);
  const d = parsed?.data || parsed || {};
  const lines = [
    "📘 THÔNG TIN FACEBOOK",
    `• Tên/Tiêu đề: ${d.title || input}`,
    ...(d.desc ? [`• Mô tả: ${d.desc}`] : []),
    `• Liên kết: ${profileUrl}`,
  ];
  if (d.thumb && /^https?:\/\//i.test(d.thumb)) {
    try {
      await sendRemoteImage(ctx, d.thumb, lines.join("\n"));
      return;
    } catch {}
  }
  await ctx.ok(lines.join("\n"));
}

/** !i4tiktok <username> */
export async function infoTikTokCommand(ctx) {
  const user = ctx.rest.trim().replace(/^@/, "").replace(/^https?:\/\/(?:www\.)?tiktok\.com\/@/i, "").split(/[/?]/)[0];
  if (!user) return ctx.fail(`Dùng: ${ctx.prefix}i4tiktok <username TikTok>`);
  const res = await fetchJson(`https://www.tikwm.com/api/user/info?unique_id=${encodeURIComponent(user)}`, { timeoutMs: 12_000 });
  const u = res?.data?.user;
  const s = res?.data?.stats;
  if (!u) return ctx.fail(`Không tìm thấy tài khoản TikTok "@${user}".`);
  const lines = [
    `🎵 THÔNG TIN TIKTOK: @${u.uniqueId}`,
    `• Tên: ${u.nickname}${u.verified ? " ✅" : ""}`,
    `• ID: ${u.id}`,
    `• Follower: ${Number(s?.followerCount || 0).toLocaleString("vi-VN")}`,
    `• Đang follow: ${Number(s?.followingCount || 0).toLocaleString("vi-VN")}`,
    `• Lượt thích: ${Number(s?.heartCount || 0).toLocaleString("vi-VN")}`,
    `• Video: ${Number(s?.videoCount || 0).toLocaleString("vi-VN")}`,
    ...(u.signature ? [`• Tiểu sử: ${u.signature}`] : []),
  ];
  const avatar = u.avatarLarger || u.avatarMedium;
  if (avatar) {
    try {
      await sendRemoteImage(ctx, avatar, lines.join("\n"));
      return;
    } catch {}
  }
  await ctx.ok(lines.join("\n"));
}

const musicPicker = createChoicePicker();
const tiktokPicker = createChoicePicker();

/** Searches TikTok by keyword and returns up to `limit` video candidates (10 by default) for user selection. */
async function searchTikTokCandidateVideos(keyword, limit = 10) {
  const rawKw = String(keyword || "").trim();
  if (!rawKw) return [];
  const cacheKey = rawKw.toLowerCase();
  const cachedCards = keywordCardCache.get(cacheKey);
  if (cachedCards && Date.now() - cachedCards.at < KEYWORD_CACHE_TTL_MS && cachedCards.cards.length) {
    return cachedCards.cards.slice(0, limit);
  }

  const directVideos = await searchTikTokDirectVideos(rawKw);
  if (directVideos.length) return directVideos.slice(0, limit);

  return searchTikTokBingCards(rawKw, limit);
}

/** True when the user just searched ^tiktok and replied with a video number (1..10). */
export function isPickingTikTok(api, message, raw) {
  return tiktokPicker.isPicking(api, message, raw);
}

/** Handles number selection (1..10) after a ^tiktok search and deletes the search-result message. */
export async function handleTikTokChoice(ctx, raw) {
  const choice = await tiktokPicker.consume(ctx, raw);
  if (!choice) return false;
  const { item: picked, entry } = choice;
  const video = picked.playUrl ? picked : await resolveTikTokVideo(picked.url);
  if (!video?.playUrl) {
    await ctx.fail("Không tải được video TikTok này, vui lòng chọn số khác hoặc tìm lại!");
    return true;
  }
  const title = video.title || picked.title || "";
  const authorName = video.authorName || picked.authorName || "";
  const caption = [
    `🎵 TikTok: ${entry.keyword}`,
    ...(title ? [`📝 ${title.slice(0, 140)}`] : []),
    ...(authorName ? [`👤 ${authorName}${video.likes ? ` | ❤️ ${video.likes.toLocaleString("vi-VN")}` : ""}`] : []),
  ].join("\n");
  await sendTikTokVideoToZalo(ctx, video, caption);
  return true;
}

/** !tiktok <link video | từ khoá tìm kiếm | số chọn | -p từ khoá> */
export async function tiktokCommand(ctx) {
  const input = ctx.rest.trim();
  if (!input) {
    return ctx.fail(
      `Dùng: ${ctx.prefix}tiktok <link video TikTok | từ khoá tìm kiếm>\n` +
      `• Ví dụ: ${ctx.prefix}tiktok nhạc chill\n` +
      `• Gửi nhanh video đầu tiên: ${ctx.prefix}tiktok -p nhạc chill`,
    );
  }
  if (/^(?:10|[1-9])$/.test(input) && isPickingTikTok(ctx.api, ctx.message, input)) {
    return handleTikTokChoice(ctx, input);
  }
  if (/^https?:\/\/.*tiktok\.com/i.test(input)) {
    const video = await resolveTikTokVideo(input);
    if (!video?.playUrl) return ctx.fail("Không tải được video TikTok này.");
    const caption = [
      `🎵 ${video.title || "Video TikTok"}`,
      ...(video.authorName ? [`👤 ${video.authorName}${video.likes ? ` | ❤️ ${video.likes.toLocaleString("vi-VN")}` : ""}`] : []),
    ].join("\n");
    await sendTikTokVideoToZalo(ctx, video, caption);
    return;
  }

  const instant = /^(?:-p|play)\s+(.+)$/i.exec(input);
  const keyword = instant ? instant[1].trim() : input;
  const videos = await searchTikTokCandidateVideos(keyword, 10);
  if (!videos.length) return ctx.fail(`Không tìm thấy video TikTok cho "${keyword}".`);

  if (instant || videos.length === 1) {
    const first = videos[0];
    const video = first.playUrl ? first : await resolveTikTokVideo(first.url);
    if (!video?.playUrl) return ctx.fail(`Không tải được video TikTok cho "${keyword}".`);
    const title = video.title || first.title || "";
    const authorName = video.authorName || first.authorName || "";
    const caption = [
      `🎵 TikTok: ${keyword}`,
      ...(title ? [`📝 ${title.slice(0, 140)}`] : []),
      ...(authorName ? [`👤 ${authorName}${video.likes ? ` | ❤️ ${video.likes.toLocaleString("vi-VN")}` : ""}`] : []),
    ].join("\n");
    await sendTikTokVideoToZalo(ctx, video, caption);
    return;
  }

  const lines = videos.map((v, i) => {
    const title = (v.title || "Video TikTok").replace(/\s+/g, " ").trim();
    const shortTitle = title.length > 65 ? `${title.slice(0, 62)}...` : title;
    const durLabel = v.durationSec >= 60
      ? `${Math.floor(v.durationSec / 60)}p${String(v.durationSec % 60).padStart(2, "0")}s`
      : `${v.durationSec}s`;
    const meta = [
      v.authorName ? `👤 ${v.authorName}` : null,
      `⏱️ ${durLabel}`,
      v.likes ? `❤️ ${v.likes.toLocaleString("vi-VN")}` : (v.viewsText ? `👁️ ${v.viewsText}` : null),
    ].filter(Boolean).join(" | ");
    return `${i + 1}. ${shortTitle}\n   ${meta}`;
  });
  const textFallback =
    `🎵 KẾT QUẢ TIKTOK (${videos.length} video): "${keyword}"\n\n` +
    `${lines.join("\n\n")}\n\n` +
    `👉 Nhắn số (1-${videos.length}) để tải & gửi video (hết hạn sau 3 phút).`;

  let imgPath = null;
  let sentResult = null;
  try {
    imgPath = await createTikTokSearchCard({ query: keyword, videos, prefix: ctx.prefix });
    sentResult = await sendMessageImageNotQuote(
      ctx.api,
      { message: `🎵 Kết quả TikTok (${videos.length} video): "${keyword}"\n👉 Nhắn số 1-${videos.length} để tải & gửi video!` },
      ctx.message.threadId,
      imgPath,
      180_000,
      true,
      false,
      ctx.message.type,
    );
  } catch (error) {
    console.error("[tiktok] Không tạo được ảnh danh sách, gửi chữ:", error.message);
    sentResult = await ctx.ok(textFallback);
  } finally {
    await deleteFile(imgPath);
  }
  tiktokPicker.set(ctx.api, ctx.message, videos, { keyword, sentResult });
}

/** !youtube <từ khoá hoặc link YouTube> */
export async function youtubeCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}youtube <từ khoá hoặc link YouTube>`);
  if (/^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)/i.test(q)) {
    const oembed = await fetchJson(`https://www.youtube.com/oembed?url=${encodeURIComponent(q)}&format=json`, { timeoutMs: 10_000 });
    const caption = `▶️ YOUTUBE\n• Tiêu đề: ${oembed.title}\n• Kênh: ${oembed.author_name}\n• Link: ${q}`;
    if (oembed.thumbnail_url) {
      try {
        await sendRemoteImage(ctx, oembed.thumbnail_url, caption);
        return;
      } catch {}
    }
    return ctx.ok(caption);
  }
  const html = await fetchText(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, { timeoutMs: 12_000 });
  const match = /var ytInitialData = (\{[\s\S]*?\});<\/script>/.exec(html);
  const results = [];
  if (match) {
    try {
      const data = JSON.parse(match[1]);
      const sections = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
      for (const sec of sections) {
        for (const item of sec?.itemSectionRenderer?.contents || []) {
          const v = item.videoRenderer;
          if (!v?.videoId) continue;
          const title = v.title?.runs?.map((r) => r.text).join("") || "";
          const channel = v.ownerText?.runs?.[0]?.text || "";
          const dur = v.lengthText?.simpleText || "";
          const views = v.shortViewCountText?.simpleText || "";
          results.push({ id: v.videoId, title, channel, dur, views });
          if (results.length >= 6) break;
        }
        if (results.length >= 6) break;
      }
    } catch {}
  }
  if (!results.length) return ctx.fail(`Không tìm thấy video YouTube cho "${q}".`);
  const lines = results.map((v, i) => `${i + 1}. ${v.title}\n   👤 ${v.channel} | ⏱️ ${v.dur} | 👁️ ${v.views}\n   🔗 https://youtu.be/${v.id}`);
  return ctx.ok(`▶️ KẾT QUẢ YOUTUBE: "${q}"\n\n${lines.join("\n\n")}`);
}

/** !capcut <link mẫu CapCut> */
export async function capcutCommand(ctx) {
  const link = ctx.args.find((a) => /^https?:\/\//i.test(a));
  if (!link || !/capcut\.com/i.test(link)) {
    return ctx.fail(`Dùng: ${ctx.prefix}capcut <link mẫu CapCut>`);
  }
  await assertSafeUrl(link);
  const html = await fetchText(link, { timeoutMs: 12_000 });
  const title = stripHtml(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i.exec(html)?.[1] || "");
  const desc = stripHtml(/<meta[^>]*property="og:description"[^>]*content="([^"]+)"/i.exec(html)?.[1] || "");
  const videoUrl = /"video_url":"(https:[^"]+)"/.exec(html)?.[1]?.replace(/\\u002F/g, "/") || "";
  const coverUrl = /<meta[^>]*property="og:image"[^>]*content="([^"]+)"/i.exec(html)?.[1] || null;
  if (videoUrl) {
    await sendRemoteVideoViaZalo(ctx, videoUrl, {
      caption: `✂️ CapCut: ${title || "Mẫu CapCut"}${desc ? `\n${desc}` : ""}`,
      coverUrl,
    });
    return;
  }
  return ctx.ok(`✂️ MẪU CAPCUT\n• Tiêu đề: ${title || "Mẫu CapCut"}\n${desc ? `• Mô tả: ${desc}\n` : ""}• Link: ${link}`);
}

/** True when the user just searched ^scl and replied with a track number (1..6). */
export function isPickingMusic(api, message, raw) {
  return musicPicker.isPicking(api, message, raw);
}

/** Sends a Now-Playing Canvas card AND downloads/sends full AAC voice IN PARALLEL for instant speed. */
async function sendSoundCloudTrack(ctx, track, providerLabel = "SOUNDCLOUD") {
  const caption = [
    `☁️ ${providerLabel}: ${track.title}`,
    `• Nghệ sĩ: ${track.artist}`,
    `• Thời lượng: ${formatDuration(track.durationMs)}${track.plays ? ` | ▶️ ${formatCount(track.plays)}` : ""}`,
    ...(track.permalinkUrl ? [`• Link: ${track.permalinkUrl}`] : []),
  ].join("\n");

  // Run Now-Playing card image AND audio download+upload simultaneously!
  const cardTask = (async () => {
    let cardPath = null;
    try {
      cardPath = await createNowPlayingCard({ track, provider: providerLabel });
      await sendMessageImageNotQuote(
        ctx.api,
        { message: caption },
        ctx.message.threadId,
        cardPath,
        0,
        true,
        false,
        ctx.message.type,
      );
    } catch (error) {
      console.error(`[${providerLabel}] Lỗi tạo/gửi ảnh phát nhạc:`, error.message);
      await ctx.ok(caption);
    } finally {
      await deleteFile(cardPath);
    }
  })();

  const voiceTask = (async () => {
    const m4aPath = path.join(tempDir, `sc_${randomIDTemp()}.m4a`);
    try {
      await downloadSoundCloudToM4a(track, m4aPath);
      const [uploaded] = await ctx.api.uploadAttachment([m4aPath], ctx.message.threadId, ctx.message.type, { uploadCloud: true });
      const voiceUrl = uploaded?.fileUrl || uploaded?.normalUrl;
      if (!voiceUrl) throw new Error("Không tải được file nhạc lên Zalo Cloud.");
      await ctx.api.sendVoice(ctx.message, voiceUrl, 0);
    } catch (error) {
      console.error(`[${providerLabel}] Lỗi gửi voice nhạc:`, error.message);
      await ctx.fail(`Không gửi được file âm thanh (${error.message}). Bạn có thể nghe trực tiếp qua link ở trên.`);
    } finally {
      await deleteFile(m4aPath);
    }
  })();

  await Promise.all([cardTask, voiceTask]);
}

/** Handles bare number selection (1..6) after a ^scl search and deletes the search-result message. */
export async function handleMusicChoice(ctx, raw) {
  const choice = await musicPicker.consume(ctx, raw);
  if (!choice) return false;
  await sendSoundCloudTrack(ctx, choice.item, "SOUNDCLOUD");
  return true;
}

/** Helper: prefers full SoundCloud track, falls back to iTunes 30s preview. */
async function searchAndSendMusic(ctx, q, providerLabel) {
  try {
    const scTracks = await searchSoundCloud(q, 1);
    if (scTracks.length) {
      await sendSoundCloudTrack(ctx, scTracks[0], providerLabel);
      return;
    }
  } catch (error) {
    console.warn(`[${providerLabel}] SoundCloud fallback sang iTunes:`, error.message);
  }

  const data = await fetchJson(
    `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=VN&media=music&limit=5`,
    { timeoutMs: 12_000 },
  );
  const tracks = data?.results || [];
  if (!tracks.length) return ctx.fail(`Không tìm thấy bài hát "${q}" trên ${providerLabel}.`);
  const top = tracks[0];
  const caption = [
    `🎧 ${providerLabel}: ${top.trackName}`,
    `• Ca sĩ: ${top.artistName}`,
    `• Album: ${top.collectionName || "Single"}`,
    `• Thời lượng: ${formatDuration(top.trackTimeMillis)} (nghe thử 30s)`,
    ...(top.trackViewUrl ? [`• Nghe đầy đủ: ${top.trackViewUrl}`] : []),
  ].join("\n");
  await ctx.ok(caption);
  if (top.previewUrl) {
    const tmp = path.join(tempDir, `music_${randomIDTemp()}.m4a`);
    try {
      await safeDownload(top.previewUrl, tmp, { maxBytes: 8 * 1024 * 1024 });
      await sendLocalAsVoice(ctx, tmp);
    } catch (error) {
      console.error(`[${providerLabel}] Lỗi gửi voice iTunes:`, error.message);
    } finally {
      await deleteFile(tmp);
    }
  }
}

/** !scl / !soundcloud <tên bài | link | số chọn | -p tên bài> */
export async function soundcloudCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) {
    return ctx.fail(
      `Dùng: ${ctx.prefix}soundcloud <tên bài hát | link SoundCloud>\n` +
      `• Ví dụ: ${ctx.prefix}soundcloud Lạc Trôi\n` +
      `• Phát nhanh bài đầu tiên: ${ctx.prefix}soundcloud -p Lạc Trôi`,
    );
  }

  // Allow "^scl 1" to pick from the user's recent search list
  if (/^[1-9]$/.test(q) && isPickingMusic(ctx.api, ctx.message, q)) {
    return handleMusicChoice(ctx, q);
  }

  // Direct SoundCloud track/playlist link
  if (/^https?:\/\/(?:[\w-]+\.)?(?:soundcloud\.com|on\.soundcloud\.com)/i.test(q)) {
    const track = await resolveSoundCloudUrl(q);
    if (!track) return ctx.fail("Không tải được thông tin bài hát từ link SoundCloud này.");
    return sendSoundCloudTrack(ctx, track, "SOUNDCLOUD");
  }

  // Instant play mode: "^scl -p <tên bài>" or "^scl play <tên bài>"
  const instant = /^(?:-p|play)\s+(.+)$/i.exec(q);
  const keyword = instant ? instant[1].trim() : q;
  let tracks = [];
  try {
    tracks = await searchSoundCloud(keyword, 6);
  } catch (error) {
    console.warn("[SoundCloud] Lỗi tìm kiếm, chuyển sang iTunes:", error.message);
  }
  if (!tracks.length) {
    return searchAndSendMusic(ctx, keyword, "SOUNDCLOUD");
  }
  if (instant || tracks.length === 1) {
    return sendSoundCloudTrack(ctx, tracks[0], "SOUNDCLOUD");
  }

  let imgPath = null;
  let sentResult = null;
  try {
    imgPath = await createMusicSearchCard({ query: keyword, tracks, prefix: ctx.prefix });
    sentResult = await sendMessageImageNotQuote(
      ctx.api,
      { message: `☁️ Kết quả SoundCloud: "${keyword}"\n👉 Nhắn số 1-${tracks.length} để phát nguyên bài!` },
      ctx.message.threadId,
      imgPath,
      180_000,
      true,
      false,
      ctx.message.type,
    );
  } catch (error) {
    console.error("[scl] Không tạo được ảnh danh sách, gửi chữ:", error.message);
    sentResult = await ctx.ok(textFallback);
  } finally {
    await deleteFile(imgPath);
  }
  musicPicker.set(ctx.api, ctx.message, tracks, { sentResult });
}

/** !mixcloud <từ khoá> - API chính thức miễn phí api.mixcloud.com */
export async function mixcloudCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}mixcloud <từ khoá DJ / mixset>`);
  const data = await fetchJson(`https://api.mixcloud.com/search/?q=${encodeURIComponent(q)}&type=cloudcast&limit=6`, { timeoutMs: 12_000 });
  const items = data?.data || [];
  if (!items.length) return ctx.fail(`Không tìm thấy mixset Mixcloud cho "${q}".`);
  const lines = items.map(
    (it, i) => `${i + 1}. ${it.name}\n   🎧 DJ: ${it.user?.name || "—"} | ⏱️ ${Math.round((it.audio_length || 0) / 60)} phút\n   🔗 ${it.url}`,
  );
  return ctx.ok(`🎛️ KẾT QUẢ MIXCLOUD: "${q}"\n\n${lines.join("\n\n")}`);
}

/** !zingmp3 <tên bài hát> */
export async function zingMp3Command(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}zingmp3 <tên bài hát hoặc ca sĩ>`);
  await searchAndSendMusic(ctx, q, "ZING MP3");
}

/** !zingchart / !bxh - BXH nhạc Việt Top 15 dạng ảnh thẻ */
export async function zingChartCommand(ctx) {
  let items = [];
  try {
    const rss = await fetchJson("https://itunes.apple.com/vn/rss/topsongs/limit=15/json", { timeoutMs: 10_000 });
    items = (rss?.feed?.entry || []).map((e) => ({
      name: e["im:name"]?.label || "—",
      artist: e["im:artist"]?.label || "—",
    }));
  } catch {}
  if (!items.length) {
    try {
      const data = await fetchJson("https://rss.applemarketingtools.com/api/v2/vn/music/most-played/15/songs.json", { timeoutMs: 10_000 });
      items = (data?.feed?.results || []).map((s) => ({ name: s.name || "—", artist: s.artistName || "—" }));
    } catch {}
  }
  if (!items.length) return ctx.fail("Không tải được bảng xếp hạng nhạc lúc này.");

  const fallback =
    `🔥 TOP 15 BXH NHẠC VIỆT HÔM NAY\n\n` +
    items.map((s, i) => `${i + 1}. ${s.name} — ${s.artist}`).join("\n") +
    `\n\n👉 Gõ ${ctx.prefix}soundcloud <tên bài> để nghe full bài!`;

  let imgPath = null;
  try {
    imgPath = await createChartCard({ title: "TOP 15 BXH NHẠC VIỆT", items, prefix: ctx.prefix });
    await sendMessageImageNotQuote(
      ctx.api,
      { message: `🔥 TOP 15 BXH NHẠC VIỆT HÔM NAY\n👉 Gõ ${ctx.prefix}soundcloud <tên bài> để nghe full bài!` },
      ctx.message.threadId,
      imgPath,
      300_000,
      true,
      false,
      ctx.message.type,
    );
  } catch (error) {
    console.error("[zingchart] Không tạo được ảnh BXH, gửi chữ:", error.message);
    await ctx.ok(fallback);
  } finally {
    await deleteFile(imgPath);
  }
}

/** !nhaccuatui <tên bài hát> - tìm nhạc + lời bài hát (lrclib.net) */
export async function nhacCuaTuiCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}nhaccuatui <tên bài hát>`);
  await searchAndSendMusic(ctx, q, "NHACCUATUI");
  const lyrics = await fetchJson(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, { timeoutMs: 10_000 }).catch(() => []);
  const plain = lyrics?.[0]?.plainLyrics;
  if (plain) {
    await ctx.ok(`📝 LỜI BÀI HÁT (${lyrics[0].trackName} - ${lyrics[0].artistName}):\n\n${plain.slice(0, 1400)}${plain.length > 1400 ? "\n..." : ""}`);
  }
}

/** !spotify <tên bài hát hoặc link Spotify> */
export async function spotifyCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}spotify <tên bài hát hoặc link Spotify>`);
  if (/^https?:\/\/open\.spotify\.com/i.test(q)) {
    const oembed = await fetchJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(q)}`, { timeoutMs: 10_000 });
    return ctx.ok(`🟢 SPOTIFY\n• Bài hát: ${oembed.title}\n• Link: ${q}`);
  }
  await searchAndSendMusic(ctx, q, "SPOTIFY");
}

/** !spotifydownload <link hoặc tên bài hát Spotify> */
export async function spotifyDownloadCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}spotifydownload <link Spotify hoặc tên bài hát>`);
  let query = q;
  if (/^https?:\/\/open\.spotify\.com/i.test(q)) {
    const oembed = await fetchJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(q)}`, { timeoutMs: 10_000 }).catch(() => null);
    if (oembed?.title) query = oembed.title;
  }
  await searchAndSendMusic(ctx, query, "SPOTIFY AUDIO");
}

/** !truyentranh <tên truyện> - API chính thức MangaDex */
export async function mangaCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}truyentranh <tên truyện tranh / manga>`);
  const data = await fetchJson(
    `https://api.mangadex.org/manga?title=${encodeURIComponent(q)}&limit=5&includes[]=cover_art&contentRating[]=safe&contentRating[]=suggestive`,
    { timeoutMs: 12_000 },
  );
  const items = data?.data || [];
  if (!items.length) return ctx.fail(`Không tìm thấy truyện tranh "${q}".`);
  const lines = items.map((m, i) => {
    const title = m.attributes?.title?.vi || m.attributes?.title?.en || Object.values(m.attributes?.title || {})[0] || "Không rõ";
    const status = m.attributes?.status || "";
    const year = m.attributes?.year || "";
    return `${i + 1}. ${title} (${year || "?"} | ${status})\n   🔗 https://mangadex.org/title/${m.id}`;
  });
  return ctx.ok(`📚 TRUYỆN TRANH — "${q}":\n\n${lines.join("\n\n")}`);
}

const DONGHUA_SCHEDULE = {
  2: ["Tiên Nghịch (Renegade Immortal)", "Đấu La Đại Lục 2 (Tuyệt Thế Đường Môn - phụ)", "Vạn Giới Độc Tôn"],
  3: ["Thôn Phệ Tinh Không (Swallowed Star)", "Linh Kiếm Tôn", "Võ Thần Chúa Tể"],
  4: ["Già Thiên (Shrouded the Heavens)", "Tây Hành Kỷ", "Tinh Thần Biến"],
  5: ["Thần Ấn Vương Tọa (Throne of Seal)", "Sư Huynh A Sư Huynh", "Bách Luyện Thành Thần"],
  6: ["Thế Giới Hoàn Mỹ (Perfect World)", "Đại Chúa Tể", "Kiếm Lai"],
  7: ["Phàm Nhân Tu Tiên", "Đấu La Đại Lục 2 (Tuyệt Thế Đường Môn)", "Thương Nguyên Đồ"],
  8: ["Đấu Phá Thương Khung (Battle Through the Heavens)", "Nhất Niệm Vĩnh Hằng", "Mục Thần Ký"],
};

/** !lichhoathinh3dtrungquoc [2..8|cn] */
export async function donghuaScheduleCommand(ctx) {
  const arg = (ctx.args[0] || "").toLowerCase();
  const dayNum = arg === "cn" || arg === "8" ? 8 : Number(arg);
  if (DONGHUA_SCHEDULE[dayNum]) {
    const label = dayNum === 8 ? "Chủ Nhật" : `Thứ ${dayNum}`;
    return ctx.ok(`🐉 LỊCH CHIẾU HOẠT HÌNH 3D TRUNG QUỐC (${label}):\n${DONGHUA_SCHEDULE[dayNum].map((s) => `• ${s}`).join("\n")}`);
  }
  const lines = Object.entries(DONGHUA_SCHEDULE).map(
    ([d, list]) => `• ${d === "8" ? "Chủ Nhật" : `Thứ ${d}`}: ${list.join(", ")}`,
  );
  return ctx.ok(`🐉 LỊCH CHIẾU HOẠT HÌNH 3D TRUNG QUỐC TRONG TUẦN\n\n${lines.join("\n")}`);
}

/** !hoathinh3dtrungquoc / !hoathinh3dtrungquocthuyetminh <tên phim> - AniList GraphQL API */
export async function donghuaSearchCommand(ctx, isThuyetMinh = false) {
  const q = ctx.rest.trim();
  if (!q) {
    return ctx.fail(`Dùng: ${ctx.prefix}${isThuyetMinh ? "hoathinh3dtrungquocthuyetminh" : "hoathinh3dtrungquoc"} <tên hoạt hình 3D>`);
  }
  const res = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      query: `query ($search: String) {
        Page(perPage: 5) {
          media(search: $search, type: ANIME, countryOfOrigin: CN) {
            title { romaji english native }
            episodes status averageScore seasonYear siteUrl
            coverImage { large }
          }
        }
      }`,
      variables: { search: q },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`AniList HTTP ${res.status}`);
  const json = await res.json();
  const list = json?.data?.Page?.media || [];
  if (!list.length) return ctx.fail(`Không tìm thấy hoạt hình 3D Trung Quốc cho "${q}".`);
  const top = list[0];
  const lines = [
    `🐉 HOẠT HÌNH 3D TRUNG QUỐC${isThuyetMinh ? " (THUYẾT MINH)" : ""}`,
    ...list.map(
      (m, i) => `${i + 1}. ${m.title?.english || m.title?.romaji} (${m.title?.native || ""})\n   • Số tập: ${m.episodes || "Đang chiếu"} | Điểm: ${m.averageScore || "?"}/100 | ${m.status}\n   🔗 ${m.siteUrl}`,
    ),
  ];
  if (top.coverImage?.large) {
    try {
      await sendRemoteImage(ctx, top.coverImage.large, lines.join("\n"));
      return;
    } catch {}
  }
  return ctx.ok(lines.join("\n"));
}
