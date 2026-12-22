import fs from "node:fs/promises";
import path from "node:path";
import ffmpeg from "fluent-ffmpeg";
import { convertImageToStickerWebp, readImageDimensions } from "../utils/image-convert.js";
import { deleteFile, noJxl } from "../utils/util.js";
import net from "node:net";
import dns from "node:dns/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import axios from "axios";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { getVideoMetadata } from "../api-zalo/utils.js";

const MAX_STICKER_VIDEO_SEC = 10;
const MAX_STICKER_BYTES = 1.5 * 1024 * 1024;
const IMAGE_EXT = ["png", "jpg", "jpeg", "gif", "webp"];
const VIDEO_EXT = ["mp4", "mov", "webm"];
const LINK = /(?:https?:\/\/)[^\s]+/i;
let zcloudUnsupported = false;

function quoteAttach(message) {
  try {
    return JSON.parse(message.data.quote?.attach || "{}") || {};
  } catch {
    return {};
  }
}

function cleanSourceUrl(raw) {
  return noJxl(String(raw).replace(/\\\//g, "/"));
}

/** The media link: from the command text, else from the replied message. */
async function sourceLink(ctx) {
  const inText = LINK.exec(ctx.args.join(" "))?.[0];
  if (inText) return cleanSourceUrl(inText);
  const quote = ctx.message.data.quote;
  if (!quote) return null;
  const attach = quoteAttach(ctx.message);
  const direct = attach.hdUrl || attach.href || attach.stickerWebpUrl || attach.stickerUrl || attach.title || LINK.exec(quote.msg || "")?.[0];
  if (direct) return cleanSourceUrl(direct);
  if (attach.id && ctx.api?.getStickersDetail) {
    const [detail] = await ctx.api.getStickersDetail([attach.id]).catch(() => []);
    const stickerLink = detail?.stickerWebpUrl || detail?.stickerUrl;
    if (stickerLink) return cleanSourceUrl(stickerLink);
  }
  return null;
}

const isAnimatedWebp = (buffer) => buffer.includes("ANIM") || buffer.includes("ANMF");
const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
// Tests serve media from 127.0.0.1, which real users must never reach.
export const stickerOptions = { allowPrivateHosts: false };

function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = ip.toLowerCase();
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80") || v6.startsWith("::ffff:127.");
}

/**
 * Downloads a user-supplied link: public http(s) hosts only, at most 20 MB, so "!stk <link>" can
 * neither reach this server's own services nor fill its disk or memory.
 */
async function downloadMedia(link, target) {
  const url = new URL(link);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Chỉ nhận link http/https.");
  const addresses = await dns.lookup(url.hostname, { all: true }).catch(() => []);
  if (!addresses.length || (!stickerOptions.allowPrivateHosts && addresses.some((a) => isPrivateAddress(a.address)))) {
    throw new Error("Link không hợp lệ.");
  }
  const response = await axios.get(url.href, { responseType: "stream", timeout: 30_000, maxRedirects: 3 });
  if (Number(response.headers["content-length"]) > MAX_DOWNLOAD_BYTES) {
    response.data.destroy();
    throw new Error("File quá lớn (tối đa 50MB).");
  }
  let size = 0;
  response.data.on("data", (chunk) => {
    size += chunk.length;
    if (size > MAX_DOWNLOAD_BYTES) response.data.destroy(new Error("File quá lớn (tối đa 50MB)."));
  });
  await pipeline(response.data, createWriteStream(target));
  return target;
}

async function roundedWebp(input, output, percent) {
  const image = sharp(input).rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true });
  const { width, height } = await image.clone().png().toBuffer({ resolveWithObject: true }).then((r) => r.info);
  const radius = Math.round((Math.min(width, height) * percent) / 100);
  const mask = Buffer.from(`<svg width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="${radius}" ry="${radius}"/></svg>`);
  await image.composite([{ input: mask, blend: "dest-in" }]).webp({ quality: 70 }).toFile(output);
}

function videoToWebp(input, output, { maxSec = MAX_STICKER_VIDEO_SEC, fps = 12, quality = 60 } = {}) {
  return new Promise((resolve, reject) => {
    const cmd = ffmpeg(input)
      .inputOptions(["-ss", "0"])
      .outputOptions([
        "-t", String(maxSec),
        "-vf", `fps=${fps},scale=512:-2:flags=fast_bilinear`,
        "-c:v", "libwebp",
        "-lossless", "0",
        "-compression_level", "0",
        "-q:v", String(quality),
        "-loop", "0",
        "-preset", "default",
        "-an",
      ]);
    cmd.on("end", resolve).on("error", reject).save(output);
  });
}

/**
 * sticker [link] [-r10]: turns a replied/linked image, GIF or video into a Zalo sticker.
 * shortcut: the full bot also had xp (background removal, needs remove.bg keys), pixel art and spinning stickers.
 */
export async function stickerCommand(ctx) {
  const link = await sourceLink(ctx);
  if (!link) {
    return ctx.fail("Hãy reply vào tin nhắn chứa ảnh hoặc video hoặc cung cấp link content hợp lệ để tạo sticker.\nĐối số: -r(%) bo góc sticker (tối đa 50%), ví dụ -r20");
  }
  const roundArg = ctx.args.find((arg) => /^-?r(\d+)?$/i.test(arg));
  const round = roundArg ? Math.min(50, Number(/\d+/.exec(roundArg)?.[0] ?? 6)) : 0;

  const id = randomIDTemp();
  const output = path.join(tempDir, `sticker_${id}.webp`);
  let input;
  try {
    input = await downloadMedia(link, path.join(tempDir, `sticker_src_${id}`));
    const head = Buffer.alloc(4100);
    const fh = await fs.open(input, "r");
    let bytesRead = 0;
    try {
      ({ bytesRead } = await fh.read(head, 0, head.length, 0));
    } finally {
      await fh.close();
    }
    const slice = head.subarray(0, bytesRead);
    const type = (await import("file-type").then((m) => m.fileTypeFromBuffer(slice)).catch(() => null))?.ext;
    if (![...IMAGE_EXT, ...VIDEO_EXT].includes(type)) return ctx.fail("Không hỗ trợ định dạng trong nội dung bạn cung cấp!");
    // ffprobe/getVideoMetadata pick the reader from the file extension.
    await fs.rename(input, `${input}.${type}`);
    input = `${input}.${type}`;

    if (VIDEO_EXT.includes(type)) {
      const { duration } = await getVideoMetadata(input).catch(() => ({ duration: 0 }));
      const maxSec = MAX_STICKER_VIDEO_SEC;
      if (duration && duration > maxSec * 1000) {
        await ctx.ok(`Video dài ${Math.round(duration / 1000)}s, bot sẽ cắt lấy ${maxSec}s đầu để tạo sticker...`);
      }
      await videoToWebp(input, output, { maxSec, fps: 12, quality: 60 });
      const stat = await fs.stat(output).catch(() => null);
      if (stat && stat.size > MAX_STICKER_BYTES) {
        await videoToWebp(input, output, { maxSec, fps: 10, quality: 38 });
      }
    } else if (type === "gif" || (type === "webp" && isAnimatedWebp(slice))) {
      await convertImageToStickerWebp(input, output, { animated: true, maxSize: 512, quality: 60 });
      const stat = await fs.stat(output).catch(() => null);
      if (stat && stat.size > MAX_STICKER_BYTES) {
        await convertImageToStickerWebp(input, output, { animated: true, maxSize: 384, quality: 35 });
      }
    } else if (round) {
      await convertImageToStickerWebp(input, output, { animated: false, roundPercent: round, maxSize: 512, quality: 70 });
    } else {
      await convertImageToStickerWebp(input, output, { animated: false, roundPercent: 0, maxSize: 512, quality: 70 });
    }

    const { width, height } = await readImageDimensions(output);
    // Custom stickers must be hosted on Zalo's own file server, so upload to the bot's cloud first.
    let uploaded;
    if (zcloudUnsupported) {
      [uploaded] = await ctx.api.uploadAttachment([output], ctx.message.threadId, ctx.message.type);
    } else {
      try {
        [uploaded] = await ctx.api.uploadAttachment([output], ctx.message.threadId, ctx.message.type, { uploadCloud: true });
      } catch (err) {
        if (!/Missing ZCloud ID/i.test(String(err?.message || ""))) throw err;
        zcloudUnsupported = true;
        [uploaded] = await ctx.api.uploadAttachment([output], ctx.message.threadId, ctx.message.type);
      }
    }
    const url = uploaded?.fileUrl || uploaded?.normalUrl;
    if (!url) throw new Error("Upload sticker lên Zalo thất bại.");
    let stickerUrl = url;
    try {
      const parsed = new URL(url);
      if (!parsed.pathname.endsWith(".webp") && !parsed.search) stickerUrl = `${url}.webp`;
    } catch {
      stickerUrl = url.endsWith(".webp") ? url : `${url}.webp`;
    }
    await ctx.api.sendCustomSticker(ctx.message, stickerUrl, stickerUrl, width, height, 0);
  } finally {
    await deleteFile(input);
    await deleteFile(output);
  }
}

/** stkzalo (reply) | stkzalo <id> | stkzalo <từ khoá> */
export async function zaloStickerCommand(ctx) {
  const { api, message } = ctx;
  const query = ctx.args.join(" ").trim();
  if (!query) {
    const attach = quoteAttach(message);
    if (!attach.id || !attach.catId) {
      return ctx.fail(`Dùng:\n${ctx.prefix}stkzalo (reply sticker): xem thông tin sticker\n${ctx.prefix}stkzalo <id>: gửi sticker theo id\n${ctx.prefix}stkzalo <từ khoá>: tìm và gửi sticker`);
    }
    const [detail] = await api.getStickersDetail([attach.id]);
    return ctx.ok([`ID: ${attach.id}`, `Cate ID: ${attach.catId}`, `Type: ${attach.type}`,
      detail?.stickerUrl && `Ảnh: ${detail.stickerUrl}`, detail?.stickerWebpUrl && `Webp: ${detail.stickerWebpUrl}`].filter(Boolean).join("\n"));
  }
  if (/^\d+$/.test(query)) {
    const [detail] = await api.getStickersDetail([Number(query)]);
    if (!detail?.cateId && !detail?.catId) return ctx.fail("Không tìm thấy sticker có id này.");
    return api.sendSticker({ id: Number(query), cateId: detail.cateId ?? detail.catId, type: detail.type ?? 7 }, message.threadId, message.type);
  }
  const found = await api.getStickersByKeyword(query);
  if (!found.length) return ctx.fail(`Không tìm thấy sticker cho "${query}".`);
  return api.sendSticker(found[Math.floor(Math.random() * found.length)], message.threadId, message.type);
}
