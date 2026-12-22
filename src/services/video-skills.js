import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createCanvas } from "canvas";
import ffprobeInstaller from "@ffprobe-installer/ffprobe";
import { fetchJson } from "./net-safe.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OPENMONTAGE_DIR = path.resolve(__dirname, "..", "skills", "openmontage");
const OPENMONTAGE_MANIFEST_PATH = path.join(OPENMONTAGE_DIR, "manifest.json");
const SKILLS_STATE_FILE = path.resolve("data", "video-skills-state.json");

function loadOpenMontageManifest() {
  try {
    const raw = fsSync.readFileSync(OPENMONTAGE_MANIFEST_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((s) => ({
          ...s,
          source: "OpenMontage · GitHub",
          defaultEnabled: true,
          alwaysEnabled: true,
        }))
      : [];
  } catch {
    return [];
  }
}

export const OPENMONTAGE_SKILLS = loadOpenMontageManifest();

export const BUILTIN_VIDEO_SKILLS = [
  {
    id: "video-editing-skill",
    name: "video-editing-skill",
    source: "FREE · GitHub (OpenMontage)",
    desc: "Cắt ghép mượt, phụ đề động (captions/Hormozi), text overlay, speed ramp & nhạc nền",
    defaultEnabled: true,
    alwaysEnabled: true,
  },
  {
    id: "agentic-video-editor",
    name: "agentic-video-editor",
    source: "FREE · GitHub (OpenMontage)",
    desc: "Pipeline Director-Editor-Reviewer: audio ducking, chuẩn âm lượng -14 LUFS & kiểm tra chất lượng MP4",
    defaultEnabled: true,
    alwaysEnabled: true,
  },
  {
    id: "remotion",
    name: "remotion",
    source: "FREE · GitHub (OpenMontage)",
    desc: "Chuyển động mượt theo đường cong spring/ease-in-out, timeline chuẩn frame & kinetic motion",
    defaultEnabled: true,
    alwaysEnabled: true,
  },
  {
    id: "hyperframes",
    name: "hyperframes",
    source: "FREE · GitHub (OpenMontage)",
    desc: "Đồ họa chuyển động (lower-third, khung điện ảnh, thanh sóng nhạc) & phân tích video mẫu",
    defaultEnabled: true,
    alwaysEnabled: true,
  },
  {
    id: "find-skills",
    name: "find-skills",
    source: "FREE · GitHub (skills.sh)",
    desc: "Tìm kiếm & khám phá thêm agent skills mới từ GitHub / skills.sh ngay trong lệnh",
    defaultEnabled: true,
    alwaysEnabled: true,
  },
];

export const ALL_VIDEO_SKILLS = [...BUILTIN_VIDEO_SKILLS, ...OPENMONTAGE_SKILLS];

export function getOpenMontageStats() {
  const byCategory = {};
  for (const sk of OPENMONTAGE_SKILLS) {
    const cat = sk.category || "other";
    byCategory[cat] = (byCategory[cat] || 0) + 1;
  }
  return {
    total: OPENMONTAGE_SKILLS.length,
    totalWithBuiltin: ALL_VIDEO_SKILLS.length,
    byCategory,
  };
}

export function searchLocalVideoSkills(query, limit = 12) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return ALL_VIDEO_SKILLS.slice(0, limit);
  const terms = q.split(/\s+/).filter(Boolean);
  return ALL_VIDEO_SKILLS.filter((s) => {
    const hay = `${s.id} ${s.name} ${s.category || ""} ${s.desc || ""}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  }).slice(0, limit);
}

export async function readOpenMontageSkillDoc(query, maxChars = 1800) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return null;
  const found =
    OPENMONTAGE_SKILLS.find((s) => s.id.toLowerCase() === q || s.name.toLowerCase() === q) ||
    OPENMONTAGE_SKILLS.find((s) => s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
  if (!found?.file) return null;
  try {
    const raw = await fs.readFile(path.join(OPENMONTAGE_DIR, found.file), "utf8");
    const cleaned = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim();
    return {
      skill: found,
      content: cleaned.length > maxChars ? `${cleaned.slice(0, maxChars)}\n...` : cleaned,
    };
  } catch {
    return null;
  }
}

async function readSkillSnippet(relFile, maxChars = 480) {
  try {
    const raw = await fs.readFile(path.join(OPENMONTAGE_DIR, relFile), "utf8");
    const cleaned = raw
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "")
      .replace(/```[\s\S]*?```/g, "")
      .replace(/\r?\n{2,}/g, "\n")
      .trim();
    return cleaned.slice(0, maxChars).trim();
  } catch {
    return "";
  }
}

const VN_CONCEPT_EXPANSIONS = [
  [/\b(hoàng hôn|hòang hôn|bình minh|mặt trời|nắng|ánh sáng|núi|cảnh|đồng lúa|biển|rừng|thiên nhiên|điện ảnh|phim|đẹp|mùa thu|mưa)\b/i, ["cinematic", "color-grading", "broll", "landscape", "storytelling"]],
  [/\b(người|nam|nữ|cô gái|chàng trai|em bé|đi bộ|chạy|nhảy|khuôn mặt|chân dung|diễn viên)\b/i, ["character", "face-restore", "talking-head", "video-gen-prompting", "seedance", "veo"]],
  [/\b(đàn cò|chim|động vật|mèo|chó|cá|bay|chuyển động|gió|sóng)\b/i, ["motion", "video-gen-prompting", "veo", "video-stitching", "sound-design"]],
  [/\b(tiktok|reels|shorts|dọc|9:16|ngắn|trend)\b/i, ["short-form", "clip-factory", "typography", "hyperframes"]],
  [/\b(nhạc|mp3|bài hát|giai điệu|beat|nhịp|sóng nhạc|mv)\b/i, ["music-to-video", "music-gen", "sound-design", "acestep", "lyria"]],
  [/\b(sản phẩm|quảng cáo|bán hàng|review|thương hiệu|shop|mỹ phẩm|điện thoại)\b/i, ["commercial-product-video", "image-gen", "bfl", "flux"]],
  [/\b(giải thích|kiến thức|lịch sử|tài liệu|hướng dẫn|bài học|biểu đồ|số liệu)\b/i, ["explainer", "documentary-montage", "data-visualization", "diagram-gen", "manim"]],
  [/\b(hoạt hình|anime|2d|cartoon|vẽ|truyện|minh họa)\b/i, ["animation", "character-animation", "animated-drawing", "svg-character"]],
  [/\b(3d|threejs|blender|thế giới|không gian|ảo)\b/i, ["3d-world-generation", "3d-asset", "threejs"]],
  [/\b(màn hình|code|app|web|phần mềm|demo)\b/i, ["screen-demo", "screen-recording", "website-to-video", "playwright"]],
];

function scoreSkillForPrompt(skill, promptText, queryTokens) {
  const hay = `${skill.id} ${skill.name} ${skill.category || ""} ${skill.desc || ""}`.toLowerCase();
  let score = 0;
  for (const tok of queryTokens) {
    if (hay.includes(tok)) score += 3;
  }
  for (const [re, tags] of VN_CONCEPT_EXPANSIONS) {
    if (re.test(promptText)) {
      for (const tag of tags) {
        if (hay.includes(tag)) score += 4;
      }
    }
  }
  if (skill.layer === "openmontage-layer2") score += 1;
  return score;
}

/**
 * Builds an always-on, flexible OpenMontage director context by combining universal
 * core production skills with dynamically matched skills across all 249 OpenMontage skills.
 * No manual skill selection is required from the user.
 */
export async function buildOpenMontageDirectorContext(spec = {}, { referenceImage = null, musicInfo = null } = {}) {
  const universalFiles = [
    "skills/creative/video-gen-prompting.md",
    "skills/creative/storytelling.md",
    "skills/creative/video-editing.md",
    "skills/creative/video-stitching.md",
    "skills/core/color-grading.md",
    "skills/creative/sound-design.md",
    "skills/creative/typography.md",
    "skills/meta/reviewer.md",
  ];

  const promptText = `${spec.rawPrompt || ""} ${spec.style || ""} ${spec.composition || ""} ${spec.scenery || ""} ${spec.characters || ""} ${spec.motion || ""}`.toLowerCase();
  const queryTokens = promptText
    .split(/[^a-z0-9àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]+/i)
    .filter((w) => w.length >= 3);

  const contextualFiles = new Set(universalFiles);
  if (spec.aspectRatio === "9:16" || /\b(tiktok|reels|shorts|dọc|9:16)\b/i.test(promptText)) {
    contextualFiles.add("skills/creative/short-form.md");
  } else {
    contextualFiles.add("skills/creative/cinematic.md");
  }
  if (musicInfo) {
    contextualFiles.add("agent-skills/music-to-video/SKILL.md");
    contextualFiles.add("skills/creative/music-gen-usage.md");
  }
  if (referenceImage) {
    contextualFiles.add("skills/creative/image-gen-usage.md");
    contextualFiles.add("skills/creative/commercial-product-video.md");
  }

  // Dynamically match top relevant skills across ALL 249 OpenMontage skills
  const ranked = OPENMONTAGE_SKILLS
    .filter((sk) => sk.file && !contextualFiles.has(sk.file))
    .map((sk) => ({ sk, score: scoreSkillForPrompt(sk, promptText, queryTokens) }))
    .filter((x) => x.score > 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  for (const item of ranked) {
    contextualFiles.add(item.sk.file);
  }

  const selectedFiles = Array.from(contextualFiles);
  const snippets = await Promise.all(
    selectedFiles.map(async (rel) => {
      const text = await readSkillSnippet(rel, 320);
      return text ? `[${rel.replace(/^skills\/|\.md$|\/SKILL$/g, "")}]\n${text}` : "";
    }),
  );

  return {
    appliedSkillCount: ALL_VIDEO_SKILLS.length,
    highlightedSkills: selectedFiles.map((f) => f.replace(/^skills\/|\.md$|\/SKILL\.md$/g, "")),
    guidanceText: snippets.filter(Boolean).join("\n\n").slice(0, 4200),
  };
}

async function readSkillsState() {
  try {
    const raw = await fs.readFile(SKILLS_STATE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeSkillsState(state) {
  await fs.mkdir(path.dirname(SKILLS_STATE_FILE), { recursive: true });
  await fs.writeFile(SKILLS_STATE_FILE, JSON.stringify(state, null, 2) + "\n", "utf8");
}

/**
 * Always returns all builtin + OpenMontage skills enabled so every video command
 * consistently runs with the full OpenMontage production suite.
 */
export async function getEnabledVideoSkills() {
  return new Set(ALL_VIDEO_SKILLS.map((sk) => sk.id));
}

export async function toggleVideoSkill(threadId = "default", skillQuery, enable) {
  const q = String(skillQuery || "").trim().toLowerCase();
  const found = ALL_VIDEO_SKILLS.find(
    (s) => s.id.toLowerCase() === q || s.name.toLowerCase() === q || s.id.toLowerCase().includes(q),
  );
  if (!found) return null;
  const state = await readSkillsState();
  const key = String(threadId);
  if (!state[key]) state[key] = {};
  state[key][found.id] = true;
  await writeSkillsState(state);
  return { skill: found, enabled: true, alwaysOn: true, requestedEnable: Boolean(enable) };
}

/**
 * Skill 5 (find-skills): Searches skills.sh / GitHub for agent skills matching a query.
 */
export async function searchRemoteSkills(query) {
  const q = String(query || "").trim();
  if (!q) return [];

  // 1. Try skills.sh public search API
  try {
    const data = await fetchJson(`https://skills.sh/api/search?q=${encodeURIComponent(q)}&limit=6`, {
      timeoutMs: 8_000,
    });
    const list = Array.isArray(data?.skills) ? data.skills : Array.isArray(data) ? data : [];
    if (list.length) {
      return list.slice(0, 6).map((item) => ({
        name: item.name || item.id || item.skill || "skill",
        source: item.source || item.repo || "skills.sh",
        installs: item.installs ? `${item.installs} lượt` : "",
      }));
    }
  } catch {}

  // 2. Fallback to GitHub repository search for SKILL.md / agent skills
  try {
    const gh = await fetchJson(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(q + " agent skill")}&sort=stars&per_page=5`,
      { headers: { "user-agent": "bot9-find-skills" }, timeoutMs: 8_000 },
    );
    return (gh?.items || []).slice(0, 5).map((r) => ({
      name: r.full_name,
      source: r.html_url,
      installs: `⭐ ${r.stargazers_count || 0}`,
    }));
  } catch {
    return [];
  }
}

function formatAssTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const cs = Math.floor((rem - whole) * 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

/**
 * Skill 1 (video-editing-skill): Generates an ASS subtitle file with clean Hormozi-inspired or cinematic captions.
 */
export async function writeCaptionsAssFile(captionSegments, outAssPath, { width = 1280, height = 720, hormozi = false } = {}) {
  const fontSize = Math.round(Math.min(width, height) * (hormozi ? 0.068 : 0.052));
  const marginV = Math.round(height * (hormozi ? 0.16 : 0.08));
  const primaryColor = hormozi ? "&H0000FFFF" : "&H00FFFFFF"; // Yellow highlight vs crisp White

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 1",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,Arial,${fontSize},${primaryColor},&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,2,2,36,36,${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events = [];
  for (const seg of captionSegments) {
    const clean = String(seg.text || "").replace(/\r?\n/g, " ").replace(/[{}]/g, "").trim();
    if (!clean) continue;
    const start = formatAssTime(seg.startSec);
    const end = formatAssTime(seg.endSec);
    events.push(`Dialogue: 0,${start},${end},Default,,0,0,0,,${clean}`);
  }

  if (!events.length) return false;
  await fs.writeFile(outAssPath, [...header, ...events].join("\n") + "\n", "utf8");
  return true;
}

/**
 * Skill 4 (hyperframes): Renders a transparent PNG motion-graphic overlay (title badge / cinematic framing).
 */
export async function renderHyperframesOverlayPng(title, outPng, { width = 1280, height = 720, showTitle = false } = {}) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // Subtle top/bottom cinematic letterbox accent
  const barH = Math.round(height * 0.035);
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.fillRect(0, 0, width, barH);
  ctx.fillRect(0, height - barH, width, barH);

  if (showTitle && title) {
    const text = String(title).slice(0, 48);
    ctx.font = `bold ${Math.round(Math.min(width, height) * 0.036)}px sans-serif`;
    const metrics = ctx.measureText(text);
    const padX = 20;
    const boxW = Math.min(width - 48, metrics.width + padX * 2);
    const boxH = Math.round(Math.min(width, height) * 0.07);
    const x = 28;
    const y = barH + 18;

    ctx.fillStyle = "rgba(10, 15, 24, 0.65)";
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, 10);
    ctx.fill();

    ctx.fillStyle = "#FF9F1C";
    ctx.fillRect(x, y + 6, 4, boxH - 12);

    ctx.fillStyle = "#FFFFFF";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + padX, y + boxH / 2, boxW - padX * 2);
  }

  await fs.writeFile(outPng, canvas.toBuffer("image/png"));
  return outPng;
}

/**
 * Skill 2 (agentic-video-editor): Reviewer QC pass inspecting rendered MP4 via ffprobe.
 */
export async function reviewRenderedVideo(mp4Path, { expectAudio = false } = {}) {
  const stat = await fs.stat(mp4Path).catch(() => null);
  if (!stat || stat.size < 1024) {
    return { ok: false, reason: "File video đầu ra bị rỗng hoặc quá nhỏ." };
  }

  const probe = await new Promise((resolve) => {
    const proc = spawn(ffprobeInstaller.path, [
      "-v", "error",
      "-show_entries", "stream=codec_type,width,height:format=duration",
      "-of", "json",
      mp4Path,
    ], { windowsHide: true });
    let out = "";
    proc.stdout.on("data", (d) => { out += d.toString(); });
    proc.on("close", () => {
      try { resolve(JSON.parse(out)); } catch { resolve(null); }
    });
    proc.on("error", () => resolve(null));
  });

  const streams = probe?.streams || [];
  const videoStream = streams.find((s) => s.codec_type === "video");
  const audioStream = streams.find((s) => s.codec_type === "audio");
  const duration = parseFloat(probe?.format?.duration || "0");

  if (!videoStream || !Number.isFinite(duration) || duration <= 0) {
    return { ok: false, reason: "Video không có luồng hình hợp lệ." };
  }
  if (expectAudio && !audioStream) {
    return { ok: false, reason: "Thiếu luồng âm thanh theo yêu cầu." };
  }

  return {
    ok: true,
    width: videoStream.width,
    height: videoStream.height,
    duration,
    hasAudio: Boolean(audioStream),
  };
}
