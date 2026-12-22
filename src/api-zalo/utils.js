import { assertTaskActive, getTaskSignal, getTaskContext } from "../utils/task-context.js";
import { runTaskFile } from "../utils/task-process.js";
import cryptojs from "crypto-js";
import crypto from "crypto";
import fs from "fs";
import { sharp } from "../utils/lazy-packages.js";
import { pako } from "../utils/lazy-packages.js";
import SparkMD5 from "spark-md5";
import path from "path";
import axios from "axios";
import ffmpeg from "fluent-ffmpeg";
import JSONBig from "json-bigint";
import { GroupEventType } from "./models/GroupEvent.js";
import { ZaloApiError } from "./Errors/ZaloApiError.js";
import { isContextHaveSecretKey } from "./context.js";

// Use bundled ffmpeg/ffprobe on desktop; fall back to system PATH (e.g. Termux android-arm64).
const TERMUX_BIN = "/data/data/com.termux/files/usr/bin";
let ffmpegBinPath = fs.existsSync(`${TERMUX_BIN}/ffmpeg`) ? `${TERMUX_BIN}/ffmpeg` : "ffmpeg";
let ffprobeBinPath = fs.existsSync(`${TERMUX_BIN}/ffprobe`) ? `${TERMUX_BIN}/ffprobe` : "ffprobe";
try {
  const ffmpegInstaller = (await import("@ffmpeg-installer/ffmpeg")).default;
  if (ffmpegInstaller?.path && fs.existsSync(ffmpegInstaller.path)) ffmpegBinPath = ffmpegInstaller.path;
} catch {}
ffmpeg.setFfmpegPath(ffmpegBinPath);
try {
  const ffprobeInstaller = (await import("@ffprobe-installer/ffprobe")).default;
  if (ffprobeInstaller?.path && fs.existsSync(ffprobeInstaller.path)) ffprobeBinPath = ffprobeInstaller.path;
} catch {}
ffmpeg.setFfprobePath(ffprobeBinPath);

export function getSignKey(type, params) {
  let n = [];
  for (let s in params) {
    if (params.hasOwnProperty(s)) {
      n.push(s);
    }
  }
  n.sort();
  let a = "zsecure" + type;
  for (let s = 0; s < n.length; s++) a += params[n[s]];
  return cryptojs.MD5(a);
}
export function makeURL(appContext, baseURL, params = {}, fillZpw = true) {
  let url = new URL(baseURL);
  for (const key in params) {
    if (hasOwn(params, key)) {
      url.searchParams.append(key, params[key].toString());
    }
  }
  if (fillZpw) {
    if (!url.searchParams.has("zpw_ver")) url.searchParams.append("zpw_ver", appContext.options.apiVersion);
    if (!url.searchParams.has("zpw_type")) url.searchParams.append("zpw_type", appContext.options.typeLogin);
  }
  return url.toString();
}
export class ParamsEncryptor {
  constructor({ type, imei, firstLaunchTime }) {
    this.zcid = null;
    this.enc_ver = "v2";
    this.zcid = null;
    this.encryptKey = null;
    this.createZcid(type, imei, firstLaunchTime);
    this.zcid_ext = ParamsEncryptor.randomString();
    this.createEncryptKey();
  }
  getEncryptKey() {
    if (!this.encryptKey) throw new Error("getEncryptKey: didn't create encryptKey yet");
    return this.encryptKey;
  }
  createZcid(type, imei, firstLaunchTime) {
    if (!type || !imei || !firstLaunchTime) throw new Error("createZcid: missing params");
    const msg = `${type},${imei},${firstLaunchTime}`;
    const s = ParamsEncryptor.encodeAES("3FC4F0D2AB50057BCE0D90D9187A22B1", msg, "hex", true);
    this.zcid = s;
  }
  createEncryptKey(e = 0) {
    const t = (e, t) => {
      const { even: n } = ParamsEncryptor.processStr(e),
        { even: a, odd: s } = ParamsEncryptor.processStr(t);
      if (!n || !a || !s) return !1;
      const i = n.slice(0, 8).join("") + a.slice(0, 12).join("") + s.reverse().slice(0, 12).join("");
      return (this.encryptKey = i), !0;
    };
    if (!this.zcid || !this.zcid_ext) throw new Error("createEncryptKey: zcid or zcid_ext is null");
    try {
      let n = cryptojs.MD5(this.zcid_ext).toString().toUpperCase();
      if (t(n, this.zcid) || !(e < 3)) return !1;
      this.createEncryptKey(e + 1);
    } catch (n) {
      e < 3 && this.createEncryptKey(e + 1);
    }
    return !0;
  }
  getParams() {
    return this.zcid
      ? {
          zcid: this.zcid,
          zcid_ext: this.zcid_ext,
          enc_ver: this.enc_ver,
        }
      : null;
  }
  static processStr(e) {
    if (!e || "string" != typeof e)
      return {
        even: null,
        odd: null,
      };
    const [t, n] = [...e].reduce((e, t, n) => (e[n % 2].push(t), e), [[], []]);
    return {
      even: t,
      odd: n,
    };
  }
  static randomString(e, t) {
    const n = e || 6,
      a = t && e && t > e ? t : 12;
    let s = Math.floor(Math.random() * (a - n + 1)) + n;
    if (s > 12) {
      let e = "";
      for (; s > 0; )
        (e += Math.random()
          .toString(16)
          .substr(2, s > 12 ? 12 : s)),
          (s -= 12);
      return e;
    }
    return Math.random().toString(16).substr(2, s);
  }
  static encodeAES(e, message, type, uppercase, s = 0) {
    if (!message) return null;
    try {
      {
        const encoder = "hex" == type ? cryptojs.enc.Hex : cryptojs.enc.Base64;
        const key = cryptojs.enc.Utf8.parse(e);
        const cfg = {
          words: [0, 0, 0, 0],
          sigBytes: 16,
        };
        const encrypted = cryptojs.AES.encrypt(message, key, {
          iv: cfg,
          mode: cryptojs.mode.CBC,
          padding: cryptojs.pad.Pkcs7,
        }).ciphertext.toString(encoder);
        return uppercase ? encrypted.toUpperCase() : encrypted;
      }
    } catch (o) {
      return s < 3 ? ParamsEncryptor.encodeAES(e, message, type, uppercase, s + 1) : null;
    }
  }
}

function mergeHeaders(headers, defaultHeaders) {
  return Object.assign(Object.assign({}, defaultHeaders), headers);
}
function getDefaultHeaders(appContext) {
  if (!appContext.cookie) throw new Error("Cookie is not available");
  if (!appContext.userAgent) throw new Error("User agent is not available");
  return {
    Accept: "application/json, text/plain, */*",
    "Accept-Encoding": "gzip, deflate, br, zstd",
    "Accept-Language": "en-US,en;q=0.9",
    "content-type": "application/x-www-form-urlencoded",
    Cookie: appContext.cookie,
    Origin: "https://chat.zalo.me",
    Referer: "https://chat.zalo.me/",
    "User-Agent": appContext.userAgent,
  };
}
function updateCookie(appContext, input) {
  if (!appContext.cookie) throw new Error("Cookie is not available");
  if (typeof input !== "string" || !Array.isArray(input)) return null;
  const cookieMap = new Map();
  const cookie = appContext.cookie;
  cookie.split(";").forEach((cookie) => {
    const [key, value] = cookie.split("=");
    cookieMap.set(key.trim(), value.trim());
  });
  let newCookie;
  if (Array.isArray(input)) newCookie = input.map((cookie) => cookie.split(";")[0]).join("; ");
  else newCookie = input;
  newCookie.split(";").forEach((cookie) => {
    const [key, value] = cookie.split("=");
    cookieMap.set(key.trim(), value.trim());
  });
  return Array.from(cookieMap.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join("; ");
}
export async function request(appContext, url, options) {
  await getTaskContext()?.beforeZaloRequest?.();
  assertTaskActive();
  options = { ...options };
  if (options) options.headers = mergeHeaders(options.headers || {}, getDefaultHeaders(appContext));
  else options = { headers: getDefaultHeaders(appContext) };
  const taskSignal = getTaskSignal();
  const requestTimeout = options.timeout || (taskSignal ? 15_000 : 30_000);
  // fetch resolves at headers, before response.json() reads the body. Keep the
  // deadline attached to the transport until the body is consumed as well.
  // AbortSignal.timeout uses an unreferenced timer and also covers background
  // SDK requests that do not run inside a message task.
  const signals = [options.signal, taskSignal, AbortSignal.timeout(requestTimeout)].filter(Boolean);
  if (signals.length) options.signal = AbortSignal.any(signals);
  try {
    const response = await appContext.options.polyfill(url, options);
    if (response.headers.has("set-cookie")) {
      const newCookie = updateCookie(appContext, response.headers.get("set-cookie"));
      if (newCookie) appContext.cookie = newCookie;
    }
    return response;
  } catch (error) {
    throw error;
  }
}
export async function resolveResponse(appContext, res, cb) {
  const result = await handleZaloResponse(res, appContext);
  if (result.error) throw new ZaloApiError(result.error.message, result.error.code);
  if (cb) return cb(result);
  return result.data;
}
export function apiFactory() {
  return (callback) => {
    return (api, appContext) => {
      if (!isContextHaveSecretKey(appContext))
        throw new ZaloApiError("Context is not have secret key");
      const utils = {
        makeURL(baseURL, params, fillZpw) {
          return makeURL(appContext, baseURL, params, fillZpw);
        },
        encodeAES(data, t) {
          return encodeAES(appContext.secretKey, data, t);
        },
        request(url, options) {
          return request(appContext, url, options);
        },
        logger: logger(appContext),
        resolve: (res, cb) => resolveResponse(appContext, res, cb),
      };
      return callback(api, appContext, utils);
    };
  };
}
export function decryptResp(key, data) {
  let n = null;
  try {
    n = decodeRespAES(key, data);
    const parsed = JSON.parse(n);
    return parsed;
  } catch (error) {
    return n;
  }
}
function decodeRespAES(key, data) {
  data = decodeURIComponent(data);
  const parsedKey = cryptojs.enc.Utf8.parse(key);
  const n = {
    words: [0, 0, 0, 0],
    sigBytes: 16,
  };
  return cryptojs.AES.decrypt(
    {
      ciphertext: cryptojs.enc.Base64.parse(data),
    },
    parsedKey,
    {
      iv: n,
      mode: cryptojs.mode.CBC,
      padding: cryptojs.pad.Pkcs7,
    }
  ).toString(cryptojs.enc.Utf8);
}
export function decodeBase64ToBuffer(data) {
  return Buffer.from(data, "base64");
}
export function decodeUnit8Array(data) {
  try {
    return new TextDecoder().decode(data);
  } catch (error) {
    return null;
  }
}
export function encodeAES(secretKey, data, t = 0) {
  try {
    const key = cryptojs.enc.Base64.parse(secretKey);
    return cryptojs.AES.encrypt(data, key, {
      iv: cryptojs.enc.Hex.parse("00000000000000000000000000000000"),
      mode: cryptojs.mode.CBC,
      padding: cryptojs.pad.Pkcs7,
    }).ciphertext.toString(cryptojs.enc.Base64);
  } catch (n) {
    return t < 3 ? encodeAES(secretKey, data, t + 1) : null;
  }
}
export function decodeAES(secretKey, data, t = 0) {
  try {
    data = decodeURIComponent(data);
    let key = cryptojs.enc.Base64.parse(secretKey);
    return cryptojs.AES.decrypt(
      {
        ciphertext: cryptojs.enc.Base64.parse(data),
      },
      key,
      {
        iv: cryptojs.enc.Hex.parse("00000000000000000000000000000000"),
        mode: cryptojs.mode.CBC,
        padding: cryptojs.pad.Pkcs7,
      }
    ).toString(cryptojs.enc.Utf8);
  } catch (n) {
    return t < 3 ? decodeAES(secretKey, data, t + 1) : null;
  }
}

function readImageDimensionsFromBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PNG: 8-byte signature + IHDR width (16..20) & height (20..24) BE
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // GIF: "GIF8" + width (6..8) & height (8..10) LE
  if (buf.length >= 10 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  // JPEG: scan SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = buf.readUInt16BE(i + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (i + 9 <= buf.length) {
          return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        }
        break;
      }
      if (len < 2) break;
      i += 2 + len;
    }
  }
  // WebP: "RIFF....WEBP"
  if (buf.length >= 30 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buf.toString("ascii", 12, 16);
    if (chunk === "VP8X") {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { width: w, height: h };
    }
    if (chunk === "VP8 " && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === "VP8L" && buf[20] === 0x2f) {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

export async function getImageMetaData(filePath) {
  const fileData = await fs.promises.readFile(filePath);
  const parsed = readImageDimensionsFromBuffer(fileData);
  const imageData = parsed || (await sharp(fileData).metadata());
  const fileName = filePath.split(/[/\\]/).pop();
  return {
    fileName,
    totalSize: imageData.size || fileData.length,
    width: imageData.width,
    height: imageData.height,
  };
}
export async function getFileSize(filePath) {
  return fs.promises.stat(filePath).then((s) => s.size);
}
export async function getGifDimensions(filePath) {
  let fileHandle;
  try {
    fileHandle = await fs.promises.open(filePath, "r");
    const fileData = await fileHandle.readFile();
    const detailData = await sharp(fileData).metadata();
    const fileName = path.basename(filePath);
    return {
      fileName,
      totalSize: detailData.size,
      width: detailData.width,
      height: detailData.height,
    };
  } finally {
    if (fileHandle) await fileHandle.close();
  }
}

export async function getVideoMetadata(fileLink) {
  let metadata,
    isSuccess = true;
  const isRemoteLink = fileLink.startsWith("http://") || fileLink.startsWith("https://");

  try {
    if (getTaskSignal()) {
      const { stdout } = await runTaskFile(ffprobeBinPath,
        ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", fileLink]);
      metadata = JSON.parse(stdout);
    } else metadata = await new Promise((resolve, reject) => {
      ffmpeg.ffprobe(fileLink, (err, data) => {
        if (err) reject(err);
        else resolve(data);
      });
    });
  } catch (err) {
    assertTaskActive();
    // console.error("FFmpeg error:", err.message);
    // return null;
  }

  let width,
    height,
    duration = 0,
    totalSize = 0;
  const fileName = path.basename(fileLink);

  if (metadata) {
    const videoStream = metadata.streams.find((stream) => stream.codec_type === "video");
    if (videoStream) {
      width = videoStream.width;
      height = videoStream.height;
      duration = videoStream.duration ? videoStream.duration * 1000 : 0;
      totalSize = metadata.format.size;
      if (!isRemoteLink) {
        const stats = await fs.promises.stat(fileLink);
        totalSize = stats.size;
      }
    }
  }

  if (!width || !height) {
    if (/\.(?:mp4|mov|webm|mkv|avi)$/i.test(fileLink)) {
      isSuccess = false;
    } else {
      try {
        let imageMetadata;
        if (isRemoteLink) {
          imageMetadata = await sharp(fileLink, { animated: true }).metadata();
        } else {
          let fileHandle;
          try {
            fileHandle = await fs.promises.open(fileLink, "r");
            const fileData = await fileHandle.readFile();
            imageMetadata = await sharp(fileData).metadata();
          } finally {
            if (fileHandle) await fileHandle.close();
          }
        }
        width = imageMetadata.width;
        height = imageMetadata.pageHeight || imageMetadata.height;
      } catch (sharpErr) {
        isSuccess = false;
      }
    }
  }

  return {
    error: !isSuccess,
    fileName,
    totalSize,
    width: width || null,
    height: height || null,
    duration,
  };
}

export async function getFileInfoFromUrl(url) {
  try {
    const response = await axios.head(url);
    let fileName = "";
    const contentDisposition = response.headers["content-disposition"];
    if (contentDisposition) {
      const filenameMatch = contentDisposition.match(/filename=["']?([^"']+)["']?/);
      if (filenameMatch && filenameMatch[1]) {
        fileName = filenameMatch[1];
      }
    }
    if (!fileName) {
      fileName = url.split("/").pop().split("?")[0] || "unknownFile";
    }
    const fileSize = parseInt(response.headers["content-length"]) || 0;
    return {
      fileName,
      fileSize,
    };
  } catch (error) {
    console.error("Lỗi khi lấy thông tin file:", error.message);
    return {
      fileName: "unknownFile",
      fileSize: 0,
    };
  }
}
export async function decodeEventData(parsed, cipherKey) {
  if (typeof parsed.data !== "string")
    throw new ZaloApiError(`Dữ liệu không hợp lệ, mong đợi kiểu string nhưng nhận được ${typeof parsed.data}`);
  if (typeof parsed.encrypt !== "number")
    throw new ZaloApiError(`Kiểu mã hóa không hợp lệ, mong đợi kiểu number nhưng nhận được ${typeof parsed.encrypt}`);
  if (parsed.encrypt < 0 || parsed.encrypt > 3)
    throw new ZaloApiError(`Kiểu mã hóa không hợp lệ, mong đợi giá trị 0-3 nhưng nhận được ${parsed.encrypt}`);

  const rawData = parsed.data;
  const encryptType = parsed.encrypt;

  if (encryptType === 0) return JSON.parse(rawData);
  const decodedBuffer = decodeBase64ToBuffer(encryptType === 1 ? rawData : decodeURIComponent(rawData));

  let decryptedBuffer = decodedBuffer;
  if (encryptType !== 1) {
    if (cipherKey && decodedBuffer.length >= 48) {
      const algorithm = {
        name: "AES-GCM",
        iv: decodedBuffer.subarray(0, 16),
        tagLength: 128,
        additionalData: decodedBuffer.subarray(16, 32),
      };
      const dataSource = decodedBuffer.subarray(32);
      const cryptoKey = await crypto.subtle.importKey("raw", decodeBase64ToBuffer(cipherKey), algorithm, false, [
        "decrypt",
      ]);
      decryptedBuffer = await crypto.subtle.decrypt(algorithm, cryptoKey, dataSource);
    } else {
      throw new ZaloApiError("Độ dài dữ liệu không hợp lệ hoặc thiếu cipher key");
    }
  }

  const decompressedBuffer = encryptType === 3 ? new Uint8Array(decryptedBuffer) : pako.inflate(decryptedBuffer);
  const decodedData = decodeUnit8Array(decompressedBuffer);

  if (!decodedData) return;
  return JSONBig.parse(decodedData);
}
// Stream through native MD5: hashing a 100MB video in JS held the event loop for
// a full second, which delayed every bot's messages.
export async function getMd5LargeFileObject(filePath, fileSize) {
  const hash = crypto.createHash("md5");
  if (fileSize > 0) {
    for await (const chunk of fs.createReadStream(filePath, { start: 0, end: fileSize - 1 })) hash.update(chunk);
  }
  return { currentChunk: Math.ceil(fileSize / 2097152), data: hash.digest("hex") };
}
export async function getMd5LargeFileFromUrl(url, fileSize) {
  return new Promise(async (resolve, reject) => {
    try {
      const response = await axios({
        url: url,
        method: "GET",
        responseType: "arraybuffer",
      });
      let chunkSize = 2097152,
        chunks = Math.ceil(fileSize / chunkSize),
        currentChunk = 0,
        spark = new SparkMD5.ArrayBuffer(),
        buffer = Buffer.from(response.data);
      function loadNext() {
        let start = currentChunk * chunkSize,
          end = start + chunkSize >= fileSize ? fileSize : start + chunkSize;
        spark.append(buffer.subarray(start, end));
        currentChunk++;
        if (currentChunk < chunks) {
          loadNext();
        } else {
          resolve({
            currentChunk,
            data: spark.end(),
          });
        }
      }
      loadNext();
    } catch (error) {
      reject(error);
    }
  });
}
export const logger = (appContext, obligatory = false) => ({
  verbose: (...args) => {
    if (appContext.options.showLogs || obligatory) console.log(`\x1b[35m 🔍 VERBOSE\x1b[0m`, `🟣`, ...args);
  },
  info: (...args) => {
    if (appContext.options.showLogs || obligatory) console.log(`\x1b[34m ℹ️ INFO\x1b[0m`, `🔵`, ...args);
  },
  warn: (...args) => {
    if (appContext.options.showLogs || obligatory) console.log(`\x1b[33m ⚠️ WARN\x1b[0m`, `🟡`, ...args);
  },
  error: (...args) => {
    if (appContext.options.showLogs || obligatory) console.log(`\x1b[31m ❌ ERROR\x1b[0m`, `🔴`, ...args);
  },
  success: (...args) => {
    if (appContext.options.showLogs || obligatory) console.log(`\x1b[32m ✅ SUCCESS\x1b[0m`, `🟢`, ...args);
  },
  timestamp: (...args) => {
    const now = new Date().toISOString();
    if (appContext.options.showLogs || obligatory)
      console.log(`\x1b[90m ⏰ [${now}]\x1b[0m`, ` {${appContext.phoneNumber || "_"}}`, ...args);
  },
});
export function getClientMessageType(msgType) {
  if (msgType === "webchat") return 1;
  if (msgType === "chat.voice") return 31;
  if (msgType === "chat.photo") return 32;
  if (msgType === "chat.sticker") return 36;
  if (msgType === "chat.doodle") return 37;
  if (msgType === "chat.recommended") return 38;
  if (msgType === "chat.link") return 1;
  if (msgType === "chat.video.msg") return 44;
  if (msgType === "share.file") return 46;
  if (msgType === "chat.gif") return 49;
  if (msgType === "chat.location.new") return 43;
  return 1;
}
export function strPadLeft(e, t, n) {
  const a = (e = "" + e).length;
  return a === n ? e : a > n ? e.slice(-n) : t.repeat(n - a) + e;
}
export function getFullTimeFromMilisecond(e) {
  let t = new Date(e);
  return (
    strPadLeft(t.getHours(), "0", 2) +
    ":" +
    strPadLeft(t.getMinutes(), "0", 2) +
    " " +
    strPadLeft(t.getDate(), "0", 2) +
    "/" +
    strPadLeft(t.getMonth() + 1, "0", 2) +
    "/" +
    t.getFullYear()
  );
}
export function getFileExtension(e) {
  return path.extname(e).slice(1);
}
export function getFileName(e) {
  return path.basename(e);
}
export function removeUndefinedKeys(e) {
  for (let t in e) e[t] === undefined && delete e[t];
  return e;
}
export function getGroupEventType(act) {
  if (act == "join_request") return GroupEventType.JOIN_REQUEST;
  if (act == "join") return GroupEventType.JOIN;
  if (act == "leave") return GroupEventType.LEAVE;
  if (act == "remove_member") return GroupEventType.REMOVE_MEMBER;
  if (act == "block_member") return GroupEventType.BLOCK_MEMBER;
  if (act == "update_setting") return GroupEventType.UPDATE_SETTING;
  if (act == "update") return GroupEventType.UPDATE;
  if (act == "new_link") return GroupEventType.NEW_LINK;
  if (act == "add_admin") return GroupEventType.ADD_ADMIN;
  if (act == "remove_admin") return GroupEventType.REMOVE_ADMIN;
  if (act == "new_pin_topic") return GroupEventType.NEW_PIN_TOPIC;
  if (act == "update_topic") return GroupEventType.UPDATE_TOPIC;
  if (act == "update_board") return GroupEventType.UPDATE_BOARD;
  if (act == "reorder_pin_topic") return GroupEventType.REORDER_PIN_TOPIC;
  if (act == "unpin_topic") return GroupEventType.UNPIN_TOPIC;
  if (act == "remove_topic") return GroupEventType.REMOVE_TOPIC;
  if (act == "new_group_invitation") return GroupEventType.NEW_INVITE_TO_GROUP;
  if (act == "remove_group_invitation") return GroupEventType.REMOVE_GROUP_INVITATION;
  return act;
}
export async function handleZaloResponse(response, appContext) {
  const result = {
    data: null,
    error: null,
  };
  if (!response.ok) {
    result.error = {
      message: "Request failed with status code " + response.status,
    };
    return result;
  }
  try {
    const jsonData = await response.json();
    if (jsonData.error_code != 0) {
      result.error = {
        message: jsonData.error_message,
        code: jsonData.error_code,
      };
      return result;
    }
    const decodedData = JSON.parse(decodeAES(appContext.secretKey, jsonData.data));
    if (decodedData.error_code != 0) {
      result.error = {
        message: decodedData.error_message,
        code: decodedData.error_code,
      };
      return result;
    }
    result.data = decodedData.data;
  } catch (error) {
    console.error(error);
    result.error = {
      message: "Failed to parse response data",
    };
  }
  return result;
}
export function analyzeLinks(content) {
  const urlRegex = /(?:@)?(?:https?:\/\/)?(?:www\.)?(?:[a-zA-Z0-9-]+\.)*[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\/[^\s\n]*)?/gi;

  const matches = content.match(urlRegex) || [];
  const normalizedLinks = matches
    .map((link) => {
      let normalizedLink = link.replace(/^@/, "");
      normalizedLink = normalizedLink.replace(/\/+$/, "");
      if (!normalizedLink.match(/^https?:\/\//i)) {
        return "https://" + normalizedLink;
      }
      return normalizedLink;
    })
    .filter((link) => {
      try {
        new URL(link);
        return true;
      } catch {
        return false;
      }
    });

  return {
    count: normalizedLinks.length,
    links: normalizedLinks,
  };
}

export async function asyncPool(concurrency, items, fn) {
  const pool = new Set();
  const results = [];

  for (const [index, item] of items.entries()) {
    const promise = fn(item, index).then((result) => {
      pool.delete(promise);
      return result;
    });

    pool.add(promise);
    results.push(promise);

    if (pool.size >= concurrency) {
      await Promise.race(pool);
    }
  }

  return Promise.all(results);
}
export function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}
