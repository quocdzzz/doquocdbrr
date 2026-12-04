/** Keep the hosted resource path and the AAC suffix, without a timestamp. */
export function formatZCloudVoiceUrl(voiceUrl) {
  let url;
  try {
    url = new URL(voiceUrl);
  } catch {
    return voiceUrl;
  }
  if (!/^(?:f\d+-)?zfcloud\.zdn\.vn$/i.test(url.hostname)) return voiceUrl;

  const query = url.search.slice(1).split("&").filter((param) => {
    if (!param) return false;
    return decodeURIComponent(param.split("=")[0]).toLowerCase() !== "createby";
  }).join("&");
  url.search = `${query ? `${query}&` : ""}createby=NguyenPhiHoang_Bot.aac`;
  url.hash = "";
  return url.href;
}
