import assert from "node:assert/strict";
import test from "node:test";

const R = new URL("../src/", import.meta.url).href;
const { initDatabase } = await import(R + "database/db.js");
const {
  vietnamTime,
  greetingForHour,
  saveAutoVideo,
  getAutoVideo,
  tickAutoVideoForBot,
} = await import(R + "services/auto-video.js");

await initDatabase();

test("vietnamTime & greetingForHour cover morning, noon, afternoon, evening, 23h goodnight, and quiet hours", () => {
  // 2026-12-05 00:30 UTC == 07:30 VN
  assert.deepEqual(vietnamTime(Date.UTC(2026, 11, 5, 0, 30)), { date: "2026-12-05", hour: 7, minute: 30 });
  assert.match(greetingForHour(7), /sáng/i);
  assert.match(greetingForHour(12), /trưa/i);
  assert.match(greetingForHour(15), /chiều/i);
  assert.match(greetingForHour(20), /tối/i);
  assert.match(greetingForHour(23), /ngủ/i);
  assert.equal(greetingForHour(2), null);
  assert.equal(greetingForHour(5), null);
});

test("tickAutoVideoForBot sends 1-2h videos 06:00-22:59, sends goodnight once at 23:xx, pauses until 06:00", async () => {
  const botId = `9000av${Date.now()}`;
  const groupId = "555000111";
  const sentTexts = [];
  const sentVideos = [];
  const api = {
    getBotId: () => botId,
    sendMessage: async (msg, gid) => { sentTexts.push({ gid, text: msg.msg }); },
  };
  const deps = {
    findVideo: async (kw) => ({ id: "v1", playUrl: "https://example.com/v.mp4", title: kw }),
    sendVideo: async (video, caption) => { sentVideos.push({ video, caption }); },
    sendText: async (gid, msg) => { sentTexts.push({ gid, text: msg }); },
  };

  await saveAutoVideo(api, { groups: { [groupId]: true }, intervalMin: 60, intervalMax: 120, nextSendAt: {}, lastGoodnight: {} });

  // 07:00 VN (00:00 UTC) -> sends 1 morning video and schedules nextSendAt 60-120 min ahead
  const t7am = Date.UTC(2026, 11, 5, 0, 0);
  const r1 = await tickAutoVideoForBot(api, t7am, deps);
  assert.equal(r1.sentVideos, 1);
  assert.match(sentVideos[0].caption, /sáng/i);
  const cfg1 = await getAutoVideo(api);
  assert.ok(cfg1.nextSendAt[groupId] >= t7am + 60 * 60_000 && cfg1.nextSendAt[groupId] <= t7am + 120 * 60_000);

  // 30 minutes later (07:30 VN) -> not due yet
  const r2 = await tickAutoVideoForBot(api, t7am + 30 * 60_000, deps);
  assert.equal(r2.sentVideos, 0);

  // 23:05 VN (16:05 UTC) -> sends goodnight once and resets nextSendAt
  const t23h05 = Date.UTC(2026, 11, 5, 16, 5);
  const r3 = await tickAutoVideoForBot(api, t23h05, deps);
  assert.equal(r3.sentGoodnights, 1);
  assert.match(sentTexts[0].text, /ngủ/i);

  // 23:20 VN same night -> does NOT repeat goodnight
  const r4 = await tickAutoVideoForBot(api, Date.UTC(2026, 11, 5, 16, 20), deps);
  assert.equal(r4.sentGoodnights, 0);
  assert.equal(r4.sentVideos, 0);

  // 02:00 VN next morning (19:00 UTC Dec 5) -> quiet hours, nothing sent
  const r5 = await tickAutoVideoForBot(api, Date.UTC(2026, 11, 5, 19, 0), deps);
  assert.equal(r5.sentVideos, 0);
  assert.equal(r5.sentGoodnights, 0);

  // 06:05 VN next morning (23:05 UTC Dec 5) -> resumes with morning video
  const r6 = await tickAutoVideoForBot(api, Date.UTC(2026, 11, 5, 23, 5), deps);
  assert.equal(r6.sentVideos, 1);
  assert.match(sentVideos[1].caption, /sáng/i);
});

test.after(() => process.exit(0));
