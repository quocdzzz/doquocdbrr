// !myacc: manage the bot's own Zalo account (name, avatar, friends, group invites, privacy settings).
// Ported from the main bot's handleUpdateProfile (commands/bot-manager/utilities.js).
import fs from "fs/promises";
import path from "path";
import { getSetting, setSetting } from "../database/db.js";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { getUserInfoData } from "../services/group-settings.js";
import { createAvatarListImage, createPeopleListImage } from "../utils/account-canvas.js";
import { getContent, removeMention } from "../utils/format-util.js";
import { noJxl } from "../utils/util.js";
import { tempDir } from "../utils/io-json.js";

const SETTINGS = [
  { key: "view_birthday", name: "Hiện Ngày Sinh", values: [{ val: 0, label: "Ẩn" }, { val: 1, label: "Hiển thị tất cả" }, { val: 2, label: "Chỉ hiển thị ngày/tháng" }] },
  { key: "show_online_status", name: "Trạng Thái Truy Cập", values: [{ val: 0, label: "Tắt" }, { val: 1, label: "Mở" }] },
  { key: "display_seen_status", name: "Hiện Trạng Thái Đã Xem", values: [{ val: 0, label: "Tắt" }, { val: 1, label: "Mở" }] },
  { key: "receive_message", name: "Nhận Tin Nhắn", values: [{ val: 1, label: "Tất Cả" }, { val: 2, label: "Chỉ Bạn Bè" }] },
  { key: "accept_stranger_call", name: "Nhận Cuộc Gọi Từ Người Lạ", values: [{ val: 2, label: "Bạn Bè" }, { val: 3, label: "Tất Cả" }, { val: 4, label: "Bạn Bè và Người từng liên hệ" }] },
  { key: "add_friend_via_phone", name: "Kết bạn qua Số Điện Thoại", values: [{ val: 0, label: "Tắt" }, { val: 1, label: "Mở" }] },
  { key: "add_friend_via_qr", name: "Kết bạn qua QR", values: [{ val: 0, label: "Tắt" }, { val: 1, label: "Mở" }] },
  { key: "add_friend_via_group", name: "Kết bạn qua Nhóm Chung", values: [{ val: 0, label: "Tắt" }, { val: 1, label: "Mở" }] },
  { key: "add_friend_via_contact", name: "Kết bạn qua Danh Thiếp", values: [{ val: 0, label: "Tắt" }, { val: 1, label: "Mở" }] },
  { key: "display_on_recommend_friend", name: "Hiển thị trên danh sách bạn bè đề xuất", values: [{ val: 0, label: "Tắt" }, { val: 1, label: "Mở" }] },
  { key: "quickMessageStatus", name: "Tin Nhắn Nhanh", values: [{ val: 0, label: "Tắt" }, { val: 1, label: "Mở" }] },
  { key: "archivedChatStatus", name: "Chia mục Ưu tiên và Khác", values: [{ val: 0, label: "Tắt" }, { val: 1, label: "Mở" }] },
];

// Numbered lists shown to one user, so "friend accept 2" / "group join 1" / "friend unblock 3" can pick from them.
const LIST_TTL = 10 * 60 * 1000;
const lists = { friend: new Map(), group: new Map(), block: new Map() };
const listKey = (ctx) => `${ctx.api.getBotId()}:${ctx.uid}`;
const remember = (kind, ctx, list) => lists[kind].set(listKey(ctx), { list, timestamp: Date.now() });
setInterval(() => {
  for (const map of Object.values(lists)) for (const [key, v] of map) if (Date.now() - v.timestamp >= LIST_TTL) map.delete(key);
}, LIST_TTL).unref();

const FRIEND_SUBS = { add: "addfriend", remove: "unfriend", accept: "acceptfriend", reject: "rejectfriend", list: "listfriendrequest", undo: "undofriend", block: "blockfriend", unblock: "unblockfriend", listblock: "listblockfriend" };
const GROUP_SUBS = { list: "listgroupinvite", join: "joininvite", reject: "rejectinvite", info: "infoinvite" };

export async function myaccCommand(ctx) {
  const p = `${ctx.prefix}myacc`;
  let args = [...ctx.args];
  let sub = (args[0] || "").toLowerCase();
  if (!sub) return ctx.ok(helpText(p));

  if (sub === "friend") {
    const name = FRIEND_SUBS[(args[1] || "").toLowerCase()];
    if (!name) return ctx.fail(friendHelp(p));
    args = [name, ...args.slice(2)];
  } else if (sub === "group") {
    const name = GROUP_SUBS[(args[1] || "").toLowerCase()];
    if (!name) return ctx.fail(groupHelp(p));
    args = [name, ...args.slice(2)];
  } else if (sub === "avatarold" && (args[1] || "").toLowerCase() === "remove") {
    args = ["deleteavatarold", ...args.slice(2)];
  }
  sub = args[0].toLowerCase();
  const handler = HANDLERS[sub];
  if (!handler) return ctx.ok(invalidText(p));
  return handler(ctx, args.slice(1), p);
}

// ---- texts ----

function helpText(p) {
  return `Quản lý tài khoản:\n\n` +
    `1. Cập nhật Profile:\n` +
    `   • Đổi tên: ${p} setting [tên]\n` +
    `   • Cập nhật đầy đủ: ${p} setting [tên] [ngày_sinh] [giới_tính]\n` +
    `   • Đổi biệt danh bạn bè: ${p} friendalias [@user hoặc userId] [biệt danh mới]\n` +
    `   • Xóa biệt danh bạn bè: ${p} friendalias remove [@user hoặc userId]\n` +
    `2. Đổi ảnh đại diện:\n` +
    `   • Đổi avatar mới: ${p} avatar\n` +
    `     (Reply ảnh, hoặc gửi URL ảnh)\n` +
    `   • Đổi ảnh bìa: ${p} cover (bia/anhbia/background)\n` +
    `     (Reply ảnh, gửi ảnh kèm lệnh, hoặc gửi URL ảnh)\n` +
    `   • Sử dụng lại avatar cũ: ${p} avatarOld [index]\n` +
    `   • Danh sách avatar: ${p} avatarOld\n` +
    `   • Xóa avatar: ${p} avatarOld remove [index] ...\n` +
    `3. Quản lý bạn bè:\n` +
    `   • Gửi lời mời kết bạn: ${p} friend add (mention/reply)\n` +
    `   • Hủy kết bạn: ${p} friend remove (mention/reply)\n` +
    `   • Chấp nhận lời mời: ${p} friend accept (mention/reply)\n` +
    `   • Từ chối lời mời: ${p} friend reject (mention/reply)\n` +
    `   • Danh sách lời mời: ${p} friend list\n` +
    `   • Hủy lời mời đã gửi: ${p} friend undo [index/mention/reply]\n` +
    `   • Chặn bạn bè: ${p} friend block (mention/reply)\n` +
    `   • Bỏ chặn bạn bè: ${p} friend unblock (mention/reply/all)\n` +
    `   • Danh sách bạn bè bị chặn: ${p} friend listblock \n\n` +
    `4. Quản lý nhóm:\n` +
    `   • Xem danh sách group đang được mời: ${p} group list\n` +
    `   • Xem chi tiết lời mời: ${p} group info [index/groupId]\n` +
    `   • Tham gia group được mời: ${p} group join [index/groupId]\n` +
    `   • Từ chối group được mời: ${p} group reject [index/groupId]\n\n` +
    `5. Cài đặt Settings:\n` +
    `   ${p} settings [thứ tự] [giá trị]\n` +
    `   Ví dụ: ${p} settings 2 1\n\n` +
    `Hoặc ${p} settings để xem danh sách cài đặt`;
}

const friendHelp = (p) => `Lệnh không hợp lệ!\n\nCác lệnh friend:\n` +
  `• ${p} friend add (mention/reply)\n` +
  `• ${p} friend remove (mention/reply)\n` +
  `• ${p} friend accept [index/mention/reply]\n` +
  `• ${p} friend reject [index/mention/reply]\n` +
  `• ${p} friend list\n` +
  `• ${p} friend undo [index/mention/reply]\n` +
  `• ${p} friend block (mention/reply)\n` +
  `• ${p} friend unblock (mention/reply/all)\n` +
  `• ${p} friend listblock `;

const groupHelp = (p) => `Lệnh không hợp lệ!\n\nCác lệnh group:\n` +
  `• ${p} group list [trang]\n` +
  `• ${p} group info [index/groupId]\n` +
  `• ${p} group join [index/groupId]\n` +
  `• ${p} group reject [index/groupId]`;

const invalidText = (p) => `Cú pháp không hợp lệ!\n\n` +
  `• Đổi tên: ${p} setting [tên]\n` +
  `• Cập nhật Profile: ${p} setting [tên] [ngày_sinh] [giới_tính]\n` +
  `• Đổi biệt danh bạn bè: ${p} friendalias [@user hoặc userId] [biệt danh mới]\n` +
  `• Xóa biệt danh bạn bè: ${p} friendalias remove [@user hoặc userId]\n` +
  `• Đổi ảnh đại diện: ${p} avatar (reply ảnh/gửi ảnh/URL)\n` +
  `• Đổi ảnh bìa: ${p} cover (reply ảnh/gửi ảnh/URL)\n` +
  `• Sử dụng lại avatar cũ: ${p} avatarOld [index]\n` +
  `• Danh sách avatar: ${p} avatarOld\n` +
  `• Xóa avatar: ${p} avatarOld remove [index/photoId1] [index/photoId2] ...\n` +
  `• Gửi lời mời kết bạn: ${p} friend add (@user/reply)\n` +
  `• Hủy kết bạn: ${p} friend remove (@user/reply)\n` +
  `• Chấp nhận lời mời: ${p} friend accept (@user/reply)\n` +
  `• Từ chối lời mời: ${p} friend reject (@user/reply)\n` +
  `• Danh sách lời mời: ${p} friend list [trang]\n` +
  `• Hủy lời mời đã gửi: ${p} friend undo [index/@user/reply]\n` +
  `• Xem danh sách group đang được mời: ${p} group list\n` +
  `• Xem chi tiết lời mời: ${p} group info [index/groupId]\n` +
  `• Tham gia group được mời: ${p} group join [index/groupId]\n` +
  `• Từ chối group được mời: ${p} group reject [index/groupId]\n` +
  `• Cài đặt Settings: ${p} settings [thứ tự] [giá trị]\n`;

// ---- shared helpers ----

/** Runs fn; an API error is logged and answered as "<label>: <reason>". */
async function attempt(ctx, label, fn) {
  try {
    return await fn();
  } catch (error) {
    console.error(`[myacc] ${label}:`, error);
    return ctx.fail(`${label}: ${error.message || error}`);
  }
}

async function sendImage(ctx, imagePath, caption) {
  try {
    await sendMessageImageNotQuote(ctx.api, { message: caption }, ctx.message.threadId, imagePath, 300000, true, false, ctx.message.type);
  } finally {
    await fs.unlink(imagePath).catch(() => {});
  }
}

/** The @mentioned people, with the name as typed in the message. */
function mentioned(ctx) {
  const content = getContent(ctx.message);
  return (ctx.message.data.mentions || []).map((m) => ({
    uid: String(m.uid),
    dName: content.slice(m.pos, m.pos + m.len).replace(/^@/, "") || null,
  }));
}

/** The author of the replied-to message, or null. */
function repliedTo(ctx) {
  const quote = ctx.message.data.quote;
  const uid = quote?.ownerId ?? ctx.message.data.reply?.uid;
  if (!uid || String(uid) === "0") return null;
  return { uid: String(uid), dName: quote?.fromD || ctx.message.data.reply?.dName || "Người dùng" };
}

/** Zalo profiles for these uids, keyed by uid ({ name, avatar }; name is null when unknown). */
async function profiles(api, uids) {
  const out = {};
  await Promise.all(uids.map(async (uid) => {
    const p = await getUserInfoData(api, uid);
    out[uid] = { name: p.name !== String(uid) ? p.name : null, avatar: p.avatar || null };
  }));
  return out;
}

/** Calls action(uid) for every target; answers "<title><names>" for those that worked, or `none`. */
async function actOnEach(ctx, targets, action, title, none) {
  const done = [];
  await Promise.all(targets.map(async (t) => {
    try {
      await action(t.uid);
      done.push(t);
    } catch (error) {
      console.error(`[myacc] ${t.uid}:`, error.message || error);
    }
  }));
  if (!done.length) return ctx.fail(none);
  const info = await profiles(ctx.api, done.filter((t) => !t.dName).map((t) => t.uid));
  const names = done.map((t) => t.dName || info[t.uid]?.name || `ID ${t.uid}`);
  return ctx.ok(`${title}${names.join("\n")}`.trim());
}

/**
 * "accept 2" etc.: the person at that number in the user's last list. Returns the target,
 * null if arg is not a positive number (caller tries other ways), or false after replying why not.
 */
async function pickFromList(ctx, kind, arg, listCmd) {
  const index = parseInt(arg);
  if (isNaN(index) || index < 1) return null;
  const cached = lists[kind].get(listKey(ctx));
  const hint = `"${listCmd}"`;
  if (!cached) return kind === "block" ? null : (await ctx.fail(`Không tìm thấy danh sách lời mời. Vui lòng dùng ${hint} để xem danh sách trước.`), false);
  if (Date.now() - cached.timestamp >= LIST_TTL) return (await ctx.fail(`Danh sách đã hết hạn. Vui lòng dùng ${hint} để xem lại danh sách.`), false);
  const item = cached.list[index - 1];
  if (!item) return (await ctx.fail(`index không hợp lệ! Vui lòng dùng số từ 1 đến ${cached.list.length}.\n\nDùng ${hint} để xem danh sách.`), false);
  const uid = item.uid || item.fid || item.userId || item.id;
  if (!uid) return (await ctx.fail(`Không tìm thấy UID của người dùng ở vị trí ${index}.`), false);
  return { uid: String(uid), dName: item.name || item.displayName || item.zaloName || item.nickname || "Người dùng" };
}

/** Mentions, else the numbered list entry, else the replied-to person. Returns [] / false like pickFromList. */
async function friendTargets(ctx, args, listCmd) {
  const targets = mentioned(ctx);
  if (!targets.length && args[0]) {
    const picked = await pickFromList(ctx, "friend", args[0], listCmd);
    if (picked === false) return false;
    if (picked) targets.push(picked);
  }
  if (!targets.length) {
    const reply = repliedTo(ctx);
    if (reply) targets.push(reply);
  }
  return targets;
}

/** Group id from an index of the user's last "group list" or a raw id; null after replying why not. */
async function inviteGroupId(ctx, arg, p, usage) {
  if (!arg) return (await ctx.fail(usage), null);
  // Group ids are long numbers too; only a short number is a list index.
  if (!/^\d{1,3}$/.test(arg)) return arg;
  const hint = `"${p} group list"`;
  const cached = lists.group.get(listKey(ctx));
  if (!cached) return (await ctx.fail(`Không tìm thấy danh sách lời mời. Vui lòng dùng ${hint} để xem danh sách trước.`), null);
  if (Date.now() - cached.timestamp >= LIST_TTL) return (await ctx.fail(`Danh sách đã hết hạn. Vui lòng dùng ${hint} để xem lại danh sách.`), null);
  const index = Number(arg) - 1;
  const invitation = cached.list[index];
  if (!invitation) return (await ctx.fail(`index không hợp lệ! Vui lòng dùng số từ 1 đến ${cached.list.length}.\n\nDùng ${hint} để xem danh sách.`), null);
  const groupInfo = invitation.groupInfo || invitation.group || {};
  return groupInfo.groupId || groupInfo.id || (await ctx.fail(`Không tìm thấy Group ID ở vị trí ${index + 1}.`), null);
}

/** getFriendBlockList answers in several shapes. */
function blockedOf(response) {
  if (!response) return { list: [], hasMore: false };
  if (Array.isArray(response)) return { list: response, hasMore: false };
  const list = [response.data, response.list, response.data?.list, response.items].find(Array.isArray)
    || Object.values(response).find(Array.isArray) || [];
  return { list, hasMore: Boolean(response.data?.hasMore || response.hasMore) };
}

/** Every blocked user, page by page (at most 100 pages). */
async function allBlocked(api, count = 50) {
  const all = [];
  for (let page = 1; page <= 100; page++) {
    const { list, hasMore } = blockedOf(await api.getFriendBlockList(page, count));
    all.push(...list);
    if (list.length < count || !hasMore) break;
  }
  return all;
}

async function downloadImage(url, filePath) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > 5 * 1024 * 1024) throw new Error("File too large (max 5MB)");
  await fs.writeFile(filePath, buffer);
}

const settingsKey = (api) => `account:${api.getBotId()}`;

// ---- subcommands ----

/** Image URL from the replied-to image, an attached image or a URL in the text; null after replying why not. */
async function imageUrlOf(ctx, what) {
  const { message } = ctx;
  const quote = message.data.quote;
  if (quote?.attach) {
    let imageUrl;
    try {
      const attach = typeof quote.attach === "string" ? JSON.parse(quote.attach) : quote.attach;
      const params = attach.params ? (typeof attach.params === "string" ? JSON.parse(attach.params) : attach.params) : {};
      imageUrl = params.hd || attach.href;
    } catch {
      return (await ctx.fail("Dữ liệu ảnh không hợp lệ trong tin nhắn được reply!"), null);
    }
    return imageUrl || (await ctx.fail("Không tìm thấy URL ảnh hợp lệ trong tin nhắn được reply!"), null);
  }
  if (message.data.attachments?.length) {
    const first = message.data.attachments[0];
    return first.url || first.href || (await ctx.fail(`Không thể lấy được ảnh để đổi ${what}!`), null);
  }
  return removeMention(message).match(/https?:\/\/[^\s]+/)?.[0]
    || (await ctx.fail("Vui lòng reply vào tin nhắn có ảnh, gửi ảnh kèm lệnh, hoặc gửi URL ảnh!"), null);
}

/** Downloads the image to a temp file and hands its path to change(filePath). */
async function changeImage(ctx, { what, label, done, change }) {
  // Zalo's HD link is often .jxl, which the upload can't read; noJxl gives the same photo as a real JPEG.
  const imageUrl = noJxl(await imageUrlOf(ctx, what));
  if (!imageUrl) return;
  const filePath = path.join(tempDir, `account_${what === "avatar" ? "avatar" : "cover"}_${ctx.api.getBotId()}_${Date.now()}.jpg`);
  try {
    return await attempt(ctx, label, async () => {
      await fs.mkdir(tempDir, { recursive: true });
      await downloadImage(imageUrl, filePath);
      await change(filePath);
      return ctx.ok(done);
    });
  } finally {
    await fs.unlink(filePath).catch(() => {});
  }
}

const avatar = (ctx) => changeImage(ctx, {
  what: "avatar", label: "Lỗi khi đổi ảnh đại diện", done: "Đã đổi ảnh đại diện tài khoản thành công!",
  change: (filePath) => ctx.api.changeAccountAvatar(filePath),
});

// Neither this api-zalo nor the main bot's has a cover-photo endpoint; this works once
// api.changeAccountCover(filePath) is added, and says so until then.
async function cover(ctx) {
  if (typeof ctx.api.changeAccountCover !== "function") {
    return ctx.fail("Bot chưa hỗ trợ đổi ảnh bìa: thiếu API Zalo đổi ảnh bìa (changeAccountCover).");
  }
  return changeImage(ctx, {
    what: "ảnh bìa", label: "Lỗi khi đổi ảnh bìa", done: "Đã đổi ảnh bìa tài khoản thành công!",
    change: (filePath) => ctx.api.changeAccountCover(filePath),
  });
}

async function sendAvatarList(ctx, photos, p, more = false) {
  return attempt(ctx, "Lỗi khi tạo canvas danh sách avatar", async () => {
    const imagePath = await createAvatarListImage(photos);
    let caption = `Sử dụng: ${p} avatarOld [index]\nVí dụ: ${p} avatarOld 1`;
    if (more) caption += `\n\nDùng: ${p} listavatar để xem thêm`;
    await sendImage(ctx, imagePath, caption);
  });
}

async function listAvatar(ctx, args, p) {
  const n = parseInt(args[0]), pg = parseInt(args[1]);
  const count = n > 0 ? Math.min(n, 100) : 50;
  const page = pg > 0 ? pg : 1;
  return attempt(ctx, "Lỗi khi lấy danh sách avatar", async () => {
    const response = await ctx.api.getAvatarList(count, page);
    if (!response?.photos?.length) return ctx.ok(`Danh sách avatar:\n\nTrang: ${page}\nSố lượng: ${count}\n\nKhông tìm thấy avatar nào.`);
    return sendAvatarList(ctx, response.photos, p);
  });
}

async function deleteAvatarOld(ctx, args, p) {
  const inputs = args.filter((a) => a.trim());
  if (!inputs.length) {
    return ctx.ok(`Xóa avatar:\n\n` +
      `Cú pháp: ${p} avatarOld remove [index/photoId1] [index/photoId2] ...\n\n` +
      `Ví dụ:\n${p} avatarOld remove 1\n${p} avatarOld remove 1 2 3\n${p} avatarOld remove photo123\n${p} avatarOld remove photo123 photo456 photo789`);
  }
  return attempt(ctx, "Lỗi khi xóa avatar", async () => {
    let photoIds = inputs;
    if (inputs.some((a) => parseInt(a) > 0)) {
      const list = await ctx.api.getAvatarList(100, 1);
      if (!list?.photos?.length) return ctx.fail("Không tìm thấy avatar nào trong lịch sử!");
      photoIds = [];
      for (const a of inputs) {
        const num = parseInt(a);
        if (!(num > 0)) { photoIds.push(a); continue; }
        if (num > list.photos.length) return ctx.fail(`index ${num} không hợp lệ! Chỉ có ${list.photos.length} avatar trong danh sách.`);
        photoIds.push(list.photos[num - 1].photoId);
      }
    }
    const response = await ctx.api.deleteAvatar(photoIds);
    const deleted = response?.delPhotoIds || [];
    if (!deleted.length) return ctx.ok("Không thể xóa avatar nào. Vui lòng kiểm tra lại photo ID!");
    let text = `Đã xóa thành công (${deleted.length}):\n` + deleted.map((id, i) => `${i + 1}. ${id}\n`).join("");
    const errors = Object.entries(response.errMap || {});
    if (errors.length) text += `Lỗi (${errors.length}):\n` + errors.map(([id, e], i) => `${i + 1}. ${id}: Lỗi ${e.err}\n`).join("");
    return ctx.ok(text);
  });
}

async function reuseAvatar(ctx, args, p) {
  return attempt(ctx, "Lỗi khi sử dụng lại avatar", async () => {
    if (!args[0]?.trim()) {
      const response = await ctx.api.getAvatarList(100, 1);
      if (!response?.photos?.length) return ctx.ok(`Danh sách avatar:\n\nKhông tìm thấy avatar nào.`);
      return sendAvatarList(ctx, response.photos, p, Boolean(response.hasMore && response.nextPhotoId));
    }
    const order = parseInt(args[0]);
    if (isNaN(order) || order < 1) return ctx.fail("index phải là số nguyên dương!");
    const response = await ctx.api.getAvatarList(100, 1);
    if (!response?.photos?.length) return ctx.fail("Không tìm thấy avatar nào trong lịch sử!");
    if (order > response.photos.length) return ctx.fail(`index không hợp lệ! Chỉ có ${response.photos.length} avatar trong danh sách.`);
    await ctx.api.reuseAvatar(response.photos[order - 1].photoId);
    return ctx.ok(`Đã đặt lại avatar cũ`);
  });
}

async function addFriend(ctx, args, p) {
  const targets = mentioned(ctx);
  const reply = repliedTo(ctx);
  if (!targets.length && reply) targets.push(reply);
  if (!targets.length) return ctx.fail(`Dùng "${p} friend add @mention" hoặc trả lời tin nhắn để gửi lời mời kết bạn!`);
  const text = args.join(" ") || "Chào Bạn, Tớ Là Bot của Nguyễn Phi Hoàng ạ...";
  return attempt(ctx, "Lỗi khi gửi kết bạn", () => actOnEach(ctx, targets, (uid) => ctx.api.sendFriendRequest(uid, text, "vi"),
    `Đã gửi lời mời kết bạn đến: `, `Không thể gửi lời mời kết bạn đến bất kỳ ai.`));
}

/** accept / reject / undo: mention, number from "friend list", or reply. */
function friendRequestAction(verb, apiMethod, title, label) {
  return async (ctx, args, p) => {
    const targets = await friendTargets(ctx, args, `${p} friend list`);
    if (targets === false) return;
    if (!targets.length) {
      return ctx.fail(verb === "undo"
        ? `Dùng "${p} friend undo [index]" hoặc "${p} friend undo @mention" hoặc reply tin nhắn để hủy lời mời kết bạn đã gửi!\n\nVí dụ:\n${p} friend undo 1\n${p} friend undo @user`
        : `Dùng "${p} friend ${verb} [index/@mention/reply]" để ${verb === "accept" ? "chấp nhận" : "từ chối"} kết bạn!\n\nVí dụ:\n${p} friend ${verb} 1\n${p} friend ${verb} @user`);
    }
    return attempt(ctx, `Lỗi khi ${label}`, () => actOnEach(ctx, targets, (uid) => ctx.api[apiMethod](uid), title,
      `Không thể ${label} với bất kỳ ai.`));
  };
}

async function listFriendRequests(ctx) {
  return attempt(ctx, "Lỗi khi lấy danh sách lời mời kết bạn", async () => {
    const response = await ctx.api.getFriendRequestList();
    if (!response) return ctx.fail(`Không thể lấy danh sách lời mời kết bạn.`);
    const requests = Array.isArray(response.data) ? response.data : [];
    if (!requests.length) return ctx.fail(`Không có lời mời kết bạn nào.`);
    remember("friend", ctx, requests);
    try {
      const info = await profiles(ctx.api, requests.map((r) => r.uid || r.userId).filter(Boolean).map(String));
      const items = requests.map((r) => {
        const uid = r.uid || r.userId;
        const known = info[uid] || {};
        return {
          name: r.displayName || r.zaloName || known.name || "Người dùng",
          avatar: r.avatar || r.avatarUrl || known.avatar,
          lines: [uid ? `UID: ${uid}` : "", r.recommTime ? new Date(r.recommTime * 1000).toLocaleString("vi-VN") : ""].filter(Boolean),
        };
      });
      const imagePath = await createPeopleListImage({ title: "FRIEND REQUESTS", subtitle: `Danh Sách Lời Mời Kết Bạn (${requests.length})`, items, columns: requests.length > 8 ? 2 : 1 });
      await sendImage(ctx, imagePath, `Danh sách lời mời kết bạn`);
    } catch (error) {
      console.error("[myacc] Lỗi khi tạo hoặc gửi ảnh danh sách:", error);
    }
  });
}

async function listGroupInvites(ctx, args, p) {
  // "group list [trang]" pages the invitations (page, 0-based); mpage pages each group's member preview.
  const page = Math.max(0, (parseInt(args[0]) || 1) - 1);
  const mpage = parseInt(args[1]) || 1;
  const invPerPage = parseInt(args[2]) || 12;
  const mcount = parseInt(args[3]) || 10;
  return attempt(ctx, "Lỗi khi lấy danh sách lời mời tham gia nhóm", async () => {
    const response = await ctx.api.getGroupInvitationList({ mpage, page, invPerPage, mcount });
    if (!response) return ctx.fail(`Không thể lấy danh sách lời mời tham gia nhóm. Response: null`);
    const d = response.data;
    let invitations = [response.invitations, d?.invitations, d, d?.list, d?.items, d?.data, response].find(Array.isArray) || [];
    if (Array.isArray(invitations[0])) invitations = invitations.flat();
    const total = d?.total || d?.totalCount || response.total || response.totalCount || invitations.length;
    const hasMore = Boolean(d?.hasMore || response.hasMore);
    if (!invitations.length) return ctx.fail(`Không có lời mời tham gia nhóm nào.`);
    remember("group", ctx, invitations);

    let text = `Danh sách lời mời tham gia nhóm (${invitations.length}${total > 0 ? `/${total}` : ""}):\n\n`;
    invitations.forEach((inv, i) => {
      const g = inv.groupInfo || inv.group || inv.groupData || inv;
      const who = inv.inviterInfo || inv.inviter || inv.inviterData || inv.inviterUser || inv.user || inv.sender || {};
      const groupName = g.name || g.groupName || g.title || inv.groupName || inv.name || inv.title || inv.group_name || "Nhóm không tên";
      const groupId = g.groupId || g.id || g.grid || g.gid || inv.groupId || inv.id || inv.grid || inv.gid || inv.group_id || "N/A";
      const inviter = who.dName || who.zaloName || who.name || who.displayName || who.nickname
        || inv.inviterName || inv.inviter_name || inv.senderName || inv.userName || inv.dName || "Người dùng";
      const ts = Number(inv.expiredTs || inv.expiredTime || inv.expireTime || inv.expire_time);
      text += `${i + 1}. ${groupName}\n   ID: ${groupId}\n   Người mời: ${inviter}\n`;
      if (ts > 0) text += `   Hết hạn: ${new Date(ts).toLocaleString("vi-VN")}\n`;
      text += `\n`;
    });
    if (hasMore) text += `Dùng: ${p} group list ${page + 2} để xem thêm`;
    text += `\n\nDùng: ${p} group info [index] để xem chi tiết\nDùng: ${p} group join [index] để tham gia\nDùng: ${p} group reject [index] để từ chối`;
    return ctx.ok(text.trim());
  });
}

async function inviteInfo(ctx, args, p) {
  return attempt(ctx, "Lỗi khi xem lời mời nhóm", async () => {
    const groupId = await inviteGroupId(ctx, args[0], p,
      `Dùng "${p} group info [index]" hoặc "${p} group info [groupId]" để xem chi tiết lời mời!`);
    if (!groupId) return;
    const { groupInfo = {}, inviterInfo = {}, grCreatorInfo = {}, expiredTs } = await ctx.api.getGroupInviteBoxInfo(groupId);
    const expired = Number(expiredTs) > 0 ? new Date(Number(expiredTs)).toLocaleString("vi-VN") : "";
    const members = (groupInfo.currentMems || []).map((m) => m.dName || m.zaloName).filter(Boolean);
    return ctx.ok(
      `Lời mời vào nhóm: ${groupInfo.name || "Nhóm không tên"}\n` +
      `ID: ${groupInfo.groupId || groupId}\n` +
      `Thành viên: ${groupInfo.totalMember ?? "?"}\n` +
      `Người mời: ${inviterInfo.dName || inviterInfo.zaloName || "Không rõ"}\n` +
      `Trưởng nhóm: ${grCreatorInfo.dName || grCreatorInfo.zaloName || "Không rõ"}` +
      (expired ? `\nHết hạn: ${expired}` : "") +
      (groupInfo.desc ? `\nMô tả: ${groupInfo.desc}` : "") +
      (members.length ? `\nMột số thành viên: ${members.join(", ")}` : "") +
      `\n\n${p} group join ${args[0]} để tham gia, group reject ${args[0]} để từ chối`);
  });
}

async function joinInvite(ctx, args, p) {
  return attempt(ctx, "Lỗi khi tham gia nhóm", async () => {
    const groupId = await inviteGroupId(ctx, args[0], p,
      `Dùng "${p} group join [index]" hoặc "${p} group join [groupId]" để tham gia nhóm!\n\nVí dụ:\n${p} group join 1\n${p} group join 123456789`);
    if (!groupId) return;
    await ctx.api.joinGroupInviteBox(groupId);
    return ctx.ok(`Đã tham gia nhóm thành công!\n\nGroup ID: ${groupId}`);
  });
}

async function rejectInvite(ctx, args, p) {
  return attempt(ctx, "Lỗi khi từ chối lời mời nhóm", async () => {
    const groupId = await inviteGroupId(ctx, args[0], p,
      `Dùng "${p} group reject [index]" hoặc "${p} group reject [groupId]" để từ chối lời mời!\n\nVí dụ:\n${p} group reject 1\n${p} group reject 123456789`);
    if (!groupId) return;
    await ctx.api.removeGroupInviteBox(groupId);
    return ctx.ok(`Đã từ chối/xóa lời mời tham gia nhóm!\n\nGroup ID: ${groupId}`);
  });
}

async function unfriend(ctx, args, p) {
  const targets = mentioned(ctx);
  const reply = repliedTo(ctx);
  if (!targets.length && reply) targets.push(reply);
  if (!targets.length) return ctx.fail(`Dùng "${p} friend remove @mention" hoặc trả lời tin nhắn để huỷ kết bạn!`);
  return attempt(ctx, "Lỗi khi hủy kết bạn", () => actOnEach(ctx, targets, (uid) => ctx.api.removeFriend(uid),
    `Đã huỷ kết bạn với: `, `Không thể huỷ kết bạn với bất kỳ ai.`));
}

async function blockFriend(ctx, args, p) {
  const targets = mentioned(ctx);
  const reply = repliedTo(ctx);
  if (!targets.length && reply) targets.push(reply);
  if (!targets.length && args[0]) targets.push({ uid: String(args[0]), dName: null });
  if (!targets.length) {
    return ctx.fail(`Dùng "${p} friend block @mention" hoặc trả lời tin nhắn để chặn bạn bè!\n\nVí dụ:\n${p} friend block @user\n${p} friend block 123456789`);
  }
  return attempt(ctx, "Lỗi khi chặn bạn bè", () => actOnEach(ctx, targets, (uid) => ctx.api.blockUser(uid),
    `Đã chặn tin nhắn: \n `, `Không thể chặn bạn bè nào.`));
}

async function unblockFriend(ctx, args, p) {
  return attempt(ctx, "Lỗi khi bỏ chặn bạn bè", async () => {
    const targets = mentioned(ctx);
    if (!targets.length && (args[0] || "").toLowerCase() === "all") {
      const blocked = await allBlocked(ctx.api);
      if (!blocked.length) return ctx.fail(`Không có bạn bè nào bị chặn.`);
      let ok = 0, failed = 0;
      for (const user of blocked) {
        const uid = user.uid || user.userId;
        if (!uid) continue;
        try {
          await ctx.api.unblockUser(String(uid));
          ok++;
        } catch {
          failed++;
        }
      }
      return ctx.ok(`Đã bỏ chặn: ${ok}/${blocked.length} người \n` + (failed ? `\nThất bại: ${failed} người` : ""));
    }
    if (!targets.length && args[0]) {
      const picked = await pickFromList(ctx, "block", args[0], `${p} friend listblock`);
      if (picked === false) return;
      // No "listblock" list yet, or not a number: the argument is a user id.
      targets.push(picked || { uid: String(args[0]), dName: null });
    }
    const reply = repliedTo(ctx);
    if (!targets.length && reply) targets.push(reply);
    if (!targets.length) {
      return ctx.fail(`Dùng "${p} friend unblock [index/@mention/reply/all]" để bỏ chặn bạn bè!\n\nVí dụ:\n${p} friend unblock 1\n${p} friend unblock @user\n${p} friend unblock 123456789\n${p} friend unblock all\n\nDùng "${p} friend listblock" để xem danh sách trước.`);
    }
    return actOnEach(ctx, targets, (uid) => ctx.api.unblockUser(uid), `Đã bỏ chặn tin nhắn: `, `Không thể bỏ chặn bạn bè nào.`);
  });
}

async function listBlocked(ctx, args, p) {
  const pageArg = parseInt(args[0]), countArg = parseInt(args[1]);
  const page = pageArg > 0 ? pageArg : 1;
  const count = countArg > 0 ? countArg : 50;
  return attempt(ctx, "Lỗi khi lấy danh sách bạn bè bị chặn", async () => {
    // No page given: every page; with a page: just that one.
    let blocked, hasMore = false;
    if (args[0]) ({ list: blocked, hasMore } = blockedOf(await ctx.api.getFriendBlockList(page, count)));
    else blocked = await allBlocked(ctx.api, count);
    if (!blocked.length) return ctx.ok(`Không tìm thấy bạn bè nào bị chặn.`);
    remember("block", ctx, blocked);

    const info = await profiles(ctx.api, blocked.map((u) => String(u.uid || u.userId || "")).filter(Boolean));
    const items = blocked.map((u, i) => {
      const known = info[String(u.uid || u.userId || "")] || {};
      return { name: u.displayName || u.zaloName || known.name || `Người dùng ${i + 1}`, avatar: u.avatar || known.avatar, lines: ["Đã bị chặn"] };
    });
    const PER_IMAGE = 150;
    const pages = Math.ceil(items.length / PER_IMAGE);
    try {
      for (let i = 0; i < pages; i++) {
        const start = i * PER_IMAGE, part = items.slice(start, start + PER_IMAGE);
        const subtitle = pages === 1
          ? `Tổng: ${blocked.length} người${hasMore ? " (còn tiếp)" : ""}`
          : `Trang ${i + 1}/${pages} - ${start + 1}-${start + part.length}/${items.length} người${hasMore ? " (còn tiếp)" : ""}`;
        const imagePath = await createPeopleListImage({ title: "DANH SÁCH BẠN BÈ BỊ CHẶN", subtitle, items: part, columns: part.length > 10 ? 2 : 1, startIndex: start + 1 });
        await sendImage(ctx, imagePath, "");
      }
    } catch (error) {
      console.error("[myacc] Lỗi khi tạo canvas cho danh sách block list:", error);
      return ctx.ok(`Danh sách bạn bè bị chặn (${blocked.length}):\n\n` +
        blocked.map((u, i) => `${i + 1}. ${u.displayName || u.zaloName || `Người dùng ${i + 1}`}`).join("\n") +
        (hasMore ? `\n\nDùng: ${p} friend listblock ${page + 1} để xem trang tiếp theo` : "") +
        `\nDùng: ${p} friend unblock [index/@user/reply] để bỏ chặn`);
    }
  });
}

async function settings(ctx, args, p) {
  if (!args.length) {
    const current = await getSetting(settingsKey(ctx.api), {});
    let text = `Danh sách cài đặt:\n\nDùng: ${p} settings [thứ tự] [giá trị]\n\n`;
    text += SETTINGS.map((s, i) => {
      const value = Number(current[s.key] ?? (s.key === "archivedChatStatus" ? 0 : 1));
      return `${i + 1}. ${s.name}: ${value}\n   Giá trị:\n` +
        s.values.map((v) => (v.val === value ? `『 ${v.val} -> ${v.label} 』\n` : `   ${v.val} -> ${v.label}\n`)).join("");
    }).join("\n");
    return ctx.ok(text);
  }
  if (args.length < 2) {
    return ctx.ok(`Cú pháp: ${p} settings [thứ tự] [giá_trị]\n\nVí dụ: ${p} settings 2 1\n(Thứ tự 2 = Trạng Thái Truy Cập, giá trị 1 = Mở)`);
  }
  const order = parseInt(args[0]), value = parseInt(args[1]);
  if (isNaN(order) || isNaN(value)) return ctx.fail("Thứ tự và giá trị phải là số!");
  if (order < 1 || order > SETTINGS.length) return ctx.fail(`Thứ tự phải từ 1 đến ${SETTINGS.length}!`);
  const setting = SETTINGS[order - 1];
  const valid = setting.values.map((v) => v.val);
  if (!valid.includes(value)) return ctx.fail(`Giá trị không hợp lệ! Các giá trị hợp lệ: ${valid.join(", ")}`);
  await ctx.api.updateSettings(setting.key, value);
  // Zalo has no "read settings" call here, so the last values set are kept to show in the list.
  const current = await getSetting(settingsKey(ctx.api), {});
  await setSetting(settingsKey(ctx.api), { ...current, [setting.key]: value });
  return ctx.ok(`Đã cập nhật cài đặt "${setting.name}" thành ${setting.values.find((v) => v.val === value).label}!`);
}

function toYMD(dob) {
  if (!dob) return "2000-01-01";
  if (typeof dob === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dob)) return dob;
  const date = new Date(typeof dob === "number" ? dob * 1000 : dob);
  if (isNaN(date.getTime())) return "2000-01-01";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

async function setProfile(ctx, parts) {
  if (!parts.length) return ctx.fail("Vui lòng nhập tên hoặc đầy đủ: tên, ngày sinh (YYYY-MM-DD), giới tính (0/1/2)");
  const DOB = /^\d{4}-\d{2}-\d{2}$/;
  const dobAt = parts.findIndex((x) => DOB.test(x));

  // Name only: keep the current birthday and gender.
  if (dobAt === -1) {
    const name = parts.join(" ").trim();
    if (!name) return ctx.fail("Vui lòng nhập tên hợp lệ!");
    let profile;
    try {
      profile = (await ctx.api.getProfileMe()).profile;
    } catch {
      return ctx.fail("Không thể lấy thông tin profile hiện tại!");
    }
    const gender = typeof profile.gender === "string" ? parseInt(profile.gender) : profile.gender;
    await ctx.api.updateProfile({ profile: { name, dob: toYMD(profile.dob || profile.sdob), gender: Number.isNaN(gender) || gender == null ? 0 : gender } });
    return ctx.ok(`Đã cập nhật tên: ${name}`);
  }

  if (parts.length < 3) return ctx.fail("Vui lòng nhập đủ: tên, ngày sinh (YYYY-MM-DD), giới tính (0/1/2)");
  const dob = parts[dobAt];
  const nameParts = parts.slice(0, dobAt);
  const g = parseInt(parts[dobAt + 1]);
  const gender = [0, 1, 2].includes(g) ? g : null;
  if (!nameParts.length) return ctx.fail("Không tìm thấy ngày sinh hợp lệ (YYYY-MM-DD)!");
  if (gender === null) return ctx.fail("Vui lòng nhập giới tính: 0 = Nam, 1 = Nữ, 2 = Khác");
  const name = nameParts.join(" ");
  await ctx.api.updateProfile({ profile: { name, dob, gender } });
  return ctx.ok(`Đã cập nhật thông tin:\n- Tên: ${name}\n- Ngày sinh: ${dob}\n- Giới tính: ${["Nam", "Nữ", "Khác"][gender]}`);
}

/** Set a friend's alias: "<cmd> @user|userId <alias>". */
async function changeAlias(ctx, parts, p, cmd) {
  const mention = ctx.message.data.mentions?.[0];
  let friendId, alias;
  if (mention) {
    friendId = String(mention.uid);
    alias = parts.join(" ").trim();
  } else if (parts.length >= 2) {
    friendId = parts[0];
    alias = parts.slice(1).join(" ").trim();
  } else {
    return ctx.fail(`Thiếu thông tin!\n\nCách sử dụng:\n${p} ${cmd} [@user hoặc userId] [biệt danh mới]\n\nVí dụ:\n${p} ${cmd} @user Tên mới\n${p} ${cmd} 123456789 Tên mới`);
  }
  if (!alias) return ctx.fail(`Vui lòng nhập biệt danh mới!\n\nCách sử dụng:\n${p} ${cmd} [@user hoặc userId] [biệt danh mới]`);
  await ctx.api.changeFriendAlias(alias, String(friendId));
  return ctx.ok(`Đã đổi biệt danh thành công!`);
}

/** Remove a friend's alias: "<cmd> @user|userId". */
async function removeAlias(ctx, parts, p, cmd) {
  const mention = ctx.message.data.mentions?.[0];
  const friendId = mention ? String(mention.uid) : parts[0];
  if (!friendId) {
    return ctx.fail(`Thiếu thông tin!\n\nCách sử dụng:\n${p} ${cmd} [@user hoặc userId]\n\nVí dụ:\n${p} ${cmd} @user\n${p} ${cmd} 123456789`);
  }
  await ctx.api.removeFriendAlias(String(friendId));
  return ctx.ok(`Đã xóa biệt danh thành công!`);
}

const withLabel = (fn, cmd, label) => (ctx, args, p) => attempt(ctx, label, () => fn(ctx, args, p, cmd));

const HANDLERS = {
  avatar,
  cover,
  bia: cover,
  anhbia: cover,
  background: cover,
  listavatar: listAvatar,
  getavatarlist: listAvatar,
  deleteavatarold: deleteAvatarOld,
  delavatarold: deleteAvatarOld,
  avatarold: reuseAvatar,
  reuseavatar: reuseAvatar,
  reuse: reuseAvatar,
  addfriend: addFriend,
  kb: addFriend,
  acceptfriend: friendRequestAction("accept", "acceptFriendRequest", `Đã chấp nhận kết bạn với: `, "chấp nhận lời mời kết bạn"),
  rejectfriend: friendRequestAction("reject", "rejectFriendRequest", `Đã từ chối kết bạn với: `, "từ chối lời mời kết bạn"),
  undofriend: friendRequestAction("undo", "undoFriendRequest", `Đã hủy lời mời kết bạn với: `, "hủy lời mời kết bạn"),
  listfriendrequest: listFriendRequests,
  listfr: listFriendRequests,
  dsloimoi: listFriendRequests,
  listgroupinvite: listGroupInvites,
  listgroupinv: listGroupInvites,
  dsloimoinhom: listGroupInvites,
  infoinvite: inviteInfo,
  joininvite: joinInvite,
  acceptinvite: joinInvite,
  chapnhanloimoi: joinInvite,
  rejectinvite: rejectInvite,
  tuchoiloimoi: rejectInvite,
  delinvite: rejectInvite,
  unfriend,
  blockfriend: blockFriend,
  unblockfriend: unblockFriend,
  listblockfriend: listBlocked,
  settings: (ctx, args, p) => attempt(ctx, "Lỗi", () => settings(ctx, args, p)),
  setting: (ctx, args) => attempt(ctx, "Lỗi", () => setProfile(ctx, args)),
  friendalias: (ctx, args, p) => ((args[0] || "").toLowerCase() === "remove"
    ? attempt(ctx, "Lỗi", () => removeAlias(ctx, args.slice(1), p, "friendalias remove"))
    : attempt(ctx, "Lỗi", () => changeAlias(ctx, args, p, "friendalias"))),
  changefriendalias: withLabel(changeAlias, "changefriendalias", "Lỗi khi đổi biệt danh"),
  setalias: withLabel(changeAlias, "changefriendalias", "Lỗi khi đổi biệt danh"),
  removefriendalias: withLabel(removeAlias, "removefriendalias", "Lỗi khi xóa biệt danh"),
  removealias: withLabel(removeAlias, "removefriendalias", "Lỗi khi xóa biệt danh"),
  deletealias: withLabel(removeAlias, "removefriendalias", "Lỗi khi xóa biệt danh"),
};
