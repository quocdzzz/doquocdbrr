import { db, getSetting, setSetting } from "./db.js";

let cache = null;

async function load() {
  const [rows] = await db().query("SELECT uid, name, added_by, created_at FROM admins ORDER BY created_at");
  cache = rows;
  return rows;
}

export async function listAdmins() {
  return cache ?? load();
}

export async function isAdmin(uid) {
  return (await listAdmins()).some((admin) => admin.uid === String(uid));
}

export async function addAdmin(uid, name, addedBy) {
  await db().query(
    "INSERT INTO admins (uid, name, added_by, created_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)",
    [String(uid), String(name).slice(0, 100), String(addedBy), Date.now()],
  );
  await load();
}

/** A {uid, name} list kept in one setting, cached: list / has / set(uid, name, on). */
function uidList(key) {
  let items = null;
  const list = async () => (items ??= await getSetting(key, []));
  const has = async (uid) => (await list()).some((l) => l.uid === String(uid));
  // Adds (on) or removes; returns false when removing someone who was not in the list.
  const set = async (uid, name, on) => {
    const before = await list();
    const rest = before.filter((l) => l.uid !== String(uid));
    if (!on && rest.length === before.length) return false;
    items = on ? [...rest, { uid: String(uid), name: String(name || "").slice(0, 100) }] : rest;
    await setSetting(key, items);
    return true;
  };
  return { list, has, set };
}

// Extra leaders (same rights as the config ownerId, and get the order notices): "!admin leader @tag".
export const { list: listLeaders, has: isLeader, set: setLeader } = uidList("leaders");
// High admins: every command like a leader, but no leader notices and cannot manage leaders: "!admin cao @tag".
export const { list: listHighAdmins, has: isHighAdmin, set: setHighAdmin } = uidList("highAdmins");

export async function removeAdmin(uid) {
  const [result] = await db().query("DELETE FROM admins WHERE uid = ?", [String(uid)]);
  await load();
  return result.affectedRows > 0;
}
