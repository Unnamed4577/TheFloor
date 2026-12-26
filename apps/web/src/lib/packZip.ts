import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { packManifestSchema, type PackManifest } from "@thefloor/shared";
import { getExtFromMime, uid } from "./imageUtils";

export interface EditorQuestion {
  id: string;
  answer: string;
  blob: Blob | null;
  previewUrl: string | null;
  sizeBytes: number;
  mimeType: string;
  loading?: boolean;
  error?: string | null;
}

export interface EditorTheme {
  id: string;
  title: string;
  instruction: string;
  questions: EditorQuestion[];
}

export interface EditorPack {
  name: string;
  themes: EditorTheme[];
}

export async function exportPackToZip(pack: EditorPack): Promise<Blob> {
  const files: Record<string, Uint8Array> = {};
  const manifest: PackManifest = {
    version: 1,
    name: pack.name.trim(),
    createdAt: new Date().toISOString(),
    themes: [],
  };

  for (const theme of pack.themes) {
    const questionsManifest = [];
    for (const q of theme.questions) {
      if (!q.blob) throw new Error(`В теме «${theme.title}» есть блок без картинки`);
      const ext = getExtFromMime(q.mimeType || q.blob.type || "image/webp");
      const imagePath = `images/${q.id}.${ext}`;
      const bytes = new Uint8Array(await q.blob.arrayBuffer());
      files[imagePath] = bytes;
      questionsManifest.push({
        id: q.id,
        answer: q.answer.trim(),
        imagePath,
      });
    }
    manifest.themes.push({
      id: theme.id,
      title: theme.title.trim(),
      instruction: theme.instruction.trim(),
      questions: questionsManifest,
    });
  }

  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));
  // Images are already compressed, so store at level 0 for blazing fast export
  const zipped = zipSync(files, { level: 0 });
  return new Blob([zipped as unknown as BlobPart], { type: "application/zip" });
}

export async function importPackFromZip(file: File): Promise<EditorPack> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const files = unzipSync(buf);
  const manifestBytes = files["manifest.json"];
  if (!manifestBytes) throw new Error("В архиве не найден manifest.json");

  const parsed = packManifestSchema.safeParse(JSON.parse(strFromU8(manifestBytes)));
  if (!parsed.success) {
    throw new Error(`Некорректный формат пака: ${parsed.error.issues[0]?.message ?? "ошибка"}`);
  }

  const themes: EditorTheme[] = [];
  for (const t of parsed.data.themes) {
    const questions: EditorQuestion[] = [];
    for (const q of t.questions) {
      const imgBytes = files[q.imagePath];
      if (!imgBytes) throw new Error(`Не найдена картинка ${q.imagePath}`);
      const ext = q.imagePath.split(".").pop()?.toLowerCase() ?? "webp";
      const mime =
        ext === "png"
          ? "image/png"
          : ext === "jpg" || ext === "jpeg"
          ? "image/jpeg"
          : ext === "gif"
          ? "image/gif"
          : ext === "svg"
          ? "image/svg+xml"
          : "image/webp";
      const blob = new Blob([imgBytes as unknown as BlobPart], { type: mime });
      const previewUrl = URL.createObjectURL(blob);
      questions.push({
        id: q.id || uid("q"),
        answer: q.answer,
        blob,
        previewUrl,
        sizeBytes: blob.size,
        mimeType: mime,
      });
    }
    themes.push({
      id: t.id || uid("t"),
      title: t.title,
      instruction: t.instruction,
      questions,
    });
  }

  return {
    name: parsed.data.name,
    themes,
  };
}
