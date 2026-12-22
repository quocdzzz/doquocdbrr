import { addAdmin, removeAdmin, listAdmins, listLeaders, setLeader, listHighAdmins, setHighAdmin, isHighAdmin } from "../database/admins.js";
import { refreshCachedAdminIds } from "../manager-bot/runtime.js";
import { store as managerBotStore } from "../manager-bot/store.js";
import { targetOf } from "./index.js";

/** !admin leader [add] @tag | !admin leader remove @tag | !admin leader (list) */
async function leaderCommand(ctx) {
  const p = ctx.prefix;
  const sub = (ctx.args[1] || "").toLowerCase();
  const remove = ["remove", "xoa", "del"].includes(sub);
  const hasSub = remove || ["add", "them"].includes(sub);
  const target = targetOf(ctx, hasSub ? 2 : 1);

  // Trên bot con: chỉ thêm/xóa leader riêng cho chính bot con đó (không ảnh hưởng Bot Chính hay bot khác).
  if (!ctx.api.botConfig.isMain) {
    const childOwnerId = String(ctx.api.apiManager?.ownerId || ctx.api.botConfig?.ownerId || "");
    const rec = childOwnerId ? managerBotStore.get(childOwnerId) : null;
    if (!rec) return ctx.fail("Không tìm thấy dữ liệu bot con.");
    if (!Array.isArray(rec.leaders)) rec.leaders = [];

    if (!target) {
      return ctx.ok([
        `LEADER BOT CON (${rec.leaders.length + 1})`,
        `1. Chủ bot con - ${childOwnerId}`,
        ...rec.leaders.map((l, i) => `${i + 2}. ${l.name || "(không tên)"} - ${l.uid}`),
        "",
        `Thêm: ${p}admin leader add @tag | Xoá: ${p}admin leader remove @tag`,
      ].join("\n"));
    }
    if (target.uid === childOwnerId || target.uid === String(ctx.api.getBotId())) {
      return ctx.fail("Đây là chủ/tài khoản bot con, đã có toàn quyền sẵn.");
    }
    if (remove) {
      const before = rec.leaders.length;
      rec.leaders = rec.leaders.filter((l) => String(l.uid) !== target.uid);
      if (rec.leaders.length === before) return ctx.fail("Người này không phải leader của bot con này.");
      managerBotStore.markDirty();
      managerBotStore.saveOrThrow();
      return ctx.ok(`Đã xoá leader trên bot con: ${target.name || target.uid}`);
    }
    rec.leaders = [...rec.leaders.filter((l) => String(l.uid) !== target.uid), { uid: target.uid, name: String(target.name || "").slice(0, 100) }];
    managerBotStore.markDirty();
    managerBotStore.saveOrThrow();
    return ctx.ok(`Đã thêm leader cho bot con này: ${target.name || target.uid}\nNgười này có toàn quyền xử lý bot con này.`);
  }

  if (!target) {
    const leaders = await listLeaders();
    return ctx.ok([
      `LEADER (${leaders.length + 1})`,
      `1. Leader chính (config) - ${ctx.api.botConfig.ownerId}`,
      ...leaders.map((l, i) => `${i + 2}. ${l.name || "(không tên)"} - ${l.uid}`),
      "",
      `Thêm: ${p}admin leader add @tag | Xoá: ${p}admin leader remove @tag`,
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

/** !admin cao [add] @tag | !admin cao remove @tag | !admin cao (list): every command, but not a leader. */
async function highAdminCommand(ctx) {
  const p = ctx.prefix;
  const sub = (ctx.args[1] || "").toLowerCase();
  const remove = ["remove", "xoa", "del"].includes(sub);
  const hasSub = remove || ["add", "them"].includes(sub);
  const target = targetOf(ctx, hasSub ? 2 : 1);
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
  if (!ctx.api.botConfig.isMain && action !== "leader") {
    return ctx.fail(`Trên bot con chỉ dùng: ${ctx.prefix}admin leader [add|remove] @tag`);
  }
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
