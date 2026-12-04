import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import axios from "axios";
import FormData from "form-data";
import { sharp } from "./lazy-packages.js";
import { readRemoteImageInfo } from "./remote-image-info.js";
import { tempDir } from "./io-json.js";
import { randomIDTemp } from "./format-util.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const mimeToExt = {
  "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
  "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/ogg": "oga", "audio/wav": "wav",
  "application/pdf": "pdf", "application/zip": "zip", "text/plain": "txt", "application/json": "json",
};

export function readFileSync(filePath, options = null) {
  return fs.readFileSync(filePath, options);
}

export async function deleteFile(filePath) {
  if (!filePath) return;
  await fs.promises.rm(filePath, { force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
}

export async function measureTime(label, asyncFn) {
  const start = performance.now();
  const result = await asyncFn();
  console.log(`⏱️ ${label}: ${((performance.now() - start) / 1000).toFixed(2)} giây`);
  return result;
}

/** File extension of a remote URL from its Content-Type (or the URL itself), or null. */
export async function checkExstentionFileRemote(url) {
  try {
    new URL(url);
  } catch {
    return null;
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await axios.head(url, { timeout: 10_000 });
      const contentType = String(response.headers["content-type"] || "").split(";")[0].trim();
      if (!contentType) return null;
      if (mimeToExt[contentType]) return mimeToExt[contentType];
      const ext = new URL(url).pathname.split(".").pop().toLowerCase();
      if (ext && ext.length <= 4) return ext;
      const name = /filename=["']?([^"';]+)/.exec(response.headers["content-disposition"] || "")?.[1];
      return name ? name.split(".").pop().toLowerCase() : null;
    } catch {
      if (attempt < 3) await sleep(500);
    }
  }
  return null;
}

export async function downloadFile(url, filepath) {
  const target = filepath || path.join(tempDir, `fileDownload_${randomIDTemp()}.${(await checkExstentionFileRemote(url)) || "bin"}`);
  const response = await axios.get(url, { responseType: "stream", timeout: 60_000 });
  await pipeline(response.data, fs.createWriteStream(target));
  return target;
}

/** Zalo's .../jxl/<id>.jxl photo can't be read or shown everywhere; .../jpg/<id>.jpg is the same photo as a real JPEG (.png gives 400). */
export const noJxl = (url) => (url ? String(url).replace(/\/jxl\//gi, "/jpg/").replace(/\.jxl(?=\?|$)/i, ".jpg") : url);

/** Width, height and byte size of a remote image (500x500 if it cannot be read). */
export async function getImageInfo(imageUrl) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const info = await readRemoteImageInfo(imageUrl);
      if (!info.conflict) return info;
    } catch {}
    await sleep(1000);
  }
  return { width: 500, height: 500, totalSize: 0 };
}

export async function getLocalImageInfo(imagePath) {
  try {
    const { size } = await fs.promises.stat(imagePath);
    const metadata = await sharp(imagePath).metadata();
    return { width: metadata.width || 500, height: metadata.height || 500, totalSize: size || 0 };
  } catch (error) {
    console.error("Lỗi khi đọc thông tin ảnh:", error.message);
    return { width: 500, height: 500, totalSize: 0 };
  }
}

// Images go to the old bot's own host (DQT, dqt.cscvdl.com) first, like the main botzalo.
// If DQT is down, the callers fall back to Zalo's official upload.
const DQT_UPLOAD_URL = "https://dqt.cscvdl.com/upload";
const DQT_API_KEY = "NPH_pcev12ab";
const DQT_DEAD_MS = 60_000; // after a failure, skip DQT for a minute instead of waiting on it every time
let dqtDeadUntil = 0;

/** Uploads a local file to DQT and returns its URL, or null (DQT down: use Zalo's own upload). */
export async function uploadFile(filePath, { timeoutMs = 15_000 } = {}) {
  if (typeof filePath !== "string" || Date.now() < dqtDeadUntil) return null;
  try {
    const form = new FormData();
    form.append("file", fs.createReadStream(filePath), { filename: path.basename(filePath), knownLength: (await fs.promises.stat(filePath)).size });
    const response = await axios.post(DQT_UPLOAD_URL, form, {
      headers: { ...form.getHeaders(), "x-api-key": DQT_API_KEY },
      maxBodyLength: Infinity, timeout: timeoutMs, validateStatus: () => true,
    });
    if (response.status >= 200 && response.status < 300 && response.data?.status === "success" && response.data?.url) return response.data.url;
    throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    dqtDeadUntil = Date.now() + DQT_DEAD_MS;
    console.error(`[DQT] Upload lỗi (${error.message}), dùng upload Zalo.`);
    return null;
  }
}
