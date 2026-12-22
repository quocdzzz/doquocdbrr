import { deleteSentMessage } from "../chat-style/chat-style.js";
import { removeMention } from "./format-util.js";

const DEFAULT_TTL_MS = 3 * 60_000;

/** Extracts clean text from a Zalo message with @mentions and invisible chars stripped. */
export function extractChoiceText(message, raw = "") {
  const base = typeof message?.data?.msg === "string"
    ? removeMention(message)
    : String(raw || "");
  return base.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
}

/** Parses one or more 1-based choice numbers (e.g. "1 3 2 5") in user order. Returns [] if invalid. */
export function parseChoiceNumbers(message, raw = "", maxItems = 20) {
  const text = extractChoiceText(message, raw);
  if (!text) return [];
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (!parts.length) return [];
  const nums = [];
  for (const part of parts) {
    if (!/^\d{1,2}$/.test(part)) return [];
    const n = Number(part);
    if (n < 1 || n > maxItems) return [];
    nums.push(n);
  }
  return nums;
}

/** Parses a 1-based choice number (1..maxItems) from a message (ignoring @mentions). Returns 0 if invalid. */
export function parseChoiceNumber(message, raw = "", maxItems = 10) {
  const nums = parseChoiceNumbers(message, raw, maxItems);
  return nums.length === 1 ? nums[0] : 0;
}

/**
 * Creates a reusable number-selection store for search commands (TikTok, SoundCloud, etc.).
 * Automatically removes @mentions when checking/consuming replies and deletes the previous
 * search-result message once the user picks valid number(s).
 */
export function createChoicePicker({ ttlMs = DEFAULT_TTL_MS, allowMulti = false } = {}) {
  const store = new Map(); // `${botId}:${threadId}:${uid}` -> { items, sentResult, at, ...extra }

  const keyOf = (api, message) =>
    `${api?.getBotId?.() || ""}:${message?.threadId || ""}:${message?.data?.uidFrom || ""}`;

  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of store) {
      if (now - v.at > ttlMs) store.delete(k);
    }
  }, ttlMs).unref?.();

  function set(api, message, items, extra = {}) {
    if (!Array.isArray(items) || !items.length) return;
    store.set(keyOf(api, message), {
      items,
      sentResult: extra.sentResult || null,
      ...extra,
      at: Date.now(),
    });
  }

  function isPicking(api, message, raw = "") {
    const key = keyOf(api, message);
    const entry = store.get(key);
    if (!entry) return false;
    if (Date.now() - entry.at > ttlMs) {
      store.delete(key);
      return false;
    }
    const nums = allowMulti
      ? parseChoiceNumbers(message, raw, entry.items.length)
      : (() => { const n = parseChoiceNumber(message, raw, entry.items.length); return n ? [n] : []; })();
    return nums.length > 0;
  }

  async function consume(ctx, raw = "") {
    const key = keyOf(ctx.api, ctx.message);
    const entry = store.get(key);
    if (!entry) return null;
    if (Date.now() - entry.at > ttlMs) {
      store.delete(key);
      return null;
    }
    const nums = allowMulti
      ? parseChoiceNumbers(ctx.message, raw, entry.items.length)
      : (() => { const n = parseChoiceNumber(ctx.message, raw, entry.items.length); return n ? [n] : []; })();
    if (!nums.length) return null;
    store.delete(key);

    if (entry.sentResult) {
      deleteSentMessage(ctx.api, ctx.message, entry.sentResult).catch(() => {});
    }
    const items = nums.map((n) => entry.items[n - 1]);
    return {
      item: items[0],
      index: nums[0] - 1,
      items,
      indices: nums.map((n) => n - 1),
      entry,
    };
  }

  return { set, isPicking, consume };
}
