import { useRef, useState } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowLeft,
  Copy,
  Download,
  GripVertical,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  AlertTriangle,
  Sparkles,
} from "lucide-react";
import { GAME_CONSTANTS } from "@thefloor/shared";
import { proxyDownloadImage } from "../lib/api";
import {
  compressBlobToWebP,
  formatBytes,
  looksLikeUrl,
  stripExtension,
  uid,
} from "../lib/imageUtils";
import {
  exportPackToZip,
  importPackFromZip,
  type EditorQuestion,
  type EditorTheme,
} from "../lib/packZip";
import { useAppStore } from "../store/useAppStore";

function createEmptyQuestion(): EditorQuestion {
  return {
    id: uid("q"),
    answer: "",
    blob: null,
    previewUrl: null,
    sizeBytes: 0,
    mimeType: "",
    loading: false,
    error: null,
  };
}

function createEmptyTheme(index: number): EditorTheme {
  return {
    id: uid("t"),
    title: `Тема ${index}`,
    instruction: "Назовите то, что показано на картинке",
    questions: [createEmptyQuestion()],
  };
}

function SortableThemeItem({
  theme,
  active,
  hasError,
  onSelect,
  onDuplicate,
  onDelete,
}: {
  theme: EditorTheme;
  active: boolean;
  hasError: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: theme.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onSelect}
      className={`group rounded-xl border px-2.5 py-2 flex items-center gap-2 cursor-pointer transition ${
        isDragging ? "z-20 opacity-80 shadow-xl" : ""
      } ${
        active
          ? "border-cyan-400/70 bg-cyan-500/15 text-white"
          : hasError
          ? "border-rose-500/50 bg-rose-950/20 text-rose-100 hover:bg-rose-950/35"
          : "border-slate-800 bg-slate-950/50 text-slate-300 hover:border-slate-700"
      }`}
    >
      <button
        {...attributes}
        {...listeners}
        onClick={(e) => e.stopPropagation()}
        className="text-slate-500 hover:text-slate-200 cursor-grab active:cursor-grabbing shrink-0"
        title="Перетащить"
      >
        <GripVertical className="w-4 h-4" />
      </button>

      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold truncate">{theme.title || "Без названия"}</div>
        <div className="text-[11px] text-slate-400">{theme.questions.length} вопр.</div>
      </div>

      <div className="flex items-center gap-0.5 opacity-60 group-hover:opacity-100 shrink-0">
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDuplicate();
          }}
          className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
          title="Дублировать тему"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="p-1 rounded hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 cursor-pointer"
          title="Удалить тему"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function PackEditorPage() {
  const setView = useAppStore((s) => s.setView);
  const pushToast = useAppStore((s) => s.pushToast);

  const [packName, setPackName] = useState("Мой новый пак");
  const [themes, setThemes] = useState<EditorTheme[]>([createEmptyTheme(1)]);
  const [selectedThemeId, setSelectedThemeId] = useState<string>(themes[0].id);
  const [showValidation, setShowValidation] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [compressingId, setCompressingId] = useState<string | null>(null);
  const [urlInputs, setUrlInputs] = useState<Record<string, string>>({});

  const batchInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const activeTheme = themes.find((t) => t.id === selectedThemeId) ?? themes[0];

  const updateTheme = (themeId: string, updater: (t: EditorTheme) => EditorTheme) => {
    setThemes((prev) => prev.map((t) => (t.id === themeId ? updater(t) : t)));
  };

  const updateQuestion = (
    themeId: string,
    qId: string,
    updater: (q: EditorQuestion) => EditorQuestion
  ) => {
    updateTheme(themeId, (t) => ({
      ...t,
      questions: t.questions.map((q) => (q.id === qId ? updater(q) : q)),
    }));
  };

  const setQuestionBlob = (themeId: string, qId: string, blob: Blob, suggestedAnswer?: string) => {
    updateQuestion(themeId, qId, (q) => {
      if (q.previewUrl) URL.revokeObjectURL(q.previewUrl);
      const previewUrl = URL.createObjectURL(blob);
      return {
        ...q,
        blob,
        previewUrl,
        sizeBytes: blob.size,
        mimeType: blob.type || "image/webp",
        loading: false,
        error: null,
        answer: !q.answer && suggestedAnswer ? suggestedAnswer : q.answer,
      };
    });
  };

  const clearQuestionImage = (themeId: string, qId: string) => {
    updateQuestion(themeId, qId, (q) => {
      if (q.previewUrl) URL.revokeObjectURL(q.previewUrl);
      return {
        ...q,
        blob: null,
        previewUrl: null,
        sizeBytes: 0,
        mimeType: "",
        loading: false,
        error: null,
      };
    });
  };

  // Auto-download from URL: instantly clears input, downloads in background via safe proxy
  const handleUrlDownload = async (themeId: string, qId: string, rawUrl: string) => {
    const trimmed = rawUrl.trim();
    if (!looksLikeUrl(trimmed)) return;
    // Immediately clear URL from input as requested
    setUrlInputs((prev) => ({ ...prev, [qId]: "" }));
    updateQuestion(themeId, qId, (q) => ({ ...q, loading: true, error: null }));

    try {
      const blob = await proxyDownloadImage(trimmed);
      setQuestionBlob(themeId, qId, blob);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Сайт заблокировал прямое скачивание. Нажмите ПКМ → Копировать картинку и вставьте через Ctrl+V прямо в блок.";
      updateQuestion(themeId, qId, (q) => ({ ...q, loading: false, error: message }));
      pushToast("warning", message);
    }
  };

  const handleCompressOne = async (themeId: string, q: EditorQuestion) => {
    if (!q.blob) return;
    setCompressingId(q.id);
    try {
      const webp = await compressBlobToWebP(q.blob, 1280, 0.8);
      setQuestionBlob(themeId, q.id, webp);
      pushToast(
        "success",
        `Сжато: ${formatBytes(q.sizeBytes)} → ${formatBytes(webp.size)} (WebP)`
      );
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Ошибка сжатия");
    } finally {
      setCompressingId(null);
    }
  };

  const handleCompressAllHeavy = async () => {
    let count = 0;
    for (const t of themes) {
      for (const q of t.questions) {
        if (q.blob && q.sizeBytes > GAME_CONSTANTS.MAX_IMAGE_WARN_BYTES) {
          try {
            const webp = await compressBlobToWebP(q.blob, 1280, 0.8);
            setQuestionBlob(t.id, q.id, webp);
            count++;
          } catch {
            // continue
          }
        }
      }
    }
    pushToast("success", `Сжато тяжёлых картинок: ${count}`);
  };

  const handleBatchUpload = (files: FileList | null) => {
    if (!files || files.length === 0 || !activeTheme) return;
    const newBlocks: EditorQuestion[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) continue;
      const previewUrl = URL.createObjectURL(file);
      newBlocks.push({
        id: uid("q"),
        answer: stripExtension(file.name),
        blob: file,
        previewUrl,
        sizeBytes: file.size,
        mimeType: file.type,
        loading: false,
        error: null,
      });
    }
    if (newBlocks.length === 0) return;
    updateTheme(activeTheme.id, (t) => {
      const keepExisting = t.questions.filter((q) => q.blob !== null || q.answer.trim() !== "");
      return { ...t, questions: [...keepExisting, ...newBlocks] };
    });
    pushToast("success", `Добавлено ${newBlocks.length} блоков из файлов`);
  };

  const handleAddTheme = () => {
    const newTheme = createEmptyTheme(themes.length + 1);
    setThemes((prev) => [...prev, newTheme]);
    setSelectedThemeId(newTheme.id);
  };

  const handleDuplicateTheme = (theme: EditorTheme) => {
    const cloned: EditorTheme = {
      id: uid("t"),
      title: `${theme.title} (копия)`,
      instruction: theme.instruction,
      questions: theme.questions.map((q) => ({
        ...q,
        id: uid("q"),
        previewUrl: q.blob ? URL.createObjectURL(q.blob) : null,
      })),
    };
    setThemes((prev) => [...prev, cloned]);
    setSelectedThemeId(cloned.id);
  };

  const handleDeleteTheme = (themeId: string) => {
    if (themes.length === 1) {
      pushToast("warning", "В паке должна оставаться хотя бы одна тема");
      return;
    }
    const target = themes.find((t) => t.id === themeId);
    target?.questions.forEach((q) => q.previewUrl && URL.revokeObjectURL(q.previewUrl));
    const next = themes.filter((t) => t.id !== themeId);
    setThemes(next);
    if (selectedThemeId === themeId) {
      setSelectedThemeId(next[0].id);
    }
  };

  const handleDragEnd = (ev: DragEndEvent) => {
    const { active, over } = ev;
    if (!over || active.id === over.id) return;
    setThemes((items) => {
      const oldIndex = items.findIndex((i) => i.id === active.id);
      const newIndex = items.findIndex((i) => i.id === over.id);
      return arrayMove(items, oldIndex, newIndex);
    });
  };

  const handleImportZip = async (file: File | undefined) => {
    if (!file) return;
    try {
      const imported = await importPackFromZip(file);
      // Cleanup old previews
      themes.forEach((t) => t.questions.forEach((q) => q.previewUrl && URL.revokeObjectURL(q.previewUrl)));
      setPackName(imported.name);
      setThemes(imported.themes);
      setSelectedThemeId(imported.themes[0].id);
      setShowValidation(false);
      pushToast("success", `Пак «${imported.name}» загружен`);
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Ошибка импорта");
    }
  };

  const heavyCount = themes.reduce(
    (sum, t) =>
      sum +
      t.questions.filter((q) => q.blob && q.sizeBytes > GAME_CONSTANTS.MAX_IMAGE_WARN_BYTES).length,
    0
  );

  const invalidCount = themes.reduce(
    (sum, t) =>
      sum + t.questions.filter((q) => !q.blob || !q.answer.trim()).length,
    0
  );

  const handleExportZip = async () => {
    setShowValidation(true);
    if (!packName.trim()) {
      pushToast("error", "Укажите название пака");
      return;
    }
    if (invalidCount > 0) {
      pushToast("error", `Заполните все подсвеченные блоки (ошибок: ${invalidCount})`);
      return;
    }
    setExporting(true);
    try {
      const zipBlob = await exportPackToZip({ name: packName, themes });
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement("a");
      a.href = url;
      const safeName = packName.trim().replace(/[^a-zA-Zа-яА-ЯёЁ0-9_-]+/g, "_") || "thefloor_pack";
      a.download = `${safeName}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      pushToast("success", `Пак экспортирован (${formatBytes(zipBlob.size)})`);
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Ошибка экспорта");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-950/80 backdrop-blur-md px-4 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-3 flex-1 min-w-[240px]">
          <button
            onClick={() => setView({ page: "home" })}
            className="p-2 rounded-xl hover:bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
            title="На главную"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <input
            type="text"
            value={packName}
            maxLength={GAME_CONSTANTS.MAX_PACK_NAME_LEN}
            onChange={(e) => setPackName(e.target.value)}
            placeholder="Название пака"
            className="bg-slate-900/90 border border-slate-700 focus:border-cyan-400 rounded-xl px-3.5 py-2 text-sm font-bold text-white flex-1 max-w-md focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium cursor-pointer"
          >
            <Upload className="w-4 h-4 text-cyan-400" />
            Импорт .zip
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            onChange={(e) => {
              handleImportZip(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          <button
            onClick={handleExportZip}
            disabled={exporting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Экспорт .zip
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 max-w-[1600px] w-full mx-auto">
        {/* Sidebar: Themes list with drag-and-drop */}
        <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-800 p-4 flex flex-col gap-3">
          <button
            onClick={handleAddTheme}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 font-bold text-sm cursor-pointer transition"
          >
            <Plus className="w-4 h-4" />
            Добавить тему
          </button>

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={themes.map((t) => t.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-2 overflow-y-auto flex-1">
                {themes.map((t) => {
                  const hasErr =
                    showValidation && t.questions.some((q) => !q.blob || !q.answer.trim());
                  return (
                    <SortableThemeItem
                      key={t.id}
                      theme={t}
                      active={t.id === activeTheme.id}
                      hasError={hasErr}
                      onSelect={() => setSelectedThemeId(t.id)}
                      onDuplicate={() => handleDuplicateTheme(t)}
                      onDelete={() => handleDeleteTheme(t.id)}
                    />
                  );
                })}
              </div>
            </SortableContext>
          </DndContext>
        </aside>

        {/* Workspace */}
        <main className="lg:col-span-9 p-5 space-y-5 overflow-y-auto">
          {/* Heavy image warning banner */}
          {heavyCount > 0 && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm text-amber-200">
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                <span>
                  Найдено <strong>{heavyCount}</strong> картинок больше 2 МБ. Рекомендуем сжать их в
                  WebP прямо в браузере.
                </span>
              </div>
              <button
                onClick={handleCompressAllHeavy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Сжать все в WebP
              </button>
            </div>
          )}

          {/* Theme Header Settings */}
          <div className="floor-card rounded-2xl p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Название темы</label>
              <input
                type="text"
                maxLength={GAME_CONSTANTS.MAX_THEME_NAME_LEN}
                value={activeTheme.title}
                onChange={(e) =>
                  updateTheme(activeTheme.id, (t) => ({ ...t, title: e.target.value }))
                }
                placeholder="Например: Флаги стран"
                className="w-full rounded-xl bg-slate-950/70 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Что показать на экране (инструкция для игроков)
              </label>
              <input
                type="text"
                maxLength={GAME_CONSTANTS.MAX_INSTRUCTION_LEN}
                value={activeTheme.instruction}
                onChange={(e) =>
                  updateTheme(activeTheme.id, (t) => ({ ...t, instruction: e.target.value }))
                }
                placeholder="Назовите страну по её флагу"
                className="w-full rounded-xl bg-slate-950/70 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Batch actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold text-slate-200">
              Вопросы (Картинка) — {activeTheme.questions.length} шт.
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => batchInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-500/40 text-violet-200 text-xs font-bold cursor-pointer"
              >
                <ImagePlus className="w-4 h-4" />
                Загрузить пачку картинок
              </button>
              <input
                ref={batchInputRef}
                type="file"
                multiple
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleBatchUpload(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                onClick={() =>
                  updateTheme(activeTheme.id, (t) => ({
                    ...t,
                    questions: [...t.questions, createEmptyQuestion()],
                  }))
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Добавить блок
              </button>
            </div>
          </div>

          {/* Question Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {activeTheme.questions.map((q, idx) => {
              const missingImage = !q.blob;
              const missingAnswer = !q.answer.trim();
              const isInvalid = showValidation && (missingImage || missingAnswer);
              const isHeavy = q.blob !== null && q.sizeBytes > GAME_CONSTANTS.MAX_IMAGE_WARN_BYTES;

              return (
                <div
                  key={q.id}
                  tabIndex={0}
                  onPaste={(e) => {
                    // Handle Ctrl+V image paste directly into card
                    const items = e.clipboardData?.items;
                    if (items) {
                      for (const item of Array.from(items)) {
                        if (item.type.startsWith("image/")) {
                          const blob = item.getAsFile();
                          if (blob) {
                            e.preventDefault();
                            setQuestionBlob(activeTheme.id, q.id, blob);
                            return;
                          }
                        }
                      }
                    }
                    // Handle pasted image URL
                    const text = e.clipboardData?.getData("text/plain") ?? "";
                    if (looksLikeUrl(text) && !q.blob) {
                      e.preventDefault();
                      handleUrlDownload(activeTheme.id, q.id, text);
                    }
                  }}
                  className={`rounded-2xl border p-3.5 flex flex-col gap-3 transition outline-none focus:ring-2 focus:ring-cyan-500/40 ${
                    isInvalid
                      ? "border-rose-500 bg-rose-950/15"
                      : "border-slate-800 bg-slate-900/70"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-400">#{idx + 1} • Картинка</span>
                    <button
                      onClick={() =>
                        updateTheme(activeTheme.id, (t) => {
                          if (q.previewUrl) URL.revokeObjectURL(q.previewUrl);
                          return {
                            ...t,
                            questions: t.questions.filter((item) => item.id !== q.id),
                          };
                        })
                      }
                      className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      title="Удалить блок"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Image Preview OR Drop/Paste/URL zone */}
                  {q.loading ? (
                    <div className="h-44 rounded-xl border border-cyan-500/30 bg-slate-950 flex flex-col items-center justify-center gap-2 text-cyan-300 text-xs">
                      <Loader2 className="w-6 h-6 animate-spin" />
                      Скачиваем картинку...
                    </div>
                  ) : q.previewUrl ? (
                    <div className="space-y-2">
                      <div className="relative h-44 rounded-xl bg-slate-950 overflow-hidden border border-slate-800 flex items-center justify-center">
                        <img
                          src={q.previewUrl}
                          alt={q.answer}
                          className="w-full h-full object-contain"
                        />
                        <div className="absolute top-2 right-2 flex gap-1">
                          <button
                            onClick={() => clearQuestionImage(activeTheme.id, q.id)}
                            className="px-2 py-1 rounded-lg bg-slate-900/85 hover:bg-slate-800 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Заменить
                          </button>
                          <button
                            onClick={() => clearQuestionImage(activeTheme.id, q.id)}
                            className="p-1 rounded-lg bg-rose-900/85 hover:bg-rose-800 text-rose-100 cursor-pointer"
                            title="Удалить картинку"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={isHeavy ? "text-amber-400 font-semibold" : "text-slate-500"}>
                          {formatBytes(q.sizeBytes)} {isHeavy ? "(> 2 МБ)" : ""}
                        </span>
                        {isHeavy && (
                          <button
                            onClick={() => handleCompressOne(activeTheme.id, q)}
                            disabled={compressingId === q.id}
                            className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 font-semibold cursor-pointer"
                          >
                            {compressingId === q.id ? "Сжимаем..." : "Сжать в WebP"}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const file = e.dataTransfer.files?.[0];
                        if (file && file.type.startsWith("image/")) {
                          setQuestionBlob(activeTheme.id, q.id, file, stripExtension(file.name));
                        }
                      }}
                      className={`h-44 rounded-xl border border-dashed p-3 flex flex-col items-center justify-center gap-2 text-center ${
                        showValidation && missingImage
                          ? "border-rose-500 bg-rose-500/5"
                          : "border-slate-700 bg-slate-950/60"
                      }`}
                    >
                      <ImagePlus className="w-6 h-6 text-slate-400" />
                      <div className="text-[11px] text-slate-400 leading-snug">
                        Перетащите файл, нажмите <kbd className="text-slate-200">Ctrl+V</kbd> или
                        вставьте ссылку:
                      </div>
                      <input
                        type="text"
                        value={urlInputs[q.id] ?? ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (looksLikeUrl(val)) {
                            handleUrlDownload(activeTheme.id, q.id, val);
                          } else {
                            setUrlInputs((prev) => ({ ...prev, [q.id]: val }));
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            handleUrlDownload(activeTheme.id, q.id, urlInputs[q.id] ?? "");
                          }
                        }}
                        placeholder="https://..."
                        className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-400"
                      />
                      <label className="text-[11px] text-cyan-400 hover:text-cyan-300 underline cursor-pointer">
                        Выбрать файл
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              setQuestionBlob(activeTheme.id, q.id, f, stripExtension(f.name));
                            }
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                  )}

                  {q.error && (
                    <div className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2 leading-snug">
                      {q.error}
                    </div>
                  )}

                  {/* Correct Answer */}
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Правильный ответ</label>
                    <input
                      type="text"
                      maxLength={GAME_CONSTANTS.MAX_ANSWER_LEN}
                      value={q.answer}
                      onChange={(e) =>
                        updateQuestion(activeTheme.id, q.id, (item) => ({
                          ...item,
                          answer: e.target.value,
                        }))
                      }
                      placeholder="Слово или фраза"
                      className={`w-full rounded-xl bg-slate-950 border px-3 py-2 text-sm text-white focus:outline-none ${
                        showValidation && missingAnswer
                          ? "border-rose-500 focus:border-rose-400"
                          : "border-slate-700 focus:border-cyan-400"
                      }`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </main>
      </div>
    </div>
  );
}
