// Per-group switches (welcome, bye, antilink, antispam...) and Zalo profile/group lookups shared by
// group events and the anti filters.
import { getSetting, setSetting } from "../database/db.js";

const cache = new Map(); // botId -> { [groupId]: {...switches} }, loaded once per bot

async function all(api) {
  const botId = String(api.getBotId());
  if (!cache.has(botId)) cache.set(botId, await getSetting(`groups:${botId}`, {}));
  return cache.get(botId);
}

/** Switches of one group: welcomeGroup, byeGroup, updateGroup, enableKickImage, enableBlockImage, removeLinks, antiSpam, whiteLinks. */
export async function getGroupSettings(api, groupId) {
  return (await all(api))[String(groupId)] || {};
}

export async function updateGroupSettings(api, groupId, changes) {
  const botId = String(api.getBotId());
  const settings = await all(api);
  const id = String(groupId);
  const nextGroup = { ...settings[id], ...changes };
  const nextAll = { ...settings, [id]: nextGroup };
  await setSetting(`groups:${botId}`, nextAll);
  cache.set(botId, nextAll);
  return nextGroup;
}

/** Test helper: forget cached switches so they are read from the database again. */
export const resetGroupSettingsCache = () => cache.clear();

const groupInfos = new Map(); // groupId -> { at, info }
const GROUP_INFO_TTL = 60_000;

/** Group name, type, creatorId and adminIds, cached for a minute (every group message needs it when an anti is on). */
export async function getGroupInfo(api, groupId, { fresh = false } = {}) {
  const id = String(groupId);
  const hit = groupInfos.get(id);
  if (!fresh && hit && Date.now() - hit.at < GROUP_INFO_TTL) return hit.info;
  const result = await api.getGroupInfo(id).catch(() => null);
  const info = result?.gridInfoMap?.[id] || null;
  if (info) groupInfos.set(id, { at: Date.now(), info });
  if (groupInfos.size > 500) groupInfos.delete(groupInfos.keys().next().value);
  // A "fresh" caller decides on who is admin right now: an old copy could make it block a new admin.
  return info || (fresh ? null : hit?.info) || null;
}

export function groupAdmins(info) {
  return [...(info?.adminIds || []), info?.creatorId].filter(Boolean).map(String);
}

/** Profile used by the event images: { uid, name, avatar, cover, gender }. Never throws. */
export async function getUserInfoData(api, uid, fallback = {}) {
  try {
    const res = await api.getUserInfo(String(uid));
    const p = res?.changed_profiles?.[uid] || res?.changed_profiles?.[`${uid}_0`] || res?.unchanged_profiles?.[uid] || Object.values(res?.changed_profiles || {})[0];
    if (p) return { uid: String(uid), name: p.zaloName || p.displayName || String(uid), avatar: p.avatar || "", cover: p.cover || "", gender: p.gender };
  } catch {}
  return { uid: String(uid), name: fallback.dName || fallback.zaloName || fallback.name || String(uid), avatar: fallback.avatar || "", cover: "", gender: undefined };
}
