export type TeamId = "left" | "right";
export type RoomSeat = "spectator" | TeamId | "host";
export type MemberRole = "admin" | "host" | "player" | "spectator";

export type GamePhase =
  | "lobby"
  | "topic_select"
  | "topic_prepare" // Both teams pick candidates, opposing team can ban once per game
  | "ready_check"   // Shows theme title + instruction; both candidates press Ready
  | "duel"          // Active duel with dual 45s timers
  | "round_end"     // Round winner summary before returning to topic_select or finished
  | "finished";     // All playable themes completed

export interface UserProfile {
  id: string;
  name: string;
  avatarUrl: string | null;
  wins: number;
  gamesPlayed: number;
}

export interface RoomMemberDTO {
  userId: string;
  name: string;
  avatarUrl: string | null;
  seat: RoomSeat;
  isAdmin: boolean;
  connected: boolean;
  isReady: boolean;
  lastPlayedThemeId: string | null;
}

export interface ThemeSummaryDTO {
  id: string;
  title: string;
  instruction: string;
  questionCount: number;
  status: "available" | "active" | "played" | "banned";
  winnerTeam: TeamId | null;
}

export interface QuestionImageDTO {
  id: string;
  url: string;
}

export interface ActiveDuelDTO {
  themeId: string;
  themeTitle: string;
  instruction: string;
  selectedByTeam: TeamId;
  leftCandidateId: string | null;
  rightCandidateId: string | null;
  leftReady: boolean;
  rightReady: boolean;
  /** Which candidate is currently answering */
  activeTurn: TeamId;
  /** Remaining milliseconds on each candidate's timer (authoritative server values) */
  leftTimeMs: number;
  rightTimeMs: number;
  /** Server timestamp when snapshot was generated (for smooth local interpolation) */
  serverNow: number;
  isPaused: boolean;
  /** If > serverNow, active player is in 3-second PASS cooldown and image is hidden */
  passUntilMs: number | null;
  /** Index inside shuffled/ordered theme questions */
  currentQuestionIndex: number;
  totalQuestions: number;
  /** Only populated during duel when not in PASS cooldown */
  currentImageUrl: string | null;
  /** ONLY ever sent to the host! Null/undefined for players and spectators. */
  currentAnswer?: string;
  /** Preload manifest for current theme ONLY (no other themes exposed) */
  preloadImages: QuestionImageDTO[];
}

export interface RoundResultDTO {
  themeId: string;
  themeTitle: string;
  winnerTeam: TeamId;
  winnerUserId: string;
  winnerName: string;
  reason: "opponent_timeout" | "images_exhausted" | "host_decision";
  leftTimeMs: number;
  rightTimeMs: number;
}

export interface RoomStateDTO {
  id: string;
  name: string;
  hasPassword: boolean;
  packName: string;
  phase: GamePhase;
  scores: {
    left: number;
    right: number;
  };
  teamNames: {
    left: string;
    right: string;
  };
  /** One ban per team per game */
  bansUsed: {
    left: boolean;
    right: boolean;
  };
  turnTeam: TeamId | null;
  members: RoomMemberDTO[];
  themes: ThemeSummaryDTO[];
  duel: ActiveDuelDTO | null;
  lastRoundResult: RoundResultDTO | null;
  createdAt: number;
}

export interface RoomListItemDTO {
  id: string;
  name: string;
  hasPassword: boolean;
  packName: string;
  phase: GamePhase;
  memberCount: number;
  hasHost: boolean;
  createdAt: number;
}

export interface RoomDetailDTO extends RoomListItemDTO {
  members: Array<{
    userId: string;
    name: string;
    avatarUrl: string | null;
    seat: RoomSeat;
    isAdmin: boolean;
  }>;
  banned: boolean;
  themeCount: number;
}

/** Manifest inside exported .zip pack */
export interface PackQuestionManifest {
  id: string;
  answer: string;
  imagePath: string; // e.g. "images/<id>.webp"
}

export interface PackThemeManifest {
  id: string;
  title: string;
  instruction: string;
  questions: PackQuestionManifest[];
}

export interface PackManifest {
  version: 1;
  name: string;
  createdAt: string;
  themes: PackThemeManifest[];
}

/** WebSocket Server -> Client messages */
export type ServerWSMessage =
  | { type: "room_state"; state: RoomStateDTO; you: { userId: string; seat: RoomSeat; isAdmin: boolean } }
  | { type: "timer_tick"; leftTimeMs: number; rightTimeMs: number; activeTurn: TeamId; isPaused: boolean; passUntilMs: number | null; serverNow: number }
  | { type: "error"; code: string; message: string }
  | { type: "toast"; level: "info" | "success" | "warning" | "error"; message: string }
  | { type: "kicked"; reason: string }
  | { type: "banned"; reason: string }
  | { type: "theme_cleanup"; themeId: string }
  | { type: "pong"; t: number };
