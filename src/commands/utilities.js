import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { performance } from "node:perf_hooks";
import ffmpeg from "fluent-ffmpeg";
import jsQR from "jsqr";
import { createCanvas } from "canvas";
import { sharp } from "../utils/lazy-packages.js";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp, getContent } from "../utils/format-util.js";
import { deleteFile, noJxl } from "../utils/util.js";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { getGroupInfo } from "../services/group-settings.js";
import { getBankSettings } from "../services/sepay-server.js";
import { sendTransferQr } from "../services/payment-qr.js";
import { getTopChat } from "../database/game.js";
import { FONT, GOLD_A, GOLD_B, TEXT, MUTED, roundRect, fit } from "../utils/card-canvas.js";
import { drawCornerBrackets, drawCyberGrid, drawDiamondDivider, drawGlassBox, drawGlowOrb } from "../utils/canvas-fx.js";
import { createZaloProfileCard } from "../utils/zalo-info-canvas.js";
import {
  extractMediaUrl,
  extractQuotedText,
  listLocalFiles,
  LOCAL_ASSETS_DIR,
  parseQuoteAttach,
  pick,
  safeDownload,
  sendLocalAsVoice,
  sendLocalVideoViaZalo,
  sendRemoteImage,
  uploadToZaloCloud,
} from "../services/net-safe.js";

function targetUidOf(ctx) {
  const mention = (ctx.message.data.mentions || []).find((m) => m?.uid && String(m.uid) !== "-1");
  if (mention?.uid) return String(mention.uid);
  const quoteUid = ctx.message.data.quote?.ownerId ?? ctx.message.data.reply?.uid;
  if (quoteUid && String(quoteUid) !== "0") return String(quoteUid);
  const first = ctx.args.find((a) => /^\d{5,30}$/.test(a || ""));
  if (first) return first;
  return ctx.uid;
}

/** !uplocal <nhóm> [link] (hoặc reply ảnh/video/voice/file) - lưu vào assets/local/<nhóm> */
export async function upLocalCommand(ctx) {
  if (!ctx.isAdmin) return ctx.fail("Chỉ admin được dùng lệnh uplocal.");
  const category = (ctx.args[0] || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
  if (!category) {
    return ctx.fail(
      `Dùng: ${ctx.prefix}uplocal <thư mục> [link] (hoặc reply ảnh/video/voice/file)\n` +
      `Ví dụ: ${ctx.prefix}uplocal stickers | memevoice | girl | boy | cosplay | anime | vdgirl | vdchill | files\n` +
      `Hoặc ${ctx.prefix}uplocal list để xem kho hiện có.`,
    );
  }
  if (category === "list") {
    await fs.mkdir(LOCAL_ASSETS_DIR, { recursive: true });
    const entries = await fs.readdir(LOCAL_ASSETS_DIR, { withFileTypes: true });
    if (!entries.length) return ctx.ok("Kho local hiện chưa có dữ liệu. Dùng !uplocal <nhóm> kèm link/reply để thêm.");
    const lines = [];
    for (const e of entries) {
      if (e.isDirectory()) {
        const files = await listLocalFiles(e.name);
        lines.push(`• ${e.name}: ${files.length} file`);
      } else if (e.name.endsWith(".txt")) {
        const content = await fs.readFile(path.join(LOCAL_ASSETS_DIR, e.name), "utf8").catch(() => "");
        const count = content.split(/\r?\n/).filter((l) => /^https?:\/\//i.test(l.trim())).length;
        lines.push(`• ${e.name}: ${count} link`);
      }
    }
    return ctx.ok(`📦 KHO LOCAL (assets/local):\n${lines.join("\n")}`);
  }

  // Support adding a remote URL to <category>.txt via "!uplocal addlink <nhóm> <url>"
  if (category === "addlink") {
    const cat = (ctx.args[1] || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const link = ctx.args.find((a) => /^https?:\/\//i.test(a)) || extractMediaUrl(ctx);
    if (!cat || !link) return ctx.fail(`Dùng: ${ctx.prefix}uplocal addlink <nhóm> <url>`);
    await fs.mkdir(LOCAL_ASSETS_DIR, { recursive: true });
    await fs.appendFile(path.join(LOCAL_ASSETS_DIR, `${cat}.txt`), `${link}\n`, "utf8");
    return ctx.ok(`Đã thêm link vào kho ${cat}.txt!`);
  }

  const link = extractMediaUrl(ctx);
  if (!link) return ctx.fail("Hãy reply tin nhắn có media hoặc dán link trực tiếp sau tên thư mục.");
  const dir = path.join(LOCAL_ASSETS_DIR, category);
  await fs.mkdir(dir, { recursive: true });
  const extMatch = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(link);
  const ext = extMatch ? extMatch[1].toLowerCase() : "bin";
  const dest = path.join(dir, `${category}_${randomIDTemp()}.${ext}`);
  const dl = await safeDownload(link, dest, { maxBytes: 25 * 1024 * 1024 });
  return ctx.ok(`✅ Đã lưu vào kho local "${category}":\nTên file: ${path.basename(dest)}\nDung lượng: ${(dl.size / 1024).toFixed(1)} KB`);
}

/** !donate [số tiền] */
export async function donateCommand(ctx) {
  const bank = await getBankSettings();
  const amount = Math.max(0, parseInt(String(ctx.args[0] || "0").replace(/\D/g, ""), 10) || 0);
  if (!bank?.bankCode || !bank?.accountNumber) {
    return ctx.ok("❤️ Cảm ơn tấm lòng của bạn! Chủ bot chưa cài đặt thông tin ngân hàng donate (!bank set).");
  }
  await sendTransferQr(ctx, bank, {
    amount,
    content: `DONATE ${ctx.uid}`,
    title: "❤️ ỦNG HỘ / DONATE DUY TRÌ BOT",
    footer: "Cảm ơn bạn đã ủng hộ để bot chạy 24/7 mượt mà hơn!",
  });
}

/** !card [@tag|uid] [lời nhắn] */
export async function cardCommand(ctx) {
  const uid = targetUidOf(ctx);
  const text = ctx.args.filter((a) => !/^\d{5,30}$/.test(a)).join(" ").trim();
  await ctx.api.sendBusinessCard(ctx.message, uid, text || null, ctx.message.type, ctx.message.threadId);
}

/** !qrcard [@tag|uid] */
export async function qrCardCommand(ctx) {
  const uid = targetUidOf(ctx);
  const res = await ctx.api.getQRLink(uid);
  const qrUrl = res?.[uid] || res?.data?.[uid] || Object.values(res || {}).find((v) => typeof v === "string" && /^https?:\/\//i.test(v));
  if (!qrUrl) return ctx.fail("Không lấy được mã QR Zalo của tài khoản này.");
  await sendRemoteImage(ctx, qrUrl, `📱 Mã QR Zalo (UID: ${uid})`);
}

function formatZaloDate(ts, withTime = false) {
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return null;
  const ms = num > 1e12 ? num : num * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return withTime
    ? d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false })
    : d.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
}

function extractZaloProfile(info, uid) {
  return (
    info?.changed_profiles?.[uid] ||
    info?.changed_profiles?.[`${uid}_0`] ||
    info?.unchanged_profiles?.[uid] ||
    info?.unchanged_profiles?.[`${uid}_0`] ||
    Object.values(info?.changed_profiles || {})[0] ||
    Object.values(info?.unchanged_profiles || {})[0] ||
    null
  );
}

/** !infozalo / !zalo / !tt / !detail [@tag | reply | uid] */
export async function zaloInfoCommand(ctx) {
  const uid = targetUidOf(ctx);
  const info = await ctx.api.getUserInfo(uid, { force: true });
  const profile = extractZaloProfile(info, uid);
  if (!profile) return ctx.fail("Không lấy được thông tin tài khoản Zalo của người dùng này.");

  const displayName = profile.displayName || profile.zaloName || "Không rõ";
  const zaloName = profile.zaloName || displayName;
  const username = profile.username ? String(profile.username).replace(/^@/, "") : "";
  const gender = profile.gender === 0 ? "Nam" : profile.gender === 1 ? "Nữ" : "Không rõ";
  const rawSdob = typeof profile.sdob === "string" ? profile.sdob.trim() : "";
  const dob = (rawSdob && rawSdob !== "00/00/0000")
    ? rawSdob
    : (formatZaloDate(profile.dob, false) || "Ẩn");
  const bio = String(profile.status || "").trim();
  const phone = profile.phoneNumber ? String(profile.phoneNumber) : "Ẩn";
  const isBusiness = Boolean(profile.bizPkg?.pkgId > 0 || profile.isBusiness);
  const accountType = isBusiness ? "Business" : "Cá nhân";

  const activeDevices = [
    profile.isActive ? "Điện thoại" : "",
    profile.isActivePC ? "PC" : "",
    profile.isActiveWeb ? "Web" : "",
  ].filter(Boolean);
  const isOnline = activeDevices.length > 0;
  const lastSeen = formatZaloDate(profile.lastActionTime, true);
  const statusText = isOnline
    ? `Online (${activeDevices.join(", ")})`
    : (lastSeen ? `Hoạt động ${lastSeen}` : "Ẩn trạng thái");
  const createdAt = formatZaloDate(profile.createdTs, false) || "Không rõ";

  let groupRole = "";
  if (ctx.isGroup) {
    const group = await getGroupInfo(ctx.api, ctx.message.threadId).catch(() => null);
    if (group) {
      if (String(group.creatorId) === uid) groupRole = "Trưởng nhóm";
      else if ((group.adminIds || []).map(String).includes(uid)) groupRole = "Phó nhóm";
      else groupRole = "Thành viên";
    }
  }

  const avatarUrl = profile.avatar && /^https?:\/\//i.test(profile.avatar) ? noJxl(profile.avatar) : "";
  const coverUrl = profile.cover && /^https?:\/\//i.test(profile.cover) && !/default/i.test(profile.cover)
    ? noJxl(profile.cover)
    : "";

  const lines = [
    "👤 THÔNG TIN TÀI KHOẢN ZALO",
    `• Tên hiển thị: ${displayName}`,
    ...(zaloName !== displayName ? [`• Tên Zalo: ${zaloName}`] : []),
    ...(username ? [`• Username: @${username}`] : []),
    `• UID: ${uid}`,
    ...(profile.globalId && String(profile.globalId) !== uid ? [`• Global ID: ${profile.globalId}`] : []),
    `• Giới tính: ${gender}`,
    `• Ngày sinh: ${dob}`,
    `• Trạng thái: ${statusText}`,
    `• Loại tài khoản: ${accountType}`,
    ...(createdAt !== "Không rõ" ? [`• Ngày tạo TK: ${createdAt}`] : []),
    ...(groupRole ? [`• Chức vụ nhóm: ${groupRole}`] : []),
    ...(phone !== "Ẩn" ? [`• SĐT: ${phone}`] : []),
    ...(bio ? [`• Tiểu sử: ${bio}`] : []),
    ...(avatarUrl ? [`• Avatar: ${avatarUrl}`] : []),
    ...(coverUrl ? [`• Ảnh bìa: ${coverUrl}`] : []),
  ];
  const caption = lines.join("\n");

  let imagePath = null;
  try {
    const now = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
    imagePath = await createZaloProfileCard({
      uid,
      displayName,
      zaloName,
      username,
      avatar: avatarUrl,
      cover: coverUrl,
      badge: groupRole || (isBusiness ? "BUSINESS" : "ZALO USER"),
      isOnline,
      bio,
      fields: [
        { label: "Giới tính", value: gender },
        { label: "Ngày sinh", value: dob },
        { label: "Trạng thái", value: statusText },
        { label: "Loại tài khoản", value: accountType },
        { label: "Ngày tạo TK", value: createdAt },
        { label: groupRole ? "Chức vụ nhóm" : "Số điện thoại", value: groupRole || phone },
      ],
      footer: `Tra cứu lúc ${now}  •  Dùng ${ctx.prefix}infozalo @tag hoặc reply tin nhắn`,
    });
    await sendMessageImageNotQuote(
      ctx.api,
      { message: caption },
      ctx.message.threadId,
      imagePath,
      0,
      true,
      false,
      ctx.message.type,
    );
  } catch (error) {
    console.error("[infozalo] Không gửi được ảnh thẻ, gửi chữ:", error.message);
    await ctx.ok(caption);
  } finally {
    await deleteFile(imagePath);
  }
}

/** !detail [@tag|reply|uid] */
export const detailCommand = zaloInfoCommand;

/** !speedtest - đo tốc độ mạng nhẹ nhàng (an toàn cho 4G/điện thoại) */
export async function speedtestCommand(ctx) {
  const pingStart = performance.now();
  await fetch("https://1.1.1.1/cdn-cgi/trace", { signal: AbortSignal.timeout(8000) });
  const pingMs = Math.round(performance.now() - pingStart);

  // Download 2 MB from Cloudflare speed endpoint (lightweight for phone data)
  const dlBytes = 2 * 1024 * 1024;
  const dlStart = performance.now();
  const dlRes = await fetch(`https://speed.cloudflare.com/__down?bytes=${dlBytes}`, { signal: AbortSignal.timeout(20_000) });
  const buf = await dlRes.arrayBuffer();
  const dlSec = Math.max(0.01, (performance.now() - dlStart) / 1000);
  const dlMbps = ((buf.byteLength * 8) / dlSec / 1_000_000).toFixed(2);

  // Upload 512 KB
  const ulPayload = Buffer.alloc(512 * 1024, 65);
  const ulStart = performance.now();
  await fetch("https://speed.cloudflare.com/__up", { method: "POST", body: ulPayload, signal: AbortSignal.timeout(20_000) }).catch(() => {});
  const ulSec = Math.max(0.01, (performance.now() - ulStart) / 1000);
  const ulMbps = ((ulPayload.byteLength * 8) / ulSec / 1_000_000).toFixed(2);

  await ctx.ok([
    "🚀 KẾT QUẢ SPEEDTEST",
    `• Ping: ${pingMs} ms`,
    `• Tải xuống (Download): ${dlMbps} Mbps`,
    `• Tải lên (Upload): ${ulMbps} Mbps`,
    `• Nền tảng: ${os.platform()} (${os.arch()})`,
  ].join("\n"));
}

/** !benchmark - đo hiệu năng CPU/RAM/Event-loop của máy chủ bot */
export async function benchmarkCommand(ctx) {
  const cpuStart = performance.now();
  let sum = 0;
  for (let i = 1; i <= 500_000; i++) sum += Math.sqrt(i);
  const cpuMs = (performance.now() - cpuStart).toFixed(2);

  const loopStart = performance.now();
  await new Promise((r) => setTimeout(r, 20));
  const loopLag = Math.max(0, performance.now() - loopStart - 20).toFixed(2);

  const mem = process.memoryUsage();
  const totalRam = os.totalmem() / 1024 / 1024;
  const freeRam = os.freemem() / 1024 / 1024;
  const up = Math.floor(process.uptime());
  const h = Math.floor(up / 3600), m = Math.floor((up % 3600) / 60), s = up % 60;
  const cpu = os.cpus()?.[0];

  await ctx.ok([
    "⚙️ BENCHMARK HỆ THỐNG BOT",
    `• CPU: ${cpu?.model || "ARM/Mobile"} (${os.cpus().length} nhân)`,
    `• Điểm tính toán (500k sqrt): ${cpuMs} ms (checksum ${Math.round(sum % 1000)})`,
    `• Độ trễ Event Loop: ${loopLag} ms`,
    `• RAM Bot đang dùng: ${(mem.rss / 1024 / 1024).toFixed(1)} MB (Heap ${(mem.heapUsed / 1024 / 1024).toFixed(1)} MB)`,
    `• RAM Máy: ${(totalRam - freeRam).toFixed(0)}/${totalRam.toFixed(0)} MB`,
    `• Node.js: ${process.version} | OS: ${os.type()} ${os.arch()}`,
    `• Uptime: ${h}h ${m}m ${s}s`,
  ].join("\n"));
}

/** !topchat [số lượng] */
export async function topChatCommand(ctx) {
  if (!ctx.isGroup) return ctx.fail("Lệnh !topchat chỉ dùng trong nhóm chat.");
  const limit = Math.min(25, Math.max(5, parseInt(ctx.args[0], 10) || 10));
  const rows = await getTopChat(ctx.message.threadId, limit);
  if (!rows.length) return ctx.ok("Chưa có dữ liệu tương tác trong nhóm này.");
  const medals = ["🥇", "🥈", "🥉"];
  const lines = rows.map((r, i) => `${medals[i] || `${i + 1}.`} ${r.name || r.uid}: ${r.count.toLocaleString("vi-VN")} tin nhắn`);
  await ctx.ok(`🏆 BẢNG XẾP HẠNG TƯƠNG TÁC NHÓM\n\n${lines.join("\n")}`);
}

/** !clock - vẽ ảnh đồng hồ đẹp theo giờ Việt Nam */
export async function clockCommand(ctx) {
  const now = new Date();
  const vnTime = now.toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
  const vnDate = now.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
  const [hh, mm, ss] = vnTime.split(":").map((n) => parseInt(n, 10) || 0);
  const out = path.join(tempDir, `clock_${randomIDTemp()}.png`);
  try {
    const W = 860, H = 380;
    const canvas = createCanvas(W, H);
    const c = canvas.getContext("2d");
    const bg = c.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#17121b");
    bg.addColorStop(1, "#08090f");
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    drawGlowOrb(c, 195, H / 2, 180, "rgba(246,216,150,0.22)");
    drawGlowOrb(c, W * 0.72, 60, 260, "rgba(56,189,248,0.14)");
    drawCyberGrid(c, W, H, 42, "rgba(255,255,255,0.022)");
    roundRect(c, 22, 22, W - 44, H - 44, 24);
    c.strokeStyle = "rgba(246,216,150,0.32)";
    c.lineWidth = 2;
    c.stroke();
    drawCornerBrackets(c, 22, 22, W - 44, H - 44, "#f6d896", 18, 2.5);

    // Analog watch dial on the left
    const ax = 186, ay = H / 2, R = 112;
    c.beginPath();
    c.arc(ax, ay, R + 8, 0, Math.PI * 2);
    c.fillStyle = "rgba(20, 24, 38, 0.94)";
    c.fill();
    c.strokeStyle = GOLD_A;
    c.lineWidth = 4;
    c.stroke();
    c.beginPath();
    c.arc(ax, ay, R - 4, 0, Math.PI * 2);
    c.strokeStyle = "rgba(255,255,255,0.12)";
    c.lineWidth = 1.5;
    c.stroke();
    for (let i = 0; i < 12; i++) {
      const ang = (i * Math.PI) / 6 - Math.PI / 2;
      const major = i % 3 === 0;
      c.strokeStyle = major ? GOLD_A : "rgba(255,255,255,0.45)";
      c.lineWidth = major ? 3.5 : 2;
      c.beginPath();
      c.moveTo(ax + Math.cos(ang) * (R - (major ? 18 : 13)), ay + Math.sin(ang) * (R - (major ? 18 : 13)));
      c.lineTo(ax + Math.cos(ang) * (R - 5), ay + Math.sin(ang) * (R - 5));
      c.stroke();
    }
    const drawHand = (ang, len, width, color) => {
      c.save();
      c.strokeStyle = color;
      c.lineWidth = width;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(ax, ay);
      c.lineTo(ax + Math.cos(ang) * len, ay + Math.sin(ang) * len);
      c.stroke();
      c.restore();
    };
    drawHand(((hh % 12) + mm / 60) * (Math.PI / 6) - Math.PI / 2, R * 0.52, 6, GOLD_A);
    drawHand((mm + ss / 60) * (Math.PI / 30) - Math.PI / 2, R * 0.74, 4, TEXT);
    drawHand(ss * (Math.PI / 30) - Math.PI / 2, R * 0.82, 2, "#38bdf8");
    c.beginPath();
    c.arc(ax, ay, 7, 0, Math.PI * 2);
    c.fillStyle = GOLD_A;
    c.fill();

    // Digital readout panel on the right
    drawGlassBox(c, 336, 52, W - 384, H - 104, "#f6d896", { radius: 22, strokeAlpha: "66" });
    c.textAlign = "center";
    const rx = 336 + (W - 384) / 2;
    c.fillStyle = "#38bdf8";
    c.font = `700 20px ${FONT}`;
    c.fillText("GIỜ CHUẨN VIỆT NAM (GMT+7)", rx, 102);
    drawDiamondDivider(c, 376, W - 88, 120, "#f6d896");

    c.save();
    c.shadowColor = "rgba(246,216,150,0.42)";
    c.shadowBlur = 16;
    const g = c.createLinearGradient(0, 145, 0, 238);
    g.addColorStop(0, "#fff5d1");
    g.addColorStop(0.5, GOLD_A);
    g.addColorStop(1, GOLD_B);
    c.fillStyle = g;
    c.font = `700 94px ${FONT}`;
    c.fillText(vnTime, rx, 224);
    c.restore();

    drawGlassBox(c, 376, 254, W - 464, 44, "#38bdf8", { fillTop: "rgba(56,189,248,0.14)", fillBot: "rgba(15,23,42,0.7)", radius: 12, shadow: false, strokeAlpha: "66" });
    c.fillStyle = TEXT;
    c.textBaseline = "middle";
    c.font = `700 21px ${FONT}`;
    c.fillText(fit(c, vnDate.toUpperCase(), W - 492), rx, 277);
    c.textBaseline = "alphabetic";
    await fs.writeFile(out, canvas.toBuffer("image/png"));
    await sendMessageImageNotQuote(ctx.api, { message: `🕒 ${vnTime} - ${vnDate}` }, ctx.message.threadId, out, 0, true, false, ctx.message.type);
  } finally {
    await deleteFile(out);
  }
}

/** !createqr <nội dung> */
export async function createQrCommand(ctx) {
  const data = ctx.rest.trim() || extractQuotedText(ctx);
  if (!data) return ctx.fail(`Dùng: ${ctx.prefix}createqr <nội dung hoặc link cần tạo mã QR>`);
  const url = `https://api.qrserver.com/v1/create-qr-code/?size=600x600&margin=20&data=${encodeURIComponent(data.slice(0, 1000))}`;
  await sendRemoteImage(ctx, url, `📱 Mã QR cho:\n${data.slice(0, 200)}`);
}

/** !qrcode (reply ảnh chứa QR hoặc gửi kèm link ảnh) - giải mã bằng jsqr */
export async function decodeQrCommand(ctx) {
  const url = extractMediaUrl(ctx);
  if (!url) return ctx.fail(`Hãy reply vào ảnh chứa mã QR hoặc dùng: ${ctx.prefix}qrcode <link ảnh>`);
  const tmp = path.join(tempDir, `qr_dec_${randomIDTemp()}.img`);
  try {
    await safeDownload(url, tmp, { maxBytes: 12 * 1024 * 1024 });
    const { data, info } = await sharp(tmp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
    if (!decoded?.data) return ctx.fail("Không tìm thấy hoặc không đọc được mã QR trong ảnh này.");
    return ctx.ok(`🔍 NỘI DUNG MÃ QR:\n${decoded.data}`);
  } finally {
    await deleteFile(tmp);
  }
}

/** !qrbank <mã ngân hàng> <số TK> [số tiền] [nội dung] */
export async function qrBankCommand(ctx) {
  const [bankCode, accountNumber, amountRaw, ...noteParts] = ctx.args;
  if (!bankCode || !accountNumber) {
    return ctx.fail(`Dùng: ${ctx.prefix}qrbank <ngân hàng> <số TK> [số tiền] [nội dung]\nVí dụ: ${ctx.prefix}qrbank MB 0123456789 50000 Chuyen tien`);
  }
  const amount = Math.max(0, parseInt(String(amountRaw || "0").replace(/\D/g, ""), 10) || 0);
  const content = noteParts.join(" ").trim() || "Chuyen khoan";
  await sendTransferQr(ctx, { bankCode: bankCode.toUpperCase(), accountNumber, accountName: accountNumber }, {
    amount,
    content,
    title: `🏦 QR CHUYỂN KHOẢN ${bankCode.toUpperCase()} - ${accountNumber}`,
    footer: amount ? `Số tiền: ${amount.toLocaleString("vi-VN")}đ | ND: ${content}` : `Nội dung: ${content}`,
  });
}

/** !getlink (reply ảnh/video/file/voice/link) */
export async function getLinkCommand(ctx) {
  const quote = ctx.message.data.quote;
  if (!quote) return ctx.fail("Hãy reply vào tin nhắn chứa ảnh, video, voice, sticker hoặc link.");
  const attach = parseQuoteAttach(ctx.message);
  const found = new Set();
  for (const key of ["hdUrl", "href", "normalUrl", "thumb", "voiceUrl", "m4aUrl", "videoUrl", "fileUrl"]) {
    if (typeof attach[key] === "string" && /^https?:\/\//i.test(attach[key])) found.add(attach[key].replace(/\\\//g, "/"));
  }
  for (const m of String(quote.msg || "").matchAll(/https?:\/\/[^\s]+/gi)) found.add(m[0]);
  if (!found.size) return ctx.fail("Không tìm thấy đường dẫn nào trong tin nhắn đã reply.");
  return ctx.ok(`🔗 ĐƯỜNG DẪN TRÍCH XUẤT:\n${[...found].map((u, i) => `${i + 1}. ${u}`).join("\n")}`);
}

/** !getmessage (reply tin nhắn) */
export async function getMessageCommand(ctx) {
  const quote = ctx.message.data.quote;
  if (!quote) return ctx.fail("Hãy reply vào tin nhắn cần xem thông tin.");
  const attach = parseQuoteAttach(ctx.message);
  const lines = [
    "📩 THÔNG TIN TIN NHẮN",
    `• Người gửi UID: ${quote.ownerId || "Không rõ"}`,
    `• MsgID: ${quote.globalMsgId || "Không rõ"}`,
    `• CliMsgID: ${quote.cliMsgId || "Không rõ"}`,
    `• Nội dung: ${String(quote.msg || "(Trống)").slice(0, 500)}`,
    ...(Object.keys(attach).length ? [`• Đính kèm: ${JSON.stringify(attach).slice(0, 500)}`] : []),
  ];
  return ctx.ok(lines.join("\n"));
}

/** !getvoice (reply voice/video/audio hoặc dán link audio/video) */
export async function getVoiceCommand(ctx) {
  const url = extractMediaUrl(ctx);
  if (!url) return ctx.fail(`Hãy reply tin nhắn voice/video/audio hoặc dùng: ${ctx.prefix}getvoice <link audio/video>`);
  const tmp = path.join(tempDir, `gv_${randomIDTemp()}.media`);
  try {
    await safeDownload(url, tmp, { maxBytes: 25 * 1024 * 1024 });
    await sendLocalAsVoice(ctx, tmp);
  } finally {
    await deleteFile(tmp);
  }
}

/** !poststatus <nội dung> - tạo thẻ status đẹp (owner thêm "bio " ở đầu để đổi tiểu sử bot) */
export async function postStatusCommand(ctx) {
  const text = ctx.rest.trim() || extractQuotedText(ctx);
  if (!text) return ctx.fail(`Dùng: ${ctx.prefix}poststatus <nội dung status>`);
  const out = path.join(tempDir, `status_${randomIDTemp()}.png`);
  try {
    const W = 920, H = 520;
    const canvas = createCanvas(W, H);
    const c = canvas.getContext("2d");
    const bg = c.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#1c1528");
    bg.addColorStop(0.5, "#111827");
    bg.addColorStop(1, "#1e1613");
    c.fillStyle = bg;
    c.fillRect(0, 0, W, H);
    drawGlowOrb(c, W * 0.2, 70, 260, "rgba(167,139,250,0.22)");
    drawGlowOrb(c, W * 0.85, H - 60, 260, "rgba(246,216,150,0.18)");
    drawCyberGrid(c, W, H, 44, "rgba(255,255,255,0.02)");

    drawGlassBox(c, 34, 34, W - 68, H - 68, "#f6d896", { fillTop: "rgba(30,26,42,0.88)", fillBot: "rgba(14,15,24,0.92)", radius: 28, strokeAlpha: "88", lineWidth: 2.2 });
    drawCornerBrackets(c, 22, 22, W - 44, H - 44, "#f6d896", 20, 2.5);

    // Oversized editorial quote marks
    c.save();
    c.fillStyle = "rgba(246,216,150,0.12)";
    c.font = `700 130px ${FONT}`;
    c.textAlign = "left";
    c.fillText("“", 68, 182);
    c.textAlign = "right";
    c.fillText("”", W - 68, H - 66);
    c.restore();

    c.textAlign = "left";
    c.fillStyle = GOLD_A;
    c.font = `700 24px ${FONT}`;
    c.fillText(`✦ ${fit(c, ctx.name || "Thành viên", 540)}`, 74, 94);
    c.textAlign = "right";
    c.fillStyle = MUTED;
    c.font = `700 19px ${FONT}`;
    c.fillText(new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), W - 74, 94);
    drawDiamondDivider(c, 74, W - 74, 114, "#f6d896");

    // Wrap status text
    c.textAlign = "center";
    c.fillStyle = TEXT;
    c.font = `700 34px ${FONT}`;
    const words = text.replace(/\s+/g, " ").split(" ");
    const lines = [];
    let cur = "";
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (c.measureText(test).width > W - 200) {
        if (cur) lines.push(cur);
        cur = w;
      } else cur = test;
      if (lines.length >= 6) break;
    }
    if (cur && lines.length < 6) lines.push(cur);
    const startY = H / 2 - ((lines.length - 1) * 48) / 2 + 28;
    lines.forEach((line, idx) => c.fillText(fit(c, line, W - 180), W / 2, startY + idx * 48));

    await fs.writeFile(out, canvas.toBuffer("image/png"));
    await sendMessageImageNotQuote(ctx.api, { message: `📝 Status của ${ctx.name}` }, ctx.message.threadId, out, 0, true, false, ctx.message.type);
  } finally {
    await deleteFile(out);
  }
}

/** !gif / !sendgif <từ khoá|link gif> */
export async function sendGifCommand(ctx) {
  const input = ctx.rest.trim();
  if (!input) return ctx.fail(`Dùng: ${ctx.prefix}gif <từ khoá hoặc link GIF>`);
  if (/^https?:\/\//i.test(input)) {
    await ctx.api.sendGif(input, ctx.message, "", 0);
    return;
  }
  const found = await ctx.api.searchGif(input).catch(() => null);
  const items = found?.data || found?.results || (Array.isArray(found) ? found : []);
  const gifUrl = items
    .map((it) => it?.images?.original?.url || it?.images?.fixed_height?.url || it?.url || it?.gifUrl)
    .filter((u) => typeof u === "string" && /\.gif/i.test(u));
  if (!gifUrl.length) return ctx.fail(`Không tìm thấy GIF nào cho "${input}".`);
  await ctx.api.sendGif(pick(gifUrl), ctx.message, input, 0);
}

/** !sendfile <link file|tên file trong assets/local/files> */
export async function sendFileCommand(ctx) {
  const input = ctx.rest.trim();
  if (!input) return ctx.fail(`Dùng: ${ctx.prefix}sendfile <link file công khai | tên file local>`);
  if (/^https?:\/\//i.test(input)) {
    const tmp = path.join(tempDir, `sf_${randomIDTemp()}`);
    try {
      await safeDownload(input, tmp, { maxBytes: 25 * 1024 * 1024 });
      const fileUrl = await uploadToZaloCloud(ctx, tmp);
      await ctx.api.sendFile(ctx.message, fileUrl, 0);
      return;
    } finally {
      await deleteFile(tmp);
    }
  }
  const files = await listLocalFiles("files");
  const match = files.find((f) => path.basename(f).toLowerCase().includes(input.toLowerCase()));
  if (!match) return ctx.fail(`Không tìm thấy file "${input}" trong assets/local/files.`);
  const fileUrl = await uploadToZaloCloud(ctx, match);
  await ctx.api.sendFile(ctx.message, fileUrl, 0, path.basename(match));
}

/** !stickerlocal [tên] - gửi sticker từ assets/local/stickers */
export async function stickerLocalCommand(ctx) {
  const files = await listLocalFiles("stickers");
  if (!files.length) return ctx.fail(`Chưa có sticker trong kho local. Admin dùng: ${ctx.prefix}uplocal stickers (reply ảnh/sticker) để thêm.`);
  const q = ctx.rest.trim().toLowerCase();
  const chosen = q ? files.find((f) => path.basename(f).toLowerCase().includes(q)) || pick(files) : pick(files);
  const out = path.join(tempDir, `stkl_${randomIDTemp()}.webp`);
  try {
    await sharp(chosen, { animated: true }).resize(512, 512, { fit: "inside", withoutEnlargement: true }).webp({ quality: 70 }).toFile(out);
    const meta = await sharp(out, { animated: true }).metadata();
    const url = await uploadToZaloCloud(ctx, out);
    const stickerUrl = url.endsWith(".webp") ? url : `${url}.webp`;
    await ctx.api.sendCustomSticker(ctx.message, stickerUrl, stickerUrl, meta.width || 512, meta.pageHeight || meta.height || 512, 0);
  } finally {
    await deleteFile(out);
  }
}

/** !tenorsticker <từ khoá> */
export async function tenorStickerCommand(ctx) {
  const q = ctx.rest.trim();
  if (!q) return ctx.fail(`Dùng: ${ctx.prefix}tenorsticker <từ khoá>`);
  const list = await ctx.api.getTenorToStickerMap?.(q).catch(() => []);
  if (list?.length) {
    const chosen = pick(list);
    await ctx.api.sendSticker({ id: chosen.id, cateId: chosen.cid, type: 7 }, ctx.message.threadId, ctx.message.type);
    return;
  }
  const fallback = await ctx.api.getStickersByKeyword?.(q).catch(() => []);
  if (!fallback?.length) return ctx.fail(`Không tìm thấy sticker Tenor cho "${q}".`);
  await ctx.api.sendSticker(pick(fallback), ctx.message.threadId, ctx.message.type);
}

/** !gifvd (reply video hoặc link video) - chuyển video thành GIF tối đa 8s */
export async function gifVideoCommand(ctx) {
  const url = extractMediaUrl(ctx);
  if (!url) return ctx.fail(`Hãy reply video hoặc dùng: ${ctx.prefix}gifvd <link video>`);
  const id = randomIDTemp();
  const input = path.join(tempDir, `gv_in_${id}.mp4`);
  const out = path.join(tempDir, `gv_out_${id}.gif`);
  try {
    await safeDownload(url, input, { maxBytes: 20 * 1024 * 1024 });
    await new Promise((resolve, reject) => {
      ffmpeg(input)
        .setDuration(8)
        .outputOptions(["-vf", "fps=10,scale=320:-1:flags=lanczos", "-loop", "0"])
        .on("end", resolve)
        .on("error", reject)
        .save(out);
    });
    const gifUrl = await uploadToZaloCloud(ctx, out);
    await ctx.api.sendGif(gifUrl, ctx.message, "", 0);
  } finally {
    await deleteFile(input);
    await deleteFile(out);
  }
}

/** !giftext <chữ> - tạo GIF chữ động nhiều màu */
export async function gifTextCommand(ctx) {
  const text = ctx.rest.trim();
  if (!text) return ctx.fail(`Dùng: ${ctx.prefix}giftext <chữ muốn tạo GIF>`);
  const id = randomIDTemp();
  const dir = path.join(tempDir, `gtxt_${id}`);
  const out = path.join(tempDir, `gtxt_${id}.gif`);
  const colors = ["#ff5f6d", "#ffc371", "#4facfe", "#43e97b", "#f093fb", "#ffe259"];
  try {
    await fs.mkdir(dir, { recursive: true });
    for (let i = 0; i < colors.length; i++) {
      const canvas = createCanvas(520, 180);
      const c = canvas.getContext("2d");
      c.fillStyle = "#0e0f17";
      c.fillRect(0, 0, 520, 180);
      drawGlowOrb(c, 260, 90, 210, `${colors[i]}30`);
      drawGlassBox(c, 12, 12, 496, 156, colors[i], { fillTop: "rgba(22,24,36,0.88)", fillBot: "rgba(10,12,18,0.92)", radius: 20, shadow: false, strokeAlpha: "bb", lineWidth: 3.5 });
      drawCornerBrackets(c, 20, 20, 480, 140, colors[(i + 2) % colors.length], 12, 2);
      c.save();
      c.shadowColor = colors[(i + 2) % colors.length];
      c.shadowBlur = 14;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = colors[(i + 2) % colors.length];
      c.font = `700 44px ${FONT}`;
      c.fillText(fit(c, text, 440), 260, 92);
      c.restore();
      await fs.writeFile(path.join(dir, `f_${i}.png`), canvas.toBuffer("image/png"));
    }
    await new Promise((resolve, reject) => {
      ffmpeg(path.join(dir, "f_%d.png"))
        .inputFPS(4)
        .outputOptions(["-loop", "0"])
        .on("end", resolve)
        .on("error", reject)
        .save(out);
    });
    const gifUrl = await uploadToZaloCloud(ctx, out);
    await ctx.api.sendGif(gifUrl, ctx.message, text, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    await deleteFile(out);
  }
}

const VOICE_EFFECTS = {
  fast: ["atempo=1.45"],
  slow: ["atempo=0.72"],
  chipmunk: ["asetrate=44100*1.45,aresample=44100"],
  deep: ["asetrate=44100*0.75,aresample=44100"],
  bass: ["bass=g=14:f=110:w=0.6"],
  echo: ["aecho=0.8:0.88:60:0.4"],
  robot: ["afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75"],
  reverse: ["areverse"],
};

/** !editvoice <fast|slow|chipmunk|deep|bass|echo|robot|reverse> (reply voice/audio) */
export async function editVoiceCommand(ctx) {
  const effect = (ctx.args[0] || "").toLowerCase();
  if (!VOICE_EFFECTS[effect]) {
    return ctx.fail(`Dùng: ${ctx.prefix}editvoice <hiệu ứng> (reply tin nhắn voice/audio)\nHiệu ứng: ${Object.keys(VOICE_EFFECTS).join(", ")}`);
  }
  const url = extractMediaUrl(ctx);
  if (!url) return ctx.fail("Hãy reply tin nhắn voice/audio hoặc dán link audio.");
  const tmp = path.join(tempDir, `ev_${randomIDTemp()}.audio`);
  try {
    await safeDownload(url, tmp, { maxBytes: 15 * 1024 * 1024 });
    await sendLocalAsVoice(ctx, tmp, { audioFilters: VOICE_EFFECTS[effect] });
  } finally {
    await deleteFile(tmp);
  }
}

/** !editvideo <fast|slow|mute|gray|mirror|reverse> (reply video) */
export async function editVideoCommand(ctx) {
  const mode = (ctx.args[0] || "").toLowerCase();
  const modes = ["fast", "slow", "mute", "gray", "mirror", "reverse"];
  if (!modes.includes(mode)) {
    return ctx.fail(`Dùng: ${ctx.prefix}editvideo <${modes.join("|")}> (reply video, tối đa 20 giây)`);
  }
  const url = extractMediaUrl(ctx);
  if (!url) return ctx.fail("Hãy reply video hoặc dán link video.");
  const id = randomIDTemp();
  const input = path.join(tempDir, `evd_in_${id}.mp4`);
  const out = path.join(tempDir, `evd_out_${id}.mp4`);
  try {
    await safeDownload(url, input, { maxBytes: 20 * 1024 * 1024 });
    await new Promise((resolve, reject) => {
      let cmd = ffmpeg(input).setDuration(20).videoCodec("libx264").outputOptions(["-preset", "ultrafast", "-movflags", "+faststart"]);
      if (mode === "fast") cmd = cmd.videoFilters("setpts=0.65*PTS").audioFilters("atempo=1.5");
      else if (mode === "slow") cmd = cmd.videoFilters("setpts=1.4*PTS").audioFilters("atempo=0.72");
      else if (mode === "mute") cmd = cmd.noAudio();
      else if (mode === "gray") cmd = cmd.videoFilters("hue=s=0");
      else if (mode === "mirror") cmd = cmd.videoFilters("hflip");
      else if (mode === "reverse") cmd = cmd.videoFilters("reverse").audioFilters("areverse");
      cmd.on("end", resolve).on("error", reject).save(out);
    });
    await sendLocalVideoViaZalo(ctx, out, {
      caption: `🎬 Video đã chỉnh sửa (${mode})`,
    });
  } finally {
    await deleteFile(input);
    await deleteFile(out);
  }
}

/** !lamnet (reply ảnh hoặc link ảnh) - làm nét & nâng phân giải bằng sharp */
export async function sharpenImageCommand(ctx) {
  const url = extractMediaUrl(ctx);
  if (!url) return ctx.fail(`Hãy reply vào ảnh cần làm nét hoặc dùng: ${ctx.prefix}lamnet <link ảnh>`);
  const id = randomIDTemp();
  const input = path.join(tempDir, `ln_in_${id}.img`);
  const out = path.join(tempDir, `ln_out_${id}.jpg`);
  try {
    await safeDownload(url, input, { maxBytes: 15 * 1024 * 1024 });
    const meta = await sharp(input).metadata();
    const targetW = Math.min(2400, Math.round((meta.width || 800) * 1.8));
    await sharp(input)
      .rotate()
      .resize({ width: targetW, kernel: sharp.kernel.lanczos3 })
      .normalize()
      .sharpen({ sigma: 1.4, m1: 1.2, m2: 2.5 })
      .modulate({ saturation: 1.08 })
      .jpeg({ quality: 92 })
      .toFile(out);
    await sendMessageImageNotQuote(ctx.api, { message: "✨ Đã làm nét ảnh xong!" }, ctx.message.threadId, out, 0, true, false, ctx.message.type);
  } finally {
    await deleteFile(input);
    await deleteFile(out);
  }
}

const MEME_QUOTES = [
  "Ảo thật đấy!",
  "U là trời, hết cứu luôn rồi!",
  "Bình tĩnh nào bạn ơi, chuyện đâu còn có đó!",
  "Xu cà na quá đi mất!",
  "Đỉnh nóc kịch trần bay phấp phới luôn!",
  "Ủa gì dợ, ai làm gì đâu mà căng vậy trời!",
  "Trời ơi tin được không!",
  "Khó thế mà cũng nghĩ ra được, bái phục!",
];

/** !memevoice [từ khoá] */
export async function memeVoiceCommand(ctx) {
  const files = await listLocalFiles("memevoice");
  if (files.length) {
    const q = ctx.rest.trim().toLowerCase();
    const chosen = q ? files.find((f) => path.basename(f).toLowerCase().includes(q)) || pick(files) : pick(files);
    await sendLocalAsVoice(ctx, chosen);
    return;
  }
  const text = ctx.rest.trim() || pick(MEME_QUOTES);
  const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=vi&client=tw-ob&q=${encodeURIComponent(text.slice(0, 180))}`;
  const tmpMp3 = path.join(tempDir, `meme_${randomIDTemp()}.mp3`);
  try {
    await safeDownload(ttsUrl, tmpMp3, { maxBytes: 5 * 1024 * 1024 });
    await sendLocalAsVoice(ctx, tmpMp3);
  } finally {
    await deleteFile(tmpMp3);
  }
}
