import fs from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { readConfig, tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { deleteFile } from "../utils/util.js";
import { adjustBalance, getBalance } from "../database/wallet.js";
import { safeDownload } from "./net-safe.js";

const DEFAULT_STORE_PATH = path.join(process.cwd(), "data", "video-templates.json");
const DEFAULT_BOVITON_URL = "https://bovitonai.shop";
const DEFAULT_BOVITON_KEY = "smk_TYv--llWx7gxYlOYg40rcQNI5j2au4hvcL1Zj6Op";
const DEFAULT_BOVITON_PROFILE = "kling-30-std-v3";
const DEFAULT_MOTIONAI_URL = "http://165.101.46.68:8080";
const DEFAULT_MOTIONAI_PROFILE = "159";
const DEFAULT_AQUAAI_URL = "https://api.aquaai.vn";
const DEFAULT_AQUAAI_KEY = "aq_live_7YVunjwzmeDOjeYWAWDwGwRXO0RWjhkfp9mTyTiO";
const DEFAULT_AQUAAI_DURATION = 10;
const AQUAAI_VALID_DURATIONS = new Set([10, 15, 20, 25, 30]);
export const FALLBACK_BOVITON_PROFILE = "kling-30-pro-v3";
export const FALLBACK_BOVITON_LABEL = "Kling 3 Pro V3";
export const FALLBACK_MOTIONAI_PROFILE = "160";
export const FALLBACK_MOTIONAI_LABEL = "Kling 20s (model 160)";
export const FALLBACK_AQUAAI_PROFILE = "15";
export const FALLBACK_AQUAAI_LABEL = "Model 15s";

const DEFAULT_BOVITON_MODELS = [
  { id: "piggy-wan", label: "Piggy Wan 15s 60fps", credits: 20, free: true, prompt: false },
  { id: "piggy-wan-30fps", label: "Piggy Wan 30fps", credits: 20, free: true, prompt: false },
  { id: "kling-26-b", label: "Kling 2.6", credits: 13.6, free: false, prompt: true },
  { id: "kling-26-pro-b", label: "Kling 2.6 Pro", credits: 21.8, free: false, prompt: true },
  { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false, prompt: true },
  { id: "kling-30-pro-v3", label: "Kling 3 Pro V3", credits: 32.8, free: false, prompt: true },
];

function getVideoTemplateApiConfig() {
  let cfg = {};
  try {
    cfg = readConfig() || {};
  } catch {}
  const apiUrl = String(process.env.VIDEO_TEMPLATE_API_URL || cfg.videoTemplateApiUrl || DEFAULT_BOVITON_URL).trim().replace(/\/+$/, "");
  const apiKey = String(process.env.VIDEO_TEMPLATE_API_KEY || cfg.videoTemplateApiKey || DEFAULT_BOVITON_KEY).trim();
  const profileId = String(process.env.VIDEO_TEMPLATE_PROFILE_ID || cfg.videoTemplateProfileId || "").trim();
  return { apiUrl, apiKey, profileId };
}

function getAquaAiApiConfig() {
  let cfg = {};
  try {
    cfg = readConfig() || {};
  } catch {}
  const vtUrl = String(process.env.VIDEO_TEMPLATE_API_URL || cfg.videoTemplateApiUrl || "").trim();
  const vtKey = String(process.env.VIDEO_TEMPLATE_API_KEY || cfg.videoTemplateApiKey || "").trim();
  const vtIsAqua = isAquaAiApi(vtUrl, vtKey);

  const apiUrl = String(
    process.env.AQUA_AI_API_URL || cfg.aquaAiApiUrl || (vtIsAqua ? vtUrl : "") || DEFAULT_AQUAAI_URL,
  ).trim().replace(/\/+$/, "");
  const apiKey = String(
    process.env.AQUA_AI_API_KEY || cfg.aquaAiApiKey || (vtIsAqua ? vtKey : "") || DEFAULT_AQUAAI_KEY,
  ).trim();
  const profileId = String(cfg.aquaAiProfileId || (vtIsAqua ? cfg.videoTemplateProfileId : "") || "").trim();
  return { apiUrl, apiKey, profileId };
}

function isAquaAiApi(apiUrl = "", apiKey = "") {
  return apiKey.startsWith("aq_live_") || apiUrl.includes("aquaai.vn");
}

function resolveAquaAiBaseUrl(apiUrl = "") {
  const clean = String(apiUrl || "").trim().replace(/\/+$/, "");
  if (!clean || /^https?:\/\/(?:www\.)?aquaai\.vn$/i.test(clean)) {
    return DEFAULT_AQUAAI_URL;
  }
  return clean.replace(/\/api\/v1$/i, "");
}

function isMotionAiStudioApi(apiUrl = "", apiKey = "") {
  return (
    apiKey.startsWith("kl_live_") ||
    apiUrl.includes("motionaistudio.cloud") ||
    apiUrl.includes("165.101.46.68:8080")
  );
}

function resolveMotionAiStudioBaseUrl(apiUrl = "") {
  if (!apiUrl || apiUrl.includes("motionaistudio.cloud")) {
    return DEFAULT_MOTIONAI_URL;
  }
  return apiUrl.replace(/\/+$/, "");
}

/** Returns the fallback model ID and human-readable label for the active video-template API provider. */
export function getFallbackModelInfo() {
  const { apiUrl, apiKey } = getVideoTemplateApiConfig();
  if (isAquaAiApi(apiUrl, apiKey)) {
    return { profileId: FALLBACK_AQUAAI_PROFILE, label: FALLBACK_AQUAAI_LABEL };
  }
  if (isMotionAiStudioApi(apiUrl, apiKey)) {
    return { profileId: FALLBACK_MOTIONAI_PROFILE, label: FALLBACK_MOTIONAI_LABEL };
  }
  return { profileId: FALLBACK_BOVITON_PROFILE, label: FALLBACK_BOVITON_LABEL };
}

let storePath = DEFAULT_STORE_PATH;
let customGenerator = null;
let customUploader = null;
let customModelFetcher = null;
let customWalletAdapter = null;
let writeQueue = Promise.resolve();
const pendingTemplateUploads = new Map(); // `${threadId}:${index}` -> Promise<string>

/** Overrides the persistence file path (useful for isolated tests). */
export function setVideoTemplateStorePath(nextPath) {
  storePath = nextPath || DEFAULT_STORE_PATH;
}

/** Registers a custom async API handler to generate videos from a template + character image. */
export function setVideoTemplateGenerator(fn) {
  customGenerator = typeof fn === "function" ? fn : null;
}

/** Registers a custom async uploader for `^mau` (useful for isolated tests). */
export function setVideoTemplateUploader(fn) {
  customUploader = typeof fn === "function" ? fn : null;
}

/** Registers a custom async model fetcher for `^chonmodel` (useful for isolated tests). */
export function setVideoTemplateModelFetcher(fn) {
  customModelFetcher = typeof fn === "function" ? fn : null;
}

/** Registers a custom wallet adapter `{ getBalance, adjustBalance }` (useful for isolated tests). */
export function setVideoTemplateWalletAdapter(adapter) {
  customWalletAdapter = adapter && typeof adapter.getBalance === "function" && typeof adapter.adjustBalance === "function"
    ? adapter
    : null;
}

/** Returns true if a custom wallet adapter is registered (used in tests). */
export function hasCustomWalletAdapter() {
  return Boolean(customWalletAdapter);
}

/** Gets the personal VND wallet balance of a Zalo user (`uid`). */
export async function getUserWalletBalance(uid) {
  const id = String(uid || "").trim();
  if (!id) return 0;
  if (customWalletAdapter) return Number(await customWalletAdapter.getBalance(id)) || 0;
  return Number(await getBalance(id)) || 0;
}

/** Deducts or refunds VND on a specific Zalo user's personal wallet (`uid`). */
export async function adjustUserWalletBalance(uid, amount, type, options = {}) {
  const id = String(uid || "").trim();
  if (!id) throw new Error("Không xác định được tài khoản Zalo.");
  if (customWalletAdapter) {
    return customWalletAdapter.adjustBalance(id, amount, type, options);
  }
  return adjustBalance(id, amount, type, options);
}

function normalizeUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.replace(/\\\//g, "/").trim();
  return /^https?:\/\//i.test(cleaned) ? cleaned : "";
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

function extractUrlsAndName(obj) {
  if (!obj || typeof obj !== "object") return { urls: [], fileName: "" };
  const params = safeParseJsonObj(obj.params);
  const fileName = String(obj.title || obj.fileName || obj.name || params.fileName || "").trim();
  const candidates = [
    obj.hdUrl, obj.normalUrl, obj.videoUrl, obj.fileUrl, obj.href, obj.url, obj.thumb,
    params.hd, params.videoUrl, params.fileUrl, params.href, params.url,
  ];
  const urls = [];
  for (const c of candidates) {
    const clean = normalizeUrl(c);
    if (clean && !urls.includes(clean)) urls.push(clean);
  }
  return { urls, fileName };
}

/**
 * Extracts a video template link or attached/replied file from a Zalo message context.
 * Returns { type: "link"|"file", url, fileName, label } or null.
 */
export function extractTemplateInput(ctx, restOverride = null) {
  const rest = String(restOverride !== null ? restOverride : (ctx?.rest || "")).trim();
  const restUrlMatch = /(?:https?:\/\/)[^\s]+/i.exec(rest);
  if (restUrlMatch) {
    const url = normalizeUrl(restUrlMatch[0]);
    if (url) {
      return { type: "link", url, fileName: "", label: url };
    }
  }

  const data = ctx?.message?.data || {};
  const fromObj = (obj) => {
    const { urls, fileName } = extractUrlsAndName(obj);
    if (!urls.length && !fileName) return null;
    const url = urls[0] || "";
    const label = fileName || url;
    if (!label) return null;
    return { type: "file", url, fileName: fileName || "", label };
  };

  if (data.content && typeof data.content === "object") {
    const found = fromObj(data.content);
    if (found) return found;
  }
  if (Array.isArray(data.attachments) && data.attachments[0]) {
    const found = fromObj(data.attachments[0]);
    if (found) return found;
  }

  const quote = data.quote;
  if (quote) {
    const qAttach = safeParseJsonObj(quote.attach);
    const found = fromObj(qAttach);
    if (found) return found;

    const qUrlMatch = /(?:https?:\/\/)[^\s]+/i.exec(String(quote.msg || ""));
    if (qUrlMatch) {
      const url = normalizeUrl(qUrlMatch[0]);
      if (url) return { type: "link", url, fileName: "", label: url };
    }
  }

  return null;
}

function isLikelyImage(url = "", fileName = "", msgType = "") {
  const mt = String(msgType || "").toLowerCase();
  if (/photo|image/.test(mt)) return true;
  if (/video|audio|voice/.test(mt)) return false;
  const hint = `${url} ${fileName}`.toLowerCase();
  if (/\.(mp4|mov|avi|mkv|webm|mp3|m4a|wav|ogg)(?:$|\?)/i.test(hint)) return false;
  if (/\.(jpe?g|png|webp|gif|bmp)(?:$|\?)/i.test(hint)) return true;
  return Boolean(url);
}

/**
 * Extracts a character image from an attached or quoted/replied Zalo message.
 * Returns { url, fileName } or null.
 */
export function extractCharacterImage(ctx) {
  const data = ctx?.message?.data || {};
  const msgType = String(data.msgType || "");

  const pickImage = (obj, fallbackType = "") => {
    const { urls, fileName } = extractUrlsAndName(obj);
    for (const url of urls) {
      if (isLikelyImage(url, fileName, fallbackType || msgType)) {
        return { url, fileName };
      }
    }
    return null;
  };

  if (data.content && typeof data.content === "object") {
    const found = pickImage(data.content);
    if (found) return found;
  }
  if (Array.isArray(data.attachments) && data.attachments[0]) {
    const found = pickImage(data.attachments[0]);
    if (found) return found;
  }

  const quote = data.quote;
  if (quote) {
    const qAttach = safeParseJsonObj(quote.attach);
    const qType = String(quote.cliMsgType || quote.msgType || "");
    const found = pickImage(qAttach, qType);
    if (found) return found;

    const qUrlMatch = /(?:https?:\/\/)[^\s]+/i.exec(String(quote.msg || ""));
    if (qUrlMatch) {
      const url = normalizeUrl(qUrlMatch[0]);
      if (url && isLikelyImage(url, "", qType)) {
        return { url, fileName: "" };
      }
    }
  }

  const restUrlMatch = /(?:https?:\/\/)[^\s]+/i.exec(String(ctx?.rest || ""));
  if (restUrlMatch) {
    const url = normalizeUrl(restUrlMatch[0]);
    if (url && isLikelyImage(url, "", "")) {
      return { url, fileName: "", fromRest: true };
    }
  }

  return null;
}

/**
 * Parses an optional template sequence number and optional inline prompt from command args.
 * Examples: "2" -> { index: 2, prompt: "" }, "2 áo đỏ" -> { index: 2, prompt: "áo đỏ" }, "áo đỏ" -> { index: null, prompt: "áo đỏ" }
 */
export function parseTemplateAndPromptArgs(rest) {
  const trimmed = String(rest || "").trim();
  if (!trimmed) return { index: null, prompt: "" };
  const match = /^(?:m[aẫ]u\s*)?#?(\d+)(?:\s+([\s\S]+))?$/i.exec(trimmed);
  if (match) {
    const num = Number.parseInt(match[1], 10);
    return {
      index: Number.isFinite(num) && num >= 1 ? num : null,
      prompt: String(match[2] || "").trim(),
    };
  }
  return { index: null, prompt: trimmed };
}

/**
 * Parses an optional template sequence number from command args (e.g., "2", "mau 2", "#2").
 */
export function parseTemplateIndexArg(rest) {
  return parseTemplateAndPromptArgs(rest).index;
}

async function readStore() {
  try {
    const raw = await fs.readFile(storePath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return {
        threads: parsed.threads && typeof parsed.threads === "object" ? parsed.threads : {},
        users: parsed.users && typeof parsed.users === "object" ? parsed.users : {},
      };
    }
  } catch {
    // Store does not exist yet or is empty
  }
  return { threads: {}, users: {} };
}

function mutateStore(fn) {
  const run = writeQueue.then(async () => {
    const store = await readStore();
    const result = await fn(store);
    await fs.mkdir(path.dirname(storePath), { recursive: true });
    await fs.writeFile(storePath, JSON.stringify(store, null, 2) + "\n", "utf8");
    return result;
  });
  writeQueue = run.catch(() => {});
  return run;
}

function ensureThread(store, threadId) {
  const key = String(threadId || "default");
  if (!store.threads[key] || typeof store.threads[key] !== "object") {
    store.threads[key] = { templates: [], characters: [], characterCounter: 0, sharedPrompt: "" };
  }
  const t = store.threads[key];
  if (!Array.isArray(t.templates)) t.templates = [];
  if (!Array.isArray(t.characters)) t.characters = [];
  if (!Number.isFinite(t.characterCounter)) t.characterCounter = 0;
  if (typeof t.sharedPrompt !== "string") t.sharedPrompt = "";
  return t;
}

function ensureUser(store, uid) {
  if (!store.users || typeof store.users !== "object") store.users = {};
  const key = String(uid || "unknown");
  if (!store.users[key] || typeof store.users[key] !== "object") {
    store.users[key] = {
      mauTrialUsed: false,
      videoTrialUsed: false,
      approved: false,
      approvedBy: "",
      approvedAt: 0,
      name: "",
      selectedProfileId: "",
    };
  }
  if (typeof store.users[key].selectedProfileId !== "string") {
    store.users[key].selectedProfileId = "";
  }
  return store.users[key];
}

/** Gets the user's saved video-template model ID (or "" for system default). */
export async function getUserVideoTemplateModel(uid) {
  const id = String(uid || "").trim();
  if (!id) return "";
  const store = await readStore();
  return ensureUser(store, id).selectedProfileId || "";
}

/** Saves (or clears with "") the user's preferred video-template model ID. */
export async function setUserVideoTemplateModel(uid, profileId = "") {
  const id = String(uid || "").trim();
  if (!id) return "";
  const clean = String(profileId || "").trim();
  return mutateStore((store) => {
    const user = ensureUser(store, id);
    user.selectedProfileId = clean;
    return user.selectedProfileId;
  });
}

/** Returns the active system-default model ID for video-template generation. */
export function getDefaultVideoTemplateModelId() {
  const { apiUrl, apiKey, profileId } = getVideoTemplateApiConfig();
  if (isAquaAiApi(apiUrl, apiKey)) {
    return String(profileId || DEFAULT_AQUAAI_DURATION);
  }
  if (isMotionAiStudioApi(apiUrl, apiKey)) {
    return String(profileId || DEFAULT_MOTIONAI_PROFILE);
  }
  return String(profileId || DEFAULT_BOVITON_PROFILE);
}

/** Lists available motion models for the active video-template provider. */
export async function listAvailableVideoTemplateModels() {
  if (customModelFetcher) {
    return customModelFetcher();
  }
  const { apiUrl, apiKey } = getVideoTemplateApiConfig();

  if (isAquaAiApi(apiUrl, apiKey)) {
    return [...AQUAAI_VALID_DURATIONS].map((d) => ({
      id: String(d),
      label: `Aqua Motion ${d}s`,
      credits: DEFAULT_AQUAAI_PRICING.motion[d] || 6,
      free: false,
      prompt: false,
    }));
  }

  if (isMotionAiStudioApi(apiUrl, apiKey)) {
    return [
      { id: DEFAULT_MOTIONAI_PROFILE, label: "Kling Standard (model 159)", credits: null, free: false, prompt: false },
      { id: FALLBACK_MOTIONAI_PROFILE, label: FALLBACK_MOTIONAI_LABEL, credits: null, free: false, prompt: false },
    ];
  }

  if (apiUrl.includes("bovitonai.shop") || apiKey.startsWith("smk_")) {
    try {
      const caps = await bovitonRequest(apiUrl, apiKey, "/api/capabilities");
      const list = (caps?.profiles || [])
        .filter((p) => p && p.kind === "motion" && !p.maintenance)
        .map((p) => ({
          id: String(p.id),
          label: String(p.label || p.id),
          credits: p.credits ?? null,
          free: Boolean(p.free),
          prompt: Boolean(p.prompt),
        }));
      if (list.length) return list;
    } catch {
      // Fall back to known active motion models if capabilities endpoint is temporarily unavailable
    }
    return DEFAULT_BOVITON_MODELS.map((m) => ({ ...m }));
  }

  return DEFAULT_BOVITON_MODELS.map((m) => ({ ...m }));
}

export async function checkVideoTemplateAccess(ctx, kind = "video") {
  if (ctx?.isAdmin || ctx?.isOwner) {
    return { allowed: true, reason: "admin" };
  }
  const uid = String(ctx?.uid || ctx?.message?.data?.uidFrom || "");
  if (!uid) return { allowed: false, reason: "trial_exhausted" };

  const store = await readStore();
  const user = ensureUser(store, uid);
  if (user.approved) return { allowed: true, reason: "approved" };

  if (kind === "mau" && !user.mauTrialUsed) return { allowed: true, reason: "trial" };
  if (kind === "video" && !user.videoTrialUsed) return { allowed: true, reason: "trial" };
  return { allowed: false, reason: "trial_exhausted" };
}

export async function consumeVideoTemplateTrial(uid, kind = "video") {
  const id = String(uid || "");
  if (!id) return;
  return mutateStore((store) => {
    const user = ensureUser(store, id);
    if (user.approved) return user;
    if (kind === "mau") user.mauTrialUsed = true;
    else user.videoTrialUsed = true;
    return user;
  });
}

export async function approveVideoTemplateUser(uid, { approvedBy = "", name = "" } = {}) {
  const id = String(uid || "").trim();
  return mutateStore((store) => {
    const user = ensureUser(store, id);
    user.approved = true;
    user.approvedBy = String(approvedBy || "");
    user.approvedAt = Date.now();
    if (name) user.name = String(name).slice(0, 100);
    return { uid: id, ...user };
  });
}

export async function revokeVideoTemplateUser(uid) {
  const id = String(uid || "").trim();
  return mutateStore((store) => {
    const user = ensureUser(store, id);
    const wasApproved = Boolean(user.approved);
    user.approved = false;
    return { uid: id, wasApproved, ...user };
  });
}

export async function listApprovedVideoTemplateUsers() {
  const store = await readStore();
  return Object.entries(store.users || {})
    .filter(([, u]) => u?.approved)
    .map(([uid, u]) => ({ uid, ...u }));
}

export async function setSharedPrompt(threadId, prompt) {
  return mutateStore((store) => {
    const thread = ensureThread(store, threadId);
    thread.sharedPrompt = String(prompt || "").trim().slice(0, 2500);
    return thread.sharedPrompt;
  });
}

export async function getSharedPrompt(threadId) {
  const store = await readStore();
  const thread = ensureThread(store, threadId);
  return thread.sharedPrompt || "";
}

export async function addVideoTemplate(threadId, input, createdBy = "") {
  return mutateStore((store) => {
    const thread = ensureThread(store, threadId);
    const maxIndex = thread.templates.reduce((m, t) => Math.max(m, Number(t.index) || 0), 0);
    const index = thread.templates.length ? maxIndex + 1 : 1;
    const record = {
      index,
      type: input.type || "link",
      label: input.label || input.fileName || input.url,
      url: input.url || "",
      fileName: input.fileName || "",
      bovitonVideoId: input.bovitonVideoId || "",
      createdBy: String(createdBy || ""),
      createdAt: Date.now(),
    };
    thread.templates.push(record);
    return record;
  });
}

export async function removeVideoTemplate(threadId, index) {
  const key = `${String(threadId || "default")}:${index}`;
  pendingTemplateUploads.delete(key);
  return mutateStore((store) => {
    const thread = ensureThread(store, threadId);
    const pos = thread.templates.findIndex((t) => t.index === index);
    if (pos === -1) return null;
    const [removed] = thread.templates.splice(pos, 1);
    return removed;
  });
}

export async function updateVideoTemplate(threadId, index, patch = {}) {
  return mutateStore((store) => {
    const thread = ensureThread(store, threadId);
    const found = thread.templates.find((t) => t.index === index);
    if (!found) return null;
    Object.assign(found, patch);
    return found;
  });
}

export async function listVideoTemplates(threadId) {
  const store = await readStore();
  const thread = ensureThread(store, threadId);
  return [...thread.templates];
}

export async function getVideoTemplate(threadId, index = null) {
  const templates = await listVideoTemplates(threadId);
  if (!templates.length) return null;
  if (index === null || index === undefined) {
    return templates[templates.length - 1];
  }
  return templates.find((t) => t.index === index) || null;
}

export async function nextCharacterIndex(threadId) {
  return mutateStore((store) => {
    const thread = ensureThread(store, threadId);
    thread.characterCounter += 1;
    return thread.characterCounter;
  });
}

/** Records a character image used to create a video via `^taovdtheomau`. */
export async function addVideoTemplateCharacter(threadId, entry = {}) {
  return mutateStore((store) => {
    const thread = ensureThread(store, threadId);
    const idx = Number(entry.index) || thread.characterCounter || thread.characters.length + 1;
    if (thread.characters.some((c) => c.index === idx)) {
      return thread.characters.find((c) => c.index === idx);
    }
    const record = {
      index: idx,
      url: String(entry.url || ""),
      fileName: String(entry.fileName || ""),
      templateIndex: Number(entry.templateIndex) || 0,
      createdBy: String(entry.createdBy || ""),
      createdAt: Number(entry.createdAt) || Date.now(),
    };
    thread.characters.push(record);
    return record;
  });
}

/** Lists all recorded character images for a thread. */
export async function listVideoTemplateCharacters(threadId) {
  const store = await readStore();
  const thread = ensureThread(store, threadId);
  return [...thread.characters];
}

/** Downloads a saved template video (direct URL, local path, or TikTok URL) to `targetPath`. */
export async function downloadTemplateVideoToFile(template, targetPath) {
  const url = String(template?.url || "").trim();
  if (!url) throw new Error("Mẫu không có URL.");
  if (!/^https?:\/\//i.test(url)) {
    await fs.copyFile(url, targetPath);
    return targetPath;
  }
  if (isTikTokUrl(url)) {
    const { apiUrl, apiKey } = getVideoTemplateApiConfig();
    if (!apiUrl || !apiKey) throw new Error("Thiếu cấu hình API để tải video TikTok.");
    const buf = await fetchTikTokVideoBuffer(apiUrl, apiKey, url);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buf);
    return targetPath;
  }
  await safeDownload(url, targetPath, { maxBytes: 100 * 1024 * 1024, timeoutMs: 60_000 });
  return targetPath;
}

const IMAGE_MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

const VIDEO_MIME_BY_EXT = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
};

function isTikTokUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ""));
    return /(?:^|\.)tiktok\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}

function inferImageMime(fileName = "", contentType = "") {
  const ct = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (ct === "image/png" || ct === "image/jpeg" || ct === "image/webp") return ct;
  const ext = path.extname(fileName).toLowerCase();
  return IMAGE_MIME_BY_EXT[ext] || "image/jpeg";
}

function inferVideoMime(fileName = "", contentType = "") {
  const ct = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (ct === "video/quicktime") return "video/quicktime";
  const ext = path.extname(fileName).toLowerCase();
  return VIDEO_MIME_BY_EXT[ext] || "video/mp4";
}

function safeUploadName(rawName, fallbackExt) {
  const base = path.basename(String(rawName || "").replace(/[\\/]/g, "_")).trim();
  const clean = base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 180);
  if (!clean) return `file_${randomIDTemp()}${fallbackExt}`;
  return path.extname(clean) ? clean : `${clean}${fallbackExt}`;
}

async function bovitonRequest(baseUrl, apiKey, endpoint, { method = "GET", body } = {}) {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: {
      authorization: `Bearer ${apiKey}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(60_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || data?.code || `API tạo video lỗi HTTP ${res.status}`);
  }
  return data;
}

async function uploadBufferToBoviton(baseUrl, apiKey, { kind, name, mime, buffer, sourceUrl }) {
  const initBody = { kind, name, mime, size: buffer.length };
  if (sourceUrl) initBody.sourceUrl = sourceUrl;

  const init = await bovitonRequest(baseUrl, apiKey, "/api/uploads/init", {
    method: "POST",
    body: initBody,
  });

  const isAbsolute = /^https?:\/\//i.test(String(init.url || ""));
  const uploadUrl = isAbsolute ? init.url : `${baseUrl}${init.url}`;
  const putHeaders = { ...(init.headers || {}), ...(isAbsolute ? {} : { authorization: `Bearer ${apiKey}` }) };

  const putRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: putHeaders,
    body: buffer,
    signal: AbortSignal.timeout(120_000),
  });
  if (!putRes.ok) {
    throw new Error(`Tải ${kind === "video" ? "video mẫu" : "ảnh nhân vật"} lên máy chủ thất bại (HTTP ${putRes.status}).`);
  }

  const completed = await bovitonRequest(baseUrl, apiKey, `/api/uploads/${encodeURIComponent(init.id)}/complete`, {
    method: "POST",
  });
  return completed.id;
}

async function fetchTikTokVideoBuffer(baseUrl, apiKey, tiktokUrl) {
  const res = await fetch(`${baseUrl}/api/tiktok/video`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ url: tiktokUrl }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.message || `Không tải được video TikTok mẫu (HTTP ${res.status}).`);
  }
  return Buffer.from(await res.arrayBuffer());
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function uploadTemplateVideoToBoviton({ baseUrl, apiKey, url, fileName }) {
  if (!url) {
    throw new Error("Không có đường dẫn video mẫu hợp lệ để tải lên hệ thống.");
  }
  const tempFiles = [];
  try {
    let videoBuffer;
    let videoMime = "video/mp4";
    let videoName = safeUploadName(fileName || `mau_${randomIDTemp()}.mp4`, ".mp4");
    const tiktokSource = isTikTokUrl(url) ? url : "";

    if (tiktokSource) {
      videoBuffer = await fetchTikTokVideoBuffer(baseUrl, apiKey, tiktokSource);
    } else {
      const ext = path.extname(fileName || "") || ".mp4";
      const tmpVid = path.join(tempDir, `bvt_vid_${randomIDTemp()}${ext}`);
      tempFiles.push(tmpVid);
      const dlVid = await safeDownload(url, tmpVid, { maxBytes: 100 * 1024 * 1024, timeoutMs: 90_000 });
      videoBuffer = await fs.readFile(tmpVid);
      videoMime = inferVideoMime(videoName, dlVid.contentType);
      if (!/\.(mp4|mov)$/i.test(videoName)) {
        videoName = `${videoName}${videoMime === "video/quicktime" ? ".mov" : ".mp4"}`;
      }
    }

    const videoId = await uploadBufferToBoviton(baseUrl, apiKey, {
      kind: "video",
      name: videoName,
      mime: videoMime,
      buffer: videoBuffer,
      ...(tiktokSource ? { sourceUrl: tiktokSource } : {}),
    });
    return { videoId };
  } finally {
    for (const f of tempFiles) deleteFile(f);
  }
}

/**
 * Uploads a video sample to BOVITON AI immediately when `^mau` is invoked.
 */
export async function uploadVideoTemplateToApi(input) {
  if (customUploader) {
    return customUploader(input);
  }

  const { apiUrl, apiKey } = getVideoTemplateApiConfig();
  if (!apiUrl || !apiKey) return null;

  if (isAquaAiApi(apiUrl, apiKey) || isMotionAiStudioApi(apiUrl, apiKey)) {
    return null;
  }

  if ((apiUrl.includes("bovitonai.shop") || apiKey.startsWith("smk_")) && input?.url) {
    return uploadTemplateVideoToBoviton({
      baseUrl: apiUrl,
      apiKey,
      url: input.url,
      fileName: input.fileName,
    });
  }
  return null;
}

/**
 * Starts uploading a saved template in the background so `^mau` replies immediately.
 * If `^taovdtheomau` is invoked before upload finishes, it awaits this promise.
 */
export function startBackgroundTemplateUpload(threadId, savedTemplate) {
  const key = `${String(threadId || "default")}:${savedTemplate.index}`;
  const task = (async () => {
    try {
      const uploaded = await uploadVideoTemplateToApi(savedTemplate);
      const videoId = uploaded?.videoId || "";
      if (videoId) {
        await updateVideoTemplate(threadId, savedTemplate.index, { bovitonVideoId: videoId });
      }
      return videoId;
    } catch (error) {
      console.error(`[Mau ${savedTemplate.index}] Upload BOVITON lỗi:`, error?.message || error);
      return "";
    } finally {
      pendingTemplateUploads.delete(key);
    }
  })();
  pendingTemplateUploads.set(key, task);
  return task;
}

export async function flushTemplateUploads() {
  await Promise.allSettled([...pendingTemplateUploads.values()]);
}

async function runBovitonMotionJob({ baseUrl, apiKey, profileId, template, character, characterIndex, threadId = "default", prompt = "", pollIntervalMs = 15_000, maxPolls = 140 }) {
  const caps = await bovitonRequest(baseUrl, apiKey, "/api/capabilities");
  const model = (caps.profiles || []).find((p) => p.id === profileId);
  if (!model) {
    throw new Error(`Không tìm thấy model "${profileId}" trên hệ thống.`);
  }
  if (model.maintenance) {
    throw new Error(`Model ${model.label || profileId} đang bảo trì, vui lòng thử lại sau.`);
  }

  const credits = await bovitonRequest(baseUrl, apiKey, "/api/credits");
  const balance = Number(credits?.balance || 0);
  const freeVip = Number(credits?.freeRuns?.vip || 0);
  const hasFreeVip = profileId === "motion-vip" && model.free && freeVip > 0;
  if (!hasFreeVip && balance < Number(model.credits || 0)) {
    throw new Error(`Không đủ năng lượng trên hệ thống (cần ${model.credits} ⚡, hiện có ${balance} ⚡).`);
  }

  if (!template.bovitonVideoId && !template.url) {
    throw new Error(`Mẫu ${template.index} không có đường dẫn video hợp lệ để gửi API.`);
  }
  if (!character.url) {
    throw new Error("Không lấy được đường dẫn ảnh nhân vật để gửi API.");
  }

  const tempFiles = [];
  try {
    const tmpImg = path.join(tempDir, `bvt_img_${randomIDTemp()}.jpg`);
    tempFiles.push(tmpImg);
    const dlImg = await safeDownload(character.url, tmpImg, { maxBytes: 50 * 1024 * 1024, timeoutMs: 60_000 });
    const imageBuffer = await fs.readFile(tmpImg);
    const imageMime = inferImageMime(character.fileName, dlImg.contentType);
    const imgExt = imageMime === "image/png" ? ".png" : imageMime === "image/webp" ? ".webp" : ".jpg";
    const imageName = safeUploadName(character.fileName || `nhanvat_${characterIndex}${imgExt}`, imgExt);

    const imageUploadPromise = uploadBufferToBoviton(baseUrl, apiKey, {
      kind: "image",
      name: imageName,
      mime: imageMime,
      buffer: imageBuffer,
    });

    const pendingKey = `${String(threadId || "default")}:${template.index}`;
    const inFlightUpload = pendingTemplateUploads.get(pendingKey);
    const resolvedVideoId = template.bovitonVideoId || (inFlightUpload ? await inFlightUpload : "");

    const videoUploadPromise = resolvedVideoId
      ? Promise.resolve(resolvedVideoId)
      : uploadTemplateVideoToBoviton({
          baseUrl,
          apiKey,
          url: template.url,
          fileName: template.fileName,
        }).then((r) => r.videoId);

    const [imageId, videoId] = await Promise.all([imageUploadPromise, videoUploadPromise]);

    const cleanPrompt = String(prompt || "").trim().slice(0, 2500);
    const created = await bovitonRequest(baseUrl, apiKey, "/api/jobs", {
      method: "POST",
      body: {
        profileId,
        ...(model.motionOptions ? { options: { orientation: "video", keepSound: true } } : {}),
        pairs: [
          {
            imageId,
            videoId,
            name: `nv-${characterIndex}-mau-${template.index}`,
            ...(cleanPrompt ? { prompt: cleanPrompt } : {}),
          },
        ],
      },
    });

    const jobId = created?.jobs?.[0]?.id;
    if (!jobId) {
      throw new Error("Hệ thống không trả về mã job.");
    }

    for (let i = 0; i < maxPolls; i++) {
      await sleep(pollIntervalMs);
      const statusRes = await bovitonRequest(baseUrl, apiKey, `/api/jobs/${encodeURIComponent(jobId)}`);
      const job = statusRes?.job;
      if (!job) continue;
      if (job.hasVideo) {
        const dlRes = await fetch(`${baseUrl}/api/jobs/${encodeURIComponent(jobId)}/video?download=1`, {
          headers: { authorization: `Bearer ${apiKey}` },
          redirect: "follow",
          signal: AbortSignal.timeout(120_000),
        });
        if (!dlRes.ok) {
          throw new Error(`Không tải được video kết quả (HTTP ${dlRes.status}).`);
        }
        const outPath = path.join(tempDir, `bvt_out_${randomIDTemp()}.mp4`);
        if (dlRes.body) {
          await pipeline(Readable.fromWeb(dlRes.body), createWriteStream(outPath));
        } else {
          await fs.writeFile(outPath, Buffer.from(await dlRes.arrayBuffer()));
        }
        const st = await fs.stat(outPath).catch(() => null);
        return { filePath: outPath, totalSize: st?.size || 0, jobId };
      }
      if (job.status === "failed" || job.status === "unknown") {
        throw new Error(`Tạo video thất bại (${job.error || job.status}).`);
      }
    }

    throw new Error(`Quá thời gian chờ tạo video (job: ${jobId}).`);
  } finally {
    for (const f of tempFiles) deleteFile(f);
  }
}

async function runMotionAiStudioJob({ baseUrl, apiKey, modelId, template, character, pollIntervalMs = 10_000, maxPolls = 120 }) {
  if (!template?.url) {
    throw new Error(`Mẫu ${template?.index || ""} không có đường dẫn video hợp lệ để gửi API.`);
  }
  if (!character?.url) {
    throw new Error("Không lấy được đường dẫn ảnh nhân vật để gửi API.");
  }

  const createRes = await fetch(`${baseUrl}/v1/videos`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model_id: String(modelId || DEFAULT_MOTIONAI_PROFILE),
      character_image_url: character.url,
      reference_video_url: template.url,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const created = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !created?.order_id) {
    throw new Error(created?.error_message || created?.message || created?.detail || `API tạo video lỗi HTTP ${createRes.status}`);
  }

  const orderId = String(created.order_id);
  for (let i = 0; i < maxPolls; i++) {
    await sleep(pollIntervalMs);
    const pollRes = await fetch(`${baseUrl}/v1/videos/${encodeURIComponent(orderId)}`, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(30_000),
    });
    const statusData = await pollRes.json().catch(() => ({}));
    if (!pollRes.ok) {
      throw new Error(statusData?.error_message || statusData?.message || `API tạo video lỗi HTTP ${pollRes.status}`);
    }

    const status = String(statusData?.status || "").toLowerCase();
    if (status === "completed" && statusData?.result_url) {
      const outPath = path.join(tempDir, `mas_out_${randomIDTemp()}.mp4`);
      try {
        const dl = await safeDownload(statusData.result_url, outPath, { maxBytes: 150 * 1024 * 1024, timeoutMs: 120_000 });
        return { filePath: outPath, totalSize: dl?.size || 0, jobId: orderId };
      } catch {
        deleteFile(outPath);
        return { videoUrl: statusData.result_url, jobId: orderId };
      }
    }
    if (status === "failed") {
      throw new Error(`Tạo video thất bại (${statusData?.error_message || "failed"}).`);
    }
  }

  throw new Error(`Quá thời gian chờ tạo video (order: ${orderId}).`);
}

/** Returns true if a custom video-template generator hook is registered (used in tests). */
export function hasCustomVideoTemplateGenerator() {
  return Boolean(customGenerator);
}

const DEFAULT_AQUAAI_PRICING = {
  video: 1,
  motion: { 10: 6, 15: 9, 20: 12, 25: 15, 30: 18 },
};
let aquaPricingCache = { at: 0, data: null };

async function fetchAquaAiPricing(baseUrl) {
  if (aquaPricingCache.data && Date.now() - aquaPricingCache.at < 5 * 60_000) {
    return aquaPricingCache.data;
  }
  try {
    const res = await fetch(`${baseUrl}/api/v1/pricing`, { signal: AbortSignal.timeout(4_000) });
    if (res.ok) {
      const json = await res.json();
      if (json?.items) {
        aquaPricingCache = { at: Date.now(), data: json.items };
        return json.items;
      }
    }
  } catch {}
  return null;
}

/** Returns the token cost for Aqua AI ("video" or "motion") and normalized duration. */
export async function getAquaAiActionCost(kind = "video", requestedDuration = "") {
  const { apiUrl, profileId } = getAquaAiApiConfig();
  const baseUrl = resolveAquaAiBaseUrl(apiUrl);
  const items = await fetchAquaAiPricing(baseUrl);

  if (kind === "motion") {
    const parsed = Number(requestedDuration || profileId || DEFAULT_AQUAAI_DURATION);
    const duration = AQUAAI_VALID_DURATIONS.has(parsed) ? parsed : DEFAULT_AQUAAI_DURATION;
    const remotePrice = Number(items?.motion?.prices_coin?.[String(duration)]);
    const tokens = Number.isFinite(remotePrice) && remotePrice > 0
      ? remotePrice
      : (DEFAULT_AQUAAI_PRICING.motion[duration] || 6);
    return { tokens, duration };
  }

  const remoteVideo = Number(items?.video?.price_coin);
  const tokens = Number.isFinite(remoteVideo) && remoteVideo > 0 ? remoteVideo : DEFAULT_AQUAAI_PRICING.video;
  return { tokens };
}

/** Returns the current token balance from Aqua AI `/api/v1/balance`. */
export async function getAquaAiTokenBalance() {
  const { apiUrl, apiKey } = getAquaAiApiConfig();
  if (!apiKey) {
    throw new Error("Thiếu API key hệ thống.");
  }
  const baseUrl = resolveAquaAiBaseUrl(apiUrl);
  const res = await fetch(`${baseUrl}/api/v1/balance`, {
    headers: { authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.message || `Không lấy được số dư (HTTP ${res.status}).`);
  }
  return {
    tokens: Number(data?.balance_coin || 0),
    vnd: Number(data?.balance_vnd || 0),
  };
}

/** Returns the current credits balance from BOVITON AI `/api/credits`. */
export async function getBovitonCredits() {
  const { apiUrl, apiKey } = getVideoTemplateApiConfig();
  if (!apiKey) {
    throw new Error("Thiếu API key hệ thống.");
  }
  const data = await bovitonRequest(apiUrl, apiKey, "/api/credits");
  return {
    balance: Number(data?.balance || 0),
    freeVip: Number(data?.freeRuns?.vip || 0),
    freeWan: Number(data?.freeRuns?.wan || 0),
    topupPaused: Boolean(data?.topupPaused),
    expiresAt: String(data?.expiry?.expiresAt || ""),
  };
}

/** Returns true if Aqua AI is configured (used by `^taovideo` and `^naptoken`). */
export function isAquaAiConfigured() {
  const { apiUrl, apiKey } = getAquaAiApiConfig();
  return Boolean(apiKey && isAquaAiApi(apiUrl, apiKey));
}

/** Returns true if the active video-template (`^mau`/`^taovdtheomau`) provider is Aqua AI. */
export function isVideoTemplateAquaAi() {
  const { apiUrl, apiKey } = getVideoTemplateApiConfig();
  return Boolean(apiKey && isAquaAiApi(apiUrl, apiKey));
}

async function submitAndPollAquaAiJob({ baseUrl, apiKey, endpoint, payload, pollIntervalMs = 8_000, maxPolls = 150 }) {
  const createRes = await fetch(`${baseUrl}${endpoint}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60_000),
  });
  const created = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !created?.id) {
    throw new Error(created?.error?.message || created?.error_message || created?.message || `API tạo video lỗi HTTP ${createRes.status}`);
  }

  const jobId = String(created.id);
  for (let i = 0; i < maxPolls; i++) {
    await sleep(pollIntervalMs);
    const pollRes = await fetch(`${baseUrl}/api/v1/jobs/${encodeURIComponent(jobId)}`, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(30_000),
    });
    const statusData = await pollRes.json().catch(() => ({}));
    if (!pollRes.ok) {
      throw new Error(statusData?.error?.message || statusData?.error_message || statusData?.message || `API tạo video lỗi HTTP ${pollRes.status}`);
    }

    const status = String(statusData?.status || "").toLowerCase();
    if (status === "completed" && statusData?.result_url) {
      const outPath = path.join(tempDir, `aqua_out_${randomIDTemp()}.mp4`);
      try {
        const dl = await safeDownload(statusData.result_url, outPath, { maxBytes: 150 * 1024 * 1024, timeoutMs: 120_000 });
        return { filePath: outPath, totalSize: dl?.size || 0, jobId };
      } catch {
        deleteFile(outPath);
        return { videoUrl: statusData.result_url, jobId };
      }
    }
    if (status === "failed") {
      throw new Error(`Tạo video thất bại (${statusData?.error || statusData?.error_message || "failed"}).`);
    }
  }

  throw new Error(`Quá thời gian chờ tạo video (job: ${jobId}).`);
}

async function runAquaAiMotionJob({ baseUrl, apiKey, duration = DEFAULT_AQUAAI_DURATION, template, character, pollIntervalMs = 8_000, maxPolls = 150 }) {
  if (!template?.url) {
    throw new Error(`Mẫu ${template?.index || ""} không có đường dẫn video hợp lệ để gửi API.`);
  }
  if (!character?.url) {
    throw new Error("Không lấy được đường dẫn ảnh nhân vật để gửi API.");
  }

  return submitAndPollAquaAiJob({
    baseUrl,
    apiKey,
    endpoint: "/api/v1/motion",
    payload: {
      image_url: character.url,
      video_url: template.url,
      duration,
    },
    pollIntervalMs,
    maxPolls,
  });
}

/**
 * Generates a video via Aqua AI `/api/v1/videos` from prompt and optional start/end images.
 */
export async function generateAquaAiVideo({ prompt, aspectRatio = "9:16", imageUrl = "", endImageUrl = "" }) {
  const { apiUrl, apiKey } = getAquaAiApiConfig();
  if (!apiKey) {
    throw new Error("Thiếu API key Aqua AI (videoTemplateApiKey).");
  }

  const cleanPrompt = String(prompt || "").trim().slice(0, 3500);
  if (cleanPrompt.length < 3) {
    throw new Error("Mô tả video (prompt) cần ít nhất 3 ký tự.");
  }

  const ratio = aspectRatio === "16:9" ? "16:9" : "9:16";
  const payload = {
    prompt: cleanPrompt,
    aspect_ratio: ratio,
    ...(imageUrl ? { image_url: imageUrl } : {}),
    ...(imageUrl && endImageUrl ? { end_image_url: endImageUrl } : {}),
  };

  return submitAndPollAquaAiJob({
    baseUrl: resolveAquaAiBaseUrl(apiUrl),
    apiKey,
    endpoint: "/api/v1/videos",
    payload,
  });
}

/**
 * Integration point for video-template generation API (supports Aqua AI, MotionAIStudio and BOVITON AI).
 */
export async function generateVideoFromTemplate({ template, character, characterIndex, prompt = "", threadId, ctx, profileId: profileIdOverride = "" }) {
  if (customGenerator) {
    return customGenerator({
      template,
      character,
      characterIndex,
      prompt,
      threadId,
      ctx,
      ...(profileIdOverride ? { profileId: profileIdOverride } : {}),
    });
  }

  const { apiUrl, apiKey, profileId: cfgProfileId } = getVideoTemplateApiConfig();
  if (!apiUrl) {
    return { pendingApi: true };
  }

  if (isAquaAiApi(apiUrl, apiKey)) {
    if (!apiKey) {
      throw new Error("Thiếu API key Aqua AI (videoTemplateApiKey).");
    }
    const parsedDuration = Number(profileIdOverride || cfgProfileId || DEFAULT_AQUAAI_DURATION);
    const duration = AQUAAI_VALID_DURATIONS.has(parsedDuration) ? parsedDuration : DEFAULT_AQUAAI_DURATION;
    return runAquaAiMotionJob({
      baseUrl: resolveAquaAiBaseUrl(apiUrl),
      apiKey,
      duration,
      template,
      character,
    });
  }

  if (isMotionAiStudioApi(apiUrl, apiKey)) {
    if (!apiKey) {
      throw new Error("Thiếu API key MotionAIStudio (videoTemplateApiKey).");
    }
    const modelId = String(profileIdOverride || cfgProfileId || DEFAULT_MOTIONAI_PROFILE).trim();
    return runMotionAiStudioJob({
      baseUrl: resolveMotionAiStudioBaseUrl(apiUrl),
      apiKey,
      modelId,
      template,
      character,
    });
  }

  const profileId = String(profileIdOverride || cfgProfileId || DEFAULT_BOVITON_PROFILE).trim();

  if (apiUrl.includes("bovitonai.shop") || apiKey.startsWith("smk_")) {
    if (!apiKey) {
      throw new Error("Thiếu API key BOVITON AI (videoTemplateApiKey).");
    }
    return runBovitonMotionJob({
      baseUrl: apiUrl,
      apiKey,
      profileId,
      template,
      character,
      characterIndex,
      threadId,
      prompt,
    });
  }

  const headers = { "content-type": "application/json" };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;

  const res = await fetch(apiUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      threadId: String(threadId || "default"),
      templateIndex: template.index,
      templateType: template.type,
      templateUrl: template.url,
      templateFileName: template.fileName,
      characterIndex,
      characterImageUrl: character.url,
      characterFileName: character.fileName,
      ...(prompt ? { prompt } : {}),
    }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) {
    throw new Error(`API tạo video lỗi (HTTP ${res.status}).`);
  }
  return res.json();
}
