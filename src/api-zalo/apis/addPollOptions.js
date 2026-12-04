import { ZaloApiError } from "../Errors/ZaloApiError.js";
import { apiFactory } from "../utils.js";

export const addPollOptionsFactory = apiFactory()((api, appContext, utils) => {
  const serviceURL = utils.makeURL(`${api.zpwServiceMap.group[0]}/api/poll/option/add`);

  /**
   * Thêm lựa chọn vào poll (poll phải cho phép thêm lựa chọn).
   *
   * @param {number} pollId
   * @param {{ content: string, voted?: boolean }[]} options - lựa chọn mới; voted: bot bình chọn luôn
   * @param {number[]} [votedOptionIds] - các lựa chọn cũ bot đang chọn, giữ nguyên phiếu
   * @returns {Promise<{ options: Array }>}
   * @throws {ZaloApiError}
   */
  return async function addPollOptions(pollId, options, votedOptionIds = []) {
    if (!pollId) throw new ZaloApiError("Missing poll id");
    if (!Array.isArray(options) || !options.length) throw new ZaloApiError("Options must be a non-empty array");

    const params = {
      poll_id: pollId,
      new_options: JSON.stringify(options.map(({ content, voted = false }) => ({ voted, content }))),
      voted_option_ids: votedOptionIds,
    };
    const encryptedParams = utils.encodeAES(JSON.stringify(params));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt params");

    const response = await utils.request(utils.makeURL(serviceURL, { params: encryptedParams }), { method: "GET" });
    return utils.resolve(response);
  };
});
