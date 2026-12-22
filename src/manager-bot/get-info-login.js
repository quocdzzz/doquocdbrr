import fs from "node:fs/promises";
import path from "node:path";
import {
  sendMessageComplete,
  sendMessageCompleteRequest,
  sendMessageFailed,
  sendMessageWarning,
} from "../chat-style/chat-style.js";
import { loginWithQr } from "../services/qr-login.js";
import { tempDir } from "../utils/io-json.js";
import { deleteFile } from "../utils/util.js";
import { randomIDTemp } from "../utils/format-util.js";

const sessionGetLogin = new Map(); // senderId -> { createdAt }
const QR_SCAN_TIMEOUT_MS = 60_000;
const QR_CONFIRM_TIMEOUT_MS = 90_000;

setInterval(() => {
  const now = Date.now();
  for (const [uid, info] of sessionGetLogin) {
    if (now - info.createdAt > QR_SCAN_TIMEOUT_MS + QR_CONFIRM_TIMEOUT_MS) {
      sessionGetLogin.delete(uid);
    }
  }
}, 5 * 60_000).unref();

async function tryDeleteQrMessage(api, message, sentMsg) {
  const sentItem = sentMsg?.message || sentMsg?.attachment?.[0] || sentMsg;
  const msgId = sentItem?.msgId;
  const cliMsgId = sentItem?.cliMsgId || "";
  if (!msgId) return;
  try {
    await api.deleteMessage?.(
      {
        type: message.type,
        threadId: message.threadId,
        data: {
          cliMsgId: String(cliMsgId),
          msgId: String(msgId),
          uidFrom: String(api.getBotId()),
        },
      },
      false
    );
  } catch {}
}

/**
 * Runs Zalo QR login flow and returns `{ imei, cookie, userAgent }` without exposing credentials in chat.
 */
export async function handleGetCookieImeiByQR(api, message, { revealCredentials = false } = {}) {
  const senderId = String(message.data.uidFrom);
  if (sessionGetLogin.has(senderId)) {
    await sendMessageWarning(
      api,
      message,
      "Bạn đã yêu cầu get data login trước đó. vui lòng quét QR đã gửi trước đó để có thể lấy thông tin cookie imei",
      true,
      60000
    );
    return null;
  }

  sessionGetLogin.set(senderId, { createdAt: Date.now() });

  let expireTimer = null;
  let expiredReason = "";
  let sentQrMsg = null;
  const controller = new AbortController();

  const armTimeout = (ms, reason) => {
    if (expireTimer) clearTimeout(expireTimer);
    expireTimer = setTimeout(() => {
      expiredReason = reason;
      controller.abort();
    }, ms);
  };

  try {
    const creds = await loginWithQr({
      signal: controller.signal,
      onQr: async (base64Png) => {
        const imagePath = path.join(tempDir, `qrImg_${randomIDTemp()}.png`);
        await fs.writeFile(imagePath, Buffer.from(base64Png, "base64"));
        try {
          sentQrMsg = await sendMessageCompleteRequest(
            api,
            message,
            {
              caption:
                "Vui lòng quét QR sau để lấy thông tin đăng nhập cho bạn!\nLưu ý: Nhớ quét qr có @ tag bạn, đừng quét qr có @ tag của người khác = ) ahihi...!",
              imagePath,
            },
            60000
          );
        } catch {
          throw new Error("Có lỗi khi gửi ảnh mã QR!");
        } finally {
          await deleteFile(imagePath).catch(() => {});
        }
        armTimeout(QR_SCAN_TIMEOUT_MS, "Mã QR login đã hết hạn. Vui lòng lấy mã mới.");
      },
      onScanned: async () => {
        armTimeout(QR_CONFIRM_TIMEOUT_MS, "Hết thời gian chờ xác nhận trên điện thoại. Vui lòng thử lại.");
        await tryDeleteQrMessage(api, message, sentQrMsg);
        sentQrMsg = null;
        await sendMessageComplete(api, message, "Vui lòng nhấn xác nhận trên điện thoại!", false, 60000);
      },
    });

    if (revealCredentials) {
      // Never send credentials to chat unless explicitly requested by caller
      void revealCredentials;
    }

    return {
      imei: creds.imei,
      cookie: creds.cookie,
      userAgent: creds.userAgent,
    };
  } catch (error) {
    await tryDeleteQrMessage(api, message, sentQrMsg);
    if (expiredReason) {
      await sendMessageFailed(api, message, expiredReason, false, 60000);
      return null;
    }
    console.error("[QR Login]", error);
    const reason = error?.message || "Không thể lấy thông tin đăng nhập bằng mã QR. Vui lòng thử lại sau!";
    await sendMessageFailed(api, message, reason, true, 1800000);
    return null;
  } finally {
    if (expireTimer) clearTimeout(expireTimer);
    sessionGetLogin.delete(senderId);
  }
}
