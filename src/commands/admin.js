import { addAdmin, removeAdmin, listAdmins, listLeaders, setLeader, listHighAdmins, setHighAdmin, isHighAdmin } from "../database/admins.js";
import { refreshCachedAdminIds } from "../manager-bot/runtime.js";
import { targetOf } from "./index.js";

/** !admin leader @tag | !admin leader remove @tag | !admin leader (list) */
async function leaderCommand(ctx) {
  const p = ctx.prefix;
  const remove = ["remove", "xoa", "del"].includes((ctx.args[1] || "").toLowerCase());
  const target = targetOf(ctx, remove ? 2 : 1);
  if (!target) {
    const leaders = await listLeaders();
    return ctx.ok([
      `LEADER (${leaders.length + 1})`,
      `1. Leader chính (config) - ${ctx.api.botConfig.ownerId}`,
      ...leaders.map((l, i) => `${i + 2}. ${l.name || "(không tên)"} - ${l.uid}`),
      "",
      `Thêm: ${p}admin leader @tag | Xoá: ${p}admin leader remove @tag`,
    ].join("\n"));
  }
  if (target.uid === String(ctx.api.botConfig.ownerId)) return ctx.fail("Đây là leader chính trong config, không đổi bằng lệnh.");
  if (remove) {
    const ok = await setLeader(target.uid, target.name, false);
    if (ok) await refreshCachedAdminIds();
    return ok ? ctx.ok(`Đã xoá leader: ${target.name || target.uid}`) : ctx.fail("Người này không phải leader.");
  }
  await setLeader(target.uid, target.name, true);
  await refreshCachedAdminIds();
  return ctx.ok(`Đã thêm leader: ${target.name || target.uid}\nLeader có toàn quyền như chủ bot.`);
}

/** !admin cao @tag | !admin cao remove @tag | !admin cao (list): every command, but not a leader. */
async function highAdminCommand(ctx) {
  const p = ctx.prefix;
  const remove = ["remove", "xoa", "del"].includes((ctx.args[1] || "").toLowerCase());
  const target = targetOf(ctx, remove ? 2 : 1);
  if (!target) {
    const list = await listHighAdmins();
    return ctx.ok([
      `ADMIN CẤP CAO (${list.length})`,
      ...list.map((a, i) => `${i + 1}. ${a.name || "(không tên)"} - ${a.uid}`),
      "",
      `Thêm: ${p}admin cao @tag | Xoá: ${p}admin cao remove @tag`,
    ].join("\n"));
  }
  if (remove) {
    const ok = await setHighAdmin(target.uid, target.name, false);
    if (ok) await refreshCachedAdminIds();
    return ok ? ctx.ok(`Đã xoá admin cấp cao: ${target.name || target.uid}`) : ctx.fail("Người này không phải admin cấp cao.");
  }
  await setHighAdmin(target.uid, target.name, true);
  await refreshCachedAdminIds();
  return ctx.ok(`Đã thêm admin cấp cao: ${target.name || target.uid}\nDùng được mọi lệnh, không nhận thông báo đơn như leader.`);
}

export async function adminCommand(ctx) {
  const action = (ctx.args[0] || "list").toLowerCase();
  if (action === "leader" || action === "cao") {
    // Only real leaders hand out leader / high-admin rights.
    if (await isHighAdmin(ctx.uid)) return ctx.fail("Chỉ leader được thêm/xoá leader và admin cấp cao.");
    return action === "leader" ? leaderCommand(ctx) : highAdminCommand(ctx);
  }
  if (action === "list") {
    const admins = await listAdmins();
    if (!admins.length) return ctx.ok(`Chưa có admin nào.\nThêm: ${ctx.prefix}admin add @tag hoặc ${ctx.prefix}admin add <uid>`);
    return ctx.ok(`DANH SÁCH ADMIN (${admins.length})\n` + admins.map((a, i) => `${i + 1}. ${a.name || "(không tên)"} - ${a.uid}`).join("\n"));
  }
  const target = targetOf(ctx, 1);
  if (!target) return ctx.fail(`Dùng: ${ctx.prefix}admin add|remove @tag (hoặc uid)`);
  if (action === "add") {
    await addAdmin(target.uid, target.name, ctx.uid);
    await refreshCachedAdminIds();
    return ctx.ok(`Đã thêm admin: ${target.name || target.uid}`);
  }
  if (["remove", "xoa", "del"].includes(action)) {
    const ok = await removeAdmin(target.uid);
    if (ok) await refreshCachedAdminIds();
    return ok ? ctx.ok(`Đã xoá admin: ${target.name || target.uid}`) : ctx.fail("Người này không phải admin.");
  }
  return ctx.fail(`Dùng: ${ctx.prefix}admin list | add @tag | remove @tag | leader @tag | cao @tag`);
}
