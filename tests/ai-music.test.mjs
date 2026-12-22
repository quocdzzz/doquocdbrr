import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { COMMANDS } from "../src/commands/index.js";
import {
  composeSunoSongPlan,
  generateGeminiMusic,
  generateSunoMusic,
  getVoiceBatch,
  inferVoiceNameFromDesc,
  parseMusicPromptSpec,
  pcmToWavBuffer,
  synthesizeVoiceSampleMp3,
  VOICE_SAMPLE_TEXT,
} from "../src/services/suno.js";

test("parseMusicPromptSpec parses free-form, structured fields, lyricsOnly, and instrumental", () => {
  const free = parseMusicPromptSpec("một bài pop buồn về mưa");
  assert.equal(free.prompt, "một bài pop buồn về mưa");
  assert.equal(free.instrumental, false);
  assert.equal(free.lyricsOnly, false);

  const structured = parseMusicPromptSpec(
    "title: Đêm Mưa | style: lofi chill, piano | lyrics: [Verse 1]\nHạt mưa rơi | instrumental: false",
  );
  assert.equal(structured.title, "Đêm Mưa");
  assert.equal(structured.style, "lofi chill, piano");
  assert.equal(structured.lyrics, "[Verse 1]\nHạt mưa rơi");
  assert.equal(structured.instrumental, false);

  const inst = parseMusicPromptSpec("instrumental nhạc thiền buổi sáng");
  assert.equal(inst.instrumental, true);
  assert.equal(inst.prompt, "nhạc thiền buổi sáng");

  const lyr = parseMusicPromptSpec("lyrics tình yêu học trò");
  assert.equal(lyr.lyricsOnly, true);
  assert.equal(lyr.prompt, "tình yêu học trò");

  const styleLyrics = parseMusicPromptSpec("lo-fi chill, piano - Đêm nay mưa rơi\nAnh nhớ em - rất nhiều");
  assert.equal(styleLyrics.style, "lo-fi chill, piano");
  assert.equal(styleLyrics.lyrics, "Đêm nay mưa rơi\nAnh nhớ em - rất nhiều");
  assert.equal(styleLyrics.instrumental, false);
});

test("composeSunoSongPlan uses Gemini JSON output and respects instrumental mode", async () => {
  const spec = parseMusicPromptSpec("nhạc ballad về biển đêm");
  const plan = await composeSunoSongPlan(spec, {
    hasGemini: true,
    askGeminiJsonImpl: async () => ({
      title: "Biển Đêm Lặng",
      style: "vietnamese pop ballad, acoustic piano, soft strings, 75 bpm",
      lyrics: "[Verse 1]\nSóng vỗ bờ cát trắng\n\n[Chorus]\nBiển đêm ru êm",
    }),
  });
  assert.equal(plan.title, "Biển Đêm Lặng");
  assert.match(plan.style, /ballad/i);
  assert.match(plan.lyrics, /\[Chorus\]/);
  assert.equal(plan.fromAi, true);

  const instPlan = await composeSunoSongPlan(parseMusicPromptSpec("instrumental lofi"), {
    hasGemini: false,
  });
  assert.equal(instPlan.instrumental, true);
  assert.equal(instPlan.lyrics, "");
});

test("generateSunoMusic submits and polls sunoapi v1 response", async () => {
  let calls = 0;
  const fakeFetch = async (url) => {
    calls += 1;
    if (url.endsWith("/api/v1/generate")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ code: 200, data: { taskId: "task_123" } }),
      };
    }
    if (url.includes("/api/v1/generate/record-info?taskId=task_123")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          code: 200,
          data: {
            status: calls === 2 ? "PENDING" : "SUCCESS",
            response: {
              sunoData: [
                {
                  id: "song_1",
                  title: "Mưa Sài Gòn",
                  audioUrl: "https://cdn.example.com/song_1.mp3",
                  imageUrl: "https://cdn.example.com/cover_1.jpg",
                  tags: "v-pop ballad, piano",
                  duration: 142,
                },
              ],
            },
          },
        }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const tracks = await generateSunoMusic(
    { title: "Mưa Sài Gòn", style: "v-pop ballad, piano", lyrics: "[Verse 1]\nMưa rơi", instrumental: false },
    {
      sunoConfig: { apiKey: "test-key-123456", baseUrl: "https://api.sunoapi.org", model: "V4", provider: "sunoapi" },
      fetchImpl: fakeFetch,
      pollIntervalMs: 5,
      maxWaitMs: 2000,
    },
  );

  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].title, "Mưa Sài Gòn");
  assert.equal(tracks[0].audioUrl, "https://cdn.example.com/song_1.mp3");
  assert.equal(tracks[0].durationSec, 142);
  assert.equal(calls, 3);
});

test("COMMANDS.taonhac is registered with suno alias", () => {
  assert.ok(COMMANDS.taonhac);
  assert.equal(COMMANDS.taonhac.cat, "ai");
  assert.ok(COMMANDS.taonhac.aliases.includes("suno"));
  assert.equal(typeof COMMANDS.taonhac.run, "function");
});

test("generateGeminiMusic renders a real MP3 file via TTS + FFmpeg beat fallback", async () => {
  const outMp3 = path.join(os.tmpdir(), `test_gem_music_${Date.now()}.mp3`);
  // 1 second of silent 16-bit 24kHz PCM
  const pcmBase64 = Buffer.alloc(24000 * 2).toString("base64");

  const fakeFetch = async (url) => {
    if (url.includes("lyria-")) {
      return { ok: false, status: 429 };
    }
    if (url.includes("gemini-2.5-flash-preview-tts")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: pcmBase64 } }],
              },
            },
          ],
        }),
      };
    }
    return { ok: false, status: 404 };
  };

  try {
    const res = await generateGeminiMusic(
      {
        title: "Đêm Mưa",
        style: "lo-fi chill, piano",
        lyrics: "[Verse 1]\nĐêm nay mưa rơi",
        instrumental: false,
      },
      outMp3,
      { key: "fake-gemini-key", fetchImpl: fakeFetch },
    );

    assert.equal(res.providerLabel, "AI VOCAL");
    assert.equal(res.model, "gemini-2.5-flash-preview-tts");
    const stat = await fs.stat(outMp3);
    assert.ok(stat.size > 10_000, `Expected MP3 > 10KB, got ${stat.size}`);
    const wav = pcmToWavBuffer(Buffer.alloc(100), 24000);
    assert.equal(wav.subarray(0, 4).toString("ascii"), "RIFF");
  } finally {
    await fs.unlink(outMp3).catch(() => {});
  }
});

test("getVoiceBatch paginates 4 voices per batch and synthesizeVoiceSampleMp3 renders MP3", async () => {
  const b0 = getVoiceBatch(0);
  const b1 = getVoiceBatch(1);
  assert.equal(b0.voices.length, 4);
  assert.equal(b1.voices.length, 4);
  assert.notEqual(b0.voices[0].id, b1.voices[0].id);
  assert.equal(VOICE_SAMPLE_TEXT, "xin chào, tôi là bot của Đỗ Quốc");

  assert.equal(inferVoiceNameFromDesc("giọng nam trầm ấm"), "Charon");
  assert.equal(inferVoiceNameFromDesc("giọng nữ ngọt ngào dịu dàng"), "Leda");

  const sampleMp3 = path.join(os.tmpdir(), `test_voice_sample_${Date.now()}.mp3`);
  const pcmBase64 = Buffer.alloc(24000 * 2).toString("base64");
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: pcmBase64 } }] } }],
    }),
  });

  try {
    await synthesizeVoiceSampleMp3("Charon", sampleMp3, { key: "fake-key", fetchImpl: fakeFetch });
    const stat = await fs.stat(sampleMp3);
    assert.ok(stat.size > 2000, `Expected sample MP3 > 2KB, got ${stat.size}`);
  } finally {
    await fs.unlink(sampleMp3).catch(() => {});
  }
});
