import fs from "fs/promises";
import { MultiMsgStyle, MessageStyle } from "../api-zalo/index.js";
import { COLOR_GREEN, SIZE_14, IS_BOLD, sendMessageFromSQLBold14, sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { createHelpImage } from "../utils/help-canvas.js";
import { createMenuImage } from "../utils/menu-canvas.js";
import { visibleCommands } from "./index.js";

const ROLE_NAMES = { user: "Tất Cả Người Dùng", admin: "Quản Trị Bot", owner: "Bot Leader (Chủ Bot)" };
const PER_PAGE = 10;
const HELP_PER_IMAGE = 24;
const CAT_LABELS = {
  system: "HỆ THỐNG & THUÊ BOT",
  ai: "AI & TÌM KIẾM",
  tool: "TIỆN ÍCH & MEDIA",
  info: "THÔNG TIN & TÀI CHÍNH",
  media: "ẢNH / VIDEO / NHẠC",
  game_reg: "ĐĂNG KÝ GAME & HỒ SƠ",
  game_daily: "DAILY HẰNG NGÀY (VNĐ)",
  game: "GAME BẮT BUỘC ĐĂNG KÝ (VNĐ)",
  minigame: "MINI-GAME KHÔNG CẦN ĐĂNG KÝ",
  admin_buff: "BUFF TIỀN GAME (ADMIN)",
  admin: "QUẢN TRỊ ADMIN",
};

const CAT_ALIASES = {
  sys: "system",
  bot: "system",
  hethong: "system",
  mybot: "system",
  mini: "minigame",
  free: "minigame",
  reg: "game_reg",
  dangky: "game_reg",
  daily: "game_daily",
  diemdanh: "game_daily",
  buff: "admin_buff",
  bufftien: "admin_buff",
};

/** !help [system|ai|tool|info|media|dangky|daily|game|minigame|buff|admin|số trang]: phone-safe categorized/paginated image menu. */
export async function helpCommand(ctx) {
  const p = ctx.prefix;
  const rawArg = (ctx.args[0] || "").toLowerCase();
  const arg = CAT_ALIASES[rawArg] || rawArg;
  const toRow = (c) => ({ command: c.usage, description: c.desc });
  const allUsers = visibleCommands(ctx, { maxRole: "user" });
  const allAdmins = ctx.isAdmin ? visibleCommands(ctx, { minRole: "admin" }) : [];

  let title = "DANH SÁCH LỆNH";
  let members = [];
  let admins = [];
  let footerHint = `Nhóm: ${p}help system | ai | tool | info | media | dangky | daily | game | minigame${ctx.isAdmin ? " | bufftien | admin" : ""} | Tìm: ${p}cmd find <từ>`;

  if (arg === "admin") {
    if (!ctx.isAdmin) return ctx.fail("Bạn không có quyền xem lệnh admin.");
    title = `LỆNH ${CAT_LABELS.admin}`;
    members = allAdmins.filter((c) => c.cat === "admin").map(toRow);
  } else if (arg === "admin_buff") {
    if (!ctx.isAdmin) return ctx.fail("Chỉ admin mới được xem mục Buff Tiền Game.");
    title = `MỤC ${CAT_LABELS.admin_buff}`;
    members = allAdmins.filter((c) => c.cat === "admin_buff").map(toRow);
  } else if (CAT_LABELS[arg]) {
    title = `MỤC ${CAT_LABELS[arg]}`;
    members = allUsers.filter((c) => c.cat === arg).map(toRow);
  } else if (/^\d+$/.test(arg)) {
    const pages = Math.max(1, Math.ceil(allUsers.length / HELP_PER_IMAGE));
    const page = Math.min(pages, Math.max(1, Number(arg)));
    title = `DANH SÁCH LỆNH (TRANG ${page}/${pages})`;
    members = allUsers.slice((page - 1) * HELP_PER_IMAGE, page * HELP_PER_IMAGE).map(toRow);
  } else {
    // Default !help: show core system/bot commands + clearly separated categories
    title = `DANH SÁCH LỆNH (${allUsers.length + allAdmins.length} LỆNH)`;
    const sysRows = allUsers.filter((c) => c.cat === "system").map(toRow);
    const categoryRows = [
      { command: `${p}help ai`, description: `AI, Tìm kiếm, Dịch, Voice (${allUsers.filter((c) => c.cat === "ai").length} lệnh)` },
      { command: `${p}help tool`, description: `Tiện ích Zalo, QR, GIF, Sửa media (${allUsers.filter((c) => c.cat === "tool").length} lệnh)` },
      { command: `${p}help info`, description: `Thời tiết, Lịch, Xổ số, Crypto, SIM... (${allUsers.filter((c) => c.cat === "info").length} lệnh)` },
      { command: `${p}help media`, description: `Ảnh, Video, TikTok, YouTube, Nhạc... (${allUsers.filter((c) => c.cat === "media").length} lệnh)` },
      { command: `${p}help dangky`, description: `Đăng ký game, Hồ sơ, Giftcode, Trung tâm (${allUsers.filter((c) => c.cat === "game_reg").length} lệnh)` },
      { command: `${p}help daily`, description: `Điểm danh Daily hằng ngày nhận VNĐ (${allUsers.filter((c) => c.cat === "game_daily").length} lệnh)` },
      { command: `${p}help game`, description: `Game VNĐ bắt buộc ${p}dangky: Tài xỉu, Poker, Nông trại... (${allUsers.filter((c) => c.cat === "game").length} lệnh)` },
      { command: `${p}help minigame`, description: `Mini-game tự do không cần đăng ký: Nối từ, Caro, Ma sói... (${allUsers.filter((c) => c.cat === "minigame").length} lệnh)` },
      ...(ctx.isAdmin ? [{ command: `${p}help bufftien`, description: `Mục Buff tiền game VNĐ dành cho Admin (${allAdmins.filter((c) => c.cat === "admin_buff").length} lệnh)` }] : []),
      { command: `${p}help 1`, description: `Xem tất cả theo trang (${Math.ceil(allUsers.length / HELP_PER_IMAGE)} trang)` },
    ];
    members = [...sysRows, ...categoryRows];
    if (ctx.isAdmin) admins = allAdmins.slice(0, 12).map(toRow);
  }

  const name = ctx.name || "Bạn";
  let imagePath = null;
  try {
    imagePath = await createHelpImage({ title, members: members.slice(0, 48), adminTitle: "Lệnh dành cho Admin", admins });
    await sendMessageImageNotQuote(ctx.api, {
      message: `${name} - ${title}\n${footerHint}`,
      mentions: ctx.isGroup ? [{ pos: 0, uid: ctx.uid, len: name.length }] : undefined,
    }, ctx.message.threadId, imagePath, 600000, true, false, ctx.message.type);
  } catch (error) {
    console.error("[help] Không gửi được ảnh, gửi chữ:", error.message);
    const lines = [...members, ...admins].map((r) => `${r.command} - ${r.description}`);
    await ctx.ok(`${title}\n${lines.join("\n")}\n\n${footerHint}`);
  } finally {
    if (imagePath) await fs.unlink(imagePath).catch(() => {});
  }
}

/** !menu [nhóm]: renders all visible commands as a single sleek visual Bento-grid Menu image! */
export async function menuCommand(ctx) {
  const p = ctx.prefix;
  const rawArg = (ctx.args[0] || "").toLowerCase();
  const arg = CAT_ALIASES[rawArg] || rawArg;
  // If a specific category or page number is passed (e.g. ^menu game), show detailed syntax cards.
  if (arg && (CAT_LABELS[arg] || /^\d+$/.test(arg))) {
    return helpCommand(ctx);
  }
  const allUsers = visibleCommands(ctx, { maxRole: "user" });
  const allAdmins = ctx.isAdmin ? visibleCommands(ctx, { minRole: "admin" }) : [];

  const order = ["system", "ai", "tool", "info", "media", "game_reg", "game_daily", "game", "minigame"];
  const labelOf = (c) => `${p}${c.name}`;
  const sections = order
    .map((key) => ({
      key,
      title: CAT_LABELS[key],
      commands: allUsers.filter((c) => c.cat === key).map(labelOf),
    }))
    .filter((s) => s.commands.length > 0);
  if (allAdmins.length) {
    const buffCmds = allAdmins.filter((c) => c.cat === "admin_buff").map(labelOf);
    if (buffCmds.length) {
      sections.push({ key: "admin_buff", title: CAT_LABELS.admin_buff, commands: buffCmds });
    }
    const otherAdminCmds = allAdmins.filter((c) => c.cat !== "admin_buff").map(labelOf);
    if (otherAdminCmds.length) {
      sections.push({ key: "admin", title: CAT_LABELS.admin, commands: otherAdminCmds });
    }
  }

  const totalCount = allUsers.length + allAdmins.length;
  const name = ctx.name || "Bạn";
  const footer = `Chi tiết từng nhóm: ${p}help game | ${p}help minigame  •  Tìm lệnh: ${p}cmd find <từ>`;
  let imagePath = null;
  try {
    imagePath = await createMenuImage({
      botName: String(ctx.api?.botConfig?.nameServer || "ZALO BOT"),
      prefix: p,
      userName: name,
      totalCount,
      sections,
      footer,
    });
    await sendMessageImageNotQuote(ctx.api, {
      message: `${name} - MENU TOÀN BỘ ${totalCount} LỆNH\n${footer}`,
      mentions: ctx.isGroup ? [{ pos: 0, uid: ctx.uid, len: name.length }] : undefined,
    }, ctx.message.threadId, imagePath, 600000, true, false, ctx.message.type);
  } catch (error) {
    console.error("[menu] Không gửi được ảnh, chuyển sang help:", error.message);
    return helpCommand(ctx);
  } finally {
    if (imagePath) await fs.unlink(imagePath).catch(() => {});
  }
}

// Command names in green bold, like the old !cmd.
function listStyle(text, isMap) {
  const styles = [MessageStyle(0, text.length, null, SIZE_14, false)];
  const pattern = isMap ? /^\d+\.\s+([^:\n]+):/gm : /^\d+\.\s+.*?:\s+([^\n]+)$/gm;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const offset = match.index + match[0].indexOf(match[1]);
    styles.push(MessageStyle(offset, match[1].length, COLOR_GREEN, SIZE_14, IS_BOLD));
  }
  return MultiMsgStyle(styles);
}

function detail(c, n) {
  return [
    `${n}. Lệnh: ${c.name}`,
    `   Mô tả: ${c.desc}`,
    `   Cú pháp: ${c.usage}`,
    ...(c.role !== "user" ? [`   Quyền hạn: ${ROLE_NAMES[c.role]}`] : []),
    "",
  ].join("\n");
}

/** Splits a multi-line message into Zalo-safe chunks (<= maxLen chars) on newline boundaries. */
function splitByLines(text, maxLen = 1550) {
  if (text.length <= maxLen) return [text];
  const chunks = [];
  let cur = "";
  for (const line of text.split("\n")) {
    const next = cur ? `${cur}\n${line}` : line;
    if (next.length > maxLen && cur) {
      chunks.push(cur);
      cur = line;
    } else {
      cur = next;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

/** !cmd [trang] | !cmd admin [trang] | !cmd map [admin|shop|ai|tool|info|media|game] | !cmd find <từ khoá> */
export async function cmdCommand(ctx) {
  const p = ctx.prefix;
  const [first = "", second = ""] = ctx.args.map((a) => a.toLowerCase());
  const pool = (admin) => (admin ? visibleCommands(ctx, { minRole: "admin" }) : visibleCommands(ctx, { maxRole: "user" }));
  let text, isMap = false, ttl = 180000;

  if (first === "find") {
    const term = ctx.args.slice(1).join(" ").toLowerCase();
    if (!term) return ctx.fail(`Nhập từ khoá cần tìm.\nVí dụ: ${p}cmd find xu`);
    const found = visibleCommands(ctx).filter((c) => c.name.includes(term) || c.desc.toLowerCase().includes(term) || (c.aliases || []).some((a) => a.includes(term)));
    if (!found.length) return ctx.fail(`Không có lệnh nào khớp với "${term}".`);
    text = `Kết quả tìm kiếm cho "${term}" (${found.length}):\n\n${found.map((c, i) => detail(c, i + 1)).join("\n")}`;
    ttl = 60000;
  } else if (first === "map") {
    const admin = second === "admin";
    if (admin && !ctx.isAdmin) return ctx.fail("Bạn không có quyền xem lệnh admin.");
    let list = pool(admin);
    let label = admin ? "admin" : "thành viên";
    const catKey = CAT_ALIASES[second] || second;
    if (!admin && CAT_LABELS[catKey]) {
      list = list.filter((c) => c.cat === catKey);
      label = `nhóm ${CAT_LABELS[catKey]}`;
    }
    text = `Toàn bộ lệnh ${label} (${list.length} lệnh):\n\n${list.map((c, i) => `${i + 1}. ${c.name}: ${c.desc}`).join("\n")}`;
    isMap = true;
    ttl = 300000;
  } else {
    const admin = first === "admin";
    if (admin && !ctx.isAdmin) return ctx.fail("Bạn không có quyền xem lệnh admin.");
    const list = pool(admin);
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    const page = Math.min(pages, Math.max(1, parseInt(admin ? second : first) || 1));
    const start = (page - 1) * PER_PAGE;
    text = [
      admin ? "Danh sách lệnh admin:\n" : "Danh sách lệnh:\n",
      list.slice(start, start + PER_PAGE).map((c, i) => detail(c, start + i + 1)).join("\n"),
      `Trang ${page}/${pages}`,
      `Dùng ${p}cmd ${admin ? "admin " : ""}[số trang] để xem các trang khác.`,
      `Dùng ${p}cmd map ${admin ? "admin " : "[shop|ai|tool|info|media|game|minigame] "}để xem toàn bộ lệnh.`,
    ].join("\n");
  }

  const chunks = splitByLines(text, 1550);
  for (let i = 0; i < chunks.length; i++) {
    const part = chunks.length > 1 ? `[Phần ${i + 1}/${chunks.length}]\n${chunks[i]}` : chunks[i];
    await sendMessageFromSQLBold14(ctx.api, ctx.message,
      { success: true, message: part, contentOnly: true, mentionSender: false, style: listStyle(part, isMap) }, false, ttl);
    if (i < chunks.length - 1) await new Promise((r) => setTimeout(r, 350));
  }
}
