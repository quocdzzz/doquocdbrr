import { getSetting, setSetting } from "../database/db.js";

// Where the bot reads plain messages (no command prefix) with Gemini. Private chats are on by
// default; a group is on only after "!reply on" there.
const key = (api) => `reply:${api.getBotId()}`;

export async function getReplySettings(api) {
  return { private: true, groups: {}, ...(await getSetting(key(api), {})) };
}

async function saveReplySettings(api, settings) {
  await setSetting(key(api), settings);
}

/** Should a plain message in this chat go to Gemini? */
export function replyEnabled(settings, message, isGroup) {
  return isGroup ? Boolean(settings.groups[String(message.threadId)]) : settings.private !== false;
}

/** !reply on|off (this chat) | !reply all on|off (every group) | !reply rieng on|off | !reply status */
export async function replyCommand(ctx) {
  const p = ctx.prefix;
  const args = ctx.args.map((a) => a.toLowerCase());
  const settings = await getReplySettings(ctx.api);
  const save = (text) => saveReplySettings(ctx.api, settings).then(() => ctx.ok(text));
  const onOff = (value) => (value === "on" ? true : value === "off" ? false : null);
  const help = [
    "REPLY AI: bot đọc tin nhắn thường (không cần dấu lệnh) và trò chuyện tự nhiên bằng Gemini",
    `${p}reply on|off - bật/tắt ở nhóm này (trong tin riêng: bật/tắt cho mọi tin riêng)`,
    `${p}reply all on|off - bật/tắt cho tất cả nhóm`,
    `${p}reply rieng on|off - bật/tắt cho tin nhắn riêng`,
    `${p}reply status - xem trạng thái`,
  ].join("\n");

  if (args[0] === "status" || !args.length) {
    const groupsOn = Object.values(settings.groups).filter(Boolean).length;
    const here = ctx.isGroup ? `\nNhóm này: ${settings.groups[String(ctx.message.threadId)] ? "BẬT" : "tắt"}` : "";
    return ctx.ok(`Tin nhắn riêng: ${settings.private !== false ? "BẬT" : "tắt"}\nSố nhóm đang bật: ${groupsOn}${here}\n\n${help}`);
  }
  if (args[0] === "all") {
    const on = onOff(args[1]);
    if (on === null) return ctx.fail(help);
    const ids = Object.keys((await ctx.api.getAllGroups())?.gridVerMap || {});
    settings.groups = Object.fromEntries(ids.map((id) => [id, on]));
    return save(`Đã ${on ? "bật" : "tắt"} reply cho ${ids.length} nhóm.`);
  }
  if (args[0] === "rieng") {
    const on = onOff(args[1]);
    if (on === null) return ctx.fail(help);
    settings.private = on;
    return save(`Đã ${on ? "bật" : "tắt"} reply trong tin nhắn riêng.`);
  }
  const on = onOff(args[0]);
  if (on === null) return ctx.fail(help);
  if (!ctx.isGroup) {
    settings.private = on;
    return save(`Đã ${on ? "bật" : "tắt"} reply trong tin nhắn riêng.`);
  }
  settings.groups = { ...settings.groups, [String(ctx.message.threadId)]: on };
  return save(on
    ? "Đã bật reply AI ở nhóm này: khi thành viên reply bot bằng tin thường, bot sẽ tự trò chuyện."
    : "Đã tắt reply ở nhóm này.");
}
