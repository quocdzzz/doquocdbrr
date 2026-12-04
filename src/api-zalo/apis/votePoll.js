import { ZaloApiError } from "../Errors/ZaloApiError.js";
import { apiFactory } from "../utils.js";

export const votePollFactory = apiFactory()((api, appContext, utils) => {
  const serviceURL = utils.makeURL(`${api.zpwServiceMap.group[0]}/api/poll/vote`);

  /**
   * Bình chọn poll. Truyền mảng rỗng để bỏ phiếu.
   *
   * @param {number} pollId
   * @param {number | number[]} optionIds
   * @returns {Promise<{ options: Array }>}
   * @throws {ZaloApiError}
   */
  return async function votePoll(pollId, optionIds) {
    if (!pollId) throw new ZaloApiError("Missing poll id");

    const params = { poll_id: pollId, option_ids: [].concat(optionIds ?? []), imei: appContext.imei };
    const encryptedParams = utils.encodeAES(JSON.stringify(params));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt params");

    const response = await utils.request(utils.makeURL(serviceURL, { params: encryptedParams }), { method: "GET" });
    return utils.resolve(response);
  };
});
