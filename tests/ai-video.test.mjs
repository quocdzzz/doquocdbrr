import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";

import {
  analyzeAudioBeats,
  extractVideoInputMedia,
  parseVideoUserSpec,
} from "../src/services/ai-video.js";
import {
  ALL_VIDEO_SKILLS,
  BUILTIN_VIDEO_SKILLS,
  OPENMONTAGE_SKILLS,
  buildOpenMontageDirectorContext,
  getEnabledVideoSkills,
  renderHyperframesOverlayPng,
  reviewRenderedVideo,
  toggleVideoSkill,
  writeCaptionsAssFile,
} from "../src/services/video-skills.js";
import { taoVideoCommand } from "../src/commands/ai-video.js";
import { COMMANDS, formatCommandHelp } from "../src/commands/index.js";
import { tempDir } from "../src/utils/io-json.js";

test("parseVideoUserSpec parses structured fields, aspect ratio, and optional dialogue", () => {
  const structured = parseVideoUserSpec(
    "phongcach: chân thật | bocuc: 9:16 dọc | canhvat: cánh đồng lúa chín vàng | nhanvat: cô gái áo dài | thoai: Chào buổi sáng",
  );
  assert.equal(structured.style, "chân thật");
  assert.equal(structured.aspectRatio, "9:16");
  assert.deepEqual(structured.dimensions, { width: 720, height: 1280, label: "9:16 dọc" });
  assert.equal(structured.scenery, "cánh đồng lúa chín vàng");
  assert.equal(structured.characters, "cô gái áo dài");
  assert.equal(structured.dialogue, "Chào buổi sáng");
  assert.equal(structured.hasExplicitDialogue, true);

  const noVoice = parseVideoUserSpec(
    "tạo cho tôi một video người giống người thật với bức ảnh này, với cánh đồng lúa chín vàng người chuyển động giống video thật",
  );
  assert.equal(noVoice.hasExplicitDialogue, false);
  assert.equal(noVoice.aspectRatio, "16:9");

  const musicWithVoice = parseVideoUserSpec(
    "hãy giúp tôi tạo video từ file nhạc này khớp với từng chuyển động, có lời đi kèm khi nói. phong cảnh ở một vùng quê",
  );
  assert.equal(musicWithVoice.hasExplicitDialogue, true);
});

test("extractVideoInputMedia detects quoted photo and quoted mp3", () => {
  const imgCtx = {
    message: {
      data: {
        quote: {
          cliMsgType: "chat.photo",
          attach: JSON.stringify({ hdUrl: "https://example.com/face.jpg" }),
        },
      },
    },
  };
  const imgRes = extractVideoInputMedia(imgCtx);
  assert.equal(imgRes?.kind, "image");
  assert.equal(imgRes?.url, "https://example.com/face.jpg");

  const mp3Ctx = {
    message: {
      data: {
        quote: {
          attach: JSON.stringify({
            title: "nhac_que_huong.mp3",
            params: JSON.stringify({ fileUrl: "https://example.com/files/track" }),
          }),
        },
      },
    },
  };
  const mp3Res = extractVideoInputMedia(mp3Ctx);
  assert.equal(mp3Res?.kind, "audio");
  assert.equal(mp3Res?.fileName, "nhac_que_huong.mp3");
  assert.equal(mp3Res?.url, "https://example.com/files/track");
});

test("analyzeAudioBeats segments a real audio file into beat-aligned sections", async () => {
  await fs.mkdir(tempDir, { recursive: true });
  const wavPath = path.join(tempDir, `test_beat_${Date.now()}.wav`);
  try {
    const gen = spawnSync(
      ffmpegInstaller.path,
      [
        "-y",
        "-f", "lavfi",
        "-i", "sine=frequency=440:duration=6",
        "-af", "volume='if(lt(mod(t,1),0.25),1.0,0.15)':eval=frame",
        wavPath,
      ],
      { windowsHide: true },
    );
    assert.equal(gen.status, 0);

    const info = await analyzeAudioBeats(wavPath, 6, 4);
    assert.equal(info.segments.length, 4);
    assert.ok(info.totalDuration >= 5.5 && info.totalDuration <= 6.5);
    assert.ok(info.beats.length >= 1, "Expected at least 1 detected beat peak");
    for (const seg of info.segments) {
      assert.ok(seg.duration >= 2.5);
      assert.ok(["calm", "medium", "high"].includes(seg.intensity));
    }
  } finally {
    await fs.rm(wavPath, { force: true }).catch(() => {});
  }
});

test("COMMANDS.taovideo, lyria, geminiimage, and voice are registered", async () => {
  assert.ok(COMMANDS.taovideo);
  assert.ok(COMMANDS.taovideo.aliases.includes("videonhac"));
  assert.equal(COMMANDS.truyenma, undefined);
  assert.ok(COMMANDS.lyria);
  assert.ok(COMMANDS.geminiimage.aliases.includes("anhai"));
  assert.ok(COMMANDS.voice.aliases.includes("giongnoi"));

  const voiceHelp = formatCommandHelp({ name: "voice", ...COMMANDS.voice }, "^");
  assert.match(voiceHelp, /HƯỚNG DẪN LỆNH: \^voice/);
  assert.match(voiceHelp, /Cách dùng:/);

  let failedMsg = "";
  await taoVideoCommand({
    prefix: "^",
    command: "videonhac",
    rest: "phong cảnh làng quê",
    message: { data: {} },
    ok: async () => {},
    fail: async (m) => { failedMsg = m; },
  });
  assert.match(failedMsg, /mp3/i);
});

test("All OpenMontage & builtin video skills are registered, always enabled, and produce valid artifacts", async () => {
  const ids = BUILTIN_VIDEO_SKILLS.map((s) => s.id);
  assert.deepEqual(ids, [
    "video-editing-skill",
    "agentic-video-editor",
    "remotion",
    "hyperframes",
    "find-skills",
  ]);
  assert.ok(OPENMONTAGE_SKILLS.length >= 240, `Expected >= 240 OpenMontage skills, got ${OPENMONTAGE_SKILLS.length}`);
  assert.equal(ALL_VIDEO_SKILLS.length, BUILTIN_VIDEO_SKILLS.length + OPENMONTAGE_SKILLS.length);

  const testThread = `test_thread_${Date.now()}`;
  const initial = await getEnabledVideoSkills(testThread);
  assert.equal(initial.size, ALL_VIDEO_SKILLS.length);

  // Even after attempting to toggle off, always-on OpenMontage skills remain active
  const toggleRes = await toggleVideoSkill(testThread, "hyperframes", false);
  assert.equal(toggleRes?.alwaysOn, true);
  assert.equal(toggleRes?.enabled, true);
  const afterOff = await getEnabledVideoSkills(testThread);
  assert.equal(afterOff.has("hyperframes"), true);
  assert.equal(afterOff.size, ALL_VIDEO_SKILLS.length);

  const directorCtx = await buildOpenMontageDirectorContext({ rawPrompt: "video tiktok 9:16", aspectRatio: "9:16" });
  assert.equal(directorCtx.appliedSkillCount, ALL_VIDEO_SKILLS.length);
  assert.ok(directorCtx.guidanceText.length > 200);

  const naturalSpec = parseVideoUserSpec(
    "tôi muốn tạo một video có một người nam đang đi giữa cánh đồng lúa chính vàng có một đàn cò trắng bay trên trời, trời đang hoàng hôn có mặt trời mọc lên từ khe núi",
  );
  assert.equal(naturalSpec.hasExplicitDialogue, false);
  const naturalCtx = await buildOpenMontageDirectorContext(naturalSpec);
  assert.equal(naturalCtx.appliedSkillCount, ALL_VIDEO_SKILLS.length);
  assert.ok(naturalCtx.highlightedSkills.includes("creative/cinematic"));
  assert.ok(naturalCtx.highlightedSkills.includes("core/color-grading"));
  assert.ok(naturalCtx.highlightedSkills.length >= 10);

  await fs.mkdir(tempDir, { recursive: true });
  const assPath = path.join(tempDir, `test_cap_${Date.now()}.ass`);
  const pngPath = path.join(tempDir, `test_hf_${Date.now()}.png`);
  const mp4Path = path.join(tempDir, `test_qc_${Date.now()}.mp4`);
  try {
    const wroteAss = await writeCaptionsAssFile(
      [{ startSec: 0, endSec: 2.5, text: "Xin chào đồng lúa chín vàng" }],
      assPath,
      { width: 1280, height: 720, hormozi: true },
    );
    assert.equal(wroteAss, true);
    const assText = await fs.readFile(assPath, "utf8");
    assert.match(assText, /Dialogue: 0,0:00:00\.00,0:00:02\.50/);

    await renderHyperframesOverlayPng("Đồng lúa Việt Nam", pngPath, { width: 1280, height: 720, showTitle: true });
    const pngStat = await fs.stat(pngPath);
    assert.ok(pngStat.size > 1000);

    const genMp4 = spawnSync(
      ffmpegInstaller.path,
      ["-y", "-f", "lavfi", "-i", "color=c=blue:s=320x240:d=1", "-c:v", "libx264", mp4Path],
      { windowsHide: true },
    );
    assert.equal(genMp4.status, 0);
    const qc = await reviewRenderedVideo(mp4Path, { expectAudio: false });
    assert.equal(qc.ok, true);
    assert.equal(qc.width, 320);
    assert.equal(qc.height, 240);

    let listOut = "";
    await taoVideoCommand({
      prefix: "^",
      command: "taovideo",
      rest: "skills",
      message: { threadId: testThread, data: {} },
      ok: async (m) => { listOut = m; },
      fail: async () => {},
    });
    assert.match(listOut, /video-editing-skill/);
    assert.match(listOut, /agentic-video-editor/);
    assert.match(listOut, /remotion/);
    assert.match(listOut, /hyperframes/);
    assert.match(listOut, /find-skills/);
  } finally {
    await fs.rm(assPath, { force: true }).catch(() => {});
    await fs.rm(pngPath, { force: true }).catch(() => {});
    await fs.rm(mp4Path, { force: true }).catch(() => {});
  }
});
