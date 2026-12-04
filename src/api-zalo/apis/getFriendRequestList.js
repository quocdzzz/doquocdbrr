import { ZaloApiError } from "../index.js";
import { apiFactory } from "../utils.js";

export const getFriendRequestListFactory = apiFactory()((api, appContext, utils) => {
  /**
   * Lấy danh sách lời mời kết bạn đang chờ | Get pending friend requests
   *
   * @throws {ZaloApiError}
   */
  return async function getFriendRequestList() {
    let baseServiceURL = api.zpwServiceMap.friend[0];
    if (baseServiceURL.startsWith("https//")) {
      baseServiceURL = baseServiceURL.replace("https//", "https://");
    }

    const url = new URL(`${baseServiceURL}/api/friend/recommendsv2/list`);
    url.searchParams.set("zpw_ver", String(appContext.options.apiVersion || 667));
    url.searchParams.set("zpw_type", String(appContext.options.typeLogin || 30));

    const params = { imei: appContext.imei };
    const encryptedParams = utils.encodeAES(JSON.stringify(params));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt params");

    url.searchParams.set("params", encryptedParams);
    const response = await utils.request(url.toString(), { method: "GET" });
    const result = await utils.resolve(response, (res) => res);

    if (result?.data) {
      const recommItems = Array.isArray(result.data.recommItems)
        ? result.data.recommItems
        : Array.isArray(result.data)
          ? result.data
          : Array.isArray(result.data.list)
            ? result.data.list
            : null;

      if (recommItems?.length) {
        const friendRequests = [];
        for (const item of recommItems) {
          const info = item.dataInfo || item;
          if ((info.recommType || item.recommType) !== 2) continue;
          friendRequests.push({
            userId: info.userId || info.uid,
            uid: info.userId || info.uid,
            displayName: info.displayName || info.zaloName || "Người dùng",
            zaloName: info.zaloName || info.displayName || "Người dùng",
            avatar: info.avatar,
            recommTime: info.recommTime,
            recommInfo: {
              message: info.recommInfo?.message || item.recommInfo?.message || "Xin chào!",
              source: info.recommInfo?.source || item.recommInfo?.source,
            },
          });
        }
        return { ...result, data: friendRequests };
      }
    }

    return { ...result, data: [] };
  };
});
