import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { COMMANDS } from "../src/commands/index.js";
import { renderVideoModelListImage } from "../src/utils/video-model-canvas.js";
import { renderCharacterListImage, renderTemplateVideoGridPreview } from "../src/utils/video-template-preview.js";
import {
  chonModelCommand,
  duyetMauCommand,
  handleVideoModelChoice,
  handleVideoTemplateFallbackChoice,
  isConfirmingVideoTemplateFallback,
  isPickingVideoModel,
  mauCommand,
  promptMauCommand,
  taoVdTheoMauCommand,
} from "../src/commands/video-template.js";
import {
  consumeVideoTemplateTrial,
  flushTemplateUploads,
  getFallbackModelInfo,
  isAquaAiConfigured,
  isVideoTemplateAquaAi,
  setVideoTemplateGenerator,
  setVideoTemplateModelFetcher,
  setVideoTemplateStorePath,
  setVideoTemplateUploader,
  setVideoTemplateWalletAdapter,
} from "../src/services/video-template.js";

function makeCtx({ rest = "", args = null, threadId = "group-1", uid = "user-1", isAdmin = true, isOwner = false, quote = null, attachments = null } = {}) {
  const replies = [];
  const computedArgs = args ?? (rest ? rest.trim().split(/\s+/) : []);
  return {
    prefix: "^",
    rest,
    args: computedArgs,
    uid,
    isAdmin,
    isOwner,
    message: {
      threadId,
      data: {
        uidFrom: uid,
        ...(quote ? { quote } : {}),
        ...(attachments ? { attachments } : {}),
      },
    },
    async ok(msg) {
      replies.push({ type: "ok", msg });
    },
    async fail(msg) {
      replies.push({ type: "fail", msg });
    },
    replies,
  };
}

test("COMMANDS.mau, COMMANDS.promptmau, COMMANDS.taovdtheomau, COMMANDS.duyetmau, and COMMANDS.chonmodel are registered", () => {
  assert.equal(typeof COMMANDS.mau?.run, "function");
  assert.equal(typeof COMMANDS.promptmau?.run, "function");
  assert.equal(typeof COMMANDS.taovdtheomau?.run, "function");
  assert.equal(typeof COMMANDS.duyetmau?.run, "function");
  assert.equal(typeof COMMANDS.chonmodel?.run, "function");
});

test("^mau receives links and tagged files with auto-incrementing indices", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  setVideoTemplateGenerator(null);
  const uploadedInputs = [];
  setVideoTemplateUploader(async (input) => {
    uploadedInputs.push(input);
    return { videoId: `vid-${uploadedInputs.length}` };
  });

  try {
    const emptyCtx = makeCtx({ rest: "" });
    await mauCommand(emptyCtx);
    assert.equal(emptyCtx.replies[0].type, "fail");

    const ctx1 = makeCtx({ rest: "https://example.com/sample1.mp4" });
    await mauCommand(ctx1);
    assert.deepEqual(ctx1.replies[0], {
      type: "ok",
      msg: "Đã nhận mẫu 1: https://example.com/sample1.mp4",
    });

    const ctx2 = makeCtx({
      rest: "",
      quote: {
        cliMsgType: "chat.video.msg",
        attach: JSON.stringify({
          title: "dance_template.mp4",
          fileUrl: "https://zalo.example/dance_template.mp4",
        }),
      },
    });
    await mauCommand(ctx2);
    assert.deepEqual(ctx2.replies[0], {
      type: "ok",
      msg: "Đã nhận mẫu 2: dance_template.mp4",
    });
    await flushTemplateUploads();
    assert.equal(uploadedInputs.length, 2);

    // ^mau add with link
    const ctxAdd = makeCtx({ rest: "add https://example.com/sample3.mp4" });
    await mauCommand(ctxAdd);
    assert.deepEqual(ctxAdd.replies[0], {
      type: "ok",
      msg: "Đã nhận mẫu 3: https://example.com/sample3.mp4",
    });

    // ^mau remove 2
    const ctxRem = makeCtx({ rest: "remove 2" });
    await mauCommand(ctxRem);
    assert.deepEqual(ctxRem.replies[0], {
      type: "ok",
      msg: "Đã xoá Mẫu 2: dance_template.mp4",
    });

    // ^mau remove non-existent
    const ctxRemMissing = makeCtx({ rest: "remove 99" });
    await mauCommand(ctxRemMissing);
    assert.equal(ctxRemMissing.replies[0].type, "fail");
    const imgPath = await renderVideoModelListImage({
      models: [
        { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false },
        { id: "kling-30-pro-v3", label: "Kling 3 Pro V3", credits: 32.8, free: false },
      ],
      activeId: "kling-30-pro-v3",
      defaultId: "kling-30-std-v3",
      prefix: "^",
    });
    const imgBuf = await fs.readFile(imgPath);
    assert.equal(imgBuf.subarray(0, 4).toString("hex"), "89504e47");
    await fs.rm(imgPath, { force: true });
  } finally {
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("^taovdtheomau selects template by index, increments character index, and calls API hook", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  const apiCalls = [];
  setVideoTemplateUploader(async (input) => ({ videoId: `vid-up-${input.url}` }));
  setVideoTemplateGenerator(async (payload) => {
    apiCalls.push(payload);
    return { videoUrl: "https://cdn.example/out.mp4" };
  });

  try {
    // Before any template exists
    const noTplCtx = makeCtx({
      quote: {
        cliMsgType: "chat.photo",
        attach: JSON.stringify({ hdUrl: "https://zalo.example/char1.jpg" }),
      },
    });
    await taoVdTheoMauCommand(noTplCtx);
    assert.equal(noTplCtx.replies[0].type, "fail");

    // Add 2 templates
    await mauCommand(makeCtx({ rest: "https://example.com/m1.mp4" }));
    await mauCommand(makeCtx({ rest: "https://example.com/m2.mp4" }));
    await flushTemplateUploads();

    // Missing character image
    const noImgCtx = makeCtx({ rest: "1" });
    await taoVdTheoMauCommand(noImgCtx);
    assert.equal(noImgCtx.replies[0].type, "fail");

    // Non-existent template number
    const badIdxCtx = makeCtx({
      rest: "99",
      quote: {
        cliMsgType: "chat.photo",
        attach: JSON.stringify({ hdUrl: "https://zalo.example/char1.jpg" }),
      },
    });
    await taoVdTheoMauCommand(badIdxCtx);
    assert.equal(badIdxCtx.replies[0].type, "fail");

    // Valid call specifying Mẫu 1
    const c1 = makeCtx({
      rest: "1",
      quote: {
        cliMsgType: "chat.photo",
        attach: JSON.stringify({ hdUrl: "https://zalo.example/char1.jpg" }),
      },
    });
    await taoVdTheoMauCommand(c1);
    assert.equal(
      c1.replies[0].msg,
      "Đang tạo video cho nhân vật 1 dựa trên Mẫu 1... Vui lòng đợi trong giây lát!",
    );
    assert.equal(apiCalls.length, 1);
    assert.equal(apiCalls[0].characterIndex, 1);
    assert.equal(apiCalls[0].template.index, 1);
    assert.equal(apiCalls[0].template.bovitonVideoId, "vid-up-https://example.com/m1.mp4");

    // Valid call without index (defaults to latest Mẫu 2) and character increments to 2
    const c2 = makeCtx({
      rest: "",
      quote: {
        cliMsgType: "chat.photo",
        attach: JSON.stringify({ hdUrl: "https://zalo.example/char2.jpg" }),
      },
    });
    await taoVdTheoMauCommand(c2);
    assert.equal(
      c2.replies[0].msg,
      "Đang tạo video cho nhân vật 2 dựa trên Mẫu 2... Vui lòng đợi trong giây lát!",
    );
    assert.equal(apiCalls.length, 2);
    assert.equal(apiCalls[1].characterIndex, 2);
    assert.equal(apiCalls[1].template.index, 2);
    const imgPath = await renderVideoModelListImage({
      models: [
        { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false },
        { id: "kling-30-pro-v3", label: "Kling 3 Pro V3", credits: 32.8, free: false },
      ],
      activeId: "kling-30-pro-v3",
      defaultId: "kling-30-std-v3",
      prefix: "^",
    });
    const imgBuf = await fs.readFile(imgPath);
    assert.equal(imgBuf.subarray(0, 4).toString("hex"), "89504e47");
    await fs.rm(imgPath, { force: true });
  } finally {
    setVideoTemplateGenerator(null);
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("non-admin users get 1 free trial of ^mau + ^taovdtheomau and require ^duyetmau approval afterwards", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  setVideoTemplateUploader(async () => ({ videoId: "vid-1" }));
  setVideoTemplateGenerator(async () => ({ videoUrl: "https://cdn.example/out.mp4" }));

  const targetUid = "123456789012345";
  const imgQuote = {
    cliMsgType: "chat.photo",
    attach: JSON.stringify({ hdUrl: "https://zalo.example/char.jpg" }),
  };

  try {
    // 1st ^mau succeeds (free trial)
    const m1 = makeCtx({ rest: "https://example.com/m1.mp4", uid: targetUid, isAdmin: false });
    await mauCommand(m1);
    assert.equal(m1.replies[0].type, "ok");

    // 2nd ^mau fails without admin approval
    const m2 = makeCtx({ rest: "https://example.com/m2.mp4", uid: targetUid, isAdmin: false });
    await mauCommand(m2);
    assert.equal(m2.replies[0].type, "fail");

    // 1st ^taovdtheomau succeeds (free trial)
    const v1 = makeCtx({ rest: "1", uid: targetUid, isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(v1);
    assert.equal(v1.replies[0].type, "ok");

    // 2nd ^taovdtheomau fails without admin approval
    const v2 = makeCtx({ rest: "1", uid: targetUid, isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(v2);
    assert.equal(v2.replies[0].type, "fail");

    // Non-admin cannot approve
    const badApprove = makeCtx({ rest: targetUid, uid: targetUid, isAdmin: false });
    await duyetMauCommand(badApprove);
    assert.equal(badApprove.replies[0].type, "fail");

    // Admin approves targetUid
    const approveCtx = makeCtx({ rest: targetUid, uid: "999999999", isAdmin: true });
    await duyetMauCommand(approveCtx);
    assert.equal(approveCtx.replies[0].type, "ok");

    // Now targetUid can use ^mau and ^taovdtheomau again
    const m3 = makeCtx({ rest: "https://example.com/m2.mp4", uid: targetUid, isAdmin: false });
    await mauCommand(m3);
    assert.equal(m3.replies[0].type, "ok");

    const v3 = makeCtx({ rest: "1", uid: targetUid, isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(v3);
    assert.equal(v3.replies[0].type, "ok");

    // Admin revokes approval
    const revokeCtx = makeCtx({ rest: `remove ${targetUid}`, uid: "999999999", isAdmin: true });
    await duyetMauCommand(revokeCtx);
    assert.equal(revokeCtx.replies[0].type, "ok");

    const v4 = makeCtx({ rest: "1", uid: targetUid, isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(v4);
    assert.equal(v4.replies[0].type, "fail");
    const imgPath = await renderVideoModelListImage({
      models: [
        { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false },
        { id: "kling-30-pro-v3", label: "Kling 3 Pro V3", credits: 32.8, free: false },
      ],
      activeId: "kling-30-pro-v3",
      defaultId: "kling-30-std-v3",
      prefix: "^",
    });
    const imgBuf = await fs.readFile(imgPath);
    assert.equal(imgBuf.subarray(0, 4).toString("hex"), "89504e47");
    await fs.rm(imgPath, { force: true });
  } finally {
    setVideoTemplateGenerator(null);
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("^promptmau saves shared prompt and passes it to ^taovdtheomau", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  const apiCalls = [];
  setVideoTemplateUploader(async () => ({ videoId: "vid-1" }));
  setVideoTemplateGenerator(async (payload) => {
    apiCalls.push(payload);
    return { videoUrl: "https://cdn.example/out.mp4" };
  });

  try {
    await mauCommand(makeCtx({ rest: "https://example.com/m1.mp4" }));

    const pCtx = makeCtx({ rest: "giữ nguyên bối cảnh, nhân vật mặc áo đỏ" });
    await promptMauCommand(pCtx);
    assert.deepEqual(pCtx.replies[0], {
      type: "ok",
      msg: "Đã nhận Prompt chung: giữ nguyên bối cảnh, nhân vật mặc áo đỏ",
    });

    const c1 = makeCtx({
      rest: "1",
      quote: {
        cliMsgType: "chat.photo",
        attach: JSON.stringify({ hdUrl: "https://zalo.example/char1.jpg" }),
      },
    });
    await taoVdTheoMauCommand(c1);
    assert.equal(apiCalls[0].prompt, "giữ nguyên bối cảnh, nhân vật mặc áo đỏ");

    // Inline prompt overrides shared prompt
    const c2 = makeCtx({
      rest: "1 nền phố đêm",
      quote: {
        cliMsgType: "chat.photo",
        attach: JSON.stringify({ hdUrl: "https://zalo.example/char2.jpg" }),
      },
    });
    await taoVdTheoMauCommand(c2);
    assert.equal(apiCalls[1].prompt, "nền phố đêm");

    // Clear shared prompt
    const offCtx = makeCtx({ rest: "off" });
    await promptMauCommand(offCtx);
    assert.deepEqual(offCtx.replies[0], {
      type: "ok",
      msg: "Đã xoá Prompt chung.",
    });
    const imgPath = await renderVideoModelListImage({
      models: [
        { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false },
        { id: "kling-30-pro-v3", label: "Kling 3 Pro V3", credits: 32.8, free: false },
      ],
      activeId: "kling-30-pro-v3",
      defaultId: "kling-30-std-v3",
      prefix: "^",
    });
    const imgBuf = await fs.readFile(imgPath);
    assert.equal(imgBuf.subarray(0, 4).toString("hex"), "89504e47");
    await fs.rm(imgPath, { force: true });
  } finally {
    setVideoTemplateGenerator(null);
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("non-admin users get 1 free trial of ^mau + ^taovdtheomau and require ^duyetmau approval afterwards", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  setVideoTemplateUploader(async () => ({ videoId: "vid-1" }));
  setVideoTemplateGenerator(async () => ({ videoUrl: "https://cdn.example/out.mp4" }));

  const targetUid = "123456789012345";
  const imgQuote = {
    cliMsgType: "chat.photo",
    attach: JSON.stringify({ hdUrl: "https://zalo.example/char.jpg" }),
  };

  try {
    // 1st ^mau succeeds (free trial)
    const m1 = makeCtx({ rest: "https://example.com/m1.mp4", uid: targetUid, isAdmin: false });
    await mauCommand(m1);
    assert.equal(m1.replies[0].type, "ok");

    // 2nd ^mau fails without admin approval
    const m2 = makeCtx({ rest: "https://example.com/m2.mp4", uid: targetUid, isAdmin: false });
    await mauCommand(m2);
    assert.equal(m2.replies[0].type, "fail");

    // 1st ^taovdtheomau succeeds (free trial)
    const v1 = makeCtx({ rest: "1", uid: targetUid, isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(v1);
    assert.equal(v1.replies[0].type, "ok");

    // 2nd ^taovdtheomau fails without admin approval
    const v2 = makeCtx({ rest: "1", uid: targetUid, isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(v2);
    assert.equal(v2.replies[0].type, "fail");

    // Non-admin cannot approve
    const badApprove = makeCtx({ rest: targetUid, uid: targetUid, isAdmin: false });
    await duyetMauCommand(badApprove);
    assert.equal(badApprove.replies[0].type, "fail");

    // Admin approves targetUid
    const approveCtx = makeCtx({ rest: targetUid, uid: "999999999", isAdmin: true });
    await duyetMauCommand(approveCtx);
    assert.equal(approveCtx.replies[0].type, "ok");

    // Now targetUid can use ^mau and ^taovdtheomau again
    const m3 = makeCtx({ rest: "https://example.com/m2.mp4", uid: targetUid, isAdmin: false });
    await mauCommand(m3);
    assert.equal(m3.replies[0].type, "ok");

    const v3 = makeCtx({ rest: "1", uid: targetUid, isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(v3);
    assert.equal(v3.replies[0].type, "ok");

    // Admin revokes approval
    const revokeCtx = makeCtx({ rest: `remove ${targetUid}`, uid: "999999999", isAdmin: true });
    await duyetMauCommand(revokeCtx);
    assert.equal(revokeCtx.replies[0].type, "ok");

    const v4 = makeCtx({ rest: "1", uid: targetUid, isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(v4);
    assert.equal(v4.replies[0].type, "fail");
    const imgPath = await renderVideoModelListImage({
      models: [
        { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false },
        { id: "kling-30-pro-v3", label: "Kling 3 Pro V3", credits: 32.8, free: false },
      ],
      activeId: "kling-30-pro-v3",
      defaultId: "kling-30-std-v3",
      prefix: "^",
    });
    const imgBuf = await fs.readFile(imgPath);
    assert.equal(imgBuf.subarray(0, 4).toString("hex"), "89504e47");
    await fs.rm(imgPath, { force: true });
  } finally {
    setVideoTemplateGenerator(null);
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("^taovdtheomau reports default model error and switches to kling-30-pro only after user agrees", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  const apiCalls = [];
  setVideoTemplateUploader(async () => ({ videoId: "vid-1" }));
  setVideoTemplateGenerator(async (payload) => {
    apiCalls.push(payload);
    if (!payload.profileId) {
      throw new Error("Model kling-30-std đang bảo trì");
    }
    return { videoUrl: "https://cdn.example/kling-pro-out.mp4" };
  });

  try {
    const threadId = "group-fallback-1";
    const uid = "user-fallback-1";
    await mauCommand(makeCtx({ rest: "https://example.com/sample.mp4", threadId, uid }));
    await flushTemplateUploads();

    const imgQuote = {
      cliMsgType: "chat.photo",
      attach: JSON.stringify({ href: "https://zalo.example/char.jpg" }),
    };

    // 1. Default model fails -> reports error and asks confirmation, does NOT run kling-30-pro yet
    const failCtx = makeCtx({ rest: "1", threadId, uid, quote: imgQuote });
    await taoVdTheoMauCommand(failCtx);
    assert.equal(apiCalls.length, 1);
    assert.equal(apiCalls[0].profileId, undefined);
    const fallback = getFallbackModelInfo();
    assert.equal(failCtx.replies[1].type, "fail");
    assert.match(failCtx.replies[1].msg, /Model mặc định gặp lỗi: Model kling-30-std đang bảo trì/);
    assert.ok(failCtx.replies[1].msg.includes(fallback.label));

    // Unrelated text should not trigger confirmation
    assert.equal(isConfirmingVideoTemplateFallback(null, failCtx.message, "hello"), false);
    assert.equal(isConfirmingVideoTemplateFallback(null, failCtx.message, "đồng ý"), true);

    // 2. User declines -> cancels without calling API
    const declineCtx = makeCtx({ rest: "không", threadId, uid });
    await handleVideoTemplateFallbackChoice(declineCtx, "không");
    assert.equal(apiCalls.length, 1);
    assert.equal(declineCtx.replies[0].type, "ok");
    assert.match(declineCtx.replies[0].msg, /Đã huỷ/);

    // 3. Trigger error again, then user agrees -> runs with fallback profile
    const failCtx2 = makeCtx({ rest: "1", threadId, uid, quote: imgQuote });
    await taoVdTheoMauCommand(failCtx2);
    assert.equal(apiCalls.length, 2);

    const agreeCtx = makeCtx({ rest: "đồng ý", threadId, uid });
    assert.equal(isConfirmingVideoTemplateFallback(null, agreeCtx.message, "đồng ý"), true);
    await handleVideoTemplateFallbackChoice(agreeCtx, "đồng ý");
    assert.equal(apiCalls.length, 3);
    assert.equal(apiCalls[2].profileId, fallback.profileId);
    assert.equal(agreeCtx.replies[1].type, "ok");
    assert.match(agreeCtx.replies[1].msg, /https:\/\/cdn\.example\/kling-pro-out\.mp4/);
    const imgPath = await renderVideoModelListImage({
      models: [
        { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false },
        { id: "kling-30-pro-v3", label: "Kling 3 Pro V3", credits: 32.8, free: false },
      ],
      activeId: "kling-30-pro-v3",
      defaultId: "kling-30-std-v3",
      prefix: "^",
    });
    const imgBuf = await fs.readFile(imgPath);
    assert.equal(imgBuf.subarray(0, 4).toString("hex"), "89504e47");
    await fs.rm(imgPath, { force: true });
  } finally {
    setVideoTemplateGenerator(null);
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("^chonmodel lists models, persists user selection via reply or direct arg, and ^taovdtheomau uses it", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  const apiCalls = [];
  setVideoTemplateUploader(async () => ({ videoId: "vid-1" }));
  setVideoTemplateGenerator(async (payload) => {
    apiCalls.push(payload);
    return { videoUrl: "https://cdn.example/custom-model.mp4" };
  });
  setVideoTemplateModelFetcher(async () => [
    { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false, prompt: true },
    { id: "kling-30-pro-v3", label: "Kling 3 Pro V3", credits: 32.8, free: false, prompt: true },
  ]);

  try {
    assert.equal(isVideoTemplateAquaAi(), false);
    assert.equal(isAquaAiConfigured(), true);

    const threadId = "group-model-1";
    const uid = "user-model-1";
    await mauCommand(makeCtx({ rest: "https://example.com/sample.mp4", threadId, uid }));
    await flushTemplateUploads();

    // 1. ^chonmodel lists models and awaits number reply
    const listCtx = makeCtx({ rest: "", threadId, uid });
    await chonModelCommand(listCtx);
    assert.equal(listCtx.replies[0].type, "ok");
    assert.match(listCtx.replies[0].msg, /Kling 3 Standard V3/);
    assert.match(listCtx.replies[0].msg, /Kling 3 Pro V3/);

    assert.equal(isPickingVideoModel(null, listCtx.message, "99"), false);
    assert.equal(isPickingVideoModel(null, listCtx.message, "2"), true);

    // 2. Reply "2" selects kling-30-pro-v3 and guides user to ^mau & ^taovdtheomau
    const pickCtx = makeCtx({ rest: "2", threadId, uid });
    await handleVideoModelChoice(pickCtx, "2");
    assert.equal(pickCtx.replies[0].type, "ok");
    assert.match(pickCtx.replies[0].msg, /kling-30-pro-v3/);
    assert.match(pickCtx.replies[0].msg, /\^mau/);
    assert.match(pickCtx.replies[0].msg, /\^taovdtheomau/);

    // 3. ^taovdtheomau uses the selected model (both reply image and inline image link)
    const imgQuote = {
      cliMsgType: "chat.photo",
      attach: JSON.stringify({ href: "https://zalo.example/char.jpg" }),
    };
    await taoVdTheoMauCommand(makeCtx({ rest: "1", threadId, uid, quote: imgQuote }));
    assert.equal(apiCalls.length, 1);
    assert.equal(apiCalls[0].profileId, "kling-30-pro-v3");

    await taoVdTheoMauCommand(makeCtx({ rest: "1 https://zalo.example/char-link.jpg áo đỏ", threadId, uid }));
    assert.equal(apiCalls.length, 2);
    assert.equal(apiCalls[1].profileId, "kling-30-pro-v3");
    assert.equal(apiCalls[1].character.url, "https://zalo.example/char-link.jpg");
    assert.equal(apiCalls[1].prompt, "áo đỏ");

    // 4. ^chonmodel default resets back to system default
    const resetCtx = makeCtx({ rest: "default", threadId, uid });
    await chonModelCommand(resetCtx);
    assert.equal(resetCtx.replies[0].type, "ok");

    await taoVdTheoMauCommand(makeCtx({ rest: "1", threadId, uid, quote: imgQuote }));
    assert.equal(apiCalls.length, 3);
    assert.equal(apiCalls[2].profileId, undefined);
    const imgPath = await renderVideoModelListImage({
      models: [
        { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false },
        { id: "kling-30-pro-v3", label: "Kling 3 Pro V3", credits: 32.8, free: false },
      ],
      activeId: "kling-30-pro-v3",
      defaultId: "kling-30-std-v3",
      prefix: "^",
    });
    const imgBuf = await fs.readFile(imgPath);
    assert.equal(imgBuf.subarray(0, 4).toString("hex"), "89504e47");
    await fs.rm(imgPath, { force: true });
  } finally {
    setVideoTemplateModelFetcher(null);
    setVideoTemplateGenerator(null);
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("per-Zalo-UID wallet isolates balances, deducts on success, blocks overspending, and refunds on failure", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  const wallets = new Map([
    ["user-a", 30_000],
    ["user-b", 500_000],
  ]);
  setVideoTemplateWalletAdapter({
    async getBalance(uid) {
      return wallets.get(uid) || 0;
    },
    async adjustBalance(uid, amount) {
      const cur = wallets.get(uid) || 0;
      const next = cur + amount;
      if (next < 0) throw Object.assign(new Error("Số dư không đủ."), { code: "INSUFFICIENT", balance: cur });
      wallets.set(uid, next);
      return next;
    },
  });
  setVideoTemplateModelFetcher(async () => [
    { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false, prompt: true },
  ]);
  setVideoTemplateUploader(async () => ({ videoId: "vid-1" }));

  let shouldFail = false;
  setVideoTemplateGenerator(async () => {
    if (shouldFail) throw new Error("API error");
    return { videoUrl: "https://cdn.example/ok.mp4" };
  });

  try {
    const threadId = "group-wallet-1";
    await mauCommand(makeCtx({ rest: "https://example.com/sample.mp4", threadId, uid: "admin-1", isAdmin: true }));
    await flushTemplateUploads();

    const imgQuote = {
      cliMsgType: "chat.photo",
      attach: JSON.stringify({ href: "https://zalo.example/char.jpg" }),
    };

    // 1. User A (30,000đ) creates 1 video costing 24,600đ -> balance becomes 5,400đ; User B untouched (500,000đ)
    const a1 = makeCtx({ rest: "1", threadId, uid: "user-a", isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(a1);
    assert.equal(wallets.get("user-a"), 5_400);
    assert.equal(wallets.get("user-b"), 500_000);

    // 2. User A (5,400đ) consumes 1 free trial on 2nd call -> balance still 5,400đ
    const a2 = makeCtx({ rest: "1", threadId, uid: "user-a", isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(a2);
    assert.equal(wallets.get("user-a"), 5_400);

    // 3. User A (5,400đ, trial used) is BLOCKED from spending User B's 500,000đ
    const a3 = makeCtx({ rest: "1", threadId, uid: "user-a", isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(a3);
    assert.equal(a3.replies[0].type, "fail");
    assert.match(a3.replies[0].msg, /Số dư tài khoản của bạn không đủ/);
    assert.equal(wallets.get("user-b"), 500_000);

    // 4. User B fails video generation -> 24,600đ is refunded back to User B (remains 500,000đ)
    shouldFail = true;
    const b1 = makeCtx({ rest: "1", threadId, uid: "user-b", isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(b1);
    assert.equal(wallets.get("user-b"), 500_000);
    assert.match(b1.replies[1].msg, /Đã hoàn lại/);
  } finally {
    setVideoTemplateWalletAdapter(null);
    setVideoTemplateModelFetcher(null);
    setVideoTemplateGenerator(null);
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("^taovdtheomau suggests best affordable model when balance is insufficient for default model and runs only after user agrees", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  const wallets = new Map([
    ["user-15k", 15_000],
    ["user-22k", 22_000],
  ]);
  setVideoTemplateWalletAdapter({
    async getBalance(uid) {
      return wallets.get(uid) || 0;
    },
    async adjustBalance(uid, amount) {
      const cur = wallets.get(uid) || 0;
      const next = cur + amount;
      if (next < 0) throw Object.assign(new Error("Số dư không đủ."), { code: "INSUFFICIENT", balance: cur });
      wallets.set(uid, next);
      return next;
    },
  });
  setVideoTemplateModelFetcher(async () => [
    { id: "kling-26-b", label: "Kling 2.6", credits: 13.6, free: false, prompt: true },
    { id: "kling-26-pro-b", label: "Kling 2.6 Pro", credits: 21.8, free: false, prompt: true },
    { id: "kling-30-std-v3", label: "Kling 3 Standard V3", credits: 24.6, free: false, prompt: true },
  ]);
  setVideoTemplateUploader(async () => ({ videoId: "vid-1" }));

  const apiCalls = [];
  setVideoTemplateGenerator(async (payload) => {
    apiCalls.push(payload);
    return { videoUrl: "https://cdn.example/affordable.mp4" };
  });

  try {
    const threadId = "group-affordable-1";
    await mauCommand(makeCtx({ rest: "https://example.com/sample.mp4", threadId, uid: "admin-1", isAdmin: true }));
    await flushTemplateUploads();

    const imgQuote = {
      cliMsgType: "chat.photo",
      attach: JSON.stringify({ href: "https://zalo.example/char.jpg" }),
    };

    // Consume free trial for user-15k first (costs 0)
    await consumeVideoTemplateTrial("user-15k", "video");

    // 1. user-15k (15,000đ) cannot afford kling-30-std-v3 (24,600đ) -> suggests Kling 2.6 (13,600đ)
    const suggestCtx = makeCtx({ rest: "1", threadId, uid: "user-15k", isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(suggestCtx);
    assert.equal(apiCalls.length, 0);
    assert.equal(wallets.get("user-15k"), 15_000);
    assert.equal(suggestCtx.replies[0].type, "ok");
    assert.match(suggestCtx.replies[0].msg, /Đề xuất model phù hợp/);
    assert.match(suggestCtx.replies[0].msg, /Kling 2\.6/);
    assert.match(suggestCtx.replies[0].msg, /Bạn có đồng ý/);

    assert.equal(isConfirmingVideoTemplateFallback(null, suggestCtx.message, "đồng ý"), true);
    assert.equal(isConfirmingVideoTemplateFallback(null, suggestCtx.message, "không"), true);

    // 2. User declines -> cancels without deducting or calling API
    const declineCtx = makeCtx({ rest: "không", threadId, uid: "user-15k", isAdmin: false });
    await handleVideoTemplateFallbackChoice(declineCtx, "không");
    assert.equal(apiCalls.length, 0);
    assert.equal(wallets.get("user-15k"), 15_000);
    assert.equal(declineCtx.replies[0].type, "ok");
    assert.match(declineCtx.replies[0].msg, /Đã huỷ/);

    // 3. Trigger suggestion again, then user agrees -> deducts 13,600đ and uses kling-26-b
    const suggestCtx2 = makeCtx({ rest: "1 nền phố", threadId, uid: "user-15k", isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(suggestCtx2);
    assert.equal(apiCalls.length, 0);

    const agreeCtx = makeCtx({ rest: "đồng ý", threadId, uid: "user-15k", isAdmin: false });
    await handleVideoTemplateFallbackChoice(agreeCtx, "đồng ý");
    assert.equal(apiCalls.length, 1);
    assert.equal(apiCalls[0].profileId, "kling-26-b");
    assert.equal(apiCalls[0].prompt, "nền phố");
    assert.equal(wallets.get("user-15k"), 1_400);
    assert.equal(agreeCtx.replies[1].type, "ok");
    assert.match(agreeCtx.replies[1].msg, /https:\/\/cdn\.example\/affordable\.mp4/);

    // 4. user-22k (22,000đ) gets suggested Kling 2.6 Pro (21,800đ) as best match
    await consumeVideoTemplateTrial("user-22k", "video");
    const suggest22k = makeCtx({ rest: "1", threadId, uid: "user-22k", isAdmin: false, quote: imgQuote });
    await taoVdTheoMauCommand(suggest22k);
    assert.equal(suggest22k.replies[0].type, "ok");
    assert.match(suggest22k.replies[0].msg, /Kling 2\.6 Pro/);
  } finally {
    setVideoTemplateWalletAdapter(null);
    setVideoTemplateModelFetcher(null);
    setVideoTemplateGenerator(null);
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("^mau list builds 1 miniature-grid video and ^taovdtheomau list sends 1 miniature collage image", async () => {
  const { createCanvas } = await import("canvas");
  const { default: ffmpeg } = await import("fluent-ffmpeg");
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "bot9-vt-preview-"));
  setVideoTemplateStorePath(path.join(tmpDir, "templates.json"));
  setVideoTemplateUploader(async () => ({ videoId: "vid-1" }));
  setVideoTemplateGenerator(async () => ({ videoUrl: "https://cdn.example/out.mp4" }));

  const makeSamplePng = async (filePath, color) => {
    const c = createCanvas(120, 160);
    const ctx = c.getContext("2d");
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 120, 160);
    await fs.writeFile(filePath, c.toBuffer("image/png"));
    return filePath;
  };

  const makeSampleMp4 = async (pngPath, mp4Path) => {
    await new Promise((resolve, reject) => {
      ffmpeg()
        .input(pngPath)
        .inputOptions(["-loop", "1", "-t", "1"])
        .outputOptions(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "15", "-an"])
        .on("end", resolve)
        .on("error", reject)
        .save(mp4Path);
    });
    return mp4Path;
  };

  try {
    const png1 = await makeSamplePng(path.join(tmpDir, "t1.png"), "#cc3344");
    const png2 = await makeSamplePng(path.join(tmpDir, "t2.png"), "#3388cc");
    const vid1 = await makeSampleMp4(png1, path.join(tmpDir, "t1.mp4"));
    const vid2 = await makeSampleMp4(png2, path.join(tmpDir, "t2.mp4"));

    // 1. Test renderTemplateVideoGridPreview directly with 2 videos + 1 missing video
    const preview = await renderTemplateVideoGridPreview(
      [
        { index: 1, label: "Mẫu 1", url: vid1 },
        { index: 2, label: "Mẫu 2", url: vid2 },
        { index: 3, label: "Mẫu 3", url: path.join(tmpDir, "missing.mp4") },
      ],
      { maxDurationSec: 2 },
    );
    assert.ok(preview?.filePath);
    assert.equal(preview.downloadedCount, 2);
    assert.equal(preview.totalCount, 3);
    const mp4Stat = await fs.stat(preview.filePath);
    assert.ok(mp4Stat.size > 1000);
    await fs.rm(preview.filePath, { force: true });

    // 2. Test renderCharacterListImage directly
    const charImgPath = await renderCharacterListImage([
      { index: 1, templateIndex: 1, url: png1 },
      { index: 2, templateIndex: 2, url: png2 },
    ]);
    const collageBuf = await fs.readFile(charImgPath);
    assert.equal(collageBuf.subarray(0, 4).toString("hex"), "89504e47");
    await fs.rm(charImgPath, { force: true });

    // 3. Test ^mau list fallback to text when videos cannot be downloaded
    await mauCommand(makeCtx({ rest: "https://example.com/v1.mp4" }));
    await flushTemplateUploads();
    const listCtxText = makeCtx({ rest: "list" });
    await mauCommand(listCtxText);
    assert.equal(listCtxText.replies[0].type, "ok");
    assert.match(listCtxText.replies[0].msg, /Mẫu 1/);

    // 4. Test ^taovdtheomau list before and after creating videos (over local HTTP)
    const emptyCharListCtx = makeCtx({ rest: "list" });
    await taoVdTheoMauCommand(emptyCharListCtx);
    assert.equal(emptyCharListCtx.replies[0].type, "ok");
    assert.match(emptyCharListCtx.replies[0].msg, /Chưa có ảnh nhân vật nào/);

    const http = await import("node:http");
    const { netOptions } = await import("../src/services/net-safe.js");
    const prevAllowPrivate = netOptions.allowPrivateHosts;
    netOptions.allowPrivateHosts = true;
    const png1Buf = await fs.readFile(png1);
    const png2Buf = await fs.readFile(png2);
    const server = http.createServer((req, res) => {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(req.url === "/char2.png" ? png2Buf : png1Buf);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    try {
      await taoVdTheoMauCommand(
        makeCtx({
          rest: "1",
          quote: { cliMsgType: "chat.photo", attach: JSON.stringify({ hdUrl: `http://127.0.0.1:${port}/char1.png` }) },
        }),
      );
      await taoVdTheoMauCommand(
        makeCtx({
          rest: "1",
          quote: { cliMsgType: "chat.photo", attach: JSON.stringify({ hdUrl: `http://127.0.0.1:${port}/char2.png` }) },
        }),
      );

      const sentMessages = [];
      const charListCtx = makeCtx({ rest: "list" });
      charListCtx.api = {
        async sendMessage(payload, threadId, type) {
          sentMessages.push({ payload, threadId, type });
        },
      };
      await taoVdTheoMauCommand(charListCtx);
      assert.equal(sentMessages.length, 1);
      assert.ok(Array.isArray(sentMessages[0].payload.attachments));
      assert.equal(sentMessages[0].payload.attachments.length, 1);
      assert.match(sentMessages[0].payload.msg, /2 ảnh nhân vật/);
    } finally {
      netOptions.allowPrivateHosts = prevAllowPrivate;
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    setVideoTemplateGenerator(null);
    setVideoTemplateUploader(null);
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
