import { getSetting, setSetting } from "../database/db.js";
import { chatLocked } from "./auto-join.js";

const DAY_MS = 86_400_000;
const DEFAULT_DAYS = 7;
const CHECK_INTERVAL_MS = 60 * 60_000; // Check each enabled bot at most once per hour
const POLL_MS = 5 * 60_000;
const BATCH_SIZE = 50;

const lastRunAt = new Map();
const running = new Set();
const writeQueues = new Map();

const key = (api) => `autoout:${api.getBotId()}`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Returns { enabled, days, lockedSince: { [groupId]: ms }, lastCheckAt, lastOutCount }. */
export async function getAutoOut(api) {
  const saved = await getSetting(key(api), {});
  return {
    enabled: false,
    days: DEFAULT_DAYS,
    lockedSince: {},
    lastCheckAt: 0,
    lastOutCount: 0,
    ...saved,
    lockedSince: { ...(saved?.lockedSince || {}) },
  };
}

export function setAutoOut(api, change) {
  const botId = String(api?.getBotId?.() || "default");
  const nextWrite = (writeQueues.get(botId) || Promise.resolve()).then(async () => {
    const current = await getAutoOut(api);
    const next = {
      ...current,
      ...change,
      lockedSince: change.lockedSince !== undefined ? { ...change.lockedSince } : { ...current.lockedSince },
    };
    await setSetting(key(api), next);
    return next;
  });
  writeQueues.set(botId, nextWrite.catch(() => {}));
  return nextWrite;
}

/**
 * Scans all groups of a bot, tracks when each locked group was first seen locked,
 * and leaves groups that stayed chat-locked for >= config.days.
 */
export async function scanAndLeaveLockedGroups(api, { now = Date.now(), leave = true } = {}) {
  const botId = String(api?.getBotId?.() || "");
  if (!botId) throw new Error("Thiếu botId");
  if (running.has(botId)) return { busy: true, total: 0, locked: [], left: [] };
  running.add(botId);

  try {
    const config = await getAutoOut(api);
    const days = Math.max(1, Number(config.days) || DEFAULT_DAYS);
    const thresholdMs = days * DAY_MS;

    const allGroups = await api.getAllGroups();
    const ids = Object.keys(allGroups?.gridVerMap || {});
    if (!ids.length) {
      await setAutoOut(api, { lastCheckAt: now, lastOutCount: 0 });
      return { busy: false, total: 0, locked: [], left: [], days };
    }

    const idSet = new Set(ids);
    const lockedSince = {};
    for (const [gid, ts] of Object.entries(config.lockedSince || {})) {
      if (idSet.has(gid) && Number.isFinite(Number(ts))) lockedSince[gid] = Number(ts);
    }

    const locked = [];
    const left = [];

    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const batch = ids.slice(i, i + BATCH_SIZE);
      const info = await api.getGroupInfo(batch).catch(() => null);
      const map = info?.gridInfoMap || {};
      for (const gid of batch) {
        const group = map[gid];
        if (!group) continue;
        const isLocked = chatLocked(group);
        if (isLocked === true) {
          const since = lockedSince[gid] || now;
          lockedSince[gid] = since;
          const elapsedMs = Math.max(0, now - since);
          const item = { id: gid, name: group.name || gid, since, elapsedMs };
          if (leave && elapsedMs >= thresholdMs) {
            try {
              await api.leaveGroup(gid, true);
              delete lockedSince[gid];
              left.push(item);
              await sleep(150);
            } catch (error) {
              console.warn(`[AutoOut ${botId}] Rời nhóm ${gid} lỗi: ${error.message}`);
              locked.push(item);
            }
          } else {
            locked.push(item);
          }
        } else if (isLocked === false) {
          delete lockedSince[gid];
        }
      }
      if (i + BATCH_SIZE < ids.length) await sleep(150);
    }

    await setAutoOut(api, { lockedSince, lastCheckAt: now, lastOutCount: left.length });
    return { busy: false, total: ids.length, locked, left, days };
  } finally {
    running.delete(botId);
  }
}

/** Periodically checks enabled bots and leaves groups chat-locked longer than the configured days. */
export function startAutoOutScheduler(getApis) {
  const tick = async () => {
    const now = Date.now();
    for (const api of getApis()) {
      const botId = String(api?.getBotId?.() || "");
      if (!botId) continue;
      if (now - (lastRunAt.get(botId) || 0) < CHECK_INTERVAL_MS) continue;
      lastRunAt.set(botId, now);
      try {
        const config = await getAutoOut(api);
        if (!config.enabled) continue;
        const res = await scanAndLeaveLockedGroups(api, { now, leave: true });
        if (res.left.length) {
          console.log(`[AutoOut ${botId}] Đã tự động rời ${res.left.length} nhóm khóa chat quá ${res.days} ngày.`);
        }
      } catch (error) {
        console.warn(`[AutoOut ${botId}] Lỗi quét nhóm khóa chat: ${error.message}`);
      }
    }
  };
  setTimeout(() => tick(), 60_000).unref();
  setInterval(() => tick(), POLL_MS).unref();
}
