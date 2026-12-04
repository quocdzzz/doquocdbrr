// Group switches from the old botzalo: welcome, bye, updategroup, kickimg, blockimg, antilink, antispam, mute, unmute.
import { MessageMention, MessageType } from "../api-zalo/index.js";
import { sendMessageStateQuote } from "../chat-style/chat-style.js";
import { getGroupInfo, getGroupSettings, getUserInfoData, groupAdmins, updateGroupSettings } from "../services/group-settings.js";
import { isSameLinkEntry } from "../services/link-detector.js";
import { targetOf } from "./index.js";

const TOGGLES = {
  welcome: { key: "welcomeGroup", text: "chào mừng thành viên mới" },
  bye: { key: "byeGroup", text: "tạm biệt thành viên rời nhóm" },
  updategroup: { key: "updateGroup", text: "cập nhật thông tin nhóm" },
  kickimg: { key: "enableKickImage", text: "thông báo kick thành viên" },
  blockimg: { key: "enableBlockImage", text: "thông báo block thành viên" },
  antispam: { key: "antiSpam", text: "chống spam" },
  antilink: { key: "removeLinks", text: "xóa link" },
};

const say = (ctx, text, state = false) => sendMessageStateQuote(ctx.api, ctx.message, text, state, 300000);

/** !welcome | !bye | !updategroup | !kickimg | !blockimg | !antispam [on|off]: no option flips it. */
export async function groupToggleCommand(ctx, name) {
  if (!ctx.isGroup) return ctx.fail("Lệnh này chỉ dùng trong nhóm.");
  const { key, text } = TOGGLES[name];
  const option = (ctx.args[0] || "").toLowerCase();
  if (option && option !== "on" && option !== "off") return ctx.fail(`Cú pháp không hợp lệ. Vui lòng sử dụng '${ctx.prefix}${name} [on/off]'.`);
  const current = await getGroupSettings(ctx.api, ctx.message.threadId);
  const on = option ? option === "on" : !current[key];
  await updateGroupSettings(ctx.api, ctx.message.threadId, { [key]: on });
  return say(ctx, name === "antilink" ? `Chức năng xóa link đã được ${on ? "bật" : "tắt"}!` : `Đã ${on ? "bật" : "tắt"} chức năng ${text}!`, on);
}

/** !antilink [on|off] | add <link> | remove <link> | list */
export async function antiLinkCommand(ctx) {
  if (!ctx.isGroup) return ctx.fail("Lệnh này chỉ dùng trong nhóm.");
  const [rawOp = "", link] = ctx.args;
  const op = rawOp.toLowerCase();
  const groupId = ctx.message.threadId;
  const whiteLinks = (await getGroupSettings(ctx.api, groupId)).whiteLinks || [];
  if (op === "list") {
    return say(ctx, whiteLinks.length ? `Danh sách link được phép gửi trong nhóm:\n${whiteLinks.map((l, i) => `${i + 1}. ${l}`).join("\n")}` : "Nhóm này chưa có link nào trong danh sách trắng!");
  }
  if (op === "add" || op === "remove") {
    if (!link) return say(ctx, `Vui lòng nhập link cần ${op === "add" ? "đưa vào" : "xóa khỏi"} danh sách trắng!`);
    const exists = whiteLinks.some((l) => isSameLinkEntry(l, link));
    if (op === "add") {
      if (exists) return say(ctx, `Cụm link: ${link} -> đã nằm trong danh sách link được gửi và không bị xóa!`);
      await updateGroupSettings(ctx.api, groupId, { whiteLinks: [...whiteLinks, link] });
      return say(ctx, `Đã thêm link: ${link} vào danh sách link được gửi và không bị xóa!`);
    }
    if (!exists) return say(ctx, `Cụm link: ${link} -> không nằm trong danh sách link được gửi và không bị xóa!`);
    await updateGroupSettings(ctx.api, groupId, { whiteLinks: whiteLinks.filter((l) => !isSameLinkEntry(l, link)) });
    return say(ctx, `Đã xóa link: ${link} khỏi danh sách link được gửi và không bị xóa!`);
  }
  if (op && op !== "on" && op !== "off") return say(ctx, `Sai cú pháp.\nDùng: ${ctx.prefix}antilink on | off | add <link> | remove <link> | list`);
  return groupToggleCommand(ctx, "antilink");
}

function resolveMuteTarget(ctx) {
  const fromMentionOrArg = targetOf(ctx, 0);
  if (fromMentionOrArg) return fromMentionOrArg;
  const quoteUid = ctx.message.data?.quote?.ownerId ?? ctx.message.data?.reply?.uid;
  if (quoteUid && String(quoteUid) !== "0") {
    return { uid: String(quoteUid), name: String(ctx.message.data?.quote?.fromD || "") };
  }
  return null;
}

const MUTE_UNIT_MS = { s: 1000, m: 60_000, p: 60_000, h: 3_600_000, d: 86_400_000 };

function parseMuteDuration(args) {
  const idx = args.findIndex((a) => /^\d+[smphd]?$/i.test(a) && !/^\d{5,30}$/.test(a));
  if (idx === -1) return { ms: 0, label: "vĩnh viễn", reasonArgs: args };
  const raw = args[idx].toLowerCase();
  const num = parseInt(raw, 10);
  const unit = /[smphd]$/.test(raw) ? raw.slice(-1) : "m";
  const ms = Math.max(1000, num * (MUTE_UNIT_MS[unit] || 60_000));
  const unitText = unit === "s" ? "giây" : unit === "h" ? "giờ" : unit === "d" ? "ngày" : "phút";
  const reasonArgs = args.filter((_, i) => i !== idx);
  return { ms, label: `${num} ${unitText}`, reasonArgs };
}

/** !mute / !câm / !nín @tag [thời gian] [lý do] | !mute list */
export async function muteCommand(ctx) {
  if (!ctx.isGroup) return ctx.fail("Lệnh này chỉ dùng trong nhóm.");
  const groupId = String(ctx.message.threadId);
  const first = (ctx.args[0] || "").toLowerCase();
  const settings = await getGroupSettings(ctx.api, groupId);
  const muted = { ...(settings.mutedUsers || {}) };

  if (first === "list" || first === "ds") {
    const now = Date.now();
    const active = Object.entries(muted).filter(([, v]) => !v.until || Number(v.until) > now);
    if (!active.length) return ctx.ok("Hiện không có thành viên nào đang bị mute trong nhóm này.");
    const lines = active.map(([uid, v], i) => {
      const rem = v.until ? `còn ${Math.max(1, Math.ceil((Number(v.until) - now) / 60_000))} phút` : "vĩnh viễn";
      return `${i + 1}. ${v.name || uid} (${uid}) — ${rem}${v.reason ? ` | Lý do: ${v.reason}` : ""}`;
    });
    return ctx.ok(`🔇 DANH SÁCH ĐANG BỊ MUTE (${active.length}):\n${lines.join("\n")}`);
  }

  const target = resolveMuteTarget(ctx);
  if (!target) {
    return ctx.fail(`Dùng: ${ctx.prefix}mute @tag [thời gian: 10m|1h|1d] [lý do]\nHoặc reply tin nhắn cần mute, hoặc ${ctx.prefix}mute list`);
  }
  const targetUid = String(target.uid);
  const botId = String(ctx.api.getBotId());
  if (targetUid === botId) return ctx.fail("Không thể tự mute chính bot.");
  if (targetUid === ctx.uid) return ctx.fail("Bạn không thể tự mute chính mình.");

  const info = await getGroupInfo(ctx.api, groupId, { fresh: true });
  const admins = groupAdmins(info);
  if (!admins.includes(botId)) {
    return ctx.fail("Bot cần quyền Trưởng/Phó nhóm để có thể xóa tin nhắn của người bị mute.");
  }
  if (admins.includes(targetUid)) {
    return ctx.fail("Không thể mute Trưởng nhóm hoặc Phó nhóm.");
  }

  const argStart = target.uid === ctx.args[0] ? 1 : 0;
  const { ms, label, reasonArgs } = parseMuteDuration(ctx.args.slice(argStart));
  const reason = reasonArgs.join(" ").trim();
  const profile = target.name ? null : await getUserInfoData(ctx.api, targetUid).catch(() => null);
  const targetName = target.name || profile?.name || targetUid;
  const until = ms ? Date.now() + ms : 0;

  muted[targetUid] = { name: targetName, until, reason, by: ctx.uid, at: Date.now() };
  await updateGroupSettings(ctx.api, groupId, { mutedUsers: muted });

  const msg = `🔇 Đã mute ${targetName} (${label})${reason ? `\nLý do: ${reason}` : ""}.\nMọi tin nhắn của người này trong nhóm sẽ bị xóa tự động.`;
  return ctx.api.sendMessage(
    { msg, mentions: [MessageMention(targetUid, targetName.length, "🔇 Đã mute ".length)], quote: ctx.message, ttl: 300000 },
    groupId,
    MessageType.GroupMessage,
  );
}

/** !unmute / !gỡcâm @tag | reply | uid | all */
export async function unmuteCommand(ctx) {
  if (!ctx.isGroup) return ctx.fail("Lệnh này chỉ dùng trong nhóm.");
  const groupId = String(ctx.message.threadId);
  const settings = await getGroupSettings(ctx.api, groupId);
  const muted = { ...(settings.mutedUsers || {}) };

  if ((ctx.args[0] || "").toLowerCase() === "all") {
    const count = Object.keys(muted).length;
    if (!count) return ctx.ok("Hiện không có ai bị mute trong nhóm này.");
    await updateGroupSettings(ctx.api, groupId, { mutedUsers: {} });
    return ctx.ok(`🔊 Đã gỡ mute cho toàn bộ ${count} thành viên.`);
  }

  const target = resolveMuteTarget(ctx);
  if (!target) {
    return ctx.fail(`Dùng: ${ctx.prefix}unmute @tag (hoặc reply tin nhắn / ${ctx.prefix}unmute all)`);
  }
  const targetUid = String(target.uid);
  const entry = muted[targetUid];
  if (!entry) return ctx.fail("Người này hiện không bị mute trong nhóm.");

  const targetName = target.name || entry.name || targetUid;
  delete muted[targetUid];
  await updateGroupSettings(ctx.api, groupId, { mutedUsers: muted });

  const msg = `🔊 Đã gỡ mute cho ${targetName}.`;
  return ctx.api.sendMessage(
    { msg, mentions: [MessageMention(targetUid, targetName.length, "🔊 Đã gỡ mute cho ".length)], quote: ctx.message, ttl: 300000 },
    groupId,
    MessageType.GroupMessage,
  );
}
