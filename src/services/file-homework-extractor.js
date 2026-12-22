import path from "node:path";
import JSZip from "jszip";
import sharp from "sharp";
import { fileTypeFromBuffer } from "file-type";
import { decodeXmlEntities } from "./docx-solver.js";

const IMAGE_MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".avif": "image/avif",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

const DIRECT_GEMINI_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

const AUDIO_MIME_BY_EXT = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".flac": "audio/flac",
};

const VIDEO_MIME_BY_EXT = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
};

const TEXT_CODE_EXTS = new Set([
  ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".jsonl", ".xml", ".yaml", ".yml",
  ".ini", ".cfg", ".conf", ".env", ".log", ".tex", ".latex", ".sql", ".sh", ".bash", ".bat", ".ps1",
  ".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".java", ".c", ".h", ".cpp", ".hpp", ".cc",
  ".cs", ".go", ".rs", ".php", ".rb", ".swift", ".kt", ".kts", ".r", ".m", ".lua", ".pl", ".dart",
  ".css", ".scss", ".less", ".vue", ".svelte", ".svg",
]);

const MAX_TEXT_CHARS = 45_000;
const MAX_EMBEDDED_IMAGES = 12;

function isLikelyTextBuffer(buf) {
  if (!buf || !buf.length) return false;
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  let suspicious = 0;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b === 0) return false;
    if (b < 9 || (b > 13 && b < 32)) suspicious++;
  }
  return suspicious / sample.length < 0.05;
}

function stripHtmlToText(html) {
  return decodeXmlEntities(
    String(html || "")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, "\n")
      .replace(/<td\b[^>]*>/gi, "\t")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripRtfToText(rtf) {
  let s = String(rtf || "");
  s = s.replace(/\{\\\*(?:[^{}]|\{[^{}]*\})*\}/g, " ");
  s = s.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  s = s.replace(/\\u(-?\d+)\??/g, (_, code) => {
    const n = Number(code);
    return String.fromCodePoint(n < 0 ? n + 65536 : n);
  });
  s = s.replace(/\\(?:par|line)\b\s?/g, "\n");
  s = s.replace(/\\tab\b\s?/g, "\t");
  s = s.replace(/\\[a-zA-Z]+-?\d*\s?/g, "");
  s = s.replace(/[{}]/g, "");
  return s.replace(/\n{3,}/g, "\n\n").trim();
}

/** Extracts readable text segments from a legacy binary .doc buffer (Word 97-2003). */
export function extractLegacyDocText(buf) {
  const head = buf.subarray(0, 512).toString("utf8").trimStart();
  if (head.startsWith("{\\rtf")) return stripRtfToText(buf.toString("latin1"));
  if (/^<!doctype\s+html|^<html\b/i.test(head)) return stripHtmlToText(buf.toString("utf8"));

  // Extract UTF-16LE runs (common in Word 97-2003 WordDocument stream)
  const utf16Runs = [];
  let cur = "";
  for (let i = 0; i + 1 < buf.length; i += 2) {
    const code = buf.readUInt16LE(i);
    const isReadable =
      code === 9 ||
      code === 10 ||
      code === 13 ||
      (code >= 32 && code <= 126) ||
      (code >= 0x00c0 && code <= 0x1ef9);
    if (isReadable) {
      cur += code === 13 ? "\n" : String.fromCharCode(code);
    } else {
      if (cur.trim().length >= 8) utf16Runs.push(cur.trim());
      cur = "";
    }
  }
  if (cur.trim().length >= 8) utf16Runs.push(cur.trim());

  const joined = utf16Runs.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (joined.length >= 20) return joined;

  // Fallback: ASCII/UTF-8 runs
  const asciiMatches = buf.toString("latin1").match(/[\x20-\x7E\r\n\t]{12,}/g) || [];
  return asciiMatches
    .map((m) => m.trim())
    .filter((m) => !/^(?:Microsoft|Root Entry|WordDocument|1Table|0Table|SummaryInformation)/.test(m))
    .join("\n")
    .trim();
}

function colLettersToIndex(ref) {
  const letters = /^[A-Z]+/i.exec(String(ref || ""))?.[0]?.toUpperCase() || "";
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx > 0 ? idx - 1 : -1;
}

/** Extracts sheet tables (values + formulas) from an .xlsx/.xlsm JSZip instance. */
async function extractXlsxText(zip) {
  const sharedStrings = [];
  const ssXml = await zip.file("xl/sharedStrings.xml")?.async("string").catch(() => "");
  if (ssXml) {
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRegex.exec(ssXml)) !== null) {
      const parts = [];
      const tRegex = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
      let tm;
      while ((tm = tRegex.exec(m[1])) !== null) parts.push(decodeXmlEntities(tm[1]));
      sharedStrings.push(parts.join(""));
    }
  }

  const sheetNames = [];
  const wbXml = await zip.file("xl/workbook.xml")?.async("string").catch(() => "");
  if (wbXml) {
    const sRegex = /<sheet\b[^>]*\bname="([^"]+)"/g;
    let sm;
    while ((sm = sRegex.exec(wbXml)) !== null) sheetNames.push(decodeXmlEntities(sm[1]));
  }

  const sheetFiles = Object.keys(zip.files)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(n))
    .sort((a, b) => {
      const na = Number(/sheet(\d+)\.xml/i.exec(a)?.[1] || 0);
      const nb = Number(/sheet(\d+)\.xml/i.exec(b)?.[1] || 0);
      return na - nb;
    });

  const sections = [];
  for (let sIdx = 0; sIdx < sheetFiles.length; sIdx++) {
    const xml = await zip.file(sheetFiles[sIdx]).async("string");
    const rows = [];
    const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm;
    while ((rm = rowRegex.exec(xml)) !== null) {
      const cells = [];
      const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
      let cm;
      while ((cm = cellRegex.exec(rm[1])) !== null) {
        const attrs = cm[1];
        const body = cm[2];
        const ref = /\br="([A-Z]+\d+)"/i.exec(attrs)?.[1] || "";
        const type = /\bt="([^"]+)"/.exec(attrs)?.[1] || "";
        const colIdx = colLettersToIndex(ref);
        const fMatch = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(body);
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
        const isMatch = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(body);

        let val = "";
        if (type === "s" && vMatch) {
          val = sharedStrings[Number(vMatch[1])] ?? "";
        } else if (type === "inlineStr" && isMatch) {
          const tParts = [];
          const tr = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>/g;
          let tm;
          while ((tm = tr.exec(isMatch[1])) !== null) tParts.push(decodeXmlEntities(tm[1]));
          val = tParts.join("");
        } else if (vMatch) {
          val = decodeXmlEntities(vMatch[1]);
        }
        if (fMatch) {
          const formula = decodeXmlEntities(fMatch[1]);
          val = val ? `${val} [=${formula}]` : `=${formula}`;
        }
        if (colIdx >= 0) cells[colIdx] = val;
        else cells.push(val);
      }
      const line = cells.map((c) => (c ?? "").replace(/\s+/g, " ").trim()).join(" | ").trim();
      if (line.replace(/\|/g, "").trim()) rows.push(line);
    }
    if (rows.length) {
      const title = sheetNames[sIdx] || `Sheet ${sIdx + 1}`;
      sections.push(`=== ${title} ===\n${rows.join("\n")}`);
    }
  }
  return sections.join("\n\n").trim();
}

/** Extracts slides text, speaker notes, and embedded images from a .pptx JSZip instance. */
async function extractPptxContent(zip) {
  const slideFiles = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml/i.exec(a)?.[1] || 0);
      const nb = Number(/slide(\d+)\.xml/i.exec(b)?.[1] || 0);
      return na - nb;
    });

  const sections = [];
  for (let i = 0; i < slideFiles.length; i++) {
    const xml = await zip.file(slideFiles[i]).async("string");
    const texts = [];
    const pRegex = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g;
    let pm;
    while ((pm = pRegex.exec(xml)) !== null) {
      const lineParts = [];
      const tRegex = /<a:t(?:\s+[^>]*)?>([\s\S]*?)<\/a:t>/g;
      let tm;
      while ((tm = tRegex.exec(pm[1])) !== null) lineParts.push(decodeXmlEntities(tm[1]));
      const line = lineParts.join("").trim();
      if (line) texts.push(line);
    }
    if (texts.length) {
      sections.push(`--- Slide ${i + 1} ---\n${texts.join("\n")}`);
    }
  }

  const imageParts = [];
  const mediaFiles = Object.keys(zip.files)
    .filter((n) => /^ppt\/media\/.+\.(?:png|jpe?g|webp|gif)$/i.test(n))
    .slice(0, MAX_EMBEDDED_IMAGES);
  for (const mf of mediaFiles) {
    const ext = path.extname(mf).toLowerCase();
    const mimeType = IMAGE_MIME_BY_EXT[ext];
    if (!mimeType) continue;
    const data = await zip.file(mf).async("base64");
    imageParts.push({ inlineData: { mimeType, data } });
  }

  return { textContent: sections.join("\n\n").trim(), imageParts };
}

/** Extracts text (and images if present) from OpenDocument (.odt / .ods / .odp) JSZip instance. */
async function extractOpenDocContent(zip) {
  const xml = await zip.file("content.xml")?.async("string").catch(() => "");
  if (!xml) return { textContent: "", imageParts: [] };

  const lines = [];
  const blockRegex = /<(?:text:p|text:h|table:table-row)\b[^>]*>([\s\S]*?)<\/(?:text:p|text:h|table:table-row)>/g;
  let bm;
  while ((bm = blockRegex.exec(xml)) !== null) {
    const plain = decodeXmlEntities(bm[1].replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    if (plain) lines.push(plain);
  }

  const imageParts = [];
  const picFiles = Object.keys(zip.files)
    .filter((n) => /^Pictures\/.+\.(?:png|jpe?g|webp|gif)$/i.test(n))
    .slice(0, MAX_EMBEDDED_IMAGES);
  for (const pf of picFiles) {
    const ext = path.extname(pf).toLowerCase();
    const mimeType = IMAGE_MIME_BY_EXT[ext];
    if (!mimeType) continue;
    const data = await zip.file(pf).async("base64");
    imageParts.push({ inlineData: { mimeType, data } });
  }

  return { textContent: lines.join("\n").trim(), imageParts };
}

async function normalizeImagePart(buffer, mimeType) {
  if (DIRECT_GEMINI_IMAGE_MIMES.has(mimeType)) {
    return { inlineData: { mimeType, data: buffer.toString("base64") } };
  }
  const pngBuf = await sharp(buffer).png().toBuffer();
  return { inlineData: { mimeType: "image/png", data: pngBuf.toString("base64") } };
}

/**
 * Recognizes and extracts homework content from ANY supported file buffer.
 * Returns { kind, label, fileName, textContent, parts }.
 * For .docx files, returns { kind: "docx", label: "Word (.docx)", fileName, textContent: "", parts: [] }.
 */
export async function extractHomeworkFromBuffer(buffer, { fileName = "", contentType = "", depth = 0 } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("File trống hoặc không tải được dữ liệu.");
  }

  const ext = path.extname(String(fileName || "")).toLowerCase();
  const detected = await fileTypeFromBuffer(buffer).catch(() => null);
  const detMime = String(detected?.mime || "").toLowerCase();
  const ctMime = String(contentType || "").split(";")[0].trim().toLowerCase();
  const effectiveMime = detMime || ctMime;

  // 1. ZIP-based formats (.docx, .xlsx, .pptx, .odt, .ods, .odp, or generic .zip)
  const isZipLike =
    detMime === "application/zip" ||
    [".docx", ".xlsx", ".xlsm", ".pptx", ".odt", ".ods", ".odp", ".zip"].includes(ext) ||
    effectiveMime.includes("officedocument") ||
    effectiveMime.includes("opendocument");

  if (isZipLike) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      if (zip.file("word/document.xml")) {
        return { kind: "docx", label: "Word (.docx)", fileName: fileName || "baitap.docx", textContent: "", parts: [] };
      }
      if (zip.file("xl/workbook.xml") || ext === ".xlsx" || ext === ".xlsm") {
        const textContent = await extractXlsxText(zip);
        return {
          kind: "text",
          label: "Excel (.xlsx)",
          fileName,
          textContent: textContent.slice(0, MAX_TEXT_CHARS),
          parts: [],
        };
      }
      if (Object.keys(zip.files).some((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n)) || ext === ".pptx") {
        const { textContent, imageParts } = await extractPptxContent(zip);
        return {
          kind: imageParts.length ? "multimodal" : "text",
          label: "PowerPoint (.pptx)",
          fileName,
          textContent: textContent.slice(0, MAX_TEXT_CHARS),
          parts: imageParts,
        };
      }
      if (zip.file("content.xml") && (zip.file("mimetype") || [".odt", ".ods", ".odp"].includes(ext))) {
        const { textContent, imageParts } = await extractOpenDocContent(zip);
        return {
          kind: imageParts.length ? "multimodal" : "text",
          label: `OpenDocument (${ext || ".odt"})`,
          fileName,
          textContent: textContent.slice(0, MAX_TEXT_CHARS),
          parts: imageParts,
        };
      }
      if ((ext === ".zip" || detMime === "application/zip") && depth < 1) {
        const entries = Object.values(zip.files)
          .filter((f) => !f.dir && !f.name.startsWith("__MACOSX/") && !path.basename(f.name).startsWith("."))
          .slice(0, 8);
        const textChunks = [];
        const allParts = [];
        for (const entry of entries) {
          const entryBuf = await entry.async("nodebuffer");
          if (entryBuf.length > 10 * 1024 * 1024) continue;
          try {
            const sub = await extractHomeworkFromBuffer(entryBuf, { fileName: entry.name, depth: depth + 1 });
            if (sub.kind === "docx") {
              // For docx inside zip, extract plain text via JSZip fallback
              const subZip = await JSZip.loadAsync(entryBuf);
              const docXml = await subZip.file("word/document.xml")?.async("string").catch(() => "");
              if (docXml) {
                const plain = decodeXmlEntities(docXml.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
                textChunks.push(`=== File: ${entry.name} ===\n${plain}`);
              }
            } else {
              if (sub.textContent) textChunks.push(`=== File: ${entry.name} ===\n${sub.textContent}`);
              for (const p of sub.parts) {
                if (allParts.length < MAX_EMBEDDED_IMAGES) allParts.push(p);
              }
            }
          } catch {
            // Skip unsupported nested entry
          }
        }
        if (textChunks.length || allParts.length) {
          return {
            kind: allParts.length ? "multimodal" : "text",
            label: "Tệp nén (.zip)",
            fileName,
            textContent: textChunks.join("\n\n").slice(0, MAX_TEXT_CHARS),
            parts: allParts,
          };
        }
      }
    } catch {
      // Fall through if not a valid zip (e.g. misnamed file)
    }
  }

  // 2. PDF
  if (detMime === "application/pdf" || ext === ".pdf" || ctMime === "application/pdf") {
    return {
      kind: "pdf",
      label: "PDF",
      fileName,
      textContent: "",
      parts: [{ inlineData: { mimeType: "application/pdf", data: buffer.toString("base64") } }],
    };
  }

  // 3. Images
  const imageMime = IMAGE_MIME_BY_EXT[ext] || (effectiveMime.startsWith("image/") ? effectiveMime : "");
  if (imageMime) {
    const part = await normalizeImagePart(buffer, imageMime);
    return {
      kind: "image",
      label: "Hình ảnh",
      fileName,
      textContent: "",
      parts: [part],
    };
  }

  // 4. Audio (e.g. English listening exercises)
  const audioMime = AUDIO_MIME_BY_EXT[ext] || (effectiveMime.startsWith("audio/") ? effectiveMime : "");
  if (audioMime) {
    return {
      kind: "audio",
      label: "Âm thanh",
      fileName,
      textContent: "",
      parts: [{ inlineData: { mimeType: audioMime, data: buffer.toString("base64") } }],
    };
  }

  // 5. Video
  const videoMime = VIDEO_MIME_BY_EXT[ext] || (effectiveMime.startsWith("video/") ? effectiveMime : "");
  if (videoMime) {
    return {
      kind: "video",
      label: "Video",
      fileName,
      textContent: "",
      parts: [{ inlineData: { mimeType: videoMime, data: buffer.toString("base64") } }],
    };
  }

  // 6. Legacy .doc (Word 97-2003 OLE2 or RTF/HTML disguised as .doc)
  if (ext === ".doc" || detMime === "application/x-cfb" || effectiveMime === "application/msword") {
    const textContent = extractLegacyDocText(buffer);
    if (!textContent) {
      throw new Error("Không đọc được nội dung từ file .doc này. Hãy thử lưu sang .docx hoặc .pdf rồi gửi lại.");
    }
    return {
      kind: "text",
      label: "Word cũ (.doc)",
      fileName,
      textContent: textContent.slice(0, MAX_TEXT_CHARS),
      parts: [],
    };
  }

  // 7. RTF
  if (ext === ".rtf" || effectiveMime === "application/rtf" || buffer.subarray(0, 5).toString("latin1") === "{\\rtf") {
    return {
      kind: "text",
      label: "RTF",
      fileName,
      textContent: stripRtfToText(buffer.toString("latin1")).slice(0, MAX_TEXT_CHARS),
      parts: [],
    };
  }

  // 8. HTML
  if (ext === ".html" || ext === ".htm" || ctMime === "text/html") {
    return {
      kind: "text",
      label: "HTML",
      fileName,
      textContent: stripHtmlToText(buffer.toString("utf8")).slice(0, MAX_TEXT_CHARS),
      parts: [],
    };
  }

  // 9. Plain text / Code / Markup / CSV / LaTeX / Unknown UTF-8 text
  if (TEXT_CODE_EXTS.has(ext) || effectiveMime.startsWith("text/") || effectiveMime === "application/json" || isLikelyTextBuffer(buffer)) {
    return {
      kind: "text",
      label: ext ? `Văn bản/Mã nguồn (${ext})` : "Văn bản",
      fileName,
      textContent: buffer.toString("utf8").slice(0, MAX_TEXT_CHARS).trim(),
      parts: [],
    };
  }

  throw new Error(`Chưa hỗ trợ đọc định dạng file "${fileName || effectiveMime || "không xác định"}".`);
}
