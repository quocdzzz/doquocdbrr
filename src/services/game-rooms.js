// Shared Multiplayer Game Room & Heart-Reaction Join Registry.
// Lets players join any open game room/table by reacting with a Heart (❤️) or typing `thamgia`/`vao`,
// and lets hosts start/open the table with `batdau`/`mo`.
import { MessageType } from "../api-zalo/index.js";
import { reactionThreadId } from "./angry-delete.js";
import { getPlayer } from "../database/game.js";

const HEART_RTYPES = new Set([5]);
const HEART_ICONS = new Set(["/-heart", "❤️", "❤", "♥", "♥️", "💖", "💗", "💕", "💘", "💓", "😍"]);

// messageKey (`${threadId}:${msgId}`) -> { threadId, game, roomRef, onJoin, createdAt }
const messageRoomMap = new Map();
// threadId -> active room handler { game, onJoin, onStart, onCancel, onMessage }
const activeThreadRooms = new Map();
// Dedupe rapid duplicate heart reactions: `${threadId}:${uid}:${msgId}` -> ts
const recentJoins = new Map();
// Cache reactor display names so we don't call getUserInfo repeatedly
const nameCache = new Map(); // uid -> { name, ts }

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of messageRoomMap) if (now - v.createdAt > 30 * 60_000) messageRoomMap.delete(k);
  for (const [k, ts] of recentJoins) if (now - ts > 10_000) recentJoins.delete(k);
  for (const [k, v] of nameCache) if (now - v.ts > 30 * 60_000) nameCache.delete(k);
}, 5 * 60_000).unref();

/** True when a Zalo Reaction event is a Heart reaction (and NOT removing/undoing a reaction). */
export function isHeartReaction(reaction) {
  const content = reaction?.data?.content;
  if (!content || typeof content !== "object") return false;
  const rType = Number(content.rType);
  if (rType === -1) return false;
  if (HEART_RTYPES.has(rType)) return true;
  const icon = String(content.rIcon || "").trim().toLowerCase();
  return HEART_ICONS.has(icon);
}

/** Extracts all msgId and cliMsgId values from a Zalo sendMessage / sendImage return payload. */
export function extractSentMsgIds(sentResult) {
  const ids = new Set();
  const collect = (obj) => {
    if (!obj || typeof obj !== "object") return;
    if (obj.msgId != null && String(obj.msgId).trim()) ids.add(String(obj.msgId));
    if (obj.cliMsgId != null && String(obj.cliMsgId).trim()) ids.add(String(obj.cliMsgId));
    if (obj.globalMsgId != null && String(obj.globalMsgId).trim()) ids.add(String(obj.globalMsgId));
  };
  collect(sentResult);
  collect(sentResult?.message);
  if (Array.isArray(sentResult?.attachment)) {
    for (const a of sentResult.attachment) collect(a);
  }
  return [...ids];
}

/** Registers an active multiplayer room for a thread. */
export function registerThreadRoom(threadId, descriptor) {
  const tid = String(threadId);
  activeThreadRooms.set(tid, { ...descriptor, threadId: tid, updatedAt: Date.now() });
}

export function getThreadRoom(threadId) {
  return activeThreadRooms.get(String(threadId)) || null;
}

export function unregisterThreadRoom(threadId, expectedGame = null) {
  const tid = String(threadId);
  const cur = activeThreadRooms.get(tid);
  if (!cur) return;
  if (expectedGame && cur.game !== expectedGame) return;
  activeThreadRooms.delete(tid);
  for (const [k, v] of messageRoomMap) {
    if (v.threadId === tid && (!expectedGame || v.game === expectedGame)) {
      messageRoomMap.delete(k);
    }
  }
}

/** Binds one or more sent bot message IDs so reacting ❤️ to them triggers that room's `onJoin`. */
export function bindRoomMessage(threadId, sentResult, game) {
  const tid = String(threadId);
  const ids = extractSentMsgIds(sentResult);
  const now = Date.now();
  for (const id of ids) {
    messageRoomMap.set(`${tid}:${id}`, { threadId: tid, game, createdAt: now });
  }
  return ids;
}

async function resolveReactorName(api, uid) {
  const id = String(uid);
  const cached = nameCache.get(id);
  if (cached && Date.now() - cached.ts < 30 * 60_000) return cached.name;
  try {
    const p = await getPlayer(id);
    if (p?.name) {
      nameCache.set(id, { name: p.name, ts: Date.now() });
      return p.name;
    }
  } catch {}
  try {
    if (typeof api?.getUserInfo === "function") {
      const info = await api.getUserInfo(id);
      const profiles = info?.changed_profiles || {};
      const prof = profiles[id] || profiles[`${id}_0`] || Object.values(profiles)[0];
      const name = prof?.displayName || prof?.zaloName || "";
      if (name) {
        nameCache.set(id, { name, ts: Date.now() });
        return name;
      }
    }
  } catch {}
  return `Người chơi ${id.slice(-4)}`;
}

/**
 * Handles incoming Zalo "reaction" events: when someone reacts with ❤️ to an active game room message,
 * automatically joins them into that room/table!
 */
export async function handleGameRoomReaction(api, reaction) {
  if (!isHeartReaction(reaction)) return false;

  const reactorId = String(reaction.data?.uidFrom || "");
  if (!reactorId) return false;
  // Ignore bot's own self-reactions unless owner is testing from bot account (and allow owner self-heart too!)
  const threadId = reactionThreadId(reaction);
  if (!threadId) return false;

  const room = activeThreadRooms.get(threadId);
  if (!room || typeof room.onJoin !== "function") return false;

  const rawTargets = reaction.data?.content?.rMsg;
  const targets = Array.isArray(rawTargets) ? rawTargets : rawTargets ? [rawTargets] : [];
  if (!targets.length) return false;

  // Match if ANY target msgId/cliMsgId is bound to this room (or if no msgIds were captured by mock/API, still check bound set).
  let matchedKey = null;
  let hasBoundMessages = false;
  for (const v of messageRoomMap.values()) {
    if (v.threadId === threadId && v.game === room.game) {
      hasBoundMessages = true;
      break;
    }
  }

  for (const item of targets) {
    const gId = item?.gMsgID != null ? String(item.gMsgID) : "";
    const cId = item?.cMsgID != null ? String(item.cMsgID) : "";
    if (gId && messageRoomMap.get(`${threadId}:${gId}`)?.game === room.game) {
      matchedKey = gId;
      break;
    }
    if (cId && messageRoomMap.get(`${threadId}:${cId}`)?.game === room.game) {
      matchedKey = cId;
      break;
    }
  }

  // Only fire if the heart reaction specifically targeted one of this room's messages!
  if (!matchedKey && hasBoundMessages) return false;
  if (!matchedKey && !hasBoundMessages) return false;

  const dedupeKey = `${threadId}:${reactorId}:${matchedKey}`;
  if (recentJoins.has(dedupeKey)) return false;
  recentJoins.set(dedupeKey, Date.now());

  const name = await resolveReactorName(api, reactorId);
  const type = reaction.isGroup ? MessageType.GroupMessage : MessageType.DirectMessage;
  const prefix = api?.botConfig?.prefix || "!";
  const pseudoCtx = {
    api,
    prefix,
    uid: reactorId,
    name,
    args: [],
    rest: "",
    isGroup: Boolean(reaction.isGroup),
    isAdmin: false,
    isOwner: false,
    viaReaction: true,
    message: {
      threadId,
      type,
      data: { uidFrom: reactorId, dName: name, content: "", mentions: [] },
    },
    ok: async (text) => api.sendMessage({ msg: text, linkOn: false }, threadId, type).catch(() => null),
    fail: async (text) => api.sendMessage({ msg: text, linkOn: false }, threadId, type).catch(() => null),
  };

  await room.onJoin(pseudoCtx, { viaReaction: true });
  return true;
}
