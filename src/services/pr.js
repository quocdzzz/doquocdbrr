import { getSetting, setSetting } from "../database/db.js";
import { MessageType } from "../api-zalo/index.js";

const DAY_MIN = 1440;
const lastSent = new Map(); // botId -> "YYYY-MM-DD HH:mm" already handled

// autoAdd on by default: every group the bot joins goes on the PR list (turn off with "!prs auto off").
// whitelist: groups that never get the PR, even when on the groups list ("!prs whitelist", "!lgr add <số>").
export const DEFAULT_PR = { active: false, autoAdd: true, content: "", times: [], every: 0, images: [], videos: [], card: null, groups: [], whitelist: [] };
const key = (api) => `pr:${api.getBotId()}`;

export async function getPr(api) {
  return { ...DEFAULT_PR, ...(await getSetting(key(api), {})) };
}

export async function savePr(api, config) {
  await setSetting(key(api), config);
}

/** A group the bot just joined (link, !join or added by someone): put it on the PR list if autoAdd is on. */
export async function addGroupToPr(api, groupId) {
  const pr = await getPr(api);
  if (!groupId || !pr.autoAdd || pr.groups.includes(String(groupId)) || pr.whitelist.includes(String(groupId))) return;
  await savePr(api, { ...pr, groups: [...pr.groups, String(groupId)] });
  console.log(`[PR ${api.getBotId()}] Đã thêm nhóm mới ${groupId} vào danh sách PR.`);
}

/** Adds (on) or removes group IDs from the PR whitelist; returns the reply text. */
export async function setWhitelist(api, ids, on) {
  const pr = await getPr(api);
  const before = pr.whitelist.length;
  pr.whitelist = on ? [...new Set([...pr.whitelist, ...ids])] : pr.whitelist.filter((id) => !ids.includes(id));
  await savePr(api, pr);
  const changed = Math.abs(pr.whitelist.length - before);
  return `Đã ${on ? "thêm" : "xoá"} ${changed} nhóm ${on ? "vào" : "khỏi"} danh sách trắng PR. Đang có ${pr.whitelist.length} nhóm không nhận quảng cáo.`;
}

/** Current Vietnam time as { stamp: "YYYY-MM-DD HH:mm", hhmm: "HH:mm", minute: minute of the day }. */
export function vietnamClock(now = Date.now()) {
  const d = new Date(now + 7 * 3_600_000);
  const hhmm = d.toISOString().slice(11, 16);
  return { stamp: d.toISOString().slice(0, 16).replace("T", " "), hhmm, minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** Minutes until the next scheduled send, so each PR message disappears when the next one arrives. */
export function minutesToNext(config, minute) {
  if (config.every) return config.every;
  const slots = config.times.map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));
  const ahead = slots.map((slot) => (slot - minute + DAY_MIN) % DAY_MIN || DAY_MIN);
  return ahead.length ? Math.min(...ahead) : DAY_MIN;
}

export function isDue(config, clock) {
  if (!config.active || !config.groups.length) return false;
  if (!config.content && !config.images.length && !config.videos.length && !config.card) return false;
  return config.times.includes(clock.hhmm) || (config.every > 0 && clock.minute % config.every === 0);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function sendPrTo(api, config, groupId, ttl) {
  const target = { type: MessageType.GroupMessage, threadId: groupId };
  const images = config.images;
  if (images.length === 1) {
    await api.sendImage(images[0], target, config.content, ttl);
  } else if (images.length > 1) {
    const layoutId = Date.now();
    for (let i = 0; i < images.length; i++) {
      await api.sendImage(images[i], target, null, ttl, {
        groupLayoutId: layoutId, totalItemInGroup: images.length, isGroupLayout: images.length > 2 ? 1 : 0, idInGroup: i + 1,
      });
    }
    if (config.content) await api.sendMessage({ msg: config.content, ttl, linkOn: false }, groupId, MessageType.GroupMessage);
  } else if (config.content && !config.videos.length) {
    await api.sendMessage({ msg: config.content, ttl, linkOn: false }, groupId, MessageType.GroupMessage);
  }
  for (const [i, videoUrl] of config.videos.entries()) {
    const text = i === 0 && !images.length ? config.content : "";
    await api.sendVideo({ videoUrl, threadId: groupId, threadType: MessageType.GroupMessage, message: { text }, ttl });
  }
  if (config.card?.uid) {
    await api.sendBusinessCard(null, config.card.uid, config.card.text || "Danh Thiếp Liên Hệ", MessageType.GroupMessage, groupId, ttl);
  }
}

/** Sends the PR to every selected group, 200 ms apart. Returns how many groups got it. */
export async function sendPr(api, config, ttl) {
  let sent = 0;
  const skip = new Set(config.whitelist || []);
  for (const groupId of config.groups.filter((id) => !skip.has(id))) {
    try {
      await sendPrTo(api, config, groupId, ttl);
      sent++;
    } catch (error) {
      console.warn(`[PR ${api.getBotId()}] Gửi nhóm ${groupId} lỗi: ${error.message}`);
    }
    await sleep(200);
  }
  return sent;
}

/** Checks every running bot once a minute and sends its PR when a time slot is due. */
export function startPrScheduler(getApis) {
  const tick = async () => {
    const clock = vietnamClock();
    for (const api of getApis()) {
      const botId = api.getBotId();
      if (lastSent.get(botId) === clock.stamp) continue;
      lastSent.set(botId, clock.stamp);
      try {
        const config = await getPr(api);
        if (isDue(config, clock)) await sendPr(api, config, minutesToNext(config, clock.minute) * 60_000);
      } catch (error) {
        console.error(`[PR ${botId}]`, error);
      }
    }
  };
  // Polling every 20 s keeps each minute covered even if a tick runs late; lastSent stops repeats.
  setInterval(() => tick(), 20_000).unref();
}
