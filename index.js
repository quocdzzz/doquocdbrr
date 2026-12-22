import fs from "node:fs/promises";
import path from "node:path";
import { readConfig, tempDir } from "./src/utils/io-json.js";
import { initDatabase, getSetting, setSetting } from "./src/database/db.js";
import { sendMessageResultRequest } from "./src/chat-style/chat-style.js";
import { startMainBot, startAllRentBots, preloadCommands, allApis } from "./src/services/bots.js";
import { startPrScheduler } from "./src/services/pr.js";
import { startAutoOutScheduler } from "./src/services/auto-out.js";
import { startAutoVideoScheduler } from "./src/services/auto-video.js";
import { startLoanReminderScheduler } from "./src/database/game.js";
import { startFbWatchScheduler } from "./src/services/fb-watch.js";
import { registerCleanup } from "./src/services/shutdown.js";
import { currentRamMB, platformLabel } from "./src/utils/system-info.js";

const config = readConfig();
if (!config.imei || !config.cookie || !config.userAgent) {
  console.error("Thiếu imei / cookie / userAgent trong config.json.");
  process.exit(1);
}
// Empty ownerId: the bot account itself is the owner (its id is read after login).
if (config.ownerId && !/^\d{5,30}$/.test(String(config.ownerId))) {
  console.error("ownerId trong config.json phải là uid Zalo (dãy số) hoặc để trống.");
  process.exit(1);
}

process.on("unhandledRejection", (reason) => console.error("unhandledRejection:", reason));
process.on("uncaughtException", (error) => console.error("uncaughtException:", error));

await initDatabase();
console.log("Đã kết nối MySQL.");
const mainApi = await startMainBot(config);
registerCleanup(() => {});
startPrScheduler(allApis);
startAutoOutScheduler(allApis);
startAutoVideoScheduler(allApis);
startLoanReminderScheduler(allApis);
startFbWatchScheduler(allApis);

// Clean stale temp files asynchronously after startup notice so restart latency stays minimal.
const cleanStaleTempFiles = () => {
  fs.readdir(tempDir)
    .then((entries) => Promise.all(entries.map((f) => fs.unlink(path.join(tempDir, f)).catch(() => {}))))
    .catch(() => {});
};

// Send text-only "System Online" notice immediately after main bot login (no image render/upload delay).
const sendRestartDoneNotice = async () => {
  const noticeFile = path.resolve("bin/restart-notice.json");
  let restartNotice = null;
  try {
    restartNotice = JSON.parse(await fs.readFile(noticeFile, "utf8"));
    await fs.unlink(noticeFile).catch(() => {});
  } catch {}
  if (!restartNotice) {
    const dbNotice = await getSetting("restartNotice", null).catch(() => null);
    if (dbNotice) {
      await setSetting("restartNotice", null).catch(() => {});
      restartNotice = dbNotice;
    }
  }
  if (!restartNotice?.threadId) return;
  const elapsedMs = Math.max(100, Date.now() - Number(restartNotice.at || Date.now()));
  if (elapsedMs >= 600_000) return;

  const elapsedSec = (elapsedMs / 1000).toFixed(1);
  const ramAfterMB = currentRamMB();
  const ramBeforeMB = Number(restartNotice.ramBeforeMB || 0);
  const commandCount = Number(restartNotice.commandCount || 0);
  const botCount = Math.max(1, allApis().length);
  const requestedBy = String(restartNotice.requestedBy || "Admin");
  const reason = String(restartNotice.reason || "");
  const prefix = config.prefix || "!";
  const platform = platformLabel();
  const headerMention = restartNotice.isGroup && restartNotice.uid && requestedBy ? `${requestedBy}\n` : "";
  const mentions = headerMention ? [{ pos: 0, uid: String(restartNotice.uid), len: requestedBy.length }] : undefined;
  const caption = [
    `${headerMention}Bot đã khởi động lại xong (${elapsedSec}s).`,
    `Đang chạy ${botCount} bot${commandCount ? `, ${commandCount} lệnh` : ""} (MySQL và Zalo đã kết nối).`,
    `RAM: ${ramBeforeMB > 0 ? `${ramBeforeMB} MB → ${ramAfterMB} MB` : `${ramAfterMB} MB`} | ${platform}`,
    ...(reason ? [`Lý do: ${reason}`] : []),
    `Prefix: ${prefix} (thử ${prefix}menu hoặc ${prefix}game)`,
  ].join("\n");

  await sendMessageResultRequest(
    mainApi,
    Number(restartNotice.type),
    restartNotice.threadId,
    caption,
    true,
    0,
    true,
    false,
    mentions || [],
  ).catch(() => {});
};

await sendRestartDoneNotice();
preloadCommands().catch((error) => console.error("[Commands]", error));
cleanStaleTempFiles();
await startAllRentBots();
