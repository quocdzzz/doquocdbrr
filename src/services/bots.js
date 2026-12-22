import { Zalo, MessageType } from "../api-zalo/index.js";
import { listRentBots, getRentBot, updateRentBot } from "../database/rent.js";
import { sendMessageResultRequest } from "../chat-style/chat-style.js";
import { handleGroupEvent } from "./group-events.js";
import { getGroupSettings } from "./group-settings.js";
import { rememberMessage, handleAngryReaction } from "./angry-delete.js";
import { handleGameRoomReaction } from "./game-rooms.js";
import { getSetting } from "../database/db.js";
import { logMessageToFile } from "../utils/io-json.js";
import { track, isStopping, shutdown } from "./shutdown.js";
import { getAllApiManagers, registerApiManager, refreshCachedAdminIds } from "../manager-bot/runtime.js";
import { activeBotChildren, initializeBotChildrenMaintenance } from "../manager-bot/index.js";

let commandsPromise = null;
/** Lazily loads the command registry so main login & restart notice aren't blocked by parsing all commands. */
export function preloadCommands() {
  return (commandsPromise ??= import("../commands/index.js"));
}

let mainApi = null;
const rentApis = new Map(); // ownerId -> api of a running rented bot
const starting = new Set();
const RECONNECT_MS = 30_000;

export const getMainApi = () => mainApi;
export const allApis = () => {
  const seen = new Set();
  const list = [];
  for (const api of [mainApi, ...rentApis.values(), ...getAllApiManagers().map((m) => m?.apiZalo)]) {
    if (!api) continue;
    const id = typeof api.getBotId === "function" ? String(api.getBotId() || "") : "";
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    list.push(api);
  }
  return list;
};
export const isRentRunning = (ownerId) => rentApis.has(String(ownerId));

const groupNames = new Map(); // groupId -> name, so the console shows names without asking Zalo every message

/** Prints every incoming message to the console (cmd window): time, chat, sender, text (for groups, only when bot on). */
export async function printMessage(api, label, message) {
  const isGroup = message.type === MessageType.GroupMessage;
  const id = String(message.threadId);
  if (isGroup) {
    const group = await getGroupSettings(api, id).catch(() => ({}));
    if (!group.activeBot || group.botOffGroup) return;
  }
  if (isGroup && !groupNames.has(id)) {
    groupNames.set(id, id);
    const info = await api.getGroupInfo(id).catch(() => null);
    if (info?.gridInfoMap?.[id]?.name) groupNames.set(id, info.gridInfoMap[id].name);
  }
  // Same layout and colours as the old botzalo console log.
  const content = message.data.content;
  const text = typeof content === "string" ? content
    : content?.href ? `Caption: ${content.title}\nLink: ${content.href}`
    : content?.title ? `Caption: ${content.title}\nParam: ${content.params}`
    : content?.catId ? `Sticker ID: ${content.id} | ${content.catId} | ${content.type}`
    : null;
  if (!text) return;
  if (api.accountName === undefined) {
    api.accountName = label;
    const profile = await api.getUserInfo(api.getBotId()).catch(() => null);
    const me = profile?.changed_profiles?.[api.getBotId()] || Object.values(profile?.changed_profiles || {})[0];
    if (me?.displayName || me?.zaloName) api.accountName = me.displayName || me.zaloName;
  }
  const sender = message.data.dName || message.data.uidFrom;
  const body = isGroup
    ? `[ ${api.accountName} ] Có Mesage Nhóm Mới:\n              - Tên Nhóm: ${groupNames.get(id)} | Group ID: ${id}\n              - Người Gửi: ${sender} | Sender ID: ${message.data.uidFrom}\n              - Nội Dung: ${text}\n`
    : `[ ${api.accountName} ] Có Mesage Riêng Tư Mới:\n            - Sender Name: [ ${sender} ] -> [ ${message.isSelf ? id : api.accountName} ] | ID: ${id}\n            - Content: ${text}\n`;
  logMessageToFile(api.getBotId(), body, "message");
}

// With selfListen on, everything the bot sends comes back as its own message. Text the bot sent itself
// (PR posts, welcome DMs, "<customer name>\n..." notices) must never run as a leader command, so the
// texts it sent in the last 2 minutes are remembered and their echoes ignored.
const SENT_ECHO_MS = 120_000;
export function rememberOwnSends(api) {
  const sent = new Map(); // text -> time
  api.sentRecently = (text) => {
    const t = sent.get(String(text).trim());
    return t !== undefined && Date.now() - t < SENT_ECHO_MS;
  };
  const note = (text) => {
    if (typeof text !== "string" || !text.trim()) return;
    const now = Date.now();
    for (const [k, t] of sent) if (now - t > SENT_ECHO_MS) sent.delete(k);
    sent.set(text.trim(), now);
  };
  const sendMessage = api.sendMessage.bind(api);
  api.sendMessage = (message, ...rest) => { note(typeof message === "string" ? message : message?.msg); return sendMessage(message, ...rest); };
  const sendImage = api.sendImage?.bind(api);
  if (sendImage) api.sendImage = (image, message, caption, ...rest) => { note(caption); return sendImage(image, message, caption, ...rest); };
}

/** Logs in one Zalo account and routes its messages to the command handler. */
async function loginBot({ imei, cookie, userAgent, typePlatform }, botConfig, label) {
  const zalo = new Zalo(
    { imei, cookie, userAgent },
    // ownerIsSelf: the owner types commands from the bot account, so its own messages must arrive.
    { selfListen: Boolean(botConfig.ownerIsSelf), typeLogin: typePlatform === "pc" ? 24 : 30, apiVersion: Zalo.API_VERSION, showLogs: false },
  );
  const api = await zalo.login();
  rememberOwnSends(api);
  // Leader = config ownerId (gets the DMs); with none set, the bot account itself.
  if (botConfig.ownerIsSelf && !botConfig.ownerId) botConfig.ownerId = String(api.getBotId());
  api.botConfig = botConfig;
  api.listener.on("message", (message) => {
    rememberMessage(api, message);
    printMessage(api, label, message).catch(() => {});
    if (isStopping()) return; // restarting: messages in these few seconds are not handled
    track(async () => {
      const { handleMessage } = await preloadCommands();
      await handleMessage(api, message);
    }).catch((error) => console.error(`[${label}] Lỗi xử lý tin nhắn:`, error));
  });
  api.listener.on("reaction", (reaction) => {
    if (isStopping()) return;
    track(async () => {
      await handleAngryReaction(api, reaction);
      await handleGameRoomReaction(api, reaction);
    }).catch((error) => console.error(`[${label}] Lỗi xử lý cảm xúc:`, error));
  });
  api.listener.on("group_event", (event) => {
    handleGroupEvent(api, event).catch((error) => console.error(`[${label}] Lỗi sự kiện nhóm:`, error));
  });
  api.listener.on("closed", (code) => {
    console.warn(`[${label}] Mất kết nối Zalo (code ${code}).`);
    // The listener only reports "closed" after its own retries gave up. The main bot exits so
    // run.bat starts it again with a fresh login; a rented bot logs in again by itself.
    if (botConfig.isMain) shutdown(1);
  });
  api.listener.on("error", () => {});
  api.listener.start();
  console.log(`[${label}] Đăng nhập thành công: ${api.getBotId()}`);
  return api;
}

export async function startMainBot(config) {
  return setMainApi(await loginBot(config, { ...config, isMain: true, ownerIsSelf: true }, "Bot chính"));
}

/** The account that sends notifications and deliveries (also lets tests plug in a fake one). */
export function setMainApi(api) {
  mainApi = api;
  if (api && !api.apiManager) {
    registerApiManager(api, {
      ownerId: api.botConfig?.ownerId || api.getBotId?.(),
      isMainBot: true,
      dataConfig: api.botConfig || {},
    });
  }
  return api;
}

/** Private styled message from the main bot. Throws if Zalo refuses it, so callers can fall back. */
export async function notifyUser(uid, text, ok = true) {
  if (!mainApi) return;
  await sendMessageResultRequest(mainApi, MessageType.DirectMessage, String(uid), text, ok, 0, true, true);
}

/**
 * Tells a buyer about their order in the chat where they ordered (group or private). If that
 * fails, a private message instead. Never throws.
 */
export async function notifyBuyer(order, text, ok = true) {
  if (!mainApi) return;
  const inGroup = order.thread_id && Number(order.thread_type) === MessageType.GroupMessage;
  try {
    if (!inGroup) return await notifyUser(order.uid, text, ok);
    // Tag the buyer so they get a notification (e.g. "vào room ..." once a deliverer takes the order).
    const name = order.name || "Khách";
    await sendMessageResultRequest(mainApi, MessageType.GroupMessage, String(order.thread_id), `${name}\n${text}`, ok, 0, true, true,
      [{ pos: 0, uid: String(order.uid), len: name.length }]);
  } catch {
    if (inGroup) await notifyUser(order.uid, text, ok).catch(() => {});
  }
}

/** Order and payment news: to the log group set by "!log on", else the leader's DM. Never throws. */
export async function notifyLeader(_api, text) {
  if (!mainApi) return;
  try {
    const logGroup = await getSetting("logGroup", "");
    if (logGroup) {
      await sendMessageResultRequest(mainApi, MessageType.GroupMessage, String(logGroup), text, true, 0, true, true);
    } else if (mainApi.botConfig?.ownerId) {
      await notifyUser(mainApi.botConfig.ownerId, text);
    }
  } catch (error) {
    console.warn("[Log] Không gửi được thông báo:", error.message);
  }
}

/**
 * Starts a rented bot. Its owner is its admin there; shop, bank and rental commands stay on the
 * main bot only (see commands/index.js).
 */
export async function startRentBot(ownerId) {
  ownerId = String(ownerId);
  if (rentApis.has(ownerId)) return rentApis.get(ownerId);
  if (starting.has(ownerId)) throw new Error("Bot đang đăng nhập, đợi chút rồi kiểm tra lại.");
  const bot = await getRentBot(ownerId);
  if (!bot || bot.status !== "active") throw new Error("Bot chưa được kích hoạt.");
  starting.add(ownerId);
  try {
    const main = mainApi.botConfig;
    const api = await loginBot(
      { imei: bot.imei, cookie: bot.cookie, userAgent: bot.user_agent },
      { prefix: main.prefix, nameServer: bot.bot_name || main.nameServer, ownerId, isMain: false },
      `Bot thuê ${ownerId}`,
    );
    rentApis.set(ownerId, api);
    await updateRentBot(ownerId, { bot_uid: String(api.getBotId()) });
    api.listener.on("closed", () => {
      if (rentApis.get(ownerId) !== api) return;
      rentApis.delete(ownerId);
      // Paid time keeps running, so try again while the rental is still active.
      setTimeout(() => startRentBot(ownerId).catch((error) => console.error(`[Bot thuê ${ownerId}] Không đăng nhập lại được:`, error.message)), RECONNECT_MS).unref();
    });
    return api;
  } catch (error) {
    if (error.code === "LOGIN_REJECTED") {
      await notifyUser(ownerId, "Zalo từ chối đăng nhập bot thuê của bạn (cookie hết hạn). Dùng lệnh mybot thue để quét QR lại.", false).catch(() => {});
    }
    throw error;
  } finally {
    starting.delete(ownerId);
  }
}

export function stopRentBot(ownerId) {
  const api = rentApis.get(String(ownerId));
  if (!api) return false;
  api.listener.stop();
  rentApis.delete(String(ownerId));
  return true;
}

export async function restartRentBot(ownerId) {
  stopRentBot(ownerId);
  return startRentBot(ownerId);
}

const isExpired = (bot, now) => bot.expires_at !== -1 && bot.expires_at <= now;

/** Stops bots whose time ran out and tells their owners; runs every minute. */
async function checkExpiry() {
  const now = Date.now();
  for (const bot of await listRentBots("active")) {
    if (!isExpired(bot, now)) continue;
    await updateRentBot(bot.owner_id, { status: "expired" });
    stopRentBot(bot.owner_id);
    await notifyUser(bot.owner_id, "Bot thuê của bạn đã hết hạn và đã tắt. Dùng lệnh mybot giahan để gia hạn.", false).catch(() => {});
  }
}

export async function startAllRentBots() {
  await refreshCachedAdminIds();
  initializeBotChildrenMaintenance();
  if (mainApi) {
    await activeBotChildren(mainApi).catch((error) => console.error("[MyBot] Lỗi khởi động bot con:", error.message));
  }
  await checkExpiry();
  for (const bot of await listRentBots("active")) {
    // One at a time, so Zalo does not see a burst of logins from this server.
    await startRentBot(bot.owner_id).catch((error) => console.error(`[Bot thuê ${bot.owner_id}] Không khởi động được:`, error.message));
  }
  setInterval(() => checkExpiry().catch((error) => console.error("[Bot thuê] Lỗi kiểm tra hạn:", error)), 60_000).unref();
}
