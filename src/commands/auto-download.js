import {
  detectDownloadableLink,
  getAutoDown,
  isAutoDownEnabled,
  resolveDownload,
  sendDownloadedMedia,
  setAutoDown,
} from "../services/auto-download.js";
import { allGroupIds } from "./join.js";

const SUPPORTED = "TikTok, Douyin, CapCut, Facebook Reels/Video, Instagram, X/Twitter, Pinterest, YouTube, SoundCloud, Spotify";

/** autodown on|off [all] | autodown status | autodown <link> */
export async function autoDownloadCommand(ctx) {
  const p = ctx.prefix;
  const [first = "", second = ""] = ctx.args.map((a) => a.toLowerCase());

  // Manual download for any user: !autodown <link>
  const manualLink = detectDownloadableLink(ctx.rest);
  if (manualLink) {
    const media = await resolveDownload(manualLink.platform, manualLink.url);
    await sendDownloadedMedia(ctx.api, ctx.message, media);
    return;
  }

  if (!first || first === "status" || first === "info") {
    const cfg = await getAutoDown(ctx.api);
    const hereOn = isAutoDownEnabled(cfg, ctx.message.threadId);
    return ctx.ok([
      `📥 AUTO DOWNLOAD`,
      `• Trạng thái tại đây: ${hereOn ? "✅ ĐANG BẬT" : "⛔ ĐANG TẮT"}`,
      `• Mặc định toàn bộ nhóm: ${cfg.all ? "✅ BẬT" : "⛔ TẮT"}`,
      `• Hỗ trợ: ${SUPPORTED}`,
      "",
      `Cách dùng:`,
      `• ${p}autodown on | off — Bật/tắt tại nhóm/chat này (Admin)`,
      `• ${p}autodown on all | off all — Bật/tắt toàn bộ nhóm (Admin)`,
      `• ${p}autodown <link> — Tải ngay 1 link thủ công`,
    ].join("\n"));
  }

  if (!["on", "off"].includes(first)) {
    return ctx.fail(`Dùng:\n${p}autodown on | off [all]\n${p}autodown status\n${p}autodown <link video/ảnh>`);
  }
  if (!ctx.isAdmin) return ctx.fail("Chỉ admin được bật/tắt chế độ Auto Download.");

  const on = first === "on";
  if (second === "all") {
    const groups = Object.fromEntries((await allGroupIds(ctx.api)).map((id) => [id, on]));
    await setAutoDown(ctx.api, { all: on, threads: groups });
    return ctx.ok(on
      ? `✅ Đã BẬT Auto Download cho tất cả nhóm!\nHỗ trợ: ${SUPPORTED}`
      : "⛔ Đã TẮT Auto Download cho tất cả nhóm!");
  }

  const tid = String(ctx.message.threadId);
  await setAutoDown(ctx.api, { threads: { [tid]: on } });
  return ctx.ok(on
    ? `✅ Đã BẬT Auto Download tại đây!\nChỉ cần gửi link (${SUPPORTED}), bot sẽ tự động tải về ngay.`
    : "⛔ Đã TẮT Auto Download tại đây!");
}
