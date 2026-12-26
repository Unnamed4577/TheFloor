import {
  GAME_CONSTANTS,
  type ActiveDuelDTO,
  type ClientWSMessage,
  type GamePhase,
  type RoomDetailDTO,
  type RoomListItemDTO,
  type RoomMemberDTO,
  type RoomSeat,
  type RoomStateDTO,
  type RoundResultDTO,
  type ServerWSMessage,
  type TeamId,
} from "@thefloor/shared";
import type { ServerWebSocket } from "bun";
import type { LoadedPack, LoadedTheme } from "./packLoader";
import { deleteRoomDir } from "./storage";
import { generateId } from "./security";
import { recordGameResult } from "./db";

export interface WSClientData {
  roomId: string;
  userId: string;
  ipHash: string;
}

interface RoomMember {
  userId: string;
  name: string;
  avatarUrl: string | null;
  seat: RoomSeat;
  isAdmin: boolean;
  connected: boolean;
  isReady: boolean;
  lastPlayedThemeId: string | null;
  ipHash: string;
  ws: ServerWebSocket<WSClientData> | null;
}

interface ActiveDuelInternal {
  themeId: string;
  selectedByTeam: TeamId;
  leftCandidateId: string | null;
  rightCandidateId: string | null;
  leftReady: boolean;
  rightReady: boolean;
  activeTurn: TeamId;
  leftTimeMs: number;
  rightTimeMs: number;
  isPaused: boolean;
  passUntilMs: number | null;
  currentQuestionIndex: number;
  questionOrder: string[]; // question IDs
  lastTickMs: number;
}

interface Room {
  id: string;
  name: string;
  passwordHash: string | null;
  pack: LoadedPack;
  phase: GamePhase;
  scores: { left: number; right: number };
  teamNames: { left: string; right: string };
  bansUsed: { left: boolean; right: boolean };
  turnTeam: TeamId | null;
  themeStatus: Map<string, { status: "available" | "active" | "played" | "banned"; winnerTeam: TeamId | null }>;
  members: Map<string, RoomMember>;
  authorizedUsers: Set<string>;
  bannedUserIds: Set<string>;
  bannedIpHashes: Set<string>;
  duel: ActiveDuelInternal | null;
  lastRoundResult: RoundResultDTO | null;
  createdAt: number;
  lastActivityAt: number;
  /** Used to avoid double-recording game results */
  statsRecorded: boolean;
}

const ROOM_EMPTY_TTL_MS = 1000 * 60 * 15; // 15 min empty room cleanup
const ROOM_IDLE_TTL_MS = 1000 * 60 * 60 * 4; // 4h max idle room

export class RoomManager {
  private rooms = new Map<string, Room>();
  private tickInterval: ReturnType<typeof setInterval>;
  private cleanupInterval: ReturnType<typeof setInterval>;
  private tickCounter = 0;

  constructor() {
    // 100ms authoritative timer tick
    this.tickInterval = setInterval(() => this.onTick(), 100);
    // Cleanup idle/empty rooms every 60s
    this.cleanupInterval = setInterval(() => this.cleanupRooms(), 60_000);
  }

  destroy(): void {
    clearInterval(this.tickInterval);
    clearInterval(this.cleanupInterval);
    for (const roomId of this.rooms.keys()) {
      deleteRoomDir(roomId);
    }
    this.rooms.clear();
  }

  listRooms(): RoomListItemDTO[] {
    const out: RoomListItemDTO[] = [];
    for (const room of this.rooms.values()) {
      const connectedMembers = Array.from(room.members.values()).filter((m) => m.connected);
      const hasHost = connectedMembers.some((m) => m.seat === "host");
      out.push({
        id: room.id,
        name: room.name,
        hasPassword: room.passwordHash !== null,
        packName: room.pack.name,
        phase: room.phase,
        memberCount: connectedMembers.length,
        hasHost,
        createdAt: room.createdAt,
      });
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  getRoomDetail(roomId: string, userId: string, ipHash: string): RoomDetailDTO | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const base = this.listRooms().find((r) => r.id === roomId)!;
    const connectedMembers = Array.from(room.members.values()).filter((m) => m.connected);
    return {
      ...base,
      themeCount: room.pack.themes.length,
      banned: room.bannedUserIds.has(userId) || room.bannedIpHashes.has(ipHash),
      members: connectedMembers.map((m) => ({
        userId: m.userId,
        name: m.name,
        avatarUrl: m.avatarUrl,
        seat: m.seat,
        isAdmin: m.isAdmin,
      })),
    };
  }

  getRoom(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  generateRoomId(): string {
    return `r_${generateId(6)}`;
  }

  async createRoom(params: {
    roomId: string;
    name: string;
    password: string;
    pack: LoadedPack;
    creator: { userId: string; name: string; avatarUrl: string | null; ipHash: string };
    creatorRole: "host" | "player";
  }): Promise<Room> {
    const passwordHash = params.password
      ? await Bun.password.hash(params.password, { algorithm: "argon2id" })
      : null;

    const themeStatus = new Map<
      string,
      { status: "available" | "active" | "played" | "banned"; winnerTeam: TeamId | null }
    >();
    for (const t of params.pack.themes) {
      themeStatus.set(t.id, { status: "available", winnerTeam: null });
    }

    const now = Date.now();
    const room: Room = {
      id: params.roomId,
      name: params.name,
      passwordHash,
      pack: params.pack,
      phase: "lobby",
      scores: { left: 0, right: 0 },
      teamNames: { left: "Команда A", right: "Команда B" },
      bansUsed: { left: false, right: false },
      turnTeam: null,
      themeStatus,
      members: new Map(),
      authorizedUsers: new Set([params.creator.userId]),
      bannedUserIds: new Set(),
      bannedIpHashes: new Set(),
      duel: null,
      lastRoundResult: null,
      createdAt: now,
      lastActivityAt: now,
      statsRecorded: false,
    };

    const initialSeat: RoomSeat = params.creatorRole === "host" ? "host" : "spectator";
    room.members.set(params.creator.userId, {
      userId: params.creator.userId,
      name: params.creator.name,
      avatarUrl: params.creator.avatarUrl,
      seat: initialSeat,
      isAdmin: true,
      connected: false,
      isReady: false,
      lastPlayedThemeId: null,
      ipHash: params.creator.ipHash,
      ws: null,
    });

    this.rooms.set(room.id, room);
    return room;
  }

  async authorizeJoin(params: {
    roomId: string;
    userId: string;
    name: string;
    avatarUrl: string | null;
    ipHash: string;
    password: string;
    asRole: "host" | "player";
  }): Promise<{ ok: true; seat: RoomSeat } | { ok: false; code: string; message: string; status: number }> {
    const room = this.rooms.get(params.roomId);
    if (!room) {
      return { ok: false, code: "NOT_FOUND", message: "Комната не найдена", status: 404 };
    }
    if (room.bannedUserIds.has(params.userId) || room.bannedIpHashes.has(params.ipHash)) {
      return { ok: false, code: "BANNED", message: "Вы забанены в этой комнате", status: 403 };
    }

    const existing = room.members.get(params.userId);
    const alreadyAuthorized = room.authorizedUsers.has(params.userId);

    if (room.passwordHash && !alreadyAuthorized) {
      const valid = await Bun.password.verify(params.password || "", room.passwordHash);
      if (!valid) {
        return { ok: false, code: "WRONG_PASSWORD", message: "Неверный пароль комнаты", status: 401 };
      }
    }

    if (params.asRole === "host") {
      // Check if another user is already host
      for (const m of room.members.values()) {
        if (m.seat === "host" && m.userId !== params.userId) {
          return { ok: false, code: "HOST_TAKEN", message: "Место ведущего уже занято", status: 409 };
        }
      }
    }

    room.authorizedUsers.add(params.userId);
    room.lastActivityAt = Date.now();

    if (existing) {
      existing.name = params.name;
      existing.avatarUrl = params.avatarUrl;
      existing.ipHash = params.ipHash;
      if (params.asRole === "host") {
        existing.seat = "host";
      } else if (existing.seat === "host") {
        existing.seat = "spectator";
      }
      return { ok: true, seat: existing.seat };
    }

    // By default, new players always enter as spectators
    const seat: RoomSeat = params.asRole === "host" ? "host" : "spectator";
    room.members.set(params.userId, {
      userId: params.userId,
      name: params.name,
      avatarUrl: params.avatarUrl,
      seat,
      isAdmin: false,
      connected: false,
      isReady: false,
      lastPlayedThemeId: null,
      ipHash: params.ipHash,
      ws: null,
    });

    this.broadcastState(room);
    return { ok: true, seat };
  }

  canAccessImage(roomId: string, themeId: string, userId: string): boolean {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    if (!room.authorizedUsers.has(userId)) return false;
    if (room.bannedUserIds.has(userId)) return false;
    // Lazy loading enforcement: ONLY the active theme's images can be fetched!
    if (!room.duel || room.duel.themeId !== themeId) return false;
    return true;
  }

  getQuestionFileName(roomId: string, themeId: string, fileName: string): boolean {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    const theme = room.pack.themes.find((t) => t.id === themeId);
    if (!theme) return false;
    return theme.questions.some((q) => q.fileName === fileName);
  }

  attachWS(ws: ServerWebSocket<WSClientData>): void {
    const { roomId, userId, ipHash } = ws.data;
    const room = this.rooms.get(roomId);
    if (!room) {
      this.sendToWS(ws, { type: "error", code: "NOT_FOUND", message: "Комната не найдена" });
      ws.close(1008, "Room not found");
      return;
    }
    if (room.bannedUserIds.has(userId) || room.bannedIpHashes.has(ipHash)) {
      this.sendToWS(ws, { type: "banned", reason: "Вы забанены в этой комнате" });
      ws.close(1008, "Banned");
      return;
    }
    const member = room.members.get(userId);
    if (!member || !room.authorizedUsers.has(userId)) {
      this.sendToWS(ws, { type: "error", code: "UNAUTHORIZED", message: "Сначала войдите в комнату" });
      ws.close(1008, "Unauthorized");
      return;
    }

    if (member.ws && member.ws !== ws) {
      try {
        member.ws.close(1000, "Replaced by new tab");
      } catch {
        // ignore
      }
    }
    member.ws = ws;
    member.connected = true;
    room.lastActivityAt = Date.now();
    this.broadcastState(room);
  }

  private removeMemberFromRoom(room: Room, userId: string, closeSocket = false): void {
    const member = room.members.get(userId);
    if (!member) return;
    if (closeSocket && member.ws) {
      try {
        member.ws.close(1000, "Left room");
      } catch {
        // ignore
      }
    }
    this.clearCandidateIfRemoved(room, userId);
    const wasAdmin = member.isAdmin;
    room.members.delete(userId);

    // If no members remain, destroy the room and clean up temp disk images immediately
    if (room.members.size === 0) {
      this.rooms.delete(room.id);
      deleteRoomDir(room.id);
      return;
    }

    // Transfer admin to the first connected remaining member if admin left
    if (wasAdmin) {
      const nextAdmin =
        Array.from(room.members.values()).find((m) => m.connected) ??
        Array.from(room.members.values())[0];
      if (nextAdmin) {
        nextAdmin.isAdmin = true;
      }
    }

    this.broadcastState(room);
  }

  detachWS(ws: ServerWebSocket<WSClientData>): void {
    const { roomId, userId } = ws.data;
    const room = this.rooms.get(roomId);
    if (!room) return;
    const member = room.members.get(userId);
    if (member && member.ws === ws) {
      member.ws = null;
      member.connected = false;
      room.lastActivityAt = Date.now();
      this.broadcastState(room);

      // Grace period for page reload (F5). If still disconnected after 10s, remove member.
      // If the room becomes empty, it is deleted along with its temp image folder.
      setTimeout(() => {
        const curRoom = this.rooms.get(roomId);
        if (!curRoom) return;
        const curMember = curRoom.members.get(userId);
        if (curMember && !curMember.connected) {
          this.removeMemberFromRoom(curRoom, userId, false);
        }
      }, 10_000);
    }
  }

  handleMessage(ws: ServerWebSocket<WSClientData>, msg: ClientWSMessage): void {
    const { roomId, userId } = ws.data;
    const room = this.rooms.get(roomId);
    if (!room) return;
    const member = room.members.get(userId);
    if (!member) return;

    room.lastActivityAt = Date.now();

    if (msg.type === "ping") {
      this.sendToWS(ws, { type: "pong", t: msg.t });
      return;
    }

    const isHost = member.seat === "host";
    const isAdmin = member.isAdmin;

    switch (msg.type) {
      case "leave_room": {
        this.removeMemberFromRoom(room, userId, true);
        return;
      }

      case "switch_seat": {
        // Prevent switching during active duel if currently one of the dueling candidates
        if (
          room.duel &&
          (room.phase === "ready_check" || room.phase === "duel") &&
          (room.duel.leftCandidateId === userId || room.duel.rightCandidateId === userId)
        ) {
          this.sendError(ws, "Нельзя сменить команду во время вашей дуэли");
          return;
        }
        member.seat = msg.seat;
        if (room.duel && room.phase === "topic_prepare") {
          if (room.duel.leftCandidateId === userId && msg.seat !== "left") {
            room.duel.leftCandidateId = null;
          }
          if (room.duel.rightCandidateId === userId && msg.seat !== "right") {
            room.duel.rightCandidateId = null;
          }
        }
        this.broadcastState(room);
        return;
      }

      case "admin_move_player": {
        if (!isAdmin) return this.sendError(ws, "Только админ может перемещать игроков");
        const target = room.members.get(msg.targetUserId);
        if (!target) return;
        if (msg.seat === "host") {
          for (const m of room.members.values()) {
            if (m.seat === "host" && m.userId !== target.userId) {
              m.seat = "spectator";
            }
          }
        }
        target.seat = msg.seat;
        if (room.duel && room.phase === "topic_prepare") {
          if (room.duel.leftCandidateId === target.userId && msg.seat !== "left") {
            room.duel.leftCandidateId = null;
          }
          if (room.duel.rightCandidateId === target.userId && msg.seat !== "right") {
            room.duel.rightCandidateId = null;
          }
        }
        this.broadcastState(room);
        return;
      }

      case "admin_kick": {
        if (!isAdmin) return this.sendError(ws, "Только админ может удалять игроков");
        if (msg.targetUserId === userId) return this.sendError(ws, "Нельзя кикнуть самого себя");
        const target = room.members.get(msg.targetUserId);
        if (!target) return;
        if (target.ws) {
          this.sendToWS(target.ws, { type: "kicked", reason: "Администратор удалил вас из комнаты" });
          target.ws.close(1000, "Kicked");
        }
        this.clearCandidateIfRemoved(room, target.userId);
        room.members.delete(target.userId);
        room.authorizedUsers.delete(target.userId);
        this.broadcastToast(room, "info", `${target.name} удалён из комнаты`);
        this.broadcastState(room);
        return;
      }

      case "admin_ban": {
        if (!isAdmin) return this.sendError(ws, "Только админ может банить игроков");
        if (msg.targetUserId === userId) return this.sendError(ws, "Нельзя забанить самого себя");
        const target = room.members.get(msg.targetUserId);
        if (!target) return;
        room.bannedUserIds.add(target.userId);
        room.bannedIpHashes.add(target.ipHash);
        if (target.ws) {
          this.sendToWS(target.ws, { type: "banned", reason: "Администратор забанил вас в этой комнате" });
          target.ws.close(1008, "Banned");
        }
        this.clearCandidateIfRemoved(room, target.userId);
        room.members.delete(target.userId);
        room.authorizedUsers.delete(target.userId);
        this.broadcastToast(room, "warning", `${target.name} забанен`);
        this.broadcastState(room);
        return;
      }

      case "host_start_game": {
        if (!isHost) return this.sendError(ws, "Только ведущий может начать игру");
        if (room.phase !== "lobby") return;
        room.phase = "topic_select";
        room.turnTeam = null;
        this.broadcastToast(room, "success", "Игра началась! Выберите команду, которая ходит первой.");
        this.broadcastState(room);
        return;
      }

      case "host_set_turn": {
        if (!isHost) return this.sendError(ws, "Только ведущий может менять очередь хода");
        room.turnTeam = msg.team;
        if (room.duel && room.phase === "duel") {
          room.duel.activeTurn = msg.team;
          room.duel.passUntilMs = null;
          room.duel.lastTickMs = Date.now();
        }
        this.broadcastState(room);
        return;
      }

      case "select_theme": {
        if (room.phase !== "topic_select") return;
        if (!room.turnTeam) return this.sendError(ws, "Ведущий ещё не выбрал, какая команда ходит");
        if (member.seat !== room.turnTeam && !isHost) {
          return this.sendError(ws, "Сейчас выбирает тема противоположная команда");
        }
        const statusObj = room.themeStatus.get(msg.themeId);
        if (!statusObj || statusObj.status !== "available") {
          return this.sendError(ws, "Эта тема недоступна");
        }
        const theme = this.findTheme(room, msg.themeId);
        if (!theme) return;

        statusObj.status = "active";
        room.duel = {
          themeId: theme.id,
          selectedByTeam: room.turnTeam,
          leftCandidateId: null,
          rightCandidateId: null,
          leftReady: false,
          rightReady: false,
          activeTurn: room.turnTeam,
          leftTimeMs: GAME_CONSTANTS.INITIAL_TIMER_SECONDS * 1000,
          rightTimeMs: GAME_CONSTANTS.INITIAL_TIMER_SECONDS * 1000,
          isPaused: true,
          passUntilMs: null,
          currentQuestionIndex: 0,
          questionOrder: theme.questions.map((q) => q.id),
          lastTickMs: Date.now(),
        };
        room.phase = "topic_prepare";
        this.broadcastToast(room, "info", `Выбрана тема: «${theme.title}». Выберите игроков!`);
        this.broadcastState(room);
        return;
      }

      case "select_candidate": {
        if (room.phase !== "topic_prepare" || !room.duel) return;
        if (member.seat !== msg.team && !isHost) {
          return this.sendError(ws, "Вы можете выбирать игрока только из своей команды");
        }
        const candidate = room.members.get(msg.userId);
        if (!candidate || candidate.seat !== msg.team) {
          return this.sendError(ws, "Игрок должен быть в этой команде");
        }
        const lastPlayed = this.getLastPlayedThemeId(room);
        // Rule: cannot pick a player who already answered in the previous theme
        if (lastPlayed && candidate.lastPlayedThemeId === lastPlayed) {
          // Allow override only if team has literally only 1 player
          const teamMembers = Array.from(room.members.values()).filter((m) => m.seat === msg.team);
          if (teamMembers.length > 1) {
            return this.sendError(ws, "Этот игрок отвечал в прошлой теме — выберите другого");
          }
        }
        if (msg.team === "left") room.duel.leftCandidateId = candidate.userId;
        else room.duel.rightCandidateId = candidate.userId;
        this.broadcastState(room);
        return;
      }

      case "ban_theme": {
        if (room.phase !== "topic_prepare" || !room.duel) return;
        const opposingTeam: TeamId = room.duel.selectedByTeam === "left" ? "right" : "left";
        if (member.seat !== opposingTeam) {
          return this.sendError(ws, "Забанить тему может только противоположная команда");
        }
        if (room.bansUsed[opposingTeam]) {
          return this.sendError(ws, "Ваша команда уже использовала свой бан за игру");
        }
        const themeId = room.duel.themeId;
        const statusObj = room.themeStatus.get(themeId);
        if (statusObj) statusObj.status = "banned";
        room.bansUsed[opposingTeam] = true;
        room.duel = null;
        room.phase = "topic_select";
        this.broadcastCleanup(room, themeId);
        this.broadcastToast(room, "warning", "Противоположная команда забанила тему! Выберите другую.");
        this.checkFinished(room);
        this.broadcastState(room);
        return;
      }

      case "host_next_to_ready": {
        if (!isHost) return this.sendError(ws, "Только ведущий может нажать «Далее»");
        if (room.phase !== "topic_prepare" || !room.duel) return;
        if (!room.duel.leftCandidateId || !room.duel.rightCandidateId) {
          return this.sendError(ws, "Обе команды должны выбрать участников");
        }
        room.duel.leftReady = false;
        room.duel.rightReady = false;
        room.phase = "ready_check";
        this.broadcastState(room);
        return;
      }

      case "player_ready": {
        if (room.phase !== "ready_check" || !room.duel) return;
        if (userId === room.duel.leftCandidateId) room.duel.leftReady = true;
        else if (userId === room.duel.rightCandidateId) room.duel.rightReady = true;
        else return;

        if (room.duel.leftReady && room.duel.rightReady) {
          room.phase = "duel";
          room.duel.isPaused = false;
          room.duel.passUntilMs = null;
          room.duel.activeTurn = room.duel.selectedByTeam;
          room.duel.lastTickMs = Date.now();
          // Remember last played theme for both candidates
          const left = room.members.get(room.duel.leftCandidateId!);
          const right = room.members.get(room.duel.rightCandidateId!);
          if (left) left.lastPlayedThemeId = room.duel.themeId;
          if (right) right.lastPlayedThemeId = room.duel.themeId;
        }
        this.broadcastState(room);
        return;
      }

      case "pass": {
        if (room.phase !== "duel" || !room.duel) return;
        if (room.duel.isPaused) return;
        const activeCandidateId =
          room.duel.activeTurn === "left" ? room.duel.leftCandidateId : room.duel.rightCandidateId;
        if (!isHost && userId !== activeCandidateId) return;
        const now = Date.now();
        if (room.duel.passUntilMs && room.duel.passUntilMs > now) return;
        room.duel.passUntilMs = now + GAME_CONSTANTS.PASS_PENALTY_MS;
        this.broadcastState(room);
        return;
      }

      case "host_correct": {
        if (!isHost) return this.sendError(ws, "Только ведущий может засчитать ответ");
        if (room.phase !== "duel" || !room.duel) return;
        if (room.duel.passUntilMs && room.duel.passUntilMs > Date.now()) {
          return this.sendError(ws, "Идёт ожидание после ПАС");
        }
        const nextIndex = room.duel.currentQuestionIndex + 1;
        if (nextIndex >= room.duel.questionOrder.length) {
          // Images exhausted -> player with MORE remaining time wins
          const winnerTeam: TeamId =
            room.duel.leftTimeMs >= room.duel.rightTimeMs ? "left" : "right";
          this.finishRound(room, winnerTeam, "images_exhausted");
          return;
        }
        room.duel.currentQuestionIndex = nextIndex;
        room.duel.activeTurn = room.duel.activeTurn === "left" ? "right" : "left";
        room.duel.passUntilMs = null;
        room.duel.lastTickMs = Date.now();
        this.broadcastState(room);
        return;
      }

      case "host_toggle_pause": {
        if (!isHost) return this.sendError(ws, "Только ведущий может ставить паузу");
        if (room.phase !== "duel" || !room.duel) return;
        room.duel.isPaused = !room.duel.isPaused;
        room.duel.lastTickMs = Date.now();
        this.broadcastState(room);
        return;
      }

      case "host_set_timer": {
        if (!isHost) return this.sendError(ws, "Только ведущий может менять таймеры");
        if (!room.duel || (room.phase !== "duel" && room.phase !== "ready_check")) return;
        const clamped = Math.max(
          GAME_CONSTANTS.MIN_TIMER_SECONDS,
          Math.min(GAME_CONSTANTS.MAX_TIMER_SECONDS, Math.round(msg.seconds))
        );
        if (msg.team === "left") room.duel.leftTimeMs = clamped * 1000;
        else room.duel.rightTimeMs = clamped * 1000;
        room.duel.lastTickMs = Date.now();
        this.broadcastState(room);
        return;
      }

      case "host_continue_after_round": {
        if (!isHost) return this.sendError(ws, "Только ведущий может продолжить игру");
        if (room.phase !== "round_end") return;
        room.lastRoundResult = null;
        room.phase = "topic_select";
        this.checkFinished(room);
        this.broadcastState(room);
        return;
      }

      case "host_restart_game": {
        if (!isHost && !isAdmin) return this.sendError(ws, "Только ведущий или админ может перезапустить игру");
        if (room.duel) {
          this.broadcastCleanup(room, room.duel.themeId);
        }
        room.phase = "lobby";
        room.scores = { left: 0, right: 0 };
        room.bansUsed = { left: false, right: false };
        room.turnTeam = null;
        room.duel = null;
        room.lastRoundResult = null;
        room.statsRecorded = false;
        for (const t of room.pack.themes) {
          room.themeStatus.set(t.id, { status: "available", winnerTeam: null });
        }
        for (const m of room.members.values()) {
          m.lastPlayedThemeId = null;
          m.isReady = false;
        }
        this.broadcastState(room);
        return;
      }
    }
  }

  private onTick(): void {
    const now = Date.now();
    this.tickCounter++;

    for (const room of this.rooms.values()) {
      if (room.phase !== "duel" || !room.duel) continue;
      const duel = room.duel;
      const prevPassActive = duel.passUntilMs !== null && duel.passUntilMs > duel.lastTickMs;
      const nowPassActive = duel.passUntilMs !== null && duel.passUntilMs > now;

      if (!duel.isPaused) {
        const dt = Math.max(0, Math.min(500, now - duel.lastTickMs));
        if (duel.activeTurn === "left") {
          duel.leftTimeMs = Math.max(0, duel.leftTimeMs - dt);
        } else {
          duel.rightTimeMs = Math.max(0, duel.rightTimeMs - dt);
        }
      }
      duel.lastTickMs = now;

      // Clear expired PASS cooldown and advance to the next image (keeping the same player's turn)
      if (prevPassActive && !nowPassActive) {
        duel.passUntilMs = null;
        if (duel.leftTimeMs <= 0) {
          this.finishRound(room, "right", "opponent_timeout");
          continue;
        }
        if (duel.rightTimeMs <= 0) {
          this.finishRound(room, "left", "opponent_timeout");
          continue;
        }
        const nextIndex = duel.currentQuestionIndex + 1;
        if (nextIndex >= duel.questionOrder.length) {
          const winnerTeam: TeamId = duel.leftTimeMs >= duel.rightTimeMs ? "left" : "right";
          this.finishRound(room, winnerTeam, "images_exhausted");
          continue;
        }
        duel.currentQuestionIndex = nextIndex;
        this.broadcastState(room);
        continue;
      }

      if (duel.leftTimeMs <= 0) {
        this.finishRound(room, "right", "opponent_timeout");
        continue;
      }
      if (duel.rightTimeMs <= 0) {
        this.finishRound(room, "left", "opponent_timeout");
        continue;
      }

      // Send lightweight tick every ~200ms
      if (this.tickCounter % 2 === 0 && !duel.isPaused) {
        this.broadcast(room, {
          type: "timer_tick",
          leftTimeMs: Math.round(duel.leftTimeMs),
          rightTimeMs: Math.round(duel.rightTimeMs),
          activeTurn: duel.activeTurn,
          isPaused: duel.isPaused,
          passUntilMs: duel.passUntilMs,
          serverNow: now,
        });
      }
    }
  }

  private finishRound(
    room: Room,
    winnerTeam: TeamId,
    reason: RoundResultDTO["reason"]
  ): void {
    if (!room.duel) return;
    const duel = room.duel;
    const theme = this.findTheme(room, duel.themeId);
    const winnerUserId =
      winnerTeam === "left" ? duel.leftCandidateId ?? "" : duel.rightCandidateId ?? "";
    const winnerMember = room.members.get(winnerUserId);

    room.scores[winnerTeam] += 1;
    const statusObj = room.themeStatus.get(duel.themeId);
    if (statusObj) {
      statusObj.status = "played";
      statusObj.winnerTeam = winnerTeam;
    }

    room.lastRoundResult = {
      themeId: duel.themeId,
      themeTitle: theme?.title ?? "",
      winnerTeam,
      winnerUserId,
      winnerName: winnerMember?.name ?? "Игрок",
      reason,
      leftTimeMs: Math.round(duel.leftTimeMs),
      rightTimeMs: Math.round(duel.rightTimeMs),
    };

    const finishedThemeId = duel.themeId;
    room.duel = null;
    room.phase = "round_end";
    // Next turn defaults to winner's team (host can change at any time)
    room.turnTeam = winnerTeam;

    // Tell all clients to evict this theme's images from browser memory
    this.broadcastCleanup(room, finishedThemeId);
    this.broadcastState(room);
  }

  private checkFinished(room: Room): void {
    let anyAvailable = false;
    for (const s of room.themeStatus.values()) {
      if (s.status === "available") {
        anyAvailable = true;
        break;
      }
    }
    if (!anyAvailable && room.phase === "topic_select") {
      room.phase = "finished";
      if (!room.statsRecorded) {
        room.statsRecorded = true;
        const leftWins = room.scores.left > room.scores.right;
        const rightWins = room.scores.right > room.scores.left;
        const participants = Array.from(room.members.values())
          .filter((m) => m.seat === "left" || m.seat === "right")
          .map((m) => m.userId);
        const winners = Array.from(room.members.values())
          .filter(
            (m) => (leftWins && m.seat === "left") || (rightWins && m.seat === "right")
          )
          .map((m) => m.userId);
        if (participants.length > 0) {
          recordGameResult(winners, participants);
        }
      }
    }
  }

  private clearCandidateIfRemoved(room: Room, userId: string): void {
    if (!room.duel) return;
    if (room.duel.leftCandidateId === userId) room.duel.leftCandidateId = null;
    if (room.duel.rightCandidateId === userId) room.duel.rightCandidateId = null;
  }

  private getLastPlayedThemeId(room: Room): string | null {
    return room.lastRoundResult?.themeId ?? null;
  }

  private findTheme(room: Room, themeId: string): LoadedTheme | undefined {
    return room.pack.themes.find((t) => t.id === themeId);
  }

  private buildStateFor(room: Room, viewer: RoomMember): RoomStateDTO {
    const isHost = viewer.seat === "host";
    const now = Date.now();
    const members: RoomMemberDTO[] = Array.from(room.members.values()).map((m) => ({
      userId: m.userId,
      name: m.name,
      avatarUrl: m.avatarUrl,
      seat: m.seat,
      isAdmin: m.isAdmin,
      connected: m.connected,
      isReady: m.isReady,
      lastPlayedThemeId: m.lastPlayedThemeId,
    }));

    let duelDTO: ActiveDuelDTO | null = null;
    if (room.duel) {
      const theme = this.findTheme(room, room.duel.themeId);
      if (theme) {
        const currentQId = room.duel.questionOrder[room.duel.currentQuestionIndex];
        const currentQ = theme.questions.find((q) => q.id === currentQId);
        const passActive = room.duel.passUntilMs !== null && room.duel.passUntilMs > now;
        const showImage = room.phase === "duel" && !passActive && !!currentQ;

        duelDTO = {
          themeId: theme.id,
          themeTitle: theme.title,
          instruction: theme.instruction,
          selectedByTeam: room.duel.selectedByTeam,
          leftCandidateId: room.duel.leftCandidateId,
          rightCandidateId: room.duel.rightCandidateId,
          leftReady: room.duel.leftReady,
          rightReady: room.duel.rightReady,
          activeTurn: room.duel.activeTurn,
          leftTimeMs: Math.round(room.duel.leftTimeMs),
          rightTimeMs: Math.round(room.duel.rightTimeMs),
          serverNow: now,
          isPaused: room.duel.isPaused,
          passUntilMs: passActive ? room.duel.passUntilMs : null,
          currentQuestionIndex: room.duel.currentQuestionIndex,
          totalQuestions: room.duel.questionOrder.length,
          currentImageUrl: showImage
            ? `/api/rooms/${room.id}/images/${theme.id}/${currentQ!.fileName}`
            : null,
          // CRITICAL: answers are sent ONLY to the host!
          ...(isHost && currentQ ? { currentAnswer: currentQ.answer } : {}),
          // Only current theme images are exposed for lazy loading
          preloadImages: theme.questions.map((q) => ({
            id: q.id,
            url: `/api/rooms/${room.id}/images/${theme.id}/${q.fileName}`,
          })),
        };
      }
    }

    return {
      id: room.id,
      name: room.name,
      hasPassword: room.passwordHash !== null,
      packName: room.pack.name,
      phase: room.phase,
      scores: { ...room.scores },
      teamNames: { ...room.teamNames },
      bansUsed: { ...room.bansUsed },
      turnTeam: room.turnTeam,
      members,
      themes: room.pack.themes.map((t) => {
        const s = room.themeStatus.get(t.id) ?? { status: "available" as const, winnerTeam: null };
        return {
          id: t.id,
          title: t.title,
          instruction: t.instruction,
          questionCount: t.questions.length,
          status: s.status,
          winnerTeam: s.winnerTeam,
        };
      }),
      duel: duelDTO,
      lastRoundResult: room.lastRoundResult,
      createdAt: room.createdAt,
    };
  }

  private broadcastState(room: Room): void {
    for (const member of room.members.values()) {
      if (!member.ws) continue;
      this.sendToWS(member.ws, {
        type: "room_state",
        state: this.buildStateFor(room, member),
        you: { userId: member.userId, seat: member.seat, isAdmin: member.isAdmin },
      });
    }
  }

  private broadcast(room: Room, msg: ServerWSMessage): void {
    const raw = JSON.stringify(msg);
    for (const member of room.members.values()) {
      if (!member.ws) continue;
      try {
        member.ws.send(raw);
      } catch {
        // ignore disconnected socket
      }
    }
  }

  private broadcastToast(room: Room, level: "info" | "success" | "warning" | "error", message: string): void {
    this.broadcast(room, { type: "toast", level, message });
  }

  private broadcastCleanup(room: Room, themeId: string): void {
    this.broadcast(room, { type: "theme_cleanup", themeId });
  }

  private sendError(ws: ServerWebSocket<WSClientData>, message: string): void {
    this.sendToWS(ws, { type: "toast", level: "error", message });
  }

  private sendToWS(ws: ServerWebSocket<WSClientData>, msg: ServerWSMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ignore
    }
  }

  private cleanupRooms(): void {
    const now = Date.now();
    for (const [id, room] of this.rooms.entries()) {
      let anyConnected = false;
      for (const m of room.members.values()) {
        if (m.connected) {
          anyConnected = true;
          break;
        }
      }
      const emptyExpired = !anyConnected && now - room.lastActivityAt > ROOM_EMPTY_TTL_MS;
      const idleExpired = now - room.lastActivityAt > ROOM_IDLE_TTL_MS;
      if (emptyExpired || idleExpired) {
        for (const m of room.members.values()) {
          try {
            m.ws?.close(1000, "Room expired");
          } catch {
            // ignore
          }
        }
        this.rooms.delete(id);
        deleteRoomDir(id);
      }
    }
  }
}
