import axios from "axios";
import { sharp } from "./lazy-packages.js";

const FIRST_PROBE_BYTES = 64 * 1024;
const HEADERS_TIMEOUT_MS = 15_000;

// Reads only as much of a remote image as its dimensions need, so sending an image
// by URL no longer downloads the whole file first. JPEGs with large metadata need
// more bytes, so the probe grows and ends at the complete file if necessary.
export async function readRemoteImageInfo(imageUrl) {
  const response = await axios.get(imageUrl, {
    responseType: "stream",
    timeout: HEADERS_TIMEOUT_MS,
    validateStatus: (status) => status < 500,
  });
  const stream = response.data;
  try {
    if (response.status === 409) return { conflict: true };
    if (response.status !== 200) throw new Error(`Lỗi HTTP status ${response.status}`);

    const totalSize = parseInt(response.headers["content-length"] || 0) || 0;
    // EXIF orientation 5-8 = photo stored rotated 90°: the shown width/height are swapped.
    const toInfo = (metadata) => {
      const rotated = metadata.orientation >= 5;
      return {
        width: (rotated ? metadata.height : metadata.width) || 500,
        height: (rotated ? metadata.width : metadata.height) || 500,
        totalSize,
      };
    };
    const chunks = [];
    let received = 0;
    let nextProbe = FIRST_PROBE_BYTES;
    for await (const chunk of stream) {
      chunks.push(chunk);
      received += chunk.length;
      if (received < nextProbe) continue;
      nextProbe = received * 4;
      const metadata = await sharp(Buffer.concat(chunks)).metadata().catch(() => null);
      if (metadata?.width && metadata?.height) return toInfo(metadata);
    }
    return toInfo(await sharp(Buffer.concat(chunks)).metadata());
  } finally {
    stream.destroy();
  }
}
