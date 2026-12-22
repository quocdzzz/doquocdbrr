import fs from "node:fs";
import path from "node:path";
import { ZaloApiError, MessageType, ANTI_DELETE_VIDEO } from "../index.js";
import { apiFactory, getVideoMetadata } from "../utils.js";
import { tempDir } from "../../utils/io-json.js";
import { randomIDTemp } from "../../utils/format-util.js";
import { deleteFile } from "../../utils/util.js";
import { safeDownload } from "../../services/net-safe.js";

function isZaloHostedVideoUrl(rawUrl) {
  try {
    const { hostname } = new URL(String(rawUrl));
    return /(?:^|\.)(?:zdn\.vn|zalo\.me|zadn\.vn|dlfl\.vn)$/i.test(hostname);
  } catch {
    return false;
  }
}

export const sendVideoFactory = apiFactory()((api, appContext, utils) => {
  const directMessageServiceURL = utils.makeURL(`${api.zpwServiceMap.file[0]}/api/message/forward`, {
    nretry: 0,
  });
  const groupMessageServiceURL = utils.makeURL(`${api.zpwServiceMap.file[0]}/api/group/forward`, {
    nretry: 0,
  });
  function handleMentions(type, msg, mentions) {
    let totalMentionLen = 0;
    const mentionsFinal =
      Array.isArray(mentions) && type == MessageType.GroupMessage
        ? mentions
            .filter((m) => m.pos >= 0 && m.uid && m.len > 0)
            .map((m) => {
              totalMentionLen += m.len;
              return {
                pos: m.pos,
                uid: m.uid,
                len: m.len,
                type: m.uid == "-1" ? 1 : 0,
              };
            })
        : [];
    if (totalMentionLen > msg.length) {
      throw new ZaloApiError("Invalid mentions: total mention characters exceed message length");
    }
    return {
      mentionsFinal,
      msgFinal: msg,
    };
  }

  /**
   * Send a video to a thread | Gửi video đến một thread
   *
   * @param {string} videoUrl URL của video | URL of the video
   * @param {string} threadId ID của nhóm hoặc người dùng | ID of the user/group
   * @param {string} threadType Loại tin nhắn (DirectMessage or GroupMessage) | Type of message (DirectMessage or GroupMessage)
   * @param {Message} message Tin nhắn gốc | Original message
   * @param {string} thumbnail URL của ảnh thumbnail | URL of the thumbnail image
   * @param {number} ttl Thời gian tồn tại của tin nhắn | Message TTL
   * @param {number} duration Độ dài của video | Video duration
   * @param {Object} metaData Meta data của video | Video meta data
   * @param {boolean} antiDelete Chống xóa tin nhắn | Anti delete message
   * @throws {ZaloApiError}
   */
  return async function sendVideo({
    videoUrl,
    threadId,
    threadType,
    message = null,
    thumbnail = null,
    ttl = 0,
    duration = 1000,
    metaData = null,
    antiDelete = ANTI_DELETE_VIDEO,
  }) {
    let width = 1280;
    let height = 720;
    let thumbnailUrl = null;
    let fileSize = 0;
    let tempVideoPath = null;
    let tempThumbPath = null;

    try {
      let localSourcePath = fs.existsSync(String(videoUrl || "")) ? String(videoUrl) : null;

      // Ensure any external/non-Zalo video URL (or local file path) is downloaded and uploaded to Zalo host first
      if ((localSourcePath || !isZaloHostedVideoUrl(videoUrl)) && typeof api.uploadAttachment === "function") {
        if (!localSourcePath) {
          tempVideoPath = path.join(tempDir, `sv_${randomIDTemp()}.mp4`);
          const dl = await safeDownload(String(videoUrl), tempVideoPath, {
            maxBytes: 512 * 1024 * 1024,
            timeoutMs: 180_000,
          });
          localSourcePath = dl.filePath;
          fileSize = dl.size || fileSize;
        }
        const [probe, uploadedList, thumbRes] = await Promise.all([
          !metaData ? getVideoMetadata(localSourcePath).catch(() => null) : Promise.resolve(null),
          api.uploadAttachment([localSourcePath], threadId, threadType, {
            uploadCloud: true,
            confirmationTimeoutMs: 180_000,
          }),
          !thumbnail && typeof api.uploadThumbnailVideo === "function"
            ? api.uploadThumbnailVideo(localSourcePath).catch(() => null)
            : Promise.resolve(null),
        ]);
        const uploaded = uploadedList?.[0];
        const uploadedUrl = uploaded?.fileUrl || uploaded?.normalUrl || uploaded?.hdUrl;
        if (!uploadedUrl) {
          throw new ZaloApiError("Upload video lên host Zalo thất bại.");
        }
        videoUrl = uploadedUrl;
        if (probe) {
          duration = probe.duration || duration;
          width = probe.width || width;
          height = probe.height || height;
          fileSize = probe.totalSize || fileSize;
        }
        if (thumbRes?.url || thumbRes?.hdUrl) {
          thumbnailUrl = thumbRes.url || thumbRes.hdUrl;
        }
      }

      try {
        if (metaData) {
          duration = metaData.duration || duration;
          width = metaData.width || width;
          height = metaData.height || height;
          fileSize = metaData.totalSize || fileSize;
        } else if (!fileSize) {
          const {
            duration: videoDuration,
            width: videoWidth,
            height: videoHeight,
            totalSize: videoFileSize,
          } = await getVideoMetadata(localSourcePath || videoUrl);
          duration = videoDuration || duration;
          width = videoWidth || width;
          height = videoHeight || height;
          fileSize = videoFileSize || fileSize;
        }
      } catch (error) {
        // Ignore probe failures and keep default dimensions
      }

      try {
        if (thumbnailUrl) {
          // Already uploaded thumbnail from local video
        } else if (thumbnail) {
          if (
            typeof api.uploadThumbnailVideo === "function" &&
            (fs.existsSync(String(thumbnail)) || !isZaloHostedVideoUrl(thumbnail))
          ) {
            let thumbSource = String(thumbnail);
            if (!fs.existsSync(thumbSource)) {
              tempThumbPath = path.join(tempDir, `sv_thumb_${randomIDTemp()}.jpg`);
              const tdl = await safeDownload(thumbSource, tempThumbPath, {
                maxBytes: 4 * 1024 * 1024,
                timeoutMs: 10_000,
              }).catch(() => null);
              if (tdl?.filePath) thumbSource = tdl.filePath;
            }
            const upThumb = await api.uploadThumbnailVideo(thumbSource).catch(() => null);
            thumbnailUrl = upThumb?.url || upThumb?.hdUrl || thumbnail;
          } else {
            thumbnailUrl = thumbnail;
          }
        } else if (typeof api.uploadThumbnailVideo === "function") {
          const upThumb = await api.uploadThumbnailVideo(localSourcePath || videoUrl);
          thumbnailUrl = upThumb ? upThumb.url || upThumb.hdUrl : null;
        }
      } catch (error) {
        thumbnailUrl = String(videoUrl).replace(/\.[^/.]+$/, ".jpg") || null;
      }
    } finally {
      if (tempVideoPath) await deleteFile(tempVideoPath);
      if (tempThumbPath) await deleteFile(tempThumbPath);
    }

    const clientId = antiDelete ? Date.now() * 10 + Math.floor(Math.random() * (1 - 9 + 1)) + 1 : Date.now();
    const payload = {
      params: {
        clientId: String(clientId),
        ttl: ttl,
        zsource: 704,
        msgType: 5,
        msgInfo: JSON.stringify({
          videoUrl: String(videoUrl),
          thumbUrl: String(thumbnailUrl),
          duration: Number(duration),
          width: Number(width),
          height: Number(height),
          fileSize: Number(fileSize),
          properties: {
            color: -1,
            size: -1,
            type: 1003,
            subType: 0,
            ext: {
              sSrcType: -1,
              sSrcStr: "",
              msg_warning_type: 0,
            },
          },
          title: message ? message.text : "",
        }),
      },
    };

    if (message && message.mentions) {
      const { mentionsFinal } = handleMentions(threadType, message.text, message.mentions);
      payload.params.mentionInfo = JSON.stringify(mentionsFinal);
    }

    let url;
    if (threadType === MessageType.DirectMessage) {
      url = directMessageServiceURL;
      payload.params.toId = String(threadId);
      payload.params.imei = appContext.imei;
    } else if (threadType === MessageType.GroupMessage) {
      url = groupMessageServiceURL;
      payload.params.visibility = 0;
      payload.params.grid = String(threadId);
      payload.params.imei = appContext.imei;
    } else {
      throw new ZaloApiError("Thread type is invalid");
    }

    const encryptedParams = utils.encodeAES(JSON.stringify(payload.params));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt message");

    const response = await utils.request(url, {
      method: "POST",
      body: new URLSearchParams({
        params: encryptedParams,
      }),
    });

    const result = await utils.resolve(response);
    return result && typeof result === "object" && !Array.isArray(result) && result.clientId === undefined && result.cliMsgId === undefined
      ? { ...result, clientId: String(payload.params.clientId) } : result;
  };
});
