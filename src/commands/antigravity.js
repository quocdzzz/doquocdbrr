import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { sendReplyInChunks } from "../chat-style/chat-style.js";
import { extractQuotedText } from "../services/net-safe.js";

const DEFAULT_TIMEOUT_SEC = 300;
const ANSI_REGEX = /\x1B\[[0-9;?]*[ -/]*[@-~]/g;

let activeJob = null;
let cachedBin = null;

function stripAnsi(text) {
  return String(text || "").replace(ANSI_REGEX, "").trim();
}

async function fileExists(filePath) {
  if (!filePath) return false;
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function resolveAgyBinary() {
  const custom = String(process.env.AGY_BIN || "").trim();
  if (custom) return custom;
  if (cachedBin) return cachedBin;

  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || "";
    const candidates = [
      path.join(localAppData, "agy", "bin", "agy.exe"),
      path.join(process.env.USERPROFILE || "", "AppData", "Local", "agy", "bin", "agy.exe"),
    ];
    for (const candidate of candidates) {
      if (await fileExists(candidate)) {
        cachedBin = candidate;
        return candidate;
      }
    }
    return "agy.exe";
  }

  const home = process.env.HOME || "";
  const prefix = process.env.PREFIX || "/data/data/com.termux/files/usr";
  const unixCandidates = [
    path.join(prefix, "bin", "agy"),
    path.join(home, ".local", "bin", "agy"),
    "/usr/local/bin/agy",
  ];
  for (const candidate of unixCandidates) {
    if (await fileExists(candidate)) {
      cachedBin = candidate;
      return candidate;
    }
  }

  return "agy";
}

function killProcessTree(proc) {
  if (!proc || proc.killed) return;
  if (process.platform === "win32" && proc.pid) {
    const killer = spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });
    killer.unref();
    return;
  }
  try {
    proc.kill("SIGKILL");
  } catch {}
}

export function buildAgyArgs(
  prompt,
  { continueSession = false, timeoutSec = DEFAULT_TIMEOUT_SEC, platform = process.platform, effort = "low" } = {},
) {
  const args = [
    "--dangerously-skip-permissions",
    ...(platform === "android" ? [] : ["--mode", "auto"]),
    "--effort",
    effort,
    "--output-format",
    "text",
    "--print-timeout",
    `${timeoutSec}s`,
  ];
  if (!String(prompt || "").trimStart().startsWith("/")) {
    args.push("--disable-slash-commands");
  }
  if (continueSession) args.push("--continue");
  args.push("--print", prompt);
  return args;
}

async function replyLong(ctx, text) {
  const clean = String(text || "").trim();
  if (!clean) return ctx.ok("(Antigravity CLI không trả về nội dung)");
  if (clean.length <= 1600) return ctx.ok(clean);
  await sendReplyInChunks(ctx.api, ctx.message, clean, 0);
}

function formatDuration(ms) {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}p${s}s` : `${s}s`;
}

export function runAgyCli(
  bin,
  prompt,
  { cwd = process.cwd(), continueSession = false, timeoutSec = DEFAULT_TIMEOUT_SEC, effort = "low" } = {},
) {
  return new Promise((resolve, reject) => {
    const args = buildAgyArgs(prompt, { continueSession, timeoutSec, effort });
    const androidEnv = process.platform === "android"
      ? { GOMEMLIMIT: "256MiB", GOGC: "50", NODE_OPTIONS: "--max-old-space-size=192" }
      : {};
    const proc = spawn(bin, args, {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...androidEnv, NO_COLOR: "1", FORCE_COLOR: "0" },
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    let authRequired = false;

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(proc);
    }, (timeoutSec + 15) * 1000);
    timer.unref?.();

    const checkAuthPrompt = (text) => {
      if (!authRequired && /Authentication required\.|Please visit the URL to log in/i.test(text)) {
        authRequired = true;
        killProcessTree(proc);
      }
    };

    proc.stdout.on("data", (chunk) => {
      const s = chunk.toString("utf8");
      stdout += s;
      checkAuthPrompt(s);
    });
    proc.stderr.on("data", (chunk) => {
      const s = chunk.toString("utf8");
      stderr += s;
      checkAuthPrompt(s);
    });

    proc.on("error", (error) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(error);
    });

    proc.on("close", (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      resolve({
        code: code ?? -1,
        timedOut,
        authRequired,
        stdout: stripAnsi(stdout),
        stderr: stripAnsi(stderr),
      });
    });

    activeJob = {
      proc,
      prompt,
      startedAt: Date.now(),
      cancelled: false,
    };
  });
}

/**
 * !antigravity <yêu cầu> | -c <yêu cầu tiếp> | status | stop
 * Chạy trực tiếp Antigravity CLI (agy) với full quyền (--dangerously-skip-permissions --mode auto).
 */
export async function antigravityCommand(ctx) {
  if (!ctx.isOwner || !ctx.api?.botConfig?.isMain) {
    return ctx.fail("Chỉ chủ bot chính (Leader) mới được dùng Antigravity CLI.");
  }

  const p = ctx.prefix;
  const first = (ctx.args[0] || "").toLowerCase();

  if (first === "status" || first === "trangthai") {
    const bin = await resolveAgyBinary();
    if (!activeJob) {
      return ctx.ok([
        "ANTIGRAVITY CLI: Đang rảnh",
        `CLI: ${bin}`,
        `Thư mục: ${process.cwd()}`,
      ].join("\n"));
    }
    return ctx.ok([
      `ANTIGRAVITY CLI: Đang chạy (${formatDuration(Date.now() - activeJob.startedAt)})`,
      `PID: ${activeJob.proc?.pid || "?"}`,
      `Yêu cầu: ${activeJob.prompt.slice(0, 200)}`,
      `Dùng ${p}icl stop để huỷ.`,
    ].join("\n"));
  }

  if (["stop", "cancel", "huy"].includes(first)) {
    if (!activeJob) return ctx.fail("Hiện không có tác vụ Antigravity nào đang chạy.");
    activeJob.cancelled = true;
    killProcessTree(activeJob.proc);
    activeJob = null;
    return ctx.ok("Đã dừng tác vụ Antigravity CLI.");
  }

  let continueSession = false;
  let effort = "low";
  let idx = 0;
  while (idx < ctx.args.length) {
    const tok = String(ctx.args[idx] || "").toLowerCase();
    if (["-c", "--continue", "tiep", "continue"].includes(tok)) {
      continueSession = true;
      idx++;
      continue;
    }
    if (["-m", "--medium"].includes(tok)) {
      effort = "medium";
      idx++;
      continue;
    }
    if (["-h", "--high"].includes(tok)) {
      effort = "high";
      idx++;
      continue;
    }
    break;
  }
  const rawInput = idx > 0 ? ctx.args.slice(idx).join(" ").trim() : ctx.rest.trim();
  const quoted = extractQuotedText(ctx);

  if (!rawInput && !quoted) {
    return ctx.ok([
      "ANTIGRAVITY CLI (FULL QUYỀN)",
      `• ${p}icl <yêu cầu sửa lỗi / code> (mặc định nhanh: effort low)`,
      `• ${p}icl -m|-h <yêu cầu> (suy nghĩ vừa / sâu)`,
      `• ${p}icl -c <yêu cầu tiếp nối phiên trước>`,
      `• Reply tin nhắn lỗi + ${p}icl <yêu cầu>`,
      `• ${p}icl status | stop`,
    ].join("\n"));
  }

  if (activeJob) {
    return ctx.fail(
      `Antigravity CLI đang xử lý tác vụ khác (${formatDuration(Date.now() - activeJob.startedAt)}).\n` +
      `Dùng ${p}icl status để xem hoặc ${p}icl stop để huỷ.`,
    );
  }

  const prompt = quoted && rawInput
    ? `Tin nhắn được reply:\n"${quoted}"\n\nYêu cầu:\n${rawInput}`
    : (rawInput || quoted);

  const bin = await resolveAgyBinary();
  void Promise.resolve(ctx.ok("Tôi Sẽ Làm Ngay Thưa Chủ Nhân")).catch(() => {});

  const startedAt = Date.now();
  try {
    const res = await runAgyCli(bin, prompt, {
      cwd: process.cwd(),
      continueSession,
      timeoutSec: DEFAULT_TIMEOUT_SEC,
      effort,
    });

    const wasCancelled = Boolean(activeJob?.cancelled);
    activeJob = null;

    if (wasCancelled) return;

    const elapsed = formatDuration(Date.now() - startedAt);
    if (res.authRequired) {
      return ctx.fail(
        "🔐 Antigravity CLI trên máy chạy bot chưa đăng nhập Google.\n" +
        "Hãy mở Termux (hoặc terminal máy chủ) gõ lệnh:\n" +
        "  agy\n" +
        "rồi làm theo link đăng nhập Google 1 lần, sau đó dùng lại !icl.",
      );
    }
    if (res.timedOut) {
      return ctx.fail(`⏱️ Quá thời gian (${DEFAULT_TIMEOUT_SEC}s).\n${res.stdout || res.stderr}`.trim());
    }

    if (res.code !== 0) {
      const errText = res.stderr || res.stdout || `Mã thoát ${res.code}`;
      return replyLong(ctx, `❌ Lỗi (${elapsed}, code ${res.code}):\n${errText}`);
    }

    const header = `✅ Hoàn tất (${elapsed}):\n`;
    const body = res.stdout || res.stderr || "(Không có nội dung trả về)";
    await replyLong(ctx, `${header}${body}`);
  } catch (error) {
    activeJob = null;
    if (error?.code === "ENOENT") {
      return ctx.fail(`Không tìm thấy Antigravity CLI (${bin}). Hãy cài đặt agy hoặc đặt biến môi trường AGY_BIN.`);
    }
    return ctx.fail(`Lỗi chạy Antigravity CLI: ${error?.message || error}`);
  }
}
