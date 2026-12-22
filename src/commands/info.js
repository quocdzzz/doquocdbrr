import dns from "node:dns/promises";
import crypto from "node:crypto";
import { readConfig } from "../utils/io-json.js";
import { assertSafeUrl, extractQuotedText, fetchJson, fetchText, isPrivateIp, pick, sendRemoteImage, stripHtml } from "../services/net-safe.js";
import { addFbWatch, extractFbTargets, formatFbElapsed, formatFbTimestamp, getFbWatchList, removeFbWatch } from "../services/fb-watch.js";

// --- Exact Vietnamese Lunar Calendar converter (Ho Ngoc Duc algorithm, UTC+7) ---
const PI = Math.PI;
const INT = (d) => Math.floor(d);
function jdFromDate(dd, mm, yy) {
  const a = INT((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  let jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - INT(y / 100) + INT(y / 400) - 32045;
  if (jd < 2299161) jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083;
  return jd;
}
function newMoon(k) {
  const T = k / 1236.85, T2 = T * T, T3 = T2 * T, dr = PI / 180;
  let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr) - 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr)) - 0.0074 * Math.sin(dr * (M - Mpr));
  C1 = C1 + 0.0004 * Math.sin(dr * (2 * F + M)) - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 = C1 + 0.0010 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
  const deltat = T < -11 ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3 : -0.000278 + 0.000265 * T + 0.000262 * T2;
  return Jd1 + C1 - deltat;
}
function sunLongitude(jdn) {
  const T = (jdn - 2451545.0) / 36525, T2 = T * T, dr = PI / 180;
  const M = 357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.914600 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.000290 * Math.sin(dr * 3 * M);
  let L = (L0 + DL) * dr;
  L -= PI * 2 * INT(L / (PI * 2));
  return L;
}
const getNewMoonDay = (k, tz) => INT(newMoon(k) + 0.5 + tz / 24);
const getSunLongitude = (dayNumber, tz) => INT((sunLongitude(dayNumber - 0.5 - tz / 24) / PI) * 6);
function getLunarMonth11(yy, tz) {
  const off = jdFromDate(31, 12, yy) - 2415021;
  const k = INT(off / 29.530588853);
  let nm = getNewMoonDay(k, tz);
  if (getSunLongitude(nm, tz) >= 9) nm = getNewMoonDay(k - 1, tz);
  return nm;
}
function getLeapMonthOffset(a11, tz) {
  const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0, i = 1, arc = getSunLongitude(getNewMoonDay(k + i, tz), tz);
  do {
    last = arc;
    i++;
    arc = getSunLongitude(getNewMoonDay(k + i, tz), tz);
  } while (arc !== last && i < 14);
  return i - 1;
}
export function solarToLunar(dd, mm, yy, tz = 7) {
  const dayNumber = jdFromDate(dd, mm, yy);
  const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
  let monthStart = getNewMoonDay(k + 1, tz);
  if (monthStart > dayNumber) monthStart = getNewMoonDay(k, tz);
  let a11 = getLunarMonth11(yy, tz);
  let b11 = a11;
  let lunarYear;
  if (a11 >= monthStart) {
    lunarYear = yy;
    a11 = getLunarMonth11(yy - 1, tz);
  } else {
    lunarYear = yy + 1;
    b11 = getLunarMonth11(yy + 1, tz);
  }
  const lunarDay = dayNumber - monthStart + 1;
  const diff = INT((monthStart - a11) / 29);
  let lunarLeap = 0;
  let lunarMonth = diff + 11;
  if (b11 - a11 > 365) {
    const leapMonthDiff = getLeapMonthOffset(a11, tz);
    if (diff >= leapMonthDiff) {
      lunarMonth = diff + 10;
      if (diff === leapMonthDiff) lunarLeap = 1;
    }
  }
  if (lunarMonth > 12) lunarMonth -= 12;
  if (lunarMonth >= 11 && diff < 4) lunarYear -= 1;
  return { day: lunarDay, month: lunarMonth, year: lunarYear, leap: Boolean(lunarLeap), jd: dayNumber };
}

const CAN = ["Giáp", "Ất", "Bính", "Đinh", "Mậu", "Kỷ", "Canh", "Tân", "Nhâm", "Quý"];
const CHI = ["Tý", "Sửu", "Dần", "Mão", "Thìn", "Tỵ", "Ngọ", "Mùi", "Thân", "Dậu", "Tuất", "Hợi"];
const HOANG_DAO = [
  "Tý (23-1), Sửu (1-3), Mão (5-7), Ngọ (11-13), Thân (15-17), Dậu (17-19)",
  "Dần (3-5), Mão (5-7), Tỵ (9-11), Thân (15-17), Tuất (19-21), Hợi (21-23)",
  "Tý (23-1), Sửu (1-3), Thìn (7-9), Tỵ (9-11), Mùi (13-15), Tuất (19-21)",
  "Tý (23-1), Dần (3-5), Mão (5-7), Ngọ (11-13), Mùi (13-15), Dậu (17-19)",
  "Dần (3-5), Thìn (7-9), Tỵ (9-11), Thân (15-17), Dậu (17-19), Hợi (21-23)",
  "Sửu (1-3), Thìn (7-9), Ngọ (11-13), Mùi (13-15), Tuất (19-21), Hợi (21-23)",
];

/** !lich [dd/mm/yyyy] */
export async function calendarCommand(ctx) {
  let dd, mm, yy;
  const m = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(ctx.args[0] || "");
  if (m) {
    dd = Number(m[1]); mm = Number(m[2]); yy = Number(m[3]);
  } else {
    const vn = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
    dd = vn.getDate(); mm = vn.getMonth() + 1; yy = vn.getFullYear();
  }
  const lunar = solarToLunar(dd, mm, yy, 7);
  const yearCanChi = `${CAN[(lunar.year + 6) % 10]} ${CHI[(lunar.year + 8) % 12]}`;
  const dayCanChi = `${CAN[(lunar.jd + 9) % 10]} ${CHI[(lunar.jd + 1) % 12]}`;
  const monthCanChi = `${CAN[(lunar.year * 12 + lunar.month + 3) % 10]} ${CHI[(lunar.month + 1) % 12]}`;
  const weekday = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"][(lunar.jd + 1) % 7];
  const gioHd = HOANG_DAO[(lunar.jd + 1) % 6];
  return ctx.ok([
    "📅 LỊCH VẠN NIÊN VIỆT NAM",
    `• Dương lịch: ${weekday}, ${String(dd).padStart(2, "0")}/${String(mm).padStart(2, "0")}/${yy}`,
    `• Âm lịch: ${lunar.day}/${lunar.month}${lunar.leap ? " (nhuận)" : ""}/${lunar.year}`,
    `• Năm: ${yearCanChi} | Tháng: ${monthCanChi} | Ngày: ${dayCanChi}`,
    `• Giờ Hoàng Đạo: ${gioHd}`,
  ].join("\n"));
}

const WMO_VI = {
  0: "Trời quang ☀️", 1: "Ít mây 🌤️", 2: "Có mây ⛅", 3: "Nhiều mây ☁️",
  45: "Sương mù 🌫️", 48: "Sương mù dày 🌫️", 51: "Mưa phùn nhẹ 🌦️", 53: "Mưa phùn 🌦️",
  55: "Mưa phùn dày 🌧️", 61: "Mưa nhẹ 🌦️", 63: "Mưa vừa 🌧️", 65: "Mưa to 🌧️",
  80: "Mưa rào nhẹ 🌦️", 81: "Mưa rào 🌧️", 82: "Mưa rào rất to ⛈️", 95: "Giông bão ⛈️", 99: "Giông mưa đá ⛈️",
};

/** !thoitiet <thành phố> */
export async function weatherCommand(ctx) {
  const city = ctx.rest.trim() || "Ho Chi Minh";
  try {
    const geo = await fetchJson(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=vi&format=json`,
      { timeoutMs: 10_000 },
    );
    const place = geo?.results?.[0];
    if (place) {
      const data = await fetchJson(
        `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`,
        { timeoutMs: 10_000 },
      );
      const cur = data.current;
      const days = (data.daily?.time || []).map(
        (d, i) => `  • ${d}: ${data.daily.temperature_2m_min[i]}°C – ${data.daily.temperature_2m_max[i]}°C (mưa ${data.daily.precipitation_probability_max[i] ?? 0}%)`,
      );
      return ctx.ok([
        `🌤️ THỜI TIẾT: ${place.name}${place.country ? `, ${place.country}` : ""}`,
        `• Hiện tại: ${cur.temperature_2m}°C (cảm giác ${cur.apparent_temperature}°C)`,
        `• Trạng thái: ${WMO_VI[cur.weather_code] || "Có mây"}`,
        `• Độ ẩm: ${cur.relative_humidity_2m}% | Gió: ${cur.wind_speed_10m} km/h`,
        `📆 Dự báo 3 ngày tới:\n${days.join("\n")}`,
      ].join("\n"));
    }
  } catch {}
  // Fallback to wttr.in when open-meteo times out
  const wttr = await fetchJson(`https://wttr.in/${encodeURIComponent(city)}?format=j1`, { timeoutMs: 10_000 }).catch(() => null);
  const cur = wttr?.current_condition?.[0];
  if (!cur) return ctx.fail(`Không tìm thấy thời tiết cho "${city}".`);
  const area = wttr.nearest_area?.[0]?.areaName?.[0]?.value || city;
  const country = wttr.nearest_area?.[0]?.country?.[0]?.value || "";
  const days = (wttr.weather || []).slice(0, 3).map(
    (d) => `  • ${d.date}: ${d.mintempC}°C – ${d.maxtempC}°C`,
  );
  return ctx.ok([
    `🌤️ THỜI TIẾT: ${area}${country ? `, ${country}` : ""}`,
    `• Hiện tại: ${cur.temp_C}°C (cảm giác ${cur.FeelsLikeC}°C)`,
    `• Trạng thái: ${cur.lang_vi?.[0]?.value || cur.weatherDesc?.[0]?.value || "Có mây"}`,
    `• Độ ẩm: ${cur.humidity}% | Gió: ${cur.windspeedKmph} km/h`,
    ...(days.length ? [`📆 Dự báo 3 ngày tới:\n${days.join("\n")}`] : []),
  ].join("\n"));
}

/** !quocgia <tên quốc gia> */
export async function countryCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}quocgia <tên quốc gia (vd: Vietnam, Japan, France)>`);
  const list = await fetchJson(`https://restcountries.com/v3.1/name/${encodeURIComponent(q)}`, { timeoutMs: 12_000 });
  const c = list?.[0];
  if (!c) return ctx.fail(`Không tìm thấy quốc gia "${q}".`);
  const currencies = Object.values(c.currencies || {}).map((x) => `${x.name} (${x.symbol || ""})`).join(", ");
  const langs = Object.values(c.languages || {}).join(", ");
  const lines = [
    `${c.flag || "🏳️"} QUỐC GIA: ${c.name?.common} (${c.name?.official})`,
    `• Thủ đô: ${(c.capital || ["Không rõ"]).join(", ")}`,
    `• Châu lục: ${c.region}${c.subregion ? ` (${c.subregion})` : ""}`,
    `• Dân số: ${Number(c.population || 0).toLocaleString("vi-VN")}`,
    `• Diện tích: ${Number(c.area || 0).toLocaleString("vi-VN")} km²`,
    `• Tiền tệ: ${currencies || "Không rõ"}`,
    `• Ngôn ngữ: ${langs || "Không rõ"}`,
    `• Mã vùng ĐT: ${(c.idd?.root || "") + (c.idd?.suffixes?.[0] || "")}`,
  ];
  if (c.flags?.png) {
    try {
      await sendRemoteImage(ctx, c.flags.png, lines.join("\n"));
      return;
    } catch {}
  }
  return ctx.ok(lines.join("\n"));
}

/** !xoso [mb|mn|mt] */
export async function lotteryCommand(ctx) {
  const region = (ctx.args[0] || "mb").toLowerCase();
  const map = {
    mb: { name: "Miền Bắc", url: "https://xskt.com.vn/rss-feed/mien-bac-xsmb.rss" },
    mn: { name: "Miền Nam", url: "https://xskt.com.vn/rss-feed/mien-nam-xsmn.rss" },
    mt: { name: "Miền Trung", url: "https://xskt.com.vn/rss-feed/mien-trung-xsmt.rss" },
  };
  const target = map[region] || map.mb;
  const xml = await fetchText(target.url, { timeoutMs: 12_000 });
  const item = /<item>([\s\S]*?)<\/item>/.exec(xml)?.[1];
  if (!item) return ctx.fail("Không lấy được kết quả xổ số lúc này.");
  const title = stripHtml(/<title>([\s\S]*?)<\/title>/.exec(item)?.[1] || "");
  const desc = stripHtml(/<description>([\s\S]*?)<\/description>/.exec(item)?.[1] || "");
  return ctx.ok(`🎰 KẾT QUẢ XỔ SỐ ${target.name.toUpperCase()}\n${title}\n\n${desc.slice(0, 1400)}`);
}

/** !giavang */
export async function goldPriceCommand(ctx) {
  try {
    const html = await fetchText("https://webgia.com/gia-vang/sjc/", {
      timeoutMs: 10_000,
      headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36" },
    });
    const rows = [];
    for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)]
        .map((c) => stripHtml(c[1]))
        .filter(Boolean);
      if (cells.length >= 3 && /sjc|vàng|nhẫn/i.test(cells.slice(0, -2).join(" "))) {
        const sell = cells.at(-1);
        const buy = cells.at(-2);
        const name = cells.at(-3);
        if (/[\d.,]+/.test(buy) && /[\d.,]+/.test(sell)) {
          rows.push(`• ${name}: Mua ${buy} | Bán ${sell}`);
        }
      }
      if (rows.length >= 8) break;
    }
    if (rows.length) {
      return ctx.ok(`🥇 GIÁ VÀNG SJC HÔM NAY\nĐơn vị: nghìn đồng/lượng\n\n${rows.join("\n")}`);
    }
  } catch {}
  try {
    const xml = await fetchText("https://sjc.com.vn/xml/tygiavang.xml", { timeoutMs: 10_000 });
    const updated = /updated="([^"]+)"/.exec(xml)?.[1] || "";
    const rows = [];
    const itemRe = /<item\s+buy="([^"]+)"\s+sell="([^"]+)"\s+type="([^"]+)"/g;
    let m;
    while ((m = itemRe.exec(xml)) && rows.length < 10) {
      rows.push(`• ${m[3]}: Mua ${m[1]} | Bán ${m[2]}`);
    }
    if (rows.length) {
      return ctx.ok(`🥇 GIÁ VÀNG SJC (${updated || "Hôm nay"})\nĐơn vị: nghìn đồng/lượng\n\n${rows.join("\n")}`);
    }
  } catch {}
  // Fallback world gold price via Binance PAXG/USDT + USD/VND rate
  const [paxg, fx] = await Promise.all([
    fetchJson("https://api.binance.com/api/v3/ticker/price?symbol=PAXGUSDT", { timeoutMs: 10_000 }),
    fetchJson("https://open.er-api.com/v6/latest/USD", { timeoutMs: 10_000 }),
  ]);
  const usdOz = Number(paxg.price);
  const vndRate = Number(fx?.rates?.VND || 25400);
  const vndLuong = Math.round((usdOz / 31.1035) * 37.5 * vndRate);
  return ctx.ok([
    "🥇 GIÁ VÀNG THẾ GIỚI (QUY ĐỔI)",
    `• Thế giới (XAU/USD): $${usdOz.toLocaleString("en-US", { maximumFractionDigits: 2 })} / oz`,
    `• Quy đổi ước tính: ~${vndLuong.toLocaleString("vi-VN")} đ / lượng (chưa gồm thuế phí SJC)`,
  ].join("\n"));
}

/** !giaxang */
export async function fuelPriceCommand(ctx) {
  try {
    const html = await fetchText("https://vnexpress.net/chu-de/gia-xang-dau-3026", { timeoutMs: 10_000 });
    const title = stripHtml(/<h3[^>]*class="title-news"[^>]*>([\s\S]*?)<\/h3>/.exec(html)?.[1] || "");
    const desc = stripHtml(/<p[^>]*class="description"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] || "");
    if (title) {
      return ctx.ok(`⛽ CẬP NHẬT GIÁ XĂNG DẦU VIỆT NAM\n• ${title}\n${desc ? `• ${desc}\n` : ""}\n🔗 Xem bảng giá Petrolimex: https://www.petrolimex.com.vn`);
    }
  } catch {}
  return ctx.ok("⛽ Tra cứu giá xăng dầu Petrolimex mới nhất tại: https://www.petrolimex.com.vn");
}

/** !tiente <số tiền> <từ> [sang] (vd: !tiente 100 usd vnd) */
export async function currencyCommand(ctx) {
  const [amtRaw, fromRaw = "USD", toRaw = "VND"] = ctx.args;
  const amount = Number(String(amtRaw || "1").replace(/,/g, ""));
  const from = String(fromRaw).toUpperCase();
  const to = String(toRaw).toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0) {
    return ctx.fail(`Dùng: ${ctx.prefix}tiente <số tiền> <mã gốc> [mã đích]\nVí dụ: ${ctx.prefix}tiente 100 USD VND`);
  }
  const data = await fetchJson(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, { timeoutMs: 12_000 });
  const rate = data?.rates?.[to];
  if (!rate) return ctx.fail(`Không tìm thấy tỷ giá từ ${from} sang ${to}.`);
  const converted = amount * rate;
  return ctx.ok([
    "💱 QUY ĐỔI TIỀN TỆ",
    `• ${amount.toLocaleString("en-US")} ${from} = ${converted.toLocaleString("vi-VN", { maximumFractionDigits: 2 })} ${to}`,
    `• Tỷ giá: 1 ${from} = ${Number(rate).toLocaleString("vi-VN", { maximumFractionDigits: 4 })} ${to}`,
    `• Cập nhật: ${data.time_last_update_utc || "Hôm nay"}`,
  ].join("\n"));
}

/** !cophieu <mã CK> (vd: VNM.VN, FPT.VN, AAPL, TSLA) */
export async function stockCommand(ctx) {
  let symbol = (ctx.args[0] || "FPT.VN").toUpperCase();
  const yhHeaders = { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36" };
  const data = await fetchJson(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`,
    { timeoutMs: 12_000, headers: yhHeaders },
  ).catch(async () => {
    if (!symbol.includes(".")) {
      symbol = `${symbol}.VN`;
      return fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`, { timeoutMs: 12_000, headers: yhHeaders });
    }
    throw new Error(`Không tìm thấy mã cổ phiếu "${symbol}".`);
  });
  const meta = data?.chart?.result?.[0]?.meta;
  if (!meta) return ctx.fail(`Không tìm thấy dữ liệu cho mã "${symbol}".`);
  const price = Number(meta.regularMarketPrice || 0);
  const prev = Number(meta.chartPreviousClose || price);
  const diff = price - prev;
  const pct = prev ? ((diff / prev) * 100).toFixed(2) : "0.00";
  const sign = diff >= 0 ? "📈 +" : "📉 ";
  return ctx.ok([
    `📊 CỔ PHIẾU: ${meta.symbol} (${meta.exchangeName || ""})`,
    `• Giá hiện tại: ${price.toLocaleString("en-US")} ${meta.currency || ""}`,
    `• Biến động: ${sign}${diff.toLocaleString("en-US", { maximumFractionDigits: 2 })} (${pct}%)`,
    `• Giá đóng cửa trước: ${prev.toLocaleString("en-US")}`,
    `• Cao/Thấp phiên: ${meta.regularMarketDayHigh ?? "—"} / ${meta.regularMarketDayLow ?? "—"}`,
  ].join("\n"));
}

/** !crypto [mã coin: btc|eth|sol|ton|bnb|doge...] */
export async function cryptoCommand(ctx) {
  const sym = (ctx.args[0] || "BTC").toUpperCase().replace(/USDT$/, "");
  const pair = `${sym}USDT`;
  const [ticker, fx] = await Promise.all([
    fetchJson(`https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(pair)}`, { timeoutMs: 12_000 }),
    fetchJson("https://open.er-api.com/v6/latest/USD", { timeoutMs: 10_000 }).catch(() => ({ rates: { VND: 25400 } })),
  ]);
  const usd = Number(ticker.lastPrice);
  const pct = Number(ticker.priceChangePercent);
  const vnd = usd * Number(fx?.rates?.VND || 25400);
  return ctx.ok([
    `🪙 TIỀN ĐIỆN TỬ: ${sym}/USDT`,
    `• Giá USD: $${usd.toLocaleString("en-US", { maximumFractionDigits: 6 })}`,
    `• Quy đổi VND: ~${Math.round(vnd).toLocaleString("vi-VN")} đ`,
    `• 24h: ${pct >= 0 ? "📈 +" : "📉 "}${pct.toFixed(2)}%`,
    `• Cao / Thấp 24h: $${Number(ticker.highPrice).toLocaleString("en-US")} / $${Number(ticker.lowPrice).toLocaleString("en-US")}`,
  ].join("\n"));
}

/** !laisuat <số tiền> <lãi %/năm> <số tháng> [kep|don] */
export async function interestCommand(ctx) {
  if (!ctx.args.length) {
    return ctx.ok([
      "🏦 TÍNH LÃI SUẤT TIẾT KIỆM / VAY",
      `Cú pháp: ${ctx.prefix}laisuat <số tiền> <lãi %/năm> <số tháng> [don|kep]`,
      `Ví dụ: ${ctx.prefix}laisuat 100000000 5.5 12 kep`,
      "\nTham khảo lãi suất gửi tiết kiệm kỳ hạn 12 tháng VN: ~4.7% – 5.8%/năm.",
    ].join("\n"));
  }
  const principal = Number(String(ctx.args[0]).replace(/[.,_]/g, ""));
  const rate = Number(String(ctx.args[1] || "5").replace(",", "."));
  const months = Number(ctx.args[2] || "12");
  const mode = (ctx.args[3] || "don").toLowerCase();
  if (!Number.isFinite(principal) || principal <= 0 || !Number.isFinite(rate) || rate < 0 || !Number.isFinite(months) || months <= 0) {
    return ctx.fail(`Sai tham số. Ví dụ: ${ctx.prefix}laisuat 50000000 5.5 12`);
  }
  const total = mode === "kep"
    ? principal * Math.pow(1 + rate / 100 / 12, months)
    : principal * (1 + (rate / 100) * (months / 12));
  const profit = total - principal;
  return ctx.ok([
    `🏦 KẾT QUẢ TÍNH LÃI (${mode === "kep" ? "Lãi kép theo tháng" : "Lãi đơn"})`,
    `• Tiền gốc: ${Math.round(principal).toLocaleString("vi-VN")} đ`,
    `• Lãi suất: ${rate}%/năm | Kỳ hạn: ${months} tháng`,
    `• Tiền lãi: +${Math.round(profit).toLocaleString("vi-VN")} đ`,
    `• Tổng nhận: ${Math.round(total).toLocaleString("vi-VN")} đ`,
  ].join("\n"));
}

/** !phatnguoi <biển số xe> [oto|xemay] */
export async function trafficFineCommand(ctx) {
  const plate = (ctx.args[0] || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!plate || plate.length < 7) {
    return ctx.fail(`Dùng: ${ctx.prefix}phatnguoi <biển số không dấu cách> [oto|xemay]\nVí dụ: ${ctx.prefix}phatnguoi 51G12345`);
  }
  const typeArg = (ctx.args[1] || "oto").toLowerCase();
  const vehicleType = typeArg.includes("may") || typeArg === "2" ? 2 : 1;
  try {
    const res = await fetch("https://api.checkphatnguoi.vn/phatnguoi", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bienso: plate, loaixe: vehicleType }),
      signal: AbortSignal.timeout(12_000),
    });
    if (res.ok) {
      const json = await res.json();
      const rows = json?.data || [];
      if (!rows.length) return ctx.ok(`✅ Biển số ${plate} hiện chưa ghi nhận vi phạm phạt nguội nào.`);
      const list = rows.slice(0, 5).map(
        (v, i) => `${i + 1}. ${v["Thời gian vi phạm"] || v.time || ""} — ${v["Hành vi vi phạm"] || v.violation || ""}\n   Trạng thái: ${v["Trạng thái"] || v.status || ""}`,
      );
      return ctx.ok(`🚨 PHẠT NGUỘI BIỂN SỐ ${plate} (${rows.length} lỗi):\n\n${list.join("\n\n")}`);
    }
  } catch {}
  return ctx.ok(
    `🚦 Tra cứu phạt nguội cho biển số ${plate}:\nCổng API tự động hiện đang bận hoặc yêu cầu xác thực trực tiếp.\n👉 Bạn vui lòng tra cứu chính thức tại: https://www.csgt.vn/tra-cuu-phuong-tien-vi-pham.html`,
  );
}

const CARRIERS = [
  ["Viettel", /^(086|096|097|098|032|033|034|035|036|037|038|039)/],
  ["Vinaphone", /^(088|091|094|083|084|085|081|082)/],
  ["Mobifone", /^(089|090|093|070|079|077|076|078)/],
  ["Vietnamobile", /^(092|056|058)/],
  ["Gmobile", /^(099|059)/],
  ["Itelecom / Wintel / Local", /^(087|055|089)/],
];
const DIGIT_ELEMENTS = ["Thủy", "Thủy", "Thổ", "Mộc", "Mộc", "Thổ", "Kim", "Kim", "Thổ", "Hỏa"];
const QUAI_80 = [
  ["Đại cát", "Phát triển rực rỡ, vạn sự hanh thông"],
  ["Cát", "Quý nhân phù trợ, công danh vững vàng"],
  ["Bình", "Ổn định bền bỉ, chậm mà chắc"],
  ["Tiểu cát", "Gặp nhiều may mắn nhỏ, tài lộc đều"],
  ["Hung nhẹ", "Cần kiên nhẫn, tránh nóng vội"],
];

function analyzePhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "").replace(/^84/, "0");
  if (!/^0\d{9}$/.test(digits)) return null;
  const carrier = CARRIERS.find(([, re]) => re.test(digits))?.[0] || "Không rõ";
  const arr = [...digits].map(Number);
  const sum = arr.reduce((a, b) => a + b, 0);
  const nut = sum % 10;
  const even = arr.filter((d) => d % 2 === 0).length;
  const odd = 10 - even;
  const last4 = Number(digits.slice(-4));
  const qIdx = Math.round(((last4 / 80) - Math.floor(last4 / 80)) * 80) % QUAI_80.length;
  const [verdict, meaning] = QUAI_80[qIdx];
  const element = DIGIT_ELEMENTS[arr[9]];
  let score = 5.0;
  if (Math.abs(even - odd) <= 2) score += 1.5;
  if (nut >= 7 || nut === 0) score += 1.5;
  else if (nut >= 5) score += 0.8;
  if (/(68|86|39|79|38|78)$/.test(digits)) score += 1.2;
  if (/(\d)\1{2,}$/.test(digits)) score += 1.0;
  score = Math.min(10, Math.round(score * 10) / 10);
  return { digits, carrier, sum, nut, even, odd, element, verdict, meaning, score };
}

/** !sim <số điện thoại> */
export async function simCommand(ctx) {
  const info = analyzePhone(ctx.args[0]);
  if (!info) return ctx.fail(`Dùng: ${ctx.prefix}sim <số điện thoại 10 số, vd: 0987654321>`);
  return ctx.ok([
    `📱 THÔNG TIN SIM: ${info.digits}`,
    `• Nhà mạng: ${info.carrier}`,
    `• Tổng nút: ${info.nut} (tổng dãy số ${info.sum})`,
    `• Ngũ hành đuôi số: ${info.element}`,
    `• Chấm điểm nhanh: ${info.score}/10 (${info.verdict})`,
  ].join("\n"));
}

/** !simphongthuy <số điện thoại> */
export async function simFengShuiCommand(ctx) {
  const info = analyzePhone(ctx.args[0]);
  if (!info) return ctx.fail(`Dùng: ${ctx.prefix}simphongthuy <số điện thoại 10 số>`);
  return ctx.ok([
    `🔮 PHONG THỦY SIM: ${info.digits}`,
    `• Nhà mạng: ${info.carrier}`,
    `• Âm Dương: ${info.even} Chẵn (Âm) / ${info.odd} Lẻ (Dương) — ${Math.abs(info.even - info.odd) <= 2 ? "Cân bằng tốt" : "Hơi lệch"}`,
    `• Tổng nút: ${info.nut}/10`,
    `• Ngũ hành bản sim: ${info.element}`,
    `• Quẻ 4 số cuối: ${info.verdict} — ${info.meaning}`,
    `• Tổng điểm phong thủy: ${info.score}/10`,
  ].join("\n"));
}

/** !dinhgia <số điện thoại | tên | biển số> */
export async function appraiseCommand(ctx) {
  const input = ctx.rest.trim();
  if (!input) return ctx.fail(`Dùng: ${ctx.prefix}dinhgia <số điện thoại / biển số / tên>`);
  const phone = analyzePhone(input);
  if (phone) {
    let price = 300_000;
    if (/(\d)\1{3}$/.test(phone.digits)) price = 45_000_000;
    else if (/(\d)\1{2}$/.test(phone.digits)) price = 8_500_000;
    else if (/(6868|8686|7979|3939)$/.test(phone.digits)) price = 25_000_000;
    else if (/(68|86|79|39)$/.test(phone.digits)) price = 2_800_000;
    else price += Math.round(phone.score * 180_000);
    return ctx.ok(`💎 ĐỊNH GIÁ SIM ${phone.digits} (${phone.carrier}):\n• Điểm đẹp: ${phone.score}/10\n• Giá ước tính tham khảo: ~${price.toLocaleString("vi-VN")} VNĐ`);
  }
  const hash = crypto.createHash("sha256").update(input.toLowerCase()).digest();
  const val = ((hash.readUInt32BE(0) % 900) + 100) * 100_000;
  return ctx.ok(`💎 ĐỊNH GIÁ VUI "${input}":\n• Giá trị ước tính: ${val.toLocaleString("vi-VN")} VNĐ\n• Độ hiếm: ${((hash[4] % 40) + 60)}%`);
}

/** !checkdomain <tên miền> */
export async function checkDomainCommand(ctx) {
  const domain = (ctx.args[0] || "").replace(/^https?:\/\//i, "").split("/")[0].trim().toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) return ctx.fail(`Dùng: ${ctx.prefix}checkdomain <tên miền, vd: google.com>`);
  const [a, ns, mx, rdap] = await Promise.all([
    dns.resolve4(domain).catch(() => []),
    dns.resolveNs(domain).catch(() => []),
    dns.resolveMx(domain).catch(() => []),
    fetchJson(`https://rdap.org/domain/${encodeURIComponent(domain)}`, { timeoutMs: 10_000 }).catch(() => null),
  ]);
  const created = rdap?.events?.find((e) => e.eventAction === "registration")?.eventDate || "Không rõ";
  const expires = rdap?.events?.find((e) => e.eventAction === "expiration")?.eventDate || "Không rõ";
  const status = rdap?.status?.join(", ") || (a.length ? "Đang hoạt động (có DNS)" : "Chưa có bản ghi DNS");
  return ctx.ok([
    `🌐 KIỂM TRA TÊN MIỀN: ${domain}`,
    `• Trạng thái: ${status}`,
    `• IPv4 (A): ${a.slice(0, 4).join(", ") || "Không có"}`,
    `• Nameserver: ${ns.slice(0, 4).join(", ") || "Không có"}`,
    `• Mail (MX): ${mx.slice(0, 3).map((x) => x.exchange).join(", ") || "Không có"}`,
    `• Ngày đăng ký: ${created}`,
    `• Ngày hết hạn: ${expires}`,
  ].join("\n"));
}

/** !checkip <địa chỉ IP hoặc tên miền> */
export async function checkIpCommand(ctx) {
  const target = (ctx.args[0] || "").trim();
  if (!target) return ctx.fail(`Dùng: ${ctx.prefix}checkip <IP hoặc domain, vd: 8.8.8.8>`);
  let ip = target;
  if (!/^[\d.:a-fA-F]+$/.test(target)) {
    const resolved = await dns.lookup(target).catch(() => null);
    if (!resolved) return ctx.fail(`Không phân giải được "${target}".`);
    ip = resolved.address;
  }
  if (isPrivateIp(ip)) return ctx.fail("Không tra cứu địa chỉ IP nội bộ (private/localhost).");
  const data = await fetchJson(`http://ip-api.com/json/${encodeURIComponent(ip)}?lang=vi`, { timeoutMs: 10_000 });
  if (data.status !== "success") return ctx.fail(`Không tra cứu được IP ${ip}.`);
  return ctx.ok([
    `📡 THÔNG TIN IP: ${data.query}`,
    `• Quốc gia: ${data.country} (${data.countryCode})`,
    `• Khu vực: ${data.regionName} – ${data.city}`,
    `• Nhà mạng (ISP): ${data.isp}`,
    `• Tổ chức (AS): ${data.org || data.as}`,
    `• Múi giờ: ${data.timezone}`,
    `• Tọa độ: ${data.lat}, ${data.lon}`,
  ].join("\n"));
}

/** !checkvirus <link> - kiểm tra qua URLhaus & VirusTotal (nếu có key) */
export async function checkVirusCommand(ctx) {
  const raw = ctx.args[0];
  if (!raw) return ctx.fail(`Dùng: ${ctx.prefix}checkvirus <link cần kiểm tra>`);
  const url = await assertSafeUrl(raw);
  const cfg = readConfig();
  const vtKey = String(cfg.virustotal?.apiKey || "").trim();
  if (vtKey) {
    const urlId = Buffer.from(url.href).toString("base64url");
    const vt = await fetchJson(`https://www.virustotal.com/api/v3/urls/${urlId}`, {
      headers: { "x-apikey": vtKey },
      timeoutMs: 12_000,
    }).catch(() => null);
    const stats = vt?.data?.attributes?.last_analysis_stats;
    if (stats) {
      return ctx.ok([
        `🛡️ KẾT QUẢ VIRUSTOTAL: ${url.hostname}`,
        `• Độc hại (Malicious): ${stats.malicious || 0}`,
        `• Đáng ngờ (Suspicious): ${stats.suspicious || 0}`,
        `• An toàn (Harmless): ${stats.harmless || 0}`,
        `• Kết luận: ${(stats.malicious || 0) > 0 ? "⚠️ NGUY HIỂM — Không nên truy cập!" : "✅ Chưa phát hiện mã độc."}`,
      ].join("\n"));
    }
  }
  // Free URLhaus check
  const uh = await fetch("https://urlhaus-api.abuse.ch/v1/url/", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ url: url.href }),
    signal: AbortSignal.timeout(10_000),
  }).then((r) => r.json()).catch(() => null);
  if (uh?.query_status === "ok") {
    return ctx.ok(`⚠️ CẢNH BÁO MÃ ĐỘC (URLhaus)\n• URL: ${url.href}\n• Mối đe dọa: ${uh.threat || "Malware"}\n• Trạng thái: ${uh.url_status}`);
  }
  return ctx.ok(`🛡️ KIỂM TRA AN TOÀN: ${url.hostname}\n• CSDL URLhaus: Không nằm trong danh sách mã độc.\n(Cài đặt "virustotal": { "apiKey": "..." } trong config.json để quét sâu 70+ hãng diệt virus.)`);
}

function formatSingleFbResult(r) {
  const now = r.checkedAt || Date.now();
  const statusText =
    r.status === "live"
      ? "🟢 LIVE (Đang hoạt động)"
      : r.status === "die"
        ? "🔴 DIE (Đã khóa hoặc không tồn tại)"
        : `🟡 Không xác định (${r.reason})`;
  const timeLines = [];
  if (r.status === "live") {
    const liveSince = r.liveAt || r.statusSince || now;
    const elapsed = now > liveSince ? ` (đã live ${formatFbElapsed(liveSince, now)})` : "";
    timeLines.push(`• Thời gian Live: ${formatFbTimestamp(liveSince)}${elapsed}`);
    if (r.dieAt) {
      timeLines.push(`• Thời gian Die gần nhất: ${formatFbTimestamp(r.dieAt)}`);
    }
  } else if (r.status === "die") {
    const dieSince = r.dieAt || r.statusSince || now;
    const elapsed = now > dieSince ? ` (đã die ${formatFbElapsed(dieSince, now)})` : "";
    timeLines.push(`• Thời gian Die: ${formatFbTimestamp(dieSince)}${elapsed}`);
    if (r.liveAt) {
      timeLines.push(`• Thời gian Live gần nhất: ${formatFbTimestamp(r.liveAt)}`);
    }
  } else {
    if (r.liveAt) timeLines.push(`• Thời gian Live gần nhất: ${formatFbTimestamp(r.liveAt)}`);
    if (r.dieAt) timeLines.push(`• Thời gian Die gần nhất: ${formatFbTimestamp(r.dieAt)}`);
  }
  return [
    "📘 CHECK LIVE/DIE FACEBOOK",
    `• Tài khoản: ${r.label}${r.title ? ` (${r.title})` : ""}`,
    `• Trạng thái: ${statusText}`,
    ...timeLines,
    `• Kiểm tra lúc: ${formatFbTimestamp(now)}`,
    `• Liên kết: ${r.url}`,
  ].join("\n");
}

async function sendFbSingleReply(ctx, result, text) {
  if (result.avatar) {
    try {
      await sendRemoteImage(ctx, result.avatar, text);
      return;
    } catch {}
  }
  return ctx.ok(text);
}

async function checkAndWatchFb(ctx, targets, multiTitle) {
  const results = await addFbWatch(ctx.api, {
    targets,
    threadId: ctx.message.threadId,
    threadType: ctx.message.type,
    addedBy: ctx.uid,
  });
  if (results.length === 1) {
    const r = results[0];
    const text = `${formatSingleFbResult(r)}\n• Theo dõi 24/24: 🔔 Đang bật (tự báo khi đổi Live/Die)`;
    return sendFbSingleReply(ctx, r, text);
  }
  return ctx.ok(formatMultiFbResult(multiTitle, results));
}

function formatMultiFbResult(title, results) {
  const liveCount = results.filter((r) => r.status === "live").length;
  const dieCount = results.filter((r) => r.status === "die").length;
  const unknownCount = results.length - liveCount - dieCount;
  return [
    `${title} (${results.length} tài khoản)`,
    `• 🟢 Live: ${liveCount} | 🔴 Die: ${dieCount}${unknownCount ? ` | 🟡 Chưa rõ: ${unknownCount}` : ""}`,
    ...results.map((r) => {
      const now = r.checkedAt || Date.now();
      if (r.status === "live") {
        const since = r.liveAt || r.statusSince || now;
        const dur = now > since ? ` (${formatFbElapsed(since, now)})` : "";
        return `🟢 LIVE | ${r.label}${r.title ? ` (${r.title})` : ""} — Live: ${formatFbTimestamp(since)}${dur}`;
      }
      if (r.status === "die") {
        const since = r.dieAt || r.statusSince || now;
        const dur = now > since ? ` (${formatFbElapsed(since, now)})` : "";
        return `🔴 DIE | ${r.label} — Die: ${formatFbTimestamp(since)}${dur}`;
      }
      return `🟡 CHƯA RÕ | ${r.label} (${r.reason})`;
    }),
  ].join("\n");
}

/** !checkfb <UID|link FB ...> | watch | unwatch | list */
export async function checkFbCommand(ctx) {
  const p = ctx.prefix;
  const sub = (ctx.args[0] || "").toLowerCase();

  if (sub === "list" || sub === "watchlist") {
    const all = await getFbWatchList(ctx.api);
    const tid = String(ctx.message.threadId);
    const mine = all.filter((item) => item.threadId === tid);
    if (!mine.length) {
      return ctx.ok(`Chưa có tài khoản Facebook nào đang theo dõi ở đây.\nThêm bằng: ${p}checkfb watch <UID hoặc link>`);
    }
    const now = Date.now();
    const lines = [
      `🔔 ĐANG THEO DÕI FACEBOOK (${mine.length})`,
      ...mine.map((item, idx) => {
        const icon = item.lastStatus === "live" ? "🟢 LIVE" : item.lastStatus === "die" ? "🔴 DIE" : "🟡 CHƯA RÕ";
        const since = item.lastStatus === "live"
          ? (item.liveAt || item.statusSince || item.updatedAt)
          : item.lastStatus === "die"
            ? (item.dieAt || item.statusSince || item.updatedAt)
            : null;
        const timeInfo = since ? ` — ${formatFbTimestamp(since)} (${formatFbElapsed(since, now)})` : "";
        return `${idx + 1}. ${icon} | ${item.label}${item.title ? ` (${item.title})` : ""}${timeInfo}`;
      }),
      `Gỡ theo dõi: ${p}checkfb unwatch <UID|link|all>`,
    ];
    return ctx.ok(lines.join("\n"));
  }

  if (sub === "watch" || sub === "theodoi" || sub === "add") {
    const rest = ctx.rest.replace(new RegExp(`^\\s*${sub}\\b`, "i"), "").trim() || extractQuotedText(ctx);
    const targets = extractFbTargets(rest);
    if (!targets.length) {
      return ctx.fail(`Dùng: ${p}checkfb watch <UID hoặc link Facebook> (tối đa 20 tài khoản)`);
    }
    return checkAndWatchFb(ctx, targets, "🔔 ĐÃ BẬT THEO DÕI 24/24 FACEBOOK");
  }

  if (sub === "unwatch" || sub === "xoa" || sub === "stop" || sub === "del") {
    const rest = ctx.rest.replace(new RegExp(`^\\s*${sub}\\b`, "i"), "").trim();
    if (!rest) {
      return ctx.fail(`Dùng: ${p}checkfb unwatch <UID|link|all>`);
    }
    const removed = await removeFbWatch(ctx.api, { rawInput: rest, threadId: ctx.message.threadId });
    return removed
      ? ctx.ok(`Đã gỡ ${removed} tài khoản khỏi danh sách theo dõi Facebook.`)
      : ctx.fail("Không tìm thấy tài khoản nào khớp trong danh sách theo dõi của cuộc trò chuyện này.");
  }

  const rawInput = (ctx.rest || extractQuotedText(ctx) || "").trim();
  if (!rawInput) {
    return ctx.fail(
      [
        `Dùng: ${p}checkfb <UID hoặc link Facebook> (check ngay & tự theo dõi 24/24)`,
        `• Xem danh sách đang theo dõi: ${p}checkfb list`,
        `• Tắt theo dõi: ${p}checkfb unwatch <UID|link|all>`,
      ].join("\n")
    );
  }

  const targets = extractFbTargets(rawInput);
  if (!targets.length) {
    return ctx.fail(`Không nhận diện được UID hoặc link Facebook hợp lệ.\nVí dụ: ${p}checkfb 100000000000001`);
  }

  return checkAndWatchFb(ctx, targets, "📘 CHECK & THEO DÕI 24/24 FACEBOOK");
}

/** !shopee <từ khoá> */
export async function shopeeCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}shopee <tên sản phẩm cần tìm>`);
  const searchUrl = `https://shopee.vn/search?keyword=${encodeURIComponent(q)}`;
  const mallUrl = `https://shopee.vn/search?keyword=${encodeURIComponent(q)}&official_mall=true`;
  return ctx.ok([
    `🛒 TÌM KIẾM SHOPEE: "${q}"`,
    `• Tất cả sản phẩm: ${searchUrl}`,
    `• Chỉ Shopee Mall (chính hãng): ${mallUrl}`,
    `• Mẹo: Bấm link để xem giá bán, đánh giá & mã freeship mới nhất.`,
  ].join("\n"));
}

/** !cellphone <tên điện thoại/laptop> */
export async function cellphoneCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}cellphone <tên máy cần tra giá, vd: iPhone 15>`);
  try {
    const res = await fetch("https://api.cellphones.com.vn/v2/graphql/query", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query: `query { products(filter: { static: { keywords: "${q.replace(/"/g, "")}" } }, size: 5) { general { name url_key } filterable { price special_price } } }`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) {
      const json = await res.json();
      const items = json?.data?.products || [];
      if (items.length) {
        const lines = items.map((p, i) => {
          const price = Number(p.filterable?.special_price || p.filterable?.price || 0);
          return `${i + 1}. ${p.general?.name}\n   💰 ${price ? `${price.toLocaleString("vi-VN")} đ` : "Liên hệ"}\n   🔗 https://cellphones.com.vn/${p.general?.url_key}.html`;
        });
        return ctx.ok(`📱 CELLPHONES — "${q}":\n\n${lines.join("\n\n")}`);
      }
    }
  } catch {}
  return ctx.ok(`📱 Tra cứu giá "${q}" tại CellphoneS:\n🔗 https://cellphones.com.vn/catalogsearch/result?q=${encodeURIComponent(q)}`);
}

const LQ_HEROES = [
  { name: "Florentino", role: "Đấu Sĩ", lane: "Đường Tà Thần", tip: "Combo S1 ném hoa -> lướt nhặt hoa -> đánh thường + S2 liên tục để tối ưu sát thương chuẩn." },
  { name: "Nakroth", role: "Sát Thủ", lane: "Đi Rừng", tip: "Tận dụng độ cơ động cực cao để cướp rừng, đẩy lẻ và bắt xạ thủ chủ lực." },
  { name: "Murad", role: "Sát Thủ", lane: "Đi Rừng", tip: "Tích 4 nội tại trên lính/quái rồi lướt S1 2 lần vào xả chiêu cuối Ảo Ảnh Trảm và rút về." },
  { name: "Valhein", role: "Xạ Thủ", lane: "Đường Rồng", tip: "Cấu rỉa mạnh đầu trận bằng phi tiêu vàng choáng, đẩy trụ sớm." },
  { name: "Violet", role: "Xạ Thủ", lane: "Đường Rồng", tip: "Giữ vị trí tốt, lăn S1 bắn tầm xa cấu máu trụ và kẻ địch." },
  { name: "Tulên", role: "Pháp Sư", lane: "Đường Giữa", tip: "Tích 5 dấu ấn Lôi Điện để gọi sét tự động, dùng Lôi Điểu kết liễu mục tiêu thấp máu." },
  { name: "Krixi", role: "Pháp Sư", lane: "Đường Giữa", tip: "Bướm Ảo cấu máu xa, Bão Lá hất tung mở giao tranh hoặc tự vệ." },
  { name: "Raz", role: "Pháp Sư / Sát Thủ", lane: "Đường Giữa", tip: "Cấu rỉa Cú Đấm Chân Không liên tục rồi dồn combo đẩy mục tiêu về phía đồng đội." },
  { name: "Aya", role: "Trợ Thủ", lane: "Trợ Thủ", tip: "Ngồi lên đầu đấu sĩ/xạ thủ chủ lực để tạo giáp ảo và hóa sóc khống chế." },
  { name: "Yena", role: "Đấu Sĩ", lane: "Đường Tà Thần", tip: "Chuyển đổi linh hoạt Song Đao (cơ động, câm lặng) và Trọng Đao (miễn khống chế, sát thương lớn)." },
  { name: "Hayate", role: "Xạ Thủ", lane: "Đường Rồng", tip: "Khắc tinh của dàn tanker nhờ sát thương chuẩn chí mạng khi tích đủ 6 điểm nội tại." },
  { name: "Paine", role: "Sát Thủ / Pháp Sư", lane: "Đi Rừng", tip: "Dồn sát thương phép cực nhanh, chiêu cuối lao từ xa cắt tuyến sau." },
  { name: "Aoi", role: "Sát Thủ", lane: "Đi Rừng", tip: "Đu tường Long Trảo tạo góc gank bất ngờ, rút lui an toàn bằng chiêu cuối." },
  { name: "Elsu", role: "Xạ Thủ", lane: "Đường Rồng", tip: "Đặt Ưng Trạm kiểm soát tầm nhìn và rỉa máu cực đau bằng Viễn Trình Kích." },
  { name: "Lauriel", role: "Pháp Sư", lane: "Đường Giữa", tip: "Đứng trong Đại Phán Xét để hồi chiêu cực nhanh, múa né sát thương bằng S2." },
];

/** !lienquanmobile [tên tướng] */
export async function lqmCommand(ctx) {
  const q = ctx.rest.trim().toLowerCase();
  if (!q) {
    return ctx.ok(`⚔️ LIÊN QUÂN MOBILE\nDanh sách tướng sẵn có: ${LQ_HEROES.map((h) => h.name).join(", ")}\nDùng: ${ctx.prefix}lienquanmobile <tên tướng>`);
  }
  const found = LQ_HEROES.find((h) => h.name.toLowerCase().includes(q));
  if (found) {
    return ctx.ok([
      `⚔️ TƯỚNG LIÊN QUÂN: ${found.name}`,
      `• Vai trò: ${found.role} | Đường: ${found.lane}`,
      `• Mẹo chơi: ${found.tip}`,
    ].join("\n"));
  }
  return ctx.ok(`⚔️ Tra cứu chi tiết tướng "${ctx.rest.trim()}" tại: https://lienquan.garena.vn/tuong`);
}

let cachedDdragon = null;
/** !lienminhhuyenthoai <tên tướng> - dữ liệu trực tiếp Riot Data Dragon vi_VN */
export async function lolCommand(ctx) {
  const q = ctx.rest.trim().toLowerCase();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}lienminhhuyenthoai <tên tướng, vd: Yasuo, Ahri, Lee Sin>`);
  if (!cachedDdragon) {
    const versions = await fetchJson("https://ddragon.leagueoflegends.com/api/versions.json", { timeoutMs: 10_000 });
    const ver = versions[0];
    const champs = await fetchJson(`https://ddragon.leagueoflegends.com/cdn/${ver}/data/vi_VN/champion.json`, { timeoutMs: 12_000 });
    cachedDdragon = { ver, list: Object.values(champs.data || {}) };
  }
  const champ = cachedDdragon.list.find(
    (c) => c.name.toLowerCase() === q || c.id.toLowerCase() === q || c.name.toLowerCase().includes(q),
  );
  if (!champ) return ctx.fail(`Không tìm thấy tướng LMHT "${ctx.rest.trim()}".`);
  const imgUrl = `https://ddragon.leagueoflegends.com/cdn/img/champion/splash/${champ.id}_0.jpg`;
  const text = [
    `🏆 LIÊN MINH HUYỀN THOẠI (v${cachedDdragon.ver})`,
    `• Tướng: ${champ.name} — ${champ.title}`,
    `• Vai trò: ${(champ.tags || []).join(", ")}`,
    `• Chỉ số: Công ${champ.info.attack}/10 | Thủ ${champ.info.defense}/10 | Phép ${champ.info.magic}/10 | Độ khó ${champ.info.difficulty}/10`,
    `• Cốt truyện: ${champ.blurb}`,
  ].join("\n");
  try {
    await sendRemoteImage(ctx, imgUrl, text);
  } catch {
    await ctx.ok(text);
  }
}

const TAROT_CARDS = [
  ["0. The Fool (Kẻ Khờ)", "Khởi đầu mới đầy hứng khởi, dám bước ra khỏi vùng an toàn.", "Thiếu thận trọng, hấp tấp hoặc sợ bắt đầu."],
  ["I. The Magician (Nhà Ảo Thuật)", "Bạn có đủ năng lực và công cụ để biến ý tưởng thành hiện thực.", "Phân tán năng lượng, chưa tin vào bản thân."],
  ["II. The High Priestess (Nữ Tư Tế)", "Hãy lắng nghe trực giác sâu sắc, sự thật đang dần hé lộ.", "Bỏ qua linh cảm, giữ bí mật gây hiểu lầm."],
  ["III. The Empress (Nữ Hoàng)", "Sự sung túc, sáng tạo, tình cảm ấm áp và nuôi dưỡng.", "Quá nuông chiều hoặc quên chăm sóc bản thân."],
  ["IV. The Emperor (Hoàng Đế)", "Kỷ luật, cấu trúc vững chắc và quyền làm chủ tình huống.", "Cứng nhắc, bảo thủ hoặc áp đặt quá mức."],
  ["V. The Hierophant (Giáo Hoàng)", "Học hỏi từ truyền thống, người cố vấn đáng tin cậy.", "Muốn phá bỏ khuôn mẫu cũ để đi con đường riêng."],
  ["VI. The Lovers (Đôi Tình Nhân)", "Sự hòa hợp sâu sắc, lựa chọn quan trọng bằng trái tim.", "Lưỡng lự, bất đồng giá trị hoặc do dự trong tình cảm."],
  ["VII. The Chariot (Cỗ Xe)", "Chiến thắng nhờ ý chí sắt đá và tập trung cao độ.", "Mất phương hướng tạm thời, cần giữ tay lái vững."],
  ["VIII. Strength (Sức Mạnh)", "Bản lĩnh mềm mỏng, kiên nhẫn vượt qua thử thách.", "Nghi ngờ bản thân, dễ nổi nóng khi mệt mỏi."],
  ["IX. The Hermit (Ẩn Sĩ)", "Khoảng lặng cần thiết để chiêm nghiệm và tìm ánh sáng nội tâm.", "Thu mình quá lâu, ngại mở lòng chia sẻ."],
  ["X. Wheel of Fortune (Bánh Xe Số Phận)", "Bước ngoặt may mắn đang đến, thời vận xoay chuyển tích cực.", "Thay đổi bất ngờ đòi hỏi bạn thích nghi linh hoạt."],
  ["XI. Justice (Công Lý)", "Nhân quả công bằng, quyết định minh bạch và sáng suốt.", "Cần nhìn lại sự việc khách quan trước khi phán xét."],
  ["XII. The Hanged Man (Người Treo Ngược)", "Đổi góc nhìn sẽ thấy lối ra mới, tạm dừng để tiến xa hơn.", "Trì hoãn không cần thiết, bám víu chuyện đã qua."],
  ["XIII. Death (Chuyển Hóa)", "Khép lại chương cũ để đón nhận sự tái sinh mạnh mẽ.", "Kháng cự sự thay đổi tất yếu."],
  ["XIV. Temperance (Cân Bằng)", "Hài hòa, điều độ, chữa lành và kết hợp khéo léo.", "Mất cân bằng công việc – nghỉ ngơi, nóng vội."],
  ["XV. The Devil (Ác Quỷ)", "Cám dỗ vật chất hoặc thói quen ràng buộc cần tỉnh táo.", "Bắt đầu thoát khỏi sự phụ thuộc và giải phóng bản thân."],
  ["XVI. The Tower (Tòa Tháp)", "Sự thức tỉnh đột ngột phá vỡ ảo tưởng để xây nền mới.", "Tránh né sự thật, trì hoãn thay đổi cần thiết."],
  ["XVII. The Star (Ngôi Sao)", "Hy vọng, cảm hứng trong trẻo và tương lai tươi sáng.", "Hơi nản lòng tạm thời — hãy giữ vững niềm tin."],
  ["XVIII. The Moon (Mặt Trăng)", "Giấc mơ, tiềm thức và những điều chưa rõ ràng cần bình tĩnh.", "Sương mù dần tan, sự thật bắt đầu sáng tỏ."],
  ["XIX. The Sun (Mặt Trời)", "Niềm vui rực rỡ, thành công, năng lượng tích cực ngập tràn.", "Thành công đến chậm hơn một chút, đừng bi quan."],
  ["XX. Judgement (Phán Xét)", "Lời kêu gọi đổi mới, tha thứ và bước lên tầm cao mới.", "Tự trách bản thân quá nhiều về quá khứ."],
  ["XXI. The World (Thế Giới)", "Hoàn thành viên mãn một chặng đường, mở ra chân trời mới.", "Sắp về đích rồi, hãy hoàn thiện nốt bước cuối cùng."],
];

/** !tarrot [3|câu hỏi] */
export async function tarotCommand(ctx) {
  const count = ctx.args[0] === "3" ? 3 : 1;
  const deck = [...TAROT_CARDS].sort(() => Math.random() - 0.5).slice(0, count);
  const labels = count === 3 ? ["Quá khứ", "Hiện tại", "Tương lai"] : ["Thông điệp hôm nay"];
  const lines = deck.map((card, i) => {
    const reversed = Math.random() < 0.3;
    return `🃏 ${labels[i]}: ${card[0]} ${reversed ? "(Ngược)" : "(Xuôi)"}\n   → ${reversed ? card[2] : card[1]}`;
  });
  return ctx.ok(`🔮 TRẢI BÀI TAROT CHO ${ctx.name || "BẠN"}\n\n${lines.join("\n\n")}`);
}

const JOKES = [
  "Bác sĩ hỏi bệnh nhân: 'Sao chân anh lại bị gãy?' — 'Dạ hôm qua tôi thấy con muỗi đậu trên chân nên cầm chổi đập... nhưng tôi quên bỏ dép guốc gỗ ra khỏi tay!'",
  "Cô giáo hỏi Tí: '1 cộng 1 bằng mấy?' — Tí đáp: 'Bằng 3 ạ!' — Cô hỏi sao lạ vậy? — 'Tại nhà em có 1 bố, 1 mẹ cộng lại thành 3 người ạ!'",
  "Sếp hỏi nhân viên mới: 'Em có chịu được áp lực không?' — 'Dạ có ạ, mỗi tháng em vẫn chịu áp lực trả nợ thẻ tín dụng đều đặn!'",
  "Vợ hỏi chồng: 'Anh thấy em mập lên không?' — Chồng nhanh trí đáp: 'Không, chỉ là độ đáng yêu của em tăng dung lượng thôi!'",
  "Bạn A: 'Cậu có bí quyết gì để không bao giờ thất tình không?' — Bạn B: 'Đơn giản lắm, đừng có người yêu là xong!'",
  "Khách vào quán phở: 'Cho tô phở không hành, không giá, không béo, ít bánh, nhiều thịt!' — Chủ quán: 'Vậy anh gọi đĩa thịt bò luộc cho nhanh nhé!'",
  "Thầy hỏi: 'Tại sao em đi học muộn?' — 'Dạ tại biển báo trước trường ghi: Đi chậm, phía trước có trường học ạ!'",
  "Hai lập trình viên nói chuyện: 'Sao mắt ông thâm thế?' — 'Đêm qua mơ thấy sửa xong bug, mừng quá thức dậy kiểm tra thì hóa ra vẫn còn 99 lỗi!'",
];

/** !truyencuoi */
export async function jokeCommand(ctx) {
  return ctx.ok(`😂 TRUYỆN CƯỜI NGẪU NHIÊN\n\n${pick(JOKES)}`);
}

/** !lovelink @tag1 [@tag2] hoặc !lovelink Tên1 | Tên2 */
export async function loveLinkCommand(ctx) {
  const mentions = ctx.message.data.mentions || [];
  let p1, p2;
  if (mentions.length >= 2) {
    const content = String(ctx.message.data.content || "");
    p1 = content.slice(mentions[0].pos, mentions[0].pos + mentions[0].len).replace(/^@/, "");
    p2 = content.slice(mentions[1].pos, mentions[1].pos + mentions[1].len).replace(/^@/, "");
  } else if (mentions.length === 1) {
    const content = String(ctx.message.data.content || "");
    p1 = ctx.name || "Bạn";
    p2 = content.slice(mentions[0].pos, mentions[0].pos + mentions[0].len).replace(/^@/, "");
  } else if (ctx.rest.includes("|")) {
    [p1, p2] = ctx.rest.split("|").map((s) => s.trim());
  } else if (ctx.args.length >= 2) {
    p1 = ctx.args[0]; p2 = ctx.args.slice(1).join(" ");
  }
  if (!p1 || !p2) return ctx.fail(`Dùng: ${ctx.prefix}lovelink @người_ấy hoặc ${ctx.prefix}lovelink Tên 1 | Tên 2`);
  const key = [p1.toLowerCase(), p2.toLowerCase()].sort().join("♥");
  const hash = crypto.createHash("md5").update(key).digest();
  const pct = (hash[0] % 101);
  const bars = "❤️".repeat(Math.round(pct / 20)) + "🤍".repeat(5 - Math.round(pct / 20));
  const msg = pct >= 85 ? "Trời sinh một cặp! Cưới luôn cho nóng!"
    : pct >= 65 ? "Rất hợp nhau, tiến tới ngay đi!"
    : pct >= 40 ? "Có duyên đó, cần thêm vài buổi trà sữa!"
    : "Hơi trái dấu, nhưng trái dấu hay hút nhau nha!";
  return ctx.ok(`💘 ĐỘ HỢP ĐÔI\n• ${p1} 💕 ${p2}\n• Tỷ lệ: ${pct}%  ${bars}\n• Nhận xét: ${msg}`);
}

/** !matchmaking - ghép đôi ngẫu nhiên trong nhóm */
export async function matchmakingCommand(ctx) {
  if (!ctx.isGroup) return ctx.fail("Lệnh !matchmaking chỉ dùng trong nhóm chat.");
  const info = await ctx.api.getGroupInfo(ctx.message.threadId).catch(() => null);
  const g = info?.gridInfoMap?.[ctx.message.threadId];
  const ids = (g?.memVerList || []).map((x) => String(x).split("_")[0]).filter((id) => id && id !== String(ctx.api.getBotId()));
  if (ids.length < 2) return ctx.fail("Nhóm chưa đủ thành viên để ghép đôi.");
  const a = ctx.uid;
  const others = ids.filter((id) => id !== a);
  const b = pick(others);
  const profile = await ctx.api.getUserInfo(b).catch(() => null);
  const partner = profile?.changed_profiles?.[b]?.displayName || profile?.changed_profiles?.[b]?.zaloName || `UID ${b}`;
  const pct = 50 + Math.floor(Math.random() * 51);
  return ctx.ok(`💞 GHÉP ĐÔI NGẪU NHIÊN\n• ${ctx.name} 💘 ${partner}\n• Độ ăn ý: ${pct}%\nChúc hai bạn sớm thành đôi nhé!`);
}

/** !social <link> - xem trước metadata mạng xã hội */
export async function socialCommand(ctx) {
  const link = ctx.args.find((a) => /^https?:\/\//i.test(a));
  if (!link) return ctx.fail(`Dùng: ${ctx.prefix}social <link bài viết / trang cá nhân>`);
  const url = await assertSafeUrl(link);
  const parsed = await ctx.api.parseLink?.(url.href).catch(() => null);
  if (parsed?.data?.title || parsed?.title) {
    const d = parsed.data || parsed;
    return ctx.ok([
      `🔗 THÔNG TIN LIÊN KẾT (${url.hostname})`,
      `• Tiêu đề: ${d.title || "Không có"}`,
      ...(d.desc ? [`• Mô tả: ${d.desc}`] : []),
      `• Link: ${url.href}`,
    ].join("\n"));
  }
  const html = await fetchText(url.href, { timeoutMs: 10_000 });
  const title = stripHtml(/<meta[^>]*property="og:title"[^>]*content="([^"]+)"/i.exec(html)?.[1] || /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "");
  const desc = stripHtml(/<meta[^>]*property="og:description"[^>]*content="([^"]+)"/i.exec(html)?.[1] || "");
  return ctx.ok([
    `🔗 SOCIAL PREVIEW (${url.hostname})`,
    `• Tiêu đề: ${title || "Không đọc được"}`,
    ...(desc ? [`• Mô tả: ${desc.slice(0, 300)}`] : []),
    `• Link: ${url.href}`,
  ].join("\n"));
}
