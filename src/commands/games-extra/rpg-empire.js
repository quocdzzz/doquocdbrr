// VIP RPG & Economy Pack (Registered Games): Nuôi Thần Thú (thucung), Đào Mỏ Kho Báu (daomo)
import {
  changeCoins,
  fmtCoins,
  fmtWait,
  loadState,
  nameOf,
  norm,
  pick,
  rand,
  requireRegisteredPlayer,
  saveState,
  takeCooldown,
  vnd,
  weightedPick,
} from "./common.js";
import {
  createCanvas,
  drawBackdrop,
  drawFooter,
  drawHeader,
  drawPanel,
  drawProgressBar,
  drawStat,
  fit,
  FONT_MONO,
  FONT_UI,
  PALETTE,
  roundRect,
  saveCanvas,
  sendGameCanvas,
} from "../../utils/game-canvas-extra.js";
import { sendBattleVideo, sendMiningVideo } from "../../utils/game-video-action.js";

// =====================================================================
// 1. NUÔI THẦN THÚ VIP (thucung)
// =====================================================================
const PET_SPECIES = [
  { key: "rong", name: "Hỏa Long", evo2: "Viêm Long Vương", evo3: "Thần Long Thái Cổ", atk: 18, hp: 120, color: "#ef4444" },
  { key: "phuong", name: "Phượng Hoàng", evo2: "Kim Sí Điểu", evo3: "Bất Tử Phượng Hoàng", atk: 20, hp: 110, color: "#f59e0b" },
  { key: "kylan", name: "Kỳ Lân Băng", evo2: "Lân Vương Bạch Ngọc", evo3: "Thánh Thú Kỳ Lân", atk: 16, hp: 135, color: "#38bdf8" },
  { key: "ho", name: "Hồ Ly 3 Đuôi", evo2: "Hồ Ly 6 Đuôi", evo3: "Cửu Vĩ Thiên Hồ", atk: 19, hp: 115, color: "#f472b6" },
];

function petDisplayName(pet) {
  const sp = PET_SPECIES.find((s) => s.key === pet.species) || PET_SPECIES[0];
  if (pet.lv >= 15) return sp.evo3;
  if (pet.lv >= 6) return sp.evo2;
  return sp.name;
}

export async function renderPetCard({ userName, pet, actionMsg, balance }) {
  const W = 920, H = 560;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  const sp = PET_SPECIES.find((s) => s.key === pet.species) || PET_SPECIES[0];
  const stageName = petDisplayName(pet);
  const stage = pet.lv >= 15 ? "BẬC 3 • THẦN THÚ" : pet.lv >= 6 ? "BẬC 2 • TIẾN HÓA" : "BẬC 1 • SƠ SINH";

  drawBackdrop(c, W, H, "#1d1224", "#07080d", `${sp.color}30`);
  drawHeader(c, W, "LINH THÚ VIỆN VIP", `Chủ nhân: ${userName} • ${stageName}`, stage, sp.color);

  // Pet crest circle
  const cx = 200, cy = 290;
  c.beginPath();
  c.arc(cx, cy, 118, 0, Math.PI * 2);
  c.fillStyle = `${sp.color}22`;
  c.fill();
  c.strokeStyle = sp.color;
  c.lineWidth = 4;
  c.stroke();
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = PALETTE.goldA;
  c.font = `900 42px ${FONT_MONO}`;
  c.fillText(`LV.${pet.lv}`, cx, cy - 12);
  c.fillStyle = PALETTE.text;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText(fit(c, stageName, 200), cx, cy + 32);

  // Stats & bars
  const rx = 360, rw = 520;
  drawPanel(c, rx, 140, rw, 294, sp.color);
  c.textAlign = "left";
  c.textBaseline = "alphabetic";
  c.fillStyle = PALETTE.muted;
  c.font = `700 15px ${FONT_UI}`;
  c.fillText("KINH NGHIỆM TIẾN HÓA", rx + 24, 174);
  drawProgressBar(c, rx + 24, 184, rw - 48, 26, pet.exp / (pet.lv * 80), sp.color, PALETTE.goldA, `EXP: ${pet.exp} / ${pet.lv * 80}`);

  c.fillStyle = PALETTE.muted;
  c.fillText("ĐỘ VUI VẺ & SỨC BỀN", rx + 24, 240);
  drawProgressBar(c, rx + 24, 250, rw - 48, 26, pet.mood / 100, PALETTE.emerald, PALETTE.cyan, `MOOD: ${pet.mood}/100`);

  const sw = (rw - 60) / 3;
  drawStat(c, rx + 24, 298, sw, 112, "SỨC MẠNH (ATK)", String(pet.atk), PALETTE.crimson);
  drawStat(c, rx + 36 + sw, 298, sw, 112, "SINH LỰC (HP)", String(pet.hp), PALETTE.emerald);
  drawStat(c, rx + 48 + sw * 2, 298, sw, 112, "SỐ DƯ VÍ", `${vnd(balance)}`, PALETTE.goldA);

  drawFooter(c, W, H, actionMsg || "Lệnh: !thucung choan | tap | dau | doi <rong|phuong|kylan|ho>", PALETTE.goldA);
  return saveCanvas(canvas, "pet");
}

async function thuCungCommand(ctx) {
  const p = ctx.prefix;
  const player = await requireRegisteredPlayer(ctx.uid, nameOf(ctx), p, "Nuôi Thần Thú VIP");
  const sub = norm(ctx.args[0]);
  const defaultPet = { species: "rong", lv: 1, exp: 0, mood: 85, atk: 18, hp: 120, wins: 0 };
  const pet = await loadState("pet", ctx.uid, defaultPet);
  let msg = "";
  let balance = player.coins;

  if (sub === "doi") {
    const spKey = norm(ctx.args[1]);
    const found = PET_SPECIES.find((s) => s.key === spKey);
    if (!found) return ctx.fail(`Chọn hệ thần thú: ${PET_SPECIES.map((s) => `${s.key} (${s.name})`).join(" | ")}`);
    pet.species = found.key;
    msg = `Đã đổi sang đồng hành cùng ${petDisplayName(pet)}!`;
  } else if (["choan", "an", "feed"].includes(sub)) {
    const cost = 1500;
    if (balance < cost) return ctx.fail(`Cần ${fmtCoins(cost)} để mua linh quả cho thú ăn!`);
    const next = await changeCoins(ctx.uid, -cost, { xp: 10, name: nameOf(ctx) });
    balance = next.coins;
    pet.mood = Math.min(100, pet.mood + 25);
    pet.exp += 35;
    msg = `Cho ${petDisplayName(pet)} ăn linh quả (-${vnd(cost)}đ): +25 Mood, +35 EXP!`;
  } else if (["tap", "train"].includes(sub)) {
    const wait = takeCooldown(`pet_tap:${ctx.uid}`, 45_000);
    if (wait > 0) return ctx.fail(`⏳ Thần thú đang nghỉ ngơi! Tập tiếp sau ${fmtWait(wait)}.`);
    if (pet.mood < 20) return ctx.fail(`Thần thú mệt rồi! Hãy gõ ${p}thucung choan để hồi phục!`);
    pet.mood = Math.max(0, pet.mood - 15);
    pet.exp += 45;
    pet.atk += 2;
    pet.hp += 6;
    msg = `Huấn luyện thành công! +45 EXP, +2 ATK, +6 HP!`;
  }
  let petBattle = null;
  if (["dau", "arena", "san"].includes(sub)) {
    const wait = takeCooldown(`pet_dau:${ctx.uid}`, 60_000);
    if (wait > 0) return ctx.fail(`⏳ Đấu trường đang hồi sức! Vào lại sau ${fmtWait(wait)}.`);
    const sp = PET_SPECIES.find((s) => s.key === pet.species) || PET_SPECIES[0];
    const enemyPow = pet.lv * 26 + rand(40);
    const myPow = pet.atk * 2 + pet.hp * 0.4 + pet.mood * 0.5 + rand(30);
    const won = myPow >= enemyPow;
    const reward = won ? 3000 + pet.lv * 650 : 400;
    const enemyMaxHp = Math.round(enemyPow * 2.2);
    const myHpBefore = pet.hp;
    pet.exp += won ? 55 : 20;
    if (won) pet.wins = (pet.wins || 0) + 1;
    const next = await changeCoins(ctx.uid, reward, { win: won, xp: won ? 30 : 8, name: nameOf(ctx) });
    balance = next.coins;
    msg = won
      ? `CHIẾN THẮNG ĐẤU TRƯỜNG! Nhận +${vnd(reward)} VNĐ & +55 EXP!`
      : `Thua sát nút đấu trường (+${vnd(reward)}đ khích lệ, +20 EXP)!`;
    petBattle = {
      prefix: "thucung",
      title: "ĐẤU TRƯỜNG LINH THÚ VIP",
      subtitle: `${petDisplayName(pet)} (Lv.${pet.lv}) vs Thú Hoang (Lv.${pet.lv + (won ? 0 : 1)})`,
      leftName: petDisplayName(pet),
      leftColor: sp.color,
      leftMaxHp: myHpBefore,
      leftHpStart: myHpBefore,
      leftHpEnd: won ? Math.max(15, Math.round(myHpBefore * 0.45)) : 0,
      rightName: `Thú Hoang Lv.${pet.lv}`,
      rightColor: "#f97316",
      rightMaxHp: enemyMaxHp,
      rightHpStart: enemyMaxHp,
      rightHpEnd: won ? 0 : Math.max(20, Math.round(enemyMaxHp * 0.35)),
      isBoss: false,
      won,
      lootText: `Thưởng: +${vnd(reward)}đ  •  +${won ? 55 : 20} EXP  •  Ví: ${vnd(balance)}đ`,
      rounds: 4,
      critHit: won,
    };
  }

  while (pet.exp >= pet.lv * 80) {
    pet.exp -= pet.lv * 80;
    pet.lv += 1;
    pet.atk += 5;
    pet.hp += 20;
    msg = `${msg ? `${msg} | ` : ""}THĂNG CẤP LV.${pet.lv} (${petDisplayName(pet)})!`;
  }

  await saveState("pet", ctx.uid, pet);
  const caption = `🐉 LINH THÚ VIỆN — ${petDisplayName(pet)} (Lv.${pet.lv})\n• ATK: ${pet.atk} | HP: ${pet.hp} | Mood: ${pet.mood}/100 | EXP: ${pet.exp}/${pet.lv * 80}\n${msg ? `• ${msg}\n` : ""}• Lệnh: ${p}thucung choan | tap | dau | doi <rong|phuong|kylan|ho>`;
  if (petBattle) {
    return sendBattleVideo(ctx, petBattle, caption, () => renderPetCard({ userName: nameOf(ctx), pet, actionMsg: msg, balance }));
  }
  return sendGameCanvas(ctx, () => renderPetCard({ userName: nameOf(ctx), pet, actionMsg: msg, balance }), caption);
}

// =====================================================================
// 2. ĐÀO MỎ KHO BÁU VIP (daomo)
// =====================================================================
const ORES = [
  { key: "than", name: "Than Đá", val: 800, w: 34, color: "#94a3b8" },
  { key: "sat", name: "Quặng Sắt", val: 1600, w: 28, color: "#cbd5e1" },
  { key: "vang", name: "Vàng Ròng", val: 3500, w: 20, color: "#fbbf24" },
  { key: "ruby", name: "Hồng Ngọc", val: 6800, w: 11, color: "#fb7185" },
  { key: "kimcuong", name: "Kim Cương", val: 13500, w: 5, color: "#38bdf8" },
  { key: "mythril", name: "Kho Báu Mythril", val: 32000, w: 2, color: "#a78bfa" },
];

export async function renderMineCard({ userName, mine, lastOre, actionMsg, balance }) {
  const W = 920, H = 560;
  const canvas = createCanvas(W, H);
  const c = canvas.getContext("2d");
  drawBackdrop(c, W, H, "#1c1510", "#070709", "rgba(251,191,36,0.22)");
  drawHeader(c, W, "HẦM MỎ KHO BÁU VIP", `Thợ mỏ: ${userName} • Cuốc Lv.${mine.pickLv}`, `SỐ DƯ ${vnd(balance)}`, PALETTE.goldA);

  const sw = (W - 80 - 24) / 3;
  drawStat(c, 40, 134, sw, 104, "CẤP ĐỘ CUỐC", `Lv.${mine.pickLv} (+${(mine.pickLv - 1) * 18}% giá trị)`, PALETTE.amber);
  drawStat(c, 40 + sw + 12, 134, sw, 104, "LẦN ĐÀO TỔNG", `${mine.digs || 0} lượt`, PALETTE.cyan);
  drawStat(c, 40 + (sw + 12) * 2, 134, sw, 104, "VỪA KHAI THÁC", lastOre ? `${lastOre.name}` : "Chưa đào", lastOre?.color || PALETTE.muted);

  drawPanel(c, 40, 256, W - 80, 218, PALETTE.goldB);
  c.textAlign = "left";
  c.fillStyle = PALETTE.goldA;
  c.font = `700 18px ${FONT_UI}`;
  c.fillText("TÚI KHOÁNG SẢN HIỆN CÓ (Gõ !daomo ban để bán toàn bộ)", 64, 292);

  const bw = (W - 144) / 3;
  ORES.forEach((ore, idx) => {
    const col = idx % 3, row = Math.floor(idx / 3);
    const bx = 64 + col * (bw + 12);
    const by = 312 + row * 72;
    const qty = Number(mine.bag?.[ore.key] || 0);
    roundRect(c, bx, by, bw, 58, 12);
    c.fillStyle = qty > 0 ? `${ore.color}20` : "rgba(255,255,255,0.04)";
    c.fill();
    c.strokeStyle = `${ore.color}66`;
    c.lineWidth = 1.5;
    c.stroke();
    c.fillStyle = ore.color;
    c.font = `700 15px ${FONT_UI}`;
    c.fillText(ore.name, bx + 14, by + 24);
    c.fillStyle = PALETTE.text;
    c.font = `800 14px ${FONT_MONO}`;
    c.fillText(`x${qty}  (${vnd(ore.val)}đ)`, bx + 14, by + 46);
  });

  drawFooter(c, W, H, actionMsg || "Lệnh: !daomo (đào mỏ) | !daomo ban (bán túi) | !daomo nangcap (nâng cấp cuốc)", PALETTE.goldA);
  return saveCanvas(canvas, "daomo");
}

async function daoMoCommand(ctx) {
  const p = ctx.prefix;
  const player = await requireRegisteredPlayer(ctx.uid, nameOf(ctx), p, "Đào Mỏ Kho Báu");
  const sub = norm(ctx.args[0]);
  const mine = await loadState("mine", ctx.uid, { pickLv: 1, digs: 0, bag: {} });
  if (!mine.bag) mine.bag = {};
  let balance = player.coins;
  let lastOre = null;
  let msg = "";

  if (["ban", "bán", "sell"].includes(sub)) {
    let total = 0;
    let count = 0;
    const mult = 1 + (mine.pickLv - 1) * 0.18;
    for (const ore of ORES) {
      const q = Number(mine.bag[ore.key] || 0);
      if (q > 0) {
        total += Math.floor(q * ore.val * mult);
        count += q;
        mine.bag[ore.key] = 0;
      }
    }
    if (count === 0) return ctx.fail(`Túi khoáng sản đang trống! Gõ ${p}daomo để đào trước.`);
    const next = await changeCoins(ctx.uid, total, { win: true, xp: Math.min(60, count * 5), name: nameOf(ctx) });
    balance = next.coins;
    msg = `Đã bán ${count} khoáng sản thu về +${vnd(total)} VNĐ!`;
  } else if (["nangcap", "up", "upgrade"].includes(sub)) {
    const cost = mine.pickLv * 18_000;
    if (balance < cost) return ctx.fail(`Cần ${fmtCoins(cost)} để nâng cấp Cuốc lên Lv.${mine.pickLv + 1}!`);
    const next = await changeCoins(ctx.uid, -cost, { xp: 25, name: nameOf(ctx) });
    balance = next.coins;
    mine.pickLv += 1;
    msg = `Nâng cấp Cuốc lên Lv.${mine.pickLv} thành công (-${vnd(cost)}đ)!`;
  } else {
    const wait = takeCooldown(`daomo:${ctx.uid}`, 25_000);
    if (wait > 0) return ctx.fail(`⏳ Đang nạp sức đào mỏ! Thử lại sau ${fmtWait(wait)}.`);
    lastOre = weightedPick(ORES);
    const qty = Math.random() < 0.15 * Math.min(3, mine.pickLv) ? 2 : 1;
    mine.bag[lastOre.key] = Number(mine.bag[lastOre.key] || 0) + qty;
    mine.digs = (mine.digs || 0) + 1;
    msg = `Đào trúng x${qty} ${lastOre.name} (trị giá ~${vnd(lastOre.val * qty)}đ)!`;
  }

  await saveState("mine", ctx.uid, mine);
  const caption = `⛏️ ĐÀO MỎ KHO BÁU (Cuốc Lv.${mine.pickLv})\n• ${msg}\n• Số dư: ${fmtCoins(balance)} | Lệnh: ${p}daomo | ${p}daomo ban | ${p}daomo nangcap`;
  if (lastOre) {
    const qty = Number(msg.match(/x(\d+)/)?.[1] || 1);
    return sendMiningVideo(
      ctx,
      { userName: nameOf(ctx), pickLv: mine.pickLv, lastOre, qty, valTotal: lastOre.val * qty, balance },
      caption,
      () => renderMineCard({ userName: nameOf(ctx), mine, lastOre, actionMsg: msg, balance }),
    );
  }
  return sendGameCanvas(ctx, () => renderMineCard({ userName: nameOf(ctx), mine, lastOre, actionMsg: msg, balance }), caption);
}

export const COMMANDS = {
  thucung: { run: thuCungCommand, cat: "game", cooldown: 3, role: "user", short: "tc", aliases: ["tc", "pet", "nuoipet"], usage: "{p}thucung [choan|tap|dau|doi]", desc: "[Cần ĐK] Nuôi Thần Thú & Đấu Trường Video" },
  daomo: { run: daoMoCommand, cat: "game", cooldown: 2, role: "user", short: "dm", aliases: ["dm", "khobau", "daovang"], usage: "{p}daomo [ban|nangcap]", desc: "[Cần ĐK] Đào Mỏ Kho Báu Video nâng cuốc VIP" },
};
