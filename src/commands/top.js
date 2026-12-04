import { topDepositors } from "../database/wallet.js";
import { formatMoney } from "../utils/money.js";

/** Start of the current day/week/month in Vietnam time, as epoch ms. */
export function periodStart(period, now = Date.now()) {
  const vn = new Date(now + 7 * 3_600_000);
  const y = vn.getUTCFullYear(), m = vn.getUTCMonth(), d = vn.getUTCDate();
  const toUtc = (date) => date - 7 * 3_600_000;
  if (period === "ngay") return toUtc(Date.UTC(y, m, d));
  if (period === "tuan") return toUtc(Date.UTC(y, m, d - ((vn.getUTCDay() + 6) % 7))); // Monday
  if (period === "thang") return toUtc(Date.UTC(y, m, 1));
  return 0;
}

const TITLES = { ngay: "HÔM NAY", tuan: "TUẦN NÀY", thang: "THÁNG NÀY", all: "MỌI THỜI ĐIỂM" };

/** !topnap [ngay|tuan|thang|all]: who deposited the most. Defaults to this month. */
export async function topDepositCommand(ctx) {
  const arg = (ctx.args[0] || "thang").toLowerCase();
  const period = TITLES[arg] ? arg : "thang";
  const rows = await topDepositors(periodStart(period), 10);
  if (!rows.length) return ctx.ok(`TOP NẠP ${TITLES[period]}\nChưa có ai nạp tiền.`);
  const lines = rows.map((r, i) => {
    const name = r.name || `Người dùng ...${String(r.uid).slice(-4)}`;
    return `${i + 1}. ${name}${r.uid === ctx.uid ? " (bạn)" : ""} - ${formatMoney(r.total)}`;
  });
  return ctx.ok(`TOP NẠP ${TITLES[period]}\n\n${lines.join("\n")}\n\n${ctx.prefix}topnap ngay | tuan | thang | all`);
}
