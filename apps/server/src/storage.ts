import { mkdirSync, rmSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import os from "node:os";

export const TEMP_ROOMS_ROOT = path.join(os.tmpdir(), "floor-rooms");

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const SAFE_FILE_RE = /^[a-zA-Z0-9._-]{1,120}$/;

export function ensureTempRoot(): void {
  mkdirSync(TEMP_ROOMS_ROOT, { recursive: true });
}

/** Remove orphaned room folders left behind after a crash/restart */
export function cleanupOrphanedRoomDirs(): void {
  ensureTempRoot();
  try {
    for (const entry of readdirSync(TEMP_ROOMS_ROOT, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        rmSync(path.join(TEMP_ROOMS_ROOT, entry.name), { recursive: true, force: true });
      }
    }
  } catch (err) {
    console.warn("[storage] Failed to cleanup orphaned temp dirs:", err);
  }
}

export function getRoomDir(roomId: string): string {
  if (!SAFE_ID_RE.test(roomId)) {
    throw new Error("Invalid roomId");
  }
  const resolved = path.resolve(TEMP_ROOMS_ROOT, roomId);
  const rootResolved = path.resolve(TEMP_ROOMS_ROOT);
  if (!resolved.startsWith(rootResolved + path.sep)) {
    throw new Error("Path traversal blocked");
  }
  return resolved;
}

export function ensureRoomDir(roomId: string): string {
  const dir = getRoomDir(roomId);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function getRoomImagePath(roomId: string, themeId: string, fileName: string): string {
  if (!SAFE_ID_RE.test(roomId) || !SAFE_ID_RE.test(themeId) || !SAFE_FILE_RE.test(fileName)) {
    throw new Error("Invalid path segment");
  }
  if (fileName.includes("..")) {
    throw new Error("Path traversal blocked");
  }
  const roomDir = getRoomDir(roomId);
  const target = path.resolve(roomDir, themeId, fileName);
  if (!target.startsWith(roomDir + path.sep)) {
    throw new Error("Path traversal blocked");
  }
  return target;
}

export async function saveRoomImage(
  roomId: string,
  themeId: string,
  fileName: string,
  bytes: Uint8Array
): Promise<string> {
  const target = getRoomImagePath(roomId, themeId, fileName);
  mkdirSync(path.dirname(target), { recursive: true });
  await Bun.write(target, bytes);
  return target;
}

export function deleteRoomDir(roomId: string): void {
  try {
    const dir = getRoomDir(roomId);
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  } catch (err) {
    console.warn(`[storage] Failed to delete room dir ${roomId}:`, err);
  }
}
