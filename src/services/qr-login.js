// Zalo QR login (same handshake as the full bot's get-info-login.js), without any chat side effects.
import crypto from "node:crypto";
import cryptojs from "crypto-js";
import * as toughCookie from "tough-cookie";

export const QR_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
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
  Referer: "https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F",
};

async function request(ctx, url, options = {}) {
  const origin = new URL(url).origin;
  options.headers = {
    Accept: "application/json, text/plain, */*",
    "Accept-Language": "en-US,en;q=0.9",
    "content-type": "application/x-www-form-urlencoded",
    Cookie: await ctx.cookie.getCookieString(origin),
    Origin: "https://chat.zalo.me",
    Referer: "https://chat.zalo.me/",
    "User-Agent": ctx.userAgent,
    ...options.headers,
  };
  const response = await fetch(url, options);
  const setCookies = response.headers.getSetCookie?.() || [];
  if (!setCookies.length && response.headers.get("set-cookie")) setCookies.push(...response.headers.get("set-cookie").split(/,(?=\s*[\w-]+=)/));
  for (const cookie of setCookies) {
    const parsed = toughCookie.Cookie.parse(cookie);
    if (!parsed) continue;
    // Zalo sets cookies for sibling hosts (id.zalo.me -> chat.zalo.me); store them under their own domain.
    const domain = String(parsed.domain || "").replace(/^\./, "");
    const target = domain && domain !== "zalo.me" ? `https://${domain}` : origin;
    try {
      await ctx.cookie.setCookie(parsed, target);
    } catch {
      try { await ctx.cookie.setCookie(parsed, origin); } catch {}
    }
  }
  const redirect = response.headers.get("location");
  // Follow every hop by hand (redirect: "manual"), otherwise cookies set on later hops are lost.
  if (redirect) {
    return request(ctx, new URL(redirect, url).href, {
      method: "GET",
      redirect: "manual",
      signal: options.signal,
      headers: { Referer: "https://id.zalo.me/" },
    });
  }
  return response;
}

function post(ctx, url, fields, signal) {
  return request(ctx, url, { method: "POST", headers: ID_HEADERS, body: new URLSearchParams(fields), signal }).then((r) => r.json());
}

// Zalo answers error_code 8 while it is still waiting for the phone; keep polling until the signal aborts.
async function poll(ctx, url, fields, signal) {
  for (;;) {
    const data = await post(ctx, url, fields, signal);
    if (data?.error_code != 8) return data;
  }
}

/**
 * Runs the QR handshake. onQr(base64Png) is called once the QR is ready, onScanned() once the
 * phone scanned it. Resolves { imei, cookie, userAgent, name } or throws; abort `signal` to cancel.
 */
export async function loginWithQr({ onQr, onScanned, signal }) {
  const ctx = { cookie: new toughCookie.CookieJar(), userAgent: QR_USER_AGENT };
  const page = await (await request(ctx, "https://id.zalo.me/account?continue=https%3A%2F%2Fchat.zalo.me%2F", { method: "GET" })).text();
  const version = /https:\/\/stc-zlogin\.zdn\.vn\/main-([\d.]+)\.js/.exec(page)?.[1];
  if (!version) throw new Error("Không lấy được phiên bản đăng nhập Zalo.");
  const base = { continue: "https://zalo.me/pc", v: version };
  await post(ctx, "https://id.zalo.me/account/logininfo", base).catch(() => {});
  await post(ctx, "https://id.zalo.me/account/verify-client", { type: "device", ...base }).catch(() => {});
  const qr = (await post(ctx, "https://id.zalo.me/account/authen/qr/generate", base))?.data;
  if (!qr?.image || !qr.code) throw new Error("Không tạo được mã QR Zalo.");
  await onQr(qr.image.replace(/^data:image\/png;base64,/, ""));

  const wait = { code: qr.code, continue: "https://chat.zalo.me/", v: version };
  const scan = await poll(ctx, "https://id.zalo.me/account/authen/qr/waiting-scan", wait, signal);
  if (!scan?.data) throw new Error("Không kiểm tra được kết quả quét QR.");
  await onScanned?.();
  const confirm = await poll(ctx, "https://id.zalo.me/account/authen/qr/waiting-confirm",
    { ...wait, gToken: "", gAction: "CONFIRM_QR" }, signal);
  if (confirm?.error_code == -13) throw new Error("Bạn đã từ chối đăng nhập trên điện thoại.");
  if (confirm?.error_code != 0) throw new Error("Zalo không xác nhận đăng nhập, hãy thử lại.");
  const findSek = async () =>
    (await ctx.cookie.getCookies("https://chat.zalo.me")).find((c) => c.key === "zpw_sek" && c.value !== "EXPIRED")
    || ctx.cookie.toJSON().cookies.find((c) => c.key === "zpw_sek" && c.value !== "EXPIRED");
  await request(ctx, "https://id.zalo.me/account/checksession?continue=https%3A%2F%2Fchat.zalo.me%2Findex.html",
    { method: "GET", redirect: "manual" }).catch((error) => console.warn("[QR] checksession:", error.message));
  // Some accounts only get zpw_sek after visiting chat.zalo.me / userinfo, like the web client does.
  if (!(await findSek())) {
    await request(ctx, "https://chat.zalo.me/", { method: "GET", redirect: "manual" }).catch(() => {});
    await request(ctx, "https://jr.chat.zalo.me/jr/userinfo", { method: "GET", redirect: "manual" }).catch(() => {});
  }
  const sek = await findSek();
  if (!sek) {
    console.warn("[QR] Không có zpw_sek. Cookie nhận được:", ctx.cookie.toJSON().cookies.map((c) => `${c.key}@${c.domain}`).join(", "));
    throw new Error("Zalo không trả về cookie hợp lệ, hãy tạo QR mới.");
  }
  // Send every chat.zalo.me cookie (zpw_sek first), as the web client does.
  const chatCookies = (await ctx.cookie.getCookies("https://chat.zalo.me")).filter((c) => c.value && c.value !== "EXPIRED");
  const cookie = [`zpw_sek=${sek.value}`, ...chatCookies.filter((c) => c.key !== "zpw_sek").map((c) => `${c.key}=${c.value}`)].join("; ");
  return {
    imei: `${crypto.randomUUID()}-${cryptojs.MD5(ctx.userAgent).toString()}`,
    cookie,
    userAgent: ctx.userAgent,
    name: String(scan.data.display_name || ""),
  };
}
