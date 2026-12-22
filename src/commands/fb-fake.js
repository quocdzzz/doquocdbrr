import {
  deleteUserClone,
  fetchTargetProfileDetails,
  getActiveUserClone,
  getUserFakeTarget,
  listUserCloneCookies,
  parseCookieInput,
  saveUserCloneCookie,
  saveUserFakeTarget,
  setActiveUserClone,
  updateCloneProfileWithCookie,
} from "../services/fb-fake.js";

function splitLines(text) {
  return String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * !themcookie <u_user=...; xs=... | UID|PASS|2FA|Cookie | list | chon <uid> | xoa <uid|all>>
 */
export async function addCookieCommand(ctx) {
  const p = ctx.prefix;
  const rest = String(ctx.rest || "").trim();
  const sub = (ctx.args[0] || "").toLowerCase();

  if (!rest) {
    return ctx.ok(
      [
        "🍪 HƯỚNG DẪN LƯU TÀI KHOẢN / COOKIE CLONE:",
        `• ${p}themcookie c_user=1000...; xs=...`,
        `• ${p}themcookie UID|PASS|2FA (tự đăng nhập lấy cookie)`,
        `• ${p}themcookie UID|PASS|2FA|Cookie (hỗ trợ nhiều dòng)`,
        `• ${p}themcookie list — Xem danh sách clone đã lưu`,
        `• ${p}themcookie chon <UID> — Chọn clone cần cập nhật`,
        `• ${p}themcookie xoa <UID|all> — Xóa clone`,
      ].join("\n"),
    );
  }

  if (sub === "list") {
    const clones = listUserCloneCookies(ctx.uid);
    const target = getUserFakeTarget(ctx.uid);
    if (!clones.length) {
      return ctx.fail(`Bạn chưa lưu cookie clone nào. Dùng ${p}themcookie <cookie> để thêm.`);
    }
    const lines = clones.map(
      (c, i) =>
        `${i + 1}. ${c.isActive ? "🟢 [ĐANG CHỌN]" : "⚪"} ${c.uid}${c.twoFa ? " (2FA)" : ""}`,
    );
    if (target) {
      lines.push("", `🎭 UID đích đang lưu: ${target.uid} (${target.name || "N/A"})`);
    }
    return ctx.ok(`🍪 DANH SÁCH COOKIE CLONE (${clones.length}):\n${lines.join("\n")}`);
  }

  if (sub === "chon" || sub === "select") {
    const uid = ctx.args[1];
    if (!uid) return ctx.fail(`Dùng: ${p}themcookie chon <UID>`);
    const chosen = setActiveUserClone(ctx.uid, uid);
    if (!chosen) return ctx.fail(`Không tìm thấy clone UID ${uid}.`);
    return ctx.ok(`✅ Đã chọn clone ${chosen.uid} làm tài khoản cập nhật.`);
  }

  if (sub === "xoa" || sub === "del") {
    const uidOrAll = ctx.args[1];
    if (!uidOrAll) return ctx.fail(`Dùng: ${p}themcookie xoa <UID|all>`);
    const deleted = deleteUserClone(ctx.uid, uidOrAll);
    if (!deleted) return ctx.fail("Không tìm thấy cookie cần xóa.");
    return ctx.ok(`🗑 Đã xóa ${deleted} cookie clone.`);
  }

  const lines = splitLines(rest);
  const saved = [];
  let failed = 0;

  for (const line of lines.slice(0, 20)) {
    const parsed = parseCookieInput(line);
    if (!parsed) {
      failed += 1;
      continue;
    }
    saved.push(saveUserCloneCookie(ctx.uid, parsed));
  }

  if (!saved.length) {
    return ctx.fail(
      `Không đúng định dạng!\nHỗ trợ:\n• c_user=1000...; xs=...\n• UID|PASS|2FA\n• UID|PASS|2FA|Cookie`,
    );
  }

  const summary = saved.map((c) => {
    const tags = [];
    if (c.cookie) tags.push("COOKIE");
    if (c.password) tags.push("PASS");
    if (c.twoFa) tags.push("2FA");
    if (c.isActive) tags.push("ĐANG CHỌN");
    return `🍪 ${c.uid}${tags.length ? ` [${tags.join(" | ")}]` : ""}`;
  });

  if (failed > 0) summary.push(`⚠️ Bỏ qua ${failed} dòng sai định dạng.`);
  summary.push("", `👉 Tiếp theo: ${p}themuid <UID hoặc Link FB> rồi ${p}capnhatfake`);

  return ctx.ok(`✅ ĐÃ LƯU ${saved.length} COOKIE CLONE:\n${summary.join("\n")}`);
}

/**
 * !themuid <UID hoặc Link Facebook cần fake>
 */
export async function addFakeUidCommand(ctx) {
  const p = ctx.prefix;
  const rawTarget = String(ctx.args[0] || ctx.rest || "").trim();
  if (!rawTarget) {
    return ctx.fail(`Dùng: ${p}themuid <UID hoặc Link Facebook>\nVí dụ: ${p}themuid https://www.facebook.com/zuck`);
  }

  await ctx.ok(`⏳ Đang lấy thông tin (avatar, bìa, tên, biệt danh, tiểu sử) từ ${rawTarget}...`).catch(() => {});

  const activeClone = getActiveUserClone(ctx.uid);
  const profile = await fetchTargetProfileDetails(rawTarget, {
    cookie: activeClone?.cookie || "",
  });

  if (!profile.ok) {
    return ctx.fail(`Không lấy được thông tin UID/Link đích: ${profile.error || "Lỗi không xác định"}`);
  }

  const saved = saveUserFakeTarget(ctx.uid, {
    targetInput: rawTarget,
    uid: profile.uid,
    name: profile.name,
    nickname: profile.nickname,
    bio: profile.bio,
    avatarUrl: profile.avatarUrl,
    coverUrl: profile.coverUrl,
  });

  return ctx.ok(
    [
      "🎭 ĐÃ LƯU PROFILE CẦN FAKE:",
      `• UID: ${saved.uid || "Không rõ"}`,
      `• Tên: ${saved.name || "Không lấy được"}`,
      `• Biệt danh: ${saved.nickname || "Không có"}`,
      `• Tiểu sử: ${saved.bio || "Không có"}`,
      `• Avatar: ${saved.avatarUrl ? "Đã lấy" : "Không có"}`,
      `• Ảnh bìa: ${saved.coverUrl ? "Đã lấy" : "Không có"}`,
      "",
      activeClone
        ? `🍪 Clone đang chọn: ${activeClone.uid}\n👉 Gõ ${p}capnhatfake để bắt đầu cập nhật!`
        : `⚠️ Chưa có cookie clone. Gõ ${p}themcookie <cookie> rồi chạy ${p}capnhatfake!`,
    ].join("\n"),
  );
}

/**
 * !capnhatfake - Bắt đầu cập nhật avatar, bìa, tên, biệt danh, tiểu sử lên clone đã lưu
 */
export async function updateFakeCommand(ctx) {
  const p = ctx.prefix;
  const clone = getActiveUserClone(ctx.uid);
  const target = getUserFakeTarget(ctx.uid);

  if (!clone) {
    return ctx.fail(`Bạn chưa lưu Cookie clone! Hãy dùng: ${p}themcookie <cookie>`);
  }
  if (!target) {
    return ctx.fail(`Bạn chưa thêm UID cần fake! Hãy dùng: ${p}themuid <UID hoặc Link FB>`);
  }

  await ctx.ok(`🚀 Đang cập nhật profile từ UID ${target.uid} lên clone ${clone.uid}...`).catch(() => {});

  const outcome = await updateCloneProfileWithCookie({
    cookie: clone.cookie,
    uid: clone.uid,
    password: clone.password,
    twoFa: clone.twoFa,
    targetProfile: target,
  });

  if (outcome.refreshedCreds?.cookie) {
    saveUserCloneCookie(ctx.uid, {
      uid: outcome.refreshedCreds.uid || clone.uid,
      cookie: outcome.refreshedCreds.cookie,
      token: outcome.refreshedCreds.token || clone.token || "",
      password: clone.password,
      twoFa: clone.twoFa,
    });
  }

  if (!outcome.ok) {
    return ctx.fail(`❌ Cập nhật thất bại (${clone.uid}): ${outcome.sessionError}`);
  }

  const icon = (st) => (st === "ok" ? "✅" : st === "skip" ? "⏭" : "❌");
  const r = outcome.results;

  return ctx.ok(
    [
      `🏁 KẾT QUẢ CẬP NHẬT PROFILE`,
      `🍪 Clone: ${clone.uid} | 🎭 Nguồn: ${target.uid}`,
      "",
      `${icon(r.avatar?.status)} Avatar: ${r.avatar?.message || ""}`,
      `${icon(r.cover?.status)} Ảnh bìa: ${r.cover?.message || ""}`,
      `${icon(r.name?.status)} Tên: ${r.name?.message || ""}`,
      `${icon(r.nickname?.status)} Biệt danh: ${r.nickname?.message || ""}`,
      `${icon(r.bio?.status)} Tiểu sử: ${r.bio?.message || ""}`,
    ].join("\n"),
  );
}
