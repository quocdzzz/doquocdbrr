import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { assertTaskActive, getTaskSignal } from "./task-context.js";

const executeFile = promisify(execFile);

// Launch the executable directly so cancelling it kills ffmpeg/ffprobe itself,
// including on Windows. A shell wrapper can leave the media process running.
export function runTaskFile(file, args, options = {}) {
  assertTaskActive();
  const signal = getTaskSignal();
  return executeFile(file, args, { windowsHide: true, maxBuffer: 2 * 1024 * 1024,
    timeout: 15_000, ...options, ...(signal ? { signal } : {}) });
}
