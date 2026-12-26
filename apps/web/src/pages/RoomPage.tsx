import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Ban,
  Check,
  Crown,
  Eye,
  Pause,
  Play,
  RotateCcw,
  Shield,
  SkipForward,
  Trophy,
  UserMinus,
  VolumeX,
} from "lucide-react";
import { GAME_CONSTANTS, type RoomMemberDTO, type TeamId } from "@thefloor/shared";
import { useAppStore } from "../store/useAppStore";
import { themeImageCache } from "../lib/imageCache";
import { Avatar } from "../components/Avatar";

function formatTimer(ms: number): string {
  const sec = Math.max(0, ms) / 1000;
  return sec >= 10 ? sec.toFixed(1) : sec.toFixed(2);
}

export function RoomPage({ roomId }: { roomId: string }) {
  const room = useAppStore((s) => s.roomState);
  const you = useAppStore((s) => s.you);
  const wsConnected = useAppStore((s) => s.wsConnected);
  const kickedReason = useAppStore((s) => s.kickedReason);
  const imageCacheVersion = useAppStore((s) => s.imageCacheVersion);
  const connectRoom = useAppStore((s) => s.connectRoom);
  const setView = useAppStore((s) => s.setView);
  const sendWS = useAppStore((s) => s.sendWS);

  // Local smooth countdown clock interpolation
  const [, forceTick] = useState(0);
  useEffect(() => {
    connectRoom(roomId);
    const id = setInterval(() => {
      const duel = useAppStore.getState().roomState?.duel;
      if (duel && !duel.isPaused) forceTick((v) => v + 1);
    }, 100);
    return () => clearInterval(id);
  }, [roomId, connectRoom]);

  // Host timer input fields
  const [leftTimerDraft, setLeftTimerDraft] = useState("45");
  const [rightTimerDraft, setRightTimerDraft] = useState("45");

  if (kickedReason) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="floor-card rounded-3xl p-8 max-w-md w-full text-center space-y-4">
          <div className="text-rose-400 text-lg font-bold">Доступ закрыт</div>
          <p className="text-slate-300 text-sm">{kickedReason}</p>
          <button
            onClick={() => setView({ page: "home" })}
            className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold cursor-pointer"
          >
            На главную
          </button>
        </div>
      </div>
    );
  }

  if (!room || !you) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 text-slate-300">
        <div className="w-8 h-8 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
        <div className="text-sm">{wsConnected ? "Загрузка комнаты..." : "Подключение к серверу..."}</div>
        <button
          onClick={() => setView({ page: "home" })}
          className="text-xs text-slate-400 hover:text-white underline cursor-pointer"
        >
          Вернуться на главную
        </button>
      </div>
    );
  }

  const isHost = you.seat === "host";
  const isAdmin = you.isAdmin;
  const spectators = room.members.filter((m) => m.seat === "spectator");
  const leftTeam = room.members.filter((m) => m.seat === "left");
  const rightTeam = room.members.filter((m) => m.seat === "right");
  const hostMember = room.members.find((m) => m.seat === "host");

  const duel = room.duel;
  const now = Date.now();
  const displayLeftMs = duel
    ? duel.isPaused || duel.activeTurn !== "left"
      ? duel.leftTimeMs
      : Math.max(0, duel.leftTimeMs - Math.max(0, now - duel.serverNow))
    : 45_000;
  const displayRightMs = duel
    ? duel.isPaused || duel.activeTurn !== "right"
      ? duel.rightTimeMs
      : Math.max(0, duel.rightTimeMs - Math.max(0, now - duel.serverNow))
    : 45_000;
  const passRemainingMs = duel?.passUntilMs ? Math.max(0, duel.passUntilMs - now) : 0;
  const isInPass = passRemainingMs > 0;

  // Lazy-loaded image URL (prefers ObjectURL from themeImageCache)
  void imageCacheVersion;
  const activeImageSrc =
    duel && duel.currentImageUrl
      ? themeImageCache.getUrl(duel.themeId, duel.currentImageUrl) ?? duel.currentImageUrl
      : null;

  const lastPlayedThemeId = room.lastRoundResult?.themeId ?? null;
  const opposingTeam: TeamId | null = duel
    ? duel.selectedByTeam === "left"
      ? "right"
      : "left"
    : null;
  const canBanTheme =
    room.phase === "topic_prepare" &&
    duel !== null &&
    opposingTeam !== null &&
    you.seat === opposingTeam &&
    !room.bansUsed[opposingTeam];

  const isMyDuelTurn =
    room.phase === "duel" &&
    duel !== null &&
    !duel.isPaused &&
    !isInPass &&
    ((duel.activeTurn === "left" && duel.leftCandidateId === you.userId) ||
      (duel.activeTurn === "right" && duel.rightCandidateId === you.userId));

  const renderMemberRow = (m: RoomMemberDTO, team?: TeamId) => {
    const isCandidate =
      duel &&
      ((team === "left" && duel.leftCandidateId === m.userId) ||
        (team === "right" && duel.rightCandidateId === m.userId));
    const playedPrev =
      Boolean(lastPlayedThemeId) &&
      m.lastPlayedThemeId === lastPlayedThemeId &&
      team !== undefined &&
      (team === "left" ? leftTeam.length > 1 : rightTeam.length > 1);

    const canPickCandidate =
      room.phase === "topic_prepare" &&
      team !== undefined &&
      (you.seat === team || isHost) &&
      !playedPrev;

    return (
      <div
        key={m.userId}
        className={`rounded-xl border p-2.5 flex items-center gap-2.5 transition ${
          isCandidate
            ? team === "left"
              ? "border-cyan-400 bg-cyan-500/15"
              : "border-violet-400 bg-violet-500/15"
            : "border-slate-800/90 bg-slate-950/60"
        }`}
      >
        <Avatar
          name={m.name}
          src={m.avatarUrl}
          size="md"
          ringClass={m.connected ? "ring-2 ring-emerald-500/40" : "opacity-50"}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold text-white truncate">{m.name}</span>
            {m.isAdmin && (
              <span title="Админ" className="shrink-0 flex">
                <Shield className="w-3.5 h-3.5 text-cyan-400" />
              </span>
            )}
            {m.userId === you.userId && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">вы</span>
            )}
          </div>
          {isCandidate && (
            <div className="text-[11px] font-medium text-emerald-400">Выдвинут на дуэль</div>
          )}
          {playedPrev && !isCandidate && (
            <div className="text-[11px] text-amber-400/90">Отвечал в прошлой теме</div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canPickCandidate && !isCandidate && (
            <button
              onClick={() => sendWS({ type: "select_candidate", team: team!, userId: m.userId })}
              className="px-2 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 text-xs font-semibold cursor-pointer"
            >
              Выбрать
            </button>
          )}
          {isAdmin && (
            <div className="flex items-center gap-0.5">
              <select
                value={m.seat}
                onChange={(e) =>
                  sendWS({
                    type: "admin_move_player",
                    targetUserId: m.userId,
                    seat: e.target.value as RoomMemberDTO["seat"],
                  })
                }
                className="bg-slate-900 border border-slate-700 rounded-md px-1 py-0.5 text-[11px] text-slate-300 cursor-pointer"
                title="Переместить / назначить ведущего"
              >
                <option value="spectator">Зритель</option>
                <option value="left">Ком. A</option>
                <option value="right">Ком. B</option>
                <option value="host">Ведущий</option>
              </select>
              {m.userId !== you.userId && (
                <>
                  <button
                    onClick={() => sendWS({ type: "admin_kick", targetUserId: m.userId })}
                    className="p-1 rounded hover:bg-amber-500/20 text-slate-400 hover:text-amber-300 cursor-pointer"
                    title="Удалить из комнаты"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => sendWS({ type: "admin_ban", targetUserId: m.userId })}
                    className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                    title="Забанить"
                  >
                    <Ban className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800/80 bg-slate-950/70 backdrop-blur-md px-4 py-2.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setView({ page: "home" })}
            className="p-2 rounded-xl hover:bg-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
            title="Выйти на главную"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="font-bold text-white truncate flex items-center gap-2">
              {room.name}
              <span
                className={`w-2 h-2 rounded-full ${wsConnected ? "bg-emerald-400" : "bg-rose-400"}`}
                title={wsConnected ? "Подключено" : "Нет связи"}
              />
            </div>
            <div className="text-xs text-slate-400 truncate">Пак: {room.packName}</div>
          </div>
        </div>

        {/* Clickable Spectators bar: any player or host can click to become a spectator */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            if (you.seat !== "spectator") {
              sendWS({ type: "switch_seat", seat: "spectator" });
            }
          }}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && you.seat !== "spectator") {
              e.preventDefault();
              sendWS({ type: "switch_seat", seat: "spectator" });
            }
          }}
          title={
            you.seat === "spectator"
              ? "Вы в списке зрителей"
              : "Нажмите, чтобы перейти в зрители"
          }
          className={`flex items-center gap-2 border rounded-xl px-3 py-1.5 max-w-xl overflow-x-auto transition ${
            you.seat === "spectator"
              ? "bg-slate-900/90 border-cyan-500/40 cursor-default"
              : "bg-slate-900/70 border-slate-800 hover:border-cyan-400/60 hover:bg-slate-800/80 cursor-pointer"
          }`}
        >
          <Eye className="w-4 h-4 text-cyan-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-300 shrink-0">
            Зрители ({spectators.length})
          </span>
          {spectators.length === 0 ? (
            <span className="text-xs text-slate-500 shrink-0">
              {you.seat !== "spectator" ? "— нажмите, чтобы войти" : "—"}
            </span>
          ) : (
            spectators.map((m) => (
              <div
                key={m.userId}
                onClick={(e) => e.stopPropagation()}
                className="flex items-center gap-1.5 bg-slate-950 rounded-full pl-0.5 pr-2 py-0.5 text-xs shrink-0"
              >
                <Avatar name={m.name} src={m.avatarUrl} size="sm" />
                <span className="text-slate-200">{m.name}</span>
                {isAdmin && (
                  <select
                    value={m.seat}
                    onChange={(e) =>
                      sendWS({
                        type: "admin_move_player",
                        targetUserId: m.userId,
                        seat: e.target.value as RoomMemberDTO["seat"],
                      })
                    }
                    className="bg-slate-900 border border-slate-700 rounded px-1 py-0 text-[10px] text-slate-300 cursor-pointer"
                    title="Переместить / назначить ведущего"
                  >
                    <option value="spectator">Зр.</option>
                    <option value="left">A</option>
                    <option value="right">B</option>
                    <option value="host">Вед.</option>
                  </select>
                )}
                {isAdmin && m.userId !== you.userId && (
                  <button
                    onClick={() => sendWS({ type: "admin_kick", targetUserId: m.userId })}
                    className="text-rose-400 hover:text-rose-300 cursor-pointer"
                    title="Кикнуть"
                  >
                    <UserMinus className="w-3 h-3" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </header>

      {/* Main Game Area: Left Team | Center Arena | Right Team */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 max-w-[1600px] w-full mx-auto">
        {/* LEFT TEAM */}
        <aside
          className={`lg:col-span-3 floor-card rounded-3xl p-4 flex flex-col gap-3 ${
            room.turnTeam === "left" || duel?.activeTurn === "left" ? "ring-2 ring-cyan-500/60" : ""
          }`}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs uppercase tracking-wider text-cyan-400 font-bold">
                {room.teamNames.left}
              </div>
              <div className="text-3xl font-black text-white">{room.scores.left}</div>
            </div>
            <div className="text-right">
              {room.turnTeam === "left" && (
                <span className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300">
                  Их ход
                </span>
              )}
              {room.bansUsed.left && (
                <div className="text-[10px] text-slate-500 mt-1">Бан использован</div>
              )}
            </div>
          </div>

          {you.seat !== "left" && (
            <button
              onClick={() => sendWS({ type: "switch_seat", seat: "left" })}
              className="w-full py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-bold transition cursor-pointer"
            >
              Перейти в Команду A
            </button>
          )}

          <div className="flex-1 space-y-2 overflow-y-auto">
            {leftTeam.length === 0 ? (
              <div className="text-xs text-slate-500 text-center py-6">Пока никого нет</div>
            ) : (
              leftTeam.map((m) => renderMemberRow(m, "left"))
            )}
          </div>
        </aside>

        {/* CENTER ARENA */}
        <section className="lg:col-span-6 floor-card rounded-3xl p-5 flex flex-col items-center justify-center min-h-[420px] relative overflow-hidden">
          {room.phase === "lobby" && (
            <div className="text-center space-y-4 max-w-md">
              <div className="text-3xl font-black text-white">Ожидание игроков</div>
              <p className="text-slate-400 text-sm">
                Все новые участники попадают в зрители. Выберите Команду A или Команду B по бокам.
                Когда все будут готовы, ведущий нажмёт «Играть».
              </p>
              <div className="flex flex-wrap justify-center gap-2 text-xs text-slate-300">
                <span className="px-3 py-1 rounded-full bg-slate-900 border border-slate-700">
                  Тем: {room.themes.length}
                </span>
                <span className="px-3 py-1 rounded-full bg-slate-900 border border-slate-700">
                  Зрителей: {spectators.length}
                </span>
              </div>
              {isHost && (
                <button
                  onClick={() => sendWS({ type: "host_start_game" })}
                  className="mt-2 inline-flex items-center gap-2 px-8 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-slate-950 font-black text-lg shadow-xl shadow-emerald-500/20 cursor-pointer transition"
                >
                  <Play className="w-5 h-5 fill-current" />
                  Играть
                </button>
              )}
            </div>
          )}

          {room.phase === "topic_select" && (
            <div className="w-full h-full flex flex-col gap-4">
              <div className="text-center">
                <div className="text-xs uppercase tracking-widest text-cyan-400 font-bold">
                  Выбор темы
                </div>
                <div className="text-xl font-bold text-white mt-1">
                  {room.turnTeam
                    ? `Выбирает ${room.teamNames[room.turnTeam]}`
                    : "Ведущий выбирает, кто ходит первым..."}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 flex-1 content-start">
                {room.themes.map((t) => {
                  const canClick =
                    t.status === "available" &&
                    room.turnTeam !== null &&
                    (you.seat === room.turnTeam || isHost);
                  return (
                    <button
                      key={t.id}
                      disabled={!canClick}
                      onClick={() => sendWS({ type: "select_theme", themeId: t.id })}
                      className={`rounded-2xl p-4 border text-left transition flex flex-col justify-between min-h-[96px] ${
                        t.status === "available"
                          ? canClick
                            ? "border-cyan-400/60 bg-slate-900 hover:bg-cyan-500/15 hover:scale-[1.02] cursor-pointer"
                            : "border-slate-700 bg-slate-900/70 opacity-80 cursor-default"
                          : t.status === "banned"
                          ? "border-rose-500/30 bg-rose-950/20 opacity-50 line-through cursor-default"
                          : "border-slate-800 bg-slate-950/50 opacity-45 cursor-default"
                      }`}
                    >
                      <div className="font-bold text-white text-sm leading-snug">{t.title}</div>
                      <div className="text-[11px] text-slate-400 mt-2">
                        {t.status === "available"
                          ? `${t.questionCount} вопр.`
                          : t.status === "banned"
                          ? "Забанена"
                          : `Победа: ${t.winnerTeam === "left" ? "Ком. A" : "Ком. B"}`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {room.phase === "topic_prepare" && duel && (
            <div className="text-center space-y-5 max-w-lg w-full">
              <div className="text-xs uppercase tracking-widest text-amber-400 font-bold">
                Подготовка к дуэли
              </div>
              <div className="text-3xl font-black text-white">{duel.themeTitle}</div>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 p-4">
                  <div className="text-xs text-cyan-300 font-semibold">Команда A</div>
                  <div className="text-base font-bold text-white mt-1">
                    {room.members.find((m) => m.userId === duel.leftCandidateId)?.name ??
                      "Не выбран"}
                  </div>
                </div>
                <div className="rounded-2xl border border-violet-500/40 bg-violet-500/10 p-4">
                  <div className="text-xs text-violet-300 font-semibold">Команда B</div>
                  <div className="text-base font-bold text-white mt-1">
                    {room.members.find((m) => m.userId === duel.rightCandidateId)?.name ??
                      "Не выбран"}
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                Каждая команда нажимает «Выбрать» рядом со своим участником. Нельзя выбирать игрока,
                отвечавшего в прошлой теме.
              </p>

              <div className="flex flex-wrap justify-center gap-3">
                {canBanTheme && (
                  <button
                    onClick={() => sendWS({ type: "ban_theme" })}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/50 text-rose-200 font-bold text-sm cursor-pointer"
                  >
                    <Ban className="w-4 h-4" />
                    Забанить тему (1 раз за игру)
                  </button>
                )}
                {isHost && (
                  <button
                    onClick={() => sendWS({ type: "host_next_to_ready" })}
                    disabled={!duel.leftCandidateId || !duel.rightCandidateId}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer disabled:opacity-40"
                  >
                    Далее
                  </button>
                )}
              </div>
            </div>
          )}

          {room.phase === "ready_check" && duel && (
            <div className="text-center space-y-6 max-w-lg w-full">
              <div className="text-3xl font-black text-white">{duel.themeTitle}</div>
              <div className="rounded-2xl border border-cyan-500/40 bg-cyan-500/10 p-5 text-lg font-semibold text-cyan-100">
                {duel.instruction}
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div
                  className={`rounded-2xl border p-4 ${
                    duel.leftReady ? "border-emerald-500 bg-emerald-500/15" : "border-slate-700 bg-slate-900"
                  }`}
                >
                  <div className="text-sm font-bold text-white">
                    {room.members.find((m) => m.userId === duel.leftCandidateId)?.name}
                  </div>
                  <div className="text-xs mt-1 text-slate-300">
                    {duel.leftReady ? "✓ Готов" : "Ожидание..."}
                  </div>
                </div>
                <div
                  className={`rounded-2xl border p-4 ${
                    duel.rightReady ? "border-emerald-500 bg-emerald-500/15" : "border-slate-700 bg-slate-900"
                  }`}
                >
                  <div className="text-sm font-bold text-white">
                    {room.members.find((m) => m.userId === duel.rightCandidateId)?.name}
                  </div>
                  <div className="text-xs mt-1 text-slate-300">
                    {duel.rightReady ? "✓ Готов" : "Ожидание..."}
                  </div>
                </div>
              </div>

              {(you.userId === duel.leftCandidateId && !duel.leftReady) ||
              (you.userId === duel.rightCandidateId && !duel.rightReady) ? (
                <button
                  onClick={() => sendWS({ type: "player_ready" })}
                  className="px-10 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-lg shadow-xl shadow-emerald-500/20 cursor-pointer"
                >
                  Готово!
                </button>
              ) : (
                <div className="text-xs text-slate-400">Ожидаем, пока оба участника нажмут «Готово»</div>
              )}
            </div>
          )}

          {room.phase === "duel" && duel && (
            <div className="w-full h-full flex flex-col gap-4">
              {/* Dual 45s timers */}
              <div className="grid grid-cols-2 gap-3">
                <div
                  className={`rounded-2xl border p-3 flex items-center justify-between transition ${
                    duel.activeTurn === "left" && !duel.isPaused
                      ? "border-cyan-400 bg-cyan-500/15 active-turn-glow"
                      : "border-slate-800 bg-slate-950/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] text-cyan-300 font-semibold truncate">
                      {room.members.find((m) => m.userId === duel.leftCandidateId)?.name}
                    </div>
                  </div>
                  <div
                    className={`text-3xl font-black tabular-nums ${
                      displayLeftMs <= 10_000 ? "text-rose-400" : "text-white"
                    }`}
                  >
                    {formatTimer(displayLeftMs)}
                  </div>
                </div>

                <div
                  className={`rounded-2xl border p-3 flex items-center justify-between transition ${
                    duel.activeTurn === "right" && !duel.isPaused
                      ? "border-violet-400 bg-violet-500/15 active-turn-glow"
                      : "border-slate-800 bg-slate-950/60"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[11px] text-violet-300 font-semibold truncate">
                      {room.members.find((m) => m.userId === duel.rightCandidateId)?.name}
                    </div>
                  </div>
                  <div
                    className={`text-3xl font-black tabular-nums ${
                      displayRightMs <= 10_000 ? "text-rose-400" : "text-white"
                    }`}
                  >
                    {formatTimer(displayRightMs)}
                  </div>
                </div>
              </div>

              {/* Image stage OR PASS screen */}
              <div className="flex-1 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-center overflow-hidden min-h-[280px] max-h-[460px] relative">
                {isInPass ? (
                  <div className="text-center space-y-2">
                    <div className="text-6xl font-black tracking-widest text-rose-500">ПАС</div>
                    <div className="text-lg font-bold text-rose-200 tabular-nums">
                      {(passRemainingMs / 1000).toFixed(1)} сек
                    </div>
                  </div>
                ) : activeImageSrc ? (
                  <img
                    src={activeImageSrc}
                    alt="Вопрос"
                    className="w-full h-full object-contain max-h-[450px]"
                  />
                ) : (
                  <div className="text-slate-500 text-sm">Загрузка картинки...</div>
                )}

                {duel.isPaused && (
                  <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center">
                    <div className="text-3xl font-black text-amber-400 tracking-wider">ПАУЗА</div>
                  </div>
                )}
              </div>

              {/* Footer info & Player PASS button */}
              <div className="flex items-center justify-between gap-3">
                <div className="text-xs text-slate-400">
                  {duel.themeTitle} • Картинка {duel.currentQuestionIndex + 1} / {duel.totalQuestions}
                </div>
                {isMyDuelTurn && (
                  <button
                    onClick={() => sendWS({ type: "pass" })}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-sm shadow-lg shadow-rose-500/20 cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" />
                    ПАС (3 сек)
                  </button>
                )}
              </div>
            </div>
          )}

          {room.phase === "round_end" && room.lastRoundResult && (
            <div className="text-center space-y-5 max-w-md">
              <Trophy className="w-14 h-14 text-amber-400 mx-auto" />
              <div className="text-3xl font-black text-white">
                Победил {room.lastRoundResult.winnerName}!
              </div>
              <div className="text-sm text-slate-300">
                +1 очко для{" "}
                <strong>{room.teamNames[room.lastRoundResult.winnerTeam]}</strong> • Тема «
                {room.lastRoundResult.themeTitle}»
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
                  <div className="text-xs text-cyan-400">Осталось у A</div>
                  <div className="font-bold text-white tabular-nums mt-0.5">
                    {formatTimer(room.lastRoundResult.leftTimeMs)} с
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
                  <div className="text-xs text-violet-400">Осталось у B</div>
                  <div className="font-bold text-white tabular-nums mt-0.5">
                    {formatTimer(room.lastRoundResult.rightTimeMs)} с
                  </div>
                </div>
              </div>
              {isHost && (
                <button
                  onClick={() => sendWS({ type: "host_continue_after_round" })}
                  className="px-8 py-3 rounded-2xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black cursor-pointer"
                >
                  К выбору следующей темы
                </button>
              )}
            </div>
          )}

          {room.phase === "finished" && (
            <div className="text-center space-y-5 max-w-md">
              <Trophy className="w-16 h-16 text-amber-400 mx-auto" />
              <div className="text-4xl font-black text-white">Игра окончена!</div>
              <div className="text-xl font-bold text-cyan-300">
                {room.scores.left > room.scores.right
                  ? `Победа ${room.teamNames.left}!`
                  : room.scores.right > room.scores.left
                  ? `Победа ${room.teamNames.right}!`
                  : "Ничья!"}
              </div>
              <div className="text-3xl font-black text-white">
                {room.scores.left} : {room.scores.right}
              </div>
              {(isHost || isAdmin) && (
                <button
                  onClick={() => sendWS({ type: "host_restart_game" })}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Сыграть заново
                </button>
              )}
            </div>
          )}
        </section>

        {/* RIGHT TEAM */}
        <aside
          className={`lg:col-span-3 floor-card rounded-3xl p-4 flex flex-col gap-3 ${
            room.turnTeam === "right" || duel?.activeTurn === "right" ? "ring-2 ring-violet-500/60" : ""
          }`}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs uppercase tracking-wider text-violet-400 font-bold">
                {room.teamNames.right}
              </div>
              <div className="text-3xl font-black text-white">{room.scores.right}</div>
            </div>
            <div className="text-right">
              {room.turnTeam === "right" && (
                <span className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300">
                  Их ход
                </span>
              )}
              {room.bansUsed.right && (
                <div className="text-[10px] text-slate-500 mt-1">Бан использован</div>
              )}
            </div>
          </div>

          {you.seat !== "right" && (
            <button
              onClick={() => sendWS({ type: "switch_seat", seat: "right" })}
              className="w-full py-2 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-violet-300 text-xs font-bold transition cursor-pointer"
            >
              Перейти в Команду B
            </button>
          )}

          <div className="flex-1 space-y-2 overflow-y-auto">
            {rightTeam.length === 0 ? (
              <div className="text-xs text-slate-500 text-center py-6">Пока никого нет</div>
            ) : (
              rightTeam.map((m) => renderMemberRow(m, "right"))
            )}
          </div>
        </aside>
      </main>

      {/* BOTTOM HOST PANEL */}
      <footer className="border-t border-slate-800/90 bg-slate-950/90 backdrop-blur-md px-4 py-3">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-4">
          {/* Host Identity & Admin Host Reassign */}
          <div className="flex flex-wrap items-center gap-3">
            <Crown className="w-5 h-5 text-amber-400 shrink-0" />
            {hostMember ? (
              <div className="flex items-center gap-2">
                <Avatar name={hostMember.name} src={hostMember.avatarUrl} size="sm" />
                <div>
                  <div className="text-xs text-amber-400 font-bold">Ведущий</div>
                  <div className="text-sm font-semibold text-white leading-none">{hostMember.name}</div>
                </div>
              </div>
            ) : (
              <div className="text-sm text-slate-400">Ведущий не назначен</div>
            )}

            {isAdmin && (
              <select
                value={hostMember?.userId ?? ""}
                onChange={(e) => {
                  const targetId = e.target.value;
                  if (!targetId) return;
                  sendWS({ type: "admin_move_player", targetUserId: targetId, seat: "host" });
                }}
                className="bg-slate-900 border border-amber-500/40 rounded-xl px-2.5 py-1.5 text-xs text-amber-200 cursor-pointer focus:outline-none focus:border-amber-400"
                title="Назначить или сменить ведущего"
              >
                <option value="" disabled>
                  Сменить ведущего...
                </option>
                {room.members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name} {m.seat === "host" ? "(сейчас ведущий)" : ""}
                  </option>
                ))}
              </select>
            )}
          </div>

          {isHost ? (
            <div className="flex flex-wrap items-center gap-3 flex-1 justify-end">
              {/* Switch turn at ANY moment */}
              <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 rounded-xl p-1">
                <span className="text-[11px] text-slate-400 px-2">Ход:</span>
                <button
                  onClick={() => sendWS({ type: "host_set_turn", team: "left" })}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                    room.turnTeam === "left"
                      ? "bg-cyan-500 text-slate-950"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  Ком. A
                </button>
                <button
                  onClick={() => sendWS({ type: "host_set_turn", team: "right" })}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition ${
                    room.turnTeam === "right"
                      ? "bg-violet-500 text-white"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  Ком. B
                </button>
              </div>

              {/* Host-only duel controls & secret answer */}
              {room.phase === "duel" && duel && (
                <>
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-1.5">
                    <div className="text-[10px] uppercase tracking-wider text-amber-300 font-bold">
                      Ответ (только для ведущего)
                    </div>
                    <div className="text-base font-black text-white">{duel.currentAnswer ?? "—"}</div>
                  </div>

                  <button
                    onClick={() => sendWS({ type: "host_correct" })}
                    disabled={isInPass}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm cursor-pointer disabled:opacity-40"
                  >
                    <Check className="w-4 h-4" />
                    Правильно
                  </button>

                  <button
                    onClick={() => sendWS({ type: "pass" })}
                    disabled={isInPass || duel.isPaused}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white font-bold text-sm cursor-pointer disabled:opacity-40"
                  >
                    <VolumeX className="w-4 h-4" />
                    ПАС за игрока
                  </button>

                  <button
                    onClick={() => sendWS({ type: "host_toggle_pause" })}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm cursor-pointer"
                  >
                    {duel.isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                    {duel.isPaused ? "Продолжить" : "Пауза"}
                  </button>

                  {/* Timer adjusters (1–45s) */}
                  <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs">
                    <span className="text-cyan-400 font-bold">A:</span>
                    <input
                      type="number"
                      min={GAME_CONSTANTS.MIN_TIMER_SECONDS}
                      max={GAME_CONSTANTS.MAX_TIMER_SECONDS}
                      value={leftTimerDraft}
                      onChange={(e) => setLeftTimerDraft(e.target.value)}
                      className="w-12 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-white text-center"
                    />
                    <button
                      onClick={() =>
                        sendWS({
                          type: "host_set_timer",
                          team: "left",
                          seconds: Number(leftTimerDraft) || 45,
                        })
                      }
                      className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/35 cursor-pointer"
                    >
                      OK
                    </button>

                    <span className="text-violet-400 font-bold ml-1">B:</span>
                    <input
                      type="number"
                      min={GAME_CONSTANTS.MIN_TIMER_SECONDS}
                      max={GAME_CONSTANTS.MAX_TIMER_SECONDS}
                      value={rightTimerDraft}
                      onChange={(e) => setRightTimerDraft(e.target.value)}
                      className="w-12 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-white text-center"
                    />
                    <button
                      onClick={() =>
                        sendWS({
                          type: "host_set_timer",
                          team: "right",
                          seconds: Number(rightTimerDraft) || 45,
                        })
                      }
                      className="px-2 py-0.5 rounded bg-violet-500/20 text-violet-300 hover:bg-violet-500/35 cursor-pointer"
                    >
                      OK
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="text-xs text-slate-500">
              Панель управления доступна только ведущему
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}
