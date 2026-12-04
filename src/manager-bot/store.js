import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = path.join(process.cwd(), "data");
const MAIN_FILE = path.join(DATA_DIR, "manager-bots.json");
const BAK_FILE = path.join(DATA_DIR, "manager-bots.json.bak");
const TOMBSTONE_FILE = path.join(DATA_DIR, "manager-bots.tombstones.json");

const RETRY_LOCK_CODES = new Set(["EEXIST", "EBUSY", "EPERM", "EACCES"]);
const RETRY_RENAME_CODES = new Set(["EBUSY", "EPERM", "EACCES"]);
const waitSab = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  Atomics.wait(waitSab, 0, 0, Math.max(1, ms));
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function deepClone(v) {
  if (v === undefined) return undefined;
  return JSON.parse(JSON.stringify(v));
}

/**
 * Syncs `source` into `target` in-place recursively so existing object references stay valid.
 */
function syncInPlace(target, source) {
  for (const key of Object.keys(target)) {
    if (!(key in source)) delete target[key];
  }
  for (const [key, val] of Object.entries(source)) {
    if (isPlainObject(val) && isPlainObject(target[key])) {
      syncInPlace(target[key], val);
    } else {
      target[key] = deepClone(val);
    }
  }
}

/**
 * Three-way deep merge for a single record: fields changed from `base` to `local` win,
 * unchanged fields take `disk` values.
 */
function mergeThreeWay(base, local, disk) {
  if (!isPlainObject(local) || !isPlainObject(disk)) return deepClone(local);
  const b = isPlainObject(base) ? base : {};
  const out = deepClone(disk);
  const allKeys = new Set([...Object.keys(b), ...Object.keys(local), ...Object.keys(disk)]);
  for (const k of allKeys) {
    const inLocal = k in local;
    const inBase = k in b;
    const localChanged = JSON.stringify(local[k]) !== JSON.stringify(b[k]);
    if (!inLocal) {
      if (inBase && localChanged) delete out[k];
      continue;
    }
    if (!localChanged) continue;
    if (isPlainObject(local[k]) && isPlainObject(disk[k])) {
      out[k] = mergeThreeWay(b[k], local[k], disk[k]);
    } else {
      out[k] = deepClone(local[k]);
    }
  }
  return out;
}

function readJsonStrict(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = JSON.parse(raw);
  if (!isPlainObject(parsed)) throw new Error(`${path.basename(filePath)} không phải object JSON`);
  return parsed;
}

function readDataWithFallback() {
  const mainExists = fs.existsSync(MAIN_FILE);
  if (mainExists) {
    try {
      return { ok: true, data: readJsonStrict(MAIN_FILE) };
    } catch (err) {
      if (fs.existsSync(BAK_FILE)) {
        try {
          const bakData = readJsonStrict(BAK_FILE);
          console.warn("manager-bots.json bị lỗi, đã khôi phục từ manager-bots.json.bak");
          return { ok: true, data: bakData };
        } catch (bakErr) {
          return { ok: false, notFound: false, error: bakErr };
        }
      }
      return { ok: false, notFound: false, error: err };
    }
  }
  if (fs.existsSync(BAK_FILE)) {
    try {
      const bakData = readJsonStrict(BAK_FILE);
      console.warn("manager-bots.json bị lỗi, đã khôi phục từ manager-bots.json.bak");
      return { ok: true, data: bakData };
    } catch (bakErr) {
      return { ok: false, notFound: false, error: bakErr };
    }
  }
  return { ok: true, notFound: true, data: {} };
}

function readTombstonesSafe() {
  try {
    if (!fs.existsSync(TOMBSTONE_FILE)) return {};
    return readJsonStrict(TOMBSTONE_FILE);
  } catch {
    return {};
  }
}

function atomicWriteJson(targetPath, obj) {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${crypto.randomUUID()}.tmp`);
  const content = JSON.stringify(obj, null, 2);
  let fd = null;
  try {
    fd = fs.openSync(tmpPath, "wx", 0o600);
    fs.writeFileSync(fd, content, "utf8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
  } catch (err) {
    if (fd !== null) try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }

  const deadline = Date.now() + 1000;
  let delay = 10;
  for (;;) {
    try {
      fs.renameSync(tmpPath, targetPath);
      return;
    } catch (err) {
      if (!RETRY_RENAME_CODES.has(err.code) || Date.now() >= deadline) {
        try { fs.unlinkSync(tmpPath); } catch {}
        throw err;
      }
      sleepSync(delay);
      delay = Math.min(delay * 2, 100);
    }
  }
}

class ManagerBotStore {
  constructor() {
    this.data = {};
    this.persistedData = {};
    this.tombstones = {};
    this.persistedTombstones = {};
    this.dirty = false;
    this.loadFailed = false;
    this.lastSaveError = "";
    this.load();
  }

  load() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const res = readDataWithFallback();
    if (!res.ok) {
      this.loadFailed = true;
      console.error("Không thể đọc manager-bots.json:", res.error?.message || res.error);
      return;
    }
    const tombstones = readTombstonesSafe();
    const cleaned = { ...res.data };
    for (const id of Object.keys(tombstones)) delete cleaned[id];

    syncInPlace(this.data, cleaned);
    this.persistedData = deepClone(this.data);
    this.tombstones = deepClone(tombstones);
    this.persistedTombstones = deepClone(tombstones);
    this.dirty = false;
    this.loadFailed = false;
  }

  getAll() {
    return this.data;
  }

  get(ownerId) {
    return this.data[String(ownerId)] || null;
  }

  has(ownerId) {
    return Boolean(this.data[String(ownerId)]);
  }

  set(ownerId, record) {
    const id = String(ownerId);
    delete this.tombstones[id];
    this.data[id] = record;
    this.dirty = true;
    return record;
  }

  delete(ownerId) {
    const id = String(ownerId);
    if (!(id in this.data)) return false;
    delete this.data[id];
    this.tombstones[id] = Date.now();
    this.dirty = true;
    return true;
  }

  markDirty() {
    this.dirty = true;
  }

  saveIfDirty() {
    if (!this.dirty) return false;
    if (this.loadFailed) {
      console.error("Không thể lưu manager-bots.json vì dữ liệu gốc chưa đọc được an toàn");
      return false;
    }

    fs.mkdirSync(DATA_DIR, { recursive: true });
    const lockPath = MAIN_FILE + ".lock";
    let lockFd = null;
    const deadline = Date.now() + 2000;
    let waitMs = 10;

    try {
      for (;;) {
        try {
          lockFd = fs.openSync(lockPath, "wx", 0o600);
          fs.writeFileSync(lockFd, JSON.stringify({ pid: process.pid, createdAt: Date.now() }), "utf8");
          break;
        } catch (err) {
          if (!RETRY_LOCK_CODES.has(err.code) || Date.now() >= deadline) {
            throw new Error("Hết thời gian chờ khóa MyBot (2000ms); dữ liệu vẫn được giữ để thử lưu lại");
          }
          sleepSync(waitMs);
          waitMs = Math.min(waitMs * 2, 100);
        }
      }

      const diskRes = readDataWithFallback();
      const diskData = diskRes.ok ? deepClone(diskRes.data) : {};
      const diskTombstones = readTombstonesSafe();

      const allDataKeys = new Set([...Object.keys(this.persistedData), ...Object.keys(this.data)]);
      for (const k of allDataKeys) {
        if (JSON.stringify(this.persistedData[k]) === JSON.stringify(this.data[k])) continue;
        if (k in this.data) {
          diskData[k] = k in diskData
            ? mergeThreeWay(this.persistedData[k], this.data[k], diskData[k])
            : deepClone(this.data[k]);
        } else {
          delete diskData[k];
        }
      }

      const allTombKeys = new Set([...Object.keys(this.persistedTombstones), ...Object.keys(this.tombstones)]);
      for (const k of allTombKeys) {
        if (JSON.stringify(this.persistedTombstones[k]) === JSON.stringify(this.tombstones[k])) continue;
        if (k in this.tombstones) diskTombstones[k] = this.tombstones[k];
        else delete diskTombstones[k];
      }

      for (const id of Object.keys(diskTombstones)) delete diskData[id];

      atomicWriteJson(TOMBSTONE_FILE, diskTombstones);
      atomicWriteJson(MAIN_FILE, diskData);
      atomicWriteJson(BAK_FILE, diskData);

      syncInPlace(this.data, diskData);
      this.persistedData = deepClone(this.data);
      this.tombstones = deepClone(diskTombstones);
      this.persistedTombstones = deepClone(diskTombstones);
      this.dirty = false;
      this.lastSaveError = "";
      return true;
    } catch (err) {
      this.lastSaveError = err?.message || String(err);
      console.error(`Không thể lưu manager-bots.json: ${this.lastSaveError}`);
      return false;
    } finally {
      if (lockFd !== null) try { fs.closeSync(lockFd); } catch {}
      try { fs.unlinkSync(lockPath); } catch {}
    }
  }

  saveOrThrow() {
    if (this.loadFailed) {
      throw new Error("Không thể lưu MyBot vì dữ liệu gốc chưa đọc được an toàn");
    }
    if (!this.dirty) return true;
    const ok = this.saveIfDirty();
    if (!ok) {
      throw new Error(`Không thể lưu dữ liệu MyBot: ${this.lastSaveError || "lỗi không xác định"}`);
    }
    return true;
  }
}

export const store = new ManagerBotStore();
