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
    try {
      const media = await resolveDownload(manualLink.platform, manualLink.url);
      await sendDownloadedMedia(ctx.api, ctx.message, media);
    } catch (error) {
      return ctx.fail(`Không tải được ${manualLink.platform}: ${error?.message || error}`);
    }
    return;
  }

  if (!first || first === "status" || first === "info") {
    const cfg = await getAutoDown(ctx.api);
    const hereOn = isAutoDownEnabled(cfg, ctx.message.threadId);
    return ctx.ok([
      `Auto Download`,
      `• Tại đây: ${hereOn ? "Đang bật" : "Đang tắt"}`,
      `• Mặc định tất cả nhóm: ${cfg.all ? "Bật" : "Tắt"}`,
      `• Hỗ trợ: ${SUPPORTED}`,
      "",
      `Cách dùng:`,
      `• ${p}autodown on | off: Bật hoặc tắt trong nhóm/chat này (Admin)`,
      `• ${p}autodown on all | off all: Bật hoặc tắt cho toàn bộ nhóm (Admin)`,
      `• ${p}autodown <link>: Tải một link bất kỳ`,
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
