import { readConfig } from "../utils/io-json.js";

/** Reads the OpenAI API key from config.json or OPENAI_API_KEY env var. */
export function openaiKey() {
  try {
    return String(readConfig().openai?.apiKey || process.env.OPENAI_API_KEY || "").trim();
  } catch {
    return String(process.env.OPENAI_API_KEY || "").trim();
  }
}

export function openaiBaseUrl() {
  try {
    return String(readConfig().openai?.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
  } catch {
    return "https://api.openai.com/v1";
  }
}

export function openaiModel() {
  try {
    return String(readConfig().openai?.model || "gpt-4o-mini").trim() || "gpt-4o-mini";
  } catch {
    return "gpt-4o-mini";
  }
}

function toOpenAiUserContent(parts) {
  const normalized = Array.isArray(parts) ? parts : [{ text: String(parts || "") }];
  const content = [];
  for (const part of normalized) {
    if (part?.text) {
      content.push({ type: "text", text: String(part.text) });
    } else if (part?.inlineData?.data) {
      const mime = String(part.inlineData.mimeType || "image/jpeg");
      if (mime.startsWith("image/")) {
        content.push({
          type: "image_url",
          image_url: { url: `data:${mime};base64,${part.inlineData.data}` },
        });
      }
    }
  }
  return content.length ? content : [{ type: "text", text: "" }];
}

/** Sends a plain-text or multimodal (text + images) prompt to OpenAI Chat Completions. */
export async function askOpenAiText(
  prompt,
  {
    system = "",
    imageBase64 = "",
    imageMime = "image/jpeg",
    parts = null,
    fetchImpl = fetch,
    timeoutMs = 60_000,
    key = openaiKey(),
    baseUrl = openaiBaseUrl(),
    model = openaiModel(),
    maxOutputTokens = 1500,
    temperature = 0.7,
  } = {},
) {
  if (!key) throw new Error("Chưa cài openai.apiKey trong config.json");
  let userContent;
  if (Array.isArray(parts) && parts.length) {
    const hasNonImageBinary = parts.some(
      (p) => p?.inlineData?.data && !String(p.inlineData.mimeType || "").startsWith("image/"),
    );
    const hasTextOrImage = parts.some(
      (p) => p?.text || (p?.inlineData?.data && String(p.inlineData.mimeType || "").startsWith("image/")),
    );
    if (hasNonImageBinary && !hasTextOrImage) {
      throw new Error("File PDF/Audio/Video cần Gemini API Key hoạt động (OpenAI fallback không hỗ trợ đọc trực tiếp định dạng này).");
    }
    userContent = toOpenAiUserContent(prompt ? [...parts, { text: String(prompt) }] : parts);
  } else {
    userContent = imageBase64
      ? [
          { type: "text", text: String(prompt || "") },
          { type: "image_url", image_url: { url: `data:${imageMime || "image/jpeg"};base64,${imageBase64}` } },
        ]
      : String(prompt || "");
  }

  const messages = [
    ...(system ? [{ role: "system", content: system }] : []),
    { role: "user", content: userContent },
  ];

  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxOutputTokens,
      temperature,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    if (response.status === 401 || response.status === 403) throw new Error("Khoá OpenAI (GPT) không hợp lệ.");
    throw new Error(`OpenAI (GPT) lỗi HTTP ${response.status}: ${body.slice(0, 200)}`);
  }

  const data = await response.json();
  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("OpenAI (GPT) không trả về nội dung.");
  return text;
}

/** Sends a JSON-mode multimodal prompt (text + images) to OpenAI Chat Completions. */
export async function askOpenAiMultimodalJson(
  system,
  parts,
  {
    fetchImpl = fetch,
    timeoutMs = 90_000,
    key = openaiKey(),
    baseUrl = openaiBaseUrl(),
    model = openaiModel(),
    maxOutputTokens = 8192,
  } = {},
) {
  if (!key) throw new Error("Chưa cài openai.apiKey trong config.json");
  const messages = [
    ...(system ? [{ role: "system", content: system }] : []),
    { role: "user", content: toOpenAiUserContent(parts) },
  ];

  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages,
      response_format: { type: "json_object" },
      max_tokens: maxOutputTokens,
      temperature: 0,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    if (response.status === 401 || response.status === 403) throw new Error("Khoá OpenAI (GPT) không hợp lệ.");
    throw new Error(`OpenAI (GPT) lỗi HTTP ${response.status}: ${body.slice(0, 200)}`);
  }

  const data = await response.json();
  const text = String(data.choices?.[0]?.message?.content || "").trim();
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    throw new Error(`OpenAI (${model}) trả về không phải JSON`);
  }
}
