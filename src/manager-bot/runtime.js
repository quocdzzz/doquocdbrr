import fs from "node:fs";
import path from "node:path";
import { Zalo, MessageType } from "../api-zalo/index.js";
import { readConfig, updateConfig } from "../utils/io-json.js";
import { store } from "./store.js";
import { sendMessageResultRequest } from "../chat-style/chat-style.js";
import { getSetting } from "../database/db.js";
import { listAdmins, listLeaders, listHighAdmins } from "../database/admins.js";
import { handleGroupEvent } from "../services/group-events.js";
import { rememberMessage, handleAngryReaction } from "../services/angry-delete.js";
import { handleGameRoomReaction } from "../services/game-rooms.js";
import { track, isStopping } from "../services/shutdown.js";
import { rememberOwnSends, printMessage } from "../services/bots.js";

export const TIME_TO_LIVE = 180_000;
export const PERMANENT_TIME = -1;
export const BOT_START_CONCURRENCY = 3;
export const BOT_START_STAGGER_MS = 1000;

const DATA_DIR = path.join(process.cwd(), "data");
const COMMAND_CONFIG_FILE = path.join(DATA_DIR, "command-config.json");
const MANAGER_DATA_FILE = path.join(DATA_DIR, "manager-data.json");

const apiManagers = new Map(); // idBot -> apiManager
let cachedAdminIds = new Set();

export async function refreshCachedAdminIds() {
  try {
    const [admins, leaders, highAdmins] = await Promise.all([
      listAdmins().catch(() => []),
      listLeaders().catch(() => []),
      listHighAdmins().catch(() => []),
    ]);
    cachedAdminIds = new Set([
      ...admins.map((a) => String(a.uid)),
      ...leaders.map((l) => String(l.uid)),
      ...highAdmins.map((h) => String(h.uid)),
    ]);
  } catch {}
}

export function getAllApiManagers() {
  return [...apiManagers.values()];
}

export function getApiManager(idBot) {
  return apiManagers.get(String(idBot)) || null;
}

export function getApiManagerWithOwner(ownerId) {
  const target = String(ownerId);
  for (const mgr of apiManagers.values()) {
    if (!mgr.isMainBot && String(mgr.ownerId) === target) {
      return mgr;
    }
  }
  return null;
}

export function deleteApiManager(idBot) {
  return apiManagers.delete(String(idBot));
}

export function registerApiManager(api, { ownerId, isMainBot, dataConfig = {}, dataManager = {} } = {}) {
  const id = String(api.getBotId());
  const mgr = {
    id,
    apiZalo: api,
    ownerId: String(ownerId || id),
    isMainBot: Boolean(isMainBot),
    timeStart: Date.now(),
    idBotMainWithBot: dataManager.idBotMainWithBot || "",
    idBotWithBotMain: dataManager.idBotWithBotMain || "",
    getDataConfig: () => dataConfig,
    getDataManager: () => dataManager,
    getListAdmin: () => {
      const set = new Set([id, String(ownerId || id)]);
      const storeLeaders = store.get(String(ownerId || id))?.leaders;
      for (const list of [dataManager.leaders, storeLeaders]) {
        if (Array.isArray(list)) {
          for (const l of list) if (l?.uid) set.add(String(l.uid));
        }
      }
      if (dataManager.idBotMainWithBot) set.add(String(dataManager.idBotMainWithBot));
      try {
        const cfg = readConfig();
        if (cfg.ownerId) set.add(String(cfg.ownerId));
      } catch {}
      for (const m of apiManagers.values()) {
        if (m.isMainBot) {
          if (m.ownerId) set.add(String(m.ownerId));
          if (m.id) set.add(String(m.id));
        }
      }
      for (const uid of cachedAdminIds) set.add(uid);
      return [...set];
    },
  };
  api.apiManager = mgr;
  if (!api.apiInstance) api.apiInstance = { schedule: {} };
  if (!api.accountInfo) {
    api.accountInfo = { name: api.accountName || id, avatar: "" };
  }
  apiManagers.set(id, mgr);
  return mgr;
}

export function getGlobalPrefix(botId) {
  const mgr = apiManagers.get(String(botId));
  const cfgPrefix = mgr?.getDataConfig?.()?.prefix;
  if (cfgPrefix) return cfgPrefix;
  try {
    return readConfig().prefix || "!";
  } catch {
    return "!";
  }
}

export function isAdmin(botId, userId) {
  const uid = String(userId);
  const mgr = apiManagers.get(String(botId));
  if (mgr) {
    if (mgr.getListAdmin().includes(uid)) return true;
    if (mgr.idBotMainWithBot && String(mgr.idBotMainWithBot) === uid) return true;
  }
  if (cachedAdminIds.has(uid)) return true;
  for (const m of apiManagers.values()) {
    if (m.isMainBot && (String(m.ownerId) === uid || String(m.id) === uid)) return true;
  }
  try {
    const cfg = readConfig();
    if (cfg.ownerId && String(cfg.ownerId) === uid) return true;
  } catch {}
  return false;
}

export function writeConfig(data) {
  updateConfig(data);
}

// --- Command Config ---
let commandConfigCache = null;

export function readCommandConfig() {
  try {
    if (!fs.existsSync(COMMAND_CONFIG_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(COMMAND_CONFIG_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function getCommandConfig() {
  if (!commandConfigCache) commandConfigCache = readCommandConfig();
  return commandConfigCache;
}

export function writeCommandConfig(config) {
  commandConfigCache = config;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(COMMAND_CONFIG_FILE, JSON.stringify(config, null, 2) + "\n", "utf8");
}

export function getManagerCommandConfig(botId) {
  const cfg = getCommandConfig();
  const id = String(botId);
  if (!cfg[id] || typeof cfg[id] !== "object") {
    cfg[id] = { notAllowedCommand: [], allowedCommand: [], blockAll: false, customerCommand: {} };
    writeCommandConfig(cfg);
  }
  if (!Array.isArray(cfg[id].notAllowedCommand)) cfg[id].notAllowedCommand = [];
  if (!Array.isArray(cfg[id].allowedCommand)) cfg[id].allowedCommand = [];
  if (typeof cfg[id].blockAll !== "boolean") cfg[id].blockAll = false;
  if (!cfg[id].customerCommand || typeof cfg[id].customerCommand !== "object") cfg[id].customerCommand = {};
  return cfg[id];
}

export function isManagerCommandAllowed(botId, commandName, aliasName = "") {
  if (!botId) return true;
  const cmdCfg = getManagerCommandConfig(botId);
  const name = String(commandName || "").toLowerCase();
  const alias = String(aliasName || "").toLowerCase();
  if (cmdCfg.notAllowedCommand.includes(name) || (alias && cmdCfg.notAllowedCommand.includes(alias))) {
    return false;
  }
  if (cmdCfg.blockAll) {
    return cmdCfg.allowedCommand.includes(name) || (alias && cmdCfg.allowedCommand.includes(alias));
  }
  return true;
}

// --- managerDataCache ---
function readManagerDataFile() {
  try {
    if (!fs.existsSync(MANAGER_DATA_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(MANAGER_DATA_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const managerDataStore = readManagerDataFile();
const managerDataDirty = new Set();

export const managerDataCache = {
  get(botId) {
    const id = String(botId);
    if (!managerDataStore[id] || typeof managerDataStore[id] !== "object") {
      managerDataStore[id] = { notifyParentPM: false };
    }
    return managerDataStore[id];
  },
  setChanged(botId) {
    managerDataDirty.add(String(botId));
  },
  save(botId) {
    const id = String(botId);
    if (!managerDataDirty.has(id) && fs.existsSync(MANAGER_DATA_FILE)) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(MANAGER_DATA_FILE, JSON.stringify(managerDataStore, null, 2) + "\n", "utf8");
    managerDataDirty.delete(id);
  },
};

// --- Time & Formatting ---
export function parseTime(str, defaultValue = 0) {
  if (typeof str !== "string") return defaultValue;
  const match = /^(\d+)\s*([smhd])$/i.exec(str.trim());
  if (!match) return defaultValue;
  const n = Number(match[1]);
  if (!Number.isFinite(n) || n <= 0) return defaultValue;
  const mult = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2].toLowerCase()];
  return n * mult;
}

export function formatSeconds(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  if (s === 0) return "0 giây";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const parts = [];
  if (d) parts.push(`${d} ngày`);
  if (h) parts.push(`${h} giờ`);
  if (m) parts.push(`${m} phút`);
  if (rem || parts.length === 0) parts.push(`${rem} giây`);
  return parts.join(" ");
}

// --- User Info ---
export async function getUsersInfoBasic(api, uids) {
  const result = {};
  for (const rawUid of uids || []) {
    const uid = String(rawUid);
    try {
      const info = await api.getUserInfo(uid);
      const profile = info?.changed_profiles?.[uid] || Object.values(info?.changed_profiles || {})[0] || {};
      result[uid] = {
        zaloName: profile.zaloName || "",
        displayName: profile.displayName || profile.zaloName || uid,
        avatar: profile.avatar || "",
      };
    } catch {
      result[uid] = { zaloName: "", displayName: uid, avatar: "" };
    }
  }
  return result;
}

export async function getUserInfoBasic(api, uid) {
  const map = await getUsersInfoBasic(api, [uid]);
  return map[String(uid)] || { zaloName: "", displayName: String(uid), avatar: "" };
}

// --- Child Bot Creation & Runtime Cleanup ---
export async function createBot(data) {
  const mainCfg = readConfig();
  const typePlatform = data?.infoOwner?.typePlatform;
  const typeLogin = typePlatform === "pc" ? 24 : 30;
  const userAgent =
    data?.userAgent ||
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

  const zalo = new Zalo(
    { imei: data.imei, cookie: data.cookie, userAgent },
    { selfListen: true, typeLogin, apiVersion: Zalo.API_VERSION, showLogs: false }
  );

  const api = await zalo.login();
  rememberOwnSends(api);
  const botId = String(api.getBotId());
  const profile = await getUserInfoBasic(api, botId);
  const nameBot = profile.displayName || profile.zaloName || data.nameBot || botId;
  api.accountInfo = { name: nameBot, avatar: profile.avatar || data.avatar || "" };
  api.accountName = nameBot;

  const botConfig = {
    prefix: data.prefix || "none",
    nameServer: nameBot || mainCfg.nameServer || "Bot",
    ownerId: String(data.ownerId),
    isMain: false,
    ownerIsSelf: true,
  };
  api.botConfig = botConfig;

  registerApiManager(api, {
    ownerId: data.ownerId,
    isMainBot: false,
    dataConfig: botConfig,
    dataManager: data,
  });

  const { handleMessage } = await import("../commands/index.js");
  api.listener.on("message", (message) => {
    rememberMessage(api, message);
    printMessage(api, `Bot con ${data.ownerId}`, message).catch(() => {});
    if (isStopping()) return;
    track(async () => {
      await handleMessage(api, message);
    }).catch((error) => console.error(`[Bot con ${data.ownerId}] Lỗi xử lý tin nhắn:`, error));
  });
  api.listener.on("reaction", (reaction) => {
    if (isStopping()) return;
    track(async () => {
      await handleAngryReaction(api, reaction);
      await handleGameRoomReaction(api, reaction);
    }).catch(() => {});
  });
  api.listener.on("group_event", (event) => {
    handleGroupEvent(api, event).catch(() => {});
  });
  api.listener.on("closed", (code) => {
    console.warn(`[Bot con ${data.ownerId}] Mất kết nối Zalo (code ${code}).`);
  });
  api.listener.on("error", (err) => {
    console.warn(`[Bot con ${data.ownerId}] Lỗi listener:`, err?.message || err);
  });
  api.listener.start();

  return api;
}

export async function cleanupBotRuntime(api) {
  const errors = [];
  try {
    api?.listener?.stop?.();
  } catch (err) {
    errors.push(err);
  }
  const scheduleObj = api?.apiInstance?.schedule;
  if (scheduleObj && typeof scheduleObj === "object") {
    for (const [key, job] of Object.entries(scheduleObj)) {
      try {
        if (typeof job?.cancel === "function") job.cancel();
        else clearTimeout(job);
      } catch (err) {
        errors.push(err);
      }
      delete scheduleObj[key];
    }
  }
  return errors;
}

export async function notifyResetCompleteInGroup(api, text) {
  try {
    const logGroup = await getSetting("logGroup", "").catch(() => "");
    if (logGroup) {
      await sendMessageResultRequest(api, MessageType.GroupMessage, String(logGroup), text, true, 0, true, true);
      return;
    }
    const ownerId = api?.botConfig?.ownerId || api?.apiManager?.ownerId;
    if (ownerId) {
      await sendMessageResultRequest(api, MessageType.DirectMessage, String(ownerId), text, true, 0, true, true);
    }
  } catch (err) {
    console.warn("[MyBot] Không gửi được dashboard khởi động:", err.message);
  }
}
