import { useEffect, useRef, useState } from "react";
import {
  PlusCircle,
  LogIn,
  Package,
  Lock,
  Users,
  Crown,
  Gamepad2,
  RefreshCw,
  Upload,
  X,
  ArrowLeft,
  Camera,
  Check,
  ShieldAlert,
} from "lucide-react";
import type { RoomDetailDTO, RoomListItemDTO } from "@thefloor/shared";
import {
  createRoomRequest,
  fetchRoomDetail,
  fetchRooms,
  joinRoomRequest,
  saveProfile,
} from "../lib/api";
import { compressAvatarToDataUrl } from "../lib/imageUtils";
import { useAppStore } from "../store/useAppStore";
import { Avatar } from "../components/Avatar";

const PHASE_LABELS: Record<string, string> = {
  lobby: "Лобби",
  topic_select: "Выбор темы",
  topic_prepare: "Подготовка раунда",
  ready_check: "Готовность",
  duel: "Дуэль",
  round_end: "Конец раунда",
  finished: "Завершена",
};

export function HomePage() {
  const profile = useAppStore((s) => s.profile);
  const setProfile = useAppStore((s) => s.setProfile);
  const setView = useAppStore((s) => s.setView);
  const pushToast = useAppStore((s) => s.pushToast);

  // Profile editor state
  const [nameInput, setNameInput] = useState(profile?.name ?? "");
  const [savingProfile, setSavingProfile] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  // Modals
  const [showCreate, setShowCreate] = useState(false);
  const [showServers, setShowServers] = useState(false);

  // Create room form
  const [roomName, setRoomName] = useState("");
  const [roomPassword, setRoomPassword] = useState("");
  const [packFile, setPackFile] = useState<File | null>(null);
  const [creatingRole, setCreatingRole] = useState<"host" | "player" | null>(null);

  // Server browser
  const [rooms, setRooms] = useState<RoomListItemDTO[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<RoomDetailDTO | null>(null);
  const [joinPassword, setJoinPassword] = useState("");
  const [passwordUnlocked, setPasswordUnlocked] = useState(false);
  const [joiningRole, setJoiningRole] = useState<"host" | "player" | null>(null);

  useEffect(() => {
    if (profile?.name) setNameInput(profile.name);
  }, [profile?.name]);

  const handleSaveName = async () => {
    const trimmed = nameInput.trim();
    if (!trimmed) {
      pushToast("warning", "Введите имя");
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await saveProfile({ name: trimmed });
      setProfile(updated);
      pushToast("success", "Профиль обновлён");
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Ошибка сохранения");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await compressAvatarToDataUrl(file);
      const updated = await saveProfile({
        name: nameInput.trim() || profile?.name || "Игрок",
        avatarDataUrl: dataUrl,
      });
      setProfile(updated);
      pushToast("success", "Аватарка обновлена");
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Не удалось загрузить аватарку");
    }
  };

  const handleCreateRoom = async (asRole: "host" | "player") => {
    const cleanName = roomName.trim();
    if (!cleanName) {
      pushToast("warning", "Укажите название комнаты");
      return;
    }
    setCreatingRole(asRole);
    try {
      const { roomId } = await createRoomRequest({
        name: cleanName,
        password: roomPassword,
        asRole,
        packFile,
      });
      setShowCreate(false);
      setRoomName("");
      setRoomPassword("");
      setPackFile(null);
      setView({ page: "room", roomId });
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Не удалось создать комнату");
    } finally {
      setCreatingRole(null);
    }
  };

  const loadRoomList = async () => {
    setLoadingRooms(true);
    try {
      const list = await fetchRooms();
      setRooms(list);
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Ошибка загрузки серверов");
    } finally {
      setLoadingRooms(false);
    }
  };

  const openServerBrowser = () => {
    setSelectedRoom(null);
    setJoinPassword("");
    setPasswordUnlocked(false);
    setShowServers(true);
    loadRoomList();
  };

  const openRoomDetail = async (roomId: string) => {
    try {
      const detail = await fetchRoomDetail(roomId);
      setSelectedRoom(detail);
      setJoinPassword("");
      setPasswordUnlocked(!detail.hasPassword);
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Комната недоступна");
    }
  };

  const handleJoinRoom = async (asRole: "host" | "player") => {
    if (!selectedRoom) return;
    setJoiningRole(asRole);
    try {
      await joinRoomRequest(selectedRoom.id, joinPassword, asRole);
      setShowServers(false);
      setView({ page: "room", roomId: selectedRoom.id });
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Ошибка входа");
    } finally {
      setJoiningRole(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Navbar */}
      <header className="w-full max-w-6xl mx-auto px-4 pt-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 font-black text-slate-950 text-lg">
            TF
          </div>
          <div>
            <div className="text-lg font-black tracking-tight text-white">THE FLOOR</div>
            <div className="text-xs text-slate-400 -mt-0.5">Интеллектуальная командная дуэль</div>
          </div>
        </div>

        <button
          onClick={() => setView({ page: "editor" })}
          className="flex items-center gap-2 px-4 py-2 rounded-xl floor-glass hover:border-cyan-400/50 text-sm font-medium text-slate-100 transition cursor-pointer"
        >
          <Package className="w-4 h-4 text-cyan-400" />
          Редактор пакетов
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Hero & Actions */}
        <section className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 text-cyan-300 text-xs font-semibold">
            Быстрые дуэли 45 секунд • Редактор тем • Работает на Bun
          </div>
          <h1 className="text-4xl sm:text-6xl font-black tracking-tight leading-[1.06] text-white">
            Захватите{" "}
            <span className="bg-gradient-to-r from-cyan-400 via-sky-400 to-violet-400 bg-clip-text text-transparent">
              игровой пол
            </span>
          </h1>
          <p className="text-slate-300 text-base sm:text-lg max-w-xl leading-relaxed">
            Две команды, один ведущий и напряжение до последней секунды. Выбирайте темы, выдвигайте
            игроков, баньте коварные категории и побеждайте по времени!
          </p>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-2.5 px-6 py-3.5 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-base shadow-xl shadow-cyan-500/25 transition cursor-pointer"
            >
              <PlusCircle className="w-5 h-5" />
              Создать комнату
            </button>
            <button
              onClick={openServerBrowser}
              className="flex items-center gap-2.5 px-6 py-3.5 rounded-2xl floor-glass hover:border-slate-500 text-white font-semibold text-base transition cursor-pointer"
            >
              <LogIn className="w-5 h-5 text-cyan-400" />
              Войти в комнату
            </button>
          </div>
        </section>

        {/* Profile Card */}
        <section className="lg:col-span-5">
          <div className="floor-card rounded-3xl p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Ваш профиль</h2>
              {profile && (
                <span className="text-xs text-slate-400">
                  Побед: <strong className="text-emerald-400">{profile.wins}</strong> • Игр:{" "}
                  <strong className="text-slate-200">{profile.gamesPlayed}</strong>
                </span>
              )}
            </div>

            <div className="flex items-center gap-4">
              <div className="relative group">
                <Avatar
                  name={nameInput || profile?.name || "?"}
                  src={profile?.avatarUrl}
                  size="xl"
                  ringClass="ring-2 ring-cyan-500/40"
                />
                <button
                  onClick={() => avatarInputRef.current?.click()}
                  className="absolute inset-0 rounded-full bg-slate-950/60 opacity-0 group-hover:opacity-100 flex items-center justify-center transition cursor-pointer"
                  title="Сменить аватарку"
                >
                  <Camera className="w-5 h-5 text-white" />
                </button>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    handleAvatarChange(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>

              <div className="flex-1 space-y-1.5">
                <button
                  onClick={() => avatarInputRef.current?.click()}
                  className="text-sm font-medium text-cyan-400 hover:text-cyan-300 transition cursor-pointer"
                >
                  {profile?.avatarUrl ? "Поменять аватарку" : "Загрузить аватарку"}
                </button>
                <p className="text-xs text-slate-400">Автоматически сжимается в WebP</p>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-300">Имя игрока</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={nameInput}
                  maxLength={24}
                  onChange={(e) => setNameInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
                  placeholder="Введите имя..."
                  className="flex-1 rounded-xl bg-slate-950/70 border border-slate-700/80 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 transition"
                />
                <button
                  onClick={handleSaveName}
                  disabled={savingProfile}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Check className="w-4 h-4 text-emerald-400" />
                  Сохранить
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Create Room Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="floor-card rounded-3xl w-full max-w-lg p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-bold text-white">Создание комнаты</h3>
              <button
                onClick={() => setShowCreate(false)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Название комнаты
                </label>
                <input
                  type="text"
                  maxLength={48}
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="Например: Вечерний турнир"
                  className="w-full rounded-xl bg-slate-950/70 border border-slate-700 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Пароль (необязательно)
                </label>
                <input
                  type="password"
                  value={roomPassword}
                  onChange={(e) => setRoomPassword(e.target.value)}
                  placeholder="Оставьте пустым для открытой комнаты"
                  className="w-full rounded-xl bg-slate-950/70 border border-slate-700 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Пакет тем (.zip)
                </label>
                <label className="flex items-center gap-3 rounded-xl border border-dashed border-slate-600 hover:border-cyan-400/70 bg-slate-950/40 px-4 py-3.5 cursor-pointer transition">
                  <Upload className="w-5 h-5 text-cyan-400 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-200 truncate">
                      {packFile ? packFile.name : "Загрузить свой пакет (.zip)"}
                    </div>
                    <div className="text-xs text-slate-400">
                      {packFile
                        ? `${(packFile.size / 1024 / 1024).toFixed(2)} МБ`
                        : "Если не загружать — запустится встроенный демо-пак"}
                    </div>
                  </div>
                  <input
                    type="file"
                    accept=".zip,application/zip"
                    className="hidden"
                    onChange={(e) => setPackFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <button
                onClick={() => handleCreateRoom("player")}
                disabled={creatingRole !== null}
                className="flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm transition cursor-pointer disabled:opacity-50"
              >
                <Gamepad2 className="w-4 h-4 text-emerald-400" />
                {creatingRole === "player" ? "Создаём..." : "Войти как игрок"}
              </button>
              <button
                onClick={() => handleCreateRoom("host")}
                disabled={creatingRole !== null}
                className="flex items-center justify-center gap-2 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold text-sm transition cursor-pointer disabled:opacity-50"
              >
                <Crown className="w-4 h-4" />
                {creatingRole === "host" ? "Создаём..." : "Войти как ведущий"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Server Browser Modal */}
      {showServers && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="floor-card rounded-3xl w-full max-w-2xl max-h-[85vh] flex flex-col p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2">
                {selectedRoom && (
                  <button
                    onClick={() => setSelectedRoom(null)}
                    className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
                <h3 className="text-xl font-bold text-white">
                  {selectedRoom ? selectedRoom.name : "Список комнат"}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {!selectedRoom && (
                  <button
                    onClick={loadRoomList}
                    className="p-2 rounded-lg hover:bg-slate-800 text-slate-300 cursor-pointer"
                    title="Обновить список"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingRooms ? "animate-spin" : ""}`} />
                  </button>
                )}
                <button
                  onClick={() => setShowServers(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-4">
              {!selectedRoom ? (
                rooms.length === 0 ? (
                  <div className="text-center py-14 text-slate-400">
                    {loadingRooms ? "Загрузка серверов..." : "Активных комнат пока нет. Создайте первую!"}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {rooms.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => openRoomDetail(r.id)}
                        className="w-full text-left rounded-2xl border border-slate-800 bg-slate-950/60 hover:border-cyan-500/50 hover:bg-slate-900/80 p-4 flex items-center justify-between gap-4 transition cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-white truncate">{r.name}</span>
                            {r.hasPassword && <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                          </div>
                          <div className="text-xs text-slate-400 mt-0.5 truncate">
                            Пак: {r.packName} • {PHASE_LABELS[r.phase] ?? r.phase}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 text-xs">
                          <span className="flex items-center gap-1 text-slate-300">
                            <Users className="w-4 h-4 text-cyan-400" />
                            {r.memberCount}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full font-medium ${
                              r.hasHost
                                ? "bg-amber-500/15 text-amber-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {r.hasHost ? "Есть ведущий" : "Без ведущего"}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                    <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
                      <div className="text-xs text-slate-400">Пак</div>
                      <div className="font-semibold text-white truncate mt-0.5">{selectedRoom.packName}</div>
                    </div>
                    <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
                      <div className="text-xs text-slate-400">Тем в паке</div>
                      <div className="font-semibold text-white mt-0.5">{selectedRoom.themeCount}</div>
                    </div>
                    <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-3">
                      <div className="text-xs text-slate-400">Статус</div>
                      <div className="font-semibold text-cyan-300 mt-0.5">
                        {PHASE_LABELS[selectedRoom.phase] ?? selectedRoom.phase}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                      Участники в комнате ({selectedRoom.members.length})
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {selectedRoom.members.map((m) => (
                        <div
                          key={m.userId}
                          className="flex items-center gap-2 rounded-full bg-slate-900 border border-slate-700/80 pl-1 pr-3 py-1 text-xs"
                        >
                          <Avatar name={m.name} src={m.avatarUrl} size="sm" />
                          <span className="text-slate-100 font-medium">{m.name}</span>
                          {m.seat === "host" && <Crown className="w-3.5 h-3.5 text-amber-400" />}
                        </div>
                      ))}
                    </div>
                  </div>

                  {selectedRoom.banned ? (
                    <div className="flex items-center gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-rose-200 text-sm">
                      <ShieldAlert className="w-5 h-5 shrink-0" />
                      Вы забанены в этой комнате и не можете в неё войти.
                    </div>
                  ) : (
                    <div className="space-y-4 pt-2 border-t border-slate-800">
                      {selectedRoom.hasPassword && !passwordUnlocked && (
                        <div className="space-y-2">
                          <label className="block text-xs font-medium text-slate-300">
                            Введите пароль комнаты
                          </label>
                          <div className="flex gap-2">
                            <input
                              type="password"
                              value={joinPassword}
                              onChange={(e) => setJoinPassword(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && joinPassword.length > 0) {
                                  setPasswordUnlocked(true);
                                }
                              }}
                              placeholder="Пароль..."
                              className="flex-1 rounded-xl bg-slate-950/70 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-400"
                            />
                            <button
                              onClick={() => {
                                if (!joinPassword) {
                                  pushToast("warning", "Введите пароль");
                                  return;
                                }
                                setPasswordUnlocked(true);
                              }}
                              className="px-4 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-sm cursor-pointer"
                            >
                              Подтвердить
                            </button>
                          </div>
                        </div>
                      )}

                      {(!selectedRoom.hasPassword || passwordUnlocked) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <button
                            onClick={() => handleJoinRoom("player")}
                            disabled={joiningRole !== null}
                            className="flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm transition cursor-pointer disabled:opacity-50"
                          >
                            <Gamepad2 className="w-4 h-4 text-emerald-400" />
                            {joiningRole === "player" ? "Входим..." : "Войти как игрок"}
                          </button>
                          <button
                            onClick={() => handleJoinRoom("host")}
                            disabled={joiningRole !== null || selectedRoom.hasHost}
                            title={selectedRoom.hasHost ? "Ведущий уже в комнате" : ""}
                            className="flex items-center justify-center gap-2 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-bold text-sm transition cursor-pointer disabled:opacity-40"
                          >
                            <Crown className="w-4 h-4" />
                            {joiningRole === "host" ? "Входим..." : "Войти как ведущий"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
