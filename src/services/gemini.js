import { readConfig } from "../utils/io-json.js";
import { askOpenAiMultimodalJson, askOpenAiText, openaiKey } from "./openai.js";

// Same order as the full bot's Gemini fallback: when a model is out of quota (429), retired (404)
// or down (5xx) the next one answers, and it rests until Google says it may be retried.
export const GEMINI_MODELS = [
  "gemini-flash-lite-latest",
  "gemini-2.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.8-flash",
  "gemini-3.5-flash",
  "gemini-2.5-pro",
];

// Prioritizes highest-reasoning models first for 100% homework accuracy, with automatic fallback.
export const HOMEWORK_GEMINI_MODELS = [
  "gemini-2.5-pro",
  "gemini-2.5-flash",
  "gemini-3.5-flash",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
  "gemini-3.1-flash-lite-preview",
  "gemini-flash-lite-latest",
];
const resting = new Map(); // model -> time it may be tried again
const DAY_MS = 86_400_000;

export function resetGeminiRests() {
  resting.clear();
}

export function geminiKey() {
  try {
    return String(readConfig().gemini?.apiKey || "").trim();
  } catch {
    return "";
  }
}

function retryDelayMs(body) {
  const seconds = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body)?.[1];
  return seconds ? Math.min(Number(seconds) * 1000, DAY_MS) : 60_000;
}

/** Sends a JSON-mode prompt (text or multimodal parts) with model fallback, falling back to OpenAI if available. */
export async function askGeminiMultimodalJson(
  system,
  parts,
  {
    fetchImpl = fetch,
    timeoutMs = 45_000,
    key = geminiKey(),
    maxOutputTokens = 8192,
    models = GEMINI_MODELS,
    fallbackOpenAi = true,
    openaiFallbackKey = "",
  } = {},
) {
  const effectiveOpenAiKey = fallbackOpenAi ? (openaiFallbackKey || (fetchImpl === fetch ? openaiKey() : "")) : "";
  const tryOpenAiFallback = async (geminiErr) => {
    if (!effectiveOpenAiKey) throw geminiErr;
    return askOpenAiMultimodalJson(system, parts, {
      fetchImpl,
      timeoutMs: Math.max(timeoutMs, 60_000),
      key: effectiveOpenAiKey,
      maxOutputTokens: Math.min(maxOutputTokens, 16384),
    });
  };

  if (!key) {
    return tryOpenAiFallback(new Error("Chưa cài gemini.apiKey trong config.json"));
  }
  const normalizedParts = Array.isArray(parts) ? parts : [{ text: String(parts || "") }];
  let lastError;
  for (const model of models) {
    if ((resting.get(model) || 0) > Date.now()) continue;
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: normalizedParts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0, maxOutputTokens },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((error) => ({ ok: false, status: 0, text: async () => String(error) }));
    if (response.ok) {
      const data = await response.json();
      const text = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
      try {
        return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
      } catch {
        lastError = new Error(`Gemini ${model} trả về không phải JSON`);
        continue;
      }
    }
    const body = await response.text();
    if (response.status === 401 || response.status === 403) {
      return tryOpenAiFallback(new Error("Khoá Gemini không hợp lệ."));
    }
    if (response.status === 429) resting.set(model, Date.now() + retryDelayMs(body));
    else if (response.status === 404) resting.set(model, Date.now() + DAY_MS);
    else if (response.status >= 500 || response.status === 0) resting.set(model, Date.now() + 15_000);
    else return tryOpenAiFallback(new Error(`Gemini lỗi ${response.status}: ${body.slice(0, 200)}`));
    lastError = new Error(
      response.status === 0
        ? `Gemini ${model} không phản hồi (${body.slice(0, 120)})`
        : `Gemini ${model} lỗi ${response.status}`,
    );
  }
  return tryOpenAiFallback(lastError || new Error("Tất cả model Gemini đang hết lượt."));
}

/** Sends one prompt and returns the parsed JSON answer, trying the models in order. Throws if none answers. */
export async function askGeminiJson(system, prompt, options = {}) {
  return askGeminiMultimodalJson(system, [{ text: prompt }], { timeoutMs: 15_000, ...options });
}

/** Sends a plain-text (or image+text) prompt to Gemini with model fallback, falling back to OpenAI if available. */
export async function askGeminiText(
  prompt,
  {
    system = "",
    imageBase64 = "",
    imageMime = "image/jpeg",
    parts: customParts = null,
    fetchImpl = fetch,
    timeoutMs = 25_000,
    key = geminiKey(),
    maxOutputTokens = 1500,
    temperature = 0.7,
    models = GEMINI_MODELS,
    fallbackOpenAi = true,
    openaiFallbackKey = "",
  } = {},
) {
  const effectiveOpenAiKey = fallbackOpenAi ? (openaiFallbackKey || (fetchImpl === fetch ? openaiKey() : "")) : "";
  const tryOpenAiFallback = async (geminiErr) => {
    if (!effectiveOpenAiKey) throw geminiErr;
    return askOpenAiText(prompt, {
      system,
      imageBase64,
      imageMime,
      parts: customParts,
      fetchImpl,
      timeoutMs: Math.max(timeoutMs, 60_000),
      key: effectiveOpenAiKey,
      maxOutputTokens,
      temperature,
    });
  };

  if (!key) {
    return tryOpenAiFallback(new Error("Chưa cài gemini.apiKey trong config.json"));
  }
  const parts = Array.isArray(customParts) && customParts.length
    ? [...customParts, ...(prompt ? [{ text: prompt }] : [])]
    : [
        ...(imageBase64 ? [{ inlineData: { mimeType: imageMime, data: imageBase64 } }] : []),
        { text: prompt },
      ];
  const bodyObj = {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: [{ role: "user", parts }],
    generationConfig: { temperature, maxOutputTokens },
  };
  let lastError;
  for (const model of models) {
    if ((resting.get(model) || 0) > Date.now()) continue;
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(bodyObj),
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((error) => ({ ok: false, status: 0, text: async () => String(error) }));
    if (response.ok) {
      const data = await response.json();
      const text = (data.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("").trim();
      if (text) return text;
      lastError = new Error(`Gemini ${model} không trả về nội dung.`);
      continue;
    }
    const body = await response.text();
    if (response.status === 401 || response.status === 403) {
      return tryOpenAiFallback(new Error("Khoá Gemini không hợp lệ."));
    }
    if (response.status === 429) resting.set(model, Date.now() + retryDelayMs(body));
    else if (response.status === 404) resting.set(model, Date.now() + DAY_MS);
    else if (response.status >= 500 || response.status === 0) resting.set(model, Date.now() + 15_000);
    else return tryOpenAiFallback(new Error(`Gemini lỗi ${response.status}: ${body.slice(0, 200)}`));
    lastError = new Error(
      response.status === 0
        ? `Gemini ${model} không phản hồi (${body.slice(0, 120)})`
        : `Gemini ${model} lỗi ${response.status}`,
    );
  }
  return tryOpenAiFallback(lastError || new Error("Tất cả model Gemini đang hết lượt."));
}

const IMAGE_MODELS = [
  "gemini-3-pro-image",
  "gemini-3-pro-image-preview",
  "nano-banana-pro-preview",
  "gemini-2.5-flash-image",
  "gemini-3.1-flash-image",
  "gemini-3.1-flash-image-preview",
];
const TTS_MODELS = [
  "gemini-2.5-flash-preview-tts",
  "gemini-3.1-flash-tts-preview",
  "gemini-2.5-pro-preview-tts",
];
const MUSIC_MODELS = [
  "lyria-3-pro-preview",
  "lyria-3.5",
  "lyria-3-clip-preview",
];

/**
 * Generates an image via Gemini image-capable models (optionally conditioned on reference images);
 * returns { buffer, mime, text } or throws.
 */
export async function generateGeminiImage(
  prompt,
  { referenceImages = [], fetchImpl = fetch, timeoutMs = 45_000, key = geminiKey() } = {},
) {
  if (!key) throw new Error("Chưa cài gemini.apiKey trong config.json");
  const reqParts = [];
  for (const ref of referenceImages) {
    if (ref?.base64) {
      reqParts.push({ inlineData: { mimeType: ref.mime || "image/jpeg", data: ref.base64 } });
    }
  }
  reqParts.push({ text: prompt });

  let lastError;
  for (const model of IMAGE_MODELS) {
    if ((resting.get(model) || 0) > Date.now()) continue;
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: reqParts }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((error) => ({ ok: false, status: 0, text: async () => String(error) }));
    if (response.ok) {
      const data = await response.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p) => p.inlineData?.data);
      const text = parts.map((p) => p.text || "").join("").trim();
      if (imgPart) {
        return {
          buffer: Buffer.from(imgPart.inlineData.data, "base64"),
          mime: imgPart.inlineData.mimeType || "image/png",
          text,
        };
      }
      lastError = new Error("Model không trả về ảnh.");
      continue;
    }
    const body = await response.text();
    if (response.status === 401 || response.status === 403) {
      throw new Error("Khoá Gemini không hợp lệ.");
    }
    if (response.status === 429) resting.set(model, Date.now() + retryDelayMs(body));
    else if (response.status === 404) resting.set(model, Date.now() + DAY_MS);
    else if (response.status >= 500 || response.status === 0) resting.set(model, Date.now() + 15_000);
    lastError = new Error(`Gemini Image (${model}) lỗi ${response.status}: ${body.slice(0, 140)}`);
  }
  throw lastError || new Error("Không tạo được ảnh từ Gemini.");
}

/**
 * Synthesizes natural speech audio via Gemini TTS models; returns { buffer, mime } or throws.
 */
export async function generateGeminiTts(
  text,
  { voiceName = "Aoede", fetchImpl = fetch, timeoutMs = 30_000, key = geminiKey() } = {},
) {
  if (!key) throw new Error("Chưa cài gemini.apiKey trong config.json");
  let lastError;
  for (const model of TTS_MODELS) {
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: String(text || "").trim() }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((error) => ({ ok: false, status: 0, text: async () => String(error) }));
    if (response.ok) {
      const data = await response.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      const audioPart = parts.find((p) => p.inlineData?.data && String(p.inlineData?.mimeType || "").startsWith("audio/"));
      if (audioPart) {
        return {
          buffer: Buffer.from(audioPart.inlineData.data, "base64"),
          mime: audioPart.inlineData.mimeType || "audio/L16;rate=24000",
        };
      }
      lastError = new Error("Model không trả về audio.");
      continue;
    }
    const body = await response.text();
    lastError = new Error(`Gemini TTS (${model}) lỗi ${response.status}: ${body.slice(0, 140)}`);
  }
  throw lastError || new Error("Không tạo được giọng nói từ Gemini TTS.");
}

/**
 * Generates AI music audio via Gemini Lyria models; returns { buffer, mime, model } or throws.
 */
export async function generateGeminiMusic(
  prompt,
  { fetchImpl = fetch, timeoutMs = 45_000, key = geminiKey() } = {},
) {
  if (!key) throw new Error("Chưa cài gemini.apiKey trong config.json");
  let lastError;
  for (const model of MUSIC_MODELS) {
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: String(prompt || "").trim() }] }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    }).catch((error) => ({ ok: false, status: 0, text: async () => String(error) }));
    if (response.ok) {
      const data = await response.json();
      const parts = data.candidates?.[0]?.content?.parts || [];
      const audioPart = parts.find((p) => p.inlineData?.data && String(p.inlineData?.mimeType || "").startsWith("audio/"));
      if (audioPart) {
        return {
          buffer: Buffer.from(audioPart.inlineData.data, "base64"),
          mime: audioPart.inlineData.mimeType || "audio/mpeg",
          model,
        };
      }
      lastError = new Error(`Model ${model} không trả về audio.`);
      continue;
    }
    const body = await response.text();
    lastError = new Error(`Lyria (${model}) lỗi ${response.status}: ${body.slice(0, 140)}`);
  }
  throw lastError || new Error("Không tạo được nhạc AI từ Gemini Lyria.");
}
