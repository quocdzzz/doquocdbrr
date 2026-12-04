// Auto-delete (for everyone) or recall a message when the bot owner reacts with an angry icon.
import { MessageType } from "../api-zalo/index.js";
import { isLeader } from "../database/admins.js";
import { getSetting, setSetting } from "../database/db.js";

const ANGRY_RTYPES = new Set([20]);
const ANGRY_ICONS = new Set([":-h", "/-angry", "😡", "😠", "🤬", ">:(", ">:-("]);
const MAX_CACHED_MESSAGES = 5000;
const DEDUPE_MS = 5000;

// Bounded per-bot message cache so we know the original sender (ownerId) when deleting someone else's message.
const messageCache = new Map(); // `${botId}:g:${gMsgId}` or `${botId}:c:${cMsgId}` -> entry
const inFlight = new Set(); // `${botId}:${gMsgId}`

function settingKey(api) {
  return `angryDelete:${api.getBotId()}`;
}

export async function isAngryDeleteEnabled(api) {
  const val = await getSetting(settingKey(api), true).catch(() => true);
  return val !== false;
}

/** Records an incoming/outgoing message so a later reaction knows its original sender & cliMsgId. */
export function rememberMessage(api, message) {
  if (!api || !message?.data) return;
  const botId = String(api.getBotId?.() || "");
  const msgId = message.data.msgId ? String(message.data.msgId) : "";
  const cliMsgId = message.data.cliMsgId ? String(message.data.cliMsgId) : "";
  if (!msgId && !cliMsgId) return;

  const entry = {
    msgId,
    cliMsgId,
    uidFrom: String(message.data.uidFrom || ""),
    threadId: String(message.threadId || ""),
    type: message.type,
    isSelf: Boolean(message.isSelf),
  };

  if (msgId) messageCache.set(`${botId}:g:${msgId}`, entry);
  if (cliMsgId) messageCache.set(`${botId}:c:${cliMsgId}`, entry);

  while (messageCache.size > MAX_CACHED_MESSAGES) {
    const oldest = messageCache.keys().next().value;
    if (oldest === undefined) break;
    messageCache.delete(oldest);
  }
}

export function clearMessageCache() {
  messageCache.clear();
  inFlight.clear();
}

/** True when a Zalo Reaction event is an angry reaction (and NOT removing a reaction). */
export function isAngryReaction(reaction) {
  const content = reaction?.data?.content;
  if (!content || typeof content !== "object") return false;
  const rType = Number(content.rType);
  if (rType === -1) return false; // UNDO reaction
  if (ANGRY_RTYPES.has(rType)) return true;
  const icon = String(content.rIcon || "").trim().toLowerCase();
  return ANGRY_ICONS.has(icon);
}

/** Accurate threadId for both group and direct reactions (Reaction.js sets threadId=uidFrom for non-self group reactions). */
export function reactionThreadId(reaction) {
  if (reaction.isGroup) return String(reaction.data?.idTo || reaction.threadId || "");
  return String(reaction.isSelf ? reaction.data?.idTo : reaction.data?.uidFrom || reaction.threadId || "");
}

async function isAuthorizedReactor(api, uid) {
  const id = String(uid || "");
  if (!id) return false;
  const cfg = api.botConfig || {};
  if (cfg.ownerId && id === String(cfg.ownerId)) return true;
  if (cfg.ownerIsSelf && id === String(api.getBotId?.() || "")) return true;
  if (cfg.isMain && (await isLeader(id).catch(() => false))) return true;
  return false;
}

/** Fallback lookup via getRecentMessages for older group messages sent before the bot restarted. */
async function lookupGroupMessage(api, groupId, gMsgId, cMsgId) {
  if (typeof api.getRecentMessages !== "function") return null;
  try {
    const res = await api.getRecentMessages(String(groupId));
    const list = Array.isArray(res) ? res
      : Array.isArray(res?.groupMsgs) ? res.groupMsgs
      : Array.isArray(res?.msgs) ? res.msgs
      : Array.isArray(res?.data) ? res.data
      : [];
    const hit = list.find(
      (m) => (gMsgId && String(m.msgId) === gMsgId) || (cMsgId && String(m.cliMsgId) === cMsgId),
    );
    if (!hit) return null;
    return {
      msgId: String(hit.msgId || gMsgId || ""),
      cliMsgId: String(hit.cliMsgId || cMsgId || ""),
      uidFrom: String(hit.uidFrom === "0" ? api.getBotId() : (hit.uidFrom || "")),
      threadId: String(groupId),
      type: MessageType.GroupMessage,
      isSelf: hit.uidFrom === "0" || String(hit.uidFrom) === String(api.getBotId()),
    };
  } catch {
    return null;
  }
}

async function tryUndo(api, type, threadId, globalMsgId, cliMsgId) {
  if (typeof api.undoMessage !== "function" || !globalMsgId) return false;
  try {
    await api.undoMessage({
      type,
      threadId,
      data: { quote: { globalMsgId: String(globalMsgId), cliMsgId: String(cliMsgId || globalMsgId) } },
    });
    return true;
  } catch {
    return false;
  }
}

async function tryDeleteForAll(api, type, threadId, msgId, cliMsgId, ownerId) {
  if (typeof api.deleteMessage !== "function" || !msgId) return false;
  try {
    await api.deleteMessage(
      {
        type,
        threadId,
        data: {
          msgId: String(msgId),
          cliMsgId: String(cliMsgId || msgId),
          uidFrom: String(ownerId),
        },
      },
      false, // onlyMe = false -> xóa với tất cả mọi người
    );
    return true;
  } catch {
    return false;
  }
}

/** Handles incoming Zalo "reaction" events: recalls or deletes for everyone on owner's angry reaction. */
export async function handleAngryReaction(api, reaction) {
  if (!isAngryReaction(reaction)) return false;

  const reactorId = String(reaction.data?.uidFrom || "");
  if (!(await isAuthorizedReactor(api, reactorId))) return false;
  if (!(await isAngryDeleteEnabled(api))) return false;

  const botId = String(api.getBotId?.() || "");
  const threadId = reactionThreadId(reaction);
  const type = reaction.isGroup ? MessageType.GroupMessage : MessageType.DirectMessage;
  const rawTargets = reaction.data?.content?.rMsg;
  const targets = Array.isArray(rawTargets) ? rawTargets : rawTargets ? [rawTargets] : [];
  if (!targets.length || !threadId) return false;

  let acted = false;
  for (const item of targets) {
    const gMsgId = item?.gMsgID != null ? String(item.gMsgID) : "";
    const cMsgId = item?.cMsgID != null ? String(item.cMsgID) : "";
    if (!gMsgId && !cMsgId) continue;

    const dedupeKey = `${botId}:${gMsgId || cMsgId}`;
    if (inFlight.has(dedupeKey)) continue;
    inFlight.add(dedupeKey);
    setTimeout(() => inFlight.delete(dedupeKey), DEDUPE_MS).unref?.();

    let cached = (gMsgId && messageCache.get(`${botId}:g:${gMsgId}`))
      || (cMsgId && messageCache.get(`${botId}:c:${cMsgId}`))
      || null;
    if (!cached && reaction.isGroup) {
      cached = await lookupGroupMessage(api, threadId, gMsgId, cMsgId);
    }

    const msgId = cached?.msgId || gMsgId;
    const cliMsgId = cached?.cliMsgId || cMsgId || msgId;
    const ownerUid = cached?.uidFrom || (item?.uidFrom ? String(item.uidFrom) : "");
    const isBotOwnMsg = Boolean(cached?.isSelf || (ownerUid && ownerUid === botId));

    let done = false;
    if (isBotOwnMsg) {
      // Tin nhắn của chính bot: ưu tiên thu hồi (undo), lỗi thì xóa với mọi người.
      done = await tryUndo(api, type, threadId, msgId, cliMsgId);
      if (!done) done = await tryDeleteForAll(api, type, threadId, msgId, cliMsgId, botId);
    } else if (ownerUid) {
      // Tin nhắn của người khác: xóa với tất cả mọi người (cần bot là Trưởng/Phó nhóm), fallback thu hồi nếu được.
      done = await tryDeleteForAll(api, type, threadId, msgId, cliMsgId, ownerUid);
      if (!done) done = await tryUndo(api, type, threadId, msgId, cliMsgId);
    } else {
      // Không rõ chủ tin nhắn (tin cũ trước khi bật bot): thử thu hồi trước (nếu là tin bot), sau đó thử xóa.
      done = await tryUndo(api, type, threadId, msgId, cliMsgId);
      if (!done) done = await tryDeleteForAll(api, type, threadId, msgId, cliMsgId, reactorId);
      if (!done && botId && botId !== reactorId) {
        done = await tryDeleteForAll(api, type, threadId, msgId, cliMsgId, botId);
      }
    }

    if (done) {
      acted = true;
      console.log(`[AngryDelete] Đã xóa/thu hồi tin ${msgId} tại ${threadId} theo phản hồi tức giận của ${reactorId}.`);
    } else {
      console.warn(`[AngryDelete] Không thể xóa/thu hồi tin ${msgId} tại ${threadId} (có thể bot chưa là Trưởng/Phó nhóm hoặc tin đã quá hạn thu hồi).`);
    }
  }
  return acted;
}

/** !angrydel [on|off] - bật/tắt tự động xóa/thu hồi tin nhắn khi chủ bot thả icon tức giận 😡 */
export async function angryDeleteCommand(ctx) {
  const arg = (ctx.args[0] || "").toLowerCase();
  if (!arg) {
    const enabled = await isAngryDeleteEnabled(ctx.api);
    return ctx.ok(
      `😡 Thả icon tức giận xóa/thu hồi tin nhắn đang: ${enabled ? "BẬT" : "TẮT"}\n` +
      `• Dùng: ${ctx.prefix}angrydel on | off\n` +
      `• Khi bật: chủ bot thả 😡 vào bất kỳ tin nhắn nào sẽ tự thu hồi (tin của bot) hoặc xóa với tất cả mọi người (trong nhóm bot là Trưởng/Phó nhóm).`,
    );
  }
  if (!["on", "off", "bat", "tat"].includes(arg)) {
    return ctx.fail(`Dùng: ${ctx.prefix}angrydel on | off`);
  }
  const on = arg === "on" || arg === "bat";
  await setSetting(settingKey(ctx.api), on);
  return ctx.ok(`Đã ${on ? "BẬT" : "TẮT"} chế độ thả icon tức giận 😡 tự xóa/thu hồi tin nhắn.`);
}
