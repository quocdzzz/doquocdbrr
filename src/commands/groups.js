import { allGroupIds } from "./join.js";
import { getPr, setWhitelist } from "../services/pr.js";

const CHUNK = 10;
const lastList = new Map(); // `${botId}:${uid}` -> group IDs in the order of the last !lgr, for "!lgr add <số>"

/** Every group the bot is in: { id, name, totalMember, creatorId }, fetched 50 at a time. */
async function allGroups(api) {
  const ids = await allGroupIds(api);
  const groups = [];
  for (let i = 0; i < ids.length; i += 50) {
    const info = await api.getGroupInfo(ids.slice(i, i + 50)).catch(() => null);
    for (const id of ids.slice(i, i + 50)) {
      const g = info?.gridInfoMap?.[id] || {};
      groups.push({ id, name: g.name || id, totalMember: g.totalMember ?? "?", creatorId: String(g.creatorId || "").replace(/_0$/, "") });
    }
  }
  return groups;
}

async function ownerNames(api, uids) {
  if (!uids.length) return {};
  const res = await api.getUserInfo(uids).catch(() => null);
  const profiles = { ...(res?.unchanged_profiles || {}), ...(res?.changed_profiles || {}) };
  return Object.fromEntries(Object.entries(profiles).map(([id, p]) => [id.replace(/_0$/, ""), p.zaloName || p.displayName]));
}

/** !lgr [tên] | !lgr load | !lgr add|remove <số ...> (danh sách trắng PR) */
export async function listGroupsCommand(ctx) {
  const p = ctx.prefix;
  const [first = "", ...rest] = ctx.args;
  const action = first.toLowerCase();
  const key = `${ctx.api.getBotId()}:${ctx.uid}`;

  if (action === "add" || action === "remove" || action === "xoa") {
    const list = lastList.get(key);
    if (!list) return ctx.fail(`Gõ ${p}lgr trước để xem danh sách nhóm, rồi ${p}lgr ${action} <số ...>.`);
    const numbers = rest.join(" ").split(/[\s,]+/).filter(Boolean).map(Number);
    const bad = numbers.filter((n) => !Number.isInteger(n) || n < 1 || n > list.length);
    if (!numbers.length || bad.length) return ctx.fail(`Số thứ tự phải từ 1 đến ${list.length}. Ví dụ: ${p}lgr ${action} 1 2`);
    return ctx.ok(await setWhitelist(ctx.api, [...new Set(numbers.map((n) => list[n - 1]))], action === "add"));
  }

  const groups = await allGroups(ctx.api);
  if (action === "load") return ctx.ok(`Số nhóm đã tham gia là ${groups.length}`);

  const search = ctx.rest.trim();
  const shown = search ? groups.filter((g) => g.name.toUpperCase().includes(search.toUpperCase())) : groups;
  if (!shown.length) return ctx.fail(search ? `Không tìm thấy nhóm nào có tên chứa "${search}"!` : "Bot chưa tham gia nhóm nào.");
  lastList.set(key, shown.map((g) => g.id));

  const whitelist = new Set((await getPr(ctx.api)).whitelist);
  const chunks = Math.ceil(shown.length / CHUNK);
  for (let c = 0; c < chunks; c++) {
    const part = shown.slice(c * CHUNK, (c + 1) * CHUNK);
    const owners = await ownerNames(ctx.api, [...new Set(part.map((g) => g.creatorId).filter(Boolean))]);
    let text = `Danh sách nhóm (${c + 1}/${chunks}):\n\n` + part.map((g, i) => [
      `${c * CHUNK + i + 1}. ${g.name} (${g.totalMember} thành viên)${whitelist.has(g.id) ? " - không nhận PR" : ""}`,
      ` - Trưởng nhóm: ${owners[g.creatorId] || "Không rõ"}`,
      ` - ID: ${g.id}`,
    ].join("\n")).join("\n\n");
    if (c === chunks - 1) text += `\n\nThêm vào danh sách trắng (không gửi quảng cáo): ${p}lgr add <số ...>\nBỏ ra: ${p}lgr remove <số ...>`;
    await ctx.ok(text);
  }
}
