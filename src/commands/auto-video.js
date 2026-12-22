import {
  getAutoVideo,
  randomIntervalMs,
  saveAutoVideo,
  sendAutoVideoToGroup,
  vietnamTime,
} from "../services/auto-video.js";

/** autovideo [on|off|all on|all off|test|show|help] */
export async function autoVideoCommand(ctx) {
  const p = ctx.prefix;
  const [a0 = "", a1 = ""] = ctx.args.map((a) => a.toLowerCase());
  const cfg = await getAutoVideo(ctx.api);
  const groupId = String(ctx.message.threadId);

  if (a0 === "help") {
    return ctx.ok([
      "Hướng dẫn lệnh autovideo (tự gửi video chill / gái xinh + lời chúc theo giờ VN):",
      `${p}autovideo on|off: Bật/tắt tự động gửi ở nhóm này`,
      `${p}autovideo all on|off: Bật/tắt cho tất cả nhóm đã tham gia`,
      `${p}autovideo test: Gửi thử ngay 1 video + lời chúc ở nhóm này`,
      `${p}autovideo show: Xem trạng thái & giờ Việt Nam hiện tại`,
      "Lịch chạy: 06:00–22:59 (1–2 tiếng/lần gửi video + chúc sáng/trưa/chiều/tối), 23:00 chúc ngủ ngon rồi nghỉ tới 06:00 sáng hôm sau.",
    ].join("\n"));
  }

  if (a0 === "show" || a0 === "status") {
    const vn = vietnamTime();
    const enabledCount = Object.values(cfg.groups).filter(Boolean).length;
    const isOn = Boolean(cfg.groups[groupId]);
    const nextMs = Number(cfg.nextSendAt[groupId] || 0);
    const nextText = isOn && nextMs > Date.now()
      ? `${Math.max(1, Math.round((nextMs - Date.now()) / 60_000))} phút nữa`
      : (isOn ? "sắp gửi (trong khung 06:00–22:59)" : "chưa bật");
    return ctx.ok([
      `Nhóm này: ${isOn ? "ĐANG BẬT" : "đang tắt"} | Tổng nhóm bật: ${enabledCount}`,
      `Giờ Việt Nam hiện tại: ${String(vn.hour).padStart(2, "0")}:${String(vn.minute).padStart(2, "0")} (${vn.date})`,
      `Chu kỳ: ${cfg.intervalMin}–${cfg.intervalMax} phút | Lần tới: ${nextText}`,
    ].join("\n"));
  }

  if (a0 === "test") {
    if (!ctx.isGroup) return ctx.fail("Dùng lệnh này trong nhóm.");
    const ok = await sendAutoVideoToGroup(ctx.api, groupId);
    return ok ? null : ctx.fail("Chưa lấy được video TikTok lúc này, thử lại sau nhé.");
  }

  if (a0 === "all") {
    const ids = Object.keys((await ctx.api.getAllGroups().catch(() => null))?.gridVerMap || {});
    if (!ids.length) return ctx.fail("Không lấy được danh sách nhóm.");
    const on = a1 ? a1 === "on" : !ids.every((id) => cfg.groups[id]);
    const now = Date.now();
    for (const id of ids) {
      cfg.groups[id] = on;
      if (on && !cfg.nextSendAt[id]) {
        cfg.nextSendAt[id] = now + randomIntervalMs(cfg.intervalMin, cfg.intervalMax);
      }
    }
    await saveAutoVideo(ctx.api, cfg);
    return ctx.ok(`Đã ${on ? "bật" : "tắt"} tự động gửi video + lời chúc cho ${ids.length} nhóm.`);
  }

  if (!["", "on", "off"].includes(a0)) {
    return ctx.fail(`Xem hướng dẫn: ${p}autovideo help`);
  }
  if (!ctx.isGroup) return ctx.fail(`Dùng trong nhóm, hoặc ${p}autovideo all on|off`);

  const on = a0 ? a0 === "on" : !cfg.groups[groupId];
  cfg.groups[groupId] = on;
  if (on) {
    cfg.nextSendAt[groupId] = Date.now() + randomIntervalMs(cfg.intervalMin, cfg.intervalMax);
  }
  await saveAutoVideo(ctx.api, cfg);
  return ctx.ok(
    on
      ? "Đã bật tự động gửi video chill/gái xinh + lời chúc (1–2 tiếng/lần từ 06:00–22:59, 23:00 chúc ngủ ngon theo giờ VN)."
      : "Đã tắt tự động gửi video + lời chúc trong nhóm này.",
  );
}
