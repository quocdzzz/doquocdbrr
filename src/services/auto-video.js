import { getSetting, setSetting } from "../database/db.js";
import { MessageType } from "../api-zalo/index.js";
import { searchAndResolveTikTokVideo, sendTikTokVideoToZalo } from "../commands/media.js";

const DEFAULT_CFG = {
  groups: {},
  intervalMin: 60,
  intervalMax: 120,
  nextSendAt: {},
  lastGoodnight: {},
};

const key = (api) => `autovideo:${api.getBotId()}`;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const MORNING_WISHES = [
  "Chúc cả nhà buổi sáng tốt lành! ☀️",
  "Buổi sáng vui vẻ, tràn đầy năng lượng nhé mọi người! 🌸",
  "Chào buổi sáng! Chúc mọi người một ngày thật suôn sẻ và nhiều niềm vui ✨",
  "Sáng tốt lành nhé cả nhà, bắt đầu ngày mới thật chill nào! 🌤️",
];

const NOON_WISHES = [
  "Buổi trưa vui vẻ, nhớ ăn uống đầy đủ và nghỉ ngơi nhé cả nhà! 🍱",
  "Chúc mọi người buổi trưa mát mẻ, nạp lại năng lượng cho buổi chiều! 🌤️",
  "Trưa rồi, ăn ngon miệng và thư giãn chút nha mọi người! 🥤",
];

const AFTERNOON_WISHES = [
  "Chúc cả nhà buổi chiều vui vẻ, làm việc thật nhẹ nhàng nhé! ✨",
  "Buổi chiều mát mẻ và nhiều năng lượng nha mọi người! 🌤️",
  "Chiều chill nhẹ cùng chút video thư giãn nhé cả nhà! 🎶",
];

const EVENING_WISHES = [
  "Chúc cả nhà buổi tối vui vẻ, thư giãn thật thoải mái nhé! 🌙",
  "Buổi tối an lành, nghe chút nhạc chill cho đỡ mệt nha mọi người! ✨",
  "Tối vui vẻ nhé cả nhà, gác lại âu lo nào! 🌆",
];

const GOODNIGHT_WISHES = [
  "Khuya rồi, chúc cả nhà ngủ ngon, ngủ ngoan và mơ đẹp nhé! 🌙💤",
  "23h rồi, chúc mọi người ngủ thật ngon, mai mình lại đồng hành tiếp nhé! ✨😴",
  "Chúc cả nhà đêm nay ngủ thật ngon giấc, mơ những giấc mơ đẹp nha! 💤🌟",
];

const VIDEO_KEYWORDS = [
  "nhạc chill việt nam",
  "lofi chill tiếng việt",
  "nhạc chill hoàng hôn đà lạt",
  "video chill cảnh đẹp việt nam",
  "gái xinh nhảy trend",
  "gái xinh nhảy tiktok",
  "gái xinh nhảy dễ thương",
  "gái xinh nhảy nhạc chill",
];

/** Returns Vietnam (UTC+7) date and hour/minute. */
export function vietnamTime(now = Date.now()) {
  const d = new Date(now + 7 * 3_600_000);
  return {
    date: d.toISOString().slice(0, 10),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

/** Returns a random greeting matching the Vietnam hour, or null during 00:00–05:59. */
export function greetingForHour(hour) {
  if (hour >= 6 && hour < 11) return pick(MORNING_WISHES);
  if (hour >= 11 && hour < 14) return pick(NOON_WISHES);
  if (hour >= 14 && hour < 18) return pick(AFTERNOON_WISHES);
  if (hour >= 18 && hour < 23) return pick(EVENING_WISHES);
  if (hour === 23) return pick(GOODNIGHT_WISHES);
  return null;
}

export function randomIntervalMs(minMin = 60, maxMin = 120) {
  const lo = Math.max(10, Number(minMin) || 60);
  const hi = Math.max(lo, Number(maxMin) || 120);
  const mins = lo + Math.floor(Math.random() * (hi - lo + 1));
  return mins * 60_000;
}

export async function getAutoVideo(api) {
  const raw = await getSetting(key(api), {});
  return {
    ...DEFAULT_CFG,
    ...raw,
    groups: { ...(raw?.groups || {}) },
    nextSendAt: { ...(raw?.nextSendAt || {}) },
    lastGoodnight: { ...(raw?.lastGoodnight || {}) },
  };
}

export async function saveAutoVideo(api, config) {
  await setSetting(key(api), config);
}

/** Sends one random chill / girl-dance video with the time-of-day greeting to a group. */
export async function sendAutoVideoToGroup(api, groupId, now = Date.now(), deps = {}) {
  const { hour } = vietnamTime(now);
  const greeting = greetingForHour(hour) || pick(EVENING_WISHES);
  const findVideo = deps.findVideo || ((kw) => searchAndResolveTikTokVideo(kw, groupId, api));
  const sendVideo = deps.sendVideo || ((video, caption) =>
    sendTikTokVideoToZalo({ api, message: { threadId: groupId, type: MessageType.GroupMessage } }, video, caption));

  const tried = new Set();
  for (let i = 0; i < 3; i++) {
    const candidates = VIDEO_KEYWORDS.filter((k) => !tried.has(k));
    const kw = pick(candidates.length ? candidates : VIDEO_KEYWORDS);
    tried.add(kw);
    const video = await findVideo(kw).catch(() => null);
    if (video?.playUrl) {
      await sendVideo(video, greeting);
      return true;
    }
  }
  return false;
}

/** Runs one scheduler tick for a single bot at `now` (Vietnam UTC+7). */
export async function tickAutoVideoForBot(api, now = Date.now(), deps = {}) {
  const cfg = await getAutoVideo(api);
  const enabledGroups = Object.keys(cfg.groups).filter((id) => cfg.groups[id]);
  if (!enabledGroups.length) return { sentVideos: 0, sentGoodnights: 0 };

  const { date, hour } = vietnamTime(now);
  let dirty = false;
  let sentVideos = 0;
  let sentGoodnights = 0;

  if (hour === 23) {
    const sendText = deps.sendText || ((gid, msg) => api.sendMessage({ msg, ttl: 0, linkOn: false }, gid, MessageType.GroupMessage));
    for (const gid of enabledGroups) {
      if (cfg.lastGoodnight[gid] === date) continue;
      try {
        await sendText(gid, greetingForHour(23));
        cfg.lastGoodnight[gid] = date;
        cfg.nextSendAt[gid] = 0;
        dirty = true;
        sentGoodnights++;
      } catch (err) {
        console.warn(`[AutoVideo ${api.getBotId()}] Lỗi chúc ngủ ngon nhóm ${gid}: ${err.message}`);
      }
    }
    if (dirty) await saveAutoVideo(api, cfg);
    return { sentVideos, sentGoodnights };
  }

  // Quiet hours: 00:00–05:59 Vietnam time (resumes at 06:00).
  if (hour < 6) return { sentVideos: 0, sentGoodnights: 0 };

  for (const gid of enabledGroups) {
    const dueAt = Number(cfg.nextSendAt[gid] || 0);
    if (dueAt && now < dueAt) continue;
    try {
      const ok = await sendAutoVideoToGroup(api, gid, now, deps);
      if (ok) sentVideos++;
    } catch (err) {
      console.warn(`[AutoVideo ${api.getBotId()}] Lỗi gửi video nhóm ${gid}: ${err.message}`);
    }
    cfg.nextSendAt[gid] = now + randomIntervalMs(cfg.intervalMin, cfg.intervalMax);
    dirty = true;
  }

  if (dirty) await saveAutoVideo(api, cfg);
  return { sentVideos, sentGoodnights };
}

/** Checks every running bot once a minute for due AutoVideo / 23:00 goodnight greetings. */
export function startAutoVideoScheduler(getApis) {
  const running = new Set();
  const tick = async () => {
    for (const api of getApis()) {
      const botId = String(api?.getBotId?.() || "");
      if (!botId || running.has(botId)) continue;
      running.add(botId);
      tickAutoVideoForBot(api)
        .catch((err) => console.error(`[AutoVideo ${botId}]`, err))
        .finally(() => running.delete(botId));
    }
  };
  setInterval(tick, 60_000).unref();
}
