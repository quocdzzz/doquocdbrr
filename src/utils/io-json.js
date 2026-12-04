import fs from "node:fs";
import path from "node:path";

export const tempDir = path.join(process.cwd(), "assets", "temp");
fs.mkdirSync(tempDir, { recursive: true });

const CONFIG_PATH = path.join(process.cwd(), "config.json");

export function readConfig() {
  return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
}

/** Merges `changes` into config.json (keeps every other key). */
export function updateConfig(changes) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify({ ...readConfig(), ...changes }, null, 2) + "\n");
}

// Upload tuning read by api-zalo (CHUNK_UPLOAD, TIME_OUT_UPLOAD_CHUNK); optional "settings" in config.json.
export function readSettingConfig() {
  try {
    return readConfig().settings || {};
  } catch {
    return {};
  }
}

// api-zalo calls this for every group event; the full bot wrote it to its log files.
/** Console log like the old botzalo: group events in yellow, messages in blue. */
export function logMessageToFile(_idBot, data, type = "message") {
  const color = type === "group" ? "93" : "94";
  const now = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
  console.log(`\x1b[1;${color}m\n[${now}]\x1b[0m`, `\x1b[${color}m\n${data}\x1b[0m`);
}
