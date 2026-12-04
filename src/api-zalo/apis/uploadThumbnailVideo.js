import fs from "fs";
import path from "path";
import FormData from "form-data";
import { randomUUID } from "node:crypto";
import { ZaloApiError } from "../index.js";
import { apiFactory } from "../utils.js";
import { deleteFile } from "../../utils/util.js";
import { runTaskFile } from "../../utils/task-process.js";
import { tempDir } from "../../utils/io-json.js";

const TERMUX_FFMPEG = "/data/data/com.termux/files/usr/bin/ffmpeg";
let ffmpegBin = fs.existsSync(TERMUX_FFMPEG) ? TERMUX_FFMPEG : "ffmpeg";
try {
  const ffmpegInstaller = (await import("@ffmpeg-installer/ffmpeg")).default;
  if (ffmpegInstaller?.path && fs.existsSync(ffmpegInstaller.path)) ffmpegBin = ffmpegInstaller.path;
} catch {}

export const uploadThumbnailVideoFactory = apiFactory()((api, appContext, utils) => {
  const directMessageServiceURL = utils.makeURL(`${api.zpwServiceMap.file[0]}/api/message/upthumb`, {
    nretry: "0",
  });

  const groupMessageServiceURL = utils.makeURL(`${api.zpwServiceMap.file[0]}/api/group/upthumb`, {
    nretry: "0",
  });

  /**
   * Upload thumbnail video | Tải ảnh thumbnail video
   *
   * @param {string} filePath Đường dẫn đến file | Path to the file
   * @returns {Promise<object>} Kết quả trả về từ API | Result from API
   */
  return async function uploadThumbnailVideo(fileSource) {
    if (!fileSource) throw new ZaloApiError("Missing file source");

    const tempThumbnail = path.join(tempDir, `thumbnail_${randomUUID()}.jpg`);

    let formData = new FormData();
    let fileHandle;
    try {
      const ext = path.extname(String(fileSource)).toLowerCase();
      if ([".jpg", ".jpeg", ".png"].includes(ext) && fs.existsSync(fileSource)) {
        const fileContent = await fs.promises.readFile(fileSource);
        if (!fileContent.length) throw new ZaloApiError("Video thumbnail is empty");
        formData.append("fileContent", fileContent, {
          filename: "blob",
          contentType: ext === ".png" ? "image/png" : "image/jpeg",
        });
      } else {
        await fs.promises.mkdir(tempDir, { recursive: true });
        // Use the bundled binary (or system ffmpeg on Termux ARM64) and the first frame.
        await runTaskFile(ffmpegBin, [
          "-y", "-i", fileSource, "-frames:v", "1", "-q:v", "2", tempThumbnail,
        ], { timeout: 30000 });
        fileHandle = await fs.promises.open(tempThumbnail, "r");
        const fileContent = await fileHandle.readFile();
        if (!fileContent.length) throw new ZaloApiError("Video thumbnail is empty");
        formData.append("fileContent", fileContent, {
          filename: "blob",
          contentType: "image/jpeg",
        });
      }
    } finally {
      if (fileHandle) await fileHandle.close();
      await deleteFile(tempThumbnail);
    }

    const params = {
      clientId: Date.now(),
      imei: appContext.imei,
    };
    const encryptedParams = utils.encodeAES(JSON.stringify(params));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt message");

    let response = await utils.request(
      utils.makeURL(directMessageServiceURL, { params: encryptedParams }, false),
      {
        method: "POST",
        headers: formData.getHeaders(),
        body: formData.getBuffer(),
      }
    );
    return await utils.resolve(response);
  };
});
