import { getSetting, setSetting } from "../database/db.js";
import { logMessageToFile } from "../utils/io-json.js";
import { GroupEventType, MessageType } from "../api-zalo/index.js";
import { addGroupToPr } from "./pr.js";
import { getAutoJoin, setAutoJoin } from "./auto-join.js";
import { isAdmin } from "../database/admins.js";
import { getGroupSettings, getGroupInfo, groupAdmins, getUserInfoData } from "./group-settings.js";
import { isBotDisplayName } from "./anti.js";
import { sendMessageResultRequest, sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import {
  createWelcomeImage, createGoodbyeImage, createKickImage, createBlockImage, createUpdateMemberGroupImage, clearImagePath,
} from "../utils/event-image.js";

const MAX_JOIN_COUNT = 5;
const JOIN_WINDOW_MS = 5 * 60_000;
const BLOCK_MS = 24 * 3_600_000;
const DM_TTL = 0;
const joins = new Map(); // `${groupId}_${memberId}` -> { times: [], blockedUntil }
setInterval(() => {
  const now = Date.now();
  for (const [id, entry] of joins) {
    if (entry.blockedUntil <= now && entry.times.every((t) => now - t >= JOIN_WINDOW_MS)) joins.delete(id);
  }
}, JOIN_WINDOW_MS).unref();

export const DEFAULT_WELCOME_PM = { message: "Chào bạn, cảm ơn đã tham gia nhóm {groupName}!", card: null, groups: {} };
const key = (api) => `welcomepm:${api.getBotId()}`;

export async function getWelcomePm(api) {
  return { ...DEFAULT_WELCOME_PM, ...(await getSetting(key(api), {})) };
}

export async function saveWelcomePm(api, config) {
  await setSetting(key(api), config);
}

/** Someone joining and leaving the same group over and over gets no more DMs for a day. */
export function isJoinSpam(groupId, memberId, now = Date.now()) {
  const id = `${groupId}_${memberId}`;
  const entry = joins.get(id) || { times: [], blockedUntil: 0 };
  if (entry.blockedUntil > now) return true;
  entry.times = entry.times.filter((t) => now - t < JOIN_WINDOW_MS).concat(now);
  if (entry.times.length > MAX_JOIN_COUNT) entry.blockedUntil = now + BLOCK_MS;
  joins.set(id, entry);
  return entry.blockedUntil > now;
}

async function welcomeNewMembers(api, event) {
  const groupId = String(event.threadId);
  const config = await getWelcomePm(api);
  if (!config.groups[groupId]) return;
  const botId = String(api.getBotId());
  const text = config.message.replaceAll("{groupName}", event.data.groupName || "");
  const members = (event.data.updateMembers || []).filter((m) => String(m.id) !== botId);
  for (const [index, member] of members.entries()) {
    if (isJoinSpam(groupId, member.id)) continue;
    await new Promise((resolve) => setTimeout(resolve, index ? 200 : 0));
    try {
      await api.sendMessage({ msg: text, ttl: DM_TTL, linkOn: false }, String(member.id), MessageType.DirectMessage);
      if (config.card?.uid) {
        await api.sendBusinessCard(null, config.card.uid, config.card.text || "Danh Thiếp Liên Hệ", MessageType.DirectMessage, String(member.id), DM_TTL);
      }
    } catch (error) {
      // Zalo refuses DMs to people who block strangers (127) or are not friends (240).
      console.warn(`[Chào thành viên] Không nhắn được ${member.id}: ${error.message}`);
    }
  }
}

/** When the bot itself joins a group, add it to PR and auto-join if those are set to cover new groups. */
async function botJoined(api, event) {
  const groupId = String(event.threadId);
  await addGroupToPr(api, groupId);
  const autoJoin = await getAutoJoin(api);
  if (autoJoin.all && autoJoin.groups[groupId] === undefined) await setAutoJoin(api, { groups: { [groupId]: true } });
}

export async function handleGroupEvent(api, event) {
  if (event.logText) {
    const group = await getGroupSettings(api, String(event.threadId)).catch(() => ({}));
    if (group.activeBot && !group.botOffGroup) {
      logMessageToFile(api.getBotId(), event.logText, "group");
    }
  }
  if (event.type === GroupEventType.JOIN) {
    const botId = String(api.getBotId());
    if ((event.data.updateMembers || []).some((m) => String(m.id) === botId)) await botJoined(api, event);
    await blockBotMembersOnJoin(api, event);
    await welcomeNewMembers(api, event);
  }
  await groupEventImages(api, event);
}

async function blockBotMembersOnJoin(api, event) {
  const groupId = String(event.threadId);
  const settings = await getGroupSettings(api, groupId).catch(() => ({}));
  if (!settings.antiBot) return;
  const botId = String(api.getBotId());
  const info = await getGroupInfo(api, groupId).catch(() => null);
  const admins = groupAdmins(info);
  if (!admins.includes(botId)) return;

  const blocked = [];
  for (const member of event.data.updateMembers || []) {
    const uid = String(member.id || "");
    if (!uid || uid === botId || admins.includes(uid) || (await isBotAdmin(api, uid))) continue;
    const name = String(member.dName || member.zaloName || "");
    if (!isBotDisplayName(name)) continue;
    try {
      await api.blockUsers(groupId, [uid]);
      blocked.push(name || uid);
    } catch {}
  }
  if (blocked.length) {
    await api.sendMessage(
      { msg: `🚫 AntiBot: Đã chặn ${blocked.join(", ")} khi vừa vào nhóm.`, ttl: 15000 },
      groupId,
      MessageType.GroupMessage
    ).catch(() => {});
  }
}

// ---------- event images and kick protection, ported from the old botzalo automations/events-group.js

const blockedMembers = new Map(); // uid -> time: a block also fires REMOVE_MEMBER, which must not get a kick image too
const kickHistory = new Map(); // actor uid -> kick times
const BLOCK_CHECK_TIMEOUT = 1200;
const TIME_COUNT_KICK = 15000;
const NUM_MEMBERS_KICK = 5;

async function isBotAdmin(api, uid) {
  if (String(uid) === String(api.botConfig?.ownerId || "")) return true;
  return Boolean(api.botConfig?.isMain && (await isAdmin(String(uid))));
}

async function sendEventImage(api, threadId, make) {
  let imagePath = null;
  try {
    imagePath = await make();
    if (imagePath) await sendMessageImageNotQuote(api, { message: "" }, String(threadId), imagePath, 86400000, true);
  } catch (error) {
    console.error(`[Sự kiện nhóm] Lỗi gửi ảnh ở ${threadId}:`, error.message);
  } finally {
    await clearImagePath(imagePath);
  }
}

async function groupEventImages(api, event) {
  const { type, threadId } = event;
  const members = event.data.updateMembers || [];
  const settings = await getGroupSettings(api, threadId);
  const botId = String(api.getBotId());
  const idAction = event.data.sourceId ? String(event.data.sourceId) : undefined;
  const groupName = event.data.groupName || "";
  const groupType = event.data.groupType;

  if (members.length > 1) {
    if (type !== GroupEventType.JOIN || !settings.welcomeGroup) return;
    const actor = idAction ? await getUserInfoData(api, idAction, { dName: event.data.sourceName }) : null;
    const actorName = actor?.name || event.data.sourceName || "Unknown";
    await Promise.allSettled(members.map(async (m) => {
      const user = await getUserInfoData(api, m.id, m);
      await sendEventImage(api, threadId, () => createWelcomeImage(user, groupName, groupType, actorName));
    }));
    return;
  }
  if (members.length !== 1) return;
  const member = members[0];
  const userId = String(member.id || member);
  const wanted = settings.welcomeGroup || settings.updateGroup || settings.byeGroup || type === GroupEventType.REMOVE_MEMBER;
  if (!wanted || idAction === undefined) return;
  const actor = await getUserInfoData(api, idAction, { dName: event.data.sourceName });
  const actorName = actor.name || event.data.sourceName || "Unknown";
  const user = () => getUserInfoData(api, userId, member);
  const memberIsBotAdmin = await isBotAdmin(api, userId);

  switch (type) {
    case GroupEventType.ADD_ADMIN:
    case GroupEventType.REMOVE_ADMIN:
      if (settings.updateGroup) {
        const mode = type === GroupEventType.ADD_ADMIN ? "add" : "remove";
        await sendEventImage(api, threadId, async () => createUpdateMemberGroupImage(await user(), groupName, groupType, actorName, mode));
      }
      break;
    case GroupEventType.JOIN:
      if (settings.welcomeGroup) await sendEventImage(api, threadId, async () => createWelcomeImage(await user(), groupName, groupType, actorName, memberIsBotAdmin));
      break;
    case GroupEventType.LEAVE:
      if (botId !== idAction && settings.byeGroup) await sendEventImage(api, threadId, async () => createGoodbyeImage(await user(), groupName, groupType, memberIsBotAdmin));
      break;
    case GroupEventType.REMOVE_MEMBER: {
      let removedAdmin = false;
      // Bot is the group owner (key gold): someone kicking many members fast loses their admin rights.
      if (botId === String(event.data.creatorId || "") && botId !== idAction) {
        const now = Date.now();
        // Per group: kicks in different groups are not one "kick all".
        const kickKey = `${threadId}:${idAction}`;
        const kicks = (kickHistory.get(kickKey) || []).filter((t) => now - t <= TIME_COUNT_KICK).concat(now);
        kickHistory.set(kickKey, kicks);
        if (kicks.length > NUM_MEMBERS_KICK) {
          await api.removeGroupAdmins(String(threadId), idAction).catch((e) => console.error("[Kick all]", e.message));
          await sendMessageResultRequest(api, MessageType.GroupMessage, String(threadId), `Phát hiện "${actorName}" kickall, gỡ bỏ quyền quản trị!`, false, 300000);
          removedAdmin = true;
        }
      }
      if (botId !== idAction && settings.enableKickImage && !blockedMembers.has(userId)) {
        await new Promise((r) => setTimeout(r, BLOCK_CHECK_TIMEOUT));
        if (!blockedMembers.has(userId)) {
          const u = await user();
          await sendEventImage(api, threadId, () => createKickImage(u, groupName, groupType, u.gender, actorName, memberIsBotAdmin));
        }
      }
      if (!removedAdmin) {
        // Only group admins can remove members; anyone else doing it is exploiting a bug.
        const admins = groupAdmins(await getGroupInfo(api, threadId, { fresh: true }));
        if (admins.length && !admins.includes(idAction) && admins.includes(botId)) {
          await api.blockUsers(String(threadId), [idAction]).catch((e) => console.error("[Bug kick]", e.message));
          await sendMessageResultRequest(api, MessageType.GroupMessage, String(threadId),
            `Phát hiện "${actorName}" không phải quản trị nhóm nhưng bug kick thành viên trong nhóm!!!\n\nĐã chặn người này khỏi nhóm!!!`, false, 0);
        }
      }
      break;
    }
    case GroupEventType.BLOCK_MEMBER:
      if (botId !== idAction) {
        blockedMembers.set(userId, Date.now());
        setTimeout(() => blockedMembers.delete(userId), 3000);
        if (settings.enableBlockImage) {
          const u = await user();
          await sendEventImage(api, threadId, () => createBlockImage(u, groupName, groupType, u.gender, actorName, memberIsBotAdmin));
        }
      }
      break;
    default:
  }
}
