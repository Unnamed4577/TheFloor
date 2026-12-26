import type { QuestionImageDTO } from "@thefloor/shared";

/**
 * Lazy per-theme image cache stored as Blob ObjectURLs.
 * Only the currently selected theme is fetched.
 * After the theme ends (or is banned), evictTheme() revokes all ObjectURLs immediately
 * so browser RAM stays clean.
 */
class ThemeImageCache {
  private byTheme = new Map<string, Map<string, string>>(); // themeId -> (originalUrl -> objectUrl)
  private inFlight = new Map<string, Promise<void>>();

  getUrl(themeId: string, originalUrl: string): string | null {
    return this.byTheme.get(themeId)?.get(originalUrl) ?? null;
  }

  async preloadTheme(themeId: string, images: QuestionImageDTO[]): Promise<void> {
    if (!this.byTheme.has(themeId)) {
      this.byTheme.set(themeId, new Map());
    }
    const themeMap = this.byTheme.get(themeId)!;

    await Promise.all(
      images.map(async (img) => {
        if (themeMap.has(img.url)) return;
        const key = `${themeId}:${img.url}`;
        const existing = this.inFlight.get(key);
        if (existing) return existing;

        const job = (async () => {
          try {
            const res = await fetch(img.url, { credentials: "include" });
            if (!res.ok) return;
            const blob = await res.blob();
            // Double-check the theme wasn't evicted while fetching
            const currentMap = this.byTheme.get(themeId);
            if (!currentMap) return;
            const objectUrl = URL.createObjectURL(blob);
            currentMap.set(img.url, objectUrl);
          } catch {
            // Silently ignore; img element can still fallback to network URL if active
          } finally {
            this.inFlight.delete(key);
          }
        })();

        this.inFlight.set(key, job);
        await job;
      })
    );
  }

  evictTheme(themeId: string): void {
    const themeMap = this.byTheme.get(themeId);
    if (!themeMap) return;
    for (const objectUrl of themeMap.values()) {
      URL.revokeObjectURL(objectUrl);
    }
    themeMap.clear();
    this.byTheme.delete(themeId);
  }

  clearAll(): void {
    for (const themeId of Array.from(this.byTheme.keys())) {
      this.evictTheme(themeId);
    }
  }
}

export const themeImageCache = new ThemeImageCache();
