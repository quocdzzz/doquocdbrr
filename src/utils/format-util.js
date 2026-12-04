import JSONbig from "json-bigint";

export function randomIDTemp() {
  return Date.now() + Math.floor(Math.random() * 90000) + 10000;
}

// Zalo sends nested JSON strings with 64-bit IDs; parse them without losing digits.
export function deepParseJSON(obj) {
  if (typeof obj === "string") {
    try {
      return deepParseJSON(JSONbig.parse(obj));
    } catch {
      return obj;
    }
  }
  if (Array.isArray(obj)) return obj.map(deepParseJSON);
  if (obj && typeof obj === "object") {
    if (obj.constructor?.name === "BigNumber") return obj.toString();
    return Object.fromEntries(Object.entries(obj).map(([key, value]) => [key, deepParseJSON(value)]));
  }
  return obj;
}

export function getContent(message) {
  const content = message?.data?.content;
  if (typeof content === "string") return content;
  for (const key of ["title", "text", "msg", "content", "caption"]) {
    if (typeof content?.[key] === "string") return content[key];
  }
  return typeof message?.data?.msg === "string" ? message.data.msg : "";
}

/** Message text with @mentions removed and whitespace collapsed. */
export function removeMention(message) {
  let content = getContent(message);
  const mentions = Array.isArray(message?.data?.mentions) ? message.data.mentions : [];
  const sorted = mentions
    .map((m) => ({ pos: Number(m?.pos), len: Number(m?.len) }))
    .filter(({ pos, len }) => Number.isInteger(pos) && pos >= 0 && Number.isInteger(len) && len > 0)
    .sort((a, b) => b.pos - a.pos);
  for (const { pos, len } of sorted) content = content.slice(0, pos) + content.slice(pos + len);
  return content.split("\n").map((line) => line.replace(/\s+/g, " ").trim()).join("\n");
}
