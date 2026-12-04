import { ZaloApiError } from "../index.js";
import { apiFactory } from "../utils.js";

// Zalo answers code 221 ("Vượt quá số request cho phép") or HTTP 429 when this
// account looks up profiles too often. Many features share this endpoint, so a
// limit seen by one caller pauses all of them: calls made during the pause are
// rejected anyway and only keep the limit active.
export const PROFILE_RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;

export function isZaloRateLimitError(error) {
  const code = Number(error?.code || error?.status || error?.response?.status);
  const message = String(error?.message || error).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return code === 221 || code === 429 || /vuot qua so request|too many requests|rate.?limit|status code 429/.test(message);
}

export const getFriendProfileFactory = apiFactory()((api, appContext, utils) => {
  const serviceURL = utils.makeURL(`${api.zpwServiceMap.profile[0]}/api/social/friend/getprofiles/v2`);
  let cooldownUntil = 0;
  /**
   * Lấy thông tin người dùng Zalo | Get user info
   *
   * @param userId ID người dùng Zalo hoặc mảng các ID | User ID of Zalo or array of IDs
   *
   * @throws ZaloApiError
   */
  // options.force: bỏ qua khoảng tạm dừng tự đặt (dùng cho lệnh người dùng chủ động gõ, vd. info);
  // Zalo thường hết giới hạn sớm hơn 5 phút. Vẫn bị từ chối thì khoảng tạm dừng được gia hạn như thường.
  async function getFriendProfile(userId, options = {}) {
    if (!userId) throw new ZaloApiError("Missing userId");
    if (!options.force && cooldownUntil > Date.now()) {
      const error = new ZaloApiError("Zalo đang giới hạn tra cứu hồ sơ; tạm dừng gọi API.", 221);
      error.retryAt = cooldownUntil;
      throw error;
    }

    const params = {
      phonebook_version: Math.floor(Date.now() / 1000),
      friend_pversion_map: [],
      avatar_size: 120,
      language: "vi",
      show_online_status: 1,
      imei: appContext.imei,
    };

    if (Array.isArray(userId)) {
      params.friend_pversion_map = userId.map((id) => `${id}_0`);
    } else {
      params.friend_pversion_map.push(`${userId}_0`);
    }

    const encryptedParams = utils.encodeAES(JSON.stringify(params));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt params");
    try {
      const response = await utils.request(serviceURL, {
        method: "POST",
        body: new URLSearchParams({
          params: encryptedParams,
        }),
      });
      return await utils.resolve(response);
    } catch (error) {
      if (isZaloRateLimitError(error)) {
        cooldownUntil = Math.max(cooldownUntil, Date.now() + PROFILE_RATE_LIMIT_COOLDOWN_MS);
        if (error && typeof error === "object") error.retryAt = cooldownUntil;
      }
      throw error;
    }
  }
  getFriendProfile.rateLimitedUntil = () => (cooldownUntil > Date.now() ? cooldownUntil : 0);
  return getFriendProfile;
});
