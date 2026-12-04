import { spawn, execFileSync } from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import { notifyLeader } from "./bots.js";

const IS_WIN = process.platform === "win32";
const PID_FILE = path.resolve("bin/cloudflared.pid");

let current = null;
let child = null;
let retryTimer = null;
let mode = "off"; // "named" | "quick" | "off"
let connected = false;
let lastError = null;
let startedAt = null;
let manualStop = false;

function resolveCloudflaredBin() {
  if (IS_WIN) {
    const local = path.resolve("bin/cloudflared.exe");
    return fs.existsSync(local) ? local : null;
  }
  for (const candidate of [
    path.resolve("bin/cloudflared"),
    "/usr/local/bin/cloudflared",
    "/usr/bin/cloudflared",
    "/data/data/com.termux/files/usr/bin/cloudflared",
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    return execFileSync("which", ["cloudflared"], { encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}

function killOldPidFile() {
  try {
    const oldPid = fs.readFileSync(PID_FILE, "utf8").trim();
    if (!/^\d+$/.test(oldPid)) return;
    if (IS_WIN) {
      execFileSync("taskkill", ["/F", "/PID", oldPid, "/FI", "IMAGENAME eq cloudflared.exe"], { stdio: "ignore" });
    } else {
      const cmd = execFileSync("ps", ["-p", oldPid, "-o", "args="], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      if (/cloudflared/i.test(cmd)) process.kill(Number(oldPid), "SIGTERM");
    }
  } catch {}
}

/** Public https address of the website right now, or null while the tunnel is (re)starting. */
export const tunnelUrl = () => current;

/** Configured permanent domain/URL (webUrl or webhookUrl) without trailing slash. */
export function configuredWebBase(config = {}) {
  return String(config.webUrl || config.webhookUrl || "").replace(/\/+$/, "");
}

/** Snapshot of Cloudflare Tunnel state for diagnostics and the web admin panel. */
export function tunnelStatus() {
  return {
    mode,
    running: Boolean(child && child.exitCode === null),
    connected,
    url: current,
    lastError,
    hasBinary: Boolean(resolveCloudflaredBin()),
    startedAt,
  };
}

/**
 * Resolves the active public base URL for web links:
 * - Named Tunnel (tunnelToken set): uses configured webUrl/webhookUrl (or active tunnel url).
 * - Quick Tunnel (tunnel=true, no token): uses the active trycloudflare.com URL.
 * - Direct/reverse-proxy (tunnel=false): uses configured webUrl/webhookUrl.
 */
export function effectiveWebBase(config = {}) {
  const token = String(config.tunnelToken || process.env.CF_TUNNEL_TOKEN || "").trim();
  const configured = configuredWebBase(config);
  if (token) return configured || current || "";
  if (config.tunnel) return current || "";
  return configured;
}

/** Stops any running cloudflared tunnel managed by this process. */
export function stopTunnel() {
  manualStop = true;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  connected = false;
  if (child) {
    const old = child;
    child = null;
    try { old.kill(); } catch {}
  }
}

/**
 * Starts either:
 * 1) A Cloudflare Named Tunnel on the user's fixed domain when `token` (config.tunnelToken or CF_TUNNEL_TOKEN) is set.
 * 2) A free Cloudflare Quick Tunnel (`https://<random>.trycloudflare.com`) otherwise.
 */
export function startTunnel(port, options = {}) {
  stopTunnel();
  manualStop = false;

  const bin = resolveCloudflaredBin();
  const token = String(options.token || process.env.CF_TUNNEL_TOKEN || "").trim();
  const publicUrl = String(options.publicUrl || "").replace(/\/+$/, "");

  if (!bin) {
    mode = "off";
    lastError = "Thiếu binary cloudflared.";
    console.warn("[Tunnel] Thiếu cloudflared, website không có link Cloudflare.");
    return false;
  }

  killOldPidFile();
  fs.mkdirSync(path.dirname(PID_FILE), { recursive: true });

  mode = token ? "named" : "quick";
  connected = false;
  lastError = null;
  startedAt = Date.now();
  current = token && publicUrl ? publicUrl : null;

  const args = token
    ? ["tunnel", "--no-autoupdate", "run", "--token", token]
    : ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`];

  const proc = spawn(bin, args, { windowsHide: true });
  child = proc;
  fs.writeFileSync(PID_FILE, String(proc.pid));

  const onLog = (chunk) => {
    if (child !== proc) return;
    const text = String(chunk);
    if (token) {
      if (/Registered tunnel connection|Connection .* registered/i.test(text) && !connected) {
        connected = true;
        lastError = null;
        if (publicUrl) current = publicUrl;
        console.log(`[Tunnel] Named Tunnel đã kết nối: ${current || "(Cloudflare)"}/`);
      } else if (/\bERR\b|failed to|Provided Tunnel token is not valid/i.test(text)) {
        const line = text.split(/\r?\n/).find((l) => /\bERR\b|failed|not valid/i.test(l));
        if (line) lastError = line.trim().slice(0, 220);
      }
      return;
    }

    const url = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/.exec(text)?.[0];
    if (!url || url === current) return;
    current = url;
    connected = true;
    lastError = null;
    console.log(`[Tunnel] Website: ${url}/`);
    notifyLeader(null, `Website mua xu có địa chỉ mới:\n${url}/\nLink đăng nhập cũ không dùng được nữa, khách nhắn lệnh web để lấy link mới.`);
  };

  proc.stdout.on("data", onLog);
  proc.stderr.on("data", onLog);
  proc.on("error", (error) => {
    if (child !== proc) return;
    lastError = error.message;
    console.error("[Tunnel]", error.message);
  });
  proc.on("exit", (code) => {
    if (child !== proc) return;
    child = null;
    connected = false;
    if (!token) current = null;
    if (manualStop) return;
    console.warn(`[Tunnel] cloudflared dừng (mã ${code}), chạy lại sau 10 giây.`);
    retryTimer = setTimeout(() => startTunnel(port, options), 10_000);
    retryTimer.unref?.();
  });

  return true;
}

/** Restarts the tunnel immediately (used after updating tunnelToken or domain settings). */
export function restartTunnel(port, options = {}) {
  return startTunnel(port, options);
}

/**
 * Checks local HTTP health, domain DNS resolution (A + NS), and public HTTPS reachability
 * of configured domain and active tunnel URL.
 */
export async function checkDomainConnectivity(config = {}, { port: overridePort = null } = {}) {
  const port = Number(overridePort || config.sepayPort) || 3457;
  const configured = configuredWebBase(config);
  const effective = effectiveWebBase(config);
  const status = tunnelStatus();
  let hostname = "";
  try {
    if (configured) hostname = new URL(configured).hostname;
  } catch {}

  const probe = async (url) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      const text = await res.text();
      return { ok: res.ok, status: res.status, body: text.slice(0, 160), error: null };
    } catch (err) {
      return { ok: false, status: 0, body: "", error: err.message };
    }
  };

  const [localHealth, dnsInfo, publicHealth, publicSepay, tunnelHealth] = await Promise.all([
    probe(`http://127.0.0.1:${port}/health`),
    (async () => {
      if (!hostname) return { resolved: false, records: [], nameservers: [], error: "Chưa cài tên miền" };
      const [aRes, nsRes] = await Promise.allSettled([dns.resolve4(hostname), dns.resolveNs(hostname)]);
      const records = aRes.status === "fulfilled" ? aRes.value : [];
      const nameservers = nsRes.status === "fulfilled" ? nsRes.value : [];
      const error = aRes.status === "rejected" ? (aRes.reason?.code || aRes.reason?.message || "DNS lỗi") : null;
      return { resolved: records.length > 0, records, nameservers, error };
    })(),
    configured ? probe(`${configured}/health`) : Promise.resolve(null),
    configured ? probe(`${configured}/sepay`) : Promise.resolve(null),
    effective && effective !== configured ? probe(`${effective}/health`) : Promise.resolve(null),
  ]);

  let diagnosis = "Sẵn sàng.";
  if (!localHealth.ok) {
    diagnosis = `Web server nội bộ (cổng ${port}) chưa phản hồi.`;
  } else if (!configured) {
    diagnosis = "Chưa cấu hình tên miền webUrl/webhookUrl.";
  } else if (!dnsInfo.resolved) {
    diagnosis = `Tên miền ${hostname} chưa phân giải DNS (${dnsInfo.error || "NXDOMAIN"}). Hãy kiểm tra kích hoạt tên miền (gỡ clientHold nếu có) và trỏ Nameserver về Cloudflare.`;
  } else if (config.tunnel && !String(config.tunnelToken || process.env.CF_TUNNEL_TOKEN || "").trim()) {
    diagnosis = "Tên miền đã có DNS nhưng bot chưa có Cloudflare Tunnel Token (đang dùng Quick Tunnel tạm). Hãy dán tunnelToken để nối vào tên miền cố định.";
  } else if (!publicHealth?.ok) {
    diagnosis = `DNS đã trỏ nhưng ${configured}/health chưa truy cập được (${publicHealth?.error || `HTTP ${publicHealth?.status || 0}`}). Kiểm tra Public Hostname trong Cloudflare Tunnel trỏ về http://localhost:${port}.`;
  } else if (!publicSepay?.ok) {
    diagnosis = `${configured} đã online nhưng /sepay chưa trả 200 OK.`;
  } else {
    diagnosis = `Tên miền ${configured} hoạt động bình thường! Webhook SePay: ${configured}/sepay`;
  }

  return {
    configured,
    effective,
    hostname,
    tunnel: status,
    localHealth,
    dns: dnsInfo,
    publicHealth,
    publicSepay,
    tunnelHealth,
    diagnosis,
  };
}

process.once("exit", () => stopTunnel());
