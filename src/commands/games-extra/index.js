// Aggregator for the VIP Extra Game Pack
import { COMMANDS as CASINO_VIP_COMMANDS, handleActiveCasinoVip } from "./casino-vip.js";
import { COMMANDS as VIP_SYSTEM_COMMANDS } from "./vip-systems.js";
import { COMMANDS as PVP_ARENA_COMMANDS, handleActivePvpArena } from "./pvp-arena.js";
import { COMMANDS as WORD_QUIZ_COMMANDS, handleActiveWordQuizVip } from "./word-quiz-vip.js";
import { COMMANDS as RPG_EMPIRE_COMMANDS } from "./rpg-empire.js";

export const EXTRA_GAME_COMMANDS = {
  ...CASINO_VIP_COMMANDS,
  ...VIP_SYSTEM_COMMANDS,
  ...PVP_ARENA_COMMANDS,
  ...WORD_QUIZ_COMMANDS,
  ...RPG_EMPIRE_COMMANDS,
};

export async function handleActiveExtraGames(ctx, raw) {
  if (await handleActiveCasinoVip(ctx, raw)) return true;
  if (await handleActivePvpArena(ctx, raw)) return true;
  if (await handleActiveWordQuizVip(ctx, raw)) return true;
  return false;
}
