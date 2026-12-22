import { MessageType } from "../api-zalo/index.js";
import {
  sendMessageComplete,
  sendMessageInsufficientAuthority,
  sendMessageResultRequest,
  sendMessageStatePrivate,
  sendMessageWarning,
} from "../chat-style/chat-style.js";
import { deepParseJSON, removeMention } from "../utils/format-util.js";
import { handleGetCookieImeiByQR } from "./get-info-login.js";
import { store } from "./store.js";
import {
  BOT_START_CONCURRENCY,
  BOT_START_STAGGER_MS,
  PERMANENT_TIME,
  TIME_TO_LIVE,
  cleanupBotRuntime,
  createBot,
  deleteApiManager,
  formatSeconds,
  getAllApiManagers,
  getApiManagerWithOwner,
  getCommandConfig,
  getGlobalPrefix,
  getManagerCommandConfig,
  isAdmin,
  managerDataCache,
  notifyResetCompleteInGroup,
  parseTime,
  writeCommandConfig,
  writeConfig,
} from "./runtime.js";

export { store };

const botStartOperations = new Map();
const botRestartOperations = new Map();
let maintenanceInitialized = false;

function getMainBotApi(fallback) {
  const mainMgr = getAllApiManagers().find((m) => m.isMainBot);
  return mainMgr?.apiZalo || fallback;
}

function withTimeout(promise, ms, msg) {
  let timer;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(msg || `Timeout after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatDurationDisplay(ms) {
  if (ms === PERMANENT_TIME) return "vô thời hạn";
  return formatSeconds(Math.floor(Math.max(0, Number(ms) || 0) / 1000));
}

function normalizeStartError(error) {
  const msg = String(error?.message || error || "");
  if (error?.code === "LOGIN_REJECTED" || msg.includes("zpw_enk")) {
    return new Error(
      "Phiên đăng nhập Zalo đã hết hạn hoặc cookie không hợp lệ. Hãy cập nhật lại bằng lệnh mybot qrlogin."
    );
  }
  return error instanceof Error ? error : new Error(msg);
}

// ============================================================================
// PHẦN C. Vòng đời bot con
// ============================================================================

export async function startBotChildren(api, ownerId) {
  const id = String(ownerId);
  if (botStartOperations.has(id)) {
    return botStartOperations.get(id);
  }

  const run = (async () => {
    const dataOfBot = store.get(id);
    if (!dataOfBot) throw new Error("Bot không tồn tại");

    try {
      const apiBot = await createBot(dataOfBot);
      dataOfBot.status = "active";
      dataOfBot.idBot = String(apiBot.getBotId());
      dataOfBot.nameBot = apiBot.accountInfo?.name || dataOfBot.nameBot || "";
      dataOfBot.avatar = apiBot.accountInfo?.avatar || dataOfBot.avatar || "";

      // C1.3: UID Bot Leader nhìn từ bot con
      try {
        const leaderPhone = api?.getPhoneNumber?.();
        if (leaderPhone) {
          const foundLeader = await withTimeout(
            apiBot.findUserByPhone(leaderPhone),
            15_000,
            "Hết thời gian lấy UID Bot Leader"
          );
          if (foundLeader?.uid) {
            dataOfBot.idBotMainWithBot = String(foundLeader.uid);
            if (apiBot.apiManager) apiBot.apiManager.idBotMainWithBot = String(foundLeader.uid);
          }
        }
      } catch (err) {
        console.warn(`[MyBot] Không lấy được idBotMainWithBot cho ${id}:`, err.message);
      }

      // C1.4: Ghi numberPhone
      dataOfBot.numberPhone = apiBot.getPhoneNumber?.() || dataOfBot.numberPhone || "";

      // C1.5: UID bot con nhìn từ Bot Leader
      if (dataOfBot.idBotWithBotMain) {
        if (apiBot.apiManager) apiBot.apiManager.idBotWithBotMain = dataOfBot.idBotWithBotMain;
      } else if (dataOfBot.numberPhone) {
        try {
          const mainApi = getMainBotApi(api);
          const foundChild = await withTimeout(
            mainApi.findUserByPhone(dataOfBot.numberPhone),
            15_000,
            "Hết thời gian lấy UID bot con"
          );
          if (!foundChild?.uid) throw new Error("Không tìm thấy uid bot con theo số điện thoại");
          dataOfBot.idBotWithBotMain = String(foundChild.uid);
          if (apiBot.apiManager) apiBot.apiManager.idBotWithBotMain = String(foundChild.uid);
        } catch (err) {
          console.warn(`[MyBot] Không lấy được idBotWithBotMain cho ${id}:`, err.message);
        }
      }

      store.markDirty();
      store.saveOrThrow();
      return { dataOfBot, apiBot };
    } catch (error) {
      await shutdownBotByOwnerId(id).catch(() => {});
      const normalized = normalizeStartError(error);
      console.error(`[MyBot] Lỗi khởi chạy bot ${id}:`, normalized.message);
      throw normalized;
    }
  })();

  botStartOperations.set(id, run);
  try {
    return await run;
  } finally {
    botStartOperations.delete(id);
  }
}

export async function shutdownBotByOwnerId(ownerId) {
  const id = String(ownerId);
  const apiManager = getApiManagerWithOwner(id);
  let stoppedRunning = false;

  if (apiManager) {
    try {
      managerDataCache.save(apiManager.id);
    } catch (err) {
      console.error(`[MyBot] Lỗi lưu managerDataCache cho ${id}:`, err.message);
    }
    const errors = await cleanupBotRuntime(apiManager.apiZalo);
    for (const err of errors) {
      console.error(`[MyBot] Lỗi cleanupBotRuntime (${id}):`, err?.message || err);
    }
    deleteApiManager(apiManager.id);
    stoppedRunning = true;
  }

  const record = store.get(id);
  if (record) {
    record.status = "inactive";
    store.markDirty();
    store.saveOrThrow();
  }

  return stoppedRunning;
}

export async function restartBotByOwnerId(api, ownerId, delayMs = 200) {
  const id = String(ownerId);
  if (botRestartOperations.has(id)) {
    const err = new Error("Bot đang được khởi động lại, vui lòng chờ hoàn tất.");
    err.code = "BOT_RESTART_IN_PROGRESS";
    throw err;
  }

  const run = (async () => {
    const record = store.get(id);
    if (!record) throw new Error("Bot không tồn tại");
    if (!getApiManagerWithOwner(id)) throw new Error("Bot chưa được khởi chạy");

    await shutdownBotByOwnerId(id);
    if (delayMs > 0) await sleep(delayMs);
    return startBotChildren(api, id);
  })();

  botRestartOperations.set(id, run);
  try {
    return await run;
  } finally {
    botRestartOperations.delete(id);
  }
}

export async function removeBotPermanently(ownerId) {
  const id = String(ownerId);
  const running = getApiManagerWithOwner(id);
  const record = store.get(id);
  const botName = running?.apiZalo?.accountInfo?.name || record?.nameBot || "Chưa xác định";

  await shutdownBotByOwnerId(id).catch(() => {});
  store.delete(id);
  if (!store.saveIfDirty()) {
    throw new Error("Không thể xóa Bot vì không lưu được manager-bots.json");
  }
  return { botName };
}

export async function activeBotChildren(api) {
  const all = store.getAll();
  const entries = Object.entries(all);
  const stats = {
    totalBot: entries.length,
    totalBotActive: 0,
    totalBotInactive: 0,
    totalBotRunError: 0,
    totalBotPending: 0,
    totalBotReject: 0,
    totalBotExpired: 0,
  };

  const toStart = [];
  for (const [ownerId, rec] of entries) {
    if (!rec) continue;
    const hasValidTime = rec.timeRemaining === PERMANENT_TIME || Number(rec.timeRemaining) > 0;
    if (rec.status === "active" && hasValidTime) {
      if (getApiManagerWithOwner(ownerId)) {
        stats.totalBotActive++;
      } else {
        toStart.push(ownerId);
      }
    } else if (rec.status === "active" && !hasValidTime) {
      stats.totalBotExpired++;
    } else if (rec.status === "inactive") {
      stats.totalBotInactive++;
    } else if (rec.status === "pending") {
      stats.totalBotPending++;
    } else if (rec.status === "reject") {
      stats.totalBotReject++;
    }
  }

  if (toStart.length > 0) {
    const concurrency = Math.min(BOT_START_CONCURRENCY, toStart.length);
    let nextIdx = 0;

    const worker = async () => {
      for (;;) {
        const i = nextIdx++;
        if (i >= toStart.length) return;
        const ownerId = toStart[i];
        if (i > 0) {
          await sleep(Math.min(i, concurrency - 1) * BOT_START_STAGGER_MS);
        }
        try {
          await startBotChildren(api, ownerId);
          stats.totalBotActive++;
        } catch (err) {
          await shutdownBotByOwnerId(ownerId).catch(() => {});
          await sendMessageStatePrivate(
            api,
            ownerId,
            "Có lỗi xảy ra khi khởi động lại bot: " + (err?.message || err),
            true,
            TIME_TO_LIVE
          ).catch(() => {});
          stats.totalBotRunError++;
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  }

  const dashboard = [
    "Tình trạng hệ thống bot con sau khi khởi động:",
    `- Tổng số bot: ${stats.totalBot}`,
    `- Chạy thành công: ${stats.totalBotActive}`,
    `- Khởi động lỗi: ${stats.totalBotRunError}`,
    `- Chờ duyệt: ${stats.totalBotPending}`,
    `- Từ chối: ${stats.totalBotReject}`,
    `- Hết hạn: ${stats.totalBotExpired}`,
    `- Đang tắt: ${stats.totalBotInactive}`,
  ].join("\n");

  await notifyResetCompleteInGroup(api, dashboard);
  return stats;
}

export function initializeBotChildrenMaintenance() {
  if (maintenanceInitialized) return;
  maintenanceInitialized = true;

  // Mỗi giây trừ 1000ms cho các bot đang active có timeRemaining > 0
  setInterval(async () => {
    const all = store.getAll();
    const mainApi = getMainBotApi(null);
    for (const [ownerId, rec] of Object.entries(all)) {
      if (!rec || rec.status !== "active") continue;
      const tr = Number(rec.timeRemaining);
      if (!(tr > 0)) continue;
      rec.timeRemaining = tr - 1000;
      store.markDirty();

      if (rec.timeRemaining <= 0) {
        rec.timeRemaining = 0;
        await shutdownBotByOwnerId(ownerId).catch(() => {});
        if (mainApi) {
          await sendMessageResultRequest(
            mainApi,
            MessageType.DirectMessage,
            ownerId,
            "Bot đã bị tắt do hết hạn chạy bot, vui lòng liên hệ quản trị để gia hạn sử dụng!",
            true,
            TIME_TO_LIVE
          ).catch(() => {});
        }
      }
    }
  }, 1000).unref();

  // Mỗi 30 giây lưu xuống đĩa nếu dirty
  setInterval(() => {
    store.saveIfDirty();
  }, 30_000).unref();
}

// ============================================================================
// PHẦN D & E & F. Bộ xử lý lệnh
// ============================================================================

function parseTargetBotIdOrIndex(token) {
  const botIds = Object.keys(store.getAll());
  const num = parseInt(token, 10);
  if (!Number.isNaN(num) && String(num) === String(token).trim() && num >= 1 && num <= botIds.length) {
    return botIds[num - 1];
  }
  return String(token || "");
}

function getRentedBotPrefix(ownerId, record, fallbackPrefix) {
  const mgr = getApiManagerWithOwner(ownerId);
  return (
    mgr?.getDataConfig?.()?.prefix ||
    mgr?.apiZalo?.botConfig?.prefix ||
    record?.prefix ||
    fallbackPrefix ||
    "!"
  );
}

function parseBotIdentifier(x) {
  const raw = String(x || "").trim();
  const all = store.getAll();
  const botIds = Object.keys(all);

  let targetOwnerId = raw;
  if (/^\d+$/.test(raw)) {
    const idx = parseInt(raw, 10);
    if (idx >= 1 && idx <= botIds.length) {
      targetOwnerId = botIds[idx - 1];
    } else if (!all[raw]) {
      return { error: "Index bot không hợp lệ!" };
    }
  }

  const record = all[targetOwnerId];
  if (!record) {
    return { error: "ID/Index không hợp lệ hoặc bot chưa được đăng ký!" };
  }

  const running = getApiManagerWithOwner(targetOwnerId);
  const botId = running?.id || record.idBot || targetOwnerId;
  const botName = running?.apiZalo?.accountInfo?.name || record.nameBot || targetOwnerId;
  const isNotStarted = String(botId) === String(targetOwnerId);

  return { botId: String(botId), targetOwnerId: String(targetOwnerId), botName, isNotStarted };
}

function parseMultipleBotIdentifiers(str) {
  const parts = String(str || "")
    .split(/[\s,;\-]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const botInfos = [];
  const errors = [];
  for (const p of parts) {
    const res = parseBotIdentifier(p);
    if (res.error) errors.push(`${p}: ${res.error}`);
    else botInfos.push(res);
  }
  return { botInfos, errors };
}

function parseDurationInput(str) {
  if (String(str).trim() === "-1") return PERMANENT_TIME;
  return parseTime(String(str || ""), 0);
}

const INVALID_DURATION_TEXT = [
  "Thời hạn không hợp lệ!",
  "Định dạng: số + đơn vị",
  "Đơn vị: s (giây), m (phút), h (giờ), d (ngày)",
  "Ví dụ: 30s, 15m, 24h, 7d hoặc -1 (vô hạn)",
].join("\n");

function buildMenuText(p, cmd, adminFlag) {
  let text = [
    "Quản lý MyBot",
    "",
    "Tạo hoặc sửa bot:",
    `${p}${cmd} qrlogin`,
    "• Đăng ký hoặc cập nhật bot bằng mã QR",
    "",
    `${p}${cmd} create`,
    `• Cú pháp: ${p}${cmd} create imei cookie`,
    "• Đăng ký hoặc cập nhật bot bằng IMEI và cookie",
    "• Lưu ý:",
    "   - Không cần nhập dấu []",
    `   - Chưa rõ cách lấy, chat "${p}${cmd} create" để xem hướng dẫn`,
    "   - Chỉ dùng được trong tin nhắn riêng",
    "",
    "Trợ giúp:",
    `${p}${cmd} help`,
    "• Xem danh sách lệnh cơ bản",
    "",
  ].join("\n");

  if (adminFlag) {
    text += [
      "",
      "Quản trị viên:",
      `${p}${cmd} manager`,
      "• Xem các lệnh quản lý dành cho admin",
    ].join("\n");
  }
  return text;
}

function isValidBotCookie(cookie) {
  if (typeof cookie === "string") {
    return cookie.trim().length > 0 && cookie.includes("=");
  }
  if (cookie && typeof cookie === "object" && Array.isArray(cookie.cookies)) {
    return cookie.cookies.length > 0;
  }
  return false;
}

async function upsertBotCredentials(api, message, { ownerId, imei, cookie, userAgent = "", senderName, isAdminAskCommand, prefix, isCreateCmd }) {
  if (!String(imei || "").trim() || !isValidBotCookie(cookie)) {
    throw new Error("IMEI hoặc cookie không hợp lệ, đã giữ nguyên dữ liệu cũ.");
  }

  const existing = store.get(ownerId);
  const now = Date.now();

  if (!existing) {
    const newRecord = {
      ownerId: String(ownerId),
      idBot: "",
      nameBot: "",
      avatar: "",
      numberPhone: "",
      idBotMainWithBot: "",
      idBotWithBotMain: "",
      cookie,
      imei,
      ...(userAgent ? { userAgent } : {}),
      createdAt: now,
      createdBy: senderName,
      status: "pending",
      prefix: "none",
      timeRemaining: 0,
      approvedAt: 0,
      approvedBy: "",
      rejectAt: 0,
      rejectBy: "",
      infoOwner: { typePlatform: "web" },
    };
    store.set(ownerId, newRecord);
    store.saveOrThrow();

    const msg = isAdminAskCommand
      ? "Đã gửi yêu cầu đăng ký bot mới. Có thể phê duyệt để có thể tiến hành kích hoạt bot!"
      : "Đã gửi yêu cầu đăng ký bot mới. Vui lòng thông báo cho quản trị cấp cao để được phê duyệt!";
    await sendMessageComplete(api, message, msg, true, TIME_TO_LIVE);
    return;
  }

  const running = getApiManagerWithOwner(ownerId);
  if (running) {
    const runningName = running.apiZalo?.accountInfo?.name || existing.nameBot || ownerId;
    await shutdownBotByOwnerId(ownerId);
    await sendMessageComplete(api, message, `Đã kết thúc phiên bot ${runningName}!`, true, TIME_TO_LIVE);
  }

  const latest = store.get(ownerId);
  if (!latest) {
    throw new Error(
      isCreateCmd
        ? "Bot đã bị xóa trong lúc cập nhật; vui lòng thử lại"
        : "Bot đã bị xóa trong lúc đăng nhập; vui lòng thử lại"
    );
  }

  latest.cookie = cookie;
  latest.imei = imei;
  if (userAgent) latest.userAgent = userAgent;
  latest.createdAt = now;
  latest.createdBy = senderName;
  store.markDirty();
  store.saveOrThrow();

  let suffix;
  if (Number(latest.timeRemaining) > 0 || latest.timeRemaining === PERMANENT_TIME) {
    suffix = `có thể dùng lệnh ${prefix}mybot active để kích hoạt bot`;
  } else if (isAdminAskCommand) {
    suffix = "bot đã hết hạn kích hoạt, quản trị hãy gia hạn lại để có thể kích hoạt bot này";
  } else {
    suffix = "vui lòng liên hệ quản trị để gia hạn mới có thể kích hoạt bot";
  }

  await sendMessageComplete(api, message, `Cập nhật dữ liệu thành công, ${suffix}!`, true, TIME_TO_LIVE);
}

async function handleSetInfoBot(api, message, params, botId) {
  const [field = "", ...rest] = params;
  const value = rest.join(" ").trim();
  const prefix = getGlobalPrefix(botId);

  if (!field || !value) {
    await sendMessageWarning(
      api,
      message,
      `Cú pháp: ${prefix}mybot set <prefix|nameserver> <giá trị>`,
      true,
      TIME_TO_LIVE
    );
    return;
  }

  const key = field.toLowerCase();
  if (key === "prefix") {
    if (/\s/.test(value)) {
      await sendMessageWarning(api, message, "Prefix không được chứa khoảng trắng!", true, TIME_TO_LIVE);
      return;
    }
    if (api.apiManager?.isMainBot) {
      writeConfig({ prefix: value });
    } else {
      const childOwnerId = api.apiManager?.ownerId;
      const rec = childOwnerId ? store.get(childOwnerId) : null;
      if (rec) {
        rec.prefix = value;
        store.markDirty();
        store.saveOrThrow();
      }
    }
    if (api.botConfig) api.botConfig.prefix = value;
    const cfg = api.apiManager?.getDataConfig?.();
    if (cfg) cfg.prefix = value;
    await sendMessageComplete(api, message, `Đã cập nhật prefix thành: ${value}`, true, TIME_TO_LIVE);
    return;
  }

  if (key === "nameserver" || key === "name") {
    if (api.apiManager?.isMainBot) {
      writeConfig({ nameServer: value });
    }
    if (api.botConfig) api.botConfig.nameServer = value;
    const cfg = api.apiManager?.getDataConfig?.();
    if (cfg) cfg.nameServer = value;
    await sendMessageComplete(api, message, `Đã cập nhật tên bot thành: ${value}`, true, TIME_TO_LIVE);
    return;
  }

  await sendMessageWarning(
    api,
    message,
    `Thuộc tính không hợp lệ! Dùng: prefix hoặc nameserver`,
    true,
    TIME_TO_LIVE
  );
}

async function handleChildBotCommand(api, message, aliasCommand, action, params, prefix) {
  const botId = String(api.getBotId());
  const senderId = String(message.data.uidFrom);
  const ownerId = String(api.apiManager?.ownerId || "");
  const record = store.get(ownerId);

  if (!isAdmin(botId, senderId)) {
    await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
    return;
  }

  switch (action) {
    case "":
    case "help": {
      const text = [
        "Quản lý bot con",
        `• ${prefix}${aliasCommand} info: Xem thông tin và thời hạn bot`,
        `• ${prefix}${aliasCommand} prefix: Xem prefix hiện tại của bot`,
        `• ${prefix}${aliasCommand} set <prefix|nameserver> <giá trị>: Đổi cấu hình bot`,
        `• ${prefix}${aliasCommand} notifypm <on|off>: Bật hoặc tắt thông báo tin nhắn riêng`,
        `• ${prefix}${aliasCommand} restart: Khởi động lại bot`,
        `• ${prefix}${aliasCommand} shutdown: Tắt bot`,
      ].join("\n");
      await sendMessageComplete(api, message, text, true, TIME_TO_LIVE);
      return;
    }
    case "info":
    case "detail": {
      if (!record) {
        await sendMessageWarning(api, message, "Không tìm thấy dữ liệu bot!", true, TIME_TO_LIVE);
        return;
      }
      const text = [
        `🤖 Thông tin bot: ${record.nameBot || api.accountInfo?.name || botId}`,
        `• Chủ sở hữu: ${record.ownerId}`,
        `• ID Bot: ${botId}`,
        `• Trạng thái: ${record.status}`,
        `• Prefix: ${prefix || "none"}`,
        `• Thời hạn còn lại: ${formatDurationDisplay(record.timeRemaining)}`,
      ].join("\n");
      await sendMessageComplete(api, message, text, true, TIME_TO_LIVE);
      return;
    }
    case "prefix": {
      await sendMessageComplete(api, message, `Prefix hiện tại của bot là: ${prefix || "none"}`, true, TIME_TO_LIVE);
      return;
    }
    case "set": {
      await handleSetInfoBot(api, message, params, botId);
      return;
    }
    case "notifypm": {
      const sub = (params[0] || "").toLowerCase();
      const cache = managerDataCache.get(botId);
      cache.notifyParentPM = sub ? sub === "on" || sub === "true" || sub === "1" : !cache.notifyParentPM;
      managerDataCache.setChanged(botId);
      managerDataCache.save(botId);
      await sendMessageComplete(
        api,
        message,
        `Đã ${cache.notifyParentPM ? "bật" : "tắt"} thông báo tin nhắn riêng!`,
        true,
        TIME_TO_LIVE
      );
      return;
    }
    case "restart": {
      await sendMessageComplete(api, message, "Đang khởi động lại bot...", false, TIME_TO_LIVE);
      const { apiBot } = await restartBotByOwnerId(getMainBotApi(api), ownerId);
      await sendMessageComplete(
        api,
        message,
        `Khởi động lại bot thành công!\nTài khoản hoạt động: ${apiBot.accountInfo?.name || ""}\nID tài khoản: ${apiBot.getBotId()}`,
        true,
        TIME_TO_LIVE
      );
      return;
    }
    case "shutdown": {
      const name = api.accountInfo?.name || record?.nameBot || ownerId;
      await shutdownBotByOwnerId(ownerId);
      await sendMessageComplete(api, message, `Đã tắt bot ${name} thành công!`, true, TIME_TO_LIVE);
      return;
    }
    default: {
      await sendMessageWarning(
        api,
        message,
        `Lệnh này chỉ sử dụng được trên Bot Chính! Chat "${prefix}${aliasCommand} help" để xem lệnh trên bot con.`,
        true,
        TIME_TO_LIVE
      );
    }
  }
}

export async function handleManagerBot(api, message, aliasCommand, isAdminLevelHighest) {
  try {
    await handleManagerBotInternal(api, message, aliasCommand, isAdminLevelHighest);
  } catch (error) {
    console.error("Lỗi khi xử lý MyBot:", error.message);
    await sendMessageWarning(
      api,
      message,
      "Không thể hoàn tất lệnh MyBot: " + error.message,
      true,
      TIME_TO_LIVE
    );
  }
}

async function handleManagerBotInternal(api, message, aliasCommand, isAdminLevelHighest) {
  // 1. Lấy dữ liệu đầu vào
  const botId = String(api.getBotId());
  const rawPrefix = getGlobalPrefix(botId);
  const prefix = String(rawPrefix || "!").toLowerCase() === "none" ? "" : rawPrefix;
  const isMainBot = Boolean(api.apiManager?.isMainBot);
  const senderId = String(message.data.uidFrom);
  const senderName = String(message.data.dName || senderId);

  const rawNoMention = removeMention(message).trim();
  const prefixCmd = prefix + aliasCommand;
  let content;
  if (rawNoMention.toLowerCase().startsWith(prefixCmd.toLowerCase())) {
    content = rawNoMention.slice(prefixCmd.length).trim();
  } else {
    const idx = rawNoMention.toLowerCase().indexOf(aliasCommand.toLowerCase());
    content = idx >= 0 ? rawNoMention.slice(idx + aliasCommand.length).trim() : rawNoMention;
  }

  const tokens = content ? content.split(/\s+/) : [];
  const action = tokens[0] || "";
  const params = tokens.slice(1);
  const isActiveAll = action === "active" && params[0]?.toLowerCase() === "all";

  // 2. Bot con
  if (!isMainBot) {
    await handleChildBotCommand(api, message, aliasCommand, action, params, prefix);
    return;
  }

  // 3. Bot Leader, action === "set"
  if (action === "set") {
    if (!isAdminLevelHighest) {
      await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
      return;
    }
    await handleSetInfoBot(api, message, params, botId);
    return;
  }

  // 4. content rỗng: gửi menu E1
  if (!content) {
    const adminFlag = isAdminLevelHighest || isAdmin(botId, senderId);
    await sendMessageComplete(api, message, buildMenuText(prefix, aliasCommand, adminFlag), false, TIME_TO_LIVE);
    return;
  }

  // 5. Chọn bot đích
  let ownerId = senderId;
  let index = -1;
  const targetActions = [
    "active",
    "approve",
    "addtime",
    "subtime",
    "settime",
    "reject",
    "restart",
    "shutdown",
    "detail",
    "info",
    "set",
    "notifypm",
  ];
  if (isMainBot && isAdminLevelHighest && !isActiveAll && params.length > 0 && targetActions.includes(action)) {
    const botIds = Object.keys(store.getAll());
    index = parseInt(params[0], 10) - 1;
    if (Number.isNaN(index)) {
      await sendMessageWarning(
        api,
        message,
        "Vui lòng nhập index bot từ 1 đến " + botIds.length + " để kiểm tra!",
        true,
        TIME_TO_LIVE
      );
      return;
    }
    if (index < 0 || index >= botIds.length) {
      await sendMessageWarning(
        api,
        message,
        "Index bot không hợp lệ, phải nằm trong vùng từ 1 đến " + botIds.length + "!",
        true,
        TIME_TO_LIVE
      );
      return;
    }
    ownerId = botIds[index];
  }

  // 6. Bot Leader tự gõ thiếu index
  const requireIndexActions = [
    "active",
    "restart",
    "shutdown",
    "approve",
    "reject",
    "addtime",
    "subtime",
    "settime",
  ];
  if (isMainBot && ownerId === botId && index === -1 && !isActiveAll && requireIndexActions.includes(action)) {
    await sendMessageWarning(
      api,
      message,
      `Vui lòng nhập thêm index cần hành động với lệnh "${aliasCommand + " " + action}"!`,
      true,
      TIME_TO_LIVE
    );
    return;
  }

  const adminFlag = Boolean(isAdminLevelHighest || isAdmin(botId, senderId));

  // 7. switch (action)
  switch (action) {
    case "qrlogin": {
      const isAdminAskCommand = senderId === botId;
      const targetOwnerId = isAdminAskCommand ? String(message.threadId) : senderId;
      const creds = await handleGetCookieImeiByQR(api, message, { revealCredentials: false });
      if (!creds) return;
      try {
        await upsertBotCredentials(api, message, {
          ownerId: targetOwnerId,
          imei: creds.imei,
          cookie: creds.cookie,
          userAgent: creds.userAgent || "",
          senderName,
          isAdminAskCommand,
          prefix,
          isCreateCmd: false,
        });
      } catch (err) {
        await sendMessageWarning(api, message, "Có lỗi xảy ra: " + err.message, false, TIME_TO_LIVE);
      }
      return;
    }

    case "create": {
      if (message.type !== MessageType.DirectMessage) {
        await sendMessageWarning(api, message, "Vui lòng sử dụng lệnh này trong tin nhắn riêng!", true, TIME_TO_LIVE);
        return;
      }
      if (params.length < 2) {
        const guide = [
          "Cách dùng lệnh tạo bot:",
          `${prefix}mybot create imei cookie`,
          "Trong đó:",
          "- imei và cookie cách nhau bằng dấu cách",
          "- imei là chuỗi ký tự dài",
          '- cookie có dạng: {"url": "https://chat.zalo.me","cookies": [{"domain": ".chat.zalo.me","expirationDate":123456,"hostOnly": false,"httpOnly": true,"name": "zpw_sek","path": "/","sameSite": "lax","secure": true,"session": false,"storeId": "0","value": "abcdxyz"}]}',
        ].join("\n");
        await sendMessageWarning(api, message, guide, false, TIME_TO_LIVE);
        return;
      }
      const isAdminAskCommand = senderId === botId;
      const targetOwnerId = isAdminAskCommand ? String(message.threadId) : senderId;
      const imei = params[0];
      const cookie = deepParseJSON(params.slice(1).join(" "));
      try {
        await upsertBotCredentials(api, message, {
          ownerId: targetOwnerId,
          imei,
          cookie,
          senderName,
          isAdminAskCommand,
          prefix,
          isCreateCmd: true,
        });
      } catch (err) {
        await sendMessageWarning(api, message, "Không thể cập nhật Bot: " + err.message, true, TIME_TO_LIVE);
      }
      return;
    }

    case "activeall":
    case "active": {
      if (action === "activeall" || isActiveAll) {
        if (!adminFlag) {
          await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
          return;
        }
        await sendMessageComplete(api, message, "Đang bật và khởi động lại toàn bộ bot...", false, TIME_TO_LIVE);

        const allEntries = Object.entries(store.getAll());
        const eligible = [];
        let skipped = 0;

        for (const [id, rec] of allEntries) {
          const validTime = rec?.timeRemaining === PERMANENT_TIME || Number(rec?.timeRemaining) > 1000;
          if (rec?.status === "active" && validTime) {
            eligible.push(id);
          } else {
            skipped++;
          }
        }

        let started = 0;
        let restarted = 0;
        let failed = 0;

        if (eligible.length > 0) {
          const concurrency = Math.min(BOT_START_CONCURRENCY, eligible.length);
          let nextIdx = 0;
          const worker = async () => {
            for (;;) {
              const i = nextIdx++;
              if (i >= eligible.length) return;
              const id = eligible[i];
              if (i > 0) await sleep(BOT_START_STAGGER_MS);
              try {
                if (getApiManagerWithOwner(id)) {
                  await restartBotByOwnerId(api, id);
                  restarted++;
                } else {
                  await startBotChildren(api, id);
                  started++;
                }
              } catch {
                failed++;
              }
            }
          };
          await Promise.all(Array.from({ length: concurrency }, () => worker()));
        }

        const summary = [
          "Đã xử lý toàn bộ bot!",
          `• Khởi chạy mới: ${started}`,
          `• Khởi động lại: ${restarted}`,
          `• Bỏ qua (chờ duyệt/từ chối/hết hạn): ${skipped}`,
          `• Thất bại: ${failed}`,
        ].join("\n");

        if (failed > 0) {
          await sendMessageWarning(api, message, summary, true, TIME_TO_LIVE);
        } else {
          await sendMessageComplete(api, message, summary, true, TIME_TO_LIVE);
        }
        return;
      }

      // E4. active [index]
      const record = store.get(ownerId);
      if (!record) {
        await sendMessageWarning(
          api,
          message,
          adminFlag ? "Bot không tồn tại!" : "Bạn chưa đăng ký bot, vui lòng dùng lệnh với cú pháp create để đăng ký!",
          true,
          TIME_TO_LIVE
        );
        return;
      }
      if (record.status === "pending") {
        await sendMessageWarning(
          api,
          message,
          adminFlag
            ? "Bot chưa được phê duyệt, vui lòng phê duyệt bot và cấp hạn sử dụng để có thể kích hoạt chạy bot!"
            : "Bot chưa được phê duyệt, vui lòng liên hệ admin để phê duyệt bot!",
          true,
          TIME_TO_LIVE
        );
        return;
      }
      if (record.timeRemaining !== PERMANENT_TIME && Number(record.timeRemaining) <= 1000) {
        await sendMessageWarning(
          api,
          message,
          adminFlag
            ? "Bot đã hết hạn sử dụng, vui lòng phê duyệt và cấp lại thời hạn sử dụng mới cho bot!"
            : "Bot đã hết hạn sử dụng, vui lòng liên hệ admin để gia hạn!",
          true,
          TIME_TO_LIVE
        );
        return;
      }
      if (getApiManagerWithOwner(ownerId)) {
        await sendMessageWarning(api, message, "Bot đang được khởi chạy!", true, TIME_TO_LIVE);
        return;
      }

      await sendMessageComplete(api, message, "Đang khởi chạy bot...", false, TIME_TO_LIVE);
      try {
        const { apiBot, dataOfBot } = await startBotChildren(api, ownerId);
        const text = [
          "Khởi chạy bot thành công!",
          `Tài khoản hoạt động: ${apiBot.accountInfo?.name || ""}`,
          `ID tài khoản: ${ownerId}`,
          `Thời hạn còn lại: ${formatDurationDisplay(dataOfBot.timeRemaining)}`,
        ].join("\n");
        await sendMessageComplete(api, message, text, true, TIME_TO_LIVE);
      } catch (err) {
        await sendMessageWarning(api, message, "Có lỗi xảy ra khi khởi chạy bot: " + err.message, true, TIME_TO_LIVE);
      }
      return;
    }

    case "restart": {
      const record = store.get(ownerId);
      if (!record) {
        await sendMessageWarning(api, message, "Bot không tồn tại!", true, TIME_TO_LIVE);
        return;
      }
      if (!getApiManagerWithOwner(ownerId)) {
        await sendMessageWarning(api, message, "Bot chưa được khởi chạy!", true, TIME_TO_LIVE);
        return;
      }
      await sendMessageComplete(api, message, "Đang khởi động lại bot...", false, TIME_TO_LIVE);
      try {
        const { apiBot } = await restartBotByOwnerId(api, ownerId);
        const text = [
          "Khởi động lại bot thành công!",
          `Tài khoản hoạt động: ${apiBot.accountInfo?.name || ""}`,
          `ID tài khoản: ${apiBot.getBotId()}`,
        ].join("\n");
        await sendMessageComplete(api, message, text, true, TIME_TO_LIVE);
      } catch (err) {
        await sendMessageWarning(
          api,
          message,
          "Có lỗi xảy ra khi khởi động lại bot: " + err.message,
          true,
          TIME_TO_LIVE
        );
      }
      return;
    }

    case "shutdown": {
      const record = store.get(ownerId);
      if (!record) {
        await sendMessageWarning(api, message, "Bot không tồn tại!", true, TIME_TO_LIVE);
        return;
      }
      const running = getApiManagerWithOwner(ownerId);
      if (!running) {
        await sendMessageWarning(api, message, "Bot chưa được khởi chạy!", true, TIME_TO_LIVE);
        return;
      }
      const name = running.apiZalo?.accountInfo?.name || record.nameBot || ownerId;
      await shutdownBotByOwnerId(ownerId);
      await sendMessageComplete(api, message, `Đã tắt bot ${name} thành công!`, true, TIME_TO_LIVE);
      return;
    }

    case "approve": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 2) {
        await sendMessageWarning(
          api,
          message,
          [
            "Cú pháp không đúng!",
            `Vui lòng sử dụng: ${prefix}${aliasCommand} approve [ID/index] [thời hạn]`,
            `Ví dụ: ${prefix}${aliasCommand} approve 1 24h hoặc ${prefix}${aliasCommand} approve 1 -1 (vô hạn)`,
          ].join("\n"),
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const duration = parseDurationInput(params[1]);
      if (duration !== PERMANENT_TIME && duration <= 0) {
        await sendMessageWarning(api, message, INVALID_DURATION_TEXT, true, TIME_TO_LIVE);
        return;
      }
      const targetId = parseTargetBotIdOrIndex(params[0]);
      const record = store.get(targetId);
      if (!record) {
        await sendMessageWarning(api, message, "ID/Index không hợp lệ hoặc bot chưa được đăng ký!", true, TIME_TO_LIVE);
        return;
      }
      await shutdownBotByOwnerId(targetId);
      record.timeRemaining = duration;
      record.prefix = "none";
      record.approvedAt = Date.now();
      record.approvedBy = senderId;
      record.status = "inactive";
      delete record.rejectAt;
      delete record.rejectBy;
      store.markDirty();
      store.saveOrThrow();

      await sendMessageComplete(
        api,
        message,
        `Đã phê duyệt bot ${targetId} thành công!\nThời hạn sử dụng: ${formatDurationDisplay(duration)}`,
        true,
        TIME_TO_LIVE
      );
      return;
    }

    case "addtime": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 2) {
        await sendMessageWarning(
          api,
          message,
          [
            "Cú pháp không đúng!",
            `Vui lòng sử dụng: ${prefix}${aliasCommand} addtime [ID/index] [thời hạn]`,
            `Ví dụ: ${prefix}${aliasCommand} addtime 1 24h hoặc ${prefix}${aliasCommand} addtime 1 -1 (vô hạn)`,
          ].join("\n"),
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const duration = parseDurationInput(params[1]);
      if (duration !== PERMANENT_TIME && duration <= 0) {
        await sendMessageWarning(api, message, INVALID_DURATION_TEXT, true, TIME_TO_LIVE);
        return;
      }
      const targetId = parseTargetBotIdOrIndex(params[0]);
      const record = store.get(targetId);
      if (!record) {
        await sendMessageWarning(api, message, "ID/Index không hợp lệ hoặc bot chưa được đăng ký!", true, TIME_TO_LIVE);
        return;
      }

      if (duration === PERMANENT_TIME) {
        record.timeRemaining = PERMANENT_TIME;
      } else if (record.timeRemaining !== PERMANENT_TIME) {
        record.timeRemaining = Number(record.timeRemaining || 0) + duration;
      }
      delete record.rejectAt;
      delete record.rejectBy;
      store.markDirty();
      store.saveOrThrow();

      await sendMessageComplete(
        api,
        message,
        `Đã tăng thêm thời gian cho botId ${targetId} thành công!\nThời hạn sử dụng: ${formatDurationDisplay(record.timeRemaining)}`,
        true,
        TIME_TO_LIVE
      );
      return;
    }

    case "subtime": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 2) {
        await sendMessageWarning(
          api,
          message,
          [
            "Cú pháp không đúng!",
            `Vui lòng sử dụng: ${prefix}${aliasCommand} subtime [ID/index] [thời gian muốn trừ]`,
            `Ví dụ: ${prefix}${aliasCommand} subtime 1 2h`,
          ].join("\n"),
          true,
          TIME_TO_LIVE
        );
        return;
      }
      if (String(params[1]).trim() === "-1") {
        await sendMessageWarning(api, message, "Không thể trừ thời gian với giá trị -1 (vô hạn)!", true, TIME_TO_LIVE);
        return;
      }
      const duration = parseTime(params[1], 0);
      if (duration <= 0) {
        await sendMessageWarning(
          api,
          message,
          [
            "Thời gian trừ không hợp lệ!",
            "Định dạng: số + đơn vị",
            "Đơn vị: s (giây), m (phút), h (giờ), d (ngày)",
            "Ví dụ: 30s, 15m, 24h, 7d",
          ].join("\n"),
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const targetId = parseTargetBotIdOrIndex(params[0]);
      const record = store.get(targetId);
      if (!record) {
        await sendMessageWarning(api, message, "ID/Index không hợp lệ hoặc bot chưa được đăng ký!", true, TIME_TO_LIVE);
        return;
      }
      if (record.timeRemaining === PERMANENT_TIME) {
        await sendMessageWarning(
          api,
          message,
          `Bot ${targetId} đang có thời hạn sử dụng vô hạn, không thể trừ thời gian.`,
          true,
          TIME_TO_LIVE
        );
        return;
      }

      record.timeRemaining = Math.max(0, Number(record.timeRemaining || 0) - duration);
      store.markDirty();
      store.saveOrThrow();

      await sendMessageComplete(
        api,
        message,
        `Đã trừ thời gian của botId ${targetId} thành công!\nThời hạn sử dụng còn lại: ${formatDurationDisplay(record.timeRemaining)}`,
        true,
        TIME_TO_LIVE
      );
      return;
    }

    case "settime": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 2) {
        await sendMessageWarning(
          api,
          message,
          [
            "Cú pháp không đúng!",
            `Vui lòng sử dụng: ${prefix}${aliasCommand} settime [ID/index] [thời hạn]`,
            `Ví dụ: ${prefix}${aliasCommand} settime 1 24h`,
            `Ví dụ: ${prefix}${aliasCommand} settime 1 -1 (để set vô thời hạn)`,
          ].join("\n"),
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const duration = parseDurationInput(params[1]);
      if (duration !== PERMANENT_TIME && duration <= 0) {
        await sendMessageWarning(
          api,
          message,
          [
            "Thời hạn không hợp lệ!",
            "Định dạng: số + đơn vị hoặc -1",
            "Đơn vị: s (giây), m (phút), h (giờ), d (ngày)",
            "Ví dụ: 30s, 15m, 24h, 7d, -1 (vô thời hạn)",
          ].join("\n"),
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const targetId = parseTargetBotIdOrIndex(params[0]);
      const record = store.get(targetId);
      if (!record) {
        await sendMessageWarning(api, message, "ID/Index không hợp lệ hoặc bot chưa được đăng ký!", true, TIME_TO_LIVE);
        return;
      }

      const oldTime = record.timeRemaining;
      record.timeRemaining = duration;
      record.prefix = "none";
      record.approvedAt = Date.now();
      record.approvedBy = senderId;
      delete record.rejectAt;
      delete record.rejectBy;
      store.markDirty();
      store.saveOrThrow();

      await sendMessageComplete(
        api,
        message,
        `Đã set thời gian cho bot ${targetId} thành công!\nThời hạn cũ: ${formatDurationDisplay(oldTime)}\nThời hạn mới: ${formatDurationDisplay(duration)}`,
        true,
        TIME_TO_LIVE
      );
      return;
    }

    case "reject": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 1) {
        await sendMessageWarning(
          api,
          message,
          `Cú pháp: ${prefix}${aliasCommand} reject [ID/index]`,
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const targetId = parseTargetBotIdOrIndex(params[0]);
      const record = store.get(targetId);
      if (!record) {
        await sendMessageWarning(api, message, "ID/Index không hợp lệ hoặc bot chưa được đăng ký!", true, TIME_TO_LIVE);
        return;
      }
      await shutdownBotByOwnerId(targetId);
      record.status = "reject";
      record.timeRemaining = 0;
      record.rejectAt = Date.now();
      record.rejectBy = senderId;
      store.markDirty();
      store.saveOrThrow();

      await sendMessageComplete(api, message, `Đã từ chối bot ${targetId}!`, true, TIME_TO_LIVE);
      return;
    }

    case "remove": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 1) {
        await sendMessageWarning(
          api,
          message,
          `Cú pháp: ${prefix}${aliasCommand} remove [ID/index]`,
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const parsed = parseBotIdentifier(params[0]);
      if (parsed.error) {
        await sendMessageWarning(api, message, parsed.error, true, TIME_TO_LIVE);
        return;
      }
      const { botName } = await removeBotPermanently(parsed.targetOwnerId);
      await sendMessageComplete(
        api,
        message,
        `Đã xóa bot ${botName} (${parsed.targetOwnerId}) khỏi hệ thống!`,
        true,
        TIME_TO_LIVE
      );
      return;
    }

    case "detail":
    case "info": {
      const targetId = ownerId;
      const record = store.get(targetId);
      if (!record) {
        await sendMessageWarning(
          api,
          message,
          adminFlag ? "Bot không tồn tại!" : "Bạn chưa đăng ký bot!",
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const running = Boolean(getApiManagerWithOwner(targetId));
      const text = [
        `🤖 CHI TIẾT BOT`,
        `• Chủ sở hữu: ${record.createdBy || ""} (${record.ownerId})`,
        `• Tên bot: ${record.nameBot || "Chưa xác định"}`,
        `• ID Bot: ${record.idBot || "Chưa khởi chạy"}`,
        `• Trạng thái: ${record.status}${running ? " (đang chạy)" : ""}`,
        `• Prefix: ${getRentedBotPrefix(targetId, record, prefix)}`,
        `• Thời hạn còn lại: ${formatDurationDisplay(record.timeRemaining)}`,
      ].join("\n");
      await sendMessageComplete(api, message, text, true, TIME_TO_LIVE);
      return;
    }

    case "list": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      const entries = Object.entries(store.getAll());
      if (!entries.length) {
        await sendMessageComplete(api, message, "Chưa có bot nào được đăng ký!", true, TIME_TO_LIVE);
        return;
      }
      const lines = entries.map(([id, rec], i) => {
        const running = getApiManagerWithOwner(id) ? "🟢" : "🔴";
        return `${i + 1}. ${running} ${rec.nameBot || id} (${id}) | ${rec.status} | ${formatDurationDisplay(rec.timeRemaining)}`;
      });
      await sendMessageComplete(api, message, `📋 DANH SÁCH BOT (${entries.length}):\n${lines.join("\n")}`, false, TIME_TO_LIVE);
      return;
    }

    case "prefix": {
      if (params.length > 0) {
        if (!adminFlag) {
          await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
          return;
        }
        const parsed = parseBotIdentifier(params[0]);
        if (parsed.error) {
          await sendMessageWarning(api, message, parsed.error, true, TIME_TO_LIVE);
          return;
        }
        const record = store.get(parsed.targetOwnerId);
        const running = Boolean(getApiManagerWithOwner(parsed.targetOwnerId));
        const botPrefix = getRentedBotPrefix(parsed.targetOwnerId, record, prefix);
        const text = [
          "🔑 PREFIX BOT NGƯỜI THUÊ",
          `• Bot: ${parsed.botName}`,
          `• Chủ sở hữu: ${record?.createdBy || ""} (${parsed.targetOwnerId})`,
          `• Trạng thái: ${record?.status || "unknown"}${running ? " (đang chạy)" : ""}`,
          `• Prefix: ${botPrefix}`,
        ].join("\n");
        await sendMessageComplete(api, message, text, true, TIME_TO_LIVE);
        return;
      }

      if (!adminFlag) {
        const record = store.get(senderId);
        if (!record) {
          await sendMessageWarning(api, message, "Bạn chưa đăng ký bot!", true, TIME_TO_LIVE);
          return;
        }
        const botPrefix = getRentedBotPrefix(senderId, record, prefix);
        await sendMessageComplete(
          api,
          message,
          `🔑 Prefix bot của bạn (${record.nameBot || senderId}) là: ${botPrefix}`,
          true,
          TIME_TO_LIVE
        );
        return;
      }

      const entries = Object.entries(store.getAll());
      if (!entries.length) {
        await sendMessageComplete(api, message, "Chưa có bot nào được đăng ký!", true, TIME_TO_LIVE);
        return;
      }
      const lines = entries.map(([id, rec], i) => {
        const running = getApiManagerWithOwner(id) ? "🟢" : "🔴";
        const botPrefix = getRentedBotPrefix(id, rec, prefix);
        const ownerLabel = rec.createdBy ? `${rec.createdBy} (${id})` : id;
        return `${i + 1}. ${running} ${rec.nameBot || id} — ${ownerLabel} | Prefix: ${botPrefix}`;
      });
      await sendMessageComplete(
        api,
        message,
        `🔑 PREFIX BOT NGƯỜI THUÊ (${entries.length}):\n${lines.join("\n")}`,
        false,
        TIME_TO_LIVE
      );
      return;
    }

    case "blockcmd": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 2) {
        await sendMessageWarning(
          api,
          message,
          `Cú pháp: ${prefix}${aliasCommand} blockcmd <ID/index,...> <tên lệnh>`,
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const { botInfos, errors } = parseMultipleBotIdentifiers(params[0]);
      const cmdName = params[1].toLowerCase();
      const cfg = getCommandConfig();
      const updated = [];
      for (const info of botInfos) {
        const botCfg = getManagerCommandConfig(info.botId);
        const idx = botCfg.notAllowedCommand.indexOf(cmdName);
        if (idx === -1) {
          botCfg.notAllowedCommand.push(cmdName);
          updated.push(`${info.botName}: đã chặn "${cmdName}"`);
        } else {
          botCfg.notAllowedCommand.splice(idx, 1);
          updated.push(`${info.botName}: đã bỏ chặn "${cmdName}"`);
        }
      }
      writeCommandConfig(cfg);
      const out = [...updated, ...errors].join("\n") || "Không có bot nào được cập nhật!";
      await sendMessageComplete(api, message, out, true, TIME_TO_LIVE);
      return;
    }

    case "blocklenh": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 1) {
        await sendMessageWarning(
          api,
          message,
          `Cú pháp: ${prefix}${aliasCommand} blocklenh all | ${prefix}${aliasCommand} blocklenh <ID/index,...> <all|off|tên lệnh>`,
          true,
          TIME_TO_LIVE
        );
        return;
      }

      const firstArg = params[0].toLowerCase();
      const cfg = getCommandConfig();

      // Áp dụng nhanh cho toàn bộ bot con: mybot blocklenh all | off
      if (params.length === 1 && (firstArg === "all" || firstArg === "off")) {
        const enableBlockAll = firstArg === "all";
        const allEntries = Object.keys(store.getAll());
        if (!allEntries.length) {
          await sendMessageWarning(api, message, "Chưa có bot con nào được đăng ký!", true, TIME_TO_LIVE);
          return;
        }
        const updated = [];
        for (const ownerKey of allEntries) {
          const parsed = parseBotIdentifier(ownerKey);
          if (parsed.error) continue;
          const botCfg = getManagerCommandConfig(parsed.botId);
          botCfg.blockAll = enableBlockAll;
          updated.push(
            enableBlockAll
              ? `${parsed.botName}: đã chặn toàn bộ lệnh (chỉ dùng lệnh được cấp)`
              : `${parsed.botName}: đã mở lại chế độ lệnh mặc định`
          );
        }
        writeCommandConfig(cfg);
        await sendMessageComplete(api, message, updated.join("\n") || "Không có bot nào được cập nhật!", true, TIME_TO_LIVE);
        return;
      }

      if (params.length < 2) {
        await sendMessageWarning(
          api,
          message,
          `Cú pháp: ${prefix}${aliasCommand} blocklenh <ID/index,...> <all|off|tên lệnh>`,
          true,
          TIME_TO_LIVE
        );
        return;
      }

      const { botInfos, errors } = parseMultipleBotIdentifiers(params[0]);
      const targetCmd = params[1].toLowerCase();
      const { resolveCommandName } = await import("../commands/index.js");
      const updated = [];

      for (const info of botInfos) {
        const botCfg = getManagerCommandConfig(info.botId);
        if (targetCmd === "all") {
          botCfg.blockAll = true;
          updated.push(`${info.botName}: đã chặn toàn bộ lệnh, chỉ dùng các lệnh được cấp phép`);
        } else if (targetCmd === "off" || targetCmd === "unblockall") {
          botCfg.blockAll = false;
          updated.push(`${info.botName}: đã tắt chặn toàn bộ, quay lại dùng lệnh bình thường`);
        } else {
          const canonical = resolveCommandName(targetCmd);
          const idx = botCfg.notAllowedCommand.indexOf(canonical);
          if (idx === -1) {
            botCfg.notAllowedCommand.push(canonical);
            updated.push(`${info.botName}: đã chặn lệnh "${canonical}"`);
          } else {
            botCfg.notAllowedCommand.splice(idx, 1);
            updated.push(`${info.botName}: đã bỏ chặn lệnh "${canonical}"`);
          }
        }
      }
      writeCommandConfig(cfg);
      const out = [...updated, ...errors].join("\n") || "Không có bot nào được cập nhật!";
      await sendMessageComplete(api, message, out, true, TIME_TO_LIVE);
      return;
    }

    case "addlenh": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 2) {
        await sendMessageWarning(
          api,
          message,
          `Cú pháp: ${prefix}${aliasCommand} addlenh <ID/index,...> <lệnh1,lệnh2,...> hoặc remove <lệnh>`,
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const { botInfos, errors } = parseMultipleBotIdentifiers(params[0]);
      const isRemove = ["remove", "xoa", "del"].includes(params[1].toLowerCase());
      const rawCmdList = (isRemove ? params.slice(2) : params.slice(1))
        .join(",")
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

      if (!rawCmdList.length) {
        await sendMessageWarning(
          api,
          message,
          `Vui lòng nhập tên lệnh cần ${isRemove ? "gỡ" : "cấp phép"}!`,
          true,
          TIME_TO_LIVE
        );
        return;
      }

      const { resolveCommandName } = await import("../commands/index.js");
      const cfg = getCommandConfig();
      const updated = [];

      for (const info of botInfos) {
        const botCfg = getManagerCommandConfig(info.botId);
        const changed = [];
        for (const rawCmd of rawCmdList) {
          const canonical = resolveCommandName(rawCmd);
          if (isRemove) {
            const idx = botCfg.allowedCommand.indexOf(canonical);
            if (idx !== -1) {
              botCfg.allowedCommand.splice(idx, 1);
              changed.push(`gỡ "${canonical}"`);
            }
          } else {
            if (!botCfg.allowedCommand.includes(canonical)) {
              botCfg.allowedCommand.push(canonical);
            }
            const blkIdx = botCfg.notAllowedCommand.indexOf(canonical);
            if (blkIdx !== -1) botCfg.notAllowedCommand.splice(blkIdx, 1);
            changed.push(`thêm "${canonical}"`);
          }
        }
        if (changed.length) {
          const modeNote = botCfg.blockAll ? "" : " (đang ở chế độ mở tất cả, dùng blocklenh all để khóa các lệnh khác)";
          updated.push(`${info.botName}: ${changed.join(", ")}${modeNote}`);
        } else {
          updated.push(`${info.botName}: không có thay đổi`);
        }
      }
      writeCommandConfig(cfg);
      const out = [...updated, ...errors].join("\n") || "Không có bot nào được cập nhật!";
      await sendMessageComplete(api, message, out, true, TIME_TO_LIVE);
      return;
    }

    case "listlenh": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      const { COMMANDS } = await import("../commands/index.js");
      const allCmdNames = Object.keys(COMMANDS);

      if (params.length > 0) {
        const parsed = parseBotIdentifier(params[0]);
        if (parsed.error) {
          await sendMessageWarning(api, message, parsed.error, true, TIME_TO_LIVE);
          return;
        }
        const botCfg = getManagerCommandConfig(parsed.botId);
        const lines = [
          `Danh sách lệnh của bot ${parsed.botName}:`,
          `Chế độ: ${botCfg.blockAll ? "Chặn toàn bộ, chỉ dùng lệnh được cấp" : "Mở mặc định"}`,
        ];
        if (botCfg.blockAll) {
          const allowed = botCfg.allowedCommand.filter((c) => !botCfg.notAllowedCommand.includes(c));
          lines.push(`Lệnh được phép (${allowed.length}): ${allowed.length ? allowed.join(", ") : "chưa có lệnh nào"}`);
        } else {
          const allowedCount = allCmdNames.filter((c) => !botCfg.notAllowedCommand.includes(c)).length;
          lines.push(`Số lệnh được phép: ${allowedCount}/${allCmdNames.length}`);
          lines.push(
            `Lệnh đang bị chặn (${botCfg.notAllowedCommand.length}): ${
              botCfg.notAllowedCommand.length ? botCfg.notAllowedCommand.join(", ") : "không có"
            }`
          );
        }
        await sendMessageComplete(api, message, lines.join("\n"), true, TIME_TO_LIVE);
        return;
      }

      const entries = Object.keys(store.getAll());
      if (!entries.length) {
        await sendMessageComplete(api, message, "Chưa có bot nào được đăng ký!", true, TIME_TO_LIVE);
        return;
      }
      const lines = entries.map((ownerKey, i) => {
        const parsed = parseBotIdentifier(ownerKey);
        const botCfg = getManagerCommandConfig(parsed.botId);
        if (botCfg.blockAll) {
          const allowed = botCfg.allowedCommand.filter((c) => !botCfg.notAllowedCommand.includes(c));
          return `${i + 1}. ${parsed.botName} [Khóa tất cả] -> Cho phép (${allowed.length}): ${allowed.length ? allowed.join(", ") : "chưa có"}`;
        }
        const blk = botCfg.notAllowedCommand;
        return `${i + 1}. ${parsed.botName} [Mở mặc định] -> Chặn (${blk.length}): ${blk.length ? blk.join(", ") : "không"}`;
      });
      await sendMessageComplete(api, message, `Danh sách lệnh bot con (${entries.length}):\n${lines.join("\n")}`, false, TIME_TO_LIVE);
      return;
    }

    case "notifypm": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      if (params.length < 1) {
        await sendMessageWarning(
          api,
          message,
          `Cú pháp: ${prefix}${aliasCommand} notifypm <ID/index> [on|off]`,
          true,
          TIME_TO_LIVE
        );
        return;
      }
      const parsed = parseBotIdentifier(params[0]);
      if (parsed.error) {
        await sendMessageWarning(api, message, parsed.error, true, TIME_TO_LIVE);
        return;
      }
      const sub = (params[1] || "").toLowerCase();
      const cache = managerDataCache.get(parsed.botId);
      cache.notifyParentPM = sub ? sub === "on" || sub === "true" || sub === "1" : !cache.notifyParentPM;
      managerDataCache.setChanged(parsed.botId);
      managerDataCache.save(parsed.botId);
      await sendMessageComplete(
        api,
        message,
        `Bot ${parsed.botName}: đã ${cache.notifyParentPM ? "bật" : "tắt"} thông báo tin nhắn riêng!`,
        true,
        TIME_TO_LIVE
      );
      return;
    }

    case "help": {
      const text = [
        "Hướng dẫn sử dụng MyBot",
        `• ${prefix}${aliasCommand} qrlogin: Đăng ký hoặc cập nhật bot qua mã QR`,
        `• ${prefix}${aliasCommand} create imei cookie: Đăng ký hoặc cập nhật bot thủ công (dùng trong tin riêng)`,
        `• ${prefix}${aliasCommand} active: Khởi chạy bot của bạn`,
        `• ${prefix}${aliasCommand} restart: Khởi động lại bot của bạn`,
        `• ${prefix}${aliasCommand} shutdown: Tắt bot của bạn`,
        `• ${prefix}${aliasCommand} info: Xem thông tin và thời hạn bot`,
      ].join("\n");
      await sendMessageComplete(api, message, text, false, TIME_TO_LIVE);
      return;
    }

    case "manager": {
      if (!adminFlag) {
        await sendMessageInsufficientAuthority(api, message, "Bạn không có quyền sử dụng lệnh này!");
        return;
      }
      const text = [
        "Lệnh quản trị MyBot",
        `• ${prefix}${aliasCommand} list: Danh sách bot và index`,
        `• ${prefix}${aliasCommand} prefix [ID/index]: Xem prefix của người thuê`,
        `• ${prefix}${aliasCommand} approve <ID/index> <thời hạn|-1>: Duyệt và cấp hạn`,
        `• ${prefix}${aliasCommand} addtime <ID/index> <thời hạn|-1>: Cộng thêm hạn`,
        `• ${prefix}${aliasCommand} subtime <ID/index> <thời hạn>: Trừ hạn`,
        `• ${prefix}${aliasCommand} settime <ID/index> <thời hạn|-1>: Đặt lại hạn`,
        `• ${prefix}${aliasCommand} reject <ID/index>: Từ chối bot`,
        `• ${prefix}${aliasCommand} remove <ID/index>: Xóa vĩnh viễn bot`,
        `• ${prefix}${aliasCommand} active <index|all>: Bật 1 bot hoặc bật toàn bộ`,
        `• ${prefix}${aliasCommand} restart <index>: Khởi động lại bot`,
        `• ${prefix}${aliasCommand} shutdown <index>: Tắt bot`,
        `• ${prefix}${aliasCommand} detail <index>: Xem chi tiết bot`,
        `• ${prefix}${aliasCommand} blockcmd <ID/index,...> <lệnh>: Chặn hoặc bỏ chặn lệnh`,
        `• ${prefix}${aliasCommand} blocklenh <ID/index,...|all> <all|off|lệnh>: Khóa toàn bộ hoặc từng lệnh`,
        `• ${prefix}${aliasCommand} addlenh <ID/index,...> <lệnh>: Cấp phép lệnh được dùng khi khóa`,
        `• ${prefix}${aliasCommand} listlenh [ID/index]: Xem các lệnh bot được phép dùng`,
        `• ${prefix}${aliasCommand} notifypm <ID/index> [on|off]: Bật hoặc tắt notifypm`,
        `• ${prefix}${aliasCommand} set <prefix|nameserver> <giá trị>: Đổi cấu hình Bot Chính`,
      ].join("\n");
      await sendMessageComplete(api, message, text, false, TIME_TO_LIVE);
      return;
    }

    default: {
      await sendMessageComplete(
        api,
        message,
        `Lệnh chưa đúng. Chat "${prefix + aliasCommand}" để xem hướng dẫn.`,
        true,
        TIME_TO_LIVE
      );
    }
  }
}
