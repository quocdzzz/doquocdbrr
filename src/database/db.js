import mysql from "mysql2/promise";
import { spawn } from "node:child_process";
import { readConfig } from "../utils/io-json.js";

let pool;
let dbHandle;
let activeConfig = null;
let lastRecoverAttemptAt = 0;

const TRANSIENT_DB_ERRORS = new Set([
  "ECONNREFUSED",
  "PROTOCOL_CONNECTION_LOST",
  "PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "ER_SERVER_SHUTDOWN",
  "CR_SERVER_GONE_ERROR",
  "CR_SERVER_LOST",
]);

function isTransientDbError(err) {
  return Boolean(err && (TRANSIENT_DB_ERRORS.has(err.code) || (err.fatal === true && err.errno === -111)));
}

function isLocalHost(host) {
  const h = String(host || "").toLowerCase();
  return h === "127.0.0.1" || h === "localhost" || h === "::1";
}

function triggerLocalMariaDbRecovery() {
  if (process.env.DB_AUTO_RECOVER !== "1") return;
  if (!activeConfig || !isLocalHost(activeConfig.host)) return;
  const now = Date.now();
  if (now - lastRecoverAttemptAt < 10_000) return;
  lastRecoverAttemptAt = now;
  try {
    const child = spawn("mariadbd-safe", [
      "--bind-address=127.0.0.1",
      `--port=${activeConfig.port || 3306}`,
      "--performance-schema=OFF",
      "--innodb-buffer-pool-size=12M",
      "--innodb-log-buffer-size=1M",
      "--key-buffer-size=2M",
      "--aria-pagecache-buffer-size=2M",
      "--table-open-cache=64",
      "--max-connections=20",
      "--thread-stack=192K",
    ], { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    console.warn("[DB] Mất kết nối MariaDB cục bộ, đang tự khởi động lại mariadbd-safe...");
  } catch {}
}

export async function withDbRetry(fn, { autoRecover = process.env.DB_AUTO_RECOVER === "1", maxRetries } = {}) {
  const retries = maxRetries ?? (Number.isFinite(Number(process.env.DB_QUERY_RETRIES))
    ? Math.max(0, Number(process.env.DB_QUERY_RETRIES))
    : (autoRecover ? 7 : 1));
  const delays = [350, 700, 1000, 1000, 1200, 1200, 1500];
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (!isTransientDbError(err) || attempt >= retries) throw err;
      if (err.code === "ECONNREFUSED") triggerLocalMariaDbRecovery();
      const waitMs = autoRecover ? (delays[attempt] ?? 1200) : 150;
      attempt += 1;
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (
    k VARCHAR(64) PRIMARY KEY,
    v MEDIUMTEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS admins (
    uid VARCHAR(32) PRIMARY KEY,
    name VARCHAR(100) NOT NULL DEFAULT '',
    added_by VARCHAR(32) NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS wallets (
    uid VARCHAR(32) PRIMARY KEY,
    name VARCHAR(100) NOT NULL DEFAULT '',
    balance BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL,
    CHECK (balance >= 0)
  )`,
  // ref is unique so the same bank transfer can never be credited twice.
  `CREATE TABLE IF NOT EXISTS transactions (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    uid VARCHAR(32) NOT NULL,
    amount BIGINT NOT NULL,
    balance_after BIGINT NOT NULL,
    type VARCHAR(16) NOT NULL,
    ref VARCHAR(160) NULL UNIQUE,
    note VARCHAR(500) NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    INDEX (uid, created_at)
  )`,
  `CREATE TABLE IF NOT EXISTS products (
    id INT AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(32) NOT NULL UNIQUE,
    name VARCHAR(200) NOT NULL,
    price BIGINT NOT NULL,
    description VARCHAR(1000) NOT NULL DEFAULT '',
    active TINYINT NOT NULL DEFAULT 1,
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS product_stock (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL,
    content TEXT NOT NULL,
    order_id BIGINT NULL,
    created_at BIGINT NOT NULL,
    INDEX (product_id, order_id)
  )`,
  `CREATE TABLE IF NOT EXISTS orders (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    uid VARCHAR(32) NOT NULL,
    product_id INT NOT NULL,
    quantity INT NOT NULL,
    total BIGINT NOT NULL,
    created_at BIGINT NOT NULL,
    INDEX (uid, created_at)
  )`,
  // An order waiting for its bank transfer; its stock is held (product_stock.pending_id) until expires_at.
  `CREATE TABLE IF NOT EXISTS pending_orders (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    uid VARCHAR(32) NOT NULL,
    name VARCHAR(100) NOT NULL DEFAULT '',
    product_id INT NOT NULL,
    quantity INT NOT NULL,
    amount BIGINT NOT NULL,
    thread_id VARCHAR(32) NOT NULL,
    thread_type TINYINT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    order_id BIGINT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    INDEX (status, expires_at)
  )`,
  "ALTER TABLE product_stock ADD COLUMN IF NOT EXISTS pending_id BIGINT NULL",
  // Services sold by quantity and fulfilled by the leader, e.g. WePlay coins (xu).
  `CREATE TABLE IF NOT EXISTS topup_services (
    code VARCHAR(32) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    unit VARCHAR(20) NOT NULL,
    account_label VARCHAR(50) NOT NULL,
    price_per_1000 BIGINT NOT NULL,
    min_qty INT NOT NULL,
    max_qty INT NOT NULL,
    step INT NOT NULL,
    packages TEXT NOT NULL,
    active TINYINT NOT NULL DEFAULT 1
  )`,
  // status: unpaid -> paid -> done, or cancelled (refunded) / expired (never paid).
  `CREATE TABLE IF NOT EXISTS topup_orders (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    uid VARCHAR(32) NOT NULL,
    name VARCHAR(100) NOT NULL DEFAULT '',
    service_code VARCHAR(32) NOT NULL,
    quantity BIGINT NOT NULL,
    amount BIGINT NOT NULL,
    account VARCHAR(100) NOT NULL,
    status VARCHAR(16) NOT NULL,
    thread_id VARCHAR(32) NOT NULL,
    thread_type TINYINT NOT NULL,
    note VARCHAR(300) NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    paid_at BIGINT NULL,
    done_at BIGINT NULL,
    INDEX (status, created_at),
    INDEX (uid, created_at)
  )`,
  // room: the in-game room buyers wait in; staff_group: the Zalo group of the people who deliver.
  "ALTER TABLE topup_services ADD COLUMN IF NOT EXISTS room VARCHAR(100) NOT NULL DEFAULT ''",
  "ALTER TABLE topup_services ADD COLUMN IF NOT EXISTS staff_group VARCHAR(32) NOT NULL DEFAULT ''",
  "ALTER TABLE topup_orders ADD COLUMN IF NOT EXISTS claimed_by VARCHAR(32) NULL",
  "ALTER TABLE topup_orders ADD COLUMN IF NOT EXISTS claimed_name VARCHAR(100) NOT NULL DEFAULT ''",
  // NULL = the buyer was asked for a note and has not answered yet (topup-flow.js takeNote).
  "ALTER TABLE topup_orders ADD COLUMN IF NOT EXISTS buyer_note VARCHAR(300) NULL DEFAULT ''",
  `INSERT IGNORE INTO topup_services (code, name, unit, account_label, price_per_1000, min_qty, max_qty, step, packages)
   VALUES ('WEPLAY', 'Xu WePlay', 'xu', 'ID WePlay', 22000, 1000, 1000000, 100, '[1000,2000,5000,10000,20000,50000,100000]')`,
  `CREATE TABLE IF NOT EXISTS rent_packages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    days INT NOT NULL,
    price BIGINT NOT NULL
  )`,
  // expires_at: -1 = never expires, 0 = no time left.
  `CREATE TABLE IF NOT EXISTS rent_bots (
    owner_id VARCHAR(32) PRIMARY KEY,
    owner_name VARCHAR(100) NOT NULL DEFAULT '',
    bot_uid VARCHAR(32) NOT NULL DEFAULT '',
    bot_name VARCHAR(100) NOT NULL DEFAULT '',
    imei VARCHAR(256) NOT NULL,
    cookie TEXT NOT NULL,
    user_agent VARCHAR(1024) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    expires_at BIGINT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  // Virtual game economy: completely isolated from real money wallets.
  `CREATE TABLE IF NOT EXISTS game_players (
    uid VARCHAR(32) PRIMARY KEY,
    name VARCHAR(100) NOT NULL DEFAULT '',
    coins BIGINT NOT NULL DEFAULT 0,
    bank BIGINT NOT NULL DEFAULT 0,
    xp BIGINT NOT NULL DEFAULT 0,
    level INT NOT NULL DEFAULT 1,
    wins INT NOT NULL DEFAULT 0,
    losses INT NOT NULL DEFAULT 0,
    daily_at BIGINT NOT NULL DEFAULT 0,
    farm_json MEDIUMTEXT NULL,
    fish_json MEDIUMTEXT NULL,
    warrior_json MEDIUMTEXT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS game_giftcodes (
    code VARCHAR(32) PRIMARY KEY,
    reward BIGINT NOT NULL,
    max_uses INT NOT NULL DEFAULT 100,
    used_count INT NOT NULL DEFAULT 0,
    expires_at BIGINT NOT NULL DEFAULT 0,
    created_by VARCHAR(32) NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS game_giftcode_claims (
    code VARCHAR(32) NOT NULL,
    uid VARCHAR(32) NOT NULL,
    claimed_at BIGINT NOT NULL,
    PRIMARY KEY (code, uid)
  )`,
  `CREATE TABLE IF NOT EXISTS chat_stats (
    thread_id VARCHAR(32) NOT NULL,
    uid VARCHAR(32) NOT NULL,
    name VARCHAR(100) NOT NULL DEFAULT '',
    msg_count BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (thread_id, uid),
    INDEX (thread_id, msg_count)
  )`,
  // Audit log of incoming SePay webhooks and API syncs for debugging and web monitoring.
  `CREATE TABLE IF NOT EXISTS sepay_webhooks (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    tx_id VARCHAR(120) NOT NULL DEFAULT '',
    account_name VARCHAR(64) NOT NULL DEFAULT '',
    gateway VARCHAR(64) NOT NULL DEFAULT '',
    account_number VARCHAR(40) NOT NULL DEFAULT '',
    sub_account VARCHAR(40) NOT NULL DEFAULT '',
    transfer_type VARCHAR(16) NOT NULL DEFAULT '',
    amount BIGINT NOT NULL DEFAULT 0,
    content VARCHAR(500) NOT NULL DEFAULT '',
    reference_code VARCHAR(120) NOT NULL DEFAULT '',
    status VARCHAR(40) NOT NULL,
    uid VARCHAR(32) NOT NULL DEFAULT '',
    note VARCHAR(300) NOT NULL DEFAULT '',
    raw_json MEDIUMTEXT NULL,
    created_at BIGINT NOT NULL,
    INDEX (created_at),
    INDEX (status, created_at)
  )`,
];

const SCHEMA_VERSION = "2026-12-01-v1";

function buildDbHandle(targetPool) {
  return {
    query: (...args) => withDbRetry(() => targetPool.query(...args)),
    execute: (...args) => withDbRetry(() => targetPool.execute(...args)),
    getConnection: (...args) => withDbRetry(() => targetPool.getConnection(...args)),
    end: (...args) => targetPool.end(...args),
  };
}

/** Creates the database and tables on first run, then keeps one shared pool (fast-path on restarts). */
export async function initDatabase() {
  const fileDb = readConfig().database || {};
  const config = {
    host: process.env.DB_HOST || fileDb.host || "localhost",
    port: Number(process.env.DB_PORT || fileDb.port || 3306),
    user: process.env.DB_USER || fileDb.user || "root",
    password: process.env.DB_PASSWORD ?? fileDb.password ?? "",
    database: process.env.DB_NAME || fileDb.database || "zalobotsell",
  };
  activeConfig = config;
  const access = { host: config.host, port: config.port, user: config.user, password: config.password };
  const dbNameSql = config.database.replace(/`/g, "");
  const retries = Math.max(1, Number(process.env.DB_CONNECT_RETRIES || 5));

  pool = mysql.createPool({
    ...access,
    database: config.database,
    charset: "utf8mb4",
    connectionLimit: 5,
    supportBigNumbers: true,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
  });
  dbHandle = buildDbHandle(pool);

  let needsSchema = false;
  let needsDb = false;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const [rows] = await pool.query("SELECT v FROM settings WHERE k = ?", ["_schema_v"]);
      const current = rows?.[0]?.v ? JSON.parse(rows[0].v) : null;
      if (current === SCHEMA_VERSION) return dbHandle;
      needsSchema = true;
      break;
    } catch (err) {
      if (err.code === "ER_BAD_DB_ERROR") {
        needsDb = true;
        needsSchema = true;
        break;
      }
      if (err.code === "ER_NO_SUCH_TABLE") {
        needsSchema = true;
        break;
      }
      if (err.code === "ECONNREFUSED") triggerLocalMariaDbRecovery();
      if (attempt >= retries) {
        await pool.end().catch(() => {});
        pool = undefined;
        dbHandle = undefined;
        throw err;
      }
      console.warn(`[DB] Kết nối lần ${attempt}/${retries} thất bại (${err.code || err.message}), thử lại sau 2 giây...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  if (needsDb) {
    const setup = await mysql.createConnection(access);
    try {
      await setup.query(`CREATE DATABASE IF NOT EXISTS \`${dbNameSql}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    } finally {
      await setup.end().catch(() => {});
    }
  }
  if (needsSchema) {
    for (const sql of SCHEMA) await pool.query(sql);
    await setSetting("_schema_v", SCHEMA_VERSION);
  }
  return dbHandle;
}

export function db() {
  if (!dbHandle) throw new Error("Database chưa khởi tạo.");
  return dbHandle;
}

/** Runs fn(conn) in one transaction; rolls back if it throws. */
export async function transaction(fn) {
  const conn = await db().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

export async function getSetting(key, fallback = null) {
  const [rows] = await db().query("SELECT v FROM settings WHERE k = ?", [key]);
  return rows.length ? JSON.parse(rows[0].v) : fallback;
}

export async function setSetting(key, value) {
  await db().query("INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [key, JSON.stringify(value)]);
}
