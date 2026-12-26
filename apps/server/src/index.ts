import { Hono } from "hono";
import { cors } from "hono/cors";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  GAME_CONSTANTS,
  clientWSMessageSchema,
  joinRoomSchema,
  profileUpdateSchema,
  proxyImageSchema,
} from "@thefloor/shared";
import { getOrCreateProfile, updateProfile } from "./db";
import { safeFetchImage } from "./imageProxy";
import { loadDemoPack, loadPackFromZip } from "./packLoader";
import { RoomManager, type WSClientData } from "./roomManager";
import {
  RateLimiter,
  SESSION_COOKIE_NAME,
  buildSessionCookieHeader,
  generateId,
  hashIp,
  parseCookies,
  verifyToken,
} from "./security";
import { cleanupOrphanedRoomDirs, deleteRoomDir, getRoomImagePath } from "./storage";

// Cleanup temp room image directories left from previous runs
cleanupOrphanedRoomDirs();

const PORT = Number(process.env.PORT || 3001);
const IS_PROD = process.env.NODE_ENV === "production";
const WEB_DIST_DIR = path.resolve(import.meta.dir, "../../web/dist");

const roomManager = new RoomManager();
const createRoomLimiter = new RateLimiter(10, 60_000);
const joinLimiter = new RateLimiter(30, 60_000);
const proxyLimiter = new RateLimiter(60, 60_000);
const wsMsgLimiter = new RateLimiter(40, 2_000);

setInterval(() => {
  createRoomLimiter.cleanup();
  joinLimiter.cleanup();
  proxyLimiter.cleanup();
  wsMsgLimiter.cleanup();
}, 60_000);

function getClientIp(req: Request, fallback = "127.0.0.1"): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    fallback
  );
}

function getOrIssueUserId(req: Request): { userId: string; isNew: boolean } {
  const cookies = parseCookies(req.headers.get("cookie"));
  const verified = verifyToken(cookies[SESSION_COOKIE_NAME]);
  if (verified) return { userId: verified, isNew: false };
  return { userId: generateId(16), isNew: true };
}

const app = new Hono();

// Security headers
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Frame-Options", "DENY");
});

if (!IS_PROD) {
  app.use(
    "/api/*",
    cors({
      origin: (origin) => origin || "http://localhost:5173",
      credentials: true,
    })
  );
}

// Health check
app.get("/api/health", (c) => c.json({ ok: true, rooms: roomManager.getRoomCount() }));

// Profile get
app.get("/api/profile", (c) => {
  const { userId, isNew } = getOrIssueUserId(c.req.raw);
  const profile = getOrCreateProfile(userId);
  if (isNew) {
    c.header("Set-Cookie", buildSessionCookieHeader(userId, IS_PROD));
  }
  return c.json({ profile });
});

// Profile update
app.put("/api/profile", async (c) => {
  const { userId, isNew } = getOrIssueUserId(c.req.raw);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Некорректный JSON" }, 400);
  }
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message ?? "Ошибка валидации" }, 400);
  }
  const profile = updateProfile(userId, parsed.data.name, parsed.data.avatarDataUrl);
  if (isNew) {
    c.header("Set-Cookie", buildSessionCookieHeader(userId, IS_PROD));
  }
  return c.json({ profile });
});

// List all rooms
app.get("/api/rooms", (c) => {
  return c.json({ rooms: roomManager.listRooms() });
});

// Room detail
app.get("/api/rooms/:id", (c) => {
  const { userId, isNew } = getOrIssueUserId(c.req.raw);
  const ipHash = hashIp(getClientIp(c.req.raw));
  const detail = roomManager.getRoomDetail(c.req.param("id"), userId, ipHash);
  if (!detail) return c.json({ error: "Комната не найдена" }, 404);
  if (isNew) {
    c.header("Set-Cookie", buildSessionCookieHeader(userId, IS_PROD));
  }
  return c.json({ room: detail });
});

// Create room (multipart/form-data: name, password, asRole, optional pack zip)
app.post("/api/rooms", async (c) => {
  const ipHash = hashIp(getClientIp(c.req.raw));
  if (!createRoomLimiter.allow(ipHash)) {
    return c.json({ error: "Слишком много попыток создания комнаты. Подождите минуту." }, 429);
  }
  if (roomManager.getRoomCount() >= GAME_CONSTANTS.MAX_ROOMS) {
    return c.json({ error: "Достигнут лимит активных комнат на сервере" }, 503);
  }

  const { userId, isNew } = getOrIssueUserId(c.req.raw);
  const profile = getOrCreateProfile(userId);

  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return c.json({ error: "Ожидается multipart/form-data" }, 400);
  }

  const name = String(form.get("name") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const asRoleRaw = String(form.get("asRole") ?? "player");
  const asRole: "host" | "player" = asRoleRaw === "host" ? "host" : "player";

  if (!name || name.length > GAME_CONSTANTS.MAX_ROOM_NAME_LEN) {
    return c.json({ error: `Введите название комнаты (1–${GAME_CONSTANTS.MAX_ROOM_NAME_LEN} симв.)` }, 400);
  }
  if (password.length > 128) {
    return c.json({ error: "Пароль слишком длинный" }, 400);
  }

  const roomId = roomManager.generateRoomId();
  const packFile = form.get("pack");

  try {
    const pack =
      packFile instanceof File && packFile.size > 0
        ? await loadPackFromZip(roomId, new Uint8Array(await packFile.arrayBuffer()))
        : await loadDemoPack(roomId);

    const room = await roomManager.createRoom({
      roomId,
      name,
      password,
      pack,
      creator: { userId, name: profile.name, avatarUrl: profile.avatarUrl, ipHash },
      creatorRole: asRole,
    });

    if (isNew) {
      c.header("Set-Cookie", buildSessionCookieHeader(userId, IS_PROD));
    }
    return c.json({ roomId: room.id, asRole }, 201);
  } catch (err) {
    deleteRoomDir(roomId);
    const message = err instanceof Error ? err.message : "Ошибка загрузки пака";
    return c.json({ error: message }, 400);
  }
});

// Join room (verify password + reserve seat)
app.post("/api/rooms/:id/join", async (c) => {
  const ipHash = hashIp(getClientIp(c.req.raw));
  if (!joinLimiter.allow(ipHash)) {
    return c.json({ error: "Слишком много попыток входа. Подождите минуту." }, 429);
  }

  const { userId, isNew } = getOrIssueUserId(c.req.raw);
  const profile = getOrCreateProfile(userId);

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Некорректный JSON" }, 400);
  }
  const parsed = joinRoomSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Некорректные данные входа" }, 400);
  }

  const res = await roomManager.authorizeJoin({
    roomId: c.req.param("id"),
    userId,
    name: profile.name,
    avatarUrl: profile.avatarUrl,
    ipHash,
    password: parsed.data.password,
    asRole: parsed.data.asRole,
  });

  if (isNew) {
    c.header("Set-Cookie", buildSessionCookieHeader(userId, IS_PROD));
  }
  if (!res.ok) {
    return c.json({ error: res.message, code: res.code }, res.status as 400 | 401 | 403 | 404 | 409);
  }
  return c.json({ ok: true, seat: res.seat });
});

// Serve active theme image directly from temp disk via Bun.file() (zero-copy sendfile on Linux)
app.get("/api/rooms/:roomId/images/:themeId/:fileName", (c) => {
  const { userId } = getOrIssueUserId(c.req.raw);
  const roomId = c.req.param("roomId");
  const themeId = c.req.param("themeId");
  const fileName = c.req.param("fileName");

  if (!roomManager.canAccessImage(roomId, themeId, userId)) {
    return c.json({ error: "Нет доступа к изображению" }, 403);
  }
  if (!roomManager.getQuestionFileName(roomId, themeId, fileName)) {
    return c.json({ error: "Файл не найден" }, 404);
  }

  let absPath: string;
  try {
    absPath = getRoomImagePath(roomId, themeId, fileName);
  } catch {
    return c.json({ error: "Некорректный путь" }, 400);
  }

  const file = Bun.file(absPath);
  if (file.size === 0) {
    return c.json({ error: "Файл не найден" }, 404);
  }

  return new Response(file, {
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

// SSRF-safe image proxy for Pack Editor URL auto-download
app.post("/api/proxy-image", async (c) => {
  const ipHash = hashIp(getClientIp(c.req.raw));
  if (!proxyLimiter.allow(ipHash)) {
    return c.json({ error: "Слишком много запросов. Подождите немного." }, 429);
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Некорректный JSON" }, 400);
  }
  const parsed = proxyImageSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Некорректный URL картинки" }, 400);
  }

  try {
    const { bytes, contentType } = await safeFetchImage(parsed.data.url);
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    const code = err instanceof Error ? err.message : "FETCH_FAILED";
    const status = code === "BLOCKED_HOST" || code === "INVALID_PROTOCOL" ? 403 : 422;
    return c.json(
      {
        error:
          "Сайт заблокировал прямое скачивание картинки. Нажмите на картинку правой кнопкой мыши (ПКМ → Копировать картинку) и вставьте её через Ctrl+V прямо в блок.",
        code,
      },
      status
    );
  }
});

// Serve built frontend in production
if (IS_PROD && existsSync(WEB_DIST_DIR)) {
  app.get("*", async (c) => {
    const reqPath = c.req.path === "/" ? "/index.html" : c.req.path;
    const candidate = path.resolve(WEB_DIST_DIR, "." + reqPath);
    if (candidate.startsWith(WEB_DIST_DIR + path.sep) && existsSync(candidate)) {
      const file = Bun.file(candidate);
      return new Response(file);
    }
    const indexHtml = path.join(WEB_DIST_DIR, "index.html");
    return new Response(Bun.file(indexHtml), {
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  });
}

const server = Bun.serve<WSClientData>({
  port: PORT,
  fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname === "/ws") {
      const roomId = url.searchParams.get("roomId") || "";
      const { userId } = getOrIssueUserId(req);
      const ipHash = hashIp(getClientIp(req, srv.requestIP(req)?.address || "127.0.0.1"));
      const ok = srv.upgrade(req, { data: { roomId, userId, ipHash } });
      if (ok) return undefined;
      return new Response("WebSocket upgrade failed", { status: 400 });
    }
    return app.fetch(req);
  },
  websocket: {
    open(ws) {
      roomManager.attachWS(ws);
    },
    message(ws, message) {
      if (!wsMsgLimiter.allow(ws.data.userId)) return;
      if (typeof message !== "string") return;
      let raw: unknown;
      try {
        raw = JSON.parse(message);
      } catch {
        return;
      }
      const parsed = clientWSMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      roomManager.handleMessage(ws, parsed.data);
    },
    close(ws) {
      roomManager.detachWS(ws);
    },
  },
});

console.log(`🚀 The Floor server listening on http://localhost:${server.port} (${IS_PROD ? "prod" : "dev"})`);

process.on("SIGINT", () => {
  roomManager.destroy();
  process.exit(0);
});
process.on("SIGTERM", () => {
  roomManager.destroy();
  process.exit(0);
});
