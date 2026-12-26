import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { GAME_CONSTANTS } from "@thefloor/shared";

function isPrivateIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:")) return true;
    if (lower.startsWith("::ffff:")) {
      return isPrivateIp(lower.slice(7));
    }
    return false;
  }
  return true;
}

function detectImageMime(bytes: Uint8Array, headerType: string | null): string | null {
  if (bytes.length >= 12) {
    // PNG
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    // JPEG
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    // GIF
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "image/gif";
    // WebP (RIFF....WEBP)
    if (
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
      return "image/webp";
    }
    // AVIF (ftypavif / ftypavis)
    if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
      const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
      if (brand === "avif" || brand === "avis") return "image/avif";
    }
  }
  // SVG fallback only if explicitly served as image/svg+xml
  if (headerType && headerType.toLowerCase().includes("image/svg+xml")) {
    return "image/svg+xml";
  }
  return null;
}

export async function safeFetchImage(rawUrl: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("INVALID_URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("INVALID_PROTOCOL");
  }

  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("BLOCKED_HOST");
  }

  // DNS resolution check to block SSRF to internal networks
  if (isIP(host)) {
    if (isPrivateIp(host)) throw new Error("BLOCKED_HOST");
  } else {
    const records = await lookup(host, { all: true });
    if (records.length === 0) throw new Error("HOST_NOT_FOUND");
    for (const rec of records) {
      if (isPrivateIp(rec.address)) throw new Error("BLOCKED_HOST");
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TheFloorImageFetcher/1.0",
        Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,image/*,*/*;q=0.8",
        Referer: parsed.origin + "/",
      },
    });

    if (!res.ok) {
      throw new Error(`REMOTE_STATUS_${res.status}`);
    }

    const lenHeader = res.headers.get("content-length");
    if (lenHeader && Number(lenHeader) > GAME_CONSTANTS.MAX_SINGLE_IMAGE_BYTES) {
      throw new Error("FILE_TOO_LARGE");
    }

    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength === 0) throw new Error("EMPTY_RESPONSE");
    if (buf.byteLength > GAME_CONSTANTS.MAX_SINGLE_IMAGE_BYTES) throw new Error("FILE_TOO_LARGE");

    const mime = detectImageMime(buf, res.headers.get("content-type"));
    if (!mime) throw new Error("NOT_AN_IMAGE");

    return { bytes: buf, contentType: mime };
  } finally {
    clearTimeout(timer);
  }
}
