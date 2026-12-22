import { getAutoJoin, setAutoJoin, isEnabledFor, joinGroupLink, chatLocked, extractGroupLinks } from "../services/auto-join.js";

const JOIN_MESSAGES = {
  joined: "Đã tham gia vào nhóm thành công!",
  waiting: "Đã gửi yêu cầu tham gia nhóm này và đang chờ chủ nhóm phê duyệt!",
  member: "Đã là thành viên của nhóm này!",
  blocked: "Đã bị chặn tham gia nhóm này!",
  notfound: "Link này không tồn tại nhóm/cộng đồng nào!",
  limit_day: "Tài khoản đã hết lượt tham gia nhóm hôm nay (Zalo giới hạn), thử lại sau 0h.",
  limit_groups: "Tài khoản đã đạt số nhóm tối đa Zalo cho phép.",
};

export async function allGroupIds(api) {
  return Object.keys((await api.getAllGroups())?.gridVerMap || {});
}

/** autojoin on|off [all] */
export async function autoJoinCommand(ctx) {
  const [action, scope] = ctx.args.map((a) => a.toLowerCase());
  const usage = `Cách dùng:\n${ctx.prefix}autojoin on: Bật AutoJoin cho nhóm này\n${ctx.prefix}autojoin off: Tắt AutoJoin cho nhóm này\n${ctx.prefix}autojoin on all: Bật AutoJoin cho tất cả nhóm\n${ctx.prefix}autojoin off all: Tắt AutoJoin cho tất cả nhóm`;
  if (!["on", "off"].includes(action)) return ctx.fail(usage);
  const on = action === "on";
  if (scope === "all") {
    // Clear per-group overrides so "all" really applies everywhere, including groups joined later.
    const groups = Object.fromEntries((await allGroupIds(ctx.api)).map((id) => [id, on]));
    await setAutoJoin(ctx.api, { all: on, groups });
    return ctx.ok(on ? "Đã bật AutoJoin cho tất cả nhóm!" : "Đã tắt AutoJoin cho tất cả nhóm!");
  }
  if (!ctx.isGroup) return ctx.fail(`Dùng trong nhóm, hoặc ${ctx.prefix}autojoin ${action} all`);
  const groupId = String(ctx.message.threadId);
  if (on && isEnabledFor(await getAutoJoin(ctx.api), groupId)) return ctx.fail("AutoJoin đã bật từ trước!");
  await setAutoJoin(ctx.api, { groups: { [groupId]: on } });
  return ctx.ok(on ? "Đã bật AutoJoin cho nhóm này, bot sẽ tự vào các link nhóm Zalo gửi ở đây." : "Đã tắt AutoJoin cho nhóm này.");
}

/** join <link> | join auto [all] [on|off] | join check all out blockchat */
export async function joinCommand(ctx) {
  const p = ctx.prefix;
  const [first = "", ...rest] = ctx.args;
  const sub = first.toLowerCase();

  if (sub === "auto") {
    const words = rest.map((a) => a.toLowerCase()).filter((a) => a !== "all");
    const config = await getAutoJoin(ctx.api);
    const on = words[0] ? words[0] === "on" : !config.all;
    ctx.args = [on ? "on" : "off", "all"];
    return autoJoinCommand(ctx);
  }

  if (sub === "check") {
    if (!/out/.test(rest.join(" ")) || !/blockchat|lockchat|khoachat/.test(rest.join(" "))) {
      return ctx.fail(`Dùng: ${p}join check all out blockchat`);
    }
    const ids = await allGroupIds(ctx.api);
    const locked = [];
    for (let i = 0; i < ids.length; i += 50) {
      const info = await ctx.api.getGroupInfo(ids.slice(i, i + 50)).catch(() => null);
      for (const [id, group] of Object.entries(info?.gridInfoMap || {})) if (chatLocked(group)) locked.push({ id, name: group.name });
    }
    const here = String(ctx.message.threadId);
    for (const group of locked.filter((g) => g.id !== here)) await ctx.api.leaveGroup(group.id, true).catch(() => {});
    await ctx.ok(locked.length ? `Đã rời ${locked.length} nhóm khoá chat:\n${locked.map((g) => `- ${g.name}`).join("\n")}` : "Không có nhóm nào đang khoá chat.");
    if (locked.some((g) => g.id === here)) await ctx.api.leaveGroup(here, true).catch(() => {});
    return;
  }

  const content = ctx.message?.data?.content;
  const fallbackText = typeof content === "string"
    ? content
    : [content?.href, content?.title, content?.description, content?.params].filter((v) => typeof v === "string").join(" ");
  const quoteText = ctx.message?.data?.quote?.msg || "";
  const link = extractGroupLinks(ctx.args.join(" "))[0] || extractGroupLinks(`${fallbackText} ${quoteText}`)[0];
  if (!link) {
    return ctx.ok(`Cú pháp tham gia nhóm thông qua link:\n${p}join [link]\n\nBật/tắt tự động nhận diện và tham gia link trên toàn bộ nhóm của bot:\n${p}join auto [on|off]\n${p}join auto all [on|off]\n\nCheck và rời nhóm khóa chat:\n${p}join check all out blockchat`);
  }
  const result = await joinGroupLink(ctx.api, link);
  const info = result.info;
  const header = info ? `${info.type === 2 ? "Cộng đồng" : "Nhóm"}: ${info.name}\nThành viên: ${info.totalMember ?? "?"}\n\n` : "";
  if (result.status === "locked") return ctx.fail(`Không tham gia nhóm "${info?.name}" vì nhóm đang khóa chat.`);
  const text = JOIN_MESSAGES[result.status] || `Không thể tham gia nhóm: ${result.error?.message || result.error}`;
  return ["joined", "waiting", "member"].includes(result.status) ? ctx.ok(header + text) : ctx.fail(header + text);
}
