// Ultra-fast SoundCloud API v2 client:
// - Auto-discovers & caches desktop client_id (6h)
// - Prefers AAC fMP4 HLS (audio/mp4; mp4a.40.2): fetches init + all segments in parallel (10x concurrency)
//   and remuxes with `-c:a copy` (zero CPU re-encoding, ~1-2s for a full 4-5 minute track even on mobile!)
import fs from "node:fs/promises";
import path from "node:path";
import ffmpeg from "fluent-ffmpeg";

// Must be a desktop User-Agent so soundcloud.com serves desktop web bundles (a-v2.sndcdn.com) containing client_id.
const SC_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

const CLIENT_ID_TTL_MS = 6 * 3600_000;
const MAX_DURATION_MS = 15 * 60_000;
const HLS_CONCURRENCY = 10;
let cachedClientId = "";
let cachedAt = 0;

export function formatDuration(ms) {
  const totalSec = Math.max(0, Math.round(Number(ms || 0) / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatCount(n) {
  const num = Number(n || 0);
  if (!Number.isFinite(num) || num <= 0) return "0";
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(Math.round(num));
}

/** Fetches a fresh public client_id from SoundCloud's web bundle (cached 6h). */
export async function getSoundCloudClientId(force = false) {
  if (!force && cachedClientId && Date.now() - cachedAt < CLIENT_ID_TTL_MS) {
    return cachedClientId;
  }
  const pageRes = await fetch("https://soundcloud.com", {
    headers: { "user-agent": SC_USER_AGENT },
    signal: AbortSignal.timeout(12_000),
  });
  if (!pageRes.ok) throw new Error(`SoundCloud HTTP ${pageRes.status}`);
  const html = await pageRes.text();
  const jsUrls = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g)].map((m) => m[0]);
  for (const jsUrl of jsUrls.slice(-6).reverse()) {
    try {
      const res = await fetch(jsUrl, {
        headers: { "user-agent": SC_USER_AGENT },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) continue;
      const body = await res.text();
      const match = /client_id[:=]["']?([a-zA-Z0-9]{20,40})/.exec(body);
      if (match?.[1]) {
        cachedClientId = match[1];
        cachedAt = Date.now();
        return cachedClientId;
      }
    } catch {}
  }
  throw new Error("Không lấy được SoundCloud client_id.");
}

async function scFetchJson(urlFactory) {
  let cid = await getSoundCloudClientId(false);
  let res = await fetch(urlFactory(cid), {
    headers: { "user-agent": SC_USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (res.status === 401 || res.status === 403) {
    cid = await getSoundCloudClientId(true);
    res = await fetch(urlFactory(cid), {
      headers: { "user-agent": SC_USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
  }
  if (!res.ok) throw new Error(`SoundCloud API HTTP ${res.status}`);
  return res.json();
}

function normalizeTrack(t) {
  if (!t || typeof t !== "object") return null;
  const transcodings = (t.media?.transcodings || []).filter((x) => x?.url && !x.snipped);
  const allTrans = transcodings.length ? transcodings : (t.media?.transcodings || []).filter((x) => x?.url);
  if (!allTrans.length) return null;
  const art = t.artwork_url || t.user?.avatar_url || "";
  return {
    id: String(t.id || ""),
    title: String(t.title || "Không rõ tiêu đề").trim(),
    artist: String(t.user?.username || t.user?.full_name || "SoundCloud").trim(),
    durationMs: Number(t.duration || 0),
    permalinkUrl: String(t.permalink_url || ""),
    artworkUrl: art ? art.replace("-large.", "-t500x500.") : "",
    plays: Number(t.playback_count || 0),
    likes: Number(t.likes_count || 0),
    trackAuthorization: String(t.track_authorization || ""),
    transcodings: allTrans,
  };
}

/** Searches SoundCloud tracks by keyword, returning playable full tracks first. */
export async function searchSoundCloud(query, limit = 6) {
  const data = await scFetchJson(
    (cid) => `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${cid}&limit=${Math.min(20, limit * 2)}`,
  );
  const raw = Array.isArray(data?.collection) ? data.collection : [];
  const tracks = raw.map(normalizeTrack).filter(Boolean);
  const scored = tracks.sort((a, b) => {
    const okA = a.durationMs > 35_000 && a.durationMs <= MAX_DURATION_MS ? 1 : 0;
    const okB = b.durationMs > 35_000 && b.durationMs <= MAX_DURATION_MS ? 1 : 0;
    return okB - okA;
  });
  return scored.slice(0, limit);
}

/** Resolves a SoundCloud track or playlist URL into a playable track object. */
export async function resolveSoundCloudUrl(url) {
  const cleanUrl = String(url).trim();
  const data = await scFetchJson(
    (cid) => `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(cleanUrl)}&client_id=${cid}`,
  );
  if (data?.kind === "playlist" && Array.isArray(data.tracks)) {
    for (const item of data.tracks) {
      const normalized = normalizeTrack(item);
      if (normalized) return normalized;
    }
  }
  return normalizeTrack(data);
}

/**
 * Resolves the best stream URL, preferring AAC fMP4 HLS (allows zero-CPU `-c:a copy` remux)
 * followed by progressive MP3, then other HLS streams.
 */
export async function getSoundCloudStream(track) {
  const list = track?.transcodings || [];
  if (!list.length) throw new Error("Bài hát này không có luồng phát công khai.");

  const score = (x) => {
    const proto = x.format?.protocol || "";
    const mime = x.format?.mime_type || "";
    if (proto === "hls" && /mp4a|aac|audio\/mp4/i.test(mime)) return 5; // direct AAC fMP4 -> zero-CPU copy!
    if (proto === "progressive" && /mpeg|mp3/i.test(mime)) return 4;
    if (proto === "progressive") return 3;
    if (proto === "hls" && /mpeg|mp3/i.test(mime)) return 2;
    return 1;
  };
  const ordered = [...list].sort((a, b) => score(b) - score(a));
  const authParam = track?.trackAuthorization ? `&track_authorization=${encodeURIComponent(track.trackAuthorization)}` : "";

  let lastErr;
  for (const cand of ordered) {
    if (!cand?.url) continue;
    try {
      const sep = cand.url.includes("?") ? "&" : "?";
      const data = await scFetchJson((cid) => `${cand.url}${sep}client_id=${cid}${authParam}`);
      if (data?.url) {
        return {
          url: data.url,
          protocol: cand.format?.protocol || "hls",
          mime: cand.format?.mime_type || "",
        };
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Không lấy được link audio từ SoundCloud.");
}

async function runFfmpeg(cmd, outPath, timeoutMs) {
  await new Promise((resolve, reject) => {
    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };
    cmd.on("end", () => done(null)).on("error", (err) => done(err));
    const timer = setTimeout(() => {
      try { cmd.kill("SIGKILL"); } catch {}
      done(new Error("Xử lý nhạc quá thời gian cho phép."));
    }, timeoutMs);
    cmd.save(outPath);
  });
}

/** Downloads HLS segments concurrently (up to 10 in parallel) into a single buffer. */
async function downloadHlsMerged(m3u8Url, maxSeconds = 600) {
  const res = await fetch(m3u8Url, { headers: { "user-agent": SC_USER_AGENT }, signal: AbortSignal.timeout(12_000) });
  if (!res.ok) throw new Error(`HLS HTTP ${res.status}`);
  const text = await res.text();
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const initMatch = lines.map((l) => /#EXT-X-MAP:URI="([^"]+)"/.exec(l)).find(Boolean);
  const hasInit = Boolean(initMatch);
  const urls = [];
  if (initMatch) urls.push(new URL(initMatch[1], m3u8Url).href);

  let accSec = 0;
  let lastDur = 0;
  for (const line of lines) {
    if (line.startsWith("#EXTINF:")) {
      lastDur = parseFloat(line.slice(8)) || 0;
      continue;
    }
    if (line.startsWith("#")) continue;
    urls.push(new URL(line, m3u8Url).href);
    accSec += lastDur;
    lastDur = 0;
    if (accSec >= maxSeconds) break;
  }
  if (!urls.length) throw new Error("Playlist HLS rỗng.");

  const bufs = new Array(urls.length);
  let idx = 0;
  const workers = Math.min(HLS_CONCURRENCY, urls.length);
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (idx < urls.length) {
        const i = idx++;
        const r = await fetch(urls[i], { headers: { "user-agent": SC_USER_AGENT }, signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw new Error(`Segment HTTP ${r.status}`);
        bufs[i] = Buffer.from(await r.arrayBuffer());
      }
    }),
  );
  return { buffer: Buffer.concat(bufs), hasInit };
}

/**
 * Downloads and prepares a Zalo-compatible AAC .m4a file as fast as possible:
 * - AAC fMP4 HLS: parallel chunk fetch + `-c:a copy` remux (~1-2s total, zero CPU re-encoding!)
 * - MP3 progressive/HLS: parallel chunk fetch + fast 96k AAC encode
 */
export async function downloadSoundCloudToM4a(track, outPath, { maxSeconds = 600, timeoutMs = 60_000 } = {}) {
  const { url, protocol, mime } = await getSoundCloudStream(track);
  const isAacMp4 = /mp4a|aac|audio\/mp4/i.test(mime);
  const rawPath = `${outPath}.raw${isAacMp4 ? ".mp4" : ".mp3"}`;

  try {
    if (protocol === "hls") {
      const { buffer, hasInit } = await downloadHlsMerged(url, maxSeconds);
      await fs.writeFile(rawPath, buffer);
      if (isAacMp4 && hasInit) {
        // Zero re-encoding: stream-copy AAC directly into faststart m4a container!
        try {
          await runFfmpeg(
            ffmpeg(rawPath).noVideo().outputOptions(["-c:a", "copy", "-movflags", "+faststart"]).format("ipod"),
            outPath,
            timeoutMs,
          );
          const stat = await fs.stat(outPath);
          if (stat.size > 0) return { filePath: outPath, size: stat.size };
        } catch {
          // Fall through to fast re-encode if copy fails
        }
      }
      await runFfmpeg(
        ffmpeg(rawPath).noVideo().audioCodec("aac").audioBitrate("96k").audioChannels(1).audioFrequency(44100).format("ipod"),
        outPath,
        timeoutMs,
      );
    } else {
      const res = await fetch(url, { headers: { "user-agent": SC_USER_AGENT }, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`Audio HTTP ${res.status}`);
      await fs.writeFile(rawPath, Buffer.from(await res.arrayBuffer()));
      await runFfmpeg(
        ffmpeg(rawPath)
          .noVideo()
          .outputOptions(["-t", String(maxSeconds)])
          .audioCodec("aac")
          .audioBitrate("96k")
          .audioChannels(1)
          .audioFrequency(44100)
          .format("ipod"),
        outPath,
        timeoutMs,
      );
    }
  } finally {
    await fs.unlink(rawPath).catch(() => {});
  }

  const stat = await fs.stat(outPath);
  if (!stat.size) throw new Error("File nhạc tải về bị rỗng.");
  return { filePath: outPath, size: stat.size };
}
