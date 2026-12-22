import { getAutoOut, setAutoOut, scanAndLeaveLockedGroups } from "../services/auto-out.js";

function formatElapsed(ms) {
  const totalHours = Math.floor(Math.max(0, ms) / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return days > 0 ? `${days} ngày ${hours} giờ` : `${hours} giờ`;
}

/** autoout on [days] | off | check | list | days <n> */
export async function autoOutCommand(ctx) {
  const p = ctx.prefix;
  const [rawSub = "", rawArg = ""] = ctx.args;
  const sub = rawSub.toLowerCase();

  const usage =
    `Cách dùng:\n` +
    `${p}autoout on [số ngày]: Bật tự động rời nhóm khóa chat (mặc định 7 ngày)\n` +
    `${p}autoout off: Tắt tự động rời nhóm khóa chat\n` +
    `${p}autoout check: Quét ngay & rời các nhóm khóa quá hạn\n` +
    `${p}autoout days <số>: Đặt số ngày khóa tối đa (1-365)\n` +
    `${p}autoout list: Xem trạng thái và nhóm đang theo dõi`;

  if (sub === "on") {
    const current = await getAutoOut(ctx.api);
    const parsedDays = rawArg ? Number(rawArg) : current.days || 7;
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365) {
      return ctx.fail("Số ngày phải là số nguyên từ 1 đến 365.");
    }
    await setAutoOut(ctx.api, { enabled: true, days: parsedDays });
    await ctx.ok(`Đã bật tự động rời nhóm khóa nhắn tin quá ${parsedDays} ngày. Đang quét mốc khóa chat hiện tại...`);
    scanAndLeaveLockedGroups(ctx.api, { leave: true }).catch(() => {});
    return;
  }

  if (sub === "off") {
    await setAutoOut(ctx.api, { enabled: false });
    return ctx.ok("Đã tắt tự động rời nhóm khóa nhắn tin.");
  }

  if (sub === "days" || sub === "set") {
    const parsedDays = Number(rawArg);
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365) {
      return ctx.fail(`Dùng: ${p}autoout days <1-365>`);
    }
    await setAutoOut(ctx.api, { days: parsedDays });
    return ctx.ok(`Đã đặt ngưỡng tự động rời nhóm khóa nhắn tin là ${parsedDays} ngày.`);
  }

  if (sub === "check" || sub === "scan" || sub === "now") {
    const res = await scanAndLeaveLockedGroups(ctx.api, { leave: true });
    if (res.busy) return ctx.fail("Đang có tiến trình quét nhóm khóa chat chạy, vui lòng thử lại sau.");
    const lines = [
      `Tổng nhóm: ${res.total}`,
      `Đang khóa chat (chưa quá ${res.days} ngày): ${res.locked.length}`,
      `Đã rời (khóa quá ${res.days} ngày): ${res.left.length}`,
    ];
    if (res.left.length) {
      lines.push("", "Nhóm vừa rời:");
      for (const g of res.left.slice(0, 20)) lines.push(`- ${g.name} (${formatElapsed(g.elapsedMs)})`);
      if (res.left.length > 20) lines.push(`... và ${res.left.length - 20} nhóm khác`);
    }
    return ctx.ok(lines.join("\n"));
  }

  if (!sub || sub === "list" || sub === "status") {
    const cfg = await getAutoOut(ctx.api);
    const entries = Object.entries(cfg.lockedSince || {});
    const now = Date.now();
    const lines = [
      `AutoOut nhóm khóa chat: ${cfg.enabled ? "ĐANG BẬT" : "ĐANG TẮT"}`,
      `Ngưỡng rời: quá ${cfg.days} ngày`,
      `Nhóm khóa chat đang theo dõi: ${entries.length}`,
    ];
    if (cfg.lastCheckAt) {
      lines.push(`Lần quét gần nhất: ${new Date(cfg.lastCheckAt).toLocaleString("vi-VN")}`);
    }
    if (entries.length) {
      lines.push("");
      const sorted = entries.sort((a, b) => a[1] - b[1]).slice(0, 15);
      for (const [gid, since] of sorted) {
        lines.push(`- ${gid}: đã khóa ${formatElapsed(now - since)}`);
      }
      if (entries.length > 15) lines.push(`... và ${entries.length - 15} nhóm khác`);
    }
    if (!sub) lines.push("", usage);
    return ctx.ok(lines.join("\n"));
  }

  return ctx.fail(usage);
}
