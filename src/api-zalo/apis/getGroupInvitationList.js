import { ZaloApiError } from "../index.js";
import { apiFactory } from "../utils.js";

export const getGroupInvitationListFactory = apiFactory()((api, appContext, utils) => {
  const serviceURL = utils.makeURL(`${api.zpwServiceMap.group[0]}/api/group/inv-box/list`);
  /**
   * Get group list invite box | Lấy danh sách nhóm mời
   * Trả về { invitations: [{ groupInfo, inviterInfo, grCreatorInfo, expiredTs }], total, hasMore }.
   *
   * @param {{ mpage?: number, page?: number, invPerPage?: number, mcount?: number }} [payload]
   * @throws ZaloApiError
   */
  return async function getGroupInvitationList({ mpage = 1, page = 0, invPerPage = 12, mcount = 10 } = {}) {
    const params = {
      mpage,
      page,
      invPerPage,
      mcount,
      lastGroupId: null,
      avatar_size: 120,
      member_avatar_size: 120,
    };

    const encryptedParams = utils.encodeAES(JSON.stringify(params));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt message");
    // GET with params in the query, as zca-js has always called this endpoint (the old POST body did not list invites).
    const response = await utils.request(utils.makeURL(serviceURL, { params: encryptedParams }), { method: "GET" });
    return await utils.resolve(response);
  };
});
