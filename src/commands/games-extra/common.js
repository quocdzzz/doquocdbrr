// Shared helpers for the EXTRA game pack (new games only — never edits legacy game files).
import {
  changeCoins,
  fmtCoins,
  getPlayer,
  parseBet,
  requireRegisteredPlayer,
  rewardIfRegistered,
} from "../../database/game.js";
import { getSetting, setSetting } from "../../database/db.js";

export { changeCoins, fmtCoins, getPlayer, parseBet, requireRegisteredPlayer, rewardIfRegistered };

export const SUITS = ["♠️", "♣️", "♦️", "♥️"];
export const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

export const rand = (n) => Math.floor(Math.random() * n);
export const pick = (arr) => arr[rand(arr.length)];

/** Unbiased Fisher-Yates shuffle (returns a new array). */
export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Weighted pick: items = [{ w: number, ... }] */
export function weightedPick(items) {
  const total = items.reduce((s, it) => s + it.w, 0);
  let r = Math.random() * total;
  for (const it of items) {
    r -= it.w;
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

export const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
export const stripAccents = (s) =>
  norm(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9 ]/g, "").trim();

export const vnd = (n) => Math.trunc(Number(n || 0)).toLocaleString("vi-VN");

/** Registered-only bet resolver. Throws user-friendly errors (caught by the bot's runSafely). */
export async function resolveBet(ctx, betArg, defaultBet = 1000, gameLabel = "Trò chơi này") {
  const player = await requireRegisteredPlayer(ctx.uid, ctx.name, ctx.prefix, gameLabel);
  const bet = betArg ? parseBet(betArg, player.coins, 100) : Math.min(defaultBet, player.coins);
  if (!bet || bet < 100) throw new Error(`Mức cược không hợp lệ (tối thiểu 100 VNĐ, bạn có ${fmtCoins(player.coins)}).`);
  if (bet > player.coins) throw new Error(`Bạn không đủ tiền VNĐ (hiện có ${fmtCoins(player.coins)}).`);
  return { player, bet };
}

export function formatFreeReward(res, prefix = "!") {
  if (res?.registered && res.reward > 0) return `• Thưởng tài khoản game: +${fmtCoins(res.reward)} | Số dư: ${fmtCoins(res.coins)}`;
  return `• Mini-game miễn phí! (Gõ ${prefix}dangky để tích lũy tiền VNĐ & đua top)`;
}

/** In-memory per-key cooldown. Returns ms remaining (0 = ready, and marks it used). */
const cooldowns = new Map();
export function takeCooldown(key, ms) {
  const now = Date.now();
  const last = cooldowns.get(key) || 0;
  if (now - last < ms) return ms - (now - last);
  cooldowns.set(key, now);
  return 0;
}
export const fmtWait = (ms) => {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s} giây`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} phút ${s % 60} giây`;
  return `${Math.floor(m / 60)} giờ ${m % 60} phút`;
};

/** Session store with auto-expiry (keeps RAM low on phones). */
export function sessionStore(ttlMs = 20 * 60_000) {
  const m = new Map();
  setInterval(() => {
    const cutoff = Date.now() - ttlMs;
    for (const [k, v] of m) if ((v?.ts || 0) < cutoff) m.delete(k);
  }, 5 * 60_000).unref();
  return m;
}

/**
 * Persistent per-user JSON state for extra RPG games, stored in the settings table
 * (key `xg_<game>_<uid>`) so no DB schema change is needed.
 * Falls back to RAM if DB is unavailable (e.g. tests).
 */
const memState = new Map();
export async function loadState(game, uid, fallback) {
  const key = `xg_${game}_${uid}`;
  try {
    const v = await getSetting(key, null);
    if (v && typeof v === "object") return v;
  } catch {
    if (memState.has(key)) return memState.get(key);
  }
  return typeof fallback === "function" ? fallback() : structuredClone(fallback);
}
export async function saveState(game, uid, value) {
  const key = `xg_${game}_${uid}`;
  try {
    await setSetting(key, value);
  } catch {
    memState.set(key, value);
  }
}
/** Global (server-wide) JSON state, e.g. slot jackpot, stock prices, lottery tickets. */
export async function loadGlobal(name, fallback) {
  return loadState("global", name, fallback);
}
export async function saveGlobal(name, value) {
  return saveState("global", name, value);
}

/** Players' display name helper. */
export const nameOf = (ctx) => ctx.name || ctx.uid;
export const mentionUid = (ctx) => {
  const m = ctx.message?.data?.mentions?.[0];
  return m?.uid ? String(m.uid) : null;
};
