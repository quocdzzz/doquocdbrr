import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { createCanvas } from "canvas";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import ffprobeInstaller from "@ffprobe-installer/ffprobe";
import { askGeminiMultimodalJson, generateGeminiImage, generateGeminiMusic, generateGeminiTts } from "./gemini.js";
import { fetchJson, safeDownload, assertSafeUrl } from "./net-safe.js";
import { readConfig, tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import {
  ALL_VIDEO_SKILLS,
  buildOpenMontageDirectorContext,
  getEnabledVideoSkills,
  renderHyperframesOverlayPng,
  reviewRenderedVideo,
  writeCaptionsAssFile,
} from "./video-skills.js";

const ASPECT_PRESETS = {
  "16:9": { width: 1280, height: 720, label: "16:9 ngang" },
  "9:16": { width: 720, height: 1280, label: "9:16 dọc" },
  "1:1": { width: 720, height: 720, label: "1:1 vuông" },
};

const VALID_XFADE = new Set([
  "fade", "fadeblack", "fadewhite", "dissolve", "wipeleft", "wiperight",
  "wipeup", "wipedown", "smoothleft", "smoothright", "circleopen", "circleclose",
]);

const DIALOGUE_HINT_RE = /\b(thoại|thoai|lời bình|loi binh|thuyết minh|thuyet minh|lồng tiếng|long tieng|giọng đọc|giong doc|giọng nói|giong noi|có lời|co loi|khi nói|khi noi|đọc câu|doc cau|kể chuyện|ke chuyen)\b/i;
const GOOGLE_IMAGE_HINT_RE = /\b(ảnh google|anh google|tìm ảnh|tim anh|ảnh mạng|anh mang|google images?)\b/i;

/**
 * Parses user prompt into structured video parameters (style, composition, scenery, characters, dialogue, aspect ratio).
 * Supports both free-form Vietnamese text and key:value syntax (separated by | or newlines).
 */
export function parseVideoUserSpec(rawText) {
  const raw = String(rawText || "").trim();
  const fields = {
    style: "",
    composition: "",
    scenery: "",
    characters: "",
    motion: "",
    dialogue: "",
  };

  const fieldMap = [
    ["style", /^(?:phong\s*cách|phongcach|style)\s*[:=]\s*(.+)$/i],
    ["composition", /^(?:bố\s*cục|bocuc|khung\s*hình|khunghinh|tỷ\s*lệ|ty\s*le|tyle|layout)\s*[:=]\s*(.+)$/i],
    ["scenery", /^(?:cảnh\s*vật|canhvat|bối\s*cảnh|boicanh|khung\s*cảnh|khungcanh|scenery|setting)\s*[:=]\s*(.+)$/i],
    ["characters", /^(?:nhân\s*vật|nhanvat|chủ\s*thể|chuthe|character|characters)\s*[:=]\s*(.+)$/i],
    ["motion", /^(?:chuyển\s*động|chuyendong|hành\s*động|hanhdong|motion|action)\s*[:=]\s*(.+)$/i],
    ["dialogue", /^(?:câu\s*thoại|cauthoai|thoại|thoai|lời\s*thoại|loithoai|lời\s*bình|loibinh|nói|noi|voice|dialogue)\s*[:=]\s*(.+)$/i],
  ];

  const segments = raw.split(/\s*\|\s*|\r?\n+/).map((s) => s.trim()).filter(Boolean);
  const freeParts = [];
  for (const seg of segments) {
    let matched = false;
    for (const [key, re] of fieldMap) {
      const m = re.exec(seg);
      if (m) {
        fields[key] = m[1].trim();
        matched = true;
        break;
      }
    }
    if (!matched) freeParts.push(seg);
  }

  let aspectRatio = "16:9";
  const combined = `${fields.composition} ${raw}`;
  if (/\b(9:16|dọc|doc|tiktok|reels|shorts|portrait|vertical)\b/i.test(combined)) {
    aspectRatio = "9:16";
  } else if (/\b(1:1|vuông|vuong|square)\b/i.test(combined)) {
    aspectRatio = "1:1";
  }

  const hasExplicitDialogue = Boolean(fields.dialogue) || DIALOGUE_HINT_RE.test(raw);
  const preferWebImages = GOOGLE_IMAGE_HINT_RE.test(raw);
  const noCaptions = /\b(không phụ đề|khong phu de|no sub|no caption)\b/i.test(raw);
  const wantsCaptions = !noCaptions && (hasExplicitDialogue || /\b(phụ đề|phu de|caption|sub|hormozi)\b/i.test(raw));
  const wantsHormozi = /\b(hormozi|chữ nổi|chu noi|tiktok sub)\b/i.test(raw);
  const wantsTitleBadge = /\b(tiêu đề|tieu de|title|badge|nhãn)\b/i.test(raw);

  return {
    rawPrompt: raw,
    freeText: freeParts.join(" "),
    ...fields,
    aspectRatio,
    dimensions: ASPECT_PRESETS[aspectRatio],
    hasExplicitDialogue,
    preferWebImages,
    wantsCaptions,
    wantsHormozi,
    wantsTitleBadge,
  };
}

function normalizeUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw.replace(/\\\//g, "/").trim();
  return /^https?:\/\//i.test(cleaned) ? cleaned : "";
}

function safeParseJsonObj(val) {
  if (!val) return {};
  if (typeof val === "object") return val;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function classifyUrlMediaKind(url, fileName = "", msgType = "") {
  const hint = `${url} ${fileName}`.toLowerCase();
  if (/\.(mp3|m4a|wav|ogg|aac|flac|opus)(?:$|\?)/i.test(hint) || /voice|audio/i.test(msgType)) {
    return "audio";
  }
  if (/\.(jpe?g|png|webp|gif|bmp)(?:$|\?)/i.test(hint) || /photo|image/i.test(msgType)) {
    return "image";
  }
  return "unknown";
}

/**
 * Extracts a quoted or attached image/audio source from a Zalo message context.
 * Returns { kind: "image"|"audio"|"unknown", url, fileName } or null.
 */
export function extractVideoInputMedia(ctx) {
  const msg = ctx?.message;
  const data = msg?.data || {};
  const msgType = String(data.msgType || "");

  const candidates = [];
  const collect = (obj, fallbackType = "") => {
    if (!obj || typeof obj !== "object") return;
    const params = safeParseJsonObj(obj.params);
    const fileName = String(obj.title || obj.fileName || obj.name || params.fileName || "").trim();
    const urls = [
      obj.hdUrl, obj.normalUrl, obj.fileUrl, obj.voiceUrl, obj.m4aUrl,
      obj.href, obj.url, obj.thumb,
      params.hd, params.fileUrl, params.href, params.url,
    ];
    for (const u of urls) {
      const clean = normalizeUrl(u);
      if (clean) candidates.push({ url: clean, fileName, msgType: fallbackType || msgType });
    }
  };

  if (data.content && typeof data.content === "object") collect(data.content);
  if (Array.isArray(data.attachments) && data.attachments[0]) collect(data.attachments[0]);

  const quote = data.quote;
  if (quote) {
    const qAttach = safeParseJsonObj(quote.attach);
    const qType = String(quote.cliMsgType || quote.msgType || "");
    collect(qAttach, qType);
    const qUrlMatch = /(?:https?:\/\/)[^\s]+/i.exec(String(quote.msg || ""));
    if (qUrlMatch) {
      candidates.push({ url: normalizeUrl(qUrlMatch[0]), fileName: "", msgType: qType });
    }
  }

  if (!candidates.length) return null;
  const picked = candidates[0];
  return {
    url: picked.url,
    fileName: picked.fileName,
    kind: classifyUrlMediaKind(picked.url, picked.fileName, picked.msgType),
  };
}

function runCommand(cmd, args, { timeoutMs = 120_000, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { windowsHide: true, ...(cwd ? { cwd } : {}) });
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      reject(new Error(`${path.basename(cmd)} timeout`));
    }, timeoutMs);
    proc.stderr.on("data", (d) => { stderr += d.toString(); });
    proc.on("error", (e) => { clearTimeout(timer); reject(e); });
    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(cmd)} lỗi (${code}): ${stderr.slice(-350)}`));
    });
  });
}

export function getMediaDurationSec(filePath, fallback = 5.0) {
  return new Promise((resolve) => {
    const proc = spawn(ffprobeInstaller.path, [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      filePath,
    ], { windowsHide: true });
    let out = "";
    proc.stdout.on("data", (d) => { out += d.toString(); });
    proc.on("close", () => {
      const sec = parseFloat(out.trim());
      resolve(Number.isFinite(sec) && sec > 0 ? sec : fallback);
    });
  });
}

/**
 * Decodes audio to 8kHz mono PCM f32le via FFmpeg and detects beat peaks + section boundaries.
 */
export async function analyzeAudioBeats(audioPath, targetDurationSec, numScenes = 5) {
  const clampedTotal = Math.min(Math.max(targetDurationSec, 5), 75);
  const pcmChunks = [];

  await new Promise((resolve) => {
    const proc = spawn(ffmpegInstaller.path, [
      "-y", "-i", audioPath,
      "-t", clampedTotal.toFixed(2),
      "-vn", "-ac", "1", "-ar", "8000", "-f", "f32le", "pipe:1",
    ], { windowsHide: true });
    proc.stdout.on("data", (d) => pcmChunks.push(d));
    proc.on("close", resolve);
    proc.on("error", resolve);
  });

  const buf = Buffer.concat(pcmChunks);
  const samples = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4));
  const winSamples = 400; // 50ms at 8000Hz
  const energies = [];
  for (let i = 0; i + winSamples <= samples.length; i += winSamples) {
    let sum = 0;
    for (let j = 0; j < winSamples; j++) {
      const s = samples[i + j];
      sum += s * s;
    }
    energies.push(Math.sqrt(sum / winSamples));
  }

  const beats = [];
  if (energies.length > 6) {
    const avg = energies.reduce((a, b) => a + b, 0) / energies.length;
    const threshold = avg * 1.32;
    let lastBeatSec = -1;
    for (let i = 1; i < energies.length - 1; i++) {
      const t = i * 0.05;
      if (
        energies[i] > threshold &&
        energies[i] >= energies[i - 1] &&
        energies[i] >= energies[i + 1] &&
        t - lastBeatSec >= 0.45
      ) {
        beats.push(Number(t.toFixed(2)));
        lastBeatSec = t;
      }
    }
  }

  // Partition [0, clampedTotal] into numScenes segments snapped to nearest beat when possible
  const rawStep = clampedTotal / numScenes;
  const cuts = [0];
  for (let i = 1; i < numScenes; i++) {
    const ideal = i * rawStep;
    let best = ideal;
    let bestDist = 1.25;
    for (const b of beats) {
      const d = Math.abs(b - ideal);
      if (d < bestDist && b > cuts[cuts.length - 1] + 2.2) {
        best = b;
        bestDist = d;
      }
    }
    cuts.push(Number(best.toFixed(2)));
  }
  cuts.push(Number(clampedTotal.toFixed(2)));

  const segments = [];
  for (let i = 0; i < numScenes; i++) {
    const start = cuts[i];
    const end = cuts[i + 1];
    const duration = Math.max(2.5, Number((end - start).toFixed(2)));
    const startIdx = Math.floor(start / 0.05);
    const endIdx = Math.min(energies.length, Math.ceil(end / 0.05));
    let segEnergy = 0;
    if (endIdx > startIdx) {
      for (let k = startIdx; k < endIdx; k++) segEnergy += energies[k];
      segEnergy /= (endIdx - startIdx);
    }
    segments.push({ start, end, duration, energy: segEnergy });
  }

  const maxEnergy = Math.max(...segments.map((s) => s.energy), 0.001);
  for (const s of segments) {
    s.intensity = s.energy / maxEnergy > 0.72 ? "high" : s.energy / maxEnergy > 0.4 ? "medium" : "calm";
  }

  return { totalDuration: clampedTotal, beats, segments };
}

/**
 * Uses Gemini (with optional reference image + audio info) to plan a structured video storyboard.
 */
export async function generateAiVideoStoryboard(
  spec,
  { referenceImage = null, musicInfo = null, numScenes = 4 } = {},
) {
  const parts = [];
  if (referenceImage?.base64) {
    parts.push({ inlineData: { mimeType: referenceImage.mime || "image/jpeg", data: referenceImage.base64 } });
  }

  const refInstruction = referenceImage
    ? `The user attached a reference image. Analyze what is in the image (e.g., a person's face/appearance, a product, or a landscape) and preserve that exact subject/identity/product/scenery consistently across every scene.`
    : "";

  const musicInstruction = musicInfo
    ? `The user attached an MP3 music track (${musicInfo.totalDuration.toFixed(1)}s, ${numScenes} beat-synced scenes). Plan ${numScenes} cohesive scenes that match the rhythm and mood.`
    : "";

  const voiceRule = spec.hasExplicitDialogue
    ? `The user requested spoken dialogue/narration. Write natural Vietnamese "voiceover" lines for each scene (under 180 chars each). Set "has_voiceover": true.`
    : `IMPORTANT: The user did NOT provide dialogue or ask for spoken narration. Set "has_voiceover": false and set "voiceover": "" (empty string) for ALL scenes.`;

  const directorCtx = await buildOpenMontageDirectorContext(spec, { referenceImage, musicInfo });

  const prompt = `
You are an expert AI film director and storyboard artist powered by the full OpenMontage production studio (${directorCtx.appliedSkillCount} active skills, always enabled). Create a ${numScenes}-scene video storyboard in STRICT JSON ONLY.

OpenMontage Skill Guidelines (ALWAYS APPLY):
${directorCtx.guidanceText}

User request: "${spec.rawPrompt}"
Parsed preferences (use these if non-empty, otherwise infer naturally from user request):
- Style (Phong cách): ${spec.style || "Photorealistic cinematic live-action video look (unless user asked for anime/3D/illustration)"}
- Composition/Layout (Bố cục): ${spec.composition || spec.dimensions.label}
- Scenery/Setting (Cảnh vật): ${spec.scenery || "Infer from user request"}
- Characters/Subject (Nhân vật): ${spec.characters || "Infer from user request / reference image"}
- Motion/Action (Chuyển động): ${spec.motion || "Natural lifelike human/camera movement"}
- Dialogue/Narration (Thoại): ${spec.dialogue || (spec.hasExplicitDialogue ? "Generate matching Vietnamese narration" : "NONE")}

${refInstruction}
${musicInstruction}
${voiceRule}

Return STRICT JSON matching this schema:
{
  "title": "Short Vietnamese title",
  "style_summary": "Short Vietnamese summary of the visual style",
  "color_grade": "warm_golden | cinematic_teal_orange | cool_mist | vibrant_natural | moody_contrast",
  "subject_type": "person | product | landscape | story",
  "has_voiceover": ${spec.hasExplicitDialogue ? "true" : "false"},
  "scenes": [
    {
      "scene_id": 1,
      "image_prompt": "Detailed English image generation prompt describing subject, realistic lighting, composition (${spec.aspectRatio}), style, scenery, and action pose. No text or watermarks.",
      "search_query": "2-4 English keywords for stock/web photo search fallback",
      "motion_preset": "zoom_in | zoom_out | pan_left | pan_right | tilt_up | handheld_sway | beat_pulse",
      "motion_prompt": "English motion description for AI video / camera movement",
      "voiceover": "",
      "transition_out": "fade | dissolve | smoothleft | smoothright | wipeleft | circleopen | fadeblack"
    }
  ]
}`.trim();

  parts.push({ text: prompt });

  return askGeminiMultimodalJson(
    "You are an expert AI video director. Output strict JSON only, no markdown fences.",
    parts,
    { timeoutMs: 60_000 },
  ).then((sb) => ({
    ...sb,
    highlightedSkills: directorCtx.highlightedSkills,
  }));
}

const WIKI_USER_AGENT = "bot9-video/1.0 (https://github.com/quocdzzz/doquocdbrr)";

async function searchWebPhoto(query, index = 0) {
  const cfg = readConfig();
  const pexelsKey = String(cfg.pexels?.apiKey || "").trim();
  if (pexelsKey) {
    try {
      const data = await fetchJson(
        `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=5`,
        { headers: { authorization: pexelsKey }, timeoutMs: 10_000 },
      );
      const photos = data?.photos || [];
      const pick = photos[index % Math.max(1, photos.length)];
      const url = pick?.src?.large2x || pick?.src?.large;
      if (url) return { url, source: "Pexels" };
    } catch {}
  }

  const googleKey = String(cfg.google?.apiKey || "").trim();
  const googleCx = String(cfg.google?.cx || "").trim();
  if (googleKey && googleCx) {
    try {
      const data = await fetchJson(
        `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(googleKey)}&cx=${encodeURIComponent(googleCx)}&q=${encodeURIComponent(query)}&searchType=image&num=5`,
        { timeoutMs: 10_000 },
      );
      const items = data?.items || [];
      const url = items[index % Math.max(1, items.length)]?.link;
      if (url) return { url, source: "Google Image" };
    } catch {}
  }

  const words = String(query || "").replace(/[^\w\s-]/g, " ").trim().split(/\s+/).filter(Boolean);
  const queryVariants = [
    words.slice(0, 4).join(" "),
    words.slice(0, 2).join(" "),
  ].filter((q, idx, arr) => q && arr.indexOf(q) === idx);

  for (const q of queryVariants) {
    try {
      const ovUrl = `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=8`;
      const data = await fetchJson(ovUrl, { headers: { "user-agent": WIKI_USER_AGENT }, timeoutMs: 10_000 });
      const results = (data?.results || []).filter((r) => r?.url && /^https?:\/\//i.test(r.url));
      if (results.length) {
        const pick = results[index % results.length];
        return { url: pick.url, source: "Openverse" };
      }
    } catch {}
  }

  for (const q of queryVariants) {
    try {
      const wikiUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q)}&gsrlimit=8&prop=imageinfo&iiprop=url|mime&iiurlwidth=1280&format=json`;
      const data = await fetchJson(wikiUrl, { headers: { "user-agent": WIKI_USER_AGENT }, timeoutMs: 10_000 });
      const valid = Object.values(data?.query?.pages || [])
        .map((p) => p.imageinfo?.[0])
        .filter((ii) => ii?.thumburl && /^image\/(jpeg|png|webp)$/i.test(ii.mime || ""));
      if (valid.length) {
        const pick = valid[index % valid.length];
        return { url: pick.thumburl, source: "Wikimedia", headers: { "user-agent": WIKI_USER_AGENT } };
      }
    } catch {}
  }

  return null;
}

async function generateOpenAiImage(prompt, outPath, aspectRatio) {
  const cfg = readConfig();
  const openaiKey = String(cfg.openai?.apiKey || process.env.OPENAI_API_KEY || "").trim();
  if (!openaiKey) throw new Error("No OpenAI key");
  const baseUrl = String(cfg.openai?.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  const size = aspectRatio === "9:16" ? "1024x1792" : aspectRatio === "1:1" ? "1024x1024" : "1792x1024";
  const res = await fetch(`${baseUrl}/images/generations`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${openaiKey}` },
    body: JSON.stringify({ model: "dall-e-3", prompt, n: 1, size, response_format: "b64_json" }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`OpenAI Image HTTP ${res.status}`);
  const data = await res.json();
  const b64 = data?.data?.[0]?.b64_json;
  if (!b64) throw new Error("OpenAI Image empty");
  await fs.writeFile(outPath, Buffer.from(b64, "base64"));
  return "Ảnh AI";
}

async function generatePollinationsImage(prompt, outPath, { width, height }) {
  const cleanPrompt = String(prompt || "").replace(/\s+/g, " ").trim().slice(0, 220);
  if (!cleanPrompt) throw new Error("Empty prompt");
  const seed = Math.floor(Math.random() * 1_000_000);
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt)}?model=flux&width=${width}&height=${height}&nologo=true&seed=${seed}`;
  const res = await safeDownload(url, outPath, { maxBytes: 12 * 1024 * 1024, timeoutMs: 45_000 });
  if (!res.contentType.startsWith("image/") || res.size < 4096) {
    await fs.unlink(outPath).catch(() => {});
    throw new Error(`Pollinations invalid image (${res.contentType}, ${res.size}B)`);
  }
  return "Ảnh AI (Pollinations)";
}

async function renderFallbackCanvas(scene, outPath, { width, height }) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, "#1d2b3a");
  grad.addColorStop(1, "#0d1117");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "bold 28px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`Scene ${scene.scene_id || 1}`, width / 2, height / 2);
  await fs.writeFile(outPath, canvas.toBuffer("image/png"));
  return "Canvas Fallback";
}

async function generateSceneVisual(scene, index, outPath, { referenceImage, dimensions, aspectRatio, preferWebImages }) {
  // 1. If user explicitly asked for Google/web photos and there is no reference image
  if (preferWebImages && !referenceImage) {
    const found = await searchWebPhoto(scene.search_query || scene.image_prompt, index);
    if (found) {
      try {
        const dl = await safeDownload(found.url, outPath, { maxBytes: 15 * 1024 * 1024, headers: found.headers || {} });
        if (dl.contentType.startsWith("image/") && dl.size >= 4096) return found.source;
      } catch {}
    }
  }

  // 2. If user provided a reference image: keep Scene 0 faithful or use Gemini Image-to-Image
  if (referenceImage) {
    try {
      const refPrompt =
        `Keep the exact same person/face/product/landscape identity from the reference image. ` +
        `Place it naturally in this scene: ${scene.image_prompt}. Realistic photography, natural lighting, high detail.`;
      const img = await generateGeminiImage(refPrompt, {
        referenceImages: [{ base64: referenceImage.base64, mime: referenceImage.mime }],
        timeoutMs: 45_000,
      });
      await fs.writeFile(outPath, img.buffer);
      return "Ảnh AI theo mẫu";
    } catch {
      // Preserve the user's exact photo directly if image-to-image fails
      await fs.copyFile(referenceImage.filePath, outPath);
      return "Ảnh gốc người dùng";
    }
  }

  // 3. Gemini Text-to-Image (with 1 brief retry on transient 429/network hiccup)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const img = await generateGeminiImage(scene.image_prompt, { timeoutMs: 45_000 });
      await fs.writeFile(outPath, img.buffer);
      return "Ảnh AI";
    } catch (err) {
      if (attempt === 0 && /429|RESOURCE_EXHAUSTED|timeout|fetch/i.test(String(err?.message || ""))) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      console.warn(`[ai-video] Scene ${index + 1} Gemini Image failed:`, err?.message || err);
      break;
    }
  }

  // 4. OpenAI DALL-E (if configured)
  try {
    return await generateOpenAiImage(scene.image_prompt, outPath, aspectRatio);
  } catch {}

  // 5. Pollinations Flux (free realistic AI image — try full prompt then short search_query)
  for (const pText of [scene.image_prompt, scene.search_query].filter(Boolean)) {
    try {
      return await generatePollinationsImage(pText, outPath, dimensions);
    } catch (err) {
      console.warn(`[ai-video] Scene ${index + 1} Pollinations failed:`, err?.message || err);
    }
  }

  // 6. Web photo fallback (Pexels / Google / Openverse / Wikimedia)
  const web = await searchWebPhoto(scene.search_query || scene.image_prompt, index);
  if (web) {
    try {
      const dl = await safeDownload(web.url, outPath, { maxBytes: 15 * 1024 * 1024, headers: web.headers || {} });
      if (dl.contentType.startsWith("image/") && dl.size >= 4096) return web.source;
    } catch (err) {
      console.warn(`[ai-video] Scene ${index + 1} web photo (${web.source}) failed:`, err?.message || err);
    }
  }

  // 7. Canvas fallback (only as last-resort marker; buildAiVideo will replace with a real scene image if available)
  return renderFallbackCanvas(scene, outPath, dimensions);
}

/**
 * Optional Image-to-Video / Talking-Avatar Lip-Sync AI adapter (Fal.ai / Replicate) when configured in config.json.
 * Supports both motion models (wan-i2v, kling-video, veo2) and lip-sync models (sadtalker, live-portrait) when audioPath is present.
 * Returns engine name if succeeded, or null to fall back to FFmpeg motion.
 */
async function tryExternalVideoAi(imagePath, motionPrompt, durationSec, outMp4, { audioPath = null } = {}) {
  const cfg = readConfig();
  const provider = String(cfg.videoAi?.provider || "").toLowerCase();
  const apiKey = String(cfg.videoAi?.apiKey || "").trim();
  if (!provider || !apiKey) return null;

  const imgBuf = await fs.readFile(imagePath);
  const dataUri = `data:image/png;base64,${imgBuf.toString("base64")}`;

  if (provider === "fal") {
    const defaultModel = audioPath ? "fal-ai/sadtalker" : "fal-ai/wan-i2v";
    const model = String(cfg.videoAi?.model || defaultModel);
    const payload = {
      image_url: dataUri,
      source_image_url: dataUri,
      prompt: motionPrompt || "Natural realistic human motion, subtle head movement, blinking, lifelike video",
    };
    if (audioPath) {
      const audBuf = await fs.readFile(audioPath);
      payload.driven_audio_url = `data:audio/mpeg;base64,${audBuf.toString("base64")}`;
      payload.audio_url = payload.driven_audio_url;
    }
    const res = await fetch(`https://fal.run/${model}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Key ${apiKey}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const videoUrl = data?.video?.url || data?.output?.url;
    if (!videoUrl) return null;
    await safeDownload(videoUrl, outMp4, { maxBytes: 40 * 1024 * 1024, timeoutMs: 60_000 });
    return `Fal (${model})`;
  }

  if (provider === "replicate") {
    const version = String(cfg.videoAi?.version || "").trim();
    if (!version) return null;
    const createRes = await fetch("https://api.replicate.com/v1/predictions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        version,
        input: { image: dataUri, prompt: motionPrompt || "Realistic smooth motion" },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!createRes.ok) return null;
    let pred = await createRes.json();
    const deadline = Date.now() + 120_000;
    while (pred?.status && !["succeeded", "failed", "canceled"].includes(pred.status) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 3000));
      const poll = await fetch(`https://api.replicate.com/v1/predictions/${pred.id}`, {
        headers: { authorization: `Bearer ${apiKey}` },
      });
      if (!poll.ok) break;
      pred = await poll.json();
    }
    const videoUrl = Array.isArray(pred?.output) ? pred.output[0] : pred?.output;
    if (pred?.status === "succeeded" && typeof videoUrl === "string") {
      await assertSafeUrl(videoUrl);
      await safeDownload(videoUrl, outMp4, { maxBytes: 40 * 1024 * 1024, timeoutMs: 60_000 });
      return "Replicate Video AI";
    }
  }

  return null;
}

/**
 * High-quality Vietnamese voiceover synthesis:
 * OpenAI TTS -> ElevenLabs -> Gemini TTS -> Google Translate TTS.
 */
async function synthesizeHighQualityVoice(text, outMp3) {
  const clean = String(text || "").replace(/\[[^\]]+\]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return null;

  const cfg = readConfig();
  const openaiKey = String(cfg.openai?.apiKey || process.env.OPENAI_API_KEY || "").trim();
  if (openaiKey) {
    try {
      const baseUrl = String(cfg.openai?.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
      const res = await fetch(`${baseUrl}/audio/speech`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({ model: "tts-1-hd", voice: "nova", input: clean.slice(0, 1000) }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        await fs.writeFile(outMp3, Buffer.from(await res.arrayBuffer()));
        return "Giọng AI";
      }
    } catch {}
  }

  const elevenKey = String(cfg.elevenlabs?.apiKey || "").trim();
  if (elevenKey) {
    try {
      const voiceId = String(cfg.elevenlabs?.voiceId || "21m00Tcm4TlvDq8ikWAM");
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
        method: "POST",
        headers: { "content-type": "application/json", "xi-api-key": elevenKey },
        body: JSON.stringify({ text: clean.slice(0, 1000), model_id: "eleven_multilingual_v2" }),
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) {
        await fs.writeFile(outMp3, Buffer.from(await res.arrayBuffer()));
        return "Giọng AI";
      }
    } catch {}
  }

  try {
    const gemAudio = await generateGeminiTts(clean.slice(0, 800), { voiceName: "Aoede", timeoutMs: 30_000 });
    const rawPath = `${outMp3}.raw`;
    await fs.writeFile(rawPath, gemAudio.buffer);
    const isPcm = /L16|pcm/i.test(gemAudio.mime);
    const args = isPcm
      ? ["-y", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", rawPath, "-c:a", "libmp3lame", "-b:a", "128k", outMp3]
      : ["-y", "-i", rawPath, "-c:a", "libmp3lame", "-b:a", "128k", outMp3];
    await runCommand(ffmpegInstaller.path, args, { timeoutMs: 30_000 });
    await fs.rm(rawPath, { force: true }).catch(() => {});
    return "Giọng AI";
  } catch {}

  const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=vi&client=tw-ob&q=${encodeURIComponent(clean.slice(0, 195))}`;
  await safeDownload(ttsUrl, outMp3, { maxBytes: 5 * 1024 * 1024 });
  return "Giọng đọc tự nhiên";
}

const COLOR_GRADE_FILTERS = {
  warm_golden: "eq=contrast=1.05:saturation=1.12:brightness=0.01,colorbalance=rs=0.05:gs=0.02:bs=-0.04:rh=0.06:gh=0.02:bh=-0.05",
  cinematic_teal_orange: "eq=contrast=1.07:saturation=1.08,colorbalance=rs=-0.03:gs=0.01:bs=0.04:rh=0.05:gh=0.01:bh=-0.04",
  cool_mist: "eq=contrast=1.04:saturation=0.95,colorbalance=rs=-0.04:gs=0.01:bs=0.05:rh=-0.02:gh=0.01:bh=0.04",
  vibrant_natural: "eq=contrast=1.04:saturation=1.10",
  moody_contrast: "eq=contrast=1.10:saturation=0.92:brightness=-0.02",
};

function buildMotionFilter(preset, durationSec, { width, height }, index, intensity = "medium", useRemotionEasing = true, colorGrade = "vibrant_natural") {
  const fps = 30;
  const frames = Math.max(45, Math.round(durationSec * fps));
  const upW = width * 2;
  const upH = height * 2;

  // Remotion-style sinusoidal ease-in-out progress: 0.5*(1-cos(PI*on/frames))
  const ease = useRemotionEasing ? `0.5*(1-cos(PI*on/${frames}))` : `on/${frames}`;

  let zExpr = useRemotionEasing ? `1.00+0.14*(${ease})` : "min(zoom+0.0011,1.14)";
  let xExpr = "iw/2-(iw/zoom/2)";
  let yExpr = "ih/2-(ih/zoom/2)";

  const mode = preset || (index % 2 === 0 ? "zoom_in" : "zoom_out");
  if (mode === "zoom_out") {
    zExpr = useRemotionEasing ? `1.14-0.13*(${ease})` : "if(lte(on,1),1.15,max(1.001,zoom-0.0011))";
  } else if (mode === "pan_left") {
    zExpr = "1.12";
    xExpr = `(iw-iw/zoom)*(1-(${ease}))`;
  } else if (mode === "pan_right") {
    zExpr = "1.12";
    xExpr = `(iw-iw/zoom)*(${ease})`;
  } else if (mode === "tilt_up") {
    zExpr = "1.12";
    yExpr = `(ih-ih/zoom)*(1-(${ease}))`;
  } else if (mode === "handheld_sway") {
    zExpr = "1.10+0.02*sin(on*0.08)";
    xExpr = "iw/2-(iw/zoom/2)+18*sin(on*0.06)";
    yExpr = "ih/2-(ih/zoom/2)+10*cos(on*0.05)";
  } else if (mode === "beat_pulse" || intensity === "high") {
    zExpr = "1.06+0.04*abs(sin(on*0.21))";
    xExpr = "iw/2-(iw/zoom/2)+12*sin(on*0.1)";
  }

  const gradeFilter = COLOR_GRADE_FILTERS[colorGrade] || COLOR_GRADE_FILTERS.vibrant_natural;

  return [
    `scale=${upW}:${upH}:force_original_aspect_ratio=increase`,
    `crop=${upW}:${upH}`,
    `zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':d=${frames}:s=${width}x${height}:fps=${fps}`,
    gradeFilter,
    `format=yuv420p`,
  ].join(",");
}

async function renderSceneVideoClip(imagePath, motionPreset, motionPrompt, durationSec, outMp4, options) {
  const { dimensions, index, intensity, useRemotionEasing = true, audioPath = null, colorGrade = "vibrant_natural" } = options;
  const extEngine = await tryExternalVideoAi(imagePath, motionPrompt, durationSec, outMp4, { audioPath }).catch(() => null);
  if (extEngine) {
    // Normalize external AI clip to target resolution & fps
    const normPath = `${outMp4}.norm.mp4`;
    await runCommand(ffmpegInstaller.path, [
      "-y", "-i", outMp4, "-t", durationSec.toFixed(2),
      "-vf", `scale=${dimensions.width}:${dimensions.height}:force_original_aspect_ratio=increase,crop=${dimensions.width}:${dimensions.height},fps=30,format=yuv420p`,
      "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "23", normPath,
    ]);
    await fs.rename(normPath, outMp4);
    return extEngine;
  }

  const vf = buildMotionFilter(motionPreset, durationSec, dimensions, index, intensity, useRemotionEasing, colorGrade);
  await runCommand(ffmpegInstaller.path, [
    "-y", "-loop", "1", "-i", imagePath,
    "-vf", vf,
    "-t", durationSec.toFixed(2),
    "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-pix_fmt", "yuv420p",
    outMp4,
  ]);
  return "FFmpeg 30fps Motion";
}

async function stitchClipsWithXfade(clipPaths, clipDurations, transitions, outVideoOnlyMp4) {
  if (clipPaths.length === 1) {
    await fs.copyFile(clipPaths[0], outVideoOnlyMp4);
    return;
  }

  // Compatible with all FFmpeg versions (including 4.1 bundled in @ffmpeg-installer/ffmpeg where xfade is absent):
  // Apply smooth fade-in / fade-out transitions on each clip and concatenate cleanly.
  const fadeDur = 0.35;
  const inputs = clipPaths.flatMap((p) => ["-i", p]);
  const filters = [];
  const concatLabels = [];

  for (let i = 0; i < clipPaths.length; i++) {
    const dur = Math.max(1.0, Number(clipDurations[i] || 4.5));
    const tr = String(transitions[i] || "fade").toLowerCase();
    const fadeColor = tr === "fadewhite" ? ":c=white" : "";
    const parts = ["setpts=PTS-STARTPTS"];
    if (i > 0) parts.push(`fade=t=in:st=0:d=${fadeDur}${fadeColor}`);
    if (i < clipPaths.length - 1) {
      const outStart = Math.max(0.1, dur - fadeDur).toFixed(2);
      parts.push(`fade=t=out:st=${outStart}:d=${fadeDur}${fadeColor}`);
    }
    filters.push(`[${i}:v]${parts.join(",")}[v${i}]`);
    concatLabels.push(`[v${i}]`);
  }

  filters.push(`${concatLabels.join("")}concat=n=${clipPaths.length}:v=1:a=0[vout]`);

  await runCommand(ffmpegInstaller.path, [
    "-y",
    ...inputs,
    "-filter_complex", filters.join(";"),
    "-map", "[vout]",
    "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-pix_fmt", "yuv420p",
    outVideoOnlyMp4,
  ]);
}

async function muxAudioTracks(
  videoOnlyMp4,
  { musicPath = null, voiceTracks = [], totalDurationSec, useAgenticAudio = true },
  outFinalMp4,
) {
  const hasMusic = Boolean(musicPath);
  const validVoices = voiceTracks.filter((v) => v?.mp3Path);

  if (!hasMusic && !validVoices.length) {
    await fs.copyFile(videoOnlyMp4, outFinalMp4);
    return;
  }

  const args = ["-y", "-i", videoOnlyMp4];
  const filterParts = [];
  let idx = 1;
  let musicLabel = "";
  const voiceLabels = [];

  if (hasMusic) {
    args.push("-i", musicPath);
    const musicVol = validVoices.length ? "0.52" : "0.95";
    filterParts.push(`[${idx}:a]atrim=0:${totalDurationSec.toFixed(2)},asetpts=PTS-STARTPTS,volume=${musicVol}[m0]`);
    musicLabel = "[m0]";
    idx++;
  }

  for (let i = 0; i < validVoices.length; i++) {
    const v = validVoices[i];
    args.push("-i", v.mp3Path);
    const delayMs = Math.max(0, Math.round(v.startSec * 1000));
    filterParts.push(`[${idx}:a]adelay=${delayMs}|${delayMs},volume=1.15[va${i}]`);
    voiceLabels.push(`[va${i}]`);
    idx++;
  }

  const normSuffix = useAgenticAudio ? ",loudnorm=I=-14:TP=-1.5:LRA=11" : "";

  if (musicLabel && voiceLabels.length) {
    const voiceBus = voiceLabels.length === 1
      ? voiceLabels[0]
      : (filterParts.push(`${voiceLabels.join("")}amix=inputs=${voiceLabels.length}:duration=longest:normalize=0[vbus]`), "[vbus]");
    if (useAgenticAudio) {
      // Agentic-video-editor skill: sidechain ducking + -14 LUFS loudness normalization
      filterParts.push(`${voiceBus}asplit=2[vsc][vmix]`);
      filterParts.push(`${musicLabel}[vsc]sidechaincompress=threshold=0.03:ratio=5:attack=80:release=400[mduck]`);
      filterParts.push(`[mduck][vmix]amix=inputs=2:duration=longest:normalize=0,apad=whole_dur=${totalDurationSec.toFixed(2)}${normSuffix}[aout]`);
    } else {
      filterParts.push(`${musicLabel}${voiceBus}amix=inputs=2:duration=longest:normalize=0,apad=whole_dur=${totalDurationSec.toFixed(2)}[aout]`);
    }
  } else if (musicLabel) {
    const lbl = musicLabel.slice(1, -1);
    filterParts.push(`[${lbl}]apad=whole_dur=${totalDurationSec.toFixed(2)}${normSuffix}[aout]`);
  } else if (voiceLabels.length === 1) {
    const lbl = voiceLabels[0].slice(1, -1);
    filterParts.push(`[${lbl}]apad=whole_dur=${totalDurationSec.toFixed(2)}${normSuffix}[aout]`);
  } else {
    filterParts.push(`${voiceLabels.join("")}amix=inputs=${voiceLabels.length}:duration=longest:normalize=0,apad=whole_dur=${totalDurationSec.toFixed(2)}${normSuffix}[aout]`);
  }

  args.push(
    "-filter_complex", filterParts.join(";"),
    "-map", "0:v",
    "-map", "[aout]",
    "-c:v", "copy",
    "-c:a", "aac", "-b:a", "128k",
    "-t", totalDurationSec.toFixed(2),
    outFinalMp4,
  );

  await runCommand(ffmpegInstaller.path, args);
}

/**
 * Main AI Video builder: supports text-to-video, image-to-video (face/product/landscape),
 * and beat-synced music-to-video (MP3 + optional narration).
 */
export async function buildAiVideo(
  rawPrompt,
  { referenceImage = null, musicAudio = null, threadId = "default", onStatus } = {},
) {
  const jobDir = path.join(tempDir, `aiv_${randomIDTemp()}`);
  await fs.mkdir(jobDir, { recursive: true });

  const enabledSkills = await getEnabledVideoSkills(threadId);
  const useRemotion = enabledSkills.has("remotion") || enabledSkills.has("core/remotion");
  const useEditingSkill = enabledSkills.has("video-editing-skill") || enabledSkills.has("creative/video-editing");
  const useHyperframes = enabledSkills.has("hyperframes") || enabledSkills.has("core/hyperframes");
  const useAgenticEditor = enabledSkills.has("agentic-video-editor") || enabledSkills.has("meta/reviewer");

  const spec = parseVideoUserSpec(rawPrompt);

  let musicInfo = null;
  let numScenes = 4;
  if (musicAudio?.filePath) {
    onStatus?.("🎵 [1/4] Đang phân tích nhịp điệu & tiết tấu file nhạc MP3...");
    const rawDur = await getMediaDurationSec(musicAudio.filePath, 20);
    musicInfo = await analyzeAudioBeats(musicAudio.filePath, rawDur, Math.min(8, Math.max(4, Math.round(rawDur / 7))));
    numScenes = musicInfo.segments.length;
  } else {
    onStatus?.("🎬 [1/4] Đang phân tích phong cách, bố cục, cảnh vật & nhân vật...");
  }

  const storyboard = await generateAiVideoStoryboard(spec, { referenceImage, musicInfo, numScenes });
  const scenes = Array.isArray(storyboard?.scenes) ? storyboard.scenes : [];
  if (!scenes.length) throw new Error("Gemini không trả về danh sách phân cảnh hợp lệ.");

  // Enforce "no dialogue written -> no voiceover"
  const allowVoice = Boolean(spec.hasExplicitDialogue || storyboard.has_voiceover) && spec.hasExplicitDialogue;

  onStatus?.(
    `🖼️ [2/4] Đang tạo ${scenes.length} cảnh hình ảnh${allowVoice ? " & giọng đọc AI" : ""}...`,
  );

  const usedImageEngines = new Set();
  const usedVoiceEngines = new Set();

  // Run scene image generation sequentially with a short delay to avoid Gemini 429 burst failures
  const prepared = [];
  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i];
    const imgPath = path.join(jobDir, `scene_${i}.png`);
    const mp3Path = path.join(jobDir, `voice_${i}.mp3`);

    if (i > 0) await new Promise((r) => setTimeout(r, 600));

    const imgPromise = generateSceneVisual(sc, i, imgPath, {
      referenceImage,
      dimensions: spec.dimensions,
      aspectRatio: spec.aspectRatio,
      preferWebImages: spec.preferWebImages,
    });

    const voiceText = allowVoice ? String(sc.voiceover || "").trim() : "";
    const voicePromise = voiceText
      ? synthesizeHighQualityVoice(voiceText, mp3Path).catch(() => null)
      : Promise.resolve(null);

    const [imgEngine, voiceEngine] = await Promise.all([imgPromise, voicePromise]);
    if (imgEngine !== "Canvas Fallback") usedImageEngines.add(imgEngine);
    if (voiceEngine) usedVoiceEngines.add(voiceEngine);

    let clipDur = musicInfo?.segments?.[i]?.duration || 4.5;
    if (!musicInfo && voiceEngine) {
      const vDur = await getMediaDurationSec(mp3Path, 4.0);
      clipDur = Math.max(4.0, vDur + 0.6);
    }

    prepared.push({
      scene: sc,
      index: i,
      imgPath,
      imgEngine,
      mp3Path: voiceEngine ? mp3Path : null,
      clipDur,
      intensity: musicInfo?.segments?.[i]?.intensity || "medium",
    });
  }

  // Never ship blank "Scene 2 / Scene 3" placeholder frames if at least one real visual succeeded
  const realPrepared = prepared.filter((p) => p.imgEngine !== "Canvas Fallback");
  if (!realPrepared.length) {
    throw new Error("Không tạo được ảnh cho bất kỳ phân cảnh nào (Gemini/Pollinations/Web đều lỗi). Vui lòng thử lại sau ít phút.");
  }
  for (const item of prepared) {
    if (item.imgEngine === "Canvas Fallback") {
      const donor = realPrepared[item.index % realPrepared.length];
      await fs.copyFile(donor.imgPath, item.imgPath);
      item.imgEngine = `${donor.imgEngine} (tái sử dụng)`;
    }
  }

  onStatus?.(`🎞️ [3/4] Đang dựng chuyển động ${scenes.length} phân cảnh (${spec.dimensions.label})...`);
  const usedMotionEngines = new Set();
  const clipPaths = [];
  const clipDurations = [];
  const transitions = [];

  for (const item of prepared) {
    const clipPath = path.join(jobDir, `clip_${item.index}.mp4`);
    const motionEngine = await renderSceneVideoClip(
      item.imgPath,
      item.scene.motion_preset,
      item.scene.motion_prompt,
      item.clipDur,
      clipPath,
      {
        dimensions: spec.dimensions,
        index: item.index,
        intensity: item.intensity,
        useRemotionEasing: useRemotion,
        audioPath: item.mp3Path,
        colorGrade: storyboard?.color_grade || "vibrant_natural",
      },
    );
    usedMotionEngines.add(motionEngine);
    clipPaths.push(clipPath);
    clipDurations.push(item.clipDur);
    transitions.push(item.scene.transition_out || "fade");
  }

  onStatus?.("✨ [4/4] Đang ghép chuyển cảnh mượt, đồ họa & đồng bộ âm thanh...");
  const stitchedMp4 = path.join(jobDir, "video_stitched.mp4");
  await stitchClipsWithXfade(clipPaths, clipDurations, transitions, stitchedMp4);

  const totalVideoDur = await getMediaDurationSec(stitchedMp4, clipDurations.reduce((a, b) => a + b, 0));
  const voiceTracks = [];
  const captionSegments = [];
  let cursor = 0;
  for (let i = 0; i < prepared.length; i++) {
    const dur = prepared[i].clipDur;
    if (prepared[i].mp3Path) {
      voiceTracks.push({ mp3Path: prepared[i].mp3Path, startSec: cursor });
    }
    if (useEditingSkill && spec.wantsCaptions && prepared[i].scene?.voiceover) {
      captionSegments.push({
        startSec: cursor,
        endSec: cursor + Math.max(1.5, dur - 0.3),
        text: prepared[i].scene.voiceover,
      });
    }
    cursor += dur;
  }

  // Apply HyperFrames graphic overlay + video-editing-skill ASS captions if needed
  let videoOnlyMp4 = stitchedMp4;
  const hasCaptions = useEditingSkill && captionSegments.length > 0 && (await writeCaptionsAssFile(
    captionSegments,
    path.join(jobDir, "captions.ass"),
    { ...spec.dimensions, hormozi: spec.wantsHormozi },
  ));
  const useOverlay = useHyperframes && (spec.wantsTitleBadge || Boolean(musicAudio));

  if (hasCaptions || useOverlay) {
    const polishedMp4 = path.join(jobDir, "video_polished.mp4");
    const inputs = ["-y", "-i", path.basename(stitchedMp4)];
    const vfParts = [];
    if (useOverlay) {
      const overlayPng = path.join(jobDir, "overlay.png");
      await renderHyperframesOverlayPng(storyboard?.title || "", overlayPng, {
        ...spec.dimensions,
        showTitle: spec.wantsTitleBadge,
      });
      inputs.push("-i", "overlay.png");
      vfParts.push(`[0:v][1:v]overlay=0:0${hasCaptions ? "[ov]" : "[vout]"}`);
      if (hasCaptions) vfParts.push(`[ov]ass=captions.ass[vout]`);
    } else if (hasCaptions) {
      vfParts.push(`[0:v]ass=captions.ass[vout]`);
    }
    await runCommand(
      ffmpegInstaller.path,
      [
        ...inputs,
        "-filter_complex", vfParts.join(";"),
        "-map", "[vout]",
        "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-pix_fmt", "yuv420p",
        path.basename(polishedMp4),
      ],
      { cwd: jobDir },
    );
    videoOnlyMp4 = polishedMp4;
  }

  // Best-effort instrumental BGM via Gemini Lyria if user did not attach an MP3
  let effectiveMusicPath = musicAudio?.filePath || null;
  if (!effectiveMusicPath) {
    try {
      const bgmPrompt = `Instrumental background music matching this video mood: ${storyboard?.style_summary || spec.rawPrompt}. Smooth cinematic, no vocals.`;
      const bgm = await generateGeminiMusic(bgmPrompt, { timeoutMs: 25_000 });
      if (bgm?.buffer?.length > 1024) {
        const ext = /wav/i.test(bgm.mime) ? "wav" : "mp3";
        const bgmPath = path.join(jobDir, `auto_bgm.${ext}`);
        await fs.writeFile(bgmPath, bgm.buffer);
        effectiveMusicPath = bgmPath;
      }
    } catch {}
  }

  const finalMp4 = path.join(jobDir, "final_ai_video.mp4");
  await muxAudioTracks(
    videoOnlyMp4,
    { musicPath: effectiveMusicPath, voiceTracks, totalDurationSec: totalVideoDur, useAgenticAudio: useAgenticEditor },
    finalMp4,
  );

  const qcReport = useAgenticEditor
    ? await reviewRenderedVideo(finalMp4, { expectAudio: Boolean(effectiveMusicPath || voiceTracks.length) })
    : { ok: true };
  if (!qcReport.ok) {
    throw new Error(`Kiểm tra chất lượng video (agentic-video-editor QC) thất bại: ${qcReport.reason}`);
  }

  const stat = await fs.stat(finalMp4);
  return {
    jobDir,
    finalMp4,
    finalSizeMB: stat.size / (1024 * 1024),
    clipPaths,
    clipDurations,
    storyboard,
    spec,
    qcReport,
    activeSkills: Array.from(enabledSkills),
    highlightedSkills: storyboard?.highlightedSkills || [],
    totalSkillsCount: ALL_VIDEO_SKILLS.length,
    usedImageEngines: Array.from(usedImageEngines),
    usedVoiceEngines: Array.from(usedVoiceEngines),
    usedMotionEngines: Array.from(usedMotionEngines),
  };
}
