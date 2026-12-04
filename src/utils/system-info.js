import os from "node:os";

/** Formats seconds into compact Vietnamese duration like "1g 5p 12s". */
export function formatDurationVN(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}g`);
  if (m) parts.push(`${m}p`);
  parts.push(`${rem}s`);
  return parts.join(" ");
}

/** Human-readable runtime platform label without heavy canvas dependencies. */
export function platformLabel() {
  if (process.env.TERMUX_VERSION || process.platform === "android") {
    return `Termux Android (${process.arch})`;
  }
  if (process.platform === "win32") return `Windows (${process.arch})`;
  return `${os.type()} (${process.arch})`;
}

/** Current resident set memory usage in MB (rounded to 0.1 MB). */
export function currentRamMB() {
  return Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
}
