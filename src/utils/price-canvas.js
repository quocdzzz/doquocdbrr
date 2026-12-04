// VIP Luxury Price list image for !xu / !banggia.
import { createCanvas, registerFont } from "canvas";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { drawCornerBrackets, drawCyberGrid, drawDiamondDivider, drawGlassBox, drawGlowOrb, drawLuxuryBeams, drawRoyalStage, drawVignette } from "./canvas-fx.js";

const fontFile = (name) => fileURLToPath(new URL(`../../assets/fonts/${name}`, import.meta.url));
try { registerFont(fontFile("BeVietnamPro-Bold.ttf"), { family: "BeVietnamProPrice", weight: "700" }); } catch {}
try { registerFont(fontFile("jetbrains-mono.extrabold-extbd.ttf"), { family: "JetBrainsPrice", weight: "800" }); } catch {}
try { registerFont(fontFile("NotoSans-Bold.ttf"), { family: "NotoSansB" }); } catch {}
const FONT = "BeVietnamProPrice, NotoSansB, Arial";
const FONT_MONO = "JetBrainsPrice, NotoSansB, Arial";
const GOLD_A = "#fde08d";
const GOLD_B = "#c88a2b";

const TIER_ACCENTS = ["#38bdf8", "#34d399", "#a78bfa", "#fbbf24", "#fb7185", "#f97316"];

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fit(ctx, text, maxWidth) {
  let out = String(text ?? "");
  while (out.length > 1 && ctx.measureText(out).width > maxWidth) out = out.slice(0, -2) + "…";
  return out;
}

/**
 * @param {{title: string, subtitle: string, cards: {label: string, qty: string, price: string}[], notes: string[]}} content
 * @returns {Promise<string>} PNG path (caller deletes it)
 */
export async function createPriceImage({ title, subtitle, cards, notes }) {
  const W = 1080, PAD = 42, GAP = 20, CARD_H = 132, cols = 2;
  const colW = (W - PAD * 2 - GAP) / cols;
  const rows = Math.max(1, Math.ceil(cards.length / cols));
  const TOP = 186;
  const notesH = notes.length ? 42 + notes.length * 38 : 0;
  const H = TOP + rows * CARD_H + (rows - 1) * GAP + (notes.length ? 28 + notesH : 0) + PAD;

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  // Royal 3D Casino Velvet & Gold Stage
  drawRoyalStage(ctx, W, H, {
    topColor: "#420e1b",
    midColor: "#1d0b12",
    botColor: "#090608",
    glowColor: "rgba(251,191,36,0.36)",
  });

  // Title + Diamond Divider + Centered Subtitle
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.7)";
  ctx.shadowBlur = 12;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const tGrad = ctx.createLinearGradient(0, 34, 0, 86);
  tGrad.addColorStop(0, "#fffbeb");
  tGrad.addColorStop(0.5, "#fde047");
  tGrad.addColorStop(1, GOLD_B);
  ctx.fillStyle = tGrad;
  ctx.font = `700 46px ${FONT}`;
  ctx.fillText(fit(ctx, title, W - PAD * 2 - 40), W / 2, 82);
  ctx.restore();

  drawDiamondDivider(ctx, W / 2 - 240, W / 2 + 240, 102, "#fbbf24");

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = "#e2e8f0";
  ctx.fillText(fit(ctx, subtitle, W - PAD * 2 - 40), W / 2, 146);

  // VIP Tier Cards
  cards.forEach((card, i) => {
    const x = PAD + (i % cols) * (colW + GAP);
    const y = TOP + Math.floor(i / cols) * (CARD_H + GAP);
    const accent = TIER_ACCENTS[i % TIER_ACCENTS.length];
    const isTopTier = i === cards.length - 1 && cards.length >= 2;

    drawGlassBox(ctx, x, y, colW, CARD_H, isTopTier ? "#fbbf24" : accent, {
      fillTop: isTopTier ? "rgba(251,191,36,0.16)" : "rgba(30,27,36,0.92)",
      fillBot: "rgba(13,14,22,0.96)",
      radius: 20,
      strokeAlpha: isTopTier ? "bb" : "66",
      lineWidth: isTopTier ? 2.2 : 1.8,
    });
    drawGlowOrb(ctx, x + colW - 80, y + CARD_H / 2, 95, `${accent}1e`);

    // Left vertical neon accent bar
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = 10;
    roundRect(ctx, x + 12, y + 18, 6, CARD_H - 36, 3);
    ctx.fillStyle = isTopTier ? "#fbbf24" : accent;
    ctx.fill();
    ctx.restore();

    // Label pill
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 17px ${FONT}`;
    ctx.fillStyle = isTopTier ? "#fef08a" : accent;
    ctx.fillText(fit(ctx, card.label, colW - 180), x + 32, y + 44);

    // Optional VIP / HOT tag on top right
    if (isTopTier || i === 1) {
      const tag = isTopTier ? "VIP BEST" : "PHỔ BIẾN";
      const tw = 96;
      roundRect(ctx, x + colW - tw - 16, y + 16, tw, 24, 12);
      ctx.fillStyle = isTopTier ? "rgba(251,191,36,0.25)" : "rgba(52,211,153,0.22)";
      ctx.fill();
      ctx.strokeStyle = isTopTier ? "#fbbf24" : "#34d399";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = isTopTier ? "#fef08a" : "#6ee7b7";
      ctx.font = `800 12px ${FONT_MONO}`;
      ctx.fillText(tag, x + colW - tw / 2 - 16, y + 29);
    }

    // Quantity
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `800 32px ${FONT_MONO}`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(fit(ctx, card.qty, colW * 0.56), x + 32, y + 98);

    // Price glowing pill on right
    ctx.font = `800 28px ${FONT_MONO}`;
    const priceStr = fit(ctx, card.price, colW * 0.42);
    const pw = Math.max(136, ctx.measureText(priceStr).width + 32);
    const px = x + colW - pw - 18;
    const py = y + 64;
    roundRect(ctx, px, py, pw, 48, 14);
    const pBg = ctx.createLinearGradient(px, py, px + pw, py + 48);
    pBg.addColorStop(0, "rgba(251,191,36,0.22)");
    pBg.addColorStop(1, "rgba(180,83,9,0.28)");
    ctx.fillStyle = pBg;
    ctx.fill();
    ctx.strokeStyle = "rgba(253,224,141,0.72)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const gold = ctx.createLinearGradient(0, py, 0, py + 48);
    gold.addColorStop(0, "#fff8d6");
    gold.addColorStop(1, GOLD_A);
    ctx.fillStyle = gold;
    ctx.fillText(priceStr, px + pw / 2, py + 25);
  });

  if (notes.length) {
    const y = TOP + rows * CARD_H + (rows - 1) * GAP + 28;
    drawGlassBox(ctx, PAD, y, W - PAD * 2, notesH, "#fbbf24", {
      fillTop: "rgba(180,115,28,0.20)",
      fillBot: "rgba(16,13,11,0.92)",
      radius: 16,
      shadow: false,
      strokeAlpha: "66",
    });
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `700 21px ${FONT}`;
    ctx.fillStyle = "#fef3c7";
    notes.forEach((note, i) => ctx.fillText(fit(ctx, note, W - PAD * 2 - 56), PAD + 28, y + 48 + i * 38));
  }

  const outDir = path.resolve("./assets/temp");
  await fs.mkdir(outDir, { recursive: true });
  const filePath = path.join(outDir, `price_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`);
  await fs.writeFile(filePath, canvas.toBuffer("image/png"));
  return filePath;
}
