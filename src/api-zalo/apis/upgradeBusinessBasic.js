import { ZaloApiError } from "../Errors/ZaloApiError.js";
import { apiFactory } from "../utils.js";

// S12 API used by the account settings page; only called on an explicit web action.
export const upgradeBusinessBasicFactory = apiFactory()((api, appContext, utils) => {
  const serviceURL = utils.makeURL(`${api.zpwServiceMap.profile[0]}/api/social/profile/biz-register-trial-v2`, {});

  return async function upgradeBusinessBasic(options = {}) {
    const params = {
      uid: options.uid || appContext.uid,
      language: options.language || appContext.language || "vi",
    };
    const encryptedParams = utils.encodeAES(JSON.stringify(params));
    if (!encryptedParams) throw new ZaloApiError("Failed to encrypt params");

    const response = await utils.request(serviceURL, {
      method: "POST",
      body: new URLSearchParams({ params: encryptedParams }),
    });
    return utils.resolve(response);
  };
});
