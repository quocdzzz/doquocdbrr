import { handleManagerBot } from "../manager-bot/index.js";

export async function mybotCommand(ctx) {
  await handleManagerBot(ctx.api, ctx.message, ctx.aliasCommand || "mybot", ctx.isAdmin);
}
