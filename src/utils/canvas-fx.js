// Pure Canvas 2D Royal 3D Casino & Illustrated Artwork FX primitives shared across Bot9 renderers.
// Theme: 24K Metallic Gold, Royal Velvet Crimson, Deep Emerald Felt, 3D Game Artworks, Star Glints & Fireworks.
import fs from "node:fs/promises";
import { createCanvas, loadImage } from "canvas";
import { fileURLToPath } from "node:url";

const ART_FILES = {
  farm: "bg_farm.jpg",
  casino: "bg_casino.jpg",
  fishing: "bg_fishing.jpg",
  warrior: "bg_warrior.jpg",
  royal_hall: "bg_royal_hall.jpg",
};
const ART_CACHE = new Map();
const STAGE_CACHE = new Map();
const MAX_STAGE_CACHE = 14;
let artLoadPromise = null;

export function ensureGameArtLoaded() {
  if (!artLoadPromise) {
    artLoadPromise = Promise.all(
      Object.entries(ART_FILES).map(async ([key, file]) => {
        try {
          const p = fileURLToPath(new URL(`../../assets/images/games/${file}`, import.meta.url));
          const buf = await fs.readFile(p);
          const img = await loadImage(buf);
          ART_CACHE.set(key, img);
        } catch {}
      }),
    ).then(() => {
      // Clear any pre-art fallback stages once real artworks finish loading
      STAGE_CACHE.clear();
    });
  }
  return artLoadPromise;
}
// Kick off preload immediately at module import so artworks are ready synchronously!
ensureGameArtLoaded();

function rRect(c, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.floor(Math.min(w, h) / 2)));
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

export function drawGlowOrb(c, cx, cy, radius, color = "rgba(253,224,141,0.28)") {
  const g = c.createRadialGradient(cx, cy, Math.max(4, radius * 0.04), cx, cy, radius);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  c.fillStyle = g;
  c.fillRect(Math.max(0, cx - radius), Math.max(0, cy - radius), radius * 2, radius * 2);
}

export function drawCyberGrid(c, W, H, step = 44, stroke = "rgba(253,224,141,0.045)") {
  // Royal diamond-quilted casino velvet wallpaper lattice (subtle, high-class 3D depth)
  c.save();
  c.strokeStyle = stroke;
  c.lineWidth = 1;
  const diag = step * 1.45;
  for (let x = -H; x < W + H; x += diag) {
    c.beginPath();
    c.moveTo(x, 18);
    c.lineTo(x + H, H - 18);
    c.stroke();
    c.beginPath();
    c.moveTo(x + H, 18);
    c.lineTo(x, H - 18);
    c.stroke();
  }
  c.restore();
}

/** Crisp 4-point shimmering diamond lens-flare star glint. */
export function drawStarGlint(c, x, y, r = 12, color = "#fffbeb", alpha = 0.92) {
  if (r <= 1 || alpha <= 0.02) return;
  c.save();
  c.translate(x, y);
  c.globalAlpha = alpha;
  // Soft radial halo
  const halo = c.createRadialGradient(0, 0, 1, 0, 0, r * 1.45);
  halo.addColorStop(0, color);
  halo.addColorStop(0.35, "rgba(253,224,71,0.45)");
  halo.addColorStop(1, "rgba(253,224,71,0)");
  c.fillStyle = halo;
  c.beginPath();
  c.arc(0, 0, r * 1.45, 0, Math.PI * 2);
  c.fill();

  // 4-point sharp diamond rays
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, -r);
  c.quadraticCurveTo(r * 0.14, -r * 0.14, r, 0);
  c.quadraticCurveTo(r * 0.14, r * 0.14, 0, r);
  c.quadraticCurveTo(-r * 0.14, r * 0.14, -r, 0);
  c.quadraticCurveTo(-r * 0.14, -r * 0.14, 0, -r);
  c.closePath();
  c.fill();
  c.restore();
}

/** Dazzling multi-ring firework burst with glowing trails & glittering tips (t in 0..1). */
export function drawFireworkBurst(c, cx, cy, t, maxR = 95, color = "#fbbf24", rays = 16) {
  if (t <= 0 || t >= 1) return;
  const ease = 1 - Math.pow(1 - t, 3);
  const fade = t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3);
  c.save();
  c.lineCap = "round";
  // Center flash on early ignition
  if (t < 0.25) {
    const flash = c.createRadialGradient(cx, cy, 2, cx, cy, maxR * 0.45);
    flash.addColorStop(0, `rgba(255,255,255,${((1 - t / 0.25) * 0.85).toFixed(2)})`);
    flash.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = flash;
    c.beginPath();
    c.arc(cx, cy, maxR * 0.45, 0, Math.PI * 2);
    c.fill();
  }
  for (let i = 0; i < rays; i++) {
    const ang = (i / rays) * Math.PI * 2 + (i % 2) * 0.12;
    const lenMul = i % 2 === 0 ? 1 : 0.68;
    const dist = ease * maxR * lenMul;
    const tail = Math.max(0, dist - (1 - t * 0.65) * maxR * 0.32 * lenMul);
    const grav = t * t * 22;
    const x1 = cx + Math.cos(ang) * tail;
    const y1 = cy + Math.sin(ang) * tail + grav * 0.5;
    const x2 = cx + Math.cos(ang) * dist;
    const y2 = cy + Math.sin(ang) * dist + grav;

    c.globalAlpha = fade * 0.92;
    c.strokeStyle = i % 3 === 0 ? "#ffffff" : color;
    c.lineWidth = Math.max(1.3, (1 - t * 0.5) * 3.0);
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();

    c.fillStyle = "#fffbeb";
    c.beginPath();
    c.arc(x2, y2, Math.max(1.4, (1 - t * 0.4) * 2.8), 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** Glossy 3D 24K Gold Coin with beveled rim, inner ring, specular sheen & ₫ emblem. */
export function drawGoldCoin3D(c, cx, cy, r = 18, symbol = "₫") {
  c.save();
  c.shadowColor = "rgba(251,191,36,0.55)";
  c.shadowBlur = 10;
  // 3D bottom thickness edge
  c.beginPath();
  c.arc(cx, cy + Math.max(2, r * 0.14), r, 0, Math.PI * 2);
  c.fillStyle = "#92400e";
  c.fill();

  // Main coin face
  const g = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  g.addColorStop(0, "#fffbeb");
  g.addColorStop(0.35, "#fde047");
  g.addColorStop(0.75, "#f59e0b");
  g.addColorStop(1, "#b45309");
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = "#fef3c7";
  c.lineWidth = Math.max(1.2, r * 0.09);
  c.stroke();
  c.restore();

  // Inner embossed ring
  c.beginPath();
  c.arc(cx, cy, r * 0.74, 0, Math.PI * 2);
  c.strokeStyle = "rgba(146,64,14,0.65)";
  c.lineWidth = Math.max(1, r * 0.08);
  c.stroke();

  if (symbol === "★") {
    c.save();
    c.translate(cx, cy);
    c.fillStyle = "#78350f";
    c.beginPath();
    const sr = r * 0.56;
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? sr : sr * 0.44;
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const sx = Math.cos(ang) * rad;
      const sy = Math.sin(ang) * rad;
      if (i === 0) c.moveTo(sx, sy);
      else c.lineTo(sx, sy);
    }
    c.closePath();
    c.fill();
    c.restore();
  } else if (symbol) {
    c.fillStyle = "#78350f";
    c.font = `800 ${Math.round(r * 0.95)}px Arial`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(symbol, cx, cy + 1);
  }
}

/** Royal Chandelier Beams + Golden Bokeh Sparkles + 4-point Star Glints (flicker-free). */
export function drawLuxuryBeams(c, W, H, rgb = "254,240,138", dustCount = 18) {
  c.save();
  // Overhead royal chandelier sunburst rays
  const cx = W * 0.5;
  const cy = -24;
  const maxR = Math.max(W, H) * 0.85;
  for (let i = 0; i < 9; i++) {
    const ang = Math.PI * 0.14 + (i / 8) * Math.PI * 0.72;
    const spread = 0.055;
    const rg = c.createRadialGradient(cx, cy, 20, cx, cy, maxR);
    rg.addColorStop(0, `rgba(${rgb},0.11)`);
    rg.addColorStop(0.55, `rgba(${rgb},0.03)`);
    rg.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = rg;
    c.beginPath();
    c.moveTo(cx, cy);
    c.arc(cx, cy, maxR, ang - spread, ang + spread);
    c.closePath();
    c.fill();
  }

  // Shimmering bokeh dust + 4-point diamond stars
  for (let i = 0; i < dustCount; i++) {
    const sx = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    const sy = Math.sin(i * 269.5 + 183.3) * 43758.5453;
    const sr = Math.sin(i * 419.2 + 91.1) * 43758.5453;
    const fx = sx - Math.floor(sx);
    const fy = sy - Math.floor(sy);
    const fr = sr - Math.floor(sr);
    const x = 32 + fx * (W - 64);
    const y = 32 + fy * (H - 64);
    if (i % 5 === 0) {
      drawStarGlint(c, x, y, 6 + fr * 6, "#fffbeb", 0.55 + fr * 0.35);
    } else {
      c.fillStyle = `rgba(${rgb},${(0.24 + fr * 0.38).toFixed(2)})`;
      c.beginPath();
      c.arc(x, y, 1.4 + fr * 2.2, 0, Math.PI * 2);
      c.fill();
    }
  }
  c.restore();
}

/** Rich Cinema Edge Vignette. */
export function drawVignette(c, W, H, strength = 0.42) {
  c.save();
  const cx = W / 2;
  const cy = H / 2;
  const maxR = Math.hypot(cx, cy);
  const g = c.createRadialGradient(cx, cy, maxR * 0.42, cx, cy, maxR);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  c.restore();
}

/** 3D Royal Gold Filigree Corner Brackets with glowing ruby/gold corner jewels. */
export function drawCornerBrackets(c, x, y, w, h, color = "#fde047", size = 22, lineW = 3) {
  c.save();
  c.shadowColor = "rgba(251,191,36,0.65)";
  c.shadowBlur = 10;
  c.strokeStyle = color;
  c.fillStyle = "#fffbeb";
  c.lineWidth = lineW;
  c.lineCap = "round";
  const corners = [
    [x, y, 1, 1],
    [x + w, y, -1, 1],
    [x, y + h, 1, -1],
    [x + w, y + h, -1, -1],
  ];
  for (const [cx, cy, sx, sy] of corners) {
    c.beginPath();
    c.moveTo(cx + sx * size, cy);
    c.lineTo(cx, cy);
    c.lineTo(cx, cy + sy * size);
    c.stroke();

    // Inner filigree L-accent
    c.lineWidth = Math.max(1.2, lineW * 0.5);
    c.beginPath();
    c.moveTo(cx + sx * (size * 0.62), cy + sy * 6);
    c.lineTo(cx + sx * 6, cy + sy * 6);
    c.lineTo(cx + sx * 6, cy + sy * (size * 0.62));
    c.stroke();
    c.lineWidth = lineW;

    // Corner diamond jewel
    c.beginPath();
    c.arc(cx + sx * 6, cy + sy * 6, 2.8, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
  // Shimmering star glint on top-left & bottom-right corners
  drawStarGlint(c, x + 2, y + 2, 10, "#fffbeb", 0.85);
  drawStarGlint(c, x + w - 2, y + h - 2, 10, "#fffbeb", 0.85);
}

/** 3D Embossed Royal Glass Box with metallic gold/accent rim, deep shadow & glossy specular reflection. */
export function drawGlassBox(
  c,
  x,
  y,
  w,
  h,
  accent = "#fbbf24",
  {
    fillTop = "rgba(42, 22, 28, 0.90)",
    fillBot = "rgba(14, 10, 14, 0.96)",
    radius = 18,
    shadow = true,
    specular = true,
    strokeAlpha = "aa",
    lineWidth = 2,
  } = {},
) {
  if (shadow) {
    c.save();
    c.shadowColor = "rgba(0,0,0,0.62)";
    c.shadowBlur = 20;
    c.shadowOffsetY = 7;
    rRect(c, x, y, w, h, radius);
    c.fillStyle = fillBot;
    c.fill();
    c.restore();
  }

  rRect(c, x, y, w, h, radius);
  const g = c.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, fillTop);
  g.addColorStop(1, fillBot);
  c.fillStyle = g;
  c.fill();

  // Metallic beveled border gradient
  const rim = accent.startsWith("#") && accent.length === 7 ? `${accent}${strokeAlpha}` : accent;
  const rimG = c.createLinearGradient(x, y, x + w, y + h);
  rimG.addColorStop(0, "#fff3b0");
  rimG.addColorStop(0.45, rim);
  rimG.addColorStop(1, rim);
  c.strokeStyle = rimG;
  c.lineWidth = lineWidth;
  c.stroke();

  if (specular && w > 28) {
    const pad = Math.max(8, Math.min(20, radius));
    const gleam = c.createLinearGradient(x + pad, y, x + w - pad, y);
    gleam.addColorStop(0, "rgba(255,255,255,0)");
    gleam.addColorStop(0.5, "rgba(255,248,214,0.42)");
    gleam.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = gleam;
    c.fillRect(x + pad, y + 1.5, w - pad * 2, 2);

    const botGleam = c.createLinearGradient(x + pad, y + h, x + w - pad, y + h);
    botGleam.addColorStop(0, "rgba(255,255,255,0)");
    botGleam.addColorStop(0.5, "rgba(253,224,141,0.16)");
    botGleam.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = botGleam;
    c.fillRect(x + pad, y + h - 3, w - pad * 2, 1.2);
  }
}

/** Ornate Royal Gold Diamond Filigree Divider. */
export function drawDiamondDivider(c, x1, x2, y, color = "#fbbf24") {
  const mid = (x1 + x2) / 2;
  const g = c.createLinearGradient(x1, 0, x2, 0);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(0.2, color);
  g.addColorStop(0.5, "#fffbeb");
  g.addColorStop(0.8, color);
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.save();
  c.fillStyle = g;
  c.globalAlpha = 0.85;
  c.fillRect(x1, y, x2 - x1, 2.5);

  // Glowing center diamond
  c.globalAlpha = 1;
  c.shadowColor = color;
  c.shadowBlur = 12;
  c.fillStyle = "#fffbeb";
  c.translate(mid, y + 1);
  c.rotate(Math.PI / 4);
  c.fillRect(-5.5, -5.5, 11, 11);
  c.strokeStyle = color;
  c.lineWidth = 1.6;
  c.strokeRect(-5.5, -5.5, 11, 11);
  c.restore();

  if (x2 - x1 > 180) {
    c.save();
    c.fillStyle = color;
    c.globalAlpha = 0.85;
    for (const dx of [-20, 20]) {
      c.save();
      c.translate(mid + dx, y + 1);
      c.rotate(Math.PI / 4);
      c.fillRect(-2.6, -2.6, 5.2, 5.2);
      c.restore();
    }
    c.restore();
  }
}

/** Draws a full-bleed bright 3D game scene artwork (100% vivid, no dark wash) for split-screen Game HUD cards. */
export function drawFullSceneArt(c, W, H, art = "farm") {
  const artImg = ART_CACHE.get(art);
  if (artImg) {
    const scale = Math.max(W / artImg.width, H / artImg.height);
    const dw = artImg.width * scale;
    const dh = artImg.height * scale;
    c.drawImage(artImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else {
    drawRoyalStage(c, W, H, { art });
  }
}

/** Complete Royal 3D Casino / Illustrated Game Stage Backdrop (cached offscreen for 30x faster video & image rendering). */
export function drawRoyalStage(c, W, H, { topColor = "#3a0d18", midColor = "#1b0b12", botColor = "#090608", glowColor = "rgba(251,191,36,0.34)", art = "casino", artOpacity = 0.88 } = {}) {
  const artImg = art ? ART_CACHE.get(art) : null;
  const cacheKey = `${W}x${H}|${topColor}|${midColor}|${botColor}|${glowColor}|${artImg ? art : "none"}|${artOpacity}`;
  let cached = STAGE_CACHE.get(cacheKey);
  if (!cached) {
    const off = createCanvas(W, H);
    const oc = off.getContext("2d");

    const bg = oc.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, topColor);
    bg.addColorStop(0.48, midColor);
    bg.addColorStop(1, botColor);
    oc.fillStyle = bg;
    oc.fillRect(0, 0, W, H);

    if (artImg) {
      oc.save();
      const scale = Math.max(W / artImg.width, H / artImg.height);
      const dw = artImg.width * scale;
      const dh = artImg.height * scale;
      oc.globalAlpha = artOpacity;
      oc.drawImage(artImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
      oc.restore();

      const shade = oc.createLinearGradient(0, 0, 0, H);
      shade.addColorStop(0, "rgba(10,6,8,0.28)");
      shade.addColorStop(0.5, "rgba(8,6,10,0.20)");
      shade.addColorStop(1, "rgba(6,5,8,0.46)");
      oc.fillStyle = shade;
      oc.fillRect(0, 0, W, H);
    } else {
      drawCyberGrid(oc, W, H, 42, "rgba(253,224,141,0.048)");
    }

    drawGlowOrb(oc, W * 0.5, -24, Math.max(W, H) * 0.65, glowColor);
    drawLuxuryBeams(oc, W, H, "254,240,138", 14);
    drawVignette(oc, W, H, 0.42);

    rRect(oc, 10, 10, W - 20, H - 20, 26);
    const outerG = oc.createLinearGradient(10, 10, W - 10, H - 10);
    outerG.addColorStop(0, "#fff3b0");
    outerG.addColorStop(0.28, "#fbbf24");
    outerG.addColorStop(0.55, "#b45309");
    outerG.addColorStop(0.82, "#fde047");
    outerG.addColorStop(1, "#92400e");
    oc.strokeStyle = outerG;
    oc.lineWidth = 3.5;
    oc.stroke();

    rRect(oc, 18, 18, W - 36, H - 36, 20);
    oc.strokeStyle = "rgba(253,224,141,0.38)";
    oc.lineWidth = 1.3;
    oc.stroke();

    drawCornerBrackets(oc, 21, 21, W - 42, H - 42, "#fde047", 20, 2.8);

    if (STAGE_CACHE.size >= MAX_STAGE_CACHE) {
      const oldest = STAGE_CACHE.keys().next().value;
      if (oldest) STAGE_CACHE.delete(oldest);
    }
    STAGE_CACHE.set(cacheKey, off);
    cached = off;
  }
  c.drawImage(cached, 0, 0);
}
