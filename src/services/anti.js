// Anti-link and anti-spam for groups, ported from the old botzalo (service-nph/anti-service/anti-link.js,
// anti-spam.js, anti-link-window.js). They act only where the bot is a group admin, and never on group
// admins, bot admins or the owner.
import { MessageMention, MessageType } from "../api-zalo/index.js";
import { createCanvas, loadImage } from "canvas";
import jsQR from "jsqr";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { findLinks, isLinkAllowed } from "./link-detector.js";
import { getGroupSettings, updateGroupSettings, getGroupInfo, groupAdmins, getUserInfoData } from "./group-settings.js";
import { createBlockSpamImage, createBlockSpamLinkImage, clearImagePath } from "../utils/event-image.js";

export const ANTI_LINK_LIMIT = 3;
const ANTI_LINK_WINDOW_MS = 24 * 3_600_000;

/** Link times inside the last 24 h plus the new ones; more than ANTI_LINK_LIMIT means block. */
export function updateAntiLinkWindow(existingTimes, addedCount = 1, now = Date.now()) {
  const times = (Array.isArray(existingTimes) ? existingTimes : []).filter((t) => Number.isFinite(t) && t > now - ANTI_LINK_WINDOW_MS && t <= now);
  for (let i = 0; i < Math.max(0, Math.floor(Number(addedCount) || 0)) && times.length <= ANTI_LINK_LIMIT; i++) times.push(now);
  const recent = times.slice(-(ANTI_LINK_LIMIT + 1));
  return { times: recent, count: recent.length, exceeded: recent.length > ANTI_LINK_LIMIT };
}

// Texts a member actually typed: a file name, a contact card or a GIF address is not a link they sent.
function linkTexts(message) {
  const { content, msg, msgType } = message.data;
  if (msgType === "share.file") return [];
  if (msgType === "chat.recommended" && content?.action && !String(content.action).includes("link")) return [];
  return [...new Set([msg, typeof content === "string" ? content : null, content?.title, content?.caption, content?.text, content?.description,
    msgType === "chat.recommended" ? content?.href : null].filter((v) => typeof v === "string" && v.trim()))];
}

const imageUrls = (message) => [...new Set([message.data.content?.href,
  ...(Array.isArray(message.data.attachments) ? message.data.attachments.map((a) => a?.href) : [])]
  .filter((u) => typeof u === "string" && /^https:\/\//i.test(u)))];

const QR_MAX_BYTES = 20 * 1024 * 1024;
const QR_MAX_SIDE = 1600; // larger photos are scaled down: QR stays readable and decoding stays fast

/** Text of the first QR code in the image at url, or "" (also on any download/decode error). */
export async function scanQr(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok || Number(res.headers.get("content-length") || 0) > QR_MAX_BYTES) return "";
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > QR_MAX_BYTES) return "";
    const image = await loadImage(buffer);
    if (image.width * image.height > 40_000_000) return "";
    const scale = Math.min(1, QR_MAX_SIDE / Math.max(image.width, image.height));
    const w = Math.max(1, Math.round(image.width * scale)), h = Math.max(1, Math.round(image.height * scale));
    const ctx = createCanvas(w, h).getContext("2d");
    ctx.drawImage(image, 0, 0, w, h);
    return jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data || "";
  } catch {
    return "";
  }
}

const deleteMessage = (api, message) => api.deleteMessage(message, false).then(() => true, (error) => {
  console.error(`[Anti] Không xoá được tin ${message.data.msgId}: ${error.message}`);
  return false;
});

async function sendBlockImage(api, message, make) {
  let imagePath = null;
  try {
    const info = await getGroupInfo(api, message.threadId);
    const user = await getUserInfoData(api, message.data.uidFrom, message.data);
    const bot = await getUserInfoData(api, api.getBotId());
    imagePath = await make(user, info?.name || "", info?.type, user.gender, bot.name || "Bot");
    await sendMessageImageNotQuote(api, { message: "" }, message.threadId, imagePath, 86400000, true);
  } catch (error) {
    console.error("[Anti] Lỗi gửi ảnh chặn:", error.message);
  } finally {
    await clearImagePath(imagePath);
  }
}

const recentBlocks = new Set(); // "bot:group:uid" while a block is in progress, so a burst blocks once

async function blockMember(api, message) {
  const key = `${api.getBotId()}:${message.threadId}:${message.data.uidFrom}`;
  if (recentBlocks.has(key)) return false;
  recentBlocks.add(key);
  setTimeout(() => recentBlocks.delete(key), 5000);
  try {
    await api.blockUsers(String(message.threadId), [String(message.data.uidFrom)]);
    return true;
  } catch (error) {
    console.error(`[Anti] Không chặn được ${message.data.dName}: ${error.message}`);
    return false;
  }
}

// ---------- anti-link

async function antiLink(api, message, settings) {
  const threadId = String(message.threadId);
  const senderId = String(message.data.uidFrom);
  const senderName = String(message.data.dName || senderId);
  const allowed = Array.isArray(settings.whiteLinks) ? settings.whiteLinks : [];
  const links = linkTexts(message).flatMap((text) => findLinks(text)).filter((link) => !isLinkAllowed(link, allowed));
  // A preview card repeats its address in the title, description and href.
  const isCard = message.data.msgType === "chat.recommended";
  let count = new Set(links.map((l) => (isCard ? l.host : l.key))).size;
  // Advertising contact cards carry no real link, so the card itself counts.
  if (!count && isCard && message.data.content?.action === "recommened.user") count = 1;
  // A link hidden in a QR code inside a photo, like the old bot.
  if (!count && message.data.msgType === "chat.photo") {
    for (const url of imageUrls(message)) {
      count = findLinks(await scanQr(url)).filter((link) => !isLinkAllowed(link, allowed)).length;
      if (count) break;
    }
  }
  if (!count) return false;
  if (!(await deleteMessage(api, message))) return true;

  const violations = settings.linkViolations || {};
  const window = updateAntiLinkWindow(violations[senderId]?.times, count);
  if (window.exceeded) {
    if (await blockMember(api, message)) {
      const { [senderId]: _, ...rest } = violations;
      await updateGroupSettings(api, threadId, { linkViolations: rest });
      const caption = `NHÓM KHÔNG CHO PHÉP QUẢNG CÁO\n${senderName} đã gửi ${window.count} link trong 24 giờ (quá giới hạn ${ANTI_LINK_LIMIT} link) và đã bị bot cấm khỏi nhóm.`;
      await api.sendMessage({ msg: caption, mentions: [MessageMention(senderId, senderName.length, caption.indexOf(senderName))], ttl: 86400000 }, threadId, MessageType.GroupMessage).catch(() => {});
      if (settings.enableBlockImage) await sendBlockImage(api, message, createBlockSpamLinkImage);
    }
    return true;
  }
  await updateGroupSettings(api, threadId, { linkViolations: { ...violations, [senderId]: { name: senderName, times: window.times } } });
  const caption = window.count === 2
    ? `Cảnh cáo ${senderName}!\nGửi quá ${ANTI_LINK_LIMIT} link trong 24 giờ sẽ bị cấm khỏi nhóm.`
    : `Cảnh cáo ${senderName}!\nNhóm không cho phép gửi link này.`;
  await api.sendMessage({ msg: caption, mentions: [MessageMention(senderId, senderName.length, "Cảnh cáo ".length)], quote: message, ttl: 300000 }, threadId, MessageType.GroupMessage).catch(() => {});
  return true;
}

// ---------- anti-spam

const MESSAGE_THRESHOLD = 5;
const TIME_WINDOW = 3000;
const REPEAT_THRESHOLD = 5;
const REPEAT_WINDOW = 15000;
const WARNING_RESET_TIME = 30 * 60_000;
const history = new Map(); // "bot:group:uid" -> [{ time, text, message }]
const warnings = new Map(); // "bot:group:uid" -> { count, last }

setInterval(() => {
  const now = Date.now();
  for (const [key, list] of history) if (!list.some((m) => now - m.time <= REPEAT_WINDOW)) history.delete(key);
  for (const [key, w] of warnings) {
    const drop = Math.floor((now - w.last) / WARNING_RESET_TIME);
    if (drop > 0) { w.count = Math.max(0, w.count - drop); w.last = now; }
    if (!w.count) warnings.delete(key);
  }
}, 60_000).unref();

function normalizeContent(content) {
  if (typeof content === "string") return content.trim();
  if (!content) return "";
  const text = content.title || content.text || content.caption || content.description || content.message;
  if (text) return String(text);
  // Keep "id": it is what tells different stickers of one pack apart (5 different stickers are not spam).
  const { timestamp, time, date, ...rest } = content;
  return JSON.stringify(rest);
}

function similarity(a, b) {
  a = a.toLowerCase().trim();
  b = b.toLowerCase().trim();
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  // shortcut: long texts compare by equality only (old bot moved them to a worker pool), fine for chat spam.
  if (a.length * b.length > 65_536) return 0;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return 1 - dp[a.length][b.length] / Math.max(a.length, b.length);
}

/** "RAPID" (5 messages in 3 s), "REPEATED" (5 near-identical in 15 s) or null. */
export function spamType(entries, now = Date.now()) {
  const rapid = entries.filter((m) => now - m.time <= TIME_WINDOW);
  if (rapid.length >= MESSAGE_THRESHOLD && rapid.at(-1).time - rapid[0].time < TIME_WINDOW) return "RAPID";
  const counts = [];
  for (const m of entries.filter((e) => now - e.time <= REPEAT_WINDOW)) {
    if (!m.text) continue;
    const same = counts.find((c) => similarity(m.text, c.text) > 0.8);
    if (same && ++same.count >= REPEAT_THRESHOLD) return "REPEATED";
    if (!same) counts.push({ text: m.text, count: 1 });
  }
  return null;
}

async function antiSpam(api, message) {
  const threadId = String(message.threadId);
  const senderId = String(message.data.uidFrom);
  const senderName = String(message.data.dName || senderId);
  const key = `${api.getBotId()}:${threadId}:${senderId}`;
  if (recentBlocks.has(key)) return true;
  const now = Date.now();
  const time = Number(message.data.ts) || now;
  const list = (history.get(key) || []).filter((m) => now - m.time <= REPEAT_WINDOW);
  // A photo album arrives as one message per photo: count the album once.
  const album = message.data.content?.params ? (() => { try { return JSON.parse(message.data.content.params).group_layout_id; } catch { return null; } })() : null;
  if (album && list.some((m) => m.album === album)) return false;
  list.push({ time, text: normalizeContent(message.data.content), message, album });
  history.set(key, list);
  const type = spamType(list, now);
  if (!type) return false;

  const w = warnings.get(key) || { count: 0, last: now };
  w.count = Math.max(0, w.count - Math.floor((now - w.last) / WARNING_RESET_TIME)) + 1;
  w.last = now;
  warnings.set(key, w);
  if (w.count < 3) {
    let caption = type === "REPEATED" ? `Cảnh cáo ${senderName}!\nĐừng gửi lặp lại một nội dung.` : `Cảnh cáo ${senderName}!\nBạn nhắn quá nhanh, chậm lại chút nhé.`;
    if (w.count === 2) {
      caption = type === "REPEATED"
        ? `Cảnh cáo ${senderName}!\nLần nhắc thứ 2 rồi, gửi lặp tiếp sẽ bị chặn khỏi nhóm.`
        : `Cảnh cáo ${senderName}!\nLần nhắc thứ 2 rồi, nhắn dồn tiếp sẽ bị chặn khỏi nhóm.`;
    }
    await api.sendMessage({ msg: caption, mentions: [MessageMention(senderId, senderName.length, "Cảnh cáo ".length)], ttl: 8000 }, threadId, MessageType.GroupMessage).catch(() => {});
    return false;
  }

  warnings.delete(key);
  history.delete(key);
  if (await blockMember(api, message)) await sendBlockImage(api, message, createBlockSpamImage);
  // Remove the burst that triggered the block (at most the last 50).
  for (const entry of list.slice(-50)) await deleteMessage(api, entry.message);
  return true;
}

const botRateHistory = new Map(); // "bot:group:uid" -> number[]
const botReplyStrikes = new Map(); // "bot:group:uid" -> number[]
const lastGroupCommand = new Map(); // "bot:group" -> { uid, at }

export const isBotDisplayName = (name) =>
  /\[\s*bot\s*\]|\bbot[\s_-]*zalo\b|\bzalo[\s_-]*bot\b|\bmybot\b|\bbot\s*$/i.test(String(name || "").trim());

function isBotLikeMessage(text) {
  const s = String(text || "");
  if (!s) return false;
  return /\b(?:danh sách lệnh|cú pháp:|không có quyền sử dụng lệnh|lệnh chưa đúng|vui lòng sử dụng:|prefix:)\b/i.test(s);
}

function recordGroupCommandIfAny(botId, threadId, senderId, text, now) {
  const s = String(text || "").trim();
  if (/^[!./^#$?]\S+/.test(s)) {
    lastGroupCommand.set(`${botId}:${threadId}`, { uid: senderId, at: now });
  }
}

async function antiBot(api, message) {
  const botId = String(api.getBotId());
  const threadId = String(message.threadId);
  const senderId = String(message.data.uidFrom);
  const senderName = String(message.data.dName || senderId);
  const now = Date.now();
  const key = `${botId}:${threadId}:${senderId}`;
  const text = linkTexts(message).join("\n");

  const times = (botRateHistory.get(key) || []).filter((t) => now - t < 5000).concat(now);
  botRateHistory.set(key, times);
  const machineBurst = times.length >= 4 && times.slice(-4).every((t, i, arr) => i === 0 || t - arr[i - 1] < 350);

  const lastCmd = lastGroupCommand.get(`${botId}:${threadId}`);
  const isFastReplyToCmd = Boolean(lastCmd && lastCmd.uid !== senderId && now - lastCmd.at <= 3000);
  const botText = isBotLikeMessage(text);
  const botName = isBotDisplayName(senderName);

  let detected = machineBurst || (botName && botText);
  if (!detected && isFastReplyToCmd) {
    if (botText || botName) {
      detected = true;
    } else if (text.length > 20 || text.includes("\n")) {
      const strikes = (botReplyStrikes.get(key) || []).filter((t) => now - t < 120_000).concat(now);
      botReplyStrikes.set(key, strikes);
      if (strikes.length >= 2) detected = true;
    }
  }

  if (!detected) return false;

  botRateHistory.delete(key);
  botReplyStrikes.delete(key);
  await deleteMessage(api, message);
  const blocked = await blockMember(api, message);
  if (blocked) {
    await api.sendMessage(
      { msg: `🚫 AntiBot: Đã chặn ${senderName} vì phát hiện hành vi bot tự động trong nhóm.`, ttl: 15000 },
      threadId,
      MessageType.GroupMessage
    ).catch(() => {});
  }
  return true;
}

async function antiMute(api, message, settings) {
  const muted = settings.mutedUsers;
  if (!muted || typeof muted !== "object") return false;
  const senderId = String(message.data.uidFrom);
  const entry = muted[senderId];
  if (!entry) return false;
  if (entry.until && Date.now() >= Number(entry.until)) {
    const { [senderId]: _, ...rest } = muted;
    await updateGroupSettings(api, message.threadId, { mutedUsers: rest });
    return false;
  }
  await deleteMessage(api, message);
  return true;
}

/**
 * Runs the filters switched on for this group. Returns true when the message was handled
 * (deleted / sender blocked) and must not reach commands or chat.
 * roleOf(uid) -> "user" | "admin" | "owner" (bot roles).
 */
export async function runAntis(api, message, roleOf) {
  const settings = await getGroupSettings(api, message.threadId);
  const hasMuted = settings.mutedUsers && Object.keys(settings.mutedUsers).length > 0;
  if (!hasMuted && !settings.removeLinks && !settings.antiSpam && !settings.antiBot) return false;
  const botId = String(api.getBotId());
  const senderId = String(message.data.uidFrom);
  if (settings.antiBot) {
    recordGroupCommandIfAny(botId, String(message.threadId), senderId, linkTexts(message).join("\n"), Date.now());
  }
  const info = await getGroupInfo(api, message.threadId);
  const admins = groupAdmins(info);
  if (!admins.includes(botId) || admins.includes(senderId)) return false;
  if ((await roleOf(senderId)) !== "user") return false;
  if (hasMuted && (await antiMute(api, message, settings))) return true;
  if (settings.antiBot && (await antiBot(api, message))) return true;
  if (settings.removeLinks && (await antiLink(api, message, settings))) return true;
  if (settings.antiSpam && (await antiSpam(api, message))) return true;
  return false;
}
