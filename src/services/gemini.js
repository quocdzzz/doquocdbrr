import { readConfig } from "../utils/io-json.js";

// Same order as the full bot's Gemini fallback: when a model is out of quota (429), retired (404)
// or down (5xx) the next one answers, and it rests until Google says it may be retried.
export const GEMINI_MODELS = [
  "gemini-flash-lite-latest",
  "gemini-3.1-flash-lite",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.8-flash",
  "gemini-3.5-flash",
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

/** Sends one prompt and returns the parsed JSON answer, trying the models in order. Throws if none answers. */
export async function askGeminiJson(system, prompt, { fetchImpl = fetch, timeoutMs = 15_000, key = geminiKey() } = {}) {
  if (!key) throw new Error("Chưa cài gemini.apiKey trong config.json");
  let lastError;
  for (const model of GEMINI_MODELS) {
    if ((resting.get(model) || 0) > Date.now()) continue;
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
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
    if (response.status === 401 || response.status === 403) throw new Error("Khoá Gemini không hợp lệ.");
    if (response.status === 429) resting.set(model, Date.now() + retryDelayMs(body));
    else if (response.status === 404) resting.set(model, Date.now() + DAY_MS);
    else if (response.status >= 500 || response.status === 0) resting.set(model, Date.now() + 60_000);
    else throw new Error(`Gemini lỗi ${response.status}: ${body.slice(0, 200)}`);
    lastError = new Error(`Gemini ${model} lỗi ${response.status}`);
  }
  throw lastError || new Error("Tất cả model Gemini đang hết lượt.");
}

/** Sends a plain-text (or image+text) prompt to Gemini with model fallback. */
export async function askGeminiText(prompt, { system = "", imageBase64 = "", imageMime = "image/jpeg", fetchImpl = fetch, timeoutMs = 25_000, key = geminiKey() } = {}) {
  if (!key) throw new Error("Chưa cài gemini.apiKey trong config.json");
  const parts = [];
  if (imageBase64) parts.push({ inlineData: { mimeType: imageMime, data: imageBase64 } });
  parts.push({ text: prompt });
  const bodyObj = {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: [{ role: "user", parts }],
    generationConfig: { temperature: 0.7, maxOutputTokens: 1500 },
  };
  let lastError;
  for (const model of GEMINI_MODELS) {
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
    if (response.status === 401 || response.status === 403) throw new Error("Khoá Gemini không hợp lệ.");
    if (response.status === 429) resting.set(model, Date.now() + retryDelayMs(body));
    else if (response.status === 404) resting.set(model, Date.now() + DAY_MS);
    else if (response.status >= 500 || response.status === 0) resting.set(model, Date.now() + 60_000);
    else throw new Error(`Gemini lỗi ${response.status}: ${body.slice(0, 200)}`);
    lastError = new Error(`Gemini ${model} lỗi ${response.status}`);
  }
  throw lastError || new Error("Tất cả model Gemini đang hết lượt.");
}

const IMAGE_MODELS = ["gemini-2.0-flash-exp-image-generation", "gemini-2.5-flash-image-preview"];

/** Generates an image via Gemini image-capable models; returns { buffer, mime, text } or throws. */
export async function generateGeminiImage(prompt, { fetchImpl = fetch, timeoutMs = 45_000, key = geminiKey() } = {}) {
  if (!key) throw new Error("Chưa cài gemini.apiKey trong config.json");
  let lastError;
  for (const model of IMAGE_MODELS) {
    const response = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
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
    lastError = new Error(`Gemini Image (${model}) lỗi ${response.status}: ${body.slice(0, 140)}`);
  }
  throw lastError || new Error("Không tạo được ảnh từ Gemini.");
}
