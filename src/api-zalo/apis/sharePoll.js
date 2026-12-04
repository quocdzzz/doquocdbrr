import { ZaloApiError } from "../Errors/ZaloApiError.js";
import { apiFactory } from "../utils.js";

export const sharePollFactory = apiFactory()((api, appContext, utils) => {
  const serviceURL = utils.makeURL(`${api.zpwServiceMap.group[0]}/api/poll/share`);

  /**
   * Chia sẻ lại poll vào nhóm (đẩy poll lên cuối cuộc trò chuyện).
   *
   * @param {number} pollId
   * @throws {ZaloApiError}
   */
  return async function sharePoll(pollId) {
    if (!pollId) throw new ZaloApiError("Missing poll id");

    const encryptedParams = utils.encodeAES(JSON.stringify({ poll_id: pollId, imei: appContext.imei }));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt params");

    const response = await utils.request(serviceURL, {
      method: "POST",
      body: new URLSearchParams({ params: encryptedParams }),
    });
    return utils.resolve(response);
  };
});
