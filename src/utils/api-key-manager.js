import { readSettingConfig } from "./io-json.js";

// Only checkImageDirty uses this ("ZALO_AI" keys); add "apiKeys": { "ZALO_AI": [...] } to config.json settings if needed.
export function getApiKeysMedia(typeGet) {
  return readSettingConfig().apiKeys?.[typeGet] || [];
}
