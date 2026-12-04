import fs from "node:fs/promises";
import path from "node:path";
import ffmpeg from "fluent-ffmpeg";
import { sharp } from "../utils/lazy-packages.js";
import { deleteFile, noJxl } from "../utils/util.js";
import net from "node:net";
import dns from "node:dns/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import axios from "axios";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { getVideoMetadata } from "../api-zalo/utils.js";

const MAX_VIDEO_MS = 60_000;
const IMAGE_EXT = ["png", "jpg", "jpeg", "gif", "webp"];
const VIDEO_EXT = ["mp4", "mov", "webm"];
const LINK = /(?:https?:\/\/)[^\s]+/i;

function quoteAttach(message) {
  try {
    return JSON.parse(message.data.quote?.attach || "{}") || {};
  } catch {
    return {};
  }
}

/** The media link: from the command text, else from the replied message. */
function sourceLink(ctx) {
  const inText = LINK.exec(ctx.args.join(" "))?.[0];
  if (inText) return inText;
  const quote = ctx.message.data.quote;
  if (!quote) return null;
  const attach = quoteAttach(ctx.message);
  const link = attach.hdUrl || attach.href || attach.title || LINK.exec(quote.msg || "")?.[0];
  return link ? noJxl(decodeURIComponent(String(link).replace(/\\\//g, "/"))) : null;
}

const isAnimatedWebp = (buffer) => buffer.includes("ANIM") || buffer.includes("ANMF");
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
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
    throw new Error("File quá lớn (tối đa 20MB).");
  }
  let size = 0;
  response.data.on("data", (chunk) => {
    size += chunk.length;
    if (size > MAX_DOWNLOAD_BYTES) response.data.destroy(new Error("File quá lớn (tối đa 20MB)."));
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

function videoToWebp(input, output) {
  return new Promise((resolve, reject) => {
    ffmpeg(input)
      .outputOptions(["-vf", "scale=512:-2:flags=fast_bilinear", "-c:v", "libwebp", "-lossless", "0", "-compression_level", "6",
        "-q:v", "60", "-loop", "0", "-preset", "default", "-an", "-vsync", "0"])
      .on("end", resolve).on("error", reject).save(output);
  });
}

/**
 * sticker [link] [-r10]: turns a replied/linked image, GIF or video into a Zalo sticker.
 * shortcut: the full bot also had xp (background removal, needs remove.bg keys), pixel art and spinning stickers.
 */
export async function stickerCommand(ctx) {
  const link = sourceLink(ctx);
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
    const head = await fs.readFile(input);
    const type = (await import("file-type").then((m) => m.fileTypeFromBuffer(head)).catch(() => null))?.ext;
    if (![...IMAGE_EXT, ...VIDEO_EXT].includes(type)) return ctx.fail("Không hỗ trợ định dạng trong nội dung bạn cung cấp!");
    // ffprobe/getVideoMetadata pick the reader from the file extension.
    await fs.rename(input, `${input}.${type}`);
    input = `${input}.${type}`;

    if (VIDEO_EXT.includes(type)) {
      const { duration } = await getVideoMetadata(input);
      if (!ctx.isAdmin && (!duration || duration > MAX_VIDEO_MS)) return ctx.fail("Video tối đa 60 giây.");
      await videoToWebp(input, output);
    } else if (type === "gif" || (type === "webp" && isAnimatedWebp(head))) {
      await sharp(input, { animated: true }).resize(512, 512, { fit: "inside", withoutEnlargement: true }).webp({ quality: 60 }).toFile(output);
    } else if (round) {
      await roundedWebp(input, output, round);
    } else {
      await sharp(input).rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true }).webp({ quality: 70 }).toFile(output);
    }

    const { width, height } = await sharp(output, { animated: true }).metadata().then((m) => ({ width: m.width, height: m.pageHeight || m.height }));
    // Custom stickers must be hosted on Zalo's own file server, so upload to the bot's cloud first.
    const [uploaded] = await ctx.api.uploadAttachment([output], ctx.message.threadId, ctx.message.type, { uploadCloud: true });
    const url = uploaded?.fileUrl || uploaded?.normalUrl;
    if (!url) throw new Error("Upload sticker lên Zalo thất bại.");
    const stickerUrl = url.endsWith(".webp") ? url : `${url}.webp`;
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
