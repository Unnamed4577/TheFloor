import { create } from "zustand";
import type {
  ClientWSMessage,
  RoomSeat,
  RoomStateDTO,
  ServerWSMessage,
  TeamId,
  UserProfile,
} from "@thefloor/shared";
import { themeImageCache } from "../lib/imageCache";

export interface ToastItem {
  id: string;
  level: "info" | "success" | "warning" | "error";
  message: string;
}

export type AppView =
  | { page: "home" }
  | { page: "editor" }
  | { page: "room"; roomId: string };

interface AppStore {
  view: AppView;
  profile: UserProfile | null;
  profileLoaded: boolean;
  toasts: ToastItem[];

  // Active room WS state
  roomState: RoomStateDTO | null;
  you: { userId: string; seat: RoomSeat; isAdmin: boolean } | null;
  wsConnected: boolean;
  kickedReason: string | null;
  /** Bumps when lazy theme images finish preloading */
  imageCacheVersion: number;

  // Actions
  setView: (view: AppView) => void;
  setProfile: (profile: UserProfile) => void;
  pushToast: (level: ToastItem["level"], message: string) => void;
  dismissToast: (id: string) => void;
  connectRoom: (roomId: string) => void;
  disconnectRoom: () => void;
  sendWS: (msg: ClientWSMessage) => void;
}

let activeSocket: WebSocket | null = null;
let activeRoomId: string | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;

function clearSocket(sendLeave = false) {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
  if (activeSocket) {
    try {
      if (sendLeave && activeSocket.readyState === WebSocket.OPEN) {
        activeSocket.send(JSON.stringify({ type: "leave_room" }));
      }
      activeSocket.close(1000, "Leaving room");
    } catch {
      // ignore
    }
    activeSocket = null;
  }
  activeRoomId = null;
}

export const useAppStore = create<AppStore>((set, get) => ({
  view: { page: "home" },
  profile: null,
  profileLoaded: false,
  toasts: [],
  roomState: null,
  you: null,
  wsConnected: false,
  kickedReason: null,
  imageCacheVersion: 0,

  setView: (view) => {
    const prev = get().view;
    if (prev.page === "room" && view.page !== "room") {
      get().disconnectRoom();
    }
    if (view.page === "room") {
      window.location.hash = `#/room/${encodeURIComponent(view.roomId)}`;
    } else if (view.page === "editor") {
      window.location.hash = "#/editor";
    } else {
      window.location.hash = "";
    }
    set({ view });
  },

  setProfile: (profile) => set({ profile, profileLoaded: true }),

  pushToast: (level, message) => {
    const id = Math.random().toString(36).slice(2, 10);
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, level, message }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 4500);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  connectRoom: (roomId) => {
    // Reuse socket if already connecting/open to the exact same room (prevents React StrictMode double-mount WS aborts)
    if (
      activeSocket &&
      activeRoomId === roomId &&
      (activeSocket.readyState === WebSocket.CONNECTING || activeSocket.readyState === WebSocket.OPEN)
    ) {
      return;
    }

    clearSocket(false);
    set({ roomState: null, you: null, wsConnected: false, kickedReason: null });

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws?roomId=${encodeURIComponent(roomId)}`);
    activeSocket = ws;
    activeRoomId = roomId;

    ws.onopen = () => {
      if (activeSocket !== ws) return;
      set({ wsConnected: true });
      pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping", t: Date.now() }));
        }
      }, 20_000);
    };

    ws.onmessage = (ev) => {
      if (activeSocket !== ws) return;
      let msg: ServerWSMessage;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }

      if (msg.type === "room_state") {
        set({ roomState: msg.state, you: msg.you });
        // Lazy preload ONLY the currently selected theme's images
        const duel = msg.state.duel;
        if (duel && duel.preloadImages.length > 0) {
          themeImageCache.preloadTheme(duel.themeId, duel.preloadImages).then(() => {
            set((s) => ({ imageCacheVersion: s.imageCacheVersion + 1 }));
          });
        }
        return;
      }

      if (msg.type === "timer_tick") {
        const cur = get().roomState;
        if (!cur || !cur.duel) return;
        set({
          roomState: {
            ...cur,
            duel: {
              ...cur.duel,
              leftTimeMs: msg.leftTimeMs,
              rightTimeMs: msg.rightTimeMs,
              activeTurn: msg.activeTurn as TeamId,
              isPaused: msg.isPaused,
              passUntilMs: msg.passUntilMs,
              serverNow: msg.serverNow,
            },
          },
        });
        return;
      }

      if (msg.type === "theme_cleanup") {
        themeImageCache.evictTheme(msg.themeId);
        set((s) => ({ imageCacheVersion: s.imageCacheVersion + 1 }));
        return;
      }

      if (msg.type === "toast") {
        get().pushToast(msg.level, msg.message);
        return;
      }

      if (msg.type === "error") {
        get().pushToast("error", msg.message);
        return;
      }

      if (msg.type === "kicked" || msg.type === "banned") {
        set({ kickedReason: msg.reason, wsConnected: false });
        themeImageCache.clearAll();
        return;
      }
    };

    ws.onclose = () => {
      if (activeSocket !== ws) return;
      set({ wsConnected: false });
    };
  },

  disconnectRoom: () => {
    clearSocket(true);
    themeImageCache.clearAll();
    set({ roomState: null, you: null, wsConnected: false, kickedReason: null });
  },

  sendWS: (msg) => {
    if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
      activeSocket.send(JSON.stringify(msg));
    }
  },
}));
