import path from "node:path";
import {
  getPr, getPrDmStatus, hasPrPayload, savePr, sendPr, sendPrDm, setWhitelist, stopPrDm, syncPrGroupsIfEmpty,
} from "../services/pr.js";
import { extractGroupLinks } from "../services/auto-join.js";
import { targetOf } from "./index.js";
import { deleteFile, noJxl } from "../utils/util.js";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { safeDownload, uploadToZaloCloud } from "../services/net-safe.js";
import { isZCloudFileUrl } from "../api-zalo/upload-confirmation.js";

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

function quotedMedia(message) {
  try {
    const attach = JSON.parse(message.data.quote?.attach || "{}");
    return noJxl(attach.hdUrl || attach.href || attach.videoUrl || attach.fileUrl) || null;
  } catch {
    return null;
  }
}

/** Text after "<cmd> <word> <word>" keeping line breaks, e.g. the PR content. */
function textAfter(ctx, words) {
  let text = ctx.rest;
  for (const word of words) text = text.replace(new RegExp(`^\\s*${word}\\b`, "i"), "");
  return text.trim();
}

function prHelp(p) {
  return [
    "Gửi tin nhắn định kỳ (PR) đến nhiều nhóm",
    `Bật/tắt: ${p}prs on | off`,
    `Tự thêm nhóm mới bot vào: ${p}prs auto on|off`,
    `Xem cấu hình: ${p}prs show`,
    `Gửi thử ngay: ${p}prs test`,
    "Nhóm nhận:",
    `   ${p}prs group add|remove [id/link ... | all]  (để trống = nhóm hiện tại)`,
    "Danh sách trắng (không gửi quảng cáo):",
    `   ${p}prs whitelist | add|remove [id/link ...]  (để trống = nhóm hiện tại)`,
    `   ${p}lgr add|remove <số ...>  (số thứ tự trong ${p}lgr)`,
    "Nội dung:",
    `   ${p}prs edit noidung <nội dung, xuống dòng được>`,
    `   ${p}prs edit image add (reply ảnh) | remove <số thứ tự|all>`,
    `   ${p}prs edit video add (reply video) | remove <số thứ tự|all>`,
    `   ${p}prs edit card add <@tag|me|uid> [nội dung] | remove`,
    "Thời gian:",
    `   ${p}prs edit thoigian add|remove <HH:mm ...>`,
    `   ${p}prs edit lap <số phút>  (0 = tắt lặp)`,
    `Xoá hết nội dung: ${p}prs edit remove all`,
  ].join("\n");
}

async function resolveGroupIds(ctx, values) {
  const ids = [];
  for (const value of values) {
    const link = extractGroupLinks(value)[0];
    if (link) {
      const info = await ctx.api.getGroupInfoByLink(link).catch(() => null);
      if (info?.groupId) ids.push(String(info.groupId));
    } else if (/^\d{5,30}$/.test(value)) ids.push(value);
  }
  return ids;
}

/** prservice / prs */
export async function prServiceCommand(ctx) {
  const p = ctx.prefix;
  const [a0 = "help", a1 = "", a2 = "", ...more] = ctx.args;
  const action = a0.toLowerCase();
  const config = await getPr(ctx.api);
  const save = (text) => savePr(ctx.api, config).then(() => ctx.ok(text));

  switch (action) {
    case "help": return ctx.ok(prHelp(p));
    case "on": case "off": {
      config.active = action === "on";
      if (config.active) await syncPrGroupsIfEmpty(ctx.api, config);
      const activeCount = config.groups.filter((id) => !config.whitelist.includes(id)).length;
      const extra = config.active ? ` (${activeCount} nhóm nhận)` : "";
      return save(`Đã ${config.active ? "bật" : "tắt"} gửi tin định kỳ.${extra}`);
    }
    case "auto":
      config.autoAdd = a1.toLowerCase() === "on";
      if (config.autoAdd) config.active = true;
      return save(`Đã ${config.autoAdd ? "bật" : "tắt"} tự thêm nhóm mới vào danh sách PR.`);
    case "show":
      return ctx.ok([
        `Trạng thái: ${config.active ? "ĐANG BẬT" : "đang tắt"} | Tự thêm nhóm mới: ${config.autoAdd ? "bật" : "tắt"}`,
        `Nhóm nhận: ${config.groups.filter((id) => !config.whitelist.includes(id)).length} | Danh sách trắng (không gửi): ${config.whitelist.length}`,
        `Giờ gửi: ${config.times.join(", ") || "(chưa có)"}${config.every ? ` | Lặp mỗi ${config.every} phút` : ""}`,
        `Ảnh: ${config.images.length} | Video: ${config.videos.length}`,
        `Danh thiếp: ${config.card ? `${config.card.uid} - ${config.card.text}` : "(không)"}`,
        `Nội dung:\n${config.content || "(trống)"}`,
      ].join("\n"));
    case "test": {
      if (!ctx.isGroup) return ctx.fail("Dùng trong một nhóm để gửi thử vào nhóm đó.");
      await sendPr(ctx.api, { ...config, groups: [String(ctx.message.threadId)] }, 0);
      return;
    }
    case "group": {
      const sub = a1.toLowerCase();
      if (sub === "list") return ctx.ok(config.groups.length ? config.groups.join("\n") : "Chưa có nhóm nào.");
      if (!["add", "remove"].includes(sub)) return ctx.fail(prHelp(p));
      const values = [a2, ...more].filter(Boolean);
      let ids;
      if (values[0]?.toLowerCase() === "all") ids = Object.keys((await ctx.api.getAllGroups())?.gridVerMap || {});
      else ids = values.length ? await resolveGroupIds(ctx, values) : ctx.isGroup ? [String(ctx.message.threadId)] : [];
      if (!ids.length) return ctx.fail("Không có nhóm hợp lệ.");
      config.groups = sub === "add" ? [...new Set([...config.groups, ...ids])] : config.groups.filter((id) => !ids.includes(id));
      return save(`Đã ${sub === "add" ? "thêm" : "xoá"} ${ids.length} nhóm. Đang có ${config.groups.length} nhóm nhận PR.`);
    }
    case "whitelist": case "wl": {
      const sub = a1.toLowerCase();
      if (!["add", "remove", "xoa"].includes(sub)) {
        return ctx.ok(config.whitelist.length
          ? `DANH SÁCH TRẮNG PR (${config.whitelist.length}) - không gửi quảng cáo:\n${config.whitelist.map((id, i) => `${i + 1}. ${id}`).join("\n")}`
          : `Danh sách trắng PR đang trống.\nThêm: ${p}prs whitelist add [id/link] hoặc ${p}lgr add <số>`);
      }
      const values = [a2, ...more].filter(Boolean);
      const ids = values.length ? await resolveGroupIds(ctx, values) : ctx.isGroup ? [String(ctx.message.threadId)] : [];
      if (!ids.length) return ctx.fail("Không có nhóm hợp lệ.");
      return ctx.ok(await setWhitelist(ctx.api, ids, sub === "add"));
    }
    case "edit": break;
    default: return ctx.ok(prHelp(p));
  }

  const field = a1.toLowerCase();
  const op = a2.toLowerCase();
  switch (field) {
    case "noidung": case "ten": {
      config.content = textAfter(ctx, ["edit", a1]);
      return save(config.content ? "Đã cập nhật nội dung PR." : "Đã xoá nội dung PR.");
    }
    case "thoigian": {
      const times = more.map((t) => TIME.exec(t)).filter(Boolean).map((m) => `${m[1].padStart(2, "0")}:${m[2]}`);
      if (!["add", "remove"].includes(op) || !times.length) return ctx.fail(`Dùng: ${p}prs edit thoigian add|remove 08:00 20:30`);
      config.times = op === "add" ? [...new Set([...config.times, ...times])].sort() : config.times.filter((t) => !times.includes(t));
      return save(`Giờ gửi: ${config.times.join(", ") || "(trống)"}`);
    }
    case "lap": {
      const every = Number(a2);
      if (!Number.isInteger(every) || every < 0 || (every && every < 30) || every > 1440) return ctx.fail("Số phút lặp từ 30 đến 1440, hoặc 0 để tắt.");
      config.every = every;
      return save(every ? `Sẽ gửi lặp lại mỗi ${every} phút.` : "Đã tắt gửi lặp.");
    }
    case "image": case "video": {
      const list = field === "image" ? "images" : "videos";
      if (op === "add") {
        let url = quotedMedia(ctx.message) || more.find((v) => /^https?:\/\//.test(v));
        if (!url) return ctx.fail(`Reply vào tin nhắn có ${field === "image" ? "ảnh" : "video"} rồi gõ ${p}prs edit ${field} add`);
        if (field === "video" && !isZCloudFileUrl(url) && typeof ctx.api?.uploadAttachment === "function") {
          const tmp = path.join(tempDir, `pr_vid_${randomIDTemp()}.mp4`);
          try {
            await safeDownload(url, tmp, { maxBytes: 25 * 1024 * 1024, timeoutMs: 30_000 });
            url = await uploadToZaloCloud(ctx, tmp);
          } finally {
            await deleteFile(tmp);
          }
        }
        config[list].push(url);
        return save(`Đã thêm ${field === "image" ? "ảnh" : "video"} (${config[list].length}).`);
      }
      if (op === "remove") {
        if (more[0]?.toLowerCase() === "all") config[list] = [];
        else config[list] = config[list].filter((_, i) => i + 1 !== Number(more[0]));
        return save(`Còn ${config[list].length} ${field === "image" ? "ảnh" : "video"}.`);
      }
      return ctx.fail(prHelp(p));
    }
    case "card": {
      if (op === "remove") {
        config.card = null;
        return save("Đã bỏ danh thiếp.");
      }
      const mentioned = ctx.message.data.mentions?.length;
      const uid = more[0]?.toLowerCase() === "me" ? ctx.uid : targetOf(ctx, 3)?.uid;
      if (op !== "add" || !uid) return ctx.fail(`Dùng: ${p}prs edit card add <@tag|me|uid> [nội dung]`);
      config.card = { uid, text: more.slice(mentioned ? 0 : 1).join(" ") || "Danh Thiếp Liên Hệ" };
      return save("Đã đặt danh thiếp gửi kèm PR.");
    }
    case "remove":
      if (op !== "all") return ctx.fail(prHelp(p));
      Object.assign(config, { content: "", images: [], videos: [], card: null, times: [], every: 0 });
      return save("Đã xoá toàn bộ nội dung và giờ gửi PR.");
    default:
      return ctx.ok(prHelp(p));
  }
}

/** pr: send private messages (DM) to every member in groups using the prs content. */
export async function prDmCommand(ctx) {
  const p = ctx.prefix;
  const [a0 = "", a1 = ""] = ctx.args;
  const action = a0.toLowerCase();
  const botId = String(ctx.api.getBotId());

  if (action === "help") {
    return ctx.ok([
      "Hướng dẫn lệnh pr (gửi riêng từng người theo nội dung prs)",
      `${p}pr [giây]: Gửi riêng cho toàn bộ thành viên các nhóm PR (mặc định 1.5s/người)`,
      `${p}pr here [giây]: Chỉ gửi riêng cho thành viên nhóm hiện tại`,
      `${p}pr stop: Dừng tiến trình gửi riêng đang chạy`,
      `${p}pr show: Xem nội dung prs và trạng thái gửi riêng`,
      `Lưu ý: Nội dung, ảnh, video, danh thiếp và nhóm nhận lấy từ ${p}prs.`,
    ].join("\n"));
  }

  if (action === "stop" || action === "off") {
    return stopPrDm(botId)
      ? ctx.ok("Đã gửi yêu cầu dừng tiến trình PR riêng.")
      : ctx.fail("Hiện không có tiến trình PR riêng nào đang chạy.");
  }

  const config = await getPr(ctx.api);
  const skip = new Set(config.whitelist || []);
  const resolveTargetGroups = async (onlyHere = false) => {
    if (onlyHere) {
      if (!ctx.isGroup) return null;
      return [String(ctx.message.threadId)];
    }
    if (!config.groups.length && typeof ctx.api?.getAllGroups === "function") {
      const allIds = Object.keys((await ctx.api.getAllGroups().catch(() => null))?.gridVerMap || {});
      return allIds.filter((id) => !skip.has(id));
    }
    return config.groups.filter((id) => !skip.has(id));
  };

  if (action === "show" || action === "status") {
    const running = getPrDmStatus(botId);
    const groups = (await resolveTargetGroups(false)) || [];
    const lines = [
      `Nhóm mục tiêu PR riêng: ${groups.length} (loại trừ whitelist: ${config.whitelist.length})`,
      `Ảnh: ${config.images.length} | Video: ${config.videos.length} | Danh thiếp: ${config.card?.uid ? "có" : "không"}`,
      `Nội dung (từ prs):\n${config.content || "(trống)"}`,
    ];
    if (running) {
      lines.push(`Đang chạy: đã gửi ${running.sent}/${running.total} (lỗi: ${running.failed})`);
    }
    return ctx.ok(lines.join("\n"));
  }

  const onlyHere = action === "here" || action === "nhom";
  const isStartKeyword = ["", "start", "run", "all", "here", "nhom"].includes(action) || /^\d+(\.\d+)?$/.test(action);
  if (!isStartKeyword) return ctx.fail(`Xem hướng dẫn: ${p}pr help`);

  if (!hasPrPayload(config)) {
    return ctx.fail(`Chưa có nội dung PR. Hãy cài đặt bằng ${p}prs edit noidung <nội dung>`);
  }
  if (getPrDmStatus(botId)) {
    return ctx.fail(`Đang có tiến trình gửi PR riêng đang chạy. Dùng ${p}pr stop để dừng.`);
  }

  const targetGroups = await resolveTargetGroups(onlyHere);
  if (targetGroups === null) return ctx.fail(`Dùng ${p}pr here trong một nhóm.`);
  if (!targetGroups.length) return ctx.fail(`Chưa có nhóm nào để gửi. Kiểm tra bằng ${p}prs group list.`);

  const rawDelay = /^\d+(\.\d+)?$/.test(action) ? Number(action) : /^\d+(\.\d+)?$/.test(a1) ? Number(a1) : 1.5;
  const delayMs = Math.max(500, Math.round(rawDelay * 1000));

  await ctx.ok(`Bắt đầu gửi PR riêng cho thành viên trong ${targetGroups.length} nhóm (giãn cách ${delayMs / 1000}s/người). Dùng ${p}pr stop để dừng.`);
  const result = await sendPrDm(ctx.api, config, targetGroups, { delayMs });
  return ctx.ok(
    `${result.stopped ? "Đã dừng" : "Hoàn tất"} gửi PR riêng: thành công ${result.sent}/${result.total} người` +
    (result.failed ? ` (không gửi được: ${result.failed})` : "") +
    ` từ ${result.groupsCount} nhóm.`
  );
}
