import type { RoomDetailDTO, RoomListItemDTO, UserProfile } from "@thefloor/shared";

export async function fetchProfile(): Promise<UserProfile> {
  const res = await fetch("/api/profile", { credentials: "include" });
  if (!res.ok) throw new Error("Не удалось загрузить профиль");
  const data = await res.json();
  return data.profile;
}

export async function saveProfile(payload: {
  name: string;
  avatarDataUrl?: string | null;
}): Promise<UserProfile> {
  const res = await fetch("/api/profile", {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Не удалось сохранить профиль");
  return data.profile;
}

export async function fetchRooms(): Promise<RoomListItemDTO[]> {
  const res = await fetch("/api/rooms", { credentials: "include" });
  if (!res.ok) throw new Error("Не удалось получить список комнат");
  const data = await res.json();
  return data.rooms;
}

export async function fetchRoomDetail(roomId: string): Promise<RoomDetailDTO> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}`, {
    credentials: "include",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Комната не найдена");
  return data.room;
}

export async function createRoomRequest(params: {
  name: string;
  password: string;
  asRole: "host" | "player";
  packFile: File | null;
}): Promise<{ roomId: string; asRole: "host" | "player" }> {
  const form = new FormData();
  form.append("name", params.name);
  form.append("password", params.password);
  form.append("asRole", params.asRole);
  if (params.packFile) {
    form.append("pack", params.packFile);
  }
  const res = await fetch("/api/rooms", {
    method: "POST",
    credentials: "include",
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Не удалось создать комнату");
  return data;
}

export async function joinRoomRequest(
  roomId: string,
  password: string,
  asRole: "host" | "player"
): Promise<{ ok: boolean; seat: string }> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/join`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password, asRole }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Не удалось войти в комнату");
  return data;
}

export async function proxyDownloadImage(url: string): Promise<Blob> {
  const res = await fetch("/api/proxy-image", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(
      data.error ||
        "Сайт заблокировал прямое скачивание картинки. Нажмите ПКМ → Копировать картинку и вставьте её через Ctrl+V прямо в блок."
    );
  }
  return await res.blob();
}
