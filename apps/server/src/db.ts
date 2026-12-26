import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { UserProfile } from "@thefloor/shared";

const dataDir = path.resolve(import.meta.dir, "../data");
mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "thefloor.sqlite"), { create: true });
db.exec("PRAGMA journal_mode = WAL;");
db.exec(`
  CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    avatar_url TEXT,
    wins INTEGER NOT NULL DEFAULT 0,
    games_played INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
`);

const getProfileStmt = db.prepare(
  "SELECT id, name, avatar_url as avatarUrl, wins, games_played as gamesPlayed FROM profiles WHERE id = ?"
);
const upsertProfileStmt = db.prepare(`
  INSERT INTO profiles (id, name, avatar_url, updated_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name,
    avatar_url = COALESCE(excluded.avatar_url, profiles.avatar_url),
    updated_at = excluded.updated_at
`);
const clearAvatarStmt = db.prepare("UPDATE profiles SET avatar_url = NULL, updated_at = ? WHERE id = ?");
const incWinStmt = db.prepare(
  "UPDATE profiles SET wins = wins + 1, games_played = games_played + 1, updated_at = ? WHERE id = ?"
);
const incGameStmt = db.prepare(
  "UPDATE profiles SET games_played = games_played + 1, updated_at = ? WHERE id = ?"
);

export function getOrCreateProfile(userId: string): UserProfile {
  const existing = getProfileStmt.get(userId) as UserProfile | null;
  if (existing) return existing;

  const defaultName = `Игрок_${userId.slice(0, 4).toUpperCase()}`;
  upsertProfileStmt.run(userId, defaultName, null, Date.now());
  return {
    id: userId,
    name: defaultName,
    avatarUrl: null,
    wins: 0,
    gamesPlayed: 0,
  };
}

export function updateProfile(userId: string, name: string, avatarDataUrl?: string | null): UserProfile {
  const now = Date.now();
  if (avatarDataUrl === "") {
    upsertProfileStmt.run(userId, name, null, now);
    clearAvatarStmt.run(now, userId);
  } else if (avatarDataUrl === undefined || avatarDataUrl === null) {
    upsertProfileStmt.run(userId, name, null, now);
  } else {
    upsertProfileStmt.run(userId, name, avatarDataUrl, now);
  }
  return getOrCreateProfile(userId);
}

export function recordGameResult(winnerUserIds: string[], participantUserIds: string[]): void {
  const now = Date.now();
  const winnerSet = new Set(winnerUserIds);
  const tx = db.transaction(() => {
    for (const id of participantUserIds) {
      if (winnerSet.has(id)) {
        incWinStmt.run(now, id);
      } else {
        incGameStmt.run(now, id);
      }
    }
  });
  tx();
}
