import fs from "node:fs/promises";
import path from "node:path";
import { getContent, removeMention } from "../utils/format-util.js";
import { MessageType } from "../api-zalo/index.js";
import { isAdmin, isLeader, isHighAdmin } from "../database/admins.js";
import { setSetting, getSetting } from "../database/db.js";
import { getGroupSettings, updateGroupSettings } from "../services/group-settings.js";
import { sendMessageFromSQL } from "../chat-style/chat-style.js";
import { helpCommand, menuCommand, cmdCommand } from "./help.js";
import { adminCommand } from "./admin.js";
import { mybotCommand } from "./mybot.js";
import { getManagerCommandConfig } from "../manager-bot/runtime.js";
import { myaccCommand } from "./myacc.js";
import { handleShopChat } from "./chat.js";
import { replyCommand, getReplySettings, replyEnabled } from "./reply.js";
import { stickerCommand, zaloStickerCommand } from "./sticker.js";
import { joinCommand, autoJoinCommand } from "./join.js";
import { autoDownloadCommand } from "./auto-download.js";
import { prServiceCommand, welcomePmCommand } from "./pr.js";
import { listGroupsCommand } from "./groups.js";
import { autoJoinFromMessage } from "../services/auto-join.js";
import { reactOk, startClock } from "../services/reactions.js";
import { recordGroupMessage } from "../database/game.js";
import { autoDownloadFromMessage } from "../services/auto-download.js";
import { shutdown, isStopping } from "../services/shutdown.js";
import { runAntis } from "../services/anti.js";
import { readConfig, updateConfig } from "../utils/io-json.js";
import { formatDurationVN, currentRamMB } from "../utils/system-info.js";
import { allApis, getMainApi } from "../services/bots.js";
import { groupToggleCommand, antiLinkCommand, muteCommand, unmuteCommand } from "./group-settings.js";
import { angryDeleteCommand } from "../services/angry-delete.js";
import {
  geminiCommand, geminiImageCommand, gptCommand, simsimiCommand, kikiCommand,
  googleCommand, googleNewsCommand, googleAiSearchCommand, translateCommand, voiceCommand,
} from "./ai.js";
import {
  upLocalCommand, donateCommand, cardCommand, qrCardCommand, detailCommand, zaloInfoCommand,
  speedtestCommand, benchmarkCommand, topChatCommand, clockCommand, createQrCommand,
  decodeQrCommand, qrBankCommand, getLinkCommand, getMessageCommand, getVoiceCommand,
  postStatusCommand, sendGifCommand, sendFileCommand, stickerLocalCommand, tenorStickerCommand,
  gifVideoCommand, gifTextCommand, editVoiceCommand, editVideoCommand, sharpenImageCommand, memeVoiceCommand,
} from "./utilities.js";
import {
  calendarCommand, weatherCommand, countryCommand, lotteryCommand, goldPriceCommand,
  fuelPriceCommand, currencyCommand, stockCommand, cryptoCommand, interestCommand,
  trafficFineCommand, simCommand, simFengShuiCommand, appraiseCommand, checkDomainCommand,
  checkIpCommand, checkVirusCommand, shopeeCommand, cellphoneCommand, lqmCommand,
  lolCommand, tarotCommand, jokeCommand, loveLinkCommand, matchmakingCommand, socialCommand,
} from "./info.js";
import {
  imageSearchCommand, pinterestCommand, pexelsImageCommand, sfwPhotoCommand, sfwVideoCommand,
  facebookProfileCommand, infoTikTokCommand, tiktokCommand, isPickingTikTok, handleTikTokChoice, youtubeCommand, capcutCommand,
  soundcloudCommand, isPickingMusic, handleMusicChoice, mixcloudCommand, zingMp3Command, zingChartCommand, nhacCuaTuiCommand,
  spotifyCommand, spotifyDownloadCommand, mangaCommand, donghuaScheduleCommand, donghuaSearchCommand,
} from "./media.js";
import {
  registerGameCommand, dailyCommand, profileGameCommand, buffMoneyCommand, deductGameMoneyCommand,
  loanCommand, lendCommand, repayLoanCommand,
  gameHubCommand, giftcodeCommand, taiXiuCommand, bauCuaCommand,
  chanLeCommand, rpsCommand, eggSmashCommand, vietlottCommand, caoThapCommand,
  baccaratCommand, xiDachCommand, liengCommand, baiCaoCommand, pokerCommand,
  handleActiveCasinoGame,
} from "./games-casino.js";
import {
  joinRoomCommand, startRoomCommand, cancelRoomCommand, handleActiveGroupRoomMessage,
} from "./games-casino-tables.js";
import {
  guessNumberCommand, wordChainCommand, guessWordCommand, vuaTiengVietCommand, dhbcCommand,
  millionaireCommand, caroCommand, chessCommand, snakeCommand, zombieCommand,
  candyCommand, werewolfCommand, farmCommand, fishingCommand, zaclWarriorCommand,
  handleActiveWordGame,
} from "./games-word.js";
import { EXTRA_GAME_COMMANDS, handleActiveExtraGames } from "./games-extra/index.js";

/**
 * role: who may run it ("user" | "admin" | "owner"). mainOnly: only on the main bot, not on rented bots,
 * because shop, wallet and rental data belong to the main bot's owner.
 * Thêm lệnh mới: viết hàm (ctx) => {...} rồi thêm một dòng vào đây.
 */
// usage/desc feed !help (canvas) and !cmd. {p} = prefix.
export const COMMANDS = {
  help: { run: helpCommand, cat: "system", cooldown: 10, role: "user", aliases: ["h"], usage: "{p}help [nhóm|trang]", desc: "Xem chi tiết lệnh theo nhóm" },
  menu: { run: menuCommand, cat: "system", cooldown: 10, role: "user", short: "mn", aliases: ["mn"], usage: "{p}menu [nhóm]", desc: "Ảnh bảng Menu toàn bộ lệnh bot" },
  cmd: { run: cmdCommand, cat: "system", cooldown: 5, role: "user", aliases: ["command"], usage: "{p}cmd [admin|map|find <từ>]", desc: "Chi tiết lệnh, quyền hạn" },
  mybot: { run: mybotCommand, cat: "system", role: "user", short: "mb", aliases: ["mb"], usage: "{p}mybot", desc: "Quản lý bot Zalo" },
  // These also work on rented bots, where the renter is the admin.
  sticker: { run: stickerCommand, cat: "tool", cooldown: 10, role: "user", short: "stk", aliases: ["stk", "cstk"], usage: "{p}sticker (reply ảnh/video)", desc: "Tạo sticker từ ảnh, video, gif" },
  stkzalo: { run: zaloStickerCommand, cat: "tool", cooldown: 5, role: "user", short: "stkz", aliases: ["stkz", "stickerzalo"], usage: "{p}stkzalo <từ khoá|id>", desc: "Gửi sticker Zalo" },

  // --- AI, Tìm kiếm, Dịch & Giọng nói ---
  gemini: { run: geminiCommand, cat: "ai", cooldown: 5, role: "user", short: "gem", aliases: ["gem"], usage: "{p}gemini <câu hỏi>", desc: "Hỏi đáp AI Gemini (hỗ trợ reply ảnh)" },
  geminiimage: { run: geminiImageCommand, cat: "ai", cooldown: 15, role: "user", short: "gimg", aliases: ["gimg", "ve"], usage: "{p}geminiimage <mô tả>", desc: "Vẽ ảnh bằng Gemini AI" },
  gpt: { run: gptCommand, cat: "ai", cooldown: 5, role: "user", usage: "{p}gpt <câu hỏi>", desc: "Hỏi đáp AI GPT" },
  simsimi: { run: simsimiCommand, cat: "ai", cooldown: 3, role: "user", usage: "{p}simsimi <nội dung>", desc: "Trò chuyện vui với SimSimi" },
  kiki: { run: kikiCommand, cat: "ai", cooldown: 3, role: "user", usage: "{p}kiki <câu hỏi>", desc: "Trợ lý hỏi nhanh Kiki" },
  google: { run: googleCommand, cat: "ai", cooldown: 5, role: "user", short: "gg", aliases: ["gg"], usage: "{p}google <từ khoá>", desc: "Tìm kiếm web nhanh" },
  googlenews: { run: googleNewsCommand, cat: "ai", cooldown: 8, role: "user", short: "gn", aliases: ["gn", "gnews"], usage: "{p}googlenews [chủ đề]", desc: "Đọc tin tức Google News mới nhất" },
  googleaisearch: { run: googleAiSearchCommand, cat: "ai", cooldown: 8, role: "user", short: "gai", aliases: ["gai"], usage: "{p}googleaisearch <câu hỏi>", desc: "Tìm kiếm & tổng hợp bằng AI" },
  dich: { run: translateCommand, cat: "ai", cooldown: 3, role: "user", aliases: ["tr"], usage: "{p}dich [ngôn ngữ] <văn bản>", desc: "Dịch đa ngôn ngữ (hỗ trợ reply)" },
  voice: { run: voiceCommand, cat: "ai", cooldown: 6, role: "user", usage: "{p}voice [vi|en] <văn bản>", desc: "Chuyển văn bản thành giọng nói" },

  // --- Tiện ích Zalo, Hệ thống & Media ---
  uplocal: { run: upLocalCommand, cat: "tool", role: "admin", usage: "{p}uplocal <nhóm> [link]", desc: "Lưu ảnh/video/sticker vào kho local" },
  donate: { run: donateCommand, cat: "tool", cooldown: 10, role: "user", usage: "{p}donate [số tiền]", desc: "Hiển thị QR ủng hộ chủ bot" },
  card: { run: cardCommand, cat: "tool", cooldown: 5, role: "user", usage: "{p}card [@tag|uid] [chữ]", desc: "Gửi danh thiếp Zalo" },
  qrcard: { run: qrCardCommand, cat: "tool", cooldown: 6, role: "user", usage: "{p}qrcard [@tag|uid]", desc: "Lấy mã QR tài khoản Zalo" },
  infozalo: { run: zaloInfoCommand, cat: "tool", cooldown: 5, role: "user", short: "tt", aliases: ["zalo", "tt", "info", "infouser", "whois", "checkzalo"], usage: "{p}infozalo [@tag|reply]", desc: "Ảnh thẻ & thông tin Zalo người được tag" },
  detail: { run: detailCommand, cat: "tool", cooldown: 5, role: "user", usage: "{p}detail [@tag|reply|uid]", desc: "Xem thông tin chi tiết Zalo" },
  speedtest: { run: speedtestCommand, cat: "tool", cooldown: 20, role: "user", short: "spdt", aliases: ["spdt"], usage: "{p}speedtest", desc: "Đo tốc độ mạng máy chủ bot" },
  benchmark: { run: benchmarkCommand, cat: "tool", cooldown: 15, role: "user", short: "bm", aliases: ["bm"], usage: "{p}benchmark", desc: "Đo CPU/RAM/Event-loop của bot" },
  topchat: { run: topChatCommand, cat: "tool", cooldown: 10, role: "user", short: "tch", aliases: ["tch"], usage: "{p}topchat [số lượng]", desc: "Bảng xếp hạng tương tác nhóm" },
  clock: { run: clockCommand, cat: "tool", cooldown: 10, role: "user", usage: "{p}clock", desc: "Ảnh đồng hồ giờ Việt Nam" },
  createqr: { run: createQrCommand, cat: "tool", cooldown: 5, role: "user", short: "cqr", aliases: ["cqr"], usage: "{p}createqr <nội dung>", desc: "Tạo mã QR từ chữ hoặc link" },
  qrcode: { run: decodeQrCommand, cat: "tool", cooldown: 5, role: "user", short: "qr", aliases: ["qr"], usage: "{p}qrcode (reply ảnh QR)", desc: "Quét và giải mã QR từ ảnh" },
  qrbank: { run: qrBankCommand, cat: "tool", cooldown: 6, role: "user", short: "qrb", aliases: ["qrb"], usage: "{p}qrbank <bank> <stk> [tiền]", desc: "Tạo mã VietQR ngân hàng bất kỳ" },
  getlink: { run: getLinkCommand, cat: "tool", cooldown: 3, role: "user", short: "gl", aliases: ["gl"], usage: "{p}getlink (reply media)", desc: "Lấy link trực tiếp ảnh/video/file" },
  getmessage: { run: getMessageCommand, cat: "tool", cooldown: 3, role: "user", short: "gmsg", aliases: ["gmsg"], usage: "{p}getmessage (reply)", desc: "Xem metadata tin nhắn" },
  getvoice: { run: getVoiceCommand, cat: "tool", cooldown: 8, role: "user", short: "gv", aliases: ["gv"], usage: "{p}getvoice (reply audio/video)", desc: "Chuyển audio/video thành voice Zalo" },
  poststatus: { run: postStatusCommand, cat: "tool", cooldown: 8, role: "user", short: "stt", aliases: ["stt"], usage: "{p}poststatus <nội dung>", desc: "Tạo ảnh thẻ status đẹp" },
  sendgif: { run: sendGifCommand, cat: "tool", cooldown: 5, role: "user", short: "sgif", aliases: ["sgif"], usage: "{p}sendgif <từ khoá|link>", desc: "Tìm và gửi ảnh động GIF" },
  gif: { run: sendGifCommand, cat: "tool", cooldown: 5, role: "user", usage: "{p}gif <từ khoá|link>", desc: "Tìm và gửi GIF nhanh" },
  sendfile: { run: sendFileCommand, cat: "tool", cooldown: 8, role: "user", usage: "{p}sendfile <link|tên file>", desc: "Gửi tệp từ link hoặc kho local" },
  stickerlocal: { run: stickerLocalCommand, cat: "tool", cooldown: 5, role: "user", short: "slc", aliases: ["slc"], usage: "{p}stickerlocal [tên]", desc: "Gửi sticker từ kho local" },
  tenorsticker: { run: tenorStickerCommand, cat: "tool", cooldown: 5, role: "user", short: "tstk", aliases: ["tstk"], usage: "{p}tenorsticker <từ khoá>", desc: "Tìm và gửi sticker Tenor" },
  gifvd: { run: gifVideoCommand, cat: "tool", cooldown: 15, role: "user", usage: "{p}gifvd (reply video)", desc: "Chuyển video thành GIF động" },
  giftext: { run: gifTextCommand, cat: "tool", cooldown: 12, role: "user", usage: "{p}giftext <chữ>", desc: "Tạo GIF chữ động nhiều màu" },
  editvoice: { run: editVoiceCommand, cat: "tool", cooldown: 10, role: "user", short: "ev", aliases: ["ev"], usage: "{p}editvoice <hiệu ứng> (reply)", desc: "Chỉnh hiệu ứng giọng nói (bass/chipmunk...)" },
  editvideo: { run: editVideoCommand, cat: "tool", cooldown: 15, role: "user", short: "evd", aliases: ["evd"], usage: "{p}editvideo <fast|slow|mute|...> (reply)", desc: "Chỉnh sửa video nhanh bằng ffmpeg" },
  lamnet: { run: sharpenImageCommand, cat: "tool", cooldown: 10, role: "user", short: "hd", aliases: ["hd"], usage: "{p}lamnet (reply ảnh)", desc: "Làm nét & tăng độ phân giải ảnh" },
  memevoice: { run: memeVoiceCommand, cat: "tool", cooldown: 6, role: "user", short: "mv", aliases: ["mv"], usage: "{p}memevoice [từ khoá]", desc: "Gửi voice meme hài hước" },

  // --- Thông tin đời sống, Tài chính & Giải trí ---
  thoitiet: { run: weatherCommand, cat: "info", cooldown: 5, role: "user", short: "ttiet", aliases: ["ttiet"], usage: "{p}thoitiet [thành phố]", desc: "Dự báo thời tiết hiện tại & 3 ngày" },
  quocgia: { run: countryCommand, cat: "info", cooldown: 5, role: "user", short: "qg", aliases: ["qg"], usage: "{p}quocgia <tên quốc gia>", desc: "Thông tin quốc gia, thủ đô, dân số" },
  lich: { run: calendarCommand, cat: "info", cooldown: 3, role: "user", usage: "{p}lich [dd/mm/yyyy]", desc: "Lịch vạn niên âm/dương, giờ hoàng đạo" },
  xoso: { run: lotteryCommand, cat: "info", cooldown: 8, role: "user", short: "xs", aliases: ["xs"], usage: "{p}xoso [mb|mn|mt]", desc: "Kết quả xổ số 3 miền mới nhất" },
  giavang: { run: goldPriceCommand, cat: "info", cooldown: 8, role: "user", short: "gvang", aliases: ["gvang"], usage: "{p}giavang", desc: "Xem giá vàng SJC / thế giới" },
  giaxang: { run: fuelPriceCommand, cat: "info", cooldown: 8, role: "user", short: "gxang", aliases: ["gxang"], usage: "{p}giaxang", desc: "Cập nhật giá xăng dầu Việt Nam" },
  tiente: { run: currencyCommand, cat: "info", cooldown: 5, role: "user", short: "tygia", aliases: ["tygia"], usage: "{p}tiente <số> <từ> [sang]", desc: "Quy đổi tỷ giá ngoại tệ trực tiếp" },
  cophieu: { run: stockCommand, cat: "info", cooldown: 5, role: "user", short: "cp", aliases: ["cp"], usage: "{p}cophieu <mã CK>", desc: "Tra giá cổ phiếu VN & quốc tế" },
  crypto: { run: cryptoCommand, cat: "info", cooldown: 5, role: "user", short: "coin", aliases: ["coin"], usage: "{p}crypto [btc|eth|sol...]", desc: "Tra giá tiền điện tử trực tiếp" },
  laisuat: { run: interestCommand, cat: "info", cooldown: 3, role: "user", short: "ls", aliases: ["ls"], usage: "{p}laisuat <tiền> <%> <tháng> [kep]", desc: "Tính lãi suất tiết kiệm / vay" },
  phatnguoi: { run: trafficFineCommand, cat: "info", cooldown: 8, role: "user", short: "pn", aliases: ["pn"], usage: "{p}phatnguoi <biển số> [oto|xemay]", desc: "Tra cứu phạt nguội giao thông" },
  sim: { run: simCommand, cat: "info", cooldown: 3, role: "user", usage: "{p}sim <số điện thoại>", desc: "Tra nhà mạng & điểm số SIM" },
  simphongthuy: { run: simFengShuiCommand, cat: "info", cooldown: 3, role: "user", short: "spt", aliases: ["spt"], usage: "{p}simphongthuy <số ĐT>", desc: "Xem phong thủy, âm dương, quẻ SIM" },
  dinhgia: { run: appraiseCommand, cat: "info", cooldown: 3, role: "user", short: "dgia", aliases: ["dgia"], usage: "{p}dinhgia <số ĐT | tên>", desc: "Định giá SIM hoặc tên vui" },
  checkdomain: { run: checkDomainCommand, cat: "info", cooldown: 6, role: "user", short: "cdom", aliases: ["cdom"], usage: "{p}checkdomain <tên miền>", desc: "Kiểm tra DNS & RDAP tên miền" },
  checkip: { run: checkIpCommand, cat: "info", cooldown: 5, role: "user", short: "cip", aliases: ["cip"], usage: "{p}checkip <IP|domain>", desc: "Tra vị trí địa lý & nhà mạng IP" },
  checkvirus: { run: checkVirusCommand, cat: "info", cooldown: 8, role: "user", short: "cvir", aliases: ["cvir"], usage: "{p}checkvirus <link>", desc: "Kiểm tra link độc hại (URLhaus/VT)" },
  shopee: { run: shopeeCommand, cat: "info", cooldown: 3, role: "user", short: "shp", aliases: ["shp"], usage: "{p}shopee <tên sản phẩm>", desc: "Tìm nhanh sản phẩm Shopee / Mall" },
  cellphone: { run: cellphoneCommand, cat: "info", cooldown: 5, role: "user", short: "cps", aliases: ["cps"], usage: "{p}cellphone <tên máy>", desc: "Tra giá điện thoại/laptop CellphoneS" },
  lienquanmobile: { run: lqmCommand, cat: "info", cooldown: 3, role: "user", short: "lqm", aliases: ["lqm"], usage: "{p}lienquanmobile [tướng]", desc: "Tra thông tin tướng Liên Quân Mobile" },
  lienminhhuyenthoai: { run: lolCommand, cat: "info", cooldown: 5, role: "user", short: "lmht", aliases: ["lmht"], usage: "{p}lienminhhuyenthoai <tướng>", desc: "Tra tướng LMHT (Riot Data Dragon)" },
  tarrot: { run: tarotCommand, cat: "info", cooldown: 5, role: "user", usage: "{p}tarrot [3]", desc: "Bói bài Tarot 1 hoặc 3 lá" },
  truyencuoi: { run: jokeCommand, cat: "info", cooldown: 3, role: "user", short: "tcui", aliases: ["tcui"], usage: "{p}truyencuoi", desc: "Đọc truyện cười ngẫu nhiên" },
  lovelink: { run: loveLinkCommand, cat: "info", cooldown: 3, role: "user", short: "love", aliases: ["love"], usage: "{p}lovelink @tag | Tên1 | Tên2", desc: "Bói độ hợp đôi vui" },
  matchmaking: { run: matchmakingCommand, cat: "info", cooldown: 10, role: "user", short: "ghep", aliases: ["ghep"], usage: "{p}matchmaking", desc: "Ghép đôi ngẫu nhiên trong nhóm" },
  social: { run: socialCommand, cat: "info", cooldown: 5, role: "user", usage: "{p}social <link>", desc: "Xem thông tin liên kết MXH" },

  // --- Ảnh, Video, Nhạc & MXH (An toàn SFW) ---
  image: { run: imageSearchCommand, cat: "media", cooldown: 6, role: "user", short: "img", aliases: ["img"], usage: "{p}image <từ khoá>", desc: "Tìm và gửi ảnh theo từ khoá" },
  pinterest: { run: pinterestCommand, cat: "media", cooldown: 6, role: "user", short: "pin", aliases: ["pin"], usage: "{p}pinterest <từ khoá>", desc: "Tìm ảnh Pinterest theo từ khoá" },
  pexelsimage: { run: pexelsImageCommand, cat: "media", cooldown: 6, role: "user", short: "pex", aliases: ["pex"], usage: "{p}pexelsimage <từ khoá>", desc: "Tìm ảnh đẹp chất lượng cao" },
  girl: { run: (ctx) => sfwPhotoCommand(ctx, "girl", "🌸 Ảnh Girl", "vietnamese ao dai portrait"), cat: "media", cooldown: 6, role: "user", usage: "{p}girl", desc: "Gửi ảnh đẹp ngẫu nhiên (SFW)" },
  boy: { run: (ctx) => sfwPhotoCommand(ctx, "boy", "✨ Ảnh Boy", "asian male fashion portrait"), cat: "media", cooldown: 6, role: "user", usage: "{p}boy", desc: "Gửi ảnh nam đẹp ngẫu nhiên" },
  cosplay: { run: (ctx) => sfwPhotoCommand(ctx, "cosplay", "🎭 Ảnh Cosplay", "anime cosplay convention"), cat: "media", cooldown: 6, role: "user", usage: "{p}cosplay", desc: "Gửi ảnh Cosplay ngẫu nhiên (SFW)" },
  anime: { run: (ctx) => sfwPhotoCommand(ctx, "anime", "✨ Ảnh Anime", "anime illustration"), cat: "media", cooldown: 6, role: "user", usage: "{p}anime", desc: "Gửi ảnh Anime ngẫu nhiên" },
  vdboy: { run: (ctx) => sfwVideoCommand(ctx, "vdboy", "🎬 Video Boy", "trai đẹp việt nam"), cat: "media", cooldown: 8, role: "user", usage: "{p}vdboy [từ khoá]", desc: "Tìm & gửi video Boy đẹp trên TikTok" },
  vdgirl: { run: (ctx) => sfwVideoCommand(ctx, "vdgirl", "🎬 Video Girl", "gái xinh việt nam"), cat: "media", cooldown: 8, role: "user", usage: "{p}vdgirl [từ khoá]", desc: "Tìm & gửi video Girl xinh trên TikTok (SFW)" },
  vdgai: { run: (ctx) => sfwVideoCommand(ctx, "vdgai", "🎬 Video Gái Xinh", "gái xinh việt nam"), cat: "media", cooldown: 8, role: "user", usage: "{p}vdgai [từ khoá]", desc: "Tìm & gửi video gái xinh trên TikTok (SFW)" },
  vdcos: { run: (ctx) => sfwVideoCommand(ctx, "vdcos", "🎬 Video Cosplay", "cosplay anime"), cat: "media", cooldown: 8, role: "user", usage: "{p}vdcos [từ khoá]", desc: "Tìm & gửi video Cosplay trên TikTok" },
  vdanime: { run: (ctx) => sfwVideoCommand(ctx, "vdanime", "🎬 Video Anime", "anime edit"), cat: "media", cooldown: 8, role: "user", usage: "{p}vdanime [từ khoá]", desc: "Tìm & gửi video Anime edit trên TikTok" },
  vdchill: { run: (ctx) => sfwVideoCommand(ctx, "vdchill", "🌙 Video Chill", "nhạc chill"), cat: "media", cooldown: 8, role: "user", usage: "{p}vdchill [từ khoá]", desc: "Tìm & gửi video Chill thư giãn trên TikTok" },
  vdsad: { run: (ctx) => sfwVideoCommand(ctx, "vdsad", "🌧️ Video Tâm Trạng", "video tâm trạng việt nam"), cat: "media", cooldown: 8, role: "user", usage: "{p}vdsad [từ khoá]", desc: "Tìm & gửi video tâm trạng Việt Nam trên TikTok" },
  vdtet: { run: (ctx) => sfwVideoCommand(ctx, "vdtet", "🧧 Video Tết", "nhạc tết việt nam"), cat: "media", cooldown: 8, role: "user", usage: "{p}vdtet [từ khoá]", desc: "Tìm & gửi video không khí Tết trên TikTok" },
  facebookprofile: { run: facebookProfileCommand, cat: "media", cooldown: 5, role: "user", short: "fb", aliases: ["fb"], usage: "{p}facebookprofile <link|user>", desc: "Xem thông tin trang Facebook" },
  i4tiktok: { run: infoTikTokCommand, cat: "media", cooldown: 6, role: "user", short: "i4tt", aliases: ["i4tt"], usage: "{p}i4tiktok <username>", desc: "Xem hồ sơ tài khoản TikTok" },
  tiktok: { run: tiktokCommand, cat: "media", cooldown: 10, role: "user", short: "ttk", aliases: ["ttk"], usage: "{p}tiktok <link|từ khoá>", desc: "Tìm (chọn video) hoặc tải video TikTok không logo" },
  youtube: { run: youtubeCommand, cat: "media", cooldown: 6, role: "user", short: "yt", aliases: ["yt"], usage: "{p}youtube <từ khoá|link>", desc: "Tìm kiếm video YouTube" },
  capcut: { run: capcutCommand, cat: "media", cooldown: 8, role: "user", short: "ccut", aliases: ["ccut"], usage: "{p}capcut <link mẫu>", desc: "Xem/tải mẫu video CapCut" },
  soundcloud: { run: soundcloudCommand, cat: "media", cooldown: 6, role: "user", short: "scl", aliases: ["scl", "sc", "nhac", "music"], usage: "{p}soundcloud <tên bài|link|-p tên>", desc: "Tìm & phát nhạc đầy đủ từ SoundCloud" },
  mixcloud: { run: mixcloudCommand, cat: "media", cooldown: 6, role: "user", short: "mc", aliases: ["mc"], usage: "{p}mixcloud <từ khoá>", desc: "Tìm DJ mixset trên Mixcloud" },
  zingmp3: { run: zingMp3Command, cat: "media", cooldown: 8, role: "user", short: "zing", aliases: ["zing", "zmp3"], usage: "{p}zingmp3 <tên bài hát>", desc: "Tìm bài hát & gửi voice đầy đủ" },
  zingchart: { run: zingChartCommand, cat: "media", cooldown: 8, role: "user", short: "bxh", aliases: ["bxh", "topnhac"], usage: "{p}zingchart", desc: "Xem Top 15 BXH nhạc Việt" },
  nhaccuatui: { run: nhacCuaTuiCommand, cat: "media", cooldown: 8, role: "user", short: "nct", aliases: ["nct", "lyrics", "lyric"], usage: "{p}nhaccuatui <tên bài hát>", desc: "Tìm bài hát & lời bài hát" },
  spotify: { run: spotifyCommand, cat: "media", cooldown: 8, role: "user", short: "sp", aliases: ["sp"], usage: "{p}spotify <tên bài|link>", desc: "Tìm bài hát Spotify" },
  spotifydownload: { run: spotifyDownloadCommand, cat: "media", cooldown: 8, role: "user", short: "spdl", aliases: ["spdl"], usage: "{p}spotifydownload <link|tên>", desc: "Tải & phát audio bài hát Spotify" },
  truyentranh: { run: mangaCommand, cat: "media", cooldown: 6, role: "user", short: "truyen", aliases: ["manga", "truyen"], usage: "{p}truyentranh <tên truyện>", desc: "Tìm truyện tranh (MangaDex)" },
  lichhoathinh3dtrungquoc: { run: donghuaScheduleCommand, cat: "media", cooldown: 5, role: "user", short: "lhh", aliases: ["lhh", "lhh3d"], usage: "{p}lichhoathinh3dtrungquoc [2..8]", desc: "Lịch chiếu hoạt hình 3D Trung Quốc" },
  hoathinh3dtrungquoc: { run: (ctx) => donghuaSearchCommand(ctx, false), cat: "media", cooldown: 6, role: "user", short: "hh3d", aliases: ["hh3d"], usage: "{p}hoathinh3dtrungquoc <tên>", desc: "Tra cứu hoạt hình 3D Trung Quốc" },
  hoathinh3dtrungquocthuyetminh: { run: (ctx) => donghuaSearchCommand(ctx, true), cat: "media", cooldown: 6, role: "user", short: "hhtm", aliases: ["hhtm", "hh3dtm"], usage: "{p}hoathinh3dtrungquocthuyetminh <tên>", desc: "Tra hoạt hình 3D TQ thuyết minh" },

  // --- Mục Đăng Ký Game & Daily Hằng Ngày (VNĐ) ---
  dangky: { run: registerGameCommand, cat: "game_reg", cooldown: 5, role: "user", short: "dk", aliases: ["dk", "dangkygame"], usage: "{p}dangky", desc: "Đăng ký tài khoản game nhận ngay 50.000 VNĐ" },
  daily: { run: dailyCommand, cat: "game_daily", cooldown: 5, role: "user", short: "dl", aliases: ["dl", "dd", "diemdanh", "quadaily"], usage: "{p}daily", desc: "Điểm danh hằng ngày nhận thưởng 25.000+ VNĐ" },
  hoso: { run: profileGameCommand, cat: "game_reg", cooldown: 3, role: "user", short: "hs", aliases: ["hs", "profilegame", "gameinfo"], usage: "{p}hoso", desc: "Xem thẻ hồ sơ game thủ & số dư VNĐ" },
  game: { run: gameHubCommand, cat: "game_reg", cooldown: 3, role: "user", usage: "{p}game [top|gui|rut|chuyen]", desc: "Trung tâm Game VNĐ (Đăng ký, Daily & Mini-Game)" },
  thamgia: { run: joinRoomCommand, cat: "game_reg", cooldown: 2, role: "user", short: "tg", aliases: ["tg", "vao", "joinroom"], usage: "{p}thamgia", desc: "Tham gia phòng/sòng game đang mở (hoặc thả tim ❤️)" },
  batdau: { run: startRoomCommand, cat: "game_reg", cooldown: 2, role: "user", short: "mo", aliases: ["mo", "bd", "mobat", "startgame"], usage: "{p}batdau", desc: "Chủ phòng mở bát / bắt đầu ván game nhóm" },
  huyphong: { run: cancelRoomCommand, cat: "game_reg", cooldown: 2, role: "user", short: "hp", aliases: ["hp", "huyban", "dongphong"], usage: "{p}huyphong", desc: "Hủy phòng/sòng game đang mở & hoàn 100% tiền" },
  giftcode: { run: giftcodeCommand, cat: "game_reg", cooldown: 5, role: "user", short: "gc", aliases: ["gc", "code"], usage: "{p}giftcode <mã>", desc: "[Cần ĐK] Nhập giftcode nhận tiền VNĐ" },

  // --- Mục Buff Tiền Game Dành Cho Admin ---
  bufftien: { run: buffMoneyCommand, cat: "admin_buff", role: "admin", short: "bt", aliases: ["bt", "buff", "buffgame", "buffvnd", "setvnd"], usage: "{p}bufftien @tag <tiền> | tru | set | all", desc: "[Admin] Buff / trừ / đặt tiền game VNĐ" },
  trutiengame: { run: deductGameMoneyCommand, cat: "admin_buff", role: "admin", short: "ttg", aliases: ["ttg", "trugame", "truvnd", "subvnd"], usage: "{p}trutiengame @tag <tiền>", desc: "[Admin] Trừ tiền game VNĐ của người chơi" },

  // --- Vay & Cho Vay Tiền Game (Lãi 10k / 1 tiếng) ---
  vay: { run: loanCommand, cat: "game", cooldown: 3, role: "user", aliases: ["vaytien", "muon"], usage: "{p}vay <số tiền> | tra", desc: "[Cần ĐK] Vay tiền game VNĐ (lãi 10.000đ/tiếng)" },
  chovay: { run: lendCommand, cat: "game", cooldown: 3, role: "user", short: "cvay", aliases: ["cvay"], usage: "{p}chovay @tag <số tiền>", desc: "[Cần ĐK] Cho người chơi vay tiền game (lãi 10.000đ/tiếng)" },
  trano: { run: repayLoanCommand, cat: "game", cooldown: 3, role: "user", aliases: ["sono", "xemno"], usage: "{p}trano [số|xem]", desc: "[Cần ĐK] Xem sổ nợ & trả nợ vay game (lãi 10.000đ/tiếng)" },

  // --- Game VNĐ Bắt Buộc Đăng Ký (!dangky) ---
  taixiu: { run: taiXiuCommand, cat: "game", cooldown: 3, role: "user", short: "tx", aliases: ["tx"], usage: "{p}taixiu <tai|xiu|bao> <tiền>", desc: "[Cần ĐK] Tài Xỉu 3D Video + Bão x30" },
  baucua: { run: bauCuaCommand, cat: "game", cooldown: 3, role: "user", short: "bc", aliases: ["bc"], usage: "{p}baucua <con> <tiền>", desc: "[Cần ĐK] Bầu Cua Tôm Cá Video" },
  chanle: { run: chanLeCommand, cat: "game", cooldown: 3, role: "user", short: "cl", aliases: ["cl"], usage: "{p}chanle <chan|le> <tiền>", desc: "[Cần ĐK] Chẵn Lẻ Video + Jackpot 00/99 x2" },
  daptrung: { run: eggSmashCommand, cat: "game", cooldown: 3, role: "user", short: "dt", aliases: ["dt", "trung"], usage: "{p}daptrung [1-3] [tiền]", desc: "[Cần ĐK] Đập trứng may mắn x0-x5 Video" },
  vietlott655: { run: vietlottCommand, cat: "game", cooldown: 5, role: "user", short: "vl", aliases: ["vl", "655", "vietlott"], usage: "{p}vietlott655 <random|6 số> [tiền]", desc: "[Cần ĐK] Quay số Vietlott 6/55 Video" },
  caothap: { run: caoThapCommand, cat: "game", cooldown: 2, role: "user", short: "ct", aliases: ["ct"], usage: "{p}caothap <tiền|cao|thap|dung>", desc: "[Cần ĐK] Đoán bài Cao Thấp nhân hệ số" },
  baccarat: { run: baccaratCommand, cat: "game", cooldown: 3, role: "user", short: "bcr", aliases: ["bcr", "bac"], usage: "{p}baccarat <player|banker|tie> <tiền>", desc: "[Cần ĐK] Sòng bài Baccarat Video" },
  xidach: { run: xiDachCommand, cat: "game", cooldown: 2, role: "user", short: "bj", aliases: ["xid", "bj"], usage: "{p}xidach <tiền|rut|dan>", desc: "[Cần ĐK] Xì Dách (Blackjack VN) Video" },
  lieng: { run: liengCommand, cat: "game", cooldown: 3, role: "user", short: "lg", aliases: ["lg"], usage: "{p}lieng <tiền>", desc: "[Cần ĐK] Đánh Liêng 3 lá Video" },
  baicao: { run: baiCaoCommand, cat: "game", cooldown: 3, role: "user", short: "3la", aliases: ["3la", "bcao"], usage: "{p}baicao <tiền>", desc: "[Cần ĐK] Đánh Bài Cào 3 lá Video" },
  poker: { run: pokerCommand, cat: "game", cooldown: 4, role: "user", short: "pk", aliases: ["pk"], usage: "{p}poker <tiền>", desc: "[Cần ĐK] Texas Hold'em Poker Video" },
  nongtrai: { run: farmCommand, cat: "game", cooldown: 3, role: "user", short: "ntr", aliases: ["ntr", "farm"], usage: "{p}nongtrai [shop|trong|tuoi|thuhoach]", desc: "[Cần ĐK] Nông Trại trồng trọt kiếm VNĐ" },
  cauca: { run: fishingCommand, cat: "game", cooldown: 3, role: "user", short: "cc", aliases: ["cc", "ca"], usage: "{p}cauca [tui|ban|nangcap]", desc: "[Cần ĐK] Câu cá đại dương Video kiếm VNĐ" },
  zaclwarrior: { run: zaclWarriorCommand, cat: "game", cooldown: 3, role: "user", short: "zw", aliases: ["zw", "zacl", "cb"], usage: "{p}zaclwarrior [san|boss|pvp|hoi|nangcap]", desc: "[Cần ĐK] Chiến binh Zacl RPG Video" },

  // --- Mini-Game Tự Do (Không Cần Đăng Ký — Chơi Ngay!) ---
  keobuabao: { run: rpsCommand, cat: "minigame", cooldown: 3, role: "user", short: "kbb", aliases: ["kbb", "rps", "oantuti"], usage: "{p}keobuabao <keo|bua|bao>", desc: "[Tự do] Oẳn tù tì Kéo Búa Bao Video" },
  doanso: { run: guessNumberCommand, cat: "minigame", cooldown: 2, role: "user", short: "ds", aliases: ["ds"], usage: "{p}doanso [1-100]", desc: "[Tự do] Đoán số bí mật có ảnh thanh phạm vi" },
  noitu: { run: wordChainCommand, cat: "minigame", cooldown: 2, role: "user", short: "nt", aliases: ["nt"], usage: "{p}noitu [pvp|goiy|từ 2 tiếng]", desc: "[Tự do] Nối từ Tiếng Việt 8.700+ từ" },
  doantu: { run: guessWordCommand, cat: "minigame", cooldown: 2, role: "user", short: "dtu", aliases: ["dtu", "hangman"], usage: "{p}doantu [chữ|từ]", desc: "[Tự do] Đoán chữ Hangman có ảnh giá treo" },
  vuatiengviet: { run: vuaTiengVietCommand, cat: "minigame", cooldown: 2, role: "user", short: "vtv", aliases: ["vtv"], usage: "{p}vuatiengviet [đáp án|goiy]", desc: "[Tự do] Sắp xếp câu Vua Tiếng Việt" },
  duoihinhbatchu: { run: dhbcCommand, cat: "minigame", cooldown: 2, role: "user", short: "dhbc", aliases: ["dhbc"], usage: "{p}duoihinhbatchu [đáp án|goiy]", desc: "[Tự do] Đuổi Hình Bắt Chữ minh họa" },
  ailatrieuphu: { run: millionaireCommand, cat: "minigame", cooldown: 2, role: "user", short: "altp", aliases: ["altp", "trieuphu"], usage: "{p}ailatrieuphu [a|b|c|d|5050|khangia|doicau]", desc: "[Tự do] Ai Là Triệu Phú trường quay" },
  caro: { run: caroCommand, cat: "minigame", cooldown: 2, role: "user", short: "cr", aliases: ["cr"], usage: "{p}caro [bot|@tag|e5]", desc: "[Tự do] Cờ Caro 10x10 bàn gỗ & AI" },
  chess: { run: chessCommand, cat: "minigame", cooldown: 2, role: "user", short: "cv", aliases: ["cv", "covua"], usage: "{p}chess [bot|@tag|e2e4]", desc: "[Tự do] Cờ Vua PvP hoặc đấu Bot" },
  ransanmoi: { run: snakeCommand, cat: "minigame", cooldown: 2, role: "user", short: "rsm", aliases: ["rsm", "ran", "snake"], usage: "{p}ransanmoi [w|a|s|d]", desc: "[Tự do] Rắn Săn Mồi Arcade 8x8" },
  zombie: { run: zombieCommand, cat: "minigame", cooldown: 2, role: "user", short: "zb", aliases: ["zb"], usage: "{p}zombie [ban|nap|hoi|nangcap]", desc: "[Tự do] Sinh tồn bắn Zombie HUD" },
  candy: { run: candyCommand, cat: "minigame", cooldown: 2, role: "user", short: "cd", aliases: ["cd"], usage: "{p}candy [11 12]", desc: "[Tự do] Xếp kẹo Candy Match-3 5x5" },
  masoi: { run: werewolfCommand, cat: "minigame", cooldown: 2, role: "user", short: "ms", aliases: ["ms", "werewolf"], usage: "{p}masoi <tao|vao|batdau|vote>", desc: "[Tự do] Làng Ma Sói theo nhóm" },

  // --- Gói Game VIP Mở Rộng (Casino VIP, Đấu Trường PvP, RPG Thần Thú & Trí Tuệ) ---
  ...EXTRA_GAME_COMMANDS,

  // --- Quản trị Nhóm & Bot ---
  reply: { run: replyCommand, cat: "admin", role: "admin", mainOnly: true, usage: "{p}reply on|off", desc: "Bot tự trò chuyện tin nhắn thường (Gemini)" },
  join: { run: joinCommand, cat: "admin", role: "admin", usage: "{p}join <link>", desc: "Cho bot vào nhóm" },
  autojoin: { run: autoJoinCommand, cat: "admin", role: "admin", short: "ajoin", aliases: ["ajoin"], usage: "{p}autojoin on|off [all]", desc: "Tự vào link nhóm được gửi" },
  autodown: { run: autoDownloadCommand, cat: "tool", cooldown: 4, role: "user", short: "adown", aliases: ["autodownload", "adown"], usage: "{p}autodown on|off [all] | <link>", desc: "Tự động tải video/ảnh TikTok, FB, IG, X, CapCut..." },
  prs: { run: prServiceCommand, cat: "admin", role: "admin", aliases: ["prservice"], usage: "{p}prs help", desc: "Gửi tin PR định kỳ" },
  lgr: { run: listGroupsCommand, cat: "admin", role: "owner", aliases: ["listgroups"], usage: "{p}lgr [tên] | load | add|remove <số>", desc: "Danh sách nhóm, danh sách trắng PR" },
  pr: { run: welcomePmCommand, cat: "admin", role: "admin", aliases: ["prservices"], usage: "{p}pr help", desc: "Nhắn riêng người mới vào nhóm" },
  // Group switches, also on rented bots (the renter is admin there).
  welcome: { run: (ctx) => groupToggleCommand(ctx, "welcome"), cat: "admin", role: "admin", usage: "{p}welcome on|off", desc: "Ảnh chào mừng thành viên mới" },
  bye: { run: (ctx) => groupToggleCommand(ctx, "bye"), cat: "admin", role: "admin", usage: "{p}bye on|off", desc: "Ảnh tạm biệt thành viên rời nhóm" },
  updategroup: { run: (ctx) => groupToggleCommand(ctx, "updategroup"), cat: "admin", role: "admin", short: "upgr", aliases: ["upgr"], usage: "{p}updategroup on|off", desc: "Ảnh khi phong/cắt chức phó nhóm" },
  kickimg: { run: (ctx) => groupToggleCommand(ctx, "kickimg"), cat: "admin", role: "admin", usage: "{p}kickimg on|off", desc: "Ảnh thông báo kick thành viên" },
  blockimg: { run: (ctx) => groupToggleCommand(ctx, "blockimg"), cat: "admin", role: "admin", usage: "{p}blockimg on|off", desc: "Ảnh thông báo block thành viên" },
  antilink: { run: antiLinkCommand, cat: "admin", role: "admin", short: "alink", aliases: ["alink"], usage: "{p}antilink on|off|add|remove|list", desc: "Xóa link, chặn người spam link" },
  antispam: { run: (ctx) => groupToggleCommand(ctx, "antispam"), cat: "admin", role: "admin", short: "aspam", aliases: ["aspam"], usage: "{p}antispam on|off", desc: "Chống spam tin nhắn" },
  mute: { run: muteCommand, cat: "admin", role: "admin", aliases: ["câm", "cam", "nín", "nin", "im", "khóamõm", "khoamom"], usage: "{p}mute @tag [thời gian] [lý do] | list", desc: "Cấm chat (tự xóa tin nhắn thành viên trong nhóm)" },
  unmute: { run: unmuteCommand, cat: "admin", role: "admin", aliases: ["gỡcâm", "gocam", "mởmõm", "momom", "hếtcâm", "hetcam", "boim", "bỏim", "gỡim", "goim", "sủa", "sua", "hót", "hot", "nói", "noi", "meomeo"], usage: "{p}unmute @tag | all", desc: "Gỡ cấm chat cho thành viên trong nhóm" },
  angrydel: { run: angryDeleteCommand, cat: "admin", role: "owner", short: "adel", aliases: ["adel", "xoagian", "angrydelete"], usage: "{p}angrydel on|off", desc: "Thả icon tức giận 😡 tự xóa/thu hồi tin nhắn" },
  admin: { run: adminCommand, cat: "admin", role: "owner", mainOnly: true, usage: "{p}admin list|add|remove|leader|cao", desc: "Quản lý admin, admin cấp cao, leader" },
  // Acts on whichever bot account received it (rented bots too).
  myacc: { run: myaccCommand, cat: "admin", role: "owner", usage: "{p}myacc", desc: "Quản lý tài khoản bot: tên, avatar, bạn bè, nhóm, cài đặt" },
  // run.bat starts the process again after it exits.
  bot: { run: botCommand, cat: "admin", role: "admin", usage: "{p}bot on|off|off group|privatebot|nameserver|rs", desc: "Bật/tắt bot, đổi tên bot, khởi động lại" },
};

/** Commands this person may use on this bot, with their names. */
export function visibleCommands(ctx, { minRole = "user", maxRole = ctx.role } = {}) {
  return Object.entries(COMMANDS)
    .filter(([, c]) => (!c.mainOnly || ctx.api.botConfig.isMain) && ROLE_RANK[c.role] >= ROLE_RANK[minRole] && ROLE_RANK[c.role] <= ROLE_RANK[maxRole])
    .map(([name, c]) => ({ name, ...c, usage: c.usage.replaceAll("{p}", ctx.prefix) }));
}

for (const [name, cmd] of Object.entries(COMMANDS)) cmd.name = name;
const BY_NAME = new Map(Object.entries(COMMANDS).flatMap(([name, cmd]) => [[name, cmd], ...(cmd.aliases || []).map((a) => [a, cmd])]));
const ROLE_RANK = { user: 0, admin: 1, owner: 2 };

async function roleOf(api, uid) {
  const id = String(uid);
  // The bot account itself stays a leader too, next to the config ownerId.
  if (id === String(api.botConfig.ownerId || "") || (api.botConfig.ownerIsSelf && id === String(api.getBotId()))) return "owner";
  if (!api.botConfig.isMain) {
    const mainApi = getMainApi();
    let cfgOwnerId = "";
    try {
      cfgOwnerId = String(readConfig()?.ownerId || "");
    } catch {}
    const mainOwnerId = String(mainApi?.botConfig?.ownerId || cfgOwnerId || "");
    const mainBotId = String(api.apiManager?.idBotMainWithBot || mainApi?.getBotId?.() || "");
    if ((mainOwnerId && id === mainOwnerId) || (mainBotId && id === mainBotId)) return "owner";
  }
  if (await isLeader(id)) return "owner"; // added with "!admin leader @tag"
  if (await isHighAdmin(id)) return "owner"; // "!admin cao @tag": all commands, not a leader
  if (await isAdmin(id)) return "admin";
  return "user";
}

const cleanInvisible = (text) => String(text || "").replace(/[\u200B-\u200D\uFEFF\u2060]/g, "");

export async function handleMessage(api, message) {
  const rawPrefix = api.botConfig.prefix || "!";
  const noPrefix = rawPrefix.toLowerCase() === "none";
  const prefix = noPrefix ? "" : rawPrefix;
  const raw = cleanInvisible(getContent(message)).trim();
  // When the bot account is the owner, its own typed commands (and bare music/tiktok picks) count; everything else it sends is ignored.
  if (message.isSelf && !(api.botConfig.ownerIsSelf && ((!noPrefix && raw.startsWith(prefix)) || (noPrefix && raw) || /^prefix(\s|$)/i.test(raw) || isPickingMusic(api, message, raw) || isPickingTikTok(api, message, raw)))) return;
  // An echo of something the bot itself sent (PR text, notices) is not the leader typing a command.
  if (message.isSelf && api.sentRecently?.(getContent(message))) return;
  // Antilink / antispam first: a deleted message or blocked sender gets no command, chat or auto-join.
  if (!message.isSelf && message.type === MessageType.GroupMessage) {
    recordGroupMessage(message.threadId, message.data?.uidFrom, message.data?.dName).catch(() => {});
    const handled = await runAntis(api, message, (uid) => roleOf(api, uid)).catch((error) => console.error("[Anti]", error));
    if (handled) return;
  }
  if (!message.isSelf) autoJoinFromMessage(api, message).catch((error) => console.error("[AutoJoin]", error));
  // "prefix ." or "!prefix .": works without the prefix, so a forgotten prefix can still be changed.
  const words = cleanInvisible(removeMention(message)).trim().split(/\r?\n/)[0].split(/\s+/);
  if ([`${prefix}prefix`, "prefix"].includes(words[0].toLowerCase())) return prefixCommand(api, message, rawPrefix, words.slice(1));
  if (!noPrefix && !raw.startsWith(prefix)) return chatWithoutCommand(api, message, raw);
  if (noPrefix && !raw) return chatWithoutCommand(api, message, raw);

  const body = raw.slice(prefix.length).trim();
  // Arguments come from the text without @mentions, so "congtien @Tên Dài 50k" still gives ["50k"].
  const firstLine = cleanInvisible(removeMention(message)).trim().slice(prefix.length).trim().split(/\r?\n/)[0].trim();
  const [name = "", ...args] = firstLine.split(/\s+/);
  const command = BY_NAME.get(name.toLowerCase());
  if (noPrefix && !command) return chatWithoutCommand(api, message, raw);
  const isBotOn = command?.name === "bot" && (args[0] || "").toLowerCase() === "on";
  // !bot on|off: where the bot answers; quiet otherwise (admins always pass, "bot on" reopens a closed group).
  if (!(await botAllowed(api, message, await roleOf(api, String(message.data.uidFrom)), isBotOn))) return;
  if (!noPrefix && !body && !message.isSelf) return barePrefix(api, message, prefix);
  if (!command || (command.mainOnly && !api.botConfig.isMain)) return;
  const cmdCfg = getManagerCommandConfig(api.getBotId());
  if (cmdCfg.notAllowedCommand.includes(command.name) || cmdCfg.notAllowedCommand.includes(name.toLowerCase())) return;

  const ctx = await buildContext(api, message, { prefix, args, rest: body.slice(name.length).trim(), body, aliasCommand: name });
  if (ROLE_RANK[ctx.role] < ROLE_RANK[command.role]) return ctx.fail("Bạn không có quyền dùng lệnh này.");

  // Like the old botzalo: when taken; used again too soon -> CLOCK countdown, then it runs.
  const key = `${api.getBotId()}:${ctx.uid}:${command.name}`;
  const run = async () => {
    lastUse.set(key, Date.now());
    const fastRestart = command.name === "bot" && ["rs", "restart"].includes((args[0] || "").toLowerCase());
    if (fastRestart) {
      void reactOk(api, message);
      await runSafely(ctx, name, () => command.run(ctx));
      return;
    }
    await reactOk(api, message);
    await runSafely(ctx, name, () => command.run(ctx));
  };
  const wait = (command.cooldown || 0) * 1000 - (Date.now() - (lastUse.get(key) || 0));
  if (wait > 0 && !ctx.isOwner) return startClock(api, message, key, wait / 1000, run);
  await run();
}

const lastUse = new Map(); // "bot:uid:command" -> last run time
setInterval(() => {
  const old = Date.now() - 10 * 60_000;
  for (const [key, time] of lastUse) if (time < old) lastUse.delete(key);
}, 10 * 60_000).unref();

async function buildContext(api, message, { prefix, args, rest, body, aliasCommand = "" }) {
  const uid = String(message.data.uidFrom);
  const role = await roleOf(api, uid);
  const reply = (text, success = true) => sendMessageFromSQL(api, message, { success, message: text }, true, 0);
  return {
    api, message, prefix, uid, role, args, aliasCommand,
    name: String(message.data.dName || ""),
    // Text after the command name, including later lines (used by "hang nhap").
    rest,
    lines: body.split("\n").slice(1).map((line) => line.trim()).filter(Boolean),
    isGroup: message.type === MessageType.GroupMessage,
    isAdmin: ROLE_RANK[role] >= ROLE_RANK.admin,
    isOwner: role === "owner",
    reply,
    ok: (text) => reply(text, true),
    fail: (text) => reply(text, false),
  };
}

async function runSafely(ctx, name, fn) {
  try {
    await fn();
  } catch (error) {
    // Database and code errors are bugs: log them in full and keep their details out of the chat.
    const internal = error.sqlState || error.errno || error instanceof TypeError || error instanceof ReferenceError;
    if (internal) console.error(`[Lệnh ${name}]`, error);
    await ctx.fail(internal ? "Có lỗi xảy ra, thử lại sau." : error.userMessage || error.message);
  }
}

const barePrefixUntil = new Map(); // uid -> time the next "!" answer is allowed

/** Just the prefix ("!"): like the old botzalo, react OK and point to the main commands (30 s per user). */
async function barePrefix(api, message, p) {
  const uid = String(message.data.uidFrom);
  const now = Date.now();
  for (const [id, until] of barePrefixUntil) if (until <= now) barePrefixUntil.delete(id);
  if (barePrefixUntil.has(uid)) return;
  barePrefixUntil.set(uid, now + 30_000);
  api.addReaction?.("OK", { type: message.type, threadId: message.threadId, data: { ...message.data } }).catch(() => {});
  const lines = [
    "Bạn đang tìm kiếm sự trợ giúp?",
    `Bot hiện có tổng ${Object.keys(COMMANDS).length} lệnh,`,
    "Hãy thử các lệnh sau nhé:",
    `⁠${p}help⁠ » Tra cứu lệnh theo nhóm`,
    `⁠${p}menu⁠ » Ảnh Menu toàn bộ lệnh`,
    `⁠${p}game⁠ » Trung tâm Game & Mini-Game`,
  ];
  await sendMessageFromSQL(api, message, { success: false, message: lines.join("\n") }, false, 30000);
}

/** "prefix": show it. "prefix <mới>" (leader, main bot): save to config.json and apply to every running bot. */
async function prefixCommand(api, message, prefix, args) {
  const ctx = await buildContext(api, message, { prefix, args, rest: args.join(" "), body: "" });
  if (!(await botAllowed(api, message, ctx.role))) return;
  await reactOk(api, message);
  if (!args.length) return ctx.ok(`Prefix hiện tại của bot là: ${prefix}\nĐổi: prefix <prefix mới> (vd: prefix .)`);
  if (!ctx.isOwner || !api.botConfig.isMain) return ctx.fail("Chỉ leader bot chính được đổi prefix.");
  if (args.length > 1) return ctx.fail("Prefix không được chứa khoảng trắng!");
  const [next] = args;
  try {
    updateConfig({ prefix: next });
  } catch (error) {
    console.error("[Prefix]", error);
    return ctx.fail("Đã xảy ra lỗi khi thay đổi prefix!");
  }
  // Rented bots copy the main prefix at login (services/bots.js), so update the running ones too.
  for (const bot of allApis()) bot.botConfig.prefix = next;
  return ctx.ok(`Áp dụng thay đổi thành công!\nPrefix mới là: ${next}\nVí dụ: ${next}help`);
}

const botSettingsKey = (api) => `bot:${api.getBotId()}`;

/**
 * Like the old botzalo "bot on/off": in a group, members get nothing (commands, chat, "!") until "!bot on"
 * (off by default); "!bot off group" also silences bot admins until one sends "!bot on"; "!bot privatebot off"
 * stops answering members in private chats. The leader always gets normal answers.
 */
export async function botAllowed(api, message, role, isBotOn = false) {
  if (role === "owner") return true; // the leader always gets normal answers
  const admin = ROLE_RANK[role] >= ROLE_RANK.admin;
  if (message.type === MessageType.GroupMessage) {
    const group = await getGroupSettings(api, String(message.threadId));
    if (group.botOffGroup) return admin && isBotOn;
    return admin || group.activeBot === true;
  }
  return admin || !(await getSetting(botSettingsKey(api), {})).privateOff;
}

/** !bot on | off | off group | privatebot on|off | rs | restart */
async function botCommand(ctx) {
  const p = ctx.prefix;
  const [action = "", sub = ""] = ctx.args.map((a) => a.toLowerCase());
  if (action === "on" || action === "off") {
    if (!ctx.isGroup) return ctx.fail("Không thể setup nhóm ở tin nhắn riêng tư!");
    const threadId = String(ctx.message.threadId);
    if (action === "off" && sub === "group") {
      await updateGroupSettings(ctx.api, threadId, { activeBot: false, botOffGroup: true });
      return ctx.fail(`Đã tắt hoàn toàn bot trong nhóm này. Bot sẽ không phản hồi bất kỳ ai cho đến khi admin nhắn đúng "${p}bot on".`);
    }
    const on = action === "on";
    await updateGroupSettings(ctx.api, threadId, { activeBot: on, botOffGroup: false });
    const caption = `Đã ${on ? "kích hoạt" : "vô hiệu hóa"} tương tác với bot trong nhóm này.`;
    return on ? ctx.ok(caption) : ctx.fail(caption);
  }
  if (action === "privatebot") {
    const settings = await getSetting(botSettingsKey(ctx.api), {});
    const on = sub ? sub === "on" : Boolean(settings.privateOff);
    await setSetting(botSettingsKey(ctx.api), { ...settings, privateOff: !on });
    const caption = `Đã ${on ? "kích hoạt" : "vô hiệu hóa"} tương tác lệnh trong tin nhắn riêng tư với tất cả người dùng.`;
    return on ? ctx.ok(caption) : ctx.fail(caption);
  }
  if (action === "nameserver") {
    if (!ctx.isOwner || !ctx.api.botConfig.isMain) return ctx.fail("Chỉ leader được đổi tên bot.");
    const name = ctx.rest.replace(/^\S+\s*/, "").trim();
    if (!name) return ctx.fail(`Tên hiện tại: ${ctx.api.botConfig.nameServer}\nĐổi: ${p}bot nameserver <tên>`);
    updateConfig({ nameServer: name });
    ctx.api.botConfig.nameServer = name;
    return ctx.ok(`Đã đổi tên bot thành: ${name}`);
  }
  if (!["rs", "restart"].includes(action)) {
    return ctx.ok([
      "Hướng dẫn:",
      `Đổi tên hiện đầu tin nhắn: ${p}bot nameserver <tên>`,
      `Bật|tắt tương tác bot với thành viên: ${p}bot on|off`,
      `Tắt hoàn toàn bot trong nhóm, chỉ bot on mới bật lại: ${p}bot off group`,
      `Bật|tắt tương tác tin nhắn riêng: ${p}bot privatebot on|off`,
      `Khởi động lại bot nhanh (không ảnh): ${p}bot rs [lý do]`,
    ].join("\n"));
  }
  // A restart stops the whole process, rented bots included: admins/leaders of the main bot only.
  if (!ctx.isAdmin || !ctx.api.botConfig.isMain) return ctx.fail("Chỉ admin bot chính được khởi động lại bot.");
  if (isStopping()) return ctx.fail("Hệ thống đang trong quá trình khởi động lại, vui lòng chờ giây lát...");

  const reason = String(ctx.rest || "").replace(/^\S+\s*/, "").trim();
  const uptimeStr = formatDurationVN(process.uptime());
  const ramMB = currentRamMB();
  const botCount = Math.max(1, allApis().length);
  const commandCount = Object.keys(COMMANDS).length;

  const caption = [
    "🔄 Đang khởi động lại bot...",
    `• Người thực hiện: ${ctx.name || ctx.uid}`,
    ...(reason ? [`• Lý do: ${reason}`] : []),
    `• Uptime: ${uptimeStr} | RAM: ${ramMB} MB | ${botCount} bot`,
  ].join("\n");

  const notice = {
    threadId: String(ctx.message.threadId),
    type: ctx.message.type,
    at: Date.now(),
    requestedBy: ctx.name || ctx.uid,
    uid: ctx.uid,
    isGroup: ctx.isGroup,
    reason,
    ramBeforeMB: ramMB,
    commandCount,
  };

  await Promise.all([
    fs.mkdir(path.resolve("bin"), { recursive: true }).catch(() => {}),
    ctx.ok(caption).catch(() => {}),
  ]);

  // Stamp exact exit time right before shutdown & trigger fast exit with no image upload/temp scan delay.
  notice.at = Date.now();
  await fs.writeFile(path.resolve("bin/restart-notice.json"), JSON.stringify(notice), "utf8").catch(() => {});
  console.log(`[Restart] ${ctx.name} (${ctx.uid}) yêu cầu khởi động lại bot.${reason ? ` Lý do: ${reason}` : ""}`);
  setImmediate(() => shutdown(0, 150));
}

/** Text of the bot's message this one replies to, or "" if it is not a reply to the bot. */
function quotedBotText(api, message) {
  const quote = message.data.quote;
  if (!quote) return "";
  const owner = String(quote.ownerId ?? "");
  return owner === "0" || owner === String(api.getBotId()) ? String(quote.msg || quote.title || " ") : "";
}

/**
 * A message without the command prefix on the main bot, in a chat where reply is on (!reply):
 * Gemini works out what the customer wants (commands/chat.js). In groups the bot stays quiet for
 * chit-chat unless the message replies to the bot.
 */
async function chatWithoutCommand(api, message, raw) {
  const isGroup = message.type === MessageType.GroupMessage;
  // Auto Download, music & TikTok choices: works on both main & rented bots.
  if (raw && isPickingMusic(api, message, raw) && (await botAllowed(api, message, await roleOf(api, String(message.data.uidFrom))))) {
    const mCtx = await buildContext(api, message, { prefix: api.botConfig.prefix || "!", args: [], rest: raw, body: raw });
    return runSafely(mCtx, "soundcloud", () => handleMusicChoice(mCtx, raw));
  }
  if (raw && isPickingTikTok(api, message, raw) && (await botAllowed(api, message, await roleOf(api, String(message.data.uidFrom))))) {
    const tCtx = await buildContext(api, message, { prefix: api.botConfig.prefix || "!", args: [], rest: raw, body: raw });
    return runSafely(tCtx, "tiktok", () => handleTikTokChoice(tCtx, raw));
  }
  if (!message.isSelf && (await botAllowed(api, message, await roleOf(api, String(message.data.uidFrom))))) {
    if (await autoDownloadFromMessage(api, message).catch((error) => { console.error("[AutoDown]", error); return false; })) return;
    // Direct prefix-free minigame & multiplayer room replies (thamgia, batdau, mo, tai 50k, noitu, caro, chess, etc.)
    if (raw) {
      const gCtx = await buildContext(api, message, { prefix: api.botConfig.prefix || "!", args: [], rest: raw, body: raw });
      if (await handleActiveGroupRoomMessage(gCtx, raw).catch((error) => { console.error("[GameRoom]", error); return false; })) return;
      if (await handleActiveCasinoGame(gCtx, raw).catch((error) => { console.error("[GameCasino]", error); return false; })) return;
      if (await handleActiveWordGame(gCtx, raw).catch((error) => { console.error("[GameWord]", error); return false; })) return;
      if (await handleActiveExtraGames(gCtx, raw).catch((error) => { console.error("[GameExtra]", error); return false; })) return;
    }
  }
  if (!api.botConfig.isMain || !raw) return;
  if (!(await botAllowed(api, message, await roleOf(api, String(message.data.uidFrom))))) return;
  if (!replyEnabled(await getReplySettings(api), message, isGroup)) return;
  const quoted = quotedBotText(api, message);
  const ctx = await buildContext(api, message, { prefix: api.botConfig.prefix || "!", args: [], rest: raw, body: raw });
  await runSafely(ctx, "chat", () => handleShopChat(ctx, removeMention(message), { quotedBotText: quoted, quiet: isGroup && !quoted }));
}

/** UID from the first @mention, or from args[index] if it looks like a Zalo ID. */
export function targetOf(ctx, index = 0) {
  const mention = ctx.message.data.mentions?.[0];
  if (mention?.uid) {
    const name = getContent(ctx.message).slice(mention.pos, mention.pos + mention.len).replace(/^@/, "");
    return { uid: String(mention.uid), name };
  }
  const id = ctx.args[index];
  return /^\d{5,30}$/.test(id || "") ? { uid: id, name: "" } : null;
}
