// Command reactions like the old botzalo: OK when a command is taken, a CLOCK countdown while on cooldown.
const target = (message) => ({ type: message.type, threadId: message.threadId, data: { ...message.data } });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Thả 👌 lên tin lệnh. Never throws, waits at most 1.5 s so the command is not held up. */
export async function reactOk(api, message) {
  if (!api.addReaction) return;
  await Promise.race([api.addReaction("OK", target(message)).catch(() => {}), sleep(1500)]);
}

const clocks = new Map(); // "uid:command" -> running countdown; a newer message replaces the older one

/**
 * Shows a CLOCK reaction whose count is the seconds left (Zalo shows repeated targets as a count),
 * ticking every second, then runs `after` (the command). A newer message for the same key cancels this one.
 */
export function startClock(api, message, key, seconds, after) {
  if (!api.addReaction || !message.data?.msgId) return;
  clocks.get(key)?.stop();
  const deadline = Date.now() + seconds * 1000;
  const entry = { stopped: false, stop() { this.stopped = true; } };
  clocks.set(key, entry);
  (async () => {
    const t = target(message);
    try {
      while (!entry.stopped && Date.now() < deadline) {
        const left = Math.max(1, Math.min(60, Math.ceil((deadline - Date.now()) / 1000)));
        const shown = Array(left).fill(t);
        await api.addReaction("CLOCK", shown).catch(() => {});
        await sleep(Math.max(0, deadline - (left - 1) * 1000 - Date.now()));
        await api.addReaction("UNDO", shown).catch(() => {});
      }
    } finally {
      if (clocks.get(key) === entry) clocks.delete(key);
    }
    if (!entry.stopped) await after();
  })().catch((error) => console.error("[Cooldown]", error));
}
