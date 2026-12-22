import path from "node:path";
import { getSetting, setSetting } from "../database/db.js";
import { sendMessageImageNotQuote, sendMessageResultRequest } from "../chat-style/chat-style.js";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { deleteFile } from "../utils/util.js";
import { formatDurationVN } from "../utils/system-info.js";
import { safeDownload } from "./net-safe.js";

const POLL_MS = 60_000;
const MAX_TARGETS = 20;
const MAX_HISTORY_ENTRIES = 500;
const runningBots = new Set();
const writeQueues = new Map();
const historyQueues = new Map();
const memoryHistory = new Map();

const watchKey = (api) => `fbwatch:${api.getBotId()}`;
const historyKey = (api) => `fbhistory:${api.getBotId()}`;

/** Formats a timestamp (ms) in Vietnam timezone as "HH:mm:ss DD/MM/YYYY". */
export function formatFbTimestamp(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "";
  return new Date(n).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Formats elapsed time between `sinceMs` and `nowMs` using compact Vietnamese units. */
export function formatFbElapsed(sinceMs, nowMs = Date.now()) {
  const diffSec = Math.max(0, Math.floor((Number(nowMs) - Number(sinceMs)) / 1000));
  return formatDurationVN(diffSec);
}

/** Parses a raw UID, Facebook URL, or username into a normalized target object. */
export function parseFbTarget(rawToken) {
  const token = String(rawToken || "").trim().replace(/^@/, "");
  if (!token) return null;
  if (/^\d{1,30}$/.test(token)) {
    return { key: token, uid: token, label: token, url: `https://www.facebook.com/${token}` };
  }
  const urlStr = /^https?:\/\//i.test(token) ? token : `https://www.facebook.com/${token}`;
  try {
    const u = new URL(urlStr);
    if (!/(?:^|\.)(?:facebook\.com|fb\.com|fb\.me)$/i.test(u.hostname)) return null;
    const idParam = u.searchParams.get("id");
    if (idParam && /^\d{1,30}$/.test(idParam)) {
      return {
        key: idParam,
        uid: idParam,
        label: idParam,
        url: `https://www.facebook.com/profile.php?id=${idParam}`,
      };
    }
    const parts = u.pathname.split("/").filter(Boolean);
    const numericSeg = [...parts].reverse().find((seg) => /^\d{1,30}$/.test(seg));
    if (numericSeg) {
      return {
        key: numericSeg,
        uid: numericSeg,
        label: numericSeg,
        url: `https://www.facebook.com/${numericSeg}`,
      };
    }
    const slug = parts[0];
    if (slug && !["profile.php", "share", "sharer.php", "watch", "reel", "groups", "events", "pages"].includes(slug.toLowerCase())) {
      const cleanSlug = slug.toLowerCase();
      return {
        key: cleanSlug,
        username: slug,
        label: slug,
        url: `https://www.facebook.com/${encodeURIComponent(slug)}`,
      };
    }
    return { key: token.toLowerCase(), username: token, label: token, url: u.href };
  } catch {
    if (/^[a-zA-Z0-9.]{3,60}$/.test(token)) {
      return {
        key: token.toLowerCase(),
        username: token,
        label: token,
        url: `https://www.facebook.com/${encodeURIComponent(token)}`,
      };
    }
    return null;
  }
}

/** Extracts up to `limit` deduplicated Facebook targets from user input. */
export function extractFbTargets(rawInput, limit = MAX_TARGETS) {
  const tokens = String(rawInput || "").split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
  const seen = new Set();
  const targets = [];
  for (const t of tokens) {
    const parsed = parseFbTarget(t);
    if (!parsed || seen.has(parsed.key)) continue;
    seen.add(parsed.key);
    targets.push(parsed);
    if (targets.length >= limit) break;
  }
  return targets;
}

const DESKTOP_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
};

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#039;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function decodeJsonUrl(str) {
  return String(str || "")
    .replace(/\\\//g, "/")
    .replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function isGenericFbTitle(title) {
  const t = String(title || "").trim();
  return (
    !t ||
    /^(error|facebook|log in|log into|đăng nhập|không tìm thấy|bạn phải đăng nhập|you must log in|nội dung này hiện không|this content isn't available|trang này không|page isn't available|page not found|liên kết bạn theo dõi|the link you followed)/i.test(
      t
    )
  );
}

function isGraphPlaceholder(data) {
  const u = String(data?.url || "").trim();
  return !u || /static\.xx\.fbcdn\.net\/rsrc\.php/i.test(u) || /\.gif(?:\?|$)/i.test(u);
}

function isUnavailableFbHtml(html) {
  const visible = String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");
  const text = decodeHtmlEntities(visible);
  return /nội dung này hiện không khả dụng|this content isn't available|trang này không hiển thị|page isn't available|liên kết bạn theo dõi có thể đã hỏng|the link you followed may be broken|tài khoản này đã bị vô hiệu hóa|this account has been disabled/i.test(
    text
  );
}

function isValidAvatarUrl(rawUrl) {
  const u = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(u)) return false;
  if (/static\.xx\.fbcdn\.net\/rsrc\.php/i.test(u)) return false;
  if (/\.gif(?:\?|$)/i.test(u)) return false;
  return true;
}

async function resolveProfileViaHtml(url) {
  try {
    const res = await fetch(url, {
      headers: DESKTOP_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { uid: "", title: "", avatar: "", isDie: res.status === 404 };
    const html = await res.text();

    const ogTitleM =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    const titleTagM = html.match(/<title>([^<]+)<\/title>/i);
    const rawTitle = ogTitleM
      ? decodeHtmlEntities(ogTitleM[1]).trim()
      : titleTagM
        ? decodeHtmlEntities(titleTagM[1]).replace(/\s*\|\s*Facebook.*$/i, "").trim()
        : "";
    const title = isGenericFbTitle(rawTitle) ? "" : rawTitle;

    const ogImageM =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    const picLargeM = html.match(/"profilePicLarge"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/);
    const picMediumM = html.match(/"profilePicMedium"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/);
    const picSmallM = html.match(/"profile_picture"\s*:\s*\{\s*"uri"\s*:\s*"([^"]+)"/);

    const candidates = [
      ogImageM ? decodeHtmlEntities(ogImageM[1]) : "",
      picLargeM ? decodeJsonUrl(picLargeM[1]) : "",
      picMediumM ? decodeJsonUrl(picMediumM[1]) : "",
      picSmallM ? decodeJsonUrl(picSmallM[1]) : "",
    ];
    const uidM =
      html.match(/"userID"\s*:\s*"([1-9]\d{3,})"/) ||
      html.match(/"actorID"\s*:\s*"([1-9]\d{3,})"/) ||
      html.match(/fb:\/\/profile\/([1-9]\d{3,})/);
    const uid = uidM ? uidM[1] : "";

    const avatar = candidates.find(isValidAvatarUrl) || "";
    const isLoginWall = /^(log in|log into|đăng nhập|error)\b/i.test(rawTitle) || /\/login(?:\.php|\/|\?|$)/i.test(String(res.url || ""));
    const isDie = !uid && !title && !avatar && !isLoginWall && (res.status === 404 || isUnavailableFbHtml(html));
    return { uid, title, avatar, isDie };
  } catch {
    return { uid: "", title: "", avatar: "", isDie: false };
  }
}

async function resolveAvatarViaParseLink(api, url) {
  const parsed = await api?.parseLink?.(url).catch(() => null);
  const d = parsed?.data || parsed || {};
  const title = String(d.title || "").trim();
  const thumb = String(d.thumb || "").trim();
  return {
    title: isGenericFbTitle(title) ? "" : title,
    avatar: isValidAvatarUrl(thumb) ? thumb : "",
  };
}

async function checkUidTarget(uid, target, api, preloadedHtmlInfo = null) {
  try {
    const res = await fetch(
      `https://graph.facebook.com/${encodeURIComponent(uid)}/picture?type=large&redirect=false`,
      { signal: AbortSignal.timeout(10_000) }
    );
    const json = await res.json().catch(() => null);
    if (res.status === 200 && json?.data?.url) {
      const graphAvatar = !json.data.is_silhouette && isValidAvatarUrl(json.data.url) ? String(json.data.url) : "";
      const htmlInfo = preloadedHtmlInfo || await resolveProfileViaHtml(target.url);
      let title = htmlInfo.title;
      let avatar = htmlInfo.avatar || graphAvatar;
      if (!avatar || !title) {
        const linkInfo = await resolveAvatarViaParseLink(api, target.url);
        if (!title) title = linkInfo.title;
        if (!avatar) avatar = linkInfo.avatar;
      }
      if (isGraphPlaceholder(json.data) && !htmlInfo.title && !htmlInfo.avatar) {
        return { status: "die", key: target.key, label: target.label, url: target.url, avatar: "" };
      }
      return {
        status: "live",
        key: target.key,
        label: target.label,
        title,
        url: target.url,
        avatar,
      };
    }
    if (res.status === 400) {
      const msg = String(json?.error?.message || "");
      const code = json?.error?.code;
      if (code === 803 || code === 100 || /does not exist|unsupported get request/i.test(msg)) {
        return { status: "die", key: target.key, label: target.label, url: target.url, avatar: "" };
      }
      return { status: "unknown", key: target.key, label: target.label, url: target.url, avatar: "", reason: msg || "HTTP 400" };
    }
    return { status: "unknown", key: target.key, label: target.label, url: target.url, avatar: "", reason: `HTTP ${res.status}` };
  } catch (err) {
    return { status: "unknown", key: target.key, label: target.label, url: target.url, avatar: "", reason: err?.message || "Lỗi kết nối" };
  }
}

/** Checks whether a single Facebook target is live, die, or unknown, and resolves its avatar if available. */
export async function checkSingleFb(target, api) {
  if (target.uid) {
    return checkUidTarget(target.uid, target, api);
  }

  // Never trust Zalo's cached parseLink title alone to mark a username link as live.
  const htmlInfo = await resolveProfileViaHtml(target.url);
  if (htmlInfo.uid) {
    return checkUidTarget(htmlInfo.uid, target, api, htmlInfo);
  }
  if (htmlInfo.title) {
    let avatar = htmlInfo.avatar;
    if (!avatar) {
      const linkInfo = await resolveAvatarViaParseLink(api, target.url);
      avatar = linkInfo.avatar;
    }
    return { status: "live", key: target.key, label: target.label, title: htmlInfo.title, url: target.url, avatar };
  }
  if (htmlInfo.isDie) {
    return { status: "die", key: target.key, label: target.label, url: target.url, avatar: "" };
  }
  return {
    status: "unknown",
    key: target.key,
    label: target.label,
    url: target.url,
    avatar: "",
    reason: "Không lấy được UID/hồ sơ công khai — nên dùng UID số hoặc link profile.php?id=...",
  };
}

async function loadFbHistory(api) {
  const botId = typeof api?.getBotId === "function" ? String(api.getBotId() || "") : "";
  if (!botId) return memoryHistory.get("default") || {};
  const data = await getSetting(historyKey(api), {});
  return data && typeof data === "object" && !Array.isArray(data) ? data : {};
}

async function saveFbHistory(api, next) {
  const botId = typeof api?.getBotId === "function" ? String(api.getBotId() || "") : "";
  if (!botId) {
    memoryHistory.set("default", next);
    return;
  }
  await setSetting(historyKey(api), next);
}

function recordFbStatusHistory(api, results, now = Date.now()) {
  const botId = typeof api?.getBotId === "function" ? String(api.getBotId() || "default") : "default";
  const nextWrite = (historyQueues.get(botId) || Promise.resolve()).then(async () => {
    const history = { ...(await loadFbHistory(api)) };
    const enriched = results.map((r) => {
      const prev = history[r.key] || {};
      let statusSince = prev.statusSince || null;
      let liveAt = prev.liveAt || null;
      let dieAt = prev.dieAt || null;

      if (r.status === "live") {
        if (prev.status !== "live" || !liveAt) {
          liveAt = now;
          statusSince = now;
        } else {
          statusSince = prev.statusSince || liveAt;
        }
      } else if (r.status === "die") {
        if (prev.status !== "die" || !dieAt) {
          dieAt = now;
          statusSince = now;
        } else {
          statusSince = prev.statusSince || dieAt;
        }
      }

      history[r.key] = {
        status: r.status === "live" || r.status === "die" ? r.status : (prev.status || r.status),
        statusSince,
        liveAt,
        dieAt,
        lastCheckedAt: now,
      };

      return { ...r, checkedAt: now, statusSince, liveAt, dieAt };
    });

    const keys = Object.keys(history);
    if (keys.length > MAX_HISTORY_ENTRIES) {
      keys
        .sort((a, b) => (history[a]?.lastCheckedAt || 0) - (history[b]?.lastCheckedAt || 0))
        .slice(0, keys.length - MAX_HISTORY_ENTRIES)
        .forEach((k) => delete history[k]);
    }
    await saveFbHistory(api, history);
    return enriched;
  });
  historyQueues.set(botId, nextWrite.catch(() => {}));
  return nextWrite;
}

/** Checks multiple Facebook targets with bounded concurrency and records live/die timestamps. */
export async function checkFbTargets(targets, api, concurrency = 5) {
  const results = new Array(targets.length);
  let nextIdx = 0;
  const workers = Math.min(concurrency, targets.length);
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (;;) {
        const i = nextIdx++;
        if (i >= targets.length) return;
        results[i] = await checkSingleFb(targets[i], api);
      }
    })
  );
  return recordFbStatusHistory(api, results, Date.now());
}

export async function getFbWatchList(api) {
  const list = await getSetting(watchKey(api), []);
  return Array.isArray(list) ? list : [];
}

function updateFbWatchList(api, updater) {
  const botId = String(api?.getBotId?.() || "default");
  const nextWrite = (writeQueues.get(botId) || Promise.resolve()).then(async () => {
    const current = await getFbWatchList(api);
    const next = await updater(current);
    await setSetting(watchKey(api), next);
    return next;
  });
  writeQueues.set(botId, nextWrite.catch(() => {}));
  return nextWrite;
}

export async function addFbWatch(api, { targets, threadId, threadType, addedBy }) {
  const checked = await checkFbTargets(targets, api);
  const tid = String(threadId);
  await updateFbWatchList(api, (current) => {
    const map = new Map(current.map((item) => [`${item.threadId}:${item.key}`, item]));
    const now = Date.now();
    for (const r of checked) {
      const target = targets.find((t) => t.key === r.key);
      map.set(`${tid}:${r.key}`, {
        key: r.key,
        uid: target?.uid || "",
        username: target?.username || "",
        label: r.label,
        url: r.url,
        threadId: tid,
        threadType: Number(threadType),
        addedBy: String(addedBy || ""),
        lastStatus: r.status,
        statusSince: r.statusSince || now,
        liveAt: r.liveAt || null,
        dieAt: r.dieAt || null,
        avatar: r.avatar || "",
        title: r.title || "",
        updatedAt: now,
      });
    }
    return [...map.values()];
  });
  return checked;
}

export async function removeFbWatch(api, { rawInput, threadId }) {
  const tid = String(threadId);
  const raw = String(rawInput || "").trim();
  let removed = 0;
  await updateFbWatchList(api, (current) => {
    if (raw.toLowerCase() === "all") {
      removed = current.filter((item) => item.threadId === tid).length;
      return current.filter((item) => item.threadId !== tid);
    }
    const targets = extractFbTargets(raw, MAX_TARGETS);
    const keys = new Set(targets.map((t) => t.key));
    const next = current.filter((item) => {
      if (item.threadId === tid && keys.has(item.key)) {
        removed++;
        return false;
      }
      return true;
    });
    return next;
  });
  return removed;
}

async function sendWatchNotice(api, item, result) {
  const now = result.checkedAt || Date.now();
  const statusLabel = result.status === "live"
    ? "🟢 ĐÃ LIVE TRỞ LẠI"
    : "🔴 ĐÃ DIE (Khóa / Không tồn tại)";
  const prevLabel = item.lastStatus === "live" ? "Live" : item.lastStatus === "die" ? "Die" : "Chưa rõ";
  const timeLines = [];
  if (result.status === "live") {
    timeLines.push(`• Thời gian Live: ${formatFbTimestamp(now)}`);
    const prevDieAt = item.dieAt || (item.lastStatus === "die" ? (item.statusSince || item.updatedAt) : null);
    if (prevDieAt) {
      timeLines.push(`• Thời gian Die trước đó: ${formatFbTimestamp(prevDieAt)} (kéo dài ${formatFbElapsed(prevDieAt, now)})`);
    }
  } else {
    timeLines.push(`• Thời gian Die: ${formatFbTimestamp(now)}`);
    const prevLiveAt = item.liveAt || (item.lastStatus === "live" ? (item.statusSince || item.updatedAt) : null);
    if (prevLiveAt) {
      timeLines.push(`• Thời gian Live trước đó: ${formatFbTimestamp(prevLiveAt)} (kéo dài ${formatFbElapsed(prevLiveAt, now)})`);
    }
  }

  const text = [
    "🔔 THÔNG BÁO TRẠNG THÁI FACEBOOK",
    `• Tài khoản: ${result.label}${result.title ? ` (${result.title})` : ""}`,
    `• Trạng thái mới: ${statusLabel}`,
    `• Trước đó: ${prevLabel}`,
    ...timeLines,
    `• Liên kết: ${result.url}`,
  ].join("\n");

  if (result.avatar) {
    const out = path.join(tempDir, `fbwatch_${randomIDTemp()}.jpg`);
    try {
      await safeDownload(result.avatar, out, { maxBytes: 15 * 1024 * 1024 });
      await sendMessageImageNotQuote(api, { message: text }, item.threadId, out, 0, true, false, item.threadType);
      return;
    } catch {
      // Fallback to text-only if image download/send fails
    } finally {
      await deleteFile(out).catch(() => {});
    }
  }
  await sendMessageResultRequest(api, item.threadType, item.threadId, text, true, 0, true, true);
}

/** Polls all watched FB accounts for one bot and notifies only when status changes between live and die. */
export async function pollFbWatchForApi(api) {
  const botId = String(api?.getBotId?.() || "");
  if (!botId || runningBots.has(botId)) return;
  runningBots.add(botId);

  try {
    const list = await getFbWatchList(api);
    if (!list.length) return;

    const uniqueTargets = [];
    const seen = new Set();
    for (const item of list) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      uniqueTargets.push({
        key: item.key,
        uid: item.uid || undefined,
        username: item.username || undefined,
        label: item.label,
        url: item.url,
      });
    }

    const results = await checkFbTargets(uniqueTargets, api);
    const byKey = new Map(results.map((r) => [r.key, r]));
    const changedItems = [];

    await updateFbWatchList(api, (current) => {
      const now = Date.now();
      return current.map((item) => {
        const res = byKey.get(item.key);
        if (!res || res.status === "unknown") return item;
        const statusChanged = item.lastStatus !== res.status;
        const statusSince = statusChanged ? now : (item.statusSince || res.statusSince || item.updatedAt || now);
        const liveAt = res.status === "live"
          ? (statusChanged ? now : (item.liveAt || res.liveAt || statusSince))
          : (item.liveAt || res.liveAt || null);
        const dieAt = res.status === "die"
          ? (statusChanged ? now : (item.dieAt || res.dieAt || statusSince))
          : (item.dieAt || res.dieAt || null);
        if (statusChanged && (res.status === "live" || res.status === "die")) {
          changedItems.push({ prevItem: item, result: { ...res, checkedAt: now, statusSince, liveAt, dieAt } });
        }
        return {
          ...item,
          lastStatus: res.status,
          statusSince,
          liveAt,
          dieAt,
          avatar: res.avatar || item.avatar || "",
          title: res.title || item.title || "",
          updatedAt: now,
        };
      });
    });

    for (const { prevItem, result } of changedItems) {
      await sendWatchNotice(api, prevItem, result).catch((err) => {
        console.warn(`[FbWatch] Không gửi được thông báo (${prevItem.key}):`, err?.message || err);
      });
    }
  } finally {
    runningBots.delete(botId);
  }
}

export function startFbWatchScheduler(allApis) {
  setInterval(() => {
    for (const api of allApis()) {
      pollFbWatchForApi(api).catch((err) => {
        console.warn("[FbWatch] Lỗi kiểm tra định kỳ:", err?.message || err);
      });
    }
  }, POLL_MS).unref();
}
