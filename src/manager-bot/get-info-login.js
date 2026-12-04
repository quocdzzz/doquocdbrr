import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import CryptoJS from "crypto-js";
import * as toughCookie from "tough-cookie";
import {
  sendMessageComplete,
  sendMessageCompleteRequest,
  sendMessageFailed,
  sendMessageWarning,
} from "../chat-style/chat-style.js";
import { tempDir } from "../utils/io-json.js";
import { deleteFile } from "../utils/util.js";
import { randomIDTemp } from "../utils/format-util.js";

const sessionGetLogin = new Map(); // senderId -> { createdAt }

const ID_HEADERS = {
  accept: "*/*",
  "accept-language": "vi-VN,vi;q=0.9,en-US;q=0.6,en;q=0.5",
  "content-type": "application/x-www-form-urlencoded",
  "sec-ch-ua": '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-origin",
  Origin: "https://id.zalo.me",
  Referer: "https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F",
};

setInterval(() => {
  const now = Date.now();
  for (const [uid, info] of sessionGetLogin) {
    if (now - info.createdAt > 60_000) sessionGetLogin.delete(uid);
  }
}, 5 * 60_000).unref();

async function request(ctx, url, options = {}) {
  const origin = new URL(url).origin;
  const headers = {
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7",
    "content-type": "application/x-www-form-urlencoded",
    Cookie: await ctx.cookie.getCookieString(origin),
    Origin: "https://chat.zalo.me",
    Referer: "https://chat.zalo.me/",
    "User-Agent": ctx.userAgent,
    ...(options.headers || {}),
  };

  const fetchFn = ctx.options?.polyfill || fetch;
  const response = await fetchFn(url, { ...options, headers });

  const setCookies = response.headers.getSetCookie?.() || [];
  if (!setCookies.length && response.headers.get("set-cookie")) {
    setCookies.push(...response.headers.get("set-cookie").split(/,(?=\s*[\w-]+=)/));
  }
  for (const rawCookie of setCookies) {
    const parsed = toughCookie.Cookie.parse(rawCookie);
    if (!parsed) continue;
    const domain = String(parsed.domain || "").replace(/^\./, "");
    const targetUrl = domain && domain !== "zalo.me" ? `https://${domain}` : origin;
    try {
      await ctx.cookie.setCookie(parsed, targetUrl);
    } catch {
      try {
        await ctx.cookie.setCookie(parsed, origin);
      } catch {}
    }
  }

  const location = response.headers.get("location");
  if (location) {
    return request(ctx, new URL(location, url).href, {
      method: "GET",
      redirect: "manual",
      signal: options.signal,
      headers: { Referer: "https://id.zalo.me/" },
    });
  }
  return response;
}

async function postForm(ctx, url, fields, signal) {
  const res = await request(ctx, url, {
    method: "POST",
    headers: ID_HEADERS,
    body: new URLSearchParams(fields),
    signal,
  });
  return res.json();
}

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
 * Runs Zalo QR login flow and returns `{ imei, cookie }` without exposing credentials in chat.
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
  const ctx = {
    cookie: new toughCookie.CookieJar(),
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    options: { polyfill: fetch },
  };

  let expireTimer = null;
  let expired = false;
  let sentQrMsg = null;

  try {
    // 1. GET login page & extract version
    const pageHtml = await (
      await request(ctx, "https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F", { method: "GET" })
    ).text();
    const version = /https:\/\/stc-zlogin\.zdn\.vn\/main-([\d.]+)\.js/.exec(pageHtml)?.[1];
    if (!version) {
      throw new Error("Không lấy được Zalo Login Version...!");
    }

    // 2. logininfo
    await postForm(ctx, "https://id.zalo.me/account/logininfo", {
      continue: "https://zalo.me/pc",
      v: version,
    });

    // 3. verify-client
    await postForm(ctx, "https://id.zalo.me/account/verify-client", {
      type: "device",
      continue: "https://zalo.me/pc",
      v: version,
    });

    // 4. qr/generate
    const qrRes = await postForm(ctx, "https://id.zalo.me/account/authen/qr/generate", {
      continue: "https://zalo.me/pc",
      v: version,
    });
    const qrData = qrRes?.data;
    if (!qrData?.image || !qrData?.code) {
      throw new Error(`Không thể khởi tạo QR Code Login Zalo\nChi Tiết: ${JSON.stringify(qrRes)}`);
    }

    // 5. Save original QR image & send
    const imagePath = path.join(tempDir, `qrImg_${randomIDTemp()}.png`);
    const base64Data = String(qrData.image).replace(/^data:image\/png;base64,/, "");
    await fs.writeFile(imagePath, Buffer.from(base64Data, "base64"));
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
      throw new Error("Có lỗi khi xử lý dữ liệu QR!");
    } finally {
      await deleteFile(imagePath).catch(() => {});
    }

    // 6. 60s timeout
    const controller = new AbortController();
    expireTimer = setTimeout(async () => {
      expired = true;
      controller.abort();
      await tryDeleteQrMessage(api, message, sentQrMsg);
      await sendMessageFailed(api, message, "Mã QR login đã hết hạn. vui lòng lấy mã mới", false, 60000);
    }, 60_000);

    // 7. waiting-scan
    let scanRes;
    for (;;) {
      scanRes = await postForm(
        ctx,
        "https://id.zalo.me/account/authen/qr/waiting-scan",
        { code: qrData.code, continue: "https://chat.zalo.me/", v: version },
        controller.signal
      );
      if (scanRes?.error_code != 8) break;
    }
    clearTimeout(expireTimer);
    expireTimer = null;

    if (!scanRes?.data) {
      throw new Error("Không kiểm tra được kết quả quét QR!");
    }

    // 8. Delete QR message & notify user to confirm
    await tryDeleteQrMessage(api, message, sentQrMsg);
    await sendMessageComplete(api, message, "Vui lòng nhấn xác nhận trên điện thoại!", false, 60000);

    // 9. waiting-confirm
    let confirmRes;
    for (;;) {
      confirmRes = await postForm(ctx, "https://id.zalo.me/account/authen/qr/waiting-confirm", {
        code: qrData.code,
        gToken: "",
        gAction: "CONFIRM_QR",
        continue: "https://chat.zalo.me/",
        v: version,
      });
      if (confirmRes?.error_code != 8) break;
    }
    if (confirmRes?.error_code == -13) {
      throw new Error("Bạn đã từ chối đăng nhập mã QR này!");
    }
    if (confirmRes?.error_code != 0) {
      throw new Error(`Đã xảy ra lỗi!\nChi Tiết: ${JSON.stringify(confirmRes)}`);
    }

    // 10. checksession
    await request(ctx, "https://id.zalo.me/account/checksession?continue=https%3A%2F%2Fchat.zalo.me%2Findex.html", {
      method: "GET",
      redirect: "manual",
    });

    // 11. Extract zpw_sek
    const cookiesAtChat = await ctx.cookie.getCookies("https://chat.zalo.me");
    const sekCookie =
      cookiesAtChat.find((c) => c.key === "zpw_sek" && c.value !== "EXPIRED") ||
      ctx.cookie.toJSON().cookies.find((c) => c.key === "zpw_sek" && c.value !== "EXPIRED");

    if (!sekCookie?.value) {
      throw new Error("Zalo không trả về cookie zpw_sek hợp lệ; vui lòng tạo QR mới và thử lại!");
    }

    const cookie = `zpw_sek=${sekCookie.value}`;
    const imei = `${crypto.randomUUID()}-${CryptoJS.MD5(ctx.userAgent).toString()}`;

    if (revealCredentials) {
      // Never send credentials to chat unless explicitly requested by caller
      void revealCredentials;
    }

    return { imei, cookie };
  } catch (error) {
    if (expired) return null;
    console.error("[QR Login]", error);
    await sendMessageFailed(
      api,
      message,
      "Không thể lấy thông tin đăng nhập bằng mã QR. Vui lòng thử lại sau!",
      true,
      1800000
    );
    return null;
  } finally {
    if (expireTimer) clearTimeout(expireTimer);
    sessionGetLogin.delete(senderId);
  }
}
