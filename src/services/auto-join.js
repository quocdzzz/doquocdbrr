import { getSetting, setSetting } from "../database/db.js";
import { MessageType } from "../api-zalo/index.js";
import { addGroupToPr } from "./pr.js";

const GROUP_LINK = /(?:https?:\/\/)?(?:www\.)?(?:zalo\.me\/g\/|zaloapp\.com\/qr\/g\/)([a-zA-Z0-9_-]+)/gi;
const JOIN_COOLDOWN_MS = 5 * 60_000;
const RETRY_DELAY_MS = 5_000;
const LOCK_KEYS = ["lockSendMsg", "lockChat", "blockChat", "blockchat", "chatLock", "onlyAdminMsg", "onlyAdminSendMsg"];

const nextAttempt = new Map(); // `${botId}:${link}` -> time it may be tried again
const queues = new Map(); // botId -> promise chain, so one bot joins one group at a time
const pausedUntil = new Map(); // botId -> time Zalo's join limit ends
setInterval(() => {
  const now = Date.now();
  for (const [id, until] of nextAttempt) if (until <= now) nextAttempt.delete(id);
}, JOIN_COOLDOWN_MS).unref();

const key = (api) => `autojoin:${api.getBotId()}`;

/** { all: bool, groups: { [groupId]: bool } }. A per-group false overrides "all". */
export async function getAutoJoin(api) {
  return { all: false, groups: {}, ...(await getSetting(key(api), {})) };
}

export async function setAutoJoin(api, change) {
  const current = await getAutoJoin(api);
  const next = { ...current, ...change, groups: { ...current.groups, ...(change.groups || {}) } };
  await setSetting(key(api), next);
  return next;
}

export function isEnabledFor(config, groupId) {
  const flag = config.groups[groupId];
  return flag === false ? false : Boolean(flag || config.all);
}

export function extractGroupLinks(text) {
  const links = new Set();
  for (const match of String(text || "").matchAll(GROUP_LINK)) {
    const before = text[match.index - 1];
    if (before && /[\w.-]/.test(before)) continue;
    links.add(`https://zalo.me/g/${match[1]}`);
  }
  return [...links];
}

function messageText(message) {
  const content = message.data.content;
  if (typeof content === "string") return content;
  return [content?.title, content?.href, content?.description, content?.params].filter((v) => typeof v === "string").join(" ");
}

/** true / false, or null when Zalo did not say. */
export function chatLocked(info) {
  for (const source of [info?.setting, info?.groupSetting, info]) {
    for (const k of LOCK_KEYS) {
      if (source && k in source) return [true, 1, "1", "true"].includes(source[k]);
    }
  }
  return null;
}

export function classifyJoinError(error) {
  const text = String(error?.message || error).toLowerCase();
  if (text.includes("waiting for approve") || (text.includes("chờ") && text.includes("phê duyệt"))) return "waiting";
  if (text.includes("đã là thành viên") || (text.includes("already") && text.includes("member"))) return "member";
  if (text.includes("chặn tham gia nhóm") || (text.includes("blocked") && text.includes("join"))) return "blocked";
  if (error?.code === 221 || /vượt quá số request cho phép/i.test(text)) return "limit_day";
  if (error?.code === 183 || /reach max normal group member size/i.test(text)) return "limit_groups";
  if (/không tồn tại|not found|không hợp lệ|invalid|hết hạn|expired/i.test(text)) return "notfound";
  return "error";
}

function nextVietnamMidnight(now = Date.now()) {
  const vn = new Date(now + 7 * 3_600_000);
  return Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() + 1) - 7 * 3_600_000;
}

/**
 * Joins one group link after checking the chat is not locked. Returns
 * { status: "joined"|"waiting"|"member"|"blocked"|"locked"|"limit_day"|"limit_groups"|"error", info, error }.
 */
export async function joinGroupLink(api, link) {
  let info = null;
  try {
    info = await api.getGroupInfoByLink(link);
  } catch {
    // Some valid links/communities fail ginfo lookup; still try joinGroup so Zalo returns the real result.
    info = null;
  }
  if (info) {
    let locked = chatLocked(info);
    if (locked === null && info?.groupId) {
      const full = await api.getGroupInfo(info.groupId).catch(() => null);
      locked = chatLocked(full?.gridInfoMap?.[info.groupId]);
    }
    if (locked) return { status: "locked", info };
  }
  try {
    await api.joinGroup(link);
  } catch (error) {
    const status = classifyJoinError(error);
    if (status === "limit_day") pausedUntil.set(api.getBotId(), nextVietnamMidnight());
    if (status === "limit_groups") pausedUntil.set(api.getBotId(), Date.now() + 5 * 3_600_000);
    if (status === "member" && info?.groupId) await muteGroup(api, info.groupId);
    return { status, info, error };
  }
  if (!info) {
    info = await api.getGroupInfoByLink(link).catch(() => null);
  }
  if (info?.groupId) {
    await muteGroup(api, info.groupId);
    // Zalo may not send the bot its own join event, so the PR list is updated here too.
    await addGroupToPr(api, info.groupId).catch((error) => console.warn(`[PR] Không thêm được nhóm ${info.groupId}: ${error.message}`));
  }
  return { status: "joined", info };
}

// The full bot muted every joined group so its notifications do not flood the account.
async function muteGroup(api, groupId) {
  // Positional form: (threadId, duration -1 = forever, action 1 = mute, type 2 = group).
  await api.setMute(groupId, -1, 1, 2).catch(() => {});
}

function enqueue(botId, task) {
  const next = (queues.get(botId) || Promise.resolve()).then(task, task);
  queues.set(botId, next.catch(() => {}));
  return next;
}

/** Called for every group message: joins any Zalo group links in it when auto-join is on there. */
export async function autoJoinFromMessage(api, message) {
  if (message.isSelf || message.type !== MessageType.GroupMessage) return;
  const links = extractGroupLinks(messageText(message));
  if (!links.length) return;
  const botId = api.getBotId();
  if ((pausedUntil.get(botId) || 0) > Date.now()) return;
  if (!isEnabledFor(await getAutoJoin(api), String(message.threadId))) return;
  for (const link of links) {
    const id = `${botId}:${link.toLowerCase()}`;
    if ((nextAttempt.get(id) || 0) > Date.now()) continue;
    nextAttempt.set(id, Date.now() + JOIN_COOLDOWN_MS);
    enqueue(botId, async () => {
      if ((pausedUntil.get(botId) || 0) > Date.now()) return;
      const result = await joinGroupLink(api, link);
      if (["error", "locked", "notfound"].includes(result.status)) nextAttempt.set(id, Date.now() + RETRY_DELAY_MS);
      if (result.status === "joined") {
        console.log(`[AutoJoin ${botId}] Đã vào nhóm ${result.info?.name || link}`);
        if (result.info?.groupId && (await getAutoJoin(api)).all) await setAutoJoin(api, { groups: { [String(result.info.groupId)]: true } });
      }
    });
  }
}
