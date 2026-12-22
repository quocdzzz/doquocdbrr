import { createCanvas } from "canvas";
import fs from "node:fs/promises";
import path from "node:path";
import { FONT, GOLD_A, GOLD_B, MUTED, TEXT, fit, roundRect } from "./card-canvas.js";
import { drawCornerBrackets, drawCyberGrid, drawDiamondDivider, drawGlowOrb, drawLuxuryBeams, drawVignette } from "./canvas-fx.js";
import { randomIDTemp } from "./format-util.js";
import { tempDir } from "./io-json.js";

/**
 * Renders the available video-template models as a styled PNG card and returns its temp file path.
 */
export async function renderVideoModelListImage({ models = [], activeId = "", defaultId = "", prefix = "^" } = {}) {
  const W = 980;
  const cardH = 88;
  const gap = 14;
  const headerH = 152;
  const footerH = 92;
  const H = Math.max(420, headerH + models.length * (cardH + gap) + footerH);

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#19130f");
  bg.addColorStop(1, "#070605");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  drawGlowOrb(ctx, W / 2, 0, Math.max(W, H) * 0.58, "rgba(246,216,150,0.20)");
  drawLuxuryBeams(ctx, W, H, "253,224,141", 12);
  drawCyberGrid(ctx, W, H, 46, "rgba(255,255,255,0.018)");
  drawVignette(ctx, W, H, 0.30);

  roundRect(ctx, 14, 14, W - 28, H - 28, 24);
  ctx.strokeStyle = "rgba(246,216,150,0.24)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  drawCornerBrackets(ctx, 18, 18, W - 36, H - 36, "rgba(246,216,150,0.72)", 18, 2.4);

  // Header
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 42px ${FONT}`;
  const titleGrad = ctx.createLinearGradient(0, 32, 0, 82);
  titleGrad.addColorStop(0, GOLD_A);
  titleGrad.addColorStop(1, GOLD_B);
  ctx.fillStyle = titleGrad;
  ctx.fillText("DANH SÁCH MODEL TẠO VIDEO", W / 2, 72);

  const activeModel = models.find((m) => m.id === activeId);
  const defaultModel = models.find((m) => m.id === defaultId);
  const currentLabel = activeModel
    ? `${activeModel.label} (${activeModel.id})`
    : `${defaultModel?.label || defaultId || "Mặc định"} (mặc định)`;

  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(fit(ctx, `Model đang dùng: ${currentLabel}`, W - 96), W / 2, 110);
  drawDiamondDivider(ctx, W / 2, 128, W - 120, "rgba(246,216,150,0.45)");

  // Model cards
  const padX = 42;
  const cardW = W - padX * 2;
  let y = headerH;

  for (let i = 0; i < models.length; i++) {
    const m = models[i];
    const isActive = m.id === activeId || (!activeId && m.id === defaultId);

    roundRect(ctx, padX, y, cardW, cardH, 16);
    ctx.fillStyle = isActive ? "rgba(246,216,150,0.12)" : "rgba(255,255,255,0.035)";
    ctx.fill();
    ctx.strokeStyle = isActive ? "rgba(246,216,150,0.85)" : "rgba(255,255,255,0.10)";
    ctx.lineWidth = isActive ? 2 : 1;
    ctx.stroke();

    // Index badge
    const badgeX = padX + 18;
    const badgeY = y + (cardH - 46) / 2;
    roundRect(ctx, badgeX, badgeY, 46, 46, 12);
    ctx.fillStyle = isActive ? GOLD_B : "rgba(246,216,150,0.16)";
    ctx.fill();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = isActive ? "#19130f" : GOLD_A;
    ctx.fillText(String(i + 1), badgeX + 23, badgeY + 24);

    // Model label & ID
    const textX = badgeX + 64;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 26px ${FONT}`;
    ctx.fillStyle = isActive ? GOLD_A : TEXT;
    ctx.fillText(fit(ctx, m.label || m.id, cardW - 310), textX, y + 39);

    ctx.font = `600 18px ${FONT}`;
    ctx.fillStyle = MUTED;
    const tags = [`ID: ${m.id}`];
    if (m.free) tags.push("FREE");
    if (m.id === defaultId) tags.push("MẶC ĐỊNH");
    if (isActive) tags.push("ĐANG CHỌN");
    ctx.fillText(fit(ctx, tags.join("  •  "), cardW - 310), textX, y + 68);

    // Right credits pill
    const pillText = m.credits !== null && m.credits !== undefined ? `${m.credits} ⚡` : "Sẵn sàng";
    ctx.font = `700 21px ${FONT}`;
    const pillW = Math.max(122, Math.min(200, ctx.measureText(pillText).width + 32));
    const pillX = padX + cardW - pillW - 18;
    const pillY = y + (cardH - 42) / 2;
    roundRect(ctx, pillX, pillY, pillW, 42, 12);
    ctx.fillStyle = isActive ? "rgba(246,216,150,0.22)" : "rgba(255,255,255,0.06)";
    ctx.fill();
    ctx.strokeStyle = isActive ? "rgba(246,216,150,0.65)" : "rgba(255,255,255,0.14)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = GOLD_A;
    ctx.fillText(pillText, pillX + pillW / 2, pillY + 22);

    y += cardH + gap;
  }

  // Footer
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 20px ${FONT}`;
  ctx.fillStyle = GOLD_A;
  ctx.fillText(
    fit(ctx, `Trả lời số 1 - ${models.length} hoặc gõ ${prefix}model <số | mã> để chọn`, W - 80),
    W / 2,
    H - 52,
  );
  ctx.font = `600 18px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(
    fit(ctx, `Gõ ${prefix}model default để quay về mặc định`, W - 80),
    W / 2,
    H - 26,
  );

  await fs.mkdir(tempDir, { recursive: true });
  const outPath = path.join(tempDir, `model_list_${randomIDTemp()}.png`);
  await fs.writeFile(outPath, canvas.toBuffer("image/png"));
  return outPath;
}
