import { z } from "zod";
import { GAME_CONSTANTS } from "./constants";

export const teamIdSchema = z.enum(["left", "right"]);
export const seatSchema = z.enum(["spectator", "left", "right", "host"]);

export const profileUpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Введите имя")
    .max(GAME_CONSTANTS.MAX_PLAYER_NAME_LEN, `Максимум ${GAME_CONSTANTS.MAX_PLAYER_NAME_LEN} символов`),
  avatarDataUrl: z
    .string()
    .max(400_000, "Аватарка слишком большая")
    .refine(
      (val) =>
        val === "" ||
        /^data:image\/(webp|png|jpeg|jpg|gif);base64,[A-Za-z0-9+/=]+$/.test(val),
      "Некорректный формат аватарки"
    )
    .nullable()
    .optional(),
});

export const packManifestSchema = z.object({
  version: z.literal(1),
  name: z.string().trim().min(1).max(GAME_CONSTANTS.MAX_PACK_NAME_LEN),
  createdAt: z.string().optional().default(() => new Date().toISOString()),
  themes: z
    .array(
      z.object({
        id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
        title: z.string().trim().min(1).max(GAME_CONSTANTS.MAX_THEME_NAME_LEN),
        instruction: z.string().trim().min(1).max(GAME_CONSTANTS.MAX_INSTRUCTION_LEN),
        questions: z
          .array(
            z.object({
              id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
              answer: z.string().trim().min(1).max(GAME_CONSTANTS.MAX_ANSWER_LEN),
              imagePath: z.string().regex(/^images\/[a-zA-Z0-9._-]{1,100}$/),
            })
          )
          .min(1),
      })
    )
    .min(1),
});

export const joinRoomSchema = z.object({
  password: z.string().max(128).optional().default(""),
  asRole: z.enum(["player", "host"]),
});

export const proxyImageSchema = z.object({
  url: z.string().url("Некорректная ссылка").max(2048),
});

export const clientWSMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ping"), t: z.number() }),
  z.object({ type: z.literal("leave_room") }),
  z.object({ type: z.literal("switch_seat"), seat: z.enum(["spectator", "left", "right"]) }),
  z.object({ type: z.literal("admin_move_player"), targetUserId: z.string().min(1), seat: seatSchema }),
  z.object({ type: z.literal("admin_kick"), targetUserId: z.string().min(1) }),
  z.object({ type: z.literal("admin_ban"), targetUserId: z.string().min(1) }),
  z.object({ type: z.literal("host_start_game") }),
  z.object({ type: z.literal("host_set_turn"), team: teamIdSchema }),
  z.object({ type: z.literal("select_theme"), themeId: z.string().min(1) }),
  z.object({ type: z.literal("select_candidate"), team: teamIdSchema, userId: z.string().min(1) }),
  z.object({ type: z.literal("ban_theme") }),
  z.object({ type: z.literal("host_next_to_ready") }),
  z.object({ type: z.literal("player_ready") }),
  z.object({ type: z.literal("pass") }),
  z.object({ type: z.literal("host_correct") }),
  z.object({ type: z.literal("host_toggle_pause") }),
  z.object({
    type: z.literal("host_set_timer"),
    team: teamIdSchema,
    seconds: z.number().min(GAME_CONSTANTS.MIN_TIMER_SECONDS).max(GAME_CONSTANTS.MAX_TIMER_SECONDS),
  }),
  z.object({ type: z.literal("host_continue_after_round") }),
  z.object({ type: z.literal("host_restart_game") }),
]);

export type ClientWSMessage = z.infer<typeof clientWSMessageSchema>;
