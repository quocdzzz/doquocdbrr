import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const STORE_PATH = path.join(process.cwd(), "data", "fb-fake-store.json");
const REQUEST_TIMEOUT_MS = 15000;

const DESKTOP_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
  "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
  "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
  "sec-fetch-user": "?1",
  "upgrade-insecure-requests": "1",
};

const MBASIC_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "none",
  "sec-fetch-user": "?1",
  "upgrade-insecure-requests": "1",
};

const IMAGE_HEADERS = {
  "User-Agent": DESKTOP_HEADERS["User-Agent"],
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
  "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
};

async function safeFetch(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function readStore() {
  try {
    if (!fs.existsSync(STORE_PATH)) return {};
    return JSON.parse(fs.readFileSync(STORE_PATH, "utf8")) || {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2) + "\n", "utf8");
}

function getUserBucket(store, userId) {
  const key = String(userId);
  if (!store[key]) {
    store[key] = { clones: [], fakeTarget: null };
  }
  if (!Array.isArray(store[key].clones)) store[key].clones = [];
  return store[key];
}

export function saveUserCloneCookie(userId, parsed) {
  const store = readStore();
  const bucket = getUserBucket(store, userId);

  for (const c of bucket.clones) c.isActive = false;

  const existing =
    parsed.uid && parsed.uid !== "UNKNOWN"
      ? bucket.clones.find((c) => c.uid === parsed.uid)
      : null;

  const entry = existing || {
    uid: parsed.uid || "UNKNOWN",
    password: "",
    twoFa: "",
    token: "",
    cookie: parsed.cookie,
    note: "",
    isActive: true,
    updatedAt: new Date().toISOString(),
  };

  if (parsed.password) entry.password = parsed.password;
  if (parsed.twoFa) entry.twoFa = parsed.twoFa;
  if (parsed.token) entry.token = parsed.token;
  if (parsed.note) entry.note = parsed.note;
  if (parsed.cookie) entry.cookie = parsed.cookie;
  entry.isActive = true;
  entry.updatedAt = new Date().toISOString();

  if (!existing) {
    bucket.clones.unshift(entry);
  }
  writeStore(store);
  return entry;
}

export function listUserCloneCookies(userId) {
  const store = readStore();
  return getUserBucket(store, userId).clones;
}

export function getActiveUserClone(userId) {
  const clones = listUserCloneCookies(userId);
  return clones.find((c) => c.isActive) || clones[0] || null;
}

export function setActiveUserClone(userId, uid) {
  const store = readStore();
  const bucket = getUserBucket(store, userId);
  const target = bucket.clones.find((c) => c.uid === String(uid));
  if (!target) return null;
  for (const c of bucket.clones) c.isActive = c.uid === String(uid);
  writeStore(store);
  return target;
}

export function deleteUserClone(userId, uidOrAll) {
  const store = readStore();
  const bucket = getUserBucket(store, userId);
  if (uidOrAll === "all") {
    const count = bucket.clones.length;
    bucket.clones = [];
    writeStore(store);
    return count;
  }
  const before = bucket.clones.length;
  bucket.clones = bucket.clones.filter((c) => c.uid !== String(uidOrAll));
  if (bucket.clones.length > 0 && !bucket.clones.some((c) => c.isActive)) {
    bucket.clones[0].isActive = true;
  }
  writeStore(store);
  return before - bucket.clones.length;
}

export function saveUserFakeTarget(userId, target) {
  const store = readStore();
  const bucket = getUserBucket(store, userId);
  bucket.fakeTarget = { ...target, updatedAt: new Date().toISOString() };
  writeStore(store);
  return bucket.fakeTarget;
}

export function getUserFakeTarget(userId) {
  const store = readStore();
  return getUserBucket(store, userId).fakeTarget || null;
}

/**
 * Parse cookie input:
 * - "u_user=1000...; xs=..."
 * - "c_user=1000...; xs=..."
 * - "UID|PASS|2FA|Cookie"
 * - "UID|Cookie" or "note|Cookie"
 */
export function parseCookieInput(rawLine) {
  const trimmed = String(rawLine || "").trim();
  if (!trimmed) return null;

  let cookie = "";
  let note = "";
  let fallbackUid = null;
  let password = "";
  let twoFa = "";

  const hasCookieTokens = (str) =>
    /(?:^|;\s*)(?:c_user|u_user|xs)=/i.test(str) ||
    str.includes("c_user=") ||
    str.includes("u_user=") ||
    str.includes("xs=");

  if (!hasCookieTokens(trimmed)) {
    if (!trimmed.includes("|")) return null;
    const parts = trimmed.split("|").map((p) => p.trim());
    if (parts.length < 2 || !parts[0] || !parts[1]) return null;
    const uid = parts[0];
    const password = parts[1];
    const twoFa = parts[2] || "";
    const note = parts.slice(3).filter(Boolean).join(" | ");
    return {
      uid,
      cookie: "",
      password,
      twoFa,
      token: "",
      note,
    };
  }

  if (trimmed.includes("|")) {
    const parts = trimmed.split("|").map((p) => p.trim());
    const cookieIdx = parts.findIndex((p) => hasCookieTokens(p));
    if (cookieIdx < 0) return null;
    cookie = parts[cookieIdx];
    const before = parts.slice(0, cookieIdx);
    const after = parts.slice(cookieIdx + 1);
    const tokenPart = parts.find((p) => /^EAA[A-Za-z0-9]{20,}$/.test(p)) || "";
    if (before[0] && /^\d{4,20}$/.test(before[0])) {
      fallbackUid = before[0];
      if (before.length >= 2) password = before[1] || "";
      if (before.length >= 3) twoFa = before[2] || "";
      if (before.length >= 4) note = before.slice(3).join(" | ");
    } else if (before[0]) {
      note = before.join(" | ");
    }
    if (after.length > 0) {
      note = note ? `${note} | ${after.join(" | ")}` : after.join(" | ");
    }
    return {
      uid: (cookie.match(/(?:^|;\s*)(?:c_user|u_user)=(\d+)/i)?.[1]) || fallbackUid || "UNKNOWN",
      cookie: (() => {
        let c = cookie;
        if (!/(?:^|;\s*)c_user=/i.test(c) && /(?:^|;\s*)u_user=/i.test(c)) {
          c = c.replace(/(^|;\s*)u_user=/i, "$1c_user=");
        }
        return c.replace(/[\r\n]+/g, " ").trim();
      })(),
      password,
      twoFa,
      token: tokenPart,
      note,
    };
  } else {
    cookie = trimmed;
  }

  if (!/(?:^|;\s*)c_user=/i.test(cookie) && /(?:^|;\s*)u_user=/i.test(cookie)) {
    cookie = cookie.replace(/(^|;\s*)u_user=/i, "$1c_user=");
  }

  const cUserMatch = cookie.match(/(?:^|;\s*)(?:c_user|u_user)=(\d+)/i);
  const uid = cUserMatch ? cUserMatch[1] : fallbackUid;
  cookie = cookie.replace(/[\r\n]+/g, " ").trim();
  if (!cookie) return null;

  return {
    uid: uid || "UNKNOWN",
    cookie,
    password,
    twoFa,
    token: "",
    note,
  };
}

export function parseFbTarget(rawInput) {
  const text = String(rawInput || "").trim();
  if (!text) return null;
  if (/^\d{4,25}$/.test(text)) {
    return { raw: text, uid: text, username: null };
  }
  try {
    const normalized = text.startsWith("http://") || text.startsWith("https://") ? text : `https://www.facebook.com/${text.replace(/^@/, "")}`;
    const u = new URL(normalized);
    if (!/facebook\.com$|fb\.com$|fb\.watch$/i.test(u.hostname)) {
      return null;
    }
    const idParam = u.searchParams.get("id");
    if (idParam && /^\d+$/.test(idParam)) {
      return { raw: text, uid: idParam, username: null };
    }
    const segs = u.pathname.split("/").filter(Boolean);
    const last = segs[segs.length - 1];
    if (last && /^\d{4,25}$/.test(last)) {
      return { raw: text, uid: last, username: null };
    }
    if (segs[0] && !["profile.php", "watch", "share", "groups", "events"].includes(segs[0])) {
      return { raw: text, uid: null, username: segs[0] };
    }
    return { raw: text, uid: null, username: null };
  } catch {
    return null;
  }
}

function decodeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/\\u0025/g, "%")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, c) => String.fromCharCode(Number(c)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .trim();
}

function decodeJsonUnicode(str) {
  if (!str) return "";
  return String(str)
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\\//g, "/")
    .replace(/\\n/g, "\n")
    .trim();
}

function parseFirstMatchingForm(html, actionPattern) {
  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let m;
  while ((m = formRegex.exec(html)) !== null) {
    const attrs = m[1];
    const body = m[2];
    const actionMatch = attrs.match(/action="([^"]+)"/i);
    const action = actionMatch ? decodeHtml(actionMatch[1]) : "";
    if (actionPattern && !actionPattern.test(action) && !actionPattern.test(body)) {
      continue;
    }

    const inputs = {};
    const inputRegex = /<input\b([^>]+)>/gi;
    let im;
    while ((im = inputRegex.exec(body)) !== null) {
      const iAttrs = im[1];
      const nameM = iAttrs.match(/name="([^"]+)"/i);
      if (!nameM) continue;
      const valM = iAttrs.match(/value="([^"]*)"/i);
      const typeM = iAttrs.match(/type="([^"]+)"/i);
      const inputType = typeM ? typeM[1].toLowerCase() : "text";
      if (inputType === "submit" || inputType === "button" || inputType === "file") continue;
      inputs[nameM[1]] = valM ? decodeHtml(valM[1]) : "";
    }
    return { action, body, inputs };
  }
  return null;
}

function resolveMbasicUrl(action, baseUrl = "https://mbasic.facebook.com/") {
  if (!action) return baseUrl;
  try {
    return new URL(action, baseUrl).href;
  } catch {
    if (action.startsWith("http://") || action.startsWith("https://")) return action;
    if (action.startsWith("/")) return `https://mbasic.facebook.com${action}`;
    return `https://mbasic.facebook.com/${action}`;
  }
}

export function splitFullName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstname: "", middlename: "", lastname: "" };
  if (parts.length === 1) return { firstname: parts[0], middlename: "", lastname: parts[0] };
  if (parts.length === 2) return { firstname: parts[0], middlename: "", lastname: parts[1] };
  return {
    firstname: parts[0],
    middlename: parts.slice(1, -1).join(" "),
    lastname: parts[parts.length - 1],
  };
}

function extractMetaContent(html, key) {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re1 = new RegExp(`<meta\\b[^>]*\\b(?:property|name)=["']${escaped}["'][^>]*\\bcontent=["']([^"']*)["']`, "i");
  const re2 = new RegExp(`<meta\\b[^>]*\\bcontent=["']([^"']*)["'][^>]*\\b(?:property|name)=["']${escaped}["']`, "i");
  const m = html.match(re1) || html.match(re2);
  return m ? decodeHtml(m[1]) : "";
}

function isGenericFbTitle(text) {
  const t = String(text || "").trim().toLowerCase();
  return (
    !t ||
    t === "facebook" ||
    /^(?:error|page not found|content not found|log ?in|đăng nhập|sign up|tạo tài khoản)/i.test(t) ||
    /log ?in to facebook|đăng nhập facebook|không tìm thấy trang/i.test(t)
  );
}

function isValidProfileImageUrl(url) {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  return !/rsrc\.php|static\.xx\.fbcdn\.net|fb_icon|silhouette|default_profile/i.test(url);
}

function extractUidFromUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const idParam = u.searchParams.get("id");
    if (idParam && /^\d{4,25}$/.test(idParam)) return idParam;
    const segs = u.pathname.split("/").filter(Boolean);
    const num = [...segs].reverse().find((s) => /^\d{4,25}$/.test(s));
    if (num) return num;
  } catch {
    // Ignore
  }
  return "";
}

function parseDesktopProfileHtml(html, finalUrl, ownUid) {
  let uid = extractUidFromUrl(finalUrl);
  if (!uid) {
    const uidPatterns = [
      /fb:\/\/profile\/(\d{1,25})/,
      /"selectedID"\s*:\s*"(\d{1,25})"/,
      /"profile_owner"\s*:\s*\{\s*"id"\s*:\s*"(\d{1,25})"/,
      /"owning_profile_id"\s*:\s*"(\d{1,25})"/,
      /"entity_id"\s*:\s*"(\d{1,25})"/,
      /profile_id=(\d{1,25})/,
    ];
    for (const re of uidPatterns) {
      const m = html.match(re);
      if (m && m[1] !== ownUid) {
        uid = m[1];
        break;
      }
    }
    if (!uid) {
      for (const re of [/"userID"\s*:\s*"(\d{1,25})"/, /"actorID"\s*:\s*"(\d{1,25})"/]) {
        const m = html.match(re);
        if (m && m[1] !== ownUid) {
          uid = m[1];
          break;
        }
      }
    }
  }

  let name = "";
  const ogTitle = extractMetaContent(html, "og:title");
  if (!isGenericFbTitle(ogTitle)) {
    name = ogTitle;
  }
  if (!name) {
    const twTitle = extractMetaContent(html, "twitter:title");
    if (!isGenericFbTitle(twTitle)) name = twTitle;
  }
  if (!name) {
    const titleM = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleM) {
      const clean = decodeHtml(titleM[1])
        .replace(/^\(\d+\)\s*/, "")
        .replace(/\s*\|\s*Facebook.*$/i, "")
        .trim();
      if (!isGenericFbTitle(clean)) name = clean;
    }
  }
  if (!name) {
    const nameM =
      html.match(/"profile_owner"\s*:\s*\{[^}]{0,200}?"name"\s*:\s*"([^"]+)"/) ||
      html.match(/"user"\s*:\s*\{\s*"__typename"\s*:\s*"User"[^}]{0,200}?"name"\s*:\s*"([^"]+)"/);
    if (nameM) {
      const decoded = decodeJsonUnicode(nameM[1]);
      if (!isGenericFbTitle(decoded)) name = decoded;
    }
  }

  let avatarUrl = "";
  const ogImage = extractMetaContent(html, "og:image");
  if (isValidProfileImageUrl(ogImage)) avatarUrl = ogImage;
  if (!avatarUrl) {
    const twImage = extractMetaContent(html, "twitter:image");
    if (isValidProfileImageUrl(twImage)) avatarUrl = twImage;
  }
  if (!avatarUrl) {
    const picPatterns = [
      /"profilePicLarge"\s*:\s*\{\s*"uri"\s*:\s*"(https:[^"]+)"/,
      /"profilePicMedium"\s*:\s*\{\s*"uri"\s*:\s*"(https:[^"]+)"/,
      /"profile_photo"[\s\S]{0,300}?"uri"\s*:\s*"(https:[^"]+)"/,
      /"profile_picture"\s*:\s*\{\s*"uri"\s*:\s*"(https:[^"]+)"/,
    ];
    for (const re of picPatterns) {
      const m = html.match(re);
      if (m) {
        const decoded = decodeJsonUnicode(m[1]);
        if (isValidProfileImageUrl(decoded)) {
          avatarUrl = decoded;
          break;
        }
      }
    }
  }

  let coverUrl = "";
  const dCoverM =
    html.match(/"cover_photo"\s*:\s*\{[\s\S]{0,400}?"uri"\s*:\s*"(https:[^"]+)"/i) ||
    html.match(/"profile_cover_photo"[\s\S]{0,400}?"uri"\s*:\s*"(https:[^"]+)"/i);
  if (dCoverM) {
    const decoded = decodeJsonUnicode(dCoverM[1]);
    if (isValidProfileImageUrl(decoded)) coverUrl = decoded;
  }

  let bio = "";
  const dBioM =
    html.match(/"bio_text"\s*:\s*\{\s*"text"\s*:\s*"([^"]+)"/i) ||
    html.match(/"best_description"\s*:\s*\{\s*"text"\s*:\s*"([^"]+)"/i);
  if (dBioM) bio = decodeJsonUnicode(dBioM[1]);

  let nickname = "";
  const dNickM = html.match(/"alternate_name"\s*:\s*"([^"]+)"/i);
  if (dNickM) nickname = decodeJsonUnicode(dNickM[1]);

  return { uid, name, nickname, bio, avatarUrl, coverUrl };
}

export async function fetchTargetProfileDetails(rawInput, { cookie = "" } = {}) {
  const parsed = parseFbTarget(rawInput);
  if (!parsed) {
    return { ok: false, error: "UID hoặc Link Facebook không hợp lệ." };
  }

  let uid = parsed.uid || "";
  const targetSlug = uid || parsed.username || parsed.raw;
  const ownUid = cookie.match(/(?:^|;\s*)(?:c_user|u_user)=(\d+)/i)?.[1] || "";
  let name = "";
  let nickname = "";
  let bio = "";
  let avatarUrl = "";
  let coverUrl = "";

  const mergeProfile = (p) => {
    if (!uid && p.uid) uid = p.uid;
    if (!name && p.name) name = p.name;
    if (!nickname && p.nickname) nickname = p.nickname;
    if (!bio && p.bio) bio = p.bio;
    if (!avatarUrl && p.avatarUrl) avatarUrl = p.avatarUrl;
    if (!coverUrl && p.coverUrl) coverUrl = p.coverUrl;
  };

  const desktopUrl = uid
    ? `https://www.facebook.com/profile.php?id=${uid}`
    : parsed.raw.startsWith("http")
      ? parsed.raw
      : `https://www.facebook.com/${targetSlug}`;

  // 1a. Desktop page with cookie (needed for private/friends-only profiles)
  if (cookie) {
    try {
      const res = await safeFetch(desktopUrl, {
        headers: { ...DESKTOP_HEADERS, Cookie: cookie },
        redirect: "follow",
      });
      if (res.ok) {
        const html = await res.text();
        mergeProfile(parseDesktopProfileHtml(html, res.url, ownUid));
      }
    } catch {
      // Fallback below
    }
  }

  // 1b. Public desktop page without cookie (provides og:title / og:image even if clone cookie is expired or omits meta tags)
  if (!name || !avatarUrl || !coverUrl) {
    try {
      const res = await safeFetch(desktopUrl, {
        headers: { ...DESKTOP_HEADERS },
        redirect: "follow",
      });
      if (res.ok) {
        const html = await res.text();
        mergeProfile(parseDesktopProfileHtml(html, res.url, ""));
      }
    } catch {
      // Fallback below
    }
  }

  // 2. Graph API high-res avatar fallback
  if (!avatarUrl && uid && /^\d+$/.test(uid)) {
    try {
      const gRes = await safeFetch(
        `https://graph.facebook.com/${uid}/picture?width=1024&height=1024&redirect=false`,
        { headers: { Accept: "application/json" } },
      );
      if (gRes.ok) {
        const gJson = await gRes.json();
        if (gJson?.data?.url && !gJson.data.is_silhouette && isValidProfileImageUrl(gJson.data.url)) {
          avatarUrl = gJson.data.url;
        }
      }
    } catch {
      // Ignore
    }
  }

  // 3. Mobile (m.facebook.com) fallback if still missing fields
  if (!name || !avatarUrl || !coverUrl || !bio || !nickname) {
    try {
      const mobileUrl = `https://m.facebook.com/${encodeURIComponent(uid || targetSlug)}`;
      const headers = { ...MBASIC_HEADERS };
      if (cookie) headers.Cookie = cookie;
      const res = await safeFetch(mobileUrl, { headers, redirect: "follow" });
      if (res.ok) {
        const html = await res.text();
        mergeProfile(parseDesktopProfileHtml(html, res.url, ownUid));

        if (!nickname) {
          const nickM =
            html.match(/<strong[^>]*>[^<]+<\/strong>\s*<span[^>]*>\s*\(([^)<]{2,50})\)\s*<\/span>/i) ||
            html.match(/<span class="alternate_name">\s*\(([^)<]{2,50})\)\s*<\/span>/i);
          if (nickM) nickname = decodeHtml(nickM[1]);
        }

        if (!coverUrl) {
          const coverM =
            html.match(/id="profile_cover_photo_container"[\s\S]{0,600}?<img[^>]+src="([^"]+)"/i) ||
            html.match(/<a[^>]+href="\/photo\.php\?[^"]*cover[^"]*"[\s\S]{0,400}?<img[^>]+src="([^"]+)"/i);
          if (coverM && isValidProfileImageUrl(decodeHtml(coverM[1]))) {
            coverUrl = decodeHtml(coverM[1]);
          }
        }

        if (!bio) {
          const bioM =
            html.match(/id="bio"[^>]*>[\s\S]{0,300}?<div[^>]*>([\s\S]{1,400}?)<\/div>/i) ||
            html.match(/data-sigil="profile-intro-bio"[^>]*>([\s\S]{1,400}?)<\/div>/i);
          if (bioM) {
            const stripped = decodeHtml(bioM[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
            if (stripped && !/chỉnh sửa tiểu sử|edit bio|add bio/i.test(stripped)) bio = stripped;
          }
        }

        if (!avatarUrl) {
          const avM =
            html.match(/alt="[^"]*profile picture[^"]*"[^>]*src="([^"]+)"/i) ||
            html.match(/<img[^>]+src="([^"]+)"[^>]*alt="[^"]*ảnh đại diện[^"]*"/i);
          if (avM && isValidProfileImageUrl(decodeHtml(avM[1]))) {
            avatarUrl = decodeHtml(avM[1]);
          }
        }
      }
    } catch {
      // Ignore
    }
  }

  return {
    ok: true,
    uid: uid || targetSlug,
    name,
    nickname,
    bio,
    avatarUrl,
    coverUrl,
  };
}

async function downloadImageBuffer(url) {
  const res = await safeFetch(url, { headers: IMAGE_HEADERS, redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status} khi tải ảnh`);
  const contentType = res.headers.get("content-type") || "image/jpeg";
  const arrayBuffer = await res.arrayBuffer();
  return { buffer: Buffer.from(arrayBuffer), contentType };
}

async function uploadImageViaMbasicForm({ cookie, pageUrl, actionPattern, fileFieldFallback, imageUrl, label }) {
  if (!imageUrl) return { status: "skip", message: `Không có ${label} từ UID đích.` };

  try {
    const pageRes = await safeFetch(pageUrl, {
      headers: { ...MBASIC_HEADERS, Cookie: cookie },
      redirect: "follow",
    });
    const html = await pageRes.text();
    const form = parseFirstMatchingForm(html, actionPattern) || parseFirstMatchingForm(html, null);
    if (!form || !form.action) {
      return { status: "error", message: `Không tìm thấy form tải ${label} trên Facebook.` };
    }

    const { buffer, contentType } = await downloadImageBuffer(imageUrl);
    const fileInputMatch = form.body.match(/<input[^>]+type="file"[^>]+name="([^"]+)"/i);
    const fileField = fileInputMatch ? fileInputMatch[1] : fileFieldFallback;

    const formData = new FormData();
    for (const [k, v] of Object.entries(form.inputs)) {
      formData.append(k, v);
    }
    const ext = contentType.includes("png") ? "png" : "jpg";
    formData.append(fileField, new Blob([buffer], { type: contentType }), `${label}.${ext}`);

    const postRes = await safeFetch(resolveMbasicUrl(form.action, pageRes.url), {
      method: "POST",
      headers: { ...MBASIC_HEADERS, Cookie: cookie },
      body: formData,
      redirect: "follow",
    });

    if (postRes.status >= 200 && postRes.status < 400) {
      if (/checkpoint|login\.php/i.test(postRes.url)) {
        return { status: "error", message: `Tài khoản bị checkpoint/đăng xuất khi cập nhật ${label}.` };
      }
      return { status: "ok", message: `Đã gửi cập nhật ${label} thành công.` };
    }
    return { status: "error", message: `HTTP ${postRes.status} khi cập nhật ${label}.` };
  } catch (err) {
    return { status: "error", message: err.message || `Lỗi cập nhật ${label}.` };
  }
}

async function updateBioViaMbasic(cookie, bio) {
  if (!bio) return { status: "skip", message: "UID đích không có tiểu sử." };
  try {
    const res = await safeFetch("https://mbasic.facebook.com/profile/basic/intro/bio/", {
      headers: { ...MBASIC_HEADERS, Cookie: cookie },
      redirect: "follow",
    });
    const html = await res.text();
    const form = parseFirstMatchingForm(html, /bio/i);
    if (!form || !form.action) {
      return { status: "error", message: "Không tìm thấy form cập nhật tiểu sử." };
    }
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(form.inputs)) params.set(k, v);
    params.set("bio", bio);

    const postRes = await safeFetch(resolveMbasicUrl(form.action, res.url), {
      method: "POST",
      headers: { ...MBASIC_HEADERS, Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      redirect: "follow",
    });
    if (postRes.ok && !/login\.php|checkpoint/i.test(postRes.url)) {
      return { status: "ok", message: "Đã cập nhật tiểu sử." };
    }
    return { status: "error", message: `Không thể cập nhật tiểu sử (HTTP ${postRes.status}).` };
  } catch (err) {
    return { status: "error", message: err.message || "Lỗi cập nhật tiểu sử." };
  }
}

async function updateNameViaMbasic(cookie, fullName) {
  if (!fullName) return { status: "skip", message: "UID đích không có tên." };
  try {
    const res = await safeFetch("https://mbasic.facebook.com/settings/account/?name", {
      headers: { ...MBASIC_HEADERS, Cookie: cookie },
      redirect: "follow",
    });
    const html = await res.text();
    if (/60\s*(ngày|days)/i.test(html)) {
      return { status: "error", message: "Tài khoản đang bị giới hạn đổi tên 60 ngày của Facebook." };
    }
    const form = parseFirstMatchingForm(html, /name/i);
    if (!form || !form.action) {
      return { status: "error", message: "Không tìm thấy form đổi tên (có thể cần mật khẩu hoặc bị giới hạn)." };
    }
    const { firstname, middlename, lastname } = splitFullName(fullName);
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(form.inputs)) params.set(k, v);
    params.set("firstname", firstname);
    params.set("middlename", middlename);
    params.set("lastname", lastname);

    const postRes = await safeFetch(resolveMbasicUrl(form.action, res.url), {
      method: "POST",
      headers: { ...MBASIC_HEADERS, Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      redirect: "follow",
    });
    const respHtml = await postRes.text();
    if (/mật khẩu|password/i.test(respHtml) && /save_password|password/i.test(respHtml)) {
      return { status: "error", message: "Facebook yêu cầu mật khẩu để xác nhận đổi tên." };
    }
    if (postRes.ok && !/login\.php|checkpoint/i.test(postRes.url)) {
      return { status: "ok", message: `Đã gửi đổi tên thành "${fullName}".` };
    }
    return { status: "error", message: `Không thể đổi tên (HTTP ${postRes.status}).` };
  } catch (err) {
    return { status: "error", message: err.message || "Lỗi đổi tên." };
  }
}

async function updateNicknameViaMbasic(cookie, nickname) {
  if (!nickname) return { status: "skip", message: "UID đích không có biệt danh." };
  try {
    const res = await safeFetch("https://mbasic.facebook.com/profile/edit/info/nicknames/", {
      headers: { ...MBASIC_HEADERS, Cookie: cookie },
      redirect: "follow",
    });
    const html = await res.text();
    const form = parseFirstMatchingForm(html, /nickname/i) || parseFirstMatchingForm(html, /info/i);
    if (!form || !form.action) {
      return { status: "error", message: "Không tìm thấy form cập nhật biệt danh." };
    }
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(form.inputs)) params.set(k, v);
    params.set("text", nickname);
    if (!params.has("type")) params.set("type", "nickname");

    const postRes = await safeFetch(resolveMbasicUrl(form.action, res.url), {
      method: "POST",
      headers: { ...MBASIC_HEADERS, Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      redirect: "follow",
    });
    if (postRes.ok && !/login\.php|checkpoint/i.test(postRes.url)) {
      return { status: "ok", message: `Đã cập nhật biệt danh "${nickname}".` };
    }
    return { status: "error", message: `Không thể cập nhật biệt danh (HTTP ${postRes.status}).` };
  } catch (err) {
    return { status: "error", message: err.message || "Lỗi cập nhật biệt danh." };
  }
}

const DEFAULT_DOC_IDS = {
  ProfileCometProfilePictureSetMutation: "29015178351504159",
  ProfileCometCoverPhotoUpdateMutation: "26648951184714383",
  ProfileCometAboutMeSaveMutation: "30008617938828981",
  useFXSettingsIdentityUpdateChangeMutation: "29375763615400363",
  useFXSettingsMetaAccountNameUpdateMutation: "9464421927002217",
};

function computeJazoest(dtsg) {
  let sum = 0;
  for (let i = 0; i < dtsg.length; i++) sum += dtsg.charCodeAt(i);
  return `2${sum}`;
}

async function resolveRelayDocIdsFromHtml(html, docIds) {
  const keys = new Set();
  for (const m of html.matchAll(/"(ProfileComet[^"]*)"\s*:\s*\{"r":\[([^\]]+)\]/g)) {
    if (/Bio|Pic|Cover|Nick|About/i.test(m[1])) {
      for (const km of m[2].matchAll(/"([^"]+)"/g)) {
        keys.add(km[1].replace(/\\\//g, "/"));
      }
    }
  }
  const urls = new Set();
  for (const k of keys) {
    const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\//g, "\\\\/");
    const m = html.match(new RegExp(`"${esc}"\\s*:\\s*\\{"type":"js","src":"([^"]+)"`));
    if (m) urls.add(m[1].replace(/\\\//g, "/"));
  }
  const arr = [...urls].slice(0, 35);
  await Promise.all(
    arr.map(async (u) => {
      try {
        const res = await safeFetch(u, { timeoutMs: 8000 });
        if (!res.ok) return;
        const txt = await res.text();
        for (const m of txt.matchAll(/__d\("([^"]+)_facebookRelayOperation"[^)]*\)\{[^}]*a\.exports="(\d+)"/g)) {
          if (m[1] in docIds) docIds[m[1]] = m[2];
        }
      } catch {
        // Keep fallback doc_id
      }
    }),
  );
}

async function createFbWebSession(cookie) {
  const res = await safeFetch("https://www.facebook.com/me", {
    headers: { ...DESKTOP_HEADERS, Cookie: cookie },
    redirect: "follow",
  });
  const html = await res.text();
  if (/checkpoint/i.test(res.url) || /checkpoint_flow_id/i.test(html)) {
    return { ok: false, error: "Tài khoản clone đang bị Checkpoint (956/282)." };
  }

  const loggedInUid =
    html.match(/"USER_ID"\s*:\s*"(\d+)"/)?.[1] ||
    html.match(/"ACCOUNT_ID"\s*:\s*"(\d+)"/)?.[1] ||
    "0";

  if (
    loggedInUid === "0" &&
    (/login\.php|\/login\//i.test(res.url) || /name="email"[\s\S]*name="pass"/i.test(html))
  ) {
    return { ok: false, error: "Cookie đã hết hạn hoặc bị đăng xuất." };
  }
  if (/login\.php|\/login\//i.test(res.url)) {
    return { ok: false, error: "Cookie đã hết hạn hoặc bị đăng xuất." };
  }

  const dtsg =
    html.match(/"DTSGInitialData",\[\],\{"token":"([^"]+)"/)?.[1] ||
    html.match(/"dtsg":\{"token":"([^"]+)"/)?.[1] ||
    "";
  if (!dtsg || loggedInUid === "0") {
    return { ok: false, error: "Cookie đã hết hạn hoặc không lấy được phiên đăng nhập (fb_dtsg)." };
  }

  const uid =
    (loggedInUid && loggedInUid !== "0" ? loggedInUid : "") ||
    cookie.match(/(?:^|;\s*)(?:c_user|u_user)=(\d+)/i)?.[1] ||
    "";
  const lsd = html.match(/"LSD",\[\],\{"token":"([^"]+)"/)?.[1] || "";
  const rev = html.match(/"client_revision":(\d+)/)?.[1] || "1";
  const hs = html.match(/"haste_session":"([^"]+)"/)?.[1] || "";
  const hsi = html.match(/"hsi":"([^"]+)"/)?.[1] || "";
  const docIds = { ...DEFAULT_DOC_IDS };
  await resolveRelayDocIdsFromHtml(html, docIds);

  return {
    ok: true,
    cookie,
    uid,
    dtsg,
    jazoest: computeJazoest(dtsg),
    lsd,
    rev,
    hs,
    hsi,
    docIds,
  };
}

async function callFbGraphQL(session, { docId, friendlyName, variables, endpoint = "https://www.facebook.com/api/graphql/" }) {
  const origin = new URL(endpoint).origin;
  const params = new URLSearchParams({
    av: session.uid,
    __user: session.uid,
    __a: "1",
    __rev: session.rev,
    ...(session.hs ? { __hs: session.hs } : {}),
    ...(session.hsi ? { __hsi: session.hsi } : {}),
    dpr: "1",
    fb_dtsg: session.dtsg,
    jazoest: session.jazoest,
    ...(session.lsd ? { lsd: session.lsd } : {}),
    fb_api_caller_class: "RelayModern",
    fb_api_req_friendly_name: friendlyName,
    doc_id: docId,
    variables: JSON.stringify(variables),
  });

  const res = await safeFetch(endpoint, {
    method: "POST",
    headers: {
      "User-Agent": DESKTOP_HEADERS["User-Agent"],
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: origin,
      Referer: `${origin}/me`,
      "sec-ch-ua": DESKTOP_HEADERS["sec-ch-ua"],
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"',
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-origin",
      ...(session.lsd ? { "x-fb-lsd": session.lsd } : {}),
      "x-fb-friendly-name": friendlyName,
      Cookie: session.cookie,
    },
    body: params.toString(),
  });
  const raw = await res.text();
  const clean = raw.replace(/^for\s*\(;;\);/, "").trim();
  const parsed = JSON.parse(clean);
  if (parsed?.error) {
    throw new Error(parsed.errorSummary || parsed.errorDescription || `Facebook lỗi ${parsed.error}`);
  }
  if (Array.isArray(parsed?.errors) && parsed.errors.length > 0) {
    throw new Error(parsed.errors[0]?.message || "Lỗi GraphQL Facebook.");
  }
  return parsed;
}

async function uploadPhotoViaWeb(session, imageUrl, photoSource) {
  const { buffer, contentType } = await downloadImageBuffer(imageUrl);
  const ext = contentType.includes("png") ? "png" : "jpg";
  const fd = new FormData();
  fd.append("file", new Blob([buffer], { type: contentType }), `upload.${ext}`);

  const qs = new URLSearchParams({
    profile_id: session.uid,
    photo_source: String(photoSource),
    av: session.uid,
    __user: session.uid,
    __a: "1",
    fb_dtsg: session.dtsg,
    jazoest: session.jazoest,
  });

  const res = await safeFetch(`https://upload.facebook.com/profile/picture/upload/?${qs.toString()}`, {
    method: "POST",
    headers: {
      "User-Agent": DESKTOP_HEADERS["User-Agent"],
      Origin: "https://www.facebook.com",
      Referer: "https://www.facebook.com/me",
      Cookie: session.cookie,
    },
    body: fd,
  });
  const raw = await res.text();
  const parsed = JSON.parse(raw.replace(/^for\s*\(;;\);/, "").trim());
  if (parsed?.error) {
    throw new Error(parsed.errorSummary || parsed.errorDescription || `Lỗi tải ảnh (${parsed.error})`);
  }
  const fbid = parsed?.payload?.fbid || parsed?.payload?.photoID || parsed?.payload?.id || "";
  if (!fbid) {
    throw new Error("Facebook không trả về ID ảnh sau khi tải lên (tài khoản có thể đang bị hạn chế/checkpoint).");
  }
  return String(fbid);
}

async function updateAvatarViaWeb(session, avatarUrl) {
  if (!avatarUrl) return { status: "skip", message: "Không có avatar từ UID đích." };
  try {
    const fbid = await uploadPhotoViaWeb(session, avatarUrl, 57);
    await callFbGraphQL(session, {
      docId: session.docIds.ProfileCometProfilePictureSetMutation,
      friendlyName: "ProfileCometProfilePictureSetMutation",
      variables: {
        input: {
          attribution_id_v2: `ProfileCometTimelineListViewRoot.react,comet.profile.timeline.list,via_cold_start,${Date.now()},0,0,,`,
          caption: "",
          existing_photo_id: fbid,
          expiration_time: null,
          profile_id: session.uid,
          profile_pic_method: "EXISTING",
          profile_pic_source: "TIMELINE",
          scaled_crop_rect: { height: 1, width: 1, x: 0, y: 0 },
          skip_cropping: true,
        },
        isPage: false,
        isProfile: true,
        scale: 1,
      },
    });
    return { status: "ok", message: "Đã cập nhật avatar thành công." };
  } catch (err) {
    return { status: "error", message: err.message || "Lỗi cập nhật avatar." };
  }
}

async function updateCoverViaWeb(session, coverUrl) {
  if (!coverUrl) return { status: "skip", message: "Không có ảnh bìa từ UID đích." };
  try {
    const fbid = await uploadPhotoViaWeb(session, coverUrl, 9);
    await callFbGraphQL(session, {
      docId: session.docIds.ProfileCometCoverPhotoUpdateMutation,
      friendlyName: "ProfileCometCoverPhotoUpdateMutation",
      variables: {
        contextualProfileContext: null,
        input: {
          attribution_id_v2: `ProfileCometTimelineListViewRoot.react,comet.profile.timeline.list,via_cold_start,${Date.now()},0,0,,`,
          cover_photo_id: fbid,
          focus: { x: 0.5, y: 0.5 },
          target_user_id: session.uid,
          theme_id: null,
        },
        scale: 1,
      },
    });
    return { status: "ok", message: "Đã cập nhật ảnh bìa thành công." };
  } catch (err) {
    return { status: "error", message: err.message || "Lỗi cập nhật ảnh bìa." };
  }
}

async function updateBioViaWeb(session, bio) {
  if (!bio) return { status: "skip", message: "UID đích không có tiểu sử." };
  try {
    await callFbGraphQL(session, {
      docId: session.docIds.ProfileCometAboutMeSaveMutation,
      friendlyName: "ProfileCometAboutMeSaveMutation",
      variables: {
        input: {
          about_me: bio,
          actor_id: session.uid,
          client_mutation_id: String(Math.floor(Math.random() * 1000000)),
        },
      },
    });
    return { status: "ok", message: "Đã cập nhật tiểu sử." };
  } catch (err) {
    return { status: "error", message: err.message || "Lỗi cập nhật tiểu sử." };
  }
}

export function generateTotp(secret) {
  const clean = String(secret || "").replace(/[\s-]+/g, "").toUpperCase();
  if (/^\d{6}$/.test(clean)) return clean;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of clean) {
    if (ch === "=") break;
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    bits += idx.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  const key = Buffer.from(bytes);
  if (!key.length) return "";
  const counter = Math.floor(Date.now() / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export async function loginFbWithCredentials({ uid, password, twoFa = "" }) {
  if (!uid || !password) {
    return { ok: false, error: "Thiếu tài khoản (UID/Email/SĐT) hoặc mật khẩu." };
  }

  const deviceId = crypto.randomUUID();
  const familyDeviceId = crypto.randomUUID();
  const adid = crypto.randomUUID();
  const advertiserId = crypto.randomUUID();
  let machineId = crypto.randomBytes(12).toString("hex");

  const baseParams = {
    adid,
    format: "json",
    device_id: deviceId,
    email: String(uid).trim(),
    password: String(password),
    cpl: "true",
    family_device_id: familyDeviceId,
    generate_session_cookies: "1",
    error_detail_type: "button_with_disabled",
    source: "device_based_login",
    machine_id: machineId,
    meta_inf_fbmeta: "",
    advertiser_id: advertiserId,
    currently_logged_in_userid: "0",
    locale: "vi_VN",
    client_country_code: "VN",
    method: "auth.login",
    fb_api_req_friendly_name: "authenticate",
    fb_api_caller_class: "com.facebook.account.login.protocol.Fb4aAuthHandler",
    api_key: "882a8490361da98702bf97a021ddc14d",
    access_token: "350685531728|62f8ce9f74b12f84c123cc23437a4a32",
  };

  const authHeaders = {
    "User-Agent":
      "Dalvik/2.1.0 (Linux; U; Android 13; SM-S918B Build/TP1A.220624.014) [FBAN/FB4A;FBAV/439.0.0.35.115;FBBV/531234567;FBDM/{density=3.0,width=1080,height=2400};FBLC/vi_VN;FBRV/0;FBCR/Viettel;FBMF/samsung;FBBD/samsung;FBPN/com.facebook.katana;FBDV/SM-S918B;FBSV/13;FBOP/1;FBCA/arm64-v8a:;]",
    "Content-Type": "application/x-www-form-urlencoded",
  };

  const postAuth = async (extra) => {
    const body = new URLSearchParams({ ...baseParams, ...extra }).toString();
    const res = await safeFetch("https://b-graph.facebook.com/auth/login", {
      method: "POST",
      headers: authHeaders,
      body,
    });
    return res.json();
  };

  let data = await postAuth({ credentials_type: "device_based_login_password" });

  // 2FA required (error code 406)
  if (data?.error?.code === 406 || data?.error?.error_data?.login_first_factor) {
    if (!twoFa) {
      return { ok: false, error: "Tài khoản bật 2FA nhưng chưa có mã/secret 2FA." };
    }
    const code2fa = generateTotp(twoFa);
    if (!code2fa) {
      return { ok: false, error: "Secret 2FA không hợp lệ." };
    }
    const ed = data.error.error_data || {};
    if (ed.machine_id) machineId = ed.machine_id;
    data = await postAuth({
      credentials_type: "two_factor",
      twofactor_code: code2fa,
      userid: String(ed.uid || uid),
      first_factor: String(ed.login_first_factor || ""),
      machine_id: machineId,
      password: code2fa,
    });
  }

  if (data?.error) {
    const msg =
      data.error.error_user_msg ||
      data.error.error_data?.short_msg ||
      data.error.message ||
      "Đăng nhập Facebook thất bại.";
    return { ok: false, error: msg };
  }

  const sessionCookies = Array.isArray(data?.session_cookies) ? data.session_cookies : [];
  const cookie = sessionCookies
    .filter((c) => c?.name && c?.value)
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");

  if (!cookie || !/c_user=/i.test(cookie)) {
    return { ok: false, error: "Đăng nhập thành công nhưng Facebook không trả về cookie web." };
  }

  return {
    ok: true,
    uid: String(data.uid || uid),
    cookie,
    token: String(data.access_token || ""),
  };
}

export async function updateCloneProfileWithCookie({ cookie = "", uid = "", password = "", twoFa = "", targetProfile }) {
  let activeCookie = String(cookie || "").trim();
  let refreshedCreds = null;
  let session = null;

  if (activeCookie) {
    try {
      session = await createFbWebSession(activeCookie);
    } catch (err) {
      return { ok: false, sessionError: err.message || "Không thể kết nối tới Facebook.", results: {} };
    }
  }

  if ((!session || !session.ok) && uid && password && (!activeCookie || /hết hạn|đăng xuất/i.test(session?.error || ""))) {
    const loginRes = await loginFbWithCredentials({ uid, password, twoFa });
    if (!loginRes.ok) {
      return {
        ok: false,
        sessionError: session?.error ? `${session.error} | Đăng nhập TK/MK thất bại: ${loginRes.error}` : loginRes.error,
        results: {},
      };
    }
    activeCookie = loginRes.cookie;
    refreshedCreds = loginRes;
    try {
      session = await createFbWebSession(activeCookie);
    } catch (err) {
      return { ok: false, sessionError: err.message || "Không thể kết nối tới Facebook sau khi đăng nhập.", results: {} };
    }
  }

  if (!session || !session.ok) {
    return { ok: false, sessionError: session?.error || "Thiếu cookie hoặc tài khoản/mật khẩu.", results: {} };
  }

  const results = {};
  results.avatar = await updateAvatarViaWeb(session, targetProfile.avatarUrl);
  results.cover = await updateCoverViaWeb(session, targetProfile.coverUrl);
  results.bio = await updateBioViaWeb(session, targetProfile.bio);
  results.name = await updateNameViaMbasic(activeCookie, targetProfile.name);
  results.nickname = await updateNicknameViaMbasic(activeCookie, targetProfile.nickname);

  return { ok: true, results, refreshedCreds };
}
