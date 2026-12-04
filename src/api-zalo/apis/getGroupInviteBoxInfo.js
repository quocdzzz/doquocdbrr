import { ZaloApiError } from "../Errors/ZaloApiError.js";
import { apiFactory } from "../utils.js";

export const getGroupInviteBoxInfoFactory = apiFactory()((api, appContext, utils) => {
  const serviceURL = utils.makeURL(`${api.zpwServiceMap.group[0]}/api/group/inv-box/inv-info`);

  /**
   * Xem chi tiết lời mời vào nhóm: groupInfo, inviterInfo (người mời), grCreatorInfo, expiredTs.
   * groupInfo.topic.params (nếu có) là chuỗi JSON thô từ Zalo.
   *
   * @param {string} groupId
   * @param {{ mpage?: number, mcount?: number }} [page] - trang danh sách thành viên kèm theo
   * @throws {ZaloApiError}
   */
  return async function getGroupInviteBoxInfo(groupId, { mpage = 1, mcount = 10 } = {}) {
    if (!groupId) throw new ZaloApiError("Missing groupId");

    const encryptedParams = utils.encodeAES(JSON.stringify({ grId: groupId, mcount, mpage }));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt params");

    const response = await utils.request(utils.makeURL(serviceURL, { params: encryptedParams }), { method: "GET" });
    return utils.resolve(response);
  };
});
