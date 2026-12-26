import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";

// Load secret from env or generate ephemeral strong secret for local runs
const SESSION_SECRET = process.env.SESSION_SECRET || randomBytes(32).toString("hex");
export const SESSION_COOKIE_NAME = "thefloor_sid";

export function hashIp(ip: string): string {
  return createHmac("sha256", SESSION_SECRET).update(ip).digest("hex").slice(0, 24);
}

export function signToken(userId: string): string {
  const sig = createHmac("sha256", SESSION_SECRET).update(userId).digest("base64url");
  return `${userId}.${sig}`;
}

export function verifyToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const userId = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(userId)) return null;

  const expected = createHmac("sha256", SESSION_SECRET).update(userId).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  if (!timingSafeEqual(a, b)) return null;
  return userId;
}

export function generateId(bytes = 12): string {
  return randomBytes(bytes).toString("base64url");
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export function buildSessionCookieHeader(userId: string, secure: boolean): string {
  const token = signToken(userId);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${60 * 60 * 24 * 365}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

/** Simple in-memory sliding-window rate limiter */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(private maxRequests: number, private windowMs: number) {}

  allow(key: string): boolean {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= this.maxRequests) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    return true;
  }

  cleanup(): void {
    const cutoff = Date.now() - this.windowMs;
    for (const [key, list] of this.hits.entries()) {
      const kept = list.filter((t) => t > cutoff);
      if (kept.length === 0) this.hits.delete(key);
      else this.hits.set(key, kept);
    }
  }
}
