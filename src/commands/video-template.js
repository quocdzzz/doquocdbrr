import {
  addVideoTemplate,
  addVideoTemplateCharacter,
  adjustUserWalletBalance,
  approveVideoTemplateUser,
  checkVideoTemplateAccess,
  consumeVideoTemplateTrial,
  downloadTemplateVideoToFile,
  extractCharacterImage,
  extractTemplateInput,
  generateVideoFromTemplate,
  getAquaAiActionCost,
  getAquaAiTokenBalance,
  getBovitonCredits,
  getDefaultVideoTemplateModelId,
  getFallbackModelInfo,
  getSharedPrompt,
  getUserVideoTemplateModel,
  getUserWalletBalance,
  getVideoTemplate,
  hasCustomVideoTemplateGenerator,
  hasCustomWalletAdapter,
  isVideoTemplateAquaAi,
  listApprovedVideoTemplateUsers,
  listAvailableVideoTemplateModels,
  listVideoTemplateCharacters,
  listVideoTemplates,
  nextCharacterIndex,
  parseTemplateAndPromptArgs,
  removeVideoTemplate,
  revokeVideoTemplateUser,
  setSharedPrompt,
  setUserVideoTemplateModel,
  startBackgroundTemplateUpload,
} from "../services/video-template.js";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { sendLocalVideoViaZalo } from "../services/net-safe.js";
import { sendTransferQr } from "../services/payment-qr.js";
import { readConfig } from "../utils/io-json.js";
import { formatMoney } from "../utils/money.js";
import { deleteFile } from "../utils/util.js";
import { renderVideoModelListImage } from "../utils/video-model-canvas.js";
import { renderCharacterListImage, renderTemplateVideoGridPreview } from "../utils/video-template-preview.js";
import { targetOf } from "./index.js";

/**
 * ^mau [add|remove <số>|list] <link hoặc reply vào file/video mẫu>
 * Lưu hoặc xoá video mẫu với số thứ tự tăng dần (Mẫu 1, Mẫu 2...).
 */
export async function mauCommand(ctx) {
  const threadId = String(ctx.message?.threadId || "default");
  const raw = String(ctx.rest || "").trim();

  if (/^(?:list|ds|danhsach)$/i.test(raw)) {
    const templates = await listVideoTemplates(threadId);
    if (!templates.length) {
      return ctx.ok(`Chưa có mẫu nào. Gửi ${ctx.prefix}mau add <link hoặc reply video mẫu> để thêm nhé!`);
    }
    const lines = templates.map((t) => `• Mẫu ${t.index}: ${t.label}`);
    const caption = `Danh sách mẫu đã lưu (${templates.length}):\n${lines.join("\n")}`;

    if (typeof ctx.api?.sendVideo === "function") {
      let previewPath = "";
      try {
        const preview = await renderTemplateVideoGridPreview(templates, {
          downloadVideoFn: downloadTemplateVideoToFile,
        });
        if (preview?.filePath) {
          previewPath = preview.filePath;
          await sendLocalVideoViaZalo(ctx, previewPath, { caption });
          return;
        }
      } catch (err) {
        console.error("[mauCommand:list] Render/send preview video failed, falling back to text:", err?.message || err);
      } finally {
        if (previewPath) deleteFile(previewPath);
      }
    }

    return ctx.ok(caption);
  }

  const removeMatch = /^(?:remove|del|delete|xoa)(?:\s+(.*))?$/i.exec(raw);
  if (removeMatch) {
    const arg = String(removeMatch[1] || "").trim();
    const numMatch = /^(?:m[aẫ]u\s*)?#?(\d+)$/i.exec(arg);
    if (!numMatch) {
      return ctx.fail(`Bạn vui lòng nhập số thứ tự mẫu cần xoá! (Ví dụ: ${ctx.prefix}mau remove 1)`);
    }
    const targetIndex = Number.parseInt(numMatch[1], 10);
    const removed = await removeVideoTemplate(threadId, targetIndex);
    if (!removed) {
      return ctx.fail(`Không tìm thấy Mẫu ${targetIndex} để xoá.`);
    }
    return ctx.ok(`Đã xoá Mẫu ${removed.index}: ${removed.label}`);
  }

  const addMatch = /^(?:add|them)(?:\s+([\s\S]*))?$/i.exec(raw);
  const effectiveRest = addMatch ? String(addMatch[1] || "").trim() : raw;
  const input = extractTemplateInput(ctx, effectiveRest);
  if (!input) {
    return ctx.fail(`Bạn vui lòng nhập link hoặc reply vào file/video mẫu nhé! (Ví dụ: ${ctx.prefix}mau add https://...)`);
  }

  const access = await checkVideoTemplateAccess(ctx, "mau");
  if (!access.allowed) {
    return ctx.fail("Bạn đã dùng hết 1 lượt trải nghiệm miễn phí cho lệnh mẫu! Vui lòng thuê/liên hệ Admin phê duyệt để tiếp tục dùng.");
  }

  const saved = await addVideoTemplate(threadId, input, ctx.uid);
  if (access.reason === "trial") {
    await consumeVideoTemplateTrial(ctx.uid, "mau");
  }
  startBackgroundTemplateUpload(threadId, saved);
  return ctx.ok(`Đã nhận mẫu ${saved.index}: ${saved.label}`);
}

/**
 * ^promptmau <nội dung prompt | off>
 * Lưu Prompt chung áp dụng cho video tạo theo mẫu.
 */
export async function promptMauCommand(ctx) {
  const threadId = String(ctx.message?.threadId || "default");
  const raw = String(ctx.rest || "").trim();

  if (!raw) {
    const current = await getSharedPrompt(threadId);
    if (!current) {
      return ctx.ok(`Chưa có Prompt chung. Nhập: ${ctx.prefix}promptmau <mô tả> (vd: ${ctx.prefix}promptmau giữ nguyên bối cảnh, nhân vật mặc áo đỏ)`);
    }
    return ctx.ok(`Prompt chung hiện tại: ${current}\n(Dùng "${ctx.prefix}promptmau off" để xoá)`);
  }

  if (/^(?:off|xoa|clear|huy|none)$/i.test(raw)) {
    await setSharedPrompt(threadId, "");
    return ctx.ok("Đã xoá Prompt chung.");
  }

  const saved = await setSharedPrompt(threadId, raw);
  return ctx.ok(`Đã nhận Prompt chung: ${saved}`);
}

const FALLBACK_CONFIRM_TTL_MS = 5 * 60_000;
const pendingFallbackStore = new Map();
const pendingMotionConfirmStore = new Map();
const pendingAffordableModelStore = new Map();
const AGREE_RE = /^(?:co|có|dong y|đồng ý|ok|oke|okay|yes|y|chuyen|chuyển|lam|làm|tiep tuc|tiếp tục|trien|triển|duyet|duyệt)$/i;
const DECLINE_RE = /^(?:khong|không|k|ko|huy|huỷ|cancel|no|n|thoi|thôi|bo|bỏ)$/i;

function fallbackKey(api, message) {
  const botId = String(api?.getBotId?.() || "main");
  const threadId = String(message?.threadId || "default");
  const uid = String(message?.data?.uidFrom || "unknown");
  return `${botId}:${threadId}:${uid}`;
}

function normalizeConfirmText(raw = "") {
  return String(raw || "").trim().replace(/[.!?]+$/g, "").trim();
}

function getActivePendingEntry(store, api, message) {
  const key = fallbackKey(api, message);
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > FALLBACK_CONFIRM_TTL_MS) {
    store.delete(key);
    return null;
  }
  return { key, entry };
}

function getActivePendingFallback(api, message) {
  return getActivePendingEntry(pendingFallbackStore, api, message);
}

function sanitizeErrorMessage(error) {
  const raw = error?.message || String(error || "Lỗi không xác định");
  return raw
    .replace(/https?:\/\/[^\s)]+/gi, "hệ thống")
    .replace(/\b(?:autovideo\.tech|bovitonai\.shop|motionaistudio\.cloud|aquaai\.vn|BOVITON\s*AI|BOVITON|MotionAIStudio|Aqua\s*AI|MeoMeo|DogKi|Wink)\b/gi, "hệ thống")
    .replace(/\bcoins?\b/gi, "token");
}

async function deliverGeneratedVideo(ctx, result, { template, character, characterIndex }) {
  if (result?.filePath) {
    try {
      await sendLocalVideoViaZalo(ctx, result.filePath, {
        caption: `Đã tạo xong video cho nhân vật ${characterIndex} dựa trên Mẫu ${template.index}!`,
        coverUrl: character.url || null,
        totalSize: result.totalSize || 0,
        cacheKey: result.jobId ? `boviton:${result.jobId}` : null,
      });
    } finally {
      deleteFile(result.filePath);
    }
  } else if (result?.videoUrl) {
    await ctx.ok(`Đã tạo xong video cho nhân vật ${characterIndex} dựa trên Mẫu ${template.index}: ${result.videoUrl}`);
  } else if (result?.message) {
    await ctx.ok(result.message);
  }
}

/** Checks if a non-command message is a confirmation reply for video-template cost, affordable model, or fallback model. */
export function isConfirmingVideoTemplateFallback(api, message, raw = "") {
  const active =
    getActivePendingEntry(pendingAffordableModelStore, api, message) ||
    getActivePendingEntry(pendingMotionConfirmStore, api, message) ||
    getActivePendingFallback(api, message);
  if (!active) return false;
  const text = normalizeConfirmText(raw);
  if (!text) return false;
  return AGREE_RE.test(text) || DECLINE_RE.test(text);
}

const VND_PER_CREDIT = 1000;

async function getModelCostInfo(profileId = "") {
  const targetId = String(profileId || getDefaultVideoTemplateModelId()).trim();
  let models = [];
  try {
    models = await listAvailableVideoTemplateModels();
  } catch {}
  const found = models.find((m) => m.id === targetId);
  const credits = Number(found?.credits);
  const safeCredits = Number.isFinite(credits) && credits > 0 ? credits : 24.6;
  return {
    id: targetId,
    label: found?.label || targetId,
    credits: safeCredits,
    costVnd: Math.ceil(safeCredits * VND_PER_CREDIT),
    models,
  };
}

function findBestAffordableModel(models = [], balance = 0, excludeId = "") {
  const candidates = [];
  for (const m of models) {
    if (!m || !m.id || m.id === excludeId) continue;
    const credits = Number(m.credits);
    if (!Number.isFinite(credits) || credits <= 0) continue;
    const costVnd = Math.ceil(credits * VND_PER_CREDIT);
    if (costVnd <= balance) {
      candidates.push({
        id: String(m.id),
        label: String(m.label || m.id),
        credits,
        costVnd,
      });
    }
  }
  candidates.sort((a, b) => b.costVnd - a.costVnd);
  return candidates[0] || null;
}

async function executeVideoTemplateJob(ctx, { template, character, prompt, threadId, access, chargedCostVnd = 0, modelLabel = "", profileId = "" }) {
  const userProfileId = profileId || (await getUserVideoTemplateModel(ctx.uid));
  let deductedVnd = 0;

  if (chargedCostVnd > 0) {
    try {
      await adjustUserWalletBalance(ctx.uid, -chargedCostVnd, "buy", {
        name: ctx.name || "",
        note: `Tạo video theo Mẫu ${template.index} (${modelLabel || userProfileId || "mặc định"})`,
      });
      deductedVnd = chargedCostVnd;
    } catch (err) {
      if (err?.code === "INSUFFICIENT") {
        return ctx.fail(`💸 Số dư của bạn không đủ (hiện có ${formatMoney(err.balance || 0)}, cần ${formatMoney(chargedCostVnd)}). Gõ ${ctx.prefix}naptien để nạp thêm nhé!`);
      }
      return ctx.fail(`Không thể trừ số dư ví: ${sanitizeErrorMessage(err)}`);
    }
  }

  if (access?.reason === "trial") {
    await consumeVideoTemplateTrial(ctx.uid, "video");
  }

  const characterIndex = await nextCharacterIndex(threadId);
  const costNotice = deductedVnd > 0 ? ` (Đã trừ ${formatMoney(deductedVnd)})` : "";
  await ctx.ok(`Đang tạo video cho nhân vật ${characterIndex} dựa trên Mẫu ${template.index}...${costNotice} Vui lòng đợi trong giây lát!`);

  try {
    const result = await generateVideoFromTemplate({
      template,
      character,
      characterIndex,
      prompt,
      threadId,
      ...(userProfileId ? { profileId: userProfileId } : {}),
      ctx,
    });
    await addVideoTemplateCharacter(threadId, {
      index: characterIndex,
      url: character?.url || "",
      fileName: character?.fileName || "",
      templateIndex: template?.index || 0,
      createdBy: ctx.uid,
    });
    await deliverGeneratedVideo(ctx, result, { template, character, characterIndex });
  } catch (error) {
    let refundNote = "";
    if (deductedVnd > 0) {
      try {
        await adjustUserWalletBalance(ctx.uid, deductedVnd, "refund", {
          name: ctx.name || "",
          note: `Hoàn tiền tạo video lỗi Mẫu ${template.index}`,
        });
        refundNote = `\n💰 Đã hoàn lại ${formatMoney(deductedVnd)} vào ví của bạn.`;
      } catch {}
    }
    const errMsg = sanitizeErrorMessage(error);
    const fallback = getFallbackModelInfo();
    pendingFallbackStore.set(fallbackKey(ctx.api, ctx.message), {
      template,
      character,
      characterIndex,
      prompt,
      threadId,
      fallbackProfileId: fallback.profileId,
      fallbackLabel: fallback.label,
      at: Date.now(),
    });
    return ctx.fail(
      `⚠️ Model mặc định gặp lỗi: ${errMsg}${refundNote}\n👉 Bạn có muốn chuyển sang model ${fallback.label} để tạo lại video cho nhân vật ${characterIndex} (Mẫu ${template.index}) không?\nTrả lời "đồng ý" (hoặc "có" / "ok") để tiếp tục, hoặc "không" / "huỷ" để bỏ qua.`,
    );
  }
}

/** Handles the user's yes/no reply for video-template cost confirmation, affordable model suggestion, or fallback model. */
export async function handleVideoTemplateFallbackChoice(ctx, raw = "") {
  const pendingAffordable = getActivePendingEntry(pendingAffordableModelStore, ctx.api, ctx.message);
  if (pendingAffordable) {
    const { key, entry } = pendingAffordable;
    pendingAffordableModelStore.delete(key);

    const text = normalizeConfirmText(raw);
    if (DECLINE_RE.test(text)) {
      return ctx.ok(`Đã huỷ tạo video theo Mẫu ${entry.template.index}.`);
    }
    if (!AGREE_RE.test(text)) return;

    return executeVideoTemplateJob(ctx, entry);
  }

  const pendingCost = getActivePendingEntry(pendingMotionConfirmStore, ctx.api, ctx.message);
  if (pendingCost) {
    const { key, entry } = pendingCost;
    pendingMotionConfirmStore.delete(key);

    const text = normalizeConfirmText(raw);
    if (DECLINE_RE.test(text)) {
      return ctx.ok(`Đã huỷ tạo video theo Mẫu ${entry.template.index}.`);
    }
    if (!AGREE_RE.test(text)) return;

    return executeVideoTemplateJob(ctx, entry);
  }

  const active = getActivePendingFallback(ctx.api, ctx.message);
  if (!active) return;
  const { key, entry } = active;
  pendingFallbackStore.delete(key);

  const text = normalizeConfirmText(raw);
  const fallbackLabel = entry.fallbackLabel || getFallbackModelInfo().label;
  if (DECLINE_RE.test(text)) {
    return ctx.ok(`Đã huỷ chuyển sang model ${fallbackLabel}.`);
  }
  if (!AGREE_RE.test(text)) return;

  await ctx.ok(`Đang tạo lại video cho nhân vật ${entry.characterIndex} dựa trên Mẫu ${entry.template.index} bằng model ${fallbackLabel}...`);

  try {
    const result = await generateVideoFromTemplate({
      template: entry.template,
      character: entry.character,
      characterIndex: entry.characterIndex,
      prompt: entry.prompt,
      threadId: entry.threadId,
      profileId: entry.fallbackProfileId,
      ctx,
    });
    await addVideoTemplateCharacter(entry.threadId, {
      index: entry.characterIndex,
      url: entry.character?.url || "",
      fileName: entry.character?.fileName || "",
      templateIndex: entry.template?.index || 0,
      createdBy: ctx.uid,
    });
    await deliverGeneratedVideo(ctx, result, entry);
  } catch (error) {
    const errMsg = sanitizeErrorMessage(error);
    return ctx.fail(`Model ${fallbackLabel} cũng gặp lỗi: ${errMsg}`);
  }
}

/**
 * ^taovdtheomau [số thứ tự mẫu] [prompt...] (reply ảnh nhân vật)
 * Ghép ảnh nhân vật vào video mẫu đã chọn theo số thứ tự.
 */
export async function taoVdTheoMauCommand(ctx) {
  const threadId = String(ctx.message?.threadId || "default");
  const raw = String(ctx.rest || "").trim();

  if (/^(?:list|ds|danhsach)$/i.test(raw)) {
    const characters = await listVideoTemplateCharacters(threadId);
    if (!characters.length) {
      return ctx.ok(`Chưa có ảnh nhân vật nào được tạo. Hãy dùng ${ctx.prefix}taovdtheomau [số mẫu] (reply ảnh) để tạo nhé!`);
    }
    const lines = characters.map((c) => `• Nhân vật #${c.index}${c.templateIndex ? ` (Mẫu ${c.templateIndex})` : ""}: ${c.fileName || c.url || "ảnh"}`);
    const textMessage = `Danh sách ảnh đã tạo (${characters.length}):\n${lines.join("\n")}`;

    if (typeof ctx.api?.sendMessage === "function") {
      let imagePath = "";
      try {
        imagePath = await renderCharacterListImage(characters);
        await sendMessageImageNotQuote(
          ctx.api,
          { message: `🖼️ Tổng hợp ${characters.length} ảnh nhân vật bạn đã tạo (phiên bản thu nhỏ).` },
          ctx.message.threadId,
          imagePath,
          300000,
          true,
          false,
          ctx.message.type,
        );
        return;
      } catch (err) {
        console.error("[taoVdTheoMauCommand:list] Render/send image failed, falling back to text:", err?.message || err);
      } finally {
        if (imagePath) deleteFile(imagePath);
      }
    }

    return ctx.ok(textMessage);
  }

  const templates = await listVideoTemplates(threadId);
  if (!templates.length) {
    return ctx.fail(`Chưa có mẫu nào được lưu! Bạn hãy dùng ${ctx.prefix}mau <link hoặc reply file mẫu> trước nhé.`);
  }

  const { index: requestedIndex, prompt: rawInlinePrompt } = parseTemplateAndPromptArgs(raw);

  const template = await getVideoTemplate(threadId, requestedIndex);
  if (!template) {
    return ctx.fail(`Không tìm thấy Mẫu ${requestedIndex}. Hiện có ${templates.length} mẫu (từ 1 đến ${templates.length}).`);
  }

  const character = extractCharacterImage(ctx);
  if (!character) {
    return ctx.fail(`Bạn vui lòng gửi hoặc reply (tag) vào ảnh / file ảnh / link ảnh nhân vật cần tạo nhé! (Ví dụ: reply ảnh + ${ctx.prefix}taovdtheomau ${template.index})`);
  }

  const inlinePrompt = character.fromRest && character.url
    ? rawInlinePrompt.replace(character.url, "").trim()
    : rawInlinePrompt;

  const prompt = inlinePrompt || (await getSharedPrompt(threadId));
  const access = await checkVideoTemplateAccess(ctx, "video");
  let chargedCostVnd = 0;
  let modelLabel = "";

  if (!ctx.isAdmin && !ctx.isOwner && (!hasCustomVideoTemplateGenerator() || hasCustomWalletAdapter())) {
    const userProfileId = await getUserVideoTemplateModel(ctx.uid);
    const modelInfo = await getModelCostInfo(userProfileId);
    modelLabel = modelInfo.label;
    const balance = await getUserWalletBalance(ctx.uid).catch(() => 0);

    if (balance >= modelInfo.costVnd) {
      chargedCostVnd = modelInfo.costVnd;
    } else if (access.reason !== "trial") {
      const suggested = findBestAffordableModel(modelInfo.models, balance, modelInfo.id);
      if (suggested) {
        const key = fallbackKey(ctx.api, ctx.message);
        pendingFallbackStore.delete(key);
        pendingMotionConfirmStore.delete(key);
        pendingAffordableModelStore.set(key, {
          template,
          character,
          prompt,
          threadId,
          access,
          chargedCostVnd: suggested.costVnd,
          modelLabel: suggested.label,
          profileId: suggested.id,
          at: Date.now(),
        });
        return ctx.ok([
          `💸 Số dư tài khoản của bạn không đủ để tạo video bằng model ${modelInfo.label} (${formatMoney(modelInfo.costVnd)}).`,
          `• Số dư hiện tại: ${formatMoney(balance)}`,
          `👉 Đề xuất model phù hợp với số dư của bạn: ${suggested.label} (${formatMoney(suggested.costVnd)} / lần).`,
          `Bạn có đồng ý tạo video bằng model ${suggested.label} không?`,
          `Trả lời "đồng ý" (hoặc "có" / "ok") để tiếp tục, hoặc "không" / "huỷ" để bỏ qua (hoặc gõ ${ctx.prefix}naptien để nạp thêm).`,
        ].join("\n"));
      }
      return ctx.fail(
        `💸 Số dư tài khoản của bạn không đủ để tạo video bằng model ${modelInfo.label}.\n• Số dư của bạn: ${formatMoney(balance)}\n• Chi phí 1 lần: ${formatMoney(modelInfo.costVnd)}\n👉 Gõ ${ctx.prefix}naptien để nạp tiền vào ví riêng của bạn!`,
      );
    }
  } else if (!access.allowed) {
    return ctx.fail("Bạn đã dùng hết 1 lượt trải nghiệm miễn phí! Vui lòng thuê/liên hệ Admin phê duyệt để tiếp tục tạo video theo mẫu.");
  }

  if (!hasCustomVideoTemplateGenerator() && isVideoTemplateAquaAi()) {
    const { tokens, duration } = await getAquaAiActionCost("motion");
    const key = fallbackKey(ctx.api, ctx.message);
    pendingFallbackStore.delete(key);
    pendingMotionConfirmStore.set(key, {
      template,
      character,
      prompt,
      threadId,
      access,
      tokens,
      duration,
      at: Date.now(),
    });
    return ctx.ok(
      `💰 Tạo video theo Mẫu ${template.index} (${duration}s) cần ${tokens} token.\nTrả lời "đồng ý" (hoặc "có" / "ok") để bắt đầu tạo, hoặc "không" / "huỷ" để bỏ qua.`,
    );
  }

  return executeVideoTemplateJob(ctx, { template, character, prompt, threadId, access, chargedCostVnd, modelLabel });
}

/**
 * ^duyetmau [@tag | uid | reply] | ^duyetmau remove <@tag|uid> | ^duyetmau list
 * Admin phê duyệt quyền dùng ^mau & ^taovdtheomau sau lượt trải nghiệm miễn phí.
 */
export async function duyetMauCommand(ctx) {
  if (!ctx.isAdmin && !ctx.isOwner) {
    return ctx.fail("Chỉ Admin mới có quyền phê duyệt lệnh này.");
  }

  const raw = String(ctx.rest || "").trim();
  const sub = String(ctx.args?.[0] || "").toLowerCase();

  if (/^(?:list|ds|danhsach)$/i.test(raw)) {
    const users = await listApprovedVideoTemplateUsers();
    if (!users.length) {
      return ctx.ok(`Chưa có tài khoản nào được phê duyệt.\nDuyệt: ${ctx.prefix}duyetmau @tag | Gỡ: ${ctx.prefix}duyetmau remove @tag`);
    }
    const lines = users.map((u, i) => `${i + 1}. ${u.name || u.uid} (${u.uid})`);
    return ctx.ok(`DANH SÁCH ĐÃ PHÊ DUYỆT (${users.length}):\n${lines.join("\n")}`);
  }

  const isRemove = ["remove", "xoa", "huy", "del", "delete"].includes(sub);
  const hasSub = isRemove || ["add", "them"].includes(sub);
  let target = targetOf(ctx, hasSub ? 1 : 0);
  if (!target && ctx.message?.data?.quote?.ownerId) {
    target = { uid: String(ctx.message.data.quote.ownerId), name: "" };
  }

  if (!target) {
    if (!raw) {
      const users = await listApprovedVideoTemplateUsers();
      if (!users.length) {
        return ctx.ok(`Chưa có tài khoản nào được phê duyệt.\nDuyệt: ${ctx.prefix}duyetmau @tag (hoặc reply tin nhắn / nhập UID)\nGỡ: ${ctx.prefix}duyetmau remove @tag`);
      }
      const lines = users.map((u, i) => `${i + 1}. ${u.name || u.uid} (${u.uid})`);
      return ctx.ok(`DANH SÁCH ĐÃ PHÊ DUYỆT (${users.length}):\n${lines.join("\n")}`);
    }
    return ctx.fail(`Hãy @tag, reply tin nhắn hoặc nhập UID cần ${isRemove ? "huỷ duyệt" : "phê duyệt"}!`);
  }

  if (isRemove) {
    const res = await revokeVideoTemplateUser(target.uid);
    if (!res.wasApproved) {
      return ctx.fail(`Tài khoản ${target.name || target.uid} chưa được phê duyệt trước đó.`);
    }
    return ctx.ok(`Đã huỷ phê duyệt quyền dùng lệnh mẫu của ${target.name || target.uid}.`);
  }

  await approveVideoTemplateUser(target.uid, {
    approvedBy: ctx.uid,
    name: target.name,
  });
  return ctx.ok(`Đã phê duyệt quyền dùng lệnh mẫu & tạo video theo mẫu cho ${target.name || target.uid}!`);
}

const TOKEN_TOPUP_PACKAGES = [
  { id: "starter_v2", name: "Trải Nghiệm", tokens: 15, amount: 30_000, price: "30.000đ", tag: "" },
  { id: "creator", name: "Sáng Tạo", tokens: 100, amount: 100_000, price: "100.000đ", tag: "Phổ biến" },
  { id: "studio", name: "Chuyên Nghiệp", tokens: 525, amount: 500_000, price: "500.000đ", tag: "Tiết kiệm 5%" },
  { id: "pro-studio", name: "Cao Cấp", tokens: 1100, amount: 1_000_000, price: "1.000.000đ", tag: "Tiết kiệm 10%" },
];
const pendingTokenPackageStore = new Map();

async function sendTokenPackageQr(ctx, pkg) {
  const cfg = readConfig() || {};
  const bank = cfg.bank || {};
  if (!bank.bankCode || !bank.accountNumber) {
    return ctx.fail("Chưa cấu hình tài khoản ngân hàng nhận nạp token.");
  }

  const prefix = String(bank.prefix || "NAP").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const cleanUid = String(ctx.uid || "").replace(/\D/g, "") || "0000";
  const content = `${prefix}${cleanUid}`;

  await sendTransferQr(ctx, bank, {
    amount: pkg.amount,
    content,
    title: `⚡ NẠP VÍ TẠO VIDEO — GÓI ${pkg.name.toUpperCase()} (${pkg.price})`,
    footer: `Quét mã QR để nạp ${pkg.price} vào đúng tài khoản Zalo của bạn (nội dung: ${content}).`,
  });
}

/** Checks if a non-command message is a package selection (1-4 or cancel) after ^naptoken. */
export function isPickingTokenPackage(api, message, raw = "") {
  const active = getActivePendingEntry(pendingTokenPackageStore, api, message);
  if (!active) return false;
  const text = normalizeConfirmText(raw);
  return /^[1-4]$/.test(text) || DECLINE_RE.test(text);
}

/** Handles the user's package choice (1-4 or cancel) for ^naptoken. */
export async function handleTokenPackageChoice(ctx, raw = "") {
  const active = getActivePendingEntry(pendingTokenPackageStore, ctx.api, ctx.message);
  if (!active) return;
  const { key } = active;
  pendingTokenPackageStore.delete(key);

  const text = normalizeConfirmText(raw);
  if (DECLINE_RE.test(text)) {
    return ctx.ok("Đã huỷ chọn gói nạp token.");
  }
  const idx = Number(text);
  const pkg = TOKEN_TOPUP_PACKAGES[idx - 1];
  if (!pkg) return;

  return sendTokenPackageQr(ctx, pkg);
}

/**
 * ^naptoken [1-4]
 * Hiển thị số dư & danh sách gói nạp token để người dùng chọn (1-4), không cho tự nhập số tuỳ ý.
 */
export async function napTokenCommand(ctx) {
  const raw = String(ctx.rest || "").trim();

  if (!raw) {
    try {
      if (isVideoTemplateAquaAi()) {
        const [{ tokens }, videoCost, motionCost] = await Promise.all([
          getAquaAiTokenBalance(),
          getAquaAiActionCost("video"),
          getAquaAiActionCost("motion"),
        ]);
        pendingTokenPackageStore.set(fallbackKey(ctx.api, ctx.message), { at: Date.now() });
        const pkgLines = TOKEN_TOPUP_PACKAGES.map(
          (p, i) => `${i + 1}. ${p.name} — ${p.tokens.toLocaleString("vi-VN")} token (${p.price})${p.tag ? ` [${p.tag}]` : ""}`,
        );
        return ctx.ok([
          `💎 SỐ DƯ TOKEN: ${tokens} token`,
          "",
          `📌 Chi phí sử dụng:`,
          `• Tạo video AI (${ctx.prefix}taovideo): ${videoCost.tokens} token / lần`,
          `• Tạo video theo mẫu ${motionCost.duration}s (${ctx.prefix}taovdtheomau): ${motionCost.tokens} token / lần`,
          "",
          `📦 CHỌN GÓI NẠP TOKEN:`,
          ...pkgLines,
          "",
          `👉 Trả lời số 1 - ${TOKEN_TOPUP_PACKAGES.length} (hoặc gõ ${ctx.prefix}naptoken 1..${TOKEN_TOPUP_PACKAGES.length}) để nhận mã QR thanh toán.`,
        ].join("\n"));
      }

      const [userBalance, models, credits] = await Promise.all([
        getUserWalletBalance(ctx.uid).catch(() => 0),
        listAvailableVideoTemplateModels(),
        ctx.isAdmin || ctx.isOwner ? getBovitonCredits().catch(() => null) : Promise.resolve(null),
      ]);
      pendingTokenPackageStore.set(fallbackKey(ctx.api, ctx.message), { at: Date.now() });

      const costLines = models
        .filter((m) => m.credits !== null && m.credits !== undefined)
        .map((m) => {
          const vnd = Math.ceil(Number(m.credits) * VND_PER_CREDIT);
          return `• ${m.label} (${m.id}): ${formatMoney(vnd)} / lần (${m.credits} ⚡)${m.free ? " [Free]" : ""}`;
        });
      const pkgLines = TOKEN_TOPUP_PACKAGES.map(
        (p, i) => `${i + 1}. ${p.name} — ${p.price}${p.tag ? ` [${p.tag}]` : ""}`,
      );
      const extraLines = [];
      if (credits) {
        extraLines.push(`🔧 Quỹ hệ thống (Admin): ${credits.balance} ⚡`);
      }

      return ctx.ok([
        `💰 SỐ DƯ VÍ CỦA BẠN: ${formatMoney(userBalance)}`,
        ...extraLines,
        "",
        `📌 Chi phí tạo video (${ctx.prefix}taovdtheomau):`,
        ...(costLines.length ? costLines : [`• Theo từng model trong ${ctx.prefix}model`]),
        "",
        `📦 CHỌN GÓI NẠP VÀO VÍ RIÊNG:`,
        ...pkgLines,
        "",
        `👉 Trả lời số 1 - ${TOKEN_TOPUP_PACKAGES.length} (hoặc gõ ${ctx.prefix}naptien 1..${TOKEN_TOPUP_PACKAGES.length}) để nhận mã QR nạp riêng cho tài khoản của bạn.`,
      ].join("\n"));
    } catch (error) {
      return ctx.fail(`Không kiểm tra được số dư: ${sanitizeErrorMessage(error)}`);
    }
  }

  const choiceMatch = /^([1-4])$/.exec(raw);
  if (!choiceMatch) {
    return ctx.fail(`Vui lòng chỉ chọn gói từ 1 đến ${TOKEN_TOPUP_PACKAGES.length}. Gõ ${ctx.prefix}naptoken để xem danh sách gói.`);
  }

  pendingTokenPackageStore.delete(fallbackKey(ctx.api, ctx.message));
  const pkg = TOKEN_TOPUP_PACKAGES[Number(choiceMatch[1]) - 1];
  return sendTokenPackageQr(ctx, pkg);
}

const pendingModelChoiceStore = new Map();

function formatModelLine(model, index, activeId, defaultId) {
  const isSelected = model.id === activeId;
  const isDefault = !activeId && model.id === defaultId;
  const mark = isSelected || isDefault ? "✅ " : "";
  const creditText = model.credits !== null && model.credits !== undefined ? ` — ${model.credits} ⚡` : "";
  const freeTag = model.free ? " [Free]" : "";
  const defaultTag = model.id === defaultId ? " (mặc định)" : "";
  return `${index + 1}. ${mark}${model.label} (${model.id})${creditText}${freeTag}${defaultTag}`;
}

function findMatchingModel(models, query) {
  const clean = String(query || "").trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const idx = Number.parseInt(clean, 10);
    if (idx >= 1 && idx <= models.length) return models[idx - 1];
  }
  const lower = clean.toLowerCase();
  return (
    models.find((m) => m.id.toLowerCase() === lower) ||
    models.find((m) => m.label.toLowerCase() === lower) ||
    models.find((m) => m.id.toLowerCase().includes(lower) || m.label.toLowerCase().includes(lower)) ||
    null
  );
}

/** Checks if a non-command message is a model number selection (or cancel) after `^chonmodel`. */
export function isPickingVideoModel(api, message, raw = "") {
  const active = getActivePendingEntry(pendingModelChoiceStore, api, message);
  if (!active) return false;
  const text = normalizeConfirmText(raw);
  if (!text) return false;
  if (DECLINE_RE.test(text)) return true;
  if (!/^\d+$/.test(text)) return false;
  const idx = Number.parseInt(text, 10);
  return idx >= 1 && idx <= active.entry.models.length;
}

function buildModelSelectedMessage(prefix, chosen) {
  return [
    `✅ Đã chọn model: ${chosen.label} (${chosen.id}).`,
    "",
    `📌 Các bước tiếp theo để tạo video:`,
    `1️⃣ Nhập mẫu: Gửi hoặc reply vào video mẫu / file mẫu / link mẫu với lệnh:`,
    `   • ${prefix}mau <link | reply video/file mẫu>`,
    `2️⃣ Nhập ảnh nhân vật & tạo video: Gửi hoặc reply (tag) vào ảnh / file ảnh / link ảnh với lệnh:`,
    `   • ${prefix}taovdtheomau [số mẫu] [prompt]`,
    `   (Các lần dùng ${prefix}taovdtheomau tiếp theo của bạn sẽ tự động dùng model ${chosen.label}.)`,
  ].join("\n");
}

/** Handles the user's reply choosing a video model after `^chonmodel`. */
export async function handleVideoModelChoice(ctx, raw = "") {
  const active = getActivePendingEntry(pendingModelChoiceStore, ctx.api, ctx.message);
  if (!active) return;
  const { key, entry } = active;
  pendingModelChoiceStore.delete(key);

  const text = normalizeConfirmText(raw);
  if (DECLINE_RE.test(text)) {
    return ctx.ok("Đã huỷ chọn model.");
  }

  const chosen = findMatchingModel(entry.models, text);
  if (!chosen) {
    return ctx.fail(`Số model không hợp lệ. Vui lòng gõ ${ctx.prefix}chonmodel để xem lại danh sách.`);
  }

  await setUserVideoTemplateModel(ctx.uid, chosen.id);
  return ctx.ok(buildModelSelectedMessage(ctx.prefix, chosen));
}

/**
 * ^chonmodel [số | mã model | default]
 * Xem danh sách và chọn model AI dùng cho lệnh ^taovdtheomau.
 */
export async function chonModelCommand(ctx) {
  const raw = String(ctx.rest || "").trim();

  if (/^(?:default|macdinh|reset|off|xoa)$/i.test(raw)) {
    await setUserVideoTemplateModel(ctx.uid, "");
    const defaultId = getDefaultVideoTemplateModelId();
    return ctx.ok(`✅ Đã đặt lại về model mặc định của hệ thống (${defaultId}).`);
  }

  const models = await listAvailableVideoTemplateModels();
  if (!models.length) {
    return ctx.fail("Hiện không có model nào khả dụng trên hệ thống.");
  }

  if (!raw || /^(?:list|ds|danhsach)$/i.test(raw)) {
    const activeId = await getUserVideoTemplateModel(ctx.uid);
    const defaultId = getDefaultVideoTemplateModelId();
    pendingModelChoiceStore.set(fallbackKey(ctx.api, ctx.message), { models, at: Date.now() });

    const lines = models.map((m, i) => formatModelLine(m, i, activeId, defaultId));
    const currentLabel = activeId
      ? (models.find((m) => m.id === activeId)?.label || activeId)
      : `${models.find((m) => m.id === defaultId)?.label || defaultId} (mặc định)`;

    const textMessage = [
      `🎛️ DANH SÁCH MODEL TẠO VIDEO THEO MẪU:`,
      `• Model đang dùng: ${currentLabel}`,
      "",
      ...lines,
      "",
      `👉 Trả lời số 1 - ${models.length} (hoặc gõ ${ctx.prefix}model <số | mã model>) để chọn.`,
      `• Gõ ${ctx.prefix}model default để quay về mặc định.`,
    ].join("\n");

    if (typeof ctx.api?.sendMessage === "function") {
      let imagePath = "";
      try {
        imagePath = await renderVideoModelListImage({
          models,
          activeId,
          defaultId,
          prefix: ctx.prefix,
        });
        await sendMessageImageNotQuote(
          ctx.api,
          { message: `👉 Trả lời số 1 - ${models.length} hoặc gõ ${ctx.prefix}model <số | mã> để chọn model.` },
          ctx.message.threadId,
          imagePath,
          300000,
          true,
          false,
          ctx.message.type,
        );
        return;
      } catch (err) {
        console.error("[chonModelCommand] Render/send image failed, falling back to text:", err?.message || err);
      } finally {
        if (imagePath) deleteFile(imagePath);
      }
    }

    return ctx.ok(textMessage);
  }

  const chosen = findMatchingModel(models, raw);
  if (!chosen) {
    return ctx.fail(`Không tìm thấy model "${raw}". Gõ ${ctx.prefix}chonmodel để xem danh sách model hợp lệ.`);
  }

  pendingModelChoiceStore.delete(fallbackKey(ctx.api, ctx.message));
  await setUserVideoTemplateModel(ctx.uid, chosen.id);
  return ctx.ok(buildModelSelectedMessage(ctx.prefix, chosen));
}
