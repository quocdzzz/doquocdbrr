import path from "node:path";
import sharp from "sharp";
import { sendMessageImageNotQuote } from "../chat-style/chat-style.js";
import { deleteFile } from "../utils/util.js";
import { tempDir } from "../utils/io-json.js";
import { randomIDTemp } from "../utils/format-util.js";
import { formatMoney } from "../utils/money.js";

// "qr_only": just the QR code, without the account number and name printed on the image.
export function vietQrUrl(bank, amount, content) {
  return `https://img.vietqr.io/image/${encodeURIComponent(bank.bankCode)}-${bank.accountNumber}-qr_only.png?` +
    new URLSearchParams({ ...(amount ? { amount: String(amount) } : {}), addInfo: content });
}

export function transferLines(bank, amount, content) {
  return [
    `Ngân hàng: ${bank.bankCode}`,
    `Số TK: ${bank.accountNumber}`,
    `Chủ TK: ${bank.accountName}`,
    amount ? `Số tiền: ${formatMoney(amount)}` : "Số tiền: tuỳ bạn",
    `Nội dung CK: ${content}`,
  ];
}

/**
 * Replies with a VietQR image under just the title and footer: the QR carries the account, amount and
 * transfer content. Only if the QR cannot be made are the bank details written out instead.
 */
export async function sendTransferQr(ctx, bank, { amount, content, title, footer }) {
  const caption = [title, footer].filter(Boolean).join("\n\n");
  const textOnly = [title, ...transferLines(bank, amount, content), "", footer].filter((line) => line !== undefined).join("\n");
  let imagePath;
  try {
    // img.vietqr.io answers with SVG even for ".png", which Zalo cannot show: convert it.
    const res = await fetch(vietQrUrl(bank, amount, content), { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`VietQR HTTP ${res.status}`);
    imagePath = path.join(tempDir, `qr_${randomIDTemp()}.png`);
    await sharp(Buffer.from(await res.arrayBuffer()), { density: 150 }).resize({ width: 900, withoutEnlargement: true }).flatten({ background: "#ffffff" })
      // White margin: banking apps read a QR more reliably with a quiet zone around it.
      .extend({ top: 60, bottom: 60, left: 60, right: 60, background: "#ffffff" }).png().toFile(imagePath);
    await sendMessageImageNotQuote(ctx.api, { message: caption }, ctx.message.threadId, imagePath, 0, true, false, ctx.message.type);
  } catch (error) {
    console.error("[QR] Không tạo được QR:", error.message);
    await ctx.ok(textOnly);
  } finally {
    await deleteFile(imagePath);
  }
}
