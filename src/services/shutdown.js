// Clean stop: stop taking messages, let active work finish quickly, close servers & MySQL, then exit.
import { db } from "../database/db.js";

let inFlight = 0;
let stopping = false;
const servers = [];
const cleanups = [];
/** HTTP servers to close first if registered. */
export const registerServer = (server) => servers.push(server);
/** Background workers/tunnels to stop cleanly before exit. */
export const registerCleanup = (fn) => cleanups.push(fn);
export const isStopping = () => stopping;

/** Wraps one message's handling so shutdown waits for it. */
export async function track(work) {
  inFlight++;
  try {
    return await work();
  } finally {
    inFlight--;
  }
}

export async function shutdown(code = 0, maxWaitMs = 1500) {
  if (stopping) return;
  stopping = true;
  const deadline = Date.now() + maxWaitMs;

  if (servers.length) {
    const closing = servers.map((s) => new Promise((r) => {
      const forceTimer = setTimeout(() => { s.closeAllConnections?.(); r(); }, 200);
      s.close(() => { clearTimeout(forceTimer); r(); });
      s.closeIdleConnections?.();
    }));
    await Promise.race([Promise.all(closing), new Promise((r) => setTimeout(r, 300))]);
  }

  // Give active message handlers a short window to finish cleanly without stalling restarts.
  while (inFlight > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
  if (inFlight > 0) console.warn(`[Tắt bot] Còn ${inFlight} tin đang xử lý, tắt sau ${maxWaitMs / 1000}s chờ.`);
  for (const fn of cleanups) {
    try { await fn(); } catch {}
  }
  try {
    await Promise.race([Promise.resolve().then(() => db().end()), new Promise((r) => setTimeout(r, 150))]);
  } catch {}
  console.log("[Tắt bot] Đã lưu dữ liệu, thoát.");
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
