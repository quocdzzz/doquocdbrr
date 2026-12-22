import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { askGeminiJson, geminiKey } from "./gemini.js";
import { readConfig, tempDir, updateConfig } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { deleteFile } from "../utils/util.js";

const execFileAsync = promisify(execFile);

const DEFAULT_BASE_URL = "https://api.sunoapi.org";
const DEFAULT_MODEL = "V4";
const DEFAULT_CALLBACK_URL = "https://example.com/suno-callback";
const VOICE_PROFILES_FILE = path.resolve("data", "music-voice-profiles.json");
export const VOICE_SAMPLE_TEXT = "xin chào, tôi là bot của Đỗ Quốc";

export const VOICE_CATALOG = [
  // Batch 1
  { id: "Charon", label: "Đây là giọng trầm", desc: "Nam trầm ấm, sâu lắng", gender: "male" },
  { id: "Aoede", label: "Đây là giọng nữ nhẹ nhàng", desc: "Nữ êm ái, truyền cảm", gender: "female" },
  { id: "Fenrir", label: "Đây là giọng mạnh mẽ", desc: "Nam nội lực, dứt khoát", gender: "male" },
  { id: "Puck", label: "Đây là giọng trẻ trung", desc: "Tươi vui, sôi nổi", gender: "male" },
  // Batch 2
  { id: "Kore", label: "Đây là giọng nữ thanh lịch", desc: "Nữ trong trẻo, rõ nét", gender: "female" },
  { id: "Orus", label: "Đây là giọng trầm sâu", desc: "Nam chững chạc, uy lực", gender: "male" },
  { id: "Leda", label: "Đây là giọng dịu dàng", desc: "Nữ ngọt ngào, mềm mại", gender: "female" },
  { id: "Zephyr", label: "Đây là giọng tươi sáng", desc: "Nhẹ nhàng, tự nhiên", gender: "female" },
  // Batch 3
  { id: "Enceladus", label: "Đây là giọng thì thầm", desc: "Sâu lắng, chill đêm khuya", gender: "male" },
  { id: "Alnilam", label: "Đây là giọng hào sảng", desc: "Nam vang, phù hợp nhạc sôi động", gender: "male" },
  { id: "Callirrhoe", label: "Đây là giọng êm ái", desc: "Nữ thư giãn, ballad", gender: "female" },
  { id: "Umbriel", label: "Đây là giọng kể chuyện", desc: "Điềm đạm, tự sự", gender: "male" },
  // Batch 4
  { id: "Gacrux", label: "Đây là giọng trưởng thành", desc: "Ấm áp, chững chạc", gender: "female" },
  { id: "Despina", label: "Đây là giọng mượt mà", desc: "Bay bổng, luyến láy", gender: "female" },
  { id: "Schedar", label: "Đây là giọng rõ ràng", desc: "Đều đặn, cân bằng", gender: "male" },
  { id: "Sulafat", label: "Đây là giọng gần gũi", desc: "Ấm áp, thân thiện", gender: "female" },
];

export const VOICE_BATCH_SIZE = 4;

/**
 * Returns a batch of 4 voices for the given 0-based page (wraps around).
 */
export function getVoiceBatch(page = 0, batchSize = VOICE_BATCH_SIZE) {
  const totalPages = Math.max(1, Math.ceil(VOICE_CATALOG.length / batchSize));
  const normalizedPage = ((Number(page) || 0) % totalPages + totalPages) % totalPages;
  const start = normalizedPage * batchSize;
  return {
    page: normalizedPage,
    totalPages,
    voices: VOICE_CATALOG.slice(start, start + batchSize),
  };
}

export function findVoiceByIdOrIndex(query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return null;
  return VOICE_CATALOG.find(
    (v) => v.id.toLowerCase() === q || v.label.toLowerCase().includes(q),
  ) || null;
}

export async function getUserVoiceProfile(uid) {
  const key = String(uid || "default");
  try {
    const raw = await fs.readFile(VOICE_PROFILES_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed[key]) {
      return parsed[key];
    }
  } catch {
    // ignore missing file
  }
  return {
    mode: "prebuilt",
    voiceName: "Aoede",
    label: "Giọng nữ nhẹ nhàng (Aoede)",
    stylePrompt: "",
  };
}

export async function saveUserVoiceProfile(uid, profile) {
  const key = String(uid || "default");
  let store = {};
  try {
    const raw = await fs.readFile(VOICE_PROFILES_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") store = parsed;
  } catch {
    store = {};
  }
  store[key] = {
    ...profile,
    updatedAt: Date.now(),
  };
  await fs.mkdir(path.dirname(VOICE_PROFILES_FILE), { recursive: true });
  await fs.writeFile(VOICE_PROFILES_FILE, JSON.stringify(store, null, 2) + "\n", "utf8");
  return store[key];
}

export function inferVoiceNameFromDesc(desc) {
  const s = String(desc || "").toLowerCase();
  if (/trầm|nam|đàn ông|bố|anh|chàng|sâu|bass|baritone/i.test(s)) {
    if (/mạnh|dứt khoát|nội lực|hào sảng/i.test(s)) return "Fenrir";
    if (/trẻ|vui|sôi nổi|nhí nhảnh/i.test(s)) return "Puck";
    return "Charon";
  }
  if (/nữ|cô|chị|em gái|ngọt|dịu|thanh|cao|soprano/i.test(s)) {
    if (/thanh|trong|cao/i.test(s)) return "Kore";
    if (/dịu|ngọt|mềm/i.test(s)) return "Leda";
    return "Aoede";
  }
  return "Aoede";
}

/**
 * Reads Suno configuration from config.json with environment variable fallbacks.
 */
export function getSunoConfig() {
  let cfg = {};
  try {
    cfg = readConfig()?.suno || {};
  } catch {
    cfg = {};
  }
  return {
    apiKey: String(cfg.apiKey || process.env.SUNO_API_KEY || "").trim(),
    baseUrl: String(cfg.baseUrl || process.env.SUNO_BASE_URL || DEFAULT_BASE_URL).trim().replace(/\/+$/, ""),
    model: String(cfg.model || process.env.SUNO_MODEL || DEFAULT_MODEL).trim(),
    provider: String(cfg.provider || process.env.SUNO_PROVIDER || "sunoapi").trim().toLowerCase(),
  };
}

/**
 * Persists partial Suno configuration into config.json.
 */
export function saveSunoConfig(changes) {
  const current = getSunoConfig();
  const next = {
    ...current,
    ...Object.fromEntries(Object.entries(changes || {}).filter(([, v]) => v !== undefined)),
  };
  if (next.baseUrl) next.baseUrl = String(next.baseUrl).trim().replace(/\/+$/, "");
  updateConfig({ suno: next });
  return next;
}

/**
 * Parses user input into a structured Suno music request.
 * Supports:
 * - `<phong cách nhạc> - <lời bài hát>`
 * - `title: ... | style: ... | lyrics: ... | instrumental`
 * - free-form description
 */
export function parseMusicPromptSpec(rawInput) {
  const raw = String(rawInput || "").trim();
  const spec = {
    prompt: "",
    title: "",
    style: "",
    lyrics: "",
    instrumental: false,
    lyricsOnly: false,
    model: "",
  };
  if (!raw) return spec;

  let text = raw;
  if (/^(?:lyrics|loibaihat|loi|vietloi)\b/i.test(text)) {
    spec.lyricsOnly = true;
    text = text.replace(/^(?:lyrics|loibaihat|loi|vietloi)\b\s*/i, "").trim();
  }
  if (/^(?:instrumental|khongloi|beat)\b/i.test(text)) {
    spec.instrumental = true;
    text = text.replace(/^(?:instrumental|khongloi|beat)\b\s*/i, "").trim();
  }

  const hasExplicitFields = /(?:^|\||\n)\s*(?:title|tieude|ten|style|theloai|phongcach|lyrics|loi|model|instrumental|khongloi)\s*:/i.test(text);
  if (!hasExplicitFields) {
    const dashMatch = /^(.+?)\s+-\s+([\s\S]+)$/.exec(text);
    if (dashMatch) {
      spec.style = dashMatch[1].trim();
      if (spec.instrumental) {
        spec.prompt = dashMatch[2].trim();
      } else {
        spec.lyrics = dashMatch[2].trim();
      }
      return spec;
    }
  }

  const segments = text
    .split(/\s*\|\s*|\n+(?=(?:title|tieude|ten|style|theloai|phongcach|lyrics|loi|model|instrumental|khongloi)\s*:)/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const freeParts = [];
  for (const seg of segments) {
    const m = /^(title|tieude|ten|style|theloai|phongcach|lyrics|loi|model|instrumental|khongloi)\s*:\s*(.*)$/is.exec(seg);
    if (!m) {
      if (/^(?:instrumental|khongloi)$/i.test(seg)) {
        spec.instrumental = true;
      } else {
        freeParts.push(seg);
      }
      continue;
    }
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === "title" || key === "tieude" || key === "ten") spec.title = val;
    else if (key === "style" || key === "theloai" || key === "phongcach") spec.style = val;
    else if (key === "lyrics" || key === "loi") spec.lyrics = val;
    else if (key === "model") spec.model = val;
    else if (key === "instrumental" || key === "khongloi") {
      spec.instrumental = !/^(?:false|0|no|khong)$/i.test(val || "true");
    }
  }

  spec.prompt = freeParts.join(" ").trim();
  return spec;
}

const SONG_PLAN_SYSTEM = [
  "You are a professional songwriter and Suno.com music producer.",
  "Given a user's music request, return ONLY valid JSON with keys:",
  '- "title": short catchy song title (same language as user request, max 60 chars)',
  '- "style": concise comma-separated Suno style tags in English (genre, mood, instruments, vocal type, tempo BPM, max 180 chars)',
  '- "lyrics": structured song lyrics with [Verse 1], [Chorus], [Verse 2], [Bridge], [Outro] tags (in the language requested by the user, default Vietnamese if user wrote Vietnamese; empty string if instrumental is true)',
].join("\n");

/**
 * Expands a user spec into a complete Suno-ready song plan using Gemini when fields are missing.
 */
export async function composeSunoSongPlan(spec, { askGeminiJsonImpl = askGeminiJson, hasGemini = Boolean(geminiKey()) } = {}) {
  const needsTitle = !spec.title;
  const needsStyle = !spec.style;
  const needsLyrics = !spec.instrumental && !spec.lyrics;

  if (!needsTitle && !needsStyle && !needsLyrics) {
    return {
      title: spec.title.slice(0, 80),
      style: spec.style.slice(0, 200),
      lyrics: spec.instrumental ? "" : spec.lyrics,
      instrumental: Boolean(spec.instrumental),
      model: spec.model || "",
      fromAi: false,
    };
  }

  const seedText = spec.prompt || spec.title || spec.style || spec.lyrics || "Nhạc chill thư giãn";
  if (hasGemini) {
    try {
      const prompt = [
        `User request: ${seedText}`,
        spec.title ? `Fixed title: ${spec.title}` : "",
        spec.style ? `Fixed style: ${spec.style}` : "",
        spec.lyrics ? `Fixed lyrics: ${spec.lyrics}` : "",
        `Instrumental (no vocals): ${spec.instrumental ? "true" : "false"}`,
      ]
        .filter(Boolean)
        .join("\n");

      const ai = await askGeminiJsonImpl(SONG_PLAN_SYSTEM, prompt, { timeoutMs: 20_000, maxOutputTokens: 2048 });
      return {
        title: (spec.title || String(ai?.title || "").trim() || seedText.slice(0, 48)).slice(0, 80),
        style: (spec.style || String(ai?.style || "").trim() || "pop ballad, melodic, emotional, 90 bpm").slice(0, 200),
        lyrics: spec.instrumental ? "" : (spec.lyrics || String(ai?.lyrics || "").trim()),
        instrumental: Boolean(spec.instrumental),
        model: spec.model || "",
        fromAi: true,
      };
    } catch {
      // Fall through to deterministic fallback below
    }
  }

  return {
    title: (spec.title || seedText.slice(0, 48)).slice(0, 80),
    style: (spec.style || "vietnamese pop, melodic, warm vocal, modern production, 95 bpm").slice(0, 200),
    lyrics: spec.instrumental
      ? ""
      : (spec.lyrics || `[Verse 1]\n${seedText}\n\n[Chorus]\n${seedText}`),
    instrumental: Boolean(spec.instrumental),
    model: spec.model || "",
    fromAi: false,
  };
}

function normalizeSunoApiTracks(rawList, fallbackTitle, fallbackStyle, fallbackLyrics) {
  const list = Array.isArray(rawList) ? rawList : [];
  return list
    .map((item) => ({
      id: String(item.id || ""),
      title: String(item.title || fallbackTitle || "Suno AI Song").trim(),
      audioUrl: String(item.audioUrl || item.audio_url || item.streamAudioUrl || item.stream_audio_url || "").trim(),
      imageUrl: String(item.imageUrl || item.image_url || "").trim(),
      tags: String(item.tags || item.style || fallbackStyle || "").trim(),
      durationSec: Number(item.duration || 0),
      lyrics: String(item.prompt || item.lyric || fallbackLyrics || "").trim(),
    }))
    .filter((t) => Boolean(t.audioUrl));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Generates music via Suno API (supports `sunoapi` v1 format and `suno-api` open-source format).
 */
export async function generateSunoMusic(
  plan,
  {
    sunoConfig = getSunoConfig(),
    fetchImpl = fetch,
    pollIntervalMs = 5000,
    maxWaitMs = 180_000,
  } = {},
) {
  if (!sunoConfig?.apiKey) {
    throw new Error("Chưa cấu hình suno.apiKey trong config.json.");
  }

  const baseUrl = String(sunoConfig.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const model = plan.model || sunoConfig.model || DEFAULT_MODEL;
  const isOpenSourceSunoApi = sunoConfig.provider === "suno-api";

  if (isOpenSourceSunoApi) {
    const endpoint = `${baseUrl}/api/custom_generate`;
    const createRes = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${sunoConfig.apiKey}`,
      },
      body: JSON.stringify({
        prompt: plan.instrumental ? "" : plan.lyrics,
        tags: plan.style,
        title: plan.title,
        make_instrumental: Boolean(plan.instrumental),
        wait_audio: false,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!createRes.ok) {
      const errText = await createRes.text().catch(() => "");
      throw new Error(`Suno API lỗi ${createRes.status}: ${errText.slice(0, 180)}`);
    }
    const created = await createRes.json();
    const ids = (Array.isArray(created) ? created : []).map((x) => x.id).filter(Boolean);
    if (!ids.length) throw new Error("Suno API không trả về ID bài hát.");

    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      await sleep(pollIntervalMs);
      const pollRes = await fetchImpl(`${baseUrl}/api/get?ids=${encodeURIComponent(ids.join(","))}`, {
        headers: { authorization: `Bearer ${sunoConfig.apiKey}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (!pollRes.ok) continue;
      const items = await pollRes.json();
      const tracks = normalizeSunoApiTracks(items, plan.title, plan.style, plan.lyrics);
      const done = Array.isArray(items) && items.some((x) => x.status === "complete" || x.status === "streaming");
      if (done && tracks.length) return tracks;
      if (Array.isArray(items) && items.every((x) => x.status === "error")) {
        throw new Error("Suno tạo nhạc thất bại.");
      }
    }
    throw new Error("Hết thời gian chờ Suno tạo nhạc.");
  }

  // Default: sunoapi.org / kie.ai v1 format
  const createRes = await fetchImpl(`${baseUrl}/api/v1/generate`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${sunoConfig.apiKey}`,
    },
    body: JSON.stringify({
      customMode: true,
      instrumental: Boolean(plan.instrumental),
      model,
      style: plan.style,
      title: plan.title,
      prompt: plan.instrumental ? "" : plan.lyrics,
      callBackUrl: DEFAULT_CALLBACK_URL,
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => "");
    throw new Error(`Suno API lỗi ${createRes.status}: ${errText.slice(0, 180)}`);
  }

  const createJson = await createRes.json();
  if (createJson?.code && createJson.code !== 200) {
    throw new Error(createJson.msg || `Suno API trả về mã ${createJson.code}`);
  }
  const taskId = createJson?.data?.taskId || createJson?.taskId;
  if (!taskId) {
    throw new Error("Suno API không trả về taskId.");
  }

  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await sleep(pollIntervalMs);
    const pollRes = await fetchImpl(
      `${baseUrl}/api/v1/generate/record-info?taskId=${encodeURIComponent(taskId)}`,
      {
        headers: { authorization: `Bearer ${sunoConfig.apiKey}` },
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!pollRes.ok) continue;
    const pollJson = await pollRes.json();
    const data = pollJson?.data || {};
    const status = String(data.status || "").toUpperCase();
    if (status === "SUCCESS" || status === "FIRST_SUCCESS") {
      const sunoData = data.response?.sunoData || data.sunoData || [];
      const tracks = normalizeSunoApiTracks(sunoData, plan.title, plan.style, plan.lyrics);
      if (tracks.length) return tracks;
    }
    if (status.includes("FAIL") || status === "SENSITIVE_WORD_ERROR" || status === "GENERATE_AUDIO_FAILED") {
      throw new Error(data.errorMessage || `Suno tạo nhạc thất bại (${status}).`);
    }
  }

  throw new Error("Hết thời gian chờ Suno tạo nhạc (timeout).");
}

const LYRIA_MODELS = ["lyria-3-clip-preview", "lyria-3-pro-preview", "lyria-3.5"];
const GEMINI_TTS_MODELS = ["gemini-2.5-flash-preview-tts", "gemini-3.1-flash-tts-preview", "gemini-3.8-flash-tts"];

/**
 * Wraps raw 16-bit mono/stereo PCM bytes into a standard RIFF WAV buffer.
 */
export function pcmToWavBuffer(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function parseSampleRateFromMime(mimeType) {
  const m = /rate=(\d+)/i.exec(String(mimeType || ""));
  return m ? Number(m[1]) : 24000;
}

function stripSectionTagsForVocal(lyrics) {
  return String(lyrics || "")
    .replace(/\[[^\]]+\]/g, "\n")
    .replace(/\n{2,}/g, ".\n")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}

function pickChordExpression(style) {
  const s = String(style || "").toLowerCase();
  const isSad = /sad|buồn|ballad|melanchol|lofi|lo-fi|chill|rain|mưa|đêm|acoustic/i.test(s);
  const isUpbeat = /edm|dance|pop|vui|happy|rock|trap|hip-hop|rap|remix/i.test(s);
  // 4-bar chord progression (each bar = 2s -> 8s loop)
  if (isSad) {
    // Am - F - C - G warm pad + soft bass
    return "0.14*(sin(2*PI*220*t)+0.7*sin(2*PI*261.63*t)+0.5*sin(2*PI*329.63*t))*lt(mod(t,8),2)"
      + "+0.14*(sin(2*PI*174.61*t)+0.7*sin(2*PI*220*t)+0.5*sin(2*PI*261.63*t))*between(mod(t,8),2,4)"
      + "+0.14*(sin(2*PI*130.81*t)+0.7*sin(2*PI*164.81*t)+0.5*sin(2*PI*196*t))*between(mod(t,8),4,6)"
      + "+0.14*(sin(2*PI*196*t)+0.7*sin(2*PI*246.94*t)+0.5*sin(2*PI*293.66*t))*gte(mod(t,8),6)"
      + "+0.10*sin(2*PI*55*t)*exp(-3*mod(t,1))";
  }
  if (isUpbeat) {
    // C - G - Am - F with rhythmic pulse
    return "0.15*(sin(2*PI*261.63*t)+0.65*sin(2*PI*329.63*t)+0.5*sin(2*PI*392*t))*lt(mod(t,8),2)"
      + "+0.15*(sin(2*PI*196*t)+0.65*sin(2*PI*246.94*t)+0.5*sin(2*PI*293.66*t))*between(mod(t,8),2,4)"
      + "+0.15*(sin(2*PI*220*t)+0.65*sin(2*PI*261.63*t)+0.5*sin(2*PI*329.63*t))*between(mod(t,8),4,6)"
      + "+0.15*(sin(2*PI*174.61*t)+0.65*sin(2*PI*220*t)+0.5*sin(2*PI*261.63*t))*gte(mod(t,8),6)"
      + "+0.16*sin(2*PI*65*t)*exp(-6*mod(t,0.5))";
  }
  // Balanced warm pop progression
  return "0.14*(sin(2*PI*261.63*t)+0.65*sin(2*PI*329.63*t)+0.5*sin(2*PI*392*t))*lt(mod(t,8),2)"
    + "+0.14*(sin(2*PI*220*t)+0.65*sin(2*PI*261.63*t)+0.5*sin(2*PI*329.63*t))*between(mod(t,8),2,4)"
    + "+0.14*(sin(2*PI*174.61*t)+0.65*sin(2*PI*220*t)+0.5*sin(2*PI*261.63*t))*between(mod(t,8),4,6)"
    + "+0.14*(sin(2*PI*196*t)+0.65*sin(2*PI*246.94*t)+0.5*sin(2*PI*293.66*t))*gte(mod(t,8),6)"
    + "+0.11*sin(2*PI*60*t)*exp(-4*mod(t,0.5))";
}

async function requestGeminiTtsWav(
  text,
  { voiceName = "Aoede", key = geminiKey(), fetchImpl = fetch } = {},
) {
  if (!key) throw new Error("Chưa cài gemini.apiKey trong config.json.");
  let lastStatus = 0;
  for (const model of GEMINI_TTS_MODELS) {
    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
            },
          }),
          signal: AbortSignal.timeout(45_000),
        },
      );
      lastStatus = res.status;
      if (!res.ok) continue;
      const json = await res.json();
      const audioPart = (json.candidates?.[0]?.content?.parts || []).find((p) =>
        String(p?.inlineData?.mimeType || "").startsWith("audio/"),
      );
      if (audioPart?.inlineData?.data) {
        const sampleRate = parseSampleRateFromMime(audioPart.inlineData.mimeType);
        const pcm = Buffer.from(audioPart.inlineData.data, "base64");
        const durationSec = Math.max(2, Math.ceil(pcm.length / (sampleRate * 2)));
        return {
          wavBuffer: pcmToWavBuffer(pcm, sampleRate),
          durationSec,
          model,
        };
      }
    } catch {
      // Try next TTS model
    }
  }
  throw new Error(`Không tạo được giọng nói Gemini TTS (status ${lastStatus || "timeout"}).`);
}

/**
 * Generates a short MP3 voice sample for a given Gemini prebuilt voice.
 */
export async function synthesizeVoiceSampleMp3(
  voiceName,
  outMp3Path,
  { sampleText = VOICE_SAMPLE_TEXT, key = geminiKey(), fetchImpl = fetch, ffmpegPath = ffmpegInstaller.path } = {},
) {
  const tts = await requestGeminiTtsWav(sampleText, { voiceName, key, fetchImpl });
  const tmpWav = path.join(tempDir, `vs_${randomIDTemp()}.wav`);
  try {
    await fs.writeFile(tmpWav, tts.wavBuffer);
    await execFileAsync(ffmpegPath, [
      "-y", "-i", tmpWav, "-vn", "-c:a", "libmp3lame", "-b:a", "128k", outMp3Path,
    ]);
    return { model: tts.model, durationSec: tts.durationSec };
  } finally {
    await deleteFile(tmpWav);
  }
}

/**
 * Analyzes an uploaded audio/voice file with Gemini multimodal to build a matching voice profile.
 */
export async function analyzeCustomVoiceAudio(
  audioPath,
  mimeType = "audio/mpeg",
  { key = geminiKey(), fetchImpl = fetch } = {},
) {
  if (!key) throw new Error("Chưa cài gemini.apiKey trong config.json.");
  const buf = await fs.readFile(audioPath);
  const base64 = buf.toString("base64");
  const voiceNames = VOICE_CATALOG.map((v) => `${v.id} (${v.desc})`).join(", ");
  const prompt = [
    "Listen to this voice sample and return ONLY valid JSON with:",
    `- "voiceName": pick the closest match from [${voiceNames}] (return ONLY the exact ID like "Charon" or "Aoede")`,
    '- "stylePrompt": concise Vietnamese description of pitch, tone, speed, emotion, and accent (max 120 chars)',
    '- "summary": short friendly Vietnamese summary of the detected voice (max 100 chars)',
  ].join("\n");

  for (const model of ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-flash-latest"]) {
    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{
              role: "user",
              parts: [
                { inlineData: { mimeType, data: base64 } },
                { text: prompt },
              ],
            }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
          }),
          signal: AbortSignal.timeout(35_000),
        },
      );
      if (!res.ok) continue;
      const json = await res.json();
      const text = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
      const parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
      const matched = findVoiceByIdOrIndex(parsed?.voiceName) || VOICE_CATALOG[1];
      return {
        voiceName: matched.id,
        stylePrompt: String(parsed?.stylePrompt || matched.desc).trim(),
        summary: String(parsed?.summary || matched.desc).trim(),
      };
    } catch {
      // try next model
    }
  }
  return {
    voiceName: "Aoede",
    stylePrompt: "Giọng tự nhiên theo mẫu người dùng",
    summary: "Đã lưu mẫu giọng của bạn (Aoede)",
  };
}

/**
 * Generates an MP3 music file using `gemini.apiKey` from config.json:
 * 1) Tries Google Lyria 3 (`lyria-3-*`) if available on the key's tier.
 * 2) Falls back to Gemini TTS vocal + FFmpeg chord/beat arrangement mixed into MP3.
 */
export async function generateGeminiMusic(
  plan,
  outMp3Path,
  { key = geminiKey(), fetchImpl = fetch, ffmpegPath = ffmpegInstaller.path, voiceProfile = null } = {},
) {
  if (!key) throw new Error("Chưa cài gemini.apiKey trong config.json.");

  // 1) Try Google Lyria 3 direct music generation
  const lyriaPrompt = [
    `Title: ${plan.title}`,
    `Style: ${plan.style}`,
    plan.instrumental ? "Instrumental only, no vocals." : `Lyrics:\n${plan.lyrics}`,
  ].join("\n");

  for (const model of LYRIA_MODELS) {
    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: lyriaPrompt }] }] }),
          signal: AbortSignal.timeout(60_000),
        },
      );
      if (!res.ok) continue;
      const json = await res.json();
      const audioPart = (json.candidates?.[0]?.content?.parts || []).find((p) =>
        String(p?.inlineData?.mimeType || "").startsWith("audio/"),
      );
      if (audioPart?.inlineData?.data) {
        const mime = audioPart.inlineData.mimeType;
        const rawBuf = Buffer.from(audioPart.inlineData.data, "base64");
        const isPcm = /pcm|l16/i.test(mime);
        const tmpIn = path.join(tempDir, `lyria_${randomIDTemp()}.${isPcm ? "wav" : "bin"}`);
        try {
          await fs.writeFile(tmpIn, isPcm ? pcmToWavBuffer(rawBuf, parseSampleRateFromMime(mime)) : rawBuf);
          await execFileAsync(ffmpegPath, [
            "-y", "-i", tmpIn, "-vn", "-c:a", "libmp3lame", "-b:a", "192k", outMp3Path,
          ]);
          return { providerLabel: "AI MUSIC", model, durationSec: 30 };
        } finally {
          await deleteFile(tmpIn);
        }
      }
    } catch {
      // Try next Lyria model or fall back to TTS + Beat
    }
  }

  // 2) Fallback: Gemini TTS Vocal + FFmpeg Musical Backing -> MP3
  const cleanLyrics = plan.instrumental ? "" : stripSectionTagsForVocal(plan.lyrics);
  let vocalWavPath = "";
  let vocalDurationSec = 0;
  let usedTtsModel = "";

  if (cleanLyrics) {
    const voiceName = voiceProfile?.voiceName || "Aoede";
    const voiceDir = voiceProfile?.stylePrompt
      ? ` theo chất giọng (${voiceProfile.stylePrompt})`
      : "";
    const ttsPrompt = `Hãy đọc/ngâm lời bài hát sau thật truyền cảm${voiceDir} theo phong cách (${plan.style}):\n\n${cleanLyrics}`;
    try {
      const tts = await requestGeminiTtsWav(ttsPrompt, { voiceName, key, fetchImpl });
      vocalDurationSec = tts.durationSec;
      vocalWavPath = path.join(tempDir, `gem_vocal_${randomIDTemp()}.wav`);
      await fs.writeFile(vocalWavPath, tts.wavBuffer);
      usedTtsModel = tts.model;
    } catch {
      // Fall back to instrumental beat if TTS fails
    }
  }

  const totalSec = vocalWavPath ? Math.min(180, vocalDurationSec + 4) : 24;
  const chordExpr = pickChordExpression(plan.style);
  const fadeOutStart = Math.max(1, totalSec - 2);

  try {
    if (vocalWavPath) {
      const filterComplex = [
        `[0:a]lowpass=f=1800,aecho=0.8:0.7:60:0.25,afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutStart}:d=2[bg]`,
        `[1:a]adelay=1500|1500,aecho=0.8:0.8:45:0.18,volume=1.35[voc]`,
        `[bg][voc]amix=inputs=2:duration=first:dropout_transition=2,dynaudnorm[out]`,
      ].join(";");
      await execFileAsync(ffmpegPath, [
        "-y",
        "-f", "lavfi",
        "-i", `aevalsrc='${chordExpr}':s=44100:d=${totalSec}`,
        "-i", vocalWavPath,
        "-filter_complex", filterComplex,
        "-map", "[out]",
        "-c:a", "libmp3lame",
        "-b:a", "192k",
        outMp3Path,
      ]);
    } else {
      await execFileAsync(ffmpegPath, [
        "-y",
        "-f", "lavfi",
        "-i", `aevalsrc='${chordExpr}':s=44100:d=${totalSec}`,
        "-af", `lowpass=f=2200,aecho=0.8:0.7:60:0.28,afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutStart}:d=2,dynaudnorm`,
        "-c:a", "libmp3lame",
        "-b:a", "192k",
        outMp3Path,
      ]);
    }
    return {
      providerLabel: usedTtsModel ? "AI VOCAL" : "AI BEAT",
      model: usedTtsModel || "ffmpeg-synth",
      durationSec: totalSec,
    };
  } finally {
    if (vocalWavPath) await deleteFile(vocalWavPath);
  }
}
