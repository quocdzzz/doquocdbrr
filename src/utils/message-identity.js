import { removeMention } from "./format-util.js";

// Listener events retain isSelf even when Zalo rewrites the outgoing UID.
export function isOwnMessage(api, message) {
  if (message?.isSelf === true) return true;
  const senderId = String(message?.data?.uidFrom ?? "").trim();
  if (senderId === "0") return true;
  const botId = String(api?.getBotId?.() ?? "").trim();
  return Boolean(senderId && botId && senderId === botId);
}

const outgoingMessages = new WeakMap();
const OUTGOING_TTL_MS = 10 * 60 * 1000;
const MAX_OUTGOING_MESSAGES = 10000;

// Register before sending: the listener can receive the echo before HTTP completes.
export function rememberOutgoingMessage(api, clientId, now = Date.now()) {
  if (!api || clientId == null) return;
  let messages = outgoingMessages.get(api);
  if (!messages) outgoingMessages.set(api, messages = new Map());
  const key = String(clientId);
  messages.delete(key);
  messages.set(key, now);
  for (const [id, sentAt] of messages) {
    if (now - sentAt < OUTGOING_TTL_MS && messages.size <= MAX_OUTGOING_MESSAGES) break;
    messages.delete(id);
  }
}

const MAX_OWN_MENU_REPLY_LENGTH = 200;
const baseId = (value) => String(value ?? "").trim().replace(/_\d+$/, "");

// The owner types on the bot's own account (the leader on the main bot, a renter on
// the nick they linked by QR), so those messages are "own" messages. Accept what a
// person typed there; drop the bot's own echoes.
export function shouldIgnoreOwnCommand(api, message, prefix, now = Date.now()) {
  if (!isOwnMessage(api, message)) return false;
  // Bot không dùng dấu lệnh (prefix rỗng): mọi tin chủ nick tự gõ đều tới bộ định tuyến lệnh.
  // shortcut: chống lặp dựa vào ttl và sổ tin đã gửi của sendMessage; nếu thêm đường gửi chữ khác thì phải ghi sổ ở đó.
  if (typeof prefix !== "string") return true;
  // TTL is set on many automatic replies, including echoes from before a restart.
  if (Number(message?.data?.ttl) > 0) return true;
  const sentAt = outgoingMessages.get(api)?.get(String(message?.data?.cliMsgId));
  if (sentAt !== undefined && now - sentAt < OUTGOING_TTL_MS) return true;

  const content = message?.data?.content;
  const quote = message?.data?.quote;
  // Replying to media makes content an object; without a quote it is an attachment echo.
  if (typeof content !== "string" && !quote) return true;
  // Match the text the router matches: a leading @tag or a reply must not hide the prefix.
  if (removeMention(message).trim().startsWith(prefix)) return false;
  // No prefix: only a short typed answer to one of the bot's own menus ("1", "kick", "2 -> !lệnh").
  const text = typeof content === "string" ? content.trim() : "";
  if (!text || text.length > MAX_OWN_MENU_REPLY_LENGTH) return true;
  if (quote && baseId(quote.ownerId) !== "" && baseId(quote.ownerId) === baseId(api.getBotId())) return false;
  // Bare answer without a reply ("1" after a search): only while a selection is waiting for it.
  return !pendingOwnInputChecks.some((check) => {
    try {
      return Boolean(check(api, message));
    } catch {
      return false;
    }
  });
}

const pendingOwnInputChecks = [];
// Features that wait for a bare typed answer register a check here, so the
// leader's own account can answer them without opening the gate to all own chat.
export function registerPendingOwnInput(check) {
  pendingOwnInputChecks.push(check);
}
