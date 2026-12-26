import { unzipSync, strFromU8 } from "fflate";
import { packManifestSchema, GAME_CONSTANTS } from "@thefloor/shared";
import { saveRoomImage } from "./storage";
import { generateId } from "./security";

export interface LoadedQuestion {
  id: string;
  answer: string;
  fileName: string;
}

export interface LoadedTheme {
  id: string;
  title: string;
  instruction: string;
  questions: LoadedQuestion[];
}

export interface LoadedPack {
  name: string;
  themes: LoadedTheme[];
}

function getSafeExt(imagePath: string): string {
  const lower = imagePath.toLowerCase();
  if (lower.endsWith(".webp")) return ".webp";
  if (lower.endsWith(".png")) return ".png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return ".jpg";
  if (lower.endsWith(".gif")) return ".gif";
  if (lower.endsWith(".avif")) return ".avif";
  if (lower.endsWith(".svg")) return ".svg";
  return ".webp";
}

export async function loadPackFromZip(roomId: string, zipBytes: Uint8Array): Promise<LoadedPack> {
  if (zipBytes.byteLength > GAME_CONSTANTS.MAX_PACK_ARCHIVE_BYTES) {
    throw new Error("Архив пака превышает допустимый размер (150 МБ)");
  }

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(zipBytes);
  } catch {
    throw new Error("Не удалось распаковать ZIP-архив пака");
  }

  const manifestEntry = files["manifest.json"];
  if (!manifestEntry) {
    throw new Error("В архиве отсутствует файл manifest.json");
  }

  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(strFromU8(manifestEntry));
  } catch {
    throw new Error("manifest.json повреждён (некорректный JSON)");
  }

  const parsed = packManifestSchema.safeParse(rawManifest);
  if (!parsed.success) {
    throw new Error(`Некорректный формат пака: ${parsed.error.issues[0]?.message ?? "ошибка схемы"}`);
  }

  const manifest = parsed.data;
  const loadedThemes: LoadedTheme[] = [];

  for (const theme of manifest.themes) {
    const safeThemeId = theme.id;
    const loadedQuestions: LoadedQuestion[] = [];

    for (const q of theme.questions) {
      const imgBytes = files[q.imagePath];
      if (!imgBytes || imgBytes.byteLength === 0) {
        throw new Error(`Не найдена картинка ${q.imagePath} для темы «${theme.title}»`);
      }
      if (imgBytes.byteLength > GAME_CONSTANTS.MAX_SINGLE_IMAGE_BYTES) {
        throw new Error(`Картинка ${q.imagePath} превышает лимит 12 МБ`);
      }

      const ext = getSafeExt(q.imagePath);
      const fileName = `${q.id}${ext}`;
      await saveRoomImage(roomId, safeThemeId, fileName, imgBytes);

      loadedQuestions.push({
        id: q.id,
        answer: q.answer,
        fileName,
      });
    }

    loadedThemes.push({
      id: safeThemeId,
      title: theme.title,
      instruction: theme.instruction,
      questions: loadedQuestions,
    });
  }

  return {
    name: manifest.name,
    themes: loadedThemes,
  };
}

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function renderCardSvg(label: string, subtitle: string, bgA: string, bgB: string, accent: string): Uint8Array {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" width="960" height="600">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bgA}"/>
      <stop offset="100%" stop-color="${bgB}"/>
    </linearGradient>
    <radialGradient id="glow" cx="50%" cy="40%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="960" height="600" fill="url(#bg)"/>
  <rect width="960" height="600" fill="url(#glow)"/>
  <rect x="36" y="36" width="888" height="528" rx="32" fill="none" stroke="${accent}" stroke-opacity="0.35" stroke-width="3"/>
  <text x="480" y="215" text-anchor="middle" fill="${accent}" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="28" font-weight="700" letter-spacing="4">${escapeXml(subtitle.toUpperCase())}</text>
  <text x="480" y="340" text-anchor="middle" fill="#f8fafc" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="76" font-weight="900">${escapeXml(label)}</text>
  <text x="480" y="455" text-anchor="middle" fill="#94a3b8" font-family="Inter,Segoe UI,Arial,sans-serif" font-size="22">Демо-карточка • Загрузите свой ZIP-пак для реальных картинок</text>
</svg>`;
  return new TextEncoder().encode(svg);
}

/** Generates a lightweight built-in demo pack on temp disk if no custom ZIP is provided */
export async function loadDemoPack(roomId: string): Promise<LoadedPack> {
  const demoThemes: Array<{
    title: string;
    instruction: string;
    bgA: string;
    bgB: string;
    accent: string;
    items: Array<{ hint: string; answer: string }>;
  }> = [
    {
      title: "Столицы мира",
      instruction: "Назовите столицу по подсказке",
      bgA: "#0f172a",
      bgB: "#1e1b4b",
      accent: "#38bdf8",
      items: [
        { hint: "Эйфелева башня", answer: "Париж" },
        { hint: "Колизей", answer: "Рим" },
        { hint: "Саграда Фамилия", answer: "Барселона" },
        { hint: "Биг-Бен", answer: "Лондон" },
        { hint: "Акрополь", answer: "Афины" },
        { hint: "Бранденбургские ворота", answer: "Берлин" },
      ],
    },
    {
      title: "Космос",
      instruction: "Назовите космический объект",
      bgA: "#090d16",
      bgB: "#172554",
      accent: "#a78bfa",
      items: [
        { hint: "Красная планета", answer: "Марс" },
        { hint: "Планета с кольцами", answer: "Сатурн" },
        { hint: "Самая большая планета", answer: "Юпитер" },
        { hint: "Спутник Земли", answer: "Луна" },
        { hint: "Ближайшая к Солнцу", answer: "Меркурий" },
        { hint: "Яркая вечерняя звезда", answer: "Венера" },
      ],
    },
    {
      title: "ИТ и бренды",
      instruction: "Угадайте технологию или компанию",
      bgA: "#022c22",
      bgB: "#0f172a",
      accent: "#34d399",
      items: [
        { hint: "Рантайм на Zig для JS", answer: "Bun" },
        { hint: "Библиотека UI от Meta", answer: "React" },
        { hint: "Ядро ОС с пингвином", answer: "Linux" },
        { hint: "Система контроля версий", answer: "Git" },
        { hint: "База данных в одном файле", answer: "SQLite" },
        { hint: "Типизированный JS", answer: "TypeScript" },
      ],
    },
    {
      title: "Кино",
      instruction: "Назовите фильм по описанию",
      bgA: "#1c1917",
      bgB: "#3b0764",
      accent: "#fb7185",
      items: [
        { hint: "Красная или синяя таблетка", answer: "Матрица" },
        { hint: "Волчок во сне", answer: "Начало" },
        { hint: "Космическая одиссея и червоточина", answer: "Интерстеллар" },
        { hint: "Кольцо всевластья", answer: "Властелин колец" },
        { hint: "Корабль и айсберг 1912", answer: "Титаник" },
        { hint: "Побег из тюрьмы с плакатом", answer: "Побег из Шоушенка" },
      ],
    },
  ];

  const loadedThemes: LoadedTheme[] = [];
  for (const dt of demoThemes) {
    const themeId = `t_${generateId(6)}`;
    const questions: LoadedQuestion[] = [];
    for (const item of dt.items) {
      const qId = `q_${generateId(6)}`;
      const fileName = `${qId}.svg`;
      const svgBytes = renderCardSvg(item.hint, dt.title, dt.bgA, dt.bgB, dt.accent);
      await saveRoomImage(roomId, themeId, fileName, svgBytes);
      questions.push({ id: qId, answer: item.answer, fileName });
    }
    loadedThemes.push({
      id: themeId,
      title: dt.title,
      instruction: dt.instruction,
      questions,
    });
  }

  return { name: "Демо-пак «The Floor»", themes: loadedThemes };
}
