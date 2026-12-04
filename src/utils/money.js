export function formatMoney(value) {
  return `${Number(value).toLocaleString("vi-VN")}đ`;
}

/**
 * Shortens money amounts using Vietnamese units: trăm, nghìn, triệu, tỷ, nghìn tỷ.
 * Examples: 500 -> "5 trăm", 50000 -> "50 nghìn", 1450000 -> "1,45 triệu", 2500000000 -> "2,5 tỷ".
 */
export function formatShortMoney(value) {
  const num = Math.trunc(Number(value || 0));
  if (!Number.isFinite(num) || num === 0) return "0";
  const sign = num < 0 ? "-" : "";
  const abs = Math.abs(num);
  const fmtUnit = (val, unit) => {
    const rounded = Math.round(val * 100) / 100;
    const s = String(rounded).replace(/\.0+$|(\.\d*[1-9])0+$/, "$1").replace(".", ",");
    return `${sign}${s} ${unit}`;
  };
  if (abs >= 1_000_000_000_000) return fmtUnit(abs / 1_000_000_000_000, "nghìn tỷ");
  if (abs >= 1_000_000_000) return fmtUnit(abs / 1_000_000_000, "tỷ");
  if (abs >= 1_000_000) return fmtUnit(abs / 1_000_000, "triệu");
  if (abs >= 1_000) return fmtUnit(abs / 1_000, "nghìn");
  if (abs >= 100) return fmtUnit(abs / 100, "trăm");
  return `${sign}${abs}`;
}

/** "50000", "50k", "1.5tr", "2m" -> integer VND, or null if invalid. */
export function parseMoney(text) {
  const match = /^(\d+(?:[.,]\d+)?)\s*(k|tr|m|đ|d|vnd)?$/i.exec(String(text ?? "").trim().replace(/\.(?=\d{3}\b)/g, ""));
  if (!match) return null;
  const unit = { k: 1e3, tr: 1e6, m: 1e6 }[match[2]?.toLowerCase()] || 1;
  const value = Math.round(Number(match[1].replace(",", ".")) * unit);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** "30s", "15m", "24h", "7d" -> ms; "-1" -> -1 (unlimited); null if invalid. */
export function parseDuration(text) {
  const input = String(text ?? "").trim().toLowerCase();
  if (input === "-1") return -1;
  const match = /^(\d+(?:\.\d+)?)\s*([smhd])$/.exec(input);
  const ms = match && Number(match[1]) * { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2]];
  return Number.isSafeInteger(ms) && ms > 0 ? ms : null;
}

export function formatExpiry(expiresAt, now = Date.now()) {
  if (expiresAt === -1) return "Vĩnh viễn";
  const left = expiresAt - now;
  if (left <= 0) return "Hết hạn";
  const days = Math.floor(left / 86_400_000), hours = Math.floor((left % 86_400_000) / 3_600_000);
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  const until = new Date(expiresAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  return `${days ? `${days} ngày ` : ""}${hours ? `${hours} giờ ` : ""}${!days ? `${minutes} phút` : ""}`.trim() + ` (đến ${until})`;
}
