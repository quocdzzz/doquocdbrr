// Verification tests for newly added commands (no live Zalo login required).
import assert from "node:assert/strict";
import { COMMANDS } from "../src/commands/index.js";
import { solarToLunar } from "../src/commands/info.js";
import { parseBet, fmtCoins, calcLoanInterest, LOAN_INTEREST_PER_HOUR, LOAN_TERM_MS } from "../src/database/game.js";
import { detectDownloadableLink, sendDownloadedMedia } from "../src/services/auto-download.js";
import { netOptions, sendRemoteVideoViaZalo } from "../src/services/net-safe.js";
import { NOITU_SET, NOITU_STARTERS, DOANTU_BANK, VUA_TIENG_VIET_BANK, DHBC_BANK, ALTP_BANK } from "../src/data/game-data.js";

// 1. Verify all safe requested commands are registered (by name or alias)
const allRegistered = new Set();
for (const [name, cmd] of Object.entries(COMMANDS)) {
  allRegistered.add(name);
  for (const a of cmd.aliases || []) allRegistered.add(a);
}

const EXPECTED = [
  "uplocal", "help", "game", "donate", "command", "simsimi",
  "gemini", "geminiimage", "gpt", "kiki", "google", "googlenews",
  "googleaisearch", "image", "pinterest", "girl", "boy", "cosplay",
  "anime", "vdboy", "vdgirl", "vdcos", "vdanime", "info", "qrcard",
  "card", "detail", "speedtest", "benchmark", "topchat", "gifvd",
  "giftext", "clock", "stickerzalo", "sticker", "tenorsticker",
  "stickerlocal", "sendgif", "sendfile", "editvoice", "editvideo",
  "simphongthuy", "phatnguoi", "dangky", "nongtrai", "baucua",
  "daptrung", "taixiu", "chanle", "keobuabao", "vietlott655",
  "facebookprofile", "i4tiktok", "tiktok", "youtube", "capcut",
  "truyentranh", "dich", "qrbank", "getlink", "getmessage", "getvoice",
  "dinhgia", "thoitiet", "quocgia", "lovelink", "soundcloud", "mixcloud",
  "zingmp3", "zingchart", "nhaccuatui", "spotify", "spotifydownload",
  "voice", "truyencuoi", "tarrot", "poststatus", "createqr", "qrcode",
  "lichhoathinh3dtrungquoc", "hoathinh3dtrungquoc", "hoathinh3dtrungquocthuyetminh",
  "lienquanmobile", "lienminhhuyenthoai", "doanso", "caothap", "noitu",
  "doantu", "vuatiengviet", "duoihinhbatchu", "caro", "ransanmoi",
  "zombie", "candy", "ailatrieuphu", "cauca", "zaclwarrior", "xoso",
  "lich", "checkvirus", "checkdomain", "checkip", "giavang", "social",
  "matchmaking", "lamnet", "pexelsimage", "mybot", "vdchill", "vdsad",
  "vdtet", "vdgai", "gif", "giftcode", "baccarat", "xidach", "masoi",
  "lieng", "baicao", "chess", "sim", "giaxang", "tiente", "cophieu",
  "crypto", "laisuat", "shopee", "cellphone", "memevoice", "poker",
];

const missing = EXPECTED.filter((c) => !allRegistered.has(c));
assert.deepEqual(missing, [], `Missing commands: ${missing.join(", ")}`);

// 2. Verify excluded unsafe/NSFW/piracy commands are NOT registered
for (const banned of ["spamsms", "truyensex", "dú", "vdvuto", "vdsexy", "motphim", "khophim", "lauphim"]) {
  assert.ok(!allRegistered.has(banned), `Banned command should not exist: ${banned}`);
}

// 3. Verify Lunar Calendar accuracy (Tet Nguyen Dan 2025 = 29/01/2025 -> 1/1/2025 lunar)
const tet2025 = solarToLunar(29, 1, 2025, 7);
assert.equal(tet2025.day, 1);
assert.equal(tet2025.month, 1);
assert.equal(tet2025.year, 2025);

// 4. Verify virtual bet parsing & 10k/h loan interest calculation
assert.equal(parseBet("10k", 50000), 10000);
assert.equal(parseBet("1.5m", 5000000), 1500000);
assert.equal(parseBet("all", 12345), 12345);
assert.equal(parseBet("50", 1000, 100), null);
assert.equal(fmtCoins(50000), "50 nghìn VNĐ");
assert.equal(LOAN_INTEREST_PER_HOUR, 10_000);
assert.equal(LOAN_TERM_MS, 2 * 3_600_000);
const loanDueCheck1 = calcLoanInterest({ principal: 100_000, createdAt: 1_000_000 }, 1_000_000 + 30 * 60_000);
assert.equal(loanDueCheck1.hours, 1);
assert.equal(loanDueCheck1.interest, 10_000);
assert.equal(loanDueCheck1.total, 110_000);
assert.equal(loanDueCheck1.overdue, false);
const loanDueCheck2 = calcLoanInterest({ principal: 100_000, createdAt: 1_000_000 }, 1_000_000 + 2.5 * 3_600_000);
assert.equal(loanDueCheck2.hours, 3);
assert.equal(loanDueCheck2.interest, 30_000);
assert.equal(loanDueCheck2.total, 130_000);
assert.equal(loanDueCheck2.overdue, true);
for (const cmd of ["trutiengame", "trugame", "truvnd", "vay", "chovay", "trano", "sono"]) {
  assert.ok(allRegistered.has(cmd), `Missing game finance command: ${cmd}`);
}

// 5. Smoke-test pure offline command handlers via fake ctx
const replies = [];
const makeCtx = (args = [], rest = "") => ({
  prefix: "!", uid: "123456", name: "Tester", args, rest, isGroup: true, isAdmin: true, isOwner: true,
  message: { threadId: "999999", type: 1, data: { uidFrom: "123456", dName: "Tester", content: "", mentions: [] } },
  api: { getBotId: () => "999", botConfig: { prefix: "!", isMain: true, nameServer: "Shop" } },
  ok: async (m) => { replies.push({ ok: true, m }); },
  fail: async (m) => { replies.push({ ok: false, m }); },
});

await COMMANDS.lich.run(makeCtx(["29/01/2025"], "29/01/2025"));
assert.match(replies.at(-1).m, /1\/1\/2025/);

await COMMANDS.simphongthuy.run(makeCtx(["0987654321"], "0987654321"));
assert.match(replies.at(-1).m, /Viettel/);

await COMMANDS.laisuat.run(makeCtx(["100000000", "6", "12", "don"], "100000000 6 12 don"));
assert.match(replies.at(-1).m, /6\.000\.000/);

await COMMANDS.tarrot.run(makeCtx(["3"], "3"));
assert.match(replies.at(-1).m, /Quá khứ[\s\S]*Hiện tại[\s\S]*Tương lai/);

await COMMANDS.truyencuoi.run(makeCtx());
assert.match(replies.at(-1).m, /TRUYỆN CƯỜI/);

await COMMANDS.lovelink.run(makeCtx(["Nam", "|", "Lan"], "Nam | Lan"));
assert.match(replies.at(-1).m, /ĐỘ HỢP ĐÔI/);

await COMMANDS.benchmark.run(makeCtx());
assert.match(replies.at(-1).m, /BENCHMARK HỆ THỐNG BOT/);

await COMMANDS.lichhoathinh3dtrungquoc.run(makeCtx(["7"], "7"));
assert.match(replies.at(-1).m, /Phàm Nhân Tu Tiên/);

await COMMANDS.lienquanmobile.run(makeCtx(["Florentino"], "Florentino"));
assert.match(replies.at(-1).m, /Florentino/);

// 6. Verify Auto Download command & link detection
assert.ok(allRegistered.has("autodown") && allRegistered.has("autodownload"));
assert.deepEqual(detectDownloadableLink("xem clip này https://vt.tiktok.com/ZSY12345/ hay quá"), { platform: "tiktok", url: "https://vt.tiktok.com/ZSY12345/" });
assert.deepEqual(detectDownloadableLink("https://x.com/user/status/1234567890"), { platform: "twitter", url: "https://x.com/user/status/1234567890" });
assert.deepEqual(detectDownloadableLink("https://www.instagram.com/reel/ABC123/"), { platform: "instagram", url: "https://www.instagram.com/reel/ABC123/" });
assert.equal(detectDownloadableLink("không có link gì"), null);

// 7. Verify upgraded game dictionaries & question banks
assert.ok(NOITU_SET.size >= 1500, `Expected >= 1500 noitu words, got ${NOITU_SET.size}`);
assert.ok(NOITU_STARTERS.length >= 200, `Expected >= 200 starter words, got ${NOITU_STARTERS.length}`);
assert.ok(NOITU_SET.has("bầu trời") && NOITU_SET.has("trời xanh"));
assert.ok(!NOITU_SET.has("xanh hahahaha"));
assert.ok(DOANTU_BANK.length >= 30 && VUA_TIENG_VIET_BANK.length >= 30 && DHBC_BANK.length >= 30 && ALTP_BANK.length >= 25);

// 8. Verify infozalo / zalo / tt tagged-user lookup + profile card rendering
for (const alias of ["infozalo", "zalo", "tt", "infouser", "whois", "checkzalo", "detail"]) {
  assert.ok(allRegistered.has(alias), `Missing Zalo info command/alias: ${alias}`);
}
let sentZaloCard = null;
const tagCtx = {
  ...makeCtx([], ""),
  message: {
    threadId: "888888",
    type: 1,
    data: {
      uidFrom: "123456",
      dName: "Tester",
      content: "!infozalo @Minh Anh",
      mentions: [{ uid: "9876543210", pos: 10, len: 9 }],
    },
  },
  api: {
    getBotId: () => "999",
    botConfig: { prefix: "!", isMain: true, nameServer: "Shop" },
    getUserInfo: async (uid, opts) => {
      assert.equal(uid, "9876543210");
      assert.equal(opts?.force, true);
      return {
        changed_profiles: {
          "9876543210_0": {
            displayName: "Minh Anh",
            zaloName: "Minh Anh Official",
            username: "minhanh99",
            gender: 1,
            sdob: "15/08/2001",
            status: "Sống vui mỗi ngày",
            isActive: 1,
            isActiveWeb: 1,
            createdTs: 1609459200,
          },
        },
      };
    },
    getGroupInfo: async () => ({
      gridInfoMap: { "888888": { creatorId: "111", adminIds: ["9876543210"] } },
    }),
    sendMessage: async (payload) => {
      sentZaloCard = payload;
      return { ok: true };
    },
  },
};
await COMMANDS.infozalo.run(tagCtx);
assert.ok(sentZaloCard, "Expected infozalo to send a profile card message");
assert.equal(sentZaloCard.attachments?.length, 1);
assert.match(sentZaloCard.msg, /Minh Anh/);
assert.match(sentZaloCard.msg, /9876543210/);
assert.match(sentZaloCard.msg, /Nữ/);
assert.match(sentZaloCard.msg, /15\/08\/2001/);
assert.match(sentZaloCard.msg, /Phó nhóm/);
assert.match(sentZaloCard.msg, /Online \(Điện thoại, Web\)/);

// 9. Verify video commands download locally -> upload to Zalo host before calling api.sendVideo
{
  const http = await import("node:http");
  const fs = await import("node:fs");
  const mp4File = new URL("./media/a.mp4", import.meta.url);
  const pngFile = new URL("./media/a.png", import.meta.url);
  const srv = http.createServer((req, res) => {
    if (req.url === "/vid.mp4") {
      res.writeHead(200, { "content-type": "video/mp4" });
      fs.createReadStream(mp4File).pipe(res);
    } else if (req.url === "/cov.jpg") {
      res.writeHead(200, { "content-type": "image/png" });
      fs.createReadStream(pngFile).pipe(res);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  netOptions.allowPrivateHosts = true;
  let uploadedPaths = [];
  let thumbPaths = [];
  let sentVideoPayload = null;
  const fakeVideoApi = {
    getBotId: () => "999",
    uploadAttachment: async (paths, _tid, _type, opts) => {
      assert.equal(opts?.uploadCloud, true);
      assert.ok(fs.existsSync(paths[0]), "Video must be downloaded locally before uploadAttachment");
      uploadedPaths.push(paths[0]);
      return [{ fileUrl: "https://f16-zfcloud.zdn.vn/test_video.mp4?createby=NguyenPhiHoang_Bot" }];
    },
    uploadThumbnailVideo: async (src) => {
      assert.ok(fs.existsSync(src), "Thumbnail source must exist locally");
      thumbPaths.push(src);
      return { url: "https://f16-zfcloud.zdn.vn/test_thumb.jpg" };
    },
    sendVideo: async (payload) => {
      sentVideoPayload = payload;
      return { msgId: "1" };
    },
  };
  const fakeMsg = { threadId: "888888", type: 1, data: { uidFrom: "123456" } };

  await sendDownloadedMedia(fakeVideoApi, fakeMsg, {
    type: "video",
    videoUrl: `http://127.0.0.1:${port}/vid.mp4`,
    thumbnail: `http://127.0.0.1:${port}/cov.jpg`,
    duration: 5000,
    caption: "Video Test Zalo Host",
  });
  assert.equal(uploadedPaths.length, 1);
  assert.equal(thumbPaths.length, 1);
  assert.equal(sentVideoPayload?.videoUrl, "https://f16-zfcloud.zdn.vn/test_video.mp4?createby=NguyenPhiHoang_Bot");
  assert.equal(sentVideoPayload?.thumbnail, "https://f16-zfcloud.zdn.vn/test_thumb.jpg");
  assert.equal(sentVideoPayload?.message?.text, "Video Test Zalo Host");
  assert.ok(!fs.existsSync(uploadedPaths[0]), "Temp video file must be cleaned up after sendVideo");

  netOptions.allowPrivateHosts = false;
  srv.close();
}

// 10. Verify shortened aliases across games & tools + upgraded luxury PNG renderers
{
  const SHORT_ALIAS_CHECKS = [
    ["tx", "taixiu"], ["bc", "baucua"], ["cl", "chanle"], ["dt", "daptrung"],
    ["vl", "vietlott655"], ["ct", "caothap"], ["bcr", "baccarat"], ["bj", "xidach"],
    ["lg", "lieng"], ["3la", "baicao"], ["pk", "poker"], ["ntr", "nongtrai"],
    ["cc", "cauca"], ["zw", "zaclwarrior"], ["kbb", "keobuabao"], ["ds", "doanso"],
    ["nt", "noitu"], ["dtu", "doantu"], ["vtv", "vuatiengviet"], ["dhbc", "duoihinhbatchu"],
    ["altp", "ailatrieuphu"], ["cr", "caro"], ["cv", "chess"], ["rsm", "ransanmoi"],
    ["zb", "zombie"], ["cd", "candy"], ["ms", "masoi"], ["nh", "nohu"],
    ["rl", "roulette"], ["xd", "xocdia"], ["tl", "crash"], ["dmin", "domin"],
    ["vq", "vongquay"], ["dx", "duaxe"], ["dg", "daga"], ["sl", "sungluc"],
    ["tp", "typhu"], ["gm", "giaima"], ["th", "toanhoc"], ["lt", "latthe"],
    ["tc", "thucung"], ["dm", "daomo"], ["dl", "daily"], ["hs", "hoso"],
    ["tg", "thamgia"], ["hp", "huyphong"], ["gc", "giftcode"], ["bt", "bufftien"],
    ["h", "help"], ["mn", "menu"], ["mb", "mybot"], ["stt", "poststatus"], ["xs", "xoso"],
    ["ttiet", "thoitiet"], ["lhh", "lichhoathinh3dtrungquoc"], ["hh3d", "hoathinh3dtrungquoc"],
    ["hhtm", "hoathinh3dtrungquocthuyetminh"], ["fb", "facebookprofile"],
    ["i4tt", "i4tiktok"], ["ttk", "tiktok"], ["yt", "youtube"],
    ["info", "infozalo"],
  ];
  for (const [shortAlias, fullCmd] of SHORT_ALIAS_CHECKS) {
    assert.ok(allRegistered.has(shortAlias), `Missing short alias '${shortAlias}' for '${fullCmd}'`);
    assert.ok(COMMANDS[fullCmd]?.aliases?.includes(shortAlias), `Expected '${shortAlias}' in ${fullCmd}.aliases`);
  }

  for (const removed of ["xu", "weplay", "muaxu", "xuweplay", "shop", "mua", "donhang", "nap", "vi", "sodu", "lichsu", "web", "topnap", "hang", "congtien", "trutien", "duyet", "bank", "log"]) {
    assert.ok(!allRegistered.has(removed), `Removed shop/WePlay command should not exist: ${removed}`);
  }
  assert.ok(allRegistered.has("mybot") && allRegistered.has("mb"), "mybot must remain registered");

  const fsp = await import("node:fs/promises");
  const { createAccountCard } = await import("../src/utils/card-canvas.js");
  const { createPriceImage } = await import("../src/utils/price-canvas.js");
  const pngAttachments = [];
  const imgCtx = (rest = "") => ({
    ...makeCtx(rest ? rest.split(/\s+/) : [], rest),
    api: {
      getBotId: () => "999",
      botConfig: { prefix: "^", isMain: true, nameServer: "Bot9 VIP" },
      sendMessage: async (payload) => {
        for (const p of payload.attachments || []) {
          const buf = await fsp.readFile(p);
          assert.equal(buf[0], 0x89);
          assert.ok(buf.length > 3000, `PNG too small: ${p} (${buf.length})`);
          pngAttachments.push(p);
        }
        return { ok: true };
      },
    },
  });
  await COMMANDS.clock.run(imgCtx(""));
  await COMMANDS.poststatus.run(imgCtx("Chơi game vui vẻ anh em ơi!"));
  await COMMANDS.mybot.run(makeCtx(["help"], "help"));
  assert.match(replies.at(-1).m, /THUÊ BOT \(MYBOT\)/);
  assert.equal(pngAttachments.length, 2, "Expected upgraded clock & poststatus PNGs");

  const cardPng = await createAccountCard({
    name: "Khách VIP",
    uid: "123456",
    role: "VIP MEMBER",
    balance: "500.000 VNĐ",
    shop: "BOT9 ZALO",
    stats: [{ label: "CHIẾN THẮNG", value: "25" }, { label: "CẤP ĐỘ", value: "12" }],
    footer: "Hỗ trợ lệnh gọn ^tx ^bc ^cl ^kbb",
  });
  const pricePng = await createPriceImage({
    title: "BẢNG GÓI THUÊ BOT VIP",
    subtitle: "Hỗ trợ tự động 24/7",
    cards: [{ label: "GÓI 1", qty: "7 Ngày", price: "30.000đ" }, { label: "GÓI 2", qty: "30 Ngày", price: "100.000đ" }],
    notes: ["Gõ ^mb thue để quét QR thuê bot!"],
  });
  for (const p of [cardPng, pricePng]) {
    try {
      const buf = await fsp.readFile(p);
      assert.equal(buf[0], 0x89);
      assert.ok(buf.length > 3000);
    } finally {
      await fsp.unlink(p).catch(() => {});
    }
  }
}

// 11. Verify !bot rs sends text-only (no image), writes restart notice, exits cleanly & fast, and index/bots stay lazy-loaded
{
  const fsp = await import("node:fs/promises");
  const { promisify } = await import("node:util");
  const { execFile } = await import("node:child_process");
  const execFileAsync = promisify(execFile);

  await COMMANDS.bot.run(makeCtx([], ""));
  assert.match(replies.at(-1).m, /không ảnh.*!bot rs/i);

  const indexSrc = await fsp.readFile(new URL("../index.js", import.meta.url), "utf8");
  assert.ok(!indexSrc.includes("bot-restart-canvas"), "index.js must not import bot-restart-canvas");
  assert.ok(!indexSrc.includes("sendMessageImageNotQuote"), "index.js must not send restart images");

  const { preloadCommands } = await import("../src/services/bots.js");
  assert.equal(typeof preloadCommands, "function");

  const noticePath = new URL("../bin/restart-notice.json", import.meta.url);
  const subScript = `
    import assert from "node:assert/strict";
    import { handleMessage } from "./src/commands/index.js";
    const sent = [];
    let images = 0;
    const api = {
      getBotId: () => "999",
      sentRecently: () => false,
      botConfig: { prefix: "!", isMain: true, ownerId: "123456", ownerIsSelf: true, nameServer: "Bot9" },
      addReaction: async () => {},
      sendImage: async () => { images++; return {}; },
      sendMessage: async (p) => { if (p?.attachments?.length) images++; sent.push(typeof p === "string" ? p : p?.msg || ""); return {}; },
    };
    const msg = { type: 0, threadId: "777", isSelf: false, data: { uidFrom: "123456", dName: "Admin", content: "!bot rs test nhanh", mentions: [], msgId: "m1", cliMsgId: "m1" } };
    await handleMessage(api, msg);
    assert.equal(images, 0, "bot rs must not send any image");
    assert.ok(sent.some((t) => /Đang khởi động lại bot/i.test(t)), "expected fast text restart confirmation");
  `;
  const t0 = Date.now();
  try {
    await execFileAsync(process.execPath, ["--input-type=module", "-e", subScript], { cwd: new URL("..", import.meta.url) });
    const dt = Date.now() - t0;
    const noticeRaw = JSON.parse(await fsp.readFile(noticePath, "utf8"));
    assert.equal(noticeRaw.reason, "test nhanh");
    assert.equal(Number(noticeRaw.commandCount), Object.keys(COMMANDS).length);
    assert.ok(dt < 5000, `Expected subprocess exit cleanly in <5s, got ${dt}ms`);
  } finally {
    await fsp.unlink(noticePath).catch(() => {});
  }
}

console.log(`ALL EXTRA COMMAND CHECKS PASSED! Total registered commands: ${Object.keys(COMMANDS).length}, Noitu dictionary: ${NOITU_SET.size} words`);
