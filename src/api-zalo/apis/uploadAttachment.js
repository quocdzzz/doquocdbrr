import FormData from "form-data";
import fs from "fs";
import path from "path";
import { ZaloApiError, MessageType } from "../index.js";
import { asyncPool, encodeAES, getFileSize, getImageMetaData, getMd5LargeFileObject, apiFactory } from "../utils.js";
import { measureTime, uploadFile } from "../../utils/util.js";
import { readSettingConfig } from "../../utils/io-json.js";
import { collectUploadConfirmations, isZCloudFileUrl } from "../upload-confirmation.js";

const urlType = {
  image: "photo_original/upload",
  aac: "voice/upload",
  video: "asyncfile/upload",
  others: "asyncfile/upload",
};

// Files of one album upload together; each file already sends its chunks in parallel.
const MAX_PARALLEL_FILES = 3;
// A stalled image host must not hold a reply: fall through to Zalo's own upload.
const DQT_IMAGE_TIMEOUT_MS = 15_000;

export const uploadAttachmentFactory = apiFactory()((api, appContext, utils) => {
  const serviceURL = `${api.zpwServiceMap.file[0]}/api`;
  let lastUploadClientId = 0;

  return async function uploadAttachment(filePaths, threadId, type = MessageType.DirectMessage, configOption = {}) {
    let isUseProphylactic = configOption.isUseProphylactic || false;
    let isUploadCloud = configOption.uploadCloud || false;
    if (!filePaths?.length) throw new ZaloApiError("Missing filePaths");
    if (!threadId) throw new ZaloApiError("Missing threadId");

    const uploadOneFile = async (filePath) => {
      const results = [];
      if (!fs.existsSync(filePath)) throw new ZaloApiError("File not found");

      const extFile = path.extname(filePath).slice(1).toLowerCase();

      if (isUseProphylactic && !configOption.strictCloud) {
        try {
          if (["jpg", "jpeg", "png", "webp"].includes(extFile)) {
            // Ưu tiên #1: DQT (dqt.cscvdl.com). DQT die thì rớt xuống host chính Zalo.
            const imageData = await getImageMetaData(filePath);
            const url = await uploadFile(filePath, { timeoutMs: DQT_IMAGE_TIMEOUT_MS });
            if (!url) throw new Error("DQT upload returned empty URL");
            results.push({
              fileType: "image",
              width: imageData.width,
              height: imageData.height,
              totalSize: imageData.totalSize,
              photoId: Math.floor(Date.now() / 1000),
              normalUrl: url,
              hdUrl: url,
              thumbUrl: url,
            });
            return results;
          }
        } catch (error) {
          console.error("DQT upload (ưu tiên #1) thất bại, chuyển sang host chính Zalo (#2)...");
        }
      }

      const chunkSize = appContext.settings.features.sharefile.chunk_size_file;
      // Keep the existing audio upload behavior, but store voice files in ZCloud.
      const shouldUploadCloud = isUploadCloud || configOption.strictCloud || ["mp3", "aac", "m4a"].includes(extFile);
      const uploadThreadId = shouldUploadCloud ? appContext.idCloud : threadId;
      if (shouldUploadCloud && !uploadThreadId) throw new ZaloApiError("Missing ZCloud ID for upload");

      const isGroupMessage = !shouldUploadCloud && type == MessageType.GroupMessage;
      let url = `${serviceURL}/${isGroupMessage ? "group" : "message"}/`;
      const query = {
        zpw_ver: appContext.options.apiVersion,
        zpw_type: appContext.options.typeLogin,
        type: isGroupMessage ? "11" : "2",
      };

      const fileName = path.basename(filePath);
      const processUpload = async () => {
        // Files in an album upload at once and can start in the same millisecond.
        let clientId = lastUploadClientId = Math.max(Date.now(), lastUploadClientId + 1);
        const data = {
          filePath,
          chunkContent: [],
          params: {
            imei: appContext.imei,
            isE2EE: 0,
            jxl: 0,
            chunkId: -1,
            clientId: clientId++,
            fileName,
          },
        };

        if (isGroupMessage) data.params.grid = uploadThreadId;
        else data.params.toid = uploadThreadId;

        let totalSize;
        if (["jpg", "jpeg", "png"].includes(extFile) && configOption.uploadAsFile !== true && !configOption.strictCloud) {
          const imageData = await getImageMetaData(filePath);
          data.fileType = "image";
          data.fileData = imageData;
          totalSize = imageData.totalSize;
        } else if (["mp3"].includes(extFile) && configOption.uploadAsFile !== true && !configOption.strictCloud) {
          totalSize = await getFileSize(filePath);
          data.fileType = "aac";
          data.fileData = { fileName, totalSize };
          data.params.fileType = "aac";
        } else if (["mp4"].includes(extFile) && configOption.uploadAsFile !== true && !configOption.strictCloud) {
          totalSize = await getFileSize(filePath);
          data.fileType = "video";
          data.fileData = { fileName, totalSize };
        } else {
          totalSize = await getFileSize(filePath);
          data.fileType = "others";
          data.fileData = { fileName, totalSize };
        }

        data.params.totalChunk = Math.ceil(totalSize / chunkSize);
        data.params.totalSize = totalSize;

        const fileBuffer = await fs.promises.readFile(filePath);
        for (let i = 0; i < data.params.totalChunk; i++) {
          const formData = new FormData();
          formData.append("chunkContent", fileBuffer.subarray(i * chunkSize, (i + 1) * chunkSize), {
            filename: fileName,
            contentType: "application/octet-stream",
          });
          data.chunkContent[i] = formData;
        }

        const settingConfig = readSettingConfig();
        const waitForConfirmation = Boolean(
          configOption.strictCloud ||
          configOption.confirmationTimeoutMs ||
          (["video", "aac", "others"].includes(data.fileType) && api?.listener?.on)
        );
        const deadline = waitForConfirmation ? AbortSignal.timeout(configOption.confirmationTimeoutMs || configOption.uploadTimeoutMs || 180000) : undefined;
        const confirmations = waitForConfirmation ? collectUploadConfirmations(api.listener) : undefined;

        try {
          const uploadChunks = data.chunkContent.map((chunkContent, i) => async () => {
            const encryptedParams = utils.encodeAES(JSON.stringify({ ...data.params, chunkId: i + 1 }));
            if (!encryptedParams) throw new ZaloApiError("Failed to encrypt message");

            const response = await utils.request(
              utils.makeURL(url + urlType[data.fileType], { ...query, params: encryptedParams }),
              {
                method: "POST",
                headers: chunkContent.getHeaders(),
                body: chunkContent.getBuffer(),
                timeout: settingConfig["TIME_OUT_UPLOAD_CHUNK"],
                signal: deadline,
              }
            );

            const resData = await utils.resolve(response);
            return { resData, chunkId: i + 1 };
          });

          const chunkResults = await asyncPool(configOption.strictCloud ? 1 : settingConfig["CHUNK_UPLOAD"] || 12, uploadChunks, (fn) => fn());

          if (waitForConfirmation) {
            const fileIds = [...new Set(chunkResults.map(({ resData }) => resData?.fileId)
              .filter((id) => id && String(id) !== "-1").map(String))];
            if (!fileIds.length) throw new ZaloApiError("Zalo không trả về fileId xác nhận upload");
            const confirmed = await confirmations.wait(fileIds[0], deadline);
            if (!confirmed.fileUrl) throw new ZaloApiError("Zalo xác nhận nhưng không trả về link file");
            if (configOption.strictCloud && !isZCloudFileUrl(confirmed.fileUrl)) {
              let host = "URL không hợp lệ";
              try { host = new URL(confirmed.fileUrl).hostname; } catch {}
              const error = new Error(`Đã dùng cùng luồng upload Cloud như lệnh nhạc, nhưng Zalo trả link ${host} cho file ${(totalSize / 1048576).toFixed(2)} MB, không trả link zfcloud.zdn.vn. Không thể báo thành công zCloud hoặc tự đổi tên miền link.`);
              error.code = "CLOUD_STORAGE_UNCONFIRMED";
              throw error;
            }
            results.push({ ...data.fileData, ...confirmed, fileType: data.fileType, cloudConfirmed: isZCloudFileUrl(confirmed.fileUrl) });
            return;
          }

          for (const { resData } of chunkResults) {
            if (resData) {
              if (resData.fileId && resData.fileId != -1) {
                await new Promise((resolve) => {
                  if (["video", "aac", "others"].includes(data.fileType)) {
                    appContext.uploadCallbacks.set(resData.fileId, async (wsData) => {
                      results.push({
                        ...data.fileData,
                        ...resData,
                        ...wsData,
                        fileType: data.fileType,
                        checksum: (await getMd5LargeFileObject(data.filePath, data.fileData.totalSize)).data,
                      });
                      resolve();
                    });
                  } else {
                    appContext.uploadCallbacks.set(resData.fileId, async (wsData) => {
                      results.push({
                        ...data.fileData,
                        ...resData,
                        ...wsData,
                        fileType: data.fileType,
                        checksum: (await getMd5LargeFileObject(data.filePath, data.fileData.totalSize)).data,
                      });
                      resolve();
                    });
                  }
                });
              }
              if (resData.photoId) {
                if (resData.finished) {
                  results.push({
                    fileType: data.fileType,
                    width: data.fileData.width,
                    height: data.fileData.height,
                    totalSize: data.fileData.totalSize,
                    ...resData,
                  });
                }
              }
            }
          }
        } catch (error) {
          throw error;
        } finally {
          confirmations?.close();
        }
      };

      let attempts = 0;
      const maxAttempts = Math.max(1, Math.min(3, Number(configOption.uploadAttempts) || 3));
      while (attempts < maxAttempts) {
        try {
          await processUpload();
          break;
        } catch (error) {
          attempts++;
          if (error.code === "CLOUD_STORAGE_UNCONFIRMED") throw error;
          const canFallbackToDqt =
            !configOption.strictCloud && attempts === 2 && Number(error?.code) === 221 && ["jpg", "jpeg", "png", "webp"].includes(extFile);

          if (canFallbackToDqt) {
            console.warn("Zalo upload bi gioi han sau 2 lan, dang chuyen sang DQT upload...");
            try {
              const imageData = await getImageMetaData(filePath);
              const dqtUrl = await uploadFile(filePath, { timeoutMs: DQT_IMAGE_TIMEOUT_MS });

              if (dqtUrl) {
                results.push({
                  fileType: "image",
                  width: imageData.width,
                  height: imageData.height,
                  totalSize: imageData.totalSize,
                  photoId: Math.floor(Date.now() / 1000),
                  normalUrl: dqtUrl,
                  hdUrl: dqtUrl,
                  thumbUrl: dqtUrl,
                });
                console.warn("DQT upload thanh cong, tiep tuc gui tin nhan.");
                break;
              }
            } catch (dqtError) {
              console.error("DQT upload gap loi:", dqtError);
            }

            console.error("DQT upload that bai, tiep tuc thu Zalo lan cuoi.");
          }
          if (attempts < maxAttempts) {
            console.error(`Lỗi upload lần ${attempts}, thử lại sau 1s:`, error);
            await new Promise((resolve) => setTimeout(resolve, 1000));
          } else {
            // Only DQT and Zalo's own upload: free temp hosts give links Zalo cannot show.
            console.error("Lỗi upload sau 3 lần thử:", error);
            throw error;
          }
        }
      }
      return results;
    };

    // Wait for every file before failing so no upload is left running unobserved.
    // asyncPool keeps input order, which decides the images' order in the album.
    const outcomes = await asyncPool(MAX_PARALLEL_FILES, filePaths, (filePath) =>
      uploadOneFile(filePath).then((value) => ({ value }), (error) => ({ error })));
    const failed = outcomes.find((outcome) => outcome.error);
    if (failed) throw failed.error;
    return outcomes.flatMap((outcome) => outcome.value);
  };
});
