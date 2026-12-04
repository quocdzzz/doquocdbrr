const INVISIBLE_UNICODE_REGEX =
  /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯︀-️﻿￹-￻]/gu;

const HOMOGLYPHS = new Map([
  // Cyrillic/Greek lookalikes used inside domains. None of these occur in Vietnamese.
  ["а", "a"], ["α", "a"], ["ɑ", "a"], ["Ꭺ", "a"],
  ["Ь", "b"], ["в", "b"], ["β", "b"],
  ["с", "c"], ["ϲ", "c"], ["ⅽ", "c"],
  ["ԁ", "d"], ["ɗ", "d"],
  ["е", "e"], ["ε", "e"],
  ["ғ", "f"], ["ϝ", "f"],
  ["ɡ", "g"], ["ց", "g"],
  ["һ", "h"], ["հ", "h"],
  ["і", "i"], ["ι", "i"], ["ɩ", "i"],
  ["ј", "j"], ["ϳ", "j"],
  ["к", "k"], ["κ", "k"],
  ["ӏ", "l"], ["ⅼ", "l"],
  ["м", "m"], ["μ", "m"],
  ["ո", "n"], ["п", "n"], ["η", "n"],
  ["о", "o"], ["ο", "o"], ["օ", "o"], ["૦", "o"],
  ["р", "p"], ["ρ", "p"],
  ["զ", "q"],
  ["г", "r"], ["ᴦ", "r"],
  ["ѕ", "s"], ["σ", "s"],
  ["т", "t"], ["τ", "t"],
  ["υ", "u"], ["ս", "u"],
  ["ν", "v"], ["ѵ", "v"],
  ["ԝ", "w"], ["ω", "w"],
  ["х", "x"], ["χ", "x"],
  ["у", "y"], ["ү", "y"], ["γ", "y"],
  ["ᴢ", "z"], ["ζ", "z"],
]);

const LABEL = "[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]*[\\p{L}\\p{N}])?";
const NOT_BEFORE_HOST = "(?<![\\p{L}\\p{N}@._-])";
// "@" after the ending means an email address, such as nguyen.vn@gmail.com.
const NOT_AFTER_HOST = "(?![\\p{L}\\p{N}_@-])";
const URL_TAIL = "(?::\\d{1,5})?(?:[/?#][^\\s<>\"']*)?";

// After a dot these read as a domain even with no path.
const STRONG_TLDS = [
  "com", "net", "org", "vn", "info", "biz", "io", "xyz", "me", "tv", "online", "store", "club", "site",
  "app", "blog", "dev", "tech", "cloud", "game", "shop", "click", "space", "asia", "fun", "tokyo", "website",
  "top", "vip", "live", "link", "pro", "bet", "casino", "icu", "cyou", "sbs", "mobi",
];
// These double as Vietnamese words typed without accents ("roi.co", "em.be"), so a bare
// "x.co" stays chat. With a path it can only be a link.
const WEAK_TLDS = ["co", "ai", "gg", "ly", "to", "be", "in", "us", "cc", "ws", "id", "tk", "ml", "ga", "cf", "gq", "su", "pw", "ru", "cn", "uk", "de", "jp", "kr", "fr", "edu", "gov", "page", "win", "lol", "news", "life", "world", "today", "work"];
const KNOWN_TLDS = new Set([...STRONG_TLDS, ...WEAK_TLDS]);
const COMMON_TLDS = ["com", "net", "org", "vn", "xyz", "info", "biz"];
const KNOWN_HOSTS = [
  "bit\\.ly", "youtu\\.be", "discord\\.gg", "tinyurl\\.com", "t\\.co", "goo\\.gl", "is\\.gd", "buff\\.ly", "ow\\.ly",
  "cutt\\.ly", "rebrand\\.ly", "shorturl\\.at", "s\\.id", "rb\\.gy", "tiny\\.cc", "fb\\.gg", "v\\.ht", "vt\\.tiktok\\.com",
];

const DETECTORS = [
  /(?:https?|ftp):\/\/[^\s<>"']+/giu,
  new RegExp(`${NOT_BEFORE_HOST}www\\.${LABEL}[^\\s<>"']*`, "giu"),
  new RegExp(`${NOT_BEFORE_HOST}(?:${KNOWN_HOSTS.join("|")})${NOT_AFTER_HOST}${URL_TAIL}`, "giu"),
  new RegExp(`${NOT_BEFORE_HOST}(?:${LABEL}\\.)+(?:${STRONG_TLDS.join("|")})${NOT_AFTER_HOST}${URL_TAIL}`, "giu"),
  new RegExp(`${NOT_BEFORE_HOST}(?:${LABEL}\\.)+(?:${WEAK_TLDS.join("|")})(?::\\d{1,5})?[/?#][^\\s<>"']+`, "giu"),
  // A comma in place of the dot hides a domain from simple filters. Only common endings
  // count, otherwise "chơi,game" and "anh,me" in normal chat would be deleted.
  new RegExp(`${NOT_BEFORE_HOST}(?=[a-z0-9-]*[a-z])[a-z0-9-]+,(?:${COMMON_TLDS.join("|")})${NOT_AFTER_HOST}(?:/[^\\s<>"']*)?`, "giu"),
  /(?<![\p{N}.])(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5}(?:[/?#][^\s<>"']*)?|[/?#][^\s<>"']*)/giu,
];

const HIDDEN_DOT = new RegExp(
  `${NOT_BEFORE_HOST}([a-z0-9-]{2,})(?:\\s+\\.\\s*|\\s+(?:dot|chấm|cham)\\s+)(${COMMON_TLDS.join("|")})${NOT_AFTER_HOST}`,
  "giu"
);

const TRAILING_PUNCTUATION = new Set([".", ",", ";", ":", "!", "?", ")", "]", "}", "'", '"', "»"]);

function normalizeText(input) {
  if (typeof input !== "string") return "";
  const text = Array.from(input.normalize("NFKC").toLowerCase().replace(INVISIBLE_UNICODE_REGEX, ""), (character) => HOMOGLYPHS.get(character) || character).join("");
  return text
    .replace(/\[\s*(?:dot|chấm|cham|\.)\s*\]|\(\s*(?:dot|chấm|cham|\.)\s*\)|\{\s*(?:dot|chấm|cham|\.)\s*\}/gu, ".")
    .replace(/[。｡·•∙⋅⸱]/gu, ".")
    .replace(/hxxp(s?):/gu, "http$1:")
    .replace(HIDDEN_DOT, "$1.$2");
}

function describeLink(raw) {
  let end = raw.length;
  while (end > 0 && TRAILING_PUNCTUATION.has(raw[end - 1])) end--;
  // Browsers treat a backslash as a slash and everything before "@" as a login, so
  // https://evil.com\.zalo.me and https://zalo.me@evil.com both open evil.com.
  const text = raw.slice(0, end).replace(/\\/gu, "/");
  const withoutScheme = text.replace(/^(?:https?|ftp):\/\//u, "").replace(/^www\./u, "");
  const authorityEnd = withoutScheme.search(/[/?#]|$/u);
  const authority = withoutScheme.slice(0, authorityEnd);
  const host = authority.slice(authority.lastIndexOf("@") + 1).replace(/:\d{1,5}$/u, "").replace(/,/gu, ".");
  const path = withoutScheme.slice(authorityEnd).replace(/\/+$/u, "");
  return { raw: text, host, path, key: `${host}${path}`, hasScheme: text !== withoutScheme };
}

// "thứ 12.vn", "lúc 10.me về" and "100.000.vn" are numbers in a sentence. Sites such as
// 789.club stay links, as does anything with a scheme or a path.
const isNumberInSentence = (link) => !link.hasScheme && !link.path && /^\d+(?:\.\d+)*\.(?:vn|me)$/u.test(link.host);

/** Each distinct link in the text, as { raw, host, path, key }. */
export function findLinks(input, customRegex = null) {
  if (typeof input !== "string" || !input.trim()) return [];
  const text = normalizeText(input);
  const matches = [];
  const collect = (regex) => {
    for (const match of text.matchAll(regex)) {
      if (match[0]) matches.push({ start: match.index, end: match.index + match[0].length, raw: match[0] });
    }
  };
  DETECTORS.forEach(collect);
  if (customRegex) collect(new RegExp(customRegex.source, customRegex.flags.includes("g") ? customRegex.flags : `${customRegex.flags}g`));

  // Several detectors see the same address. Going by position keeps a separate link that
  // merely appears again inside another link's query string.
  matches.sort((left, right) => left.start - right.start || right.end - left.end);
  const found = new Map();
  let coveredTo = -1;
  for (const { end, raw } of matches) {
    if (end <= coveredTo) continue;
    coveredTo = end;
    const link = describeLink(raw);
    if (link.host && !isNumberInSentence(link)) found.set(link.key, link);
  }
  return [...found.values()];
}

export function hasDetectedLink(input, customRegex = null) {
  return findLinks(input, customRegex).length > 0;
}

/**
 * A list entry allows its domain and subdomains, whatever else the URL contains, so
 * "evil.com/?x=zalo.me" and "zalo.me.evil.com" stay blocked. An entry with a path allows
 * only that path. Older entries were matched as text and may be partial, such as
 * "facebook", ".vn" or "drive.google": those match whole parts of the host.
 */
export function isLinkAllowed(link, entries) {
  return entries.some((entry) => {
    const allowed = describeLink(normalizeText(String(entry ?? "").trim()).replace(/^\.+/u, ""));
    if (!allowed.host) return false;
    if (!KNOWN_TLDS.has(allowed.host.split(".").pop())) return `.${link.host}.`.includes(`.${allowed.host}.`);
    if (link.host !== allowed.host && !link.host.endsWith(`.${allowed.host}`)) return false;
    if (!allowed.path) return true;
    return link.path === allowed.path || (link.path.startsWith(allowed.path) && /^[/?#]/u.test(link.path.slice(allowed.path.length)));
  });
}

export const isSameLinkEntry = (left, right) => describeLink(normalizeText(String(left ?? "").trim())).key === describeLink(normalizeText(String(right ?? "").trim())).key;
