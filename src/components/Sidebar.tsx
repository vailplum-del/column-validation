import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  Crosshair,
  Loader2,
  Plus,
  RefreshCw,
  Ruler,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  InspectionAnalysis,
  MAX_COORDINATE_PAIRS,
  PolePoint,
  RESTRICTED_CATEGORIES,
  RestrictedCategory,
  RestrictedPlace,
  SidebarTab,
  TARGET_DISTANCE_METERS,
  ZONE_RADIUS_METERS,
} from '../types/geo';
import { buildYandexMapsUrl, formatArea, formatCoord, formatMeters } from '../utils/geodesy';
import { parseCoordinatesInput } from '../utils/parser';
import { getRestrictedCategoryLabel } from '../utils/restricted';

interface SidebarProps {
  points: PolePoint[];
  analysis: InspectionAnalysis;
  restrictedPlaces: RestrictedPlace[];
  enabledCategories: Record<RestrictedCategory, boolean>;
  onToggleCategory: (cat: RestrictedCategory) => void;
  restrictedLoading: boolean;
  restrictedError: string | null;
  onRefreshRestricted: () => void;
  addRestrictedMode: boolean;
  addRestrictedCategory: RestrictedCategory;
  addRestrictedName: string;
  onAddRestrictedCategoryChange: (cat: RestrictedCategory) => void;
  onAddRestrictedNameChange: (name: string) => void;
  onToggleAddRestrictedMode: () => void;
  onDeleteManualRestricted: (id: string) => void;
  onSelectRestrictedConflict: (id: string) => void;
  onFocusRestrictedPlace: (place: RestrictedPlace) => void;
  selectedId: string | null;
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  addMode: boolean;
  onToggleAddMode: () => void;
  onAlignTo26m: () => void;
  onClearAll: () => void;
  onAddPoint: (lat: number, lon: number, name?: string) => void;
  onBulkImport: (points: PolePoint[], mode: 'replace' | 'append') => void;
  onUpdatePoint: (id: string, patch: Partial<Pick<PolePoint, 'name' | 'lat' | 'lon'>>) => void;
  onDeletePoint: (id: string) => void;
  onReorderPoint: (index: number, direction: -1 | 1) => void;
  onSelectPoint: (id: string) => void;
  onSelectSegment: (id: string) => void;
  onSelectIntersection: (id: string) => void;
  onOpenImport: () => void;
  pasteDraft: { text: string; seq: number } | null;
  onPasteDraftConsumed: () => void;
  onGuardAction?: () => boolean;
}

export function Sidebar({
  points,
  analysis,
  restrictedPlaces,
  enabledCategories,
  onToggleCategory,
  restrictedLoading,
  restrictedError,
  onRefreshRestricted,
  addRestrictedMode,
  addRestrictedCategory,
  addRestrictedName,
  onAddRestrictedCategoryChange,
  onAddRestrictedNameChange,
  onToggleAddRestrictedMode,
  onDeleteManualRestricted,
  onSelectRestrictedConflict,
  onFocusRestrictedPlace,
  selectedId,
  activeTab,
  onTabChange,
  addMode,
  onToggleAddMode,
  onAlignTo26m,
  onClearAll,
  onAddPoint,
  onBulkImport,
  onUpdatePoint,
  onDeletePoint,
  onReorderPoint,
  onSelectPoint,
  onSelectSegment,
  onSelectIntersection,
  onOpenImport,
  pasteDraft,
  onPasteDraftConsumed,
  onGuardAction,
}: SidebarProps) {
  const [quickLat, setQuickLat] = useState('');
  const [quickLon, setQuickLon] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickError, setQuickError] = useState<string | null>(null);
  const [showQuickForm, setShowQuickForm] = useState(false);

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [clipboardHint, setClipboardHint] = useState<string | null>(null);
  const pasteTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editLat, setEditLat] = useState('');
  const [editLon, setEditLon] = useState('');

  const [showAllPairs, setShowAllPairs] = useState(false);
  const [pairFilterPoleId, setPairFilterPoleId] = useState<string>('all');

  const atLimit = points.length >= MAX_COORDINATE_PAIRS;
  const remainingSlots = Math.max(0, MAX_COORDINATE_PAIRS - points.length);
  const { summary } = analysis;

  useEffect(() => {
    if (!pasteDraft) return;
    setShowQuickForm(false);
    setShowPasteBox(true);
    setPasteText(pasteDraft.text);
    setClipboardHint(null);
    onPasteDraftConsumed();
    setTimeout(() => pasteTextareaRef.current?.focus(), 40);
  }, [pasteDraft, onPasteDraftConsumed]);

  useEffect(() => {
    if (showPasteBox) {
      setTimeout(() => pasteTextareaRef.current?.focus(), 40);
    }
  }, [showPasteBox]);

  const pasteResult = useMemo(
    () => parseCoordinatesInput(pasteText, 1),
    [pasteText]
  );

  const parseField = (raw: string): number | null => {
    const val = Number(raw.trim().replace(',', '.'));
    return raw.trim() && Number.isFinite(val) ? val : null;
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (atLimit) {
      setQuickError(`Достигнут лимит: максимум ${MAX_COORDINATE_PAIRS} пар координат.`);
      return;
    }
    const lat = parseField(quickLat);
    const lon = parseField(quickLon);
    if (lat === null || lon === null || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      setQuickError('Введите корректные широту (−90..90) и долготу (−180..180).');
      return;
    }
    onAddPoint(lat, lon, quickName.trim() || undefined);
    setQuickLat('');
    setQuickLon('');
    setQuickName('');
    setQuickError(null);
  };

  const handleQuickLatPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text) return;
    const parsed = parseCoordinatesInput(text, points.length + 1);
    if (parsed.totalValidFound === 1 && parsed.points.length === 1) {
      e.preventDefault();
      setQuickLat(parsed.points[0].lat.toFixed(7));
      setQuickLon(parsed.points[0].lon.toFixed(7));
      if (!quickName.trim() && !parsed.points[0].name.startsWith('Опора ')) {
        setQuickName(parsed.points[0].name);
      }
      setQuickError(null);
    } else if (parsed.totalValidFound >= 2) {
      e.preventDefault();
      setShowQuickForm(false);
      setShowPasteBox(true);
      setPasteText(text);
      setClipboardHint(null);
    }
  };

  const handleReadClipboard = async () => {
    setClipboardHint(null);
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setClipboardHint('Буфер обмена пуст.');
        return;
      }
      setPasteText(text);
    } catch {
      setClipboardHint('Нет доступа к буферу — вставьте текст клавишами Ctrl+V в поле ниже.');
      pasteTextareaRef.current?.focus();
    }
  };

  const applyPastedPoints = (mode: 'replace' | 'append') => {
    if (pasteResult.points.length === 0) return;
    onBulkImport(pasteResult.points, mode);
    setPasteText('');
    setClipboardHint(null);
    setShowPasteBox(false);
  };

  const startEdit = (p: PolePoint) => {
    setEditingId(p.id);
    setEditName(p.name);
    setEditLat(p.lat.toFixed(7));
    setEditLon(p.lon.toFixed(7));
  };

  const commitEdit = (id: string) => {
    const lat = parseField(editLat);
    const lon = parseField(editLon);
    if (lat !== null && lon !== null && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      onUpdatePoint(id, {
        name: editName.trim() || 'Опора',
        lat,
        lon,
      });
    }
    setEditingId(null);
  };

  const appendableCount = Math.min(pasteResult.points.length, remainingSlots);
  const manualPlaces = restrictedPlaces.filter((p) => p.source === 'manual');
  const activePlacesCount = restrictedPlaces.filter((p) => enabledCategories[p.category]).length;

  return (
    <aside className="flex h-full w-full flex-col border-r border-slate-200 bg-white lg:w-[410px] lg:shrink-0">
      {/* Header row with unboxed metadata */}
      <div className="border-b border-slate-200 px-4 pt-4 pb-3">
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-sm font-semibold text-slate-900">
            Проверка линии опор
          </h1>
          <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {summary.totalPoints} / {MAX_COORDINATE_PAIRS} точек · {summary.adjacentSegmentCount} пар
          </span>
        </div>

        {/* Action toolbar */}
        <div className="mt-3 flex items-center gap-1.5">
          <button
            type="button"
            disabled={atLimit}
            onClick={() => {
              if (onGuardAction && !onGuardAction()) return;
              setShowPasteBox(false);
              setShowQuickForm((v) => !v);
            }}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              showQuickForm
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            Точка
          </button>

          <button
            type="button"
            onClick={() => {
              if (onGuardAction && !onGuardAction()) return;
              setShowQuickForm(false);
              setShowPasteBox((v) => !v);
            }}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showPasteBox
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
            }`}
            title={`Вставить несколько пар координат через копировать — вставить (до ${MAX_COORDINATE_PAIRS})`}
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            Вставить
          </button>

          <button
            type="button"
            disabled={atLimit && !addMode}
            onClick={onToggleAddMode}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              addMode
                ? 'border-teal-700 bg-teal-700 text-white'
                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            На карте
          </button>

          <button
            type="button"
            disabled={points.length < 2}
            onClick={onAlignTo26m}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            title="Выровнять шаг между соседними столбами строго по 26,00 м"
          >
            <Ruler className="h-3.5 w-3.5" />
            26 м
          </button>

          <button
            type="button"
            disabled={points.length === 0}
            onClick={onClearAll}
            className="ml-auto inline-flex items-center justify-center rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700 transition-colors shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Очистить все точки"
            aria-label="Очистить все точки"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Inline multi-pair copy-paste box */}
        {showPasteBox && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Вставка координат (до {MAX_COORDINATE_PAIRS} пар)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReadClipboard}
                  className="text-[11px] font-medium text-teal-700 hover:text-teal-900 underline underline-offset-2 whitespace-nowrap cursor-pointer"
                >
                  Из буфера
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPasteBox(false);
                    setClipboardHint(null);
                  }}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Скрыть вставку"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <textarea
              ref={pasteTextareaRef}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              placeholder={`Нажмите Ctrl+V — по одной или несколько пар:\n55.792450, 37.675400\n55.792594; 37.675726\n55.792696 37.675957`}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-[11px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15"
            />

            {clipboardHint && (
              <p className="text-[11px] text-amber-800">{clipboardHint}</p>
            )}

            {pasteText.trim().length > 0 && (
              <div className="space-y-1 text-[11px]">
                <div className="flex items-center justify-between text-slate-700">
                  <span>
                    Распознано:{' '}
                    <span className="font-mono font-semibold tabular-nums text-slate-900">
                      {pasteResult.totalValidFound}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    Лимит: {MAX_COORDINATE_PAIRS} · свободно: {remainingSlots}
                  </span>
                </div>

                {pasteResult.truncatedCount > 0 && (
                  <div className="flex items-start gap-1.5 text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>
                      Лимит {MAX_COORDINATE_PAIRS} пар: лишние {pasteResult.truncatedCount} шт. будут отброшены.
                    </span>
                  </div>
                )}

                {pasteResult.totalValidFound > remainingSlots &&
                  remainingSlots > 0 &&
                  pasteResult.truncatedCount === 0 && (
                    <div className="text-amber-800">
                      При добавлении войдут первые {remainingSlots} из {pasteResult.points.length} пар (лимит {MAX_COORDINATE_PAIRS}).
                    </div>
                  )}

                {pasteResult.errors.length > 0 && (
                  <div className="text-red-700">
                    Пропущено строк с ошибками: {pasteResult.errors.length}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              {pasteText.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPasteText('');
                    setClipboardHint(null);
                  }}
                  className="mr-auto rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-200 hover:text-slate-800 cursor-pointer"
                >
                  Сброс
                </button>
              )}

              {points.length > 0 && remainingSlots > 0 && (
                <button
                  type="button"
                  disabled={appendableCount === 0}
                  onClick={() => applyPastedPoints('append')}
                  className="rounded-md border border-teal-700 bg-white px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Добавить{appendableCount > 0 ? ` (${appendableCount})` : ''}
                </button>
              )}

              <button
                type="button"
                disabled={pasteResult.points.length === 0}
                onClick={() => applyPastedPoints('replace')}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Заменить{pasteResult.points.length > 0 ? ` (${pasteResult.points.length})` : ''}
              </button>
            </div>
          </div>
        )}

        {/* Inline quick add single point form */}
        {showQuickForm && (
          <form
            onSubmit={handleQuickAdd}
            className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">
                Новая координата (можно вставить пару)
              </span>
              <button
                type="button"
                onClick={() => setShowQuickForm(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Скрыть форму"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                inputMode="decimal"
                placeholder="Широта (55.7924)"
                value={quickLat}
                onChange={(e) => setQuickLat(e.target.value)}
                onPaste={handleQuickLatPaste}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
              <input
                type="text"
                inputMode="decimal"
                placeholder="Долгота (37.6754)"
                value={quickLon}
                onChange={(e) => setQuickLon(e.target.value)}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder={`Название (Опора ${points.length + 1})`}
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Добавить
              </button>
            </div>
            {quickError && (
              <p className="text-[11px] text-red-700">{quickError}</p>
            )}
          </form>
        )}
      </div>

      {/* Flat hairline-divided KPI strip */}
      <div className="grid grid-cols-4 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/70">
        <div className="px-2.5 py-2.5">
          <div className="text-[11px] text-slate-500">&lt; {TARGET_DISTANCE_METERS} м</div>
          <div
            className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${
              summary.shortSegments > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {summary.shortSegments}
          </div>
        </div>
        <div className="px-2.5 py-2.5">
          <div className="text-[11px] text-slate-500">Запр. &lt;51</div>
          <div
            className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${
              summary.restrictedConflictCount > 0 ? 'text-pink-700' : 'text-emerald-700'
            }`}
          >
            {restrictedLoading ? '…' : summary.restrictedConflictCount}
          </div>
        </div>
        <div className="px-2.5 py-2.5">
          <div className="text-[11px] text-slate-500">Пересеч.</div>
          <div
            className={`mt-0.5 font-mono text-xs font-semibold tabular-nums ${
              summary.intersectionPairsCount > 0 ? 'text-blue-700' : 'text-slate-900'
            }`}
          >
            {summary.intersectionPairsCount}
          </div>
        </div>
        <div className="px-2.5 py-2.5">
          <div className="text-[11px] text-slate-500">Свободн.</div>
          <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-emerald-700">
            {summary.isolatedZonesCount}
          </div>
        </div>
      </div>

      {/* Segmented tabs */}
      <div className="border-b border-slate-200 px-3 py-2">
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => onTabChange('points')}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'points'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Точки ({points.length})
          </button>
          <button
            type="button"
            onClick={() => onTabChange('segments')}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'segments'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Отрезки ({analysis.segments.length})
          </button>
          <button
            type="button"
            onClick={() => onTabChange('zones')}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'zones'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Зоны ({analysis.intersections.length})
          </button>
          <button
            type="button"
            onClick={() => onTabChange('restricted')}
            className={`rounded-md py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'restricted'
                ? summary.restrictedConflictCount > 0
                  ? 'bg-pink-600 text-white shadow-sm'
                  : 'bg-white text-slate-900 shadow-sm'
                : summary.restrictedConflictCount > 0
                  ? 'text-pink-700 font-semibold hover:text-pink-900'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Запреты{summary.restrictedConflictCount > 0 ? ` (${summary.restrictedConflictCount})` : ''}
          </button>
        </div>
      </div>

      {/* Scrollable interior */}
      <div className="flex-1 overflow-y-auto custom-scroll">
        {/* POINTS TAB */}
        {activeTab === 'points' && (
          <>
            {points.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">Список координат пуст</p>
                <p className="mt-1 text-xs text-slate-500">
                  Вставьте до {MAX_COORDINATE_PAIRS} пар через Ctrl+V, загрузите файл или отметьте точки на карте.
                </p>
                <div className="mt-4 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (onGuardAction && !onGuardAction()) return;
                      setShowPasteBox(true);
                    }}
                    className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Вставить пары
                  </button>
                  <button
                    type="button"
                    onClick={onOpenImport}
                    className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Загрузить файл
                  </button>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {points.map((p, idx) => {
                  const z = analysis.zoneStatuses[p.id];
                  const isSel = selectedId === p.id;
                  const isEditing = editingId === p.id;

                  return (
                    <li
                      key={p.id}
                      className={`group px-4 py-2.5 transition-colors ${
                        isSel
                          ? 'bg-teal-50/70'
                          : z?.hasRestrictedConflict
                            ? 'bg-pink-50/55 hover:bg-pink-50'
                            : 'hover:bg-slate-50'
                      }`}
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
                          />
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={editLat}
                              onChange={(e) => setEditLat(e.target.value)}
                              className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-teal-600 focus:outline-none"
                            />
                            <input
                              type="text"
                              value={editLon}
                              onChange={(e) => setEditLon(e.target.value)}
                              className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900 focus:border-teal-600 focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-200 cursor-pointer"
                            >
                              Отмена
                            </button>
                            <button
                              type="button"
                              onClick={() => commitEdit(p.id)}
                              className="rounded bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800 cursor-pointer"
                            >
                              Сохранить
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2.5">
                          <button
                            type="button"
                            onClick={() => onSelectPoint(p.id)}
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold text-white cursor-pointer ${
                              z?.hasRestrictedConflict
                                ? 'bg-pink-600 ring-2 ring-pink-300'
                                : z?.hasShortAdjacentSegment
                                  ? 'bg-red-600'
                                  : z?.isIsolated
                                    ? 'bg-emerald-600'
                                    : 'bg-blue-600'
                            }`}
                            title="Показать на карте"
                          >
                            {idx + 1}
                          </button>

                          <div
                            className="min-w-0 flex-1 cursor-pointer"
                            onClick={() => onSelectPoint(p.id)}
                            onDoubleClick={() => startEdit(p)}
                          >
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="truncate text-xs font-semibold text-slate-900">
                                {p.name}
                              </span>
                              <span
                                className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                                  z?.hasRestrictedConflict
                                    ? 'text-pink-700 font-semibold'
                                    : z?.isIsolated
                                      ? 'text-emerald-700'
                                      : 'text-blue-700'
                                }`}
                              >
                                {z?.hasRestrictedConflict
                                  ? `Запрет <51 м (${z.restrictedConflictCount})`
                                  : z?.isIsolated
                                    ? 'Без пересеч.'
                                    : `Пересеч. ×${z?.overlapCount ?? 0}`}
                              </span>
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                              {formatCoord(p.lat, 6)}, {formatCoord(p.lon, 6)}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                            <a
                              href={buildYandexMapsUrl(p.lat, p.lon)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex h-5 w-5 items-center justify-center rounded border border-amber-300 bg-amber-50 text-[10px] font-bold text-red-600 hover:bg-amber-100 transition-colors"
                              aria-label="Открыть точку в Яндекс Картах"
                              title="Открыть в Яндекс Картах"
                            >
                              Я
                            </a>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => onReorderPoint(idx, -1)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-25 cursor-pointer"
                              aria-label="Переместить выше"
                              title="Выше"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === points.length - 1}
                              onClick={() => onReorderPoint(idx, 1)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-25 cursor-pointer"
                              aria-label="Переместить ниже"
                              title="Ниже"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeletePoint(p.id)}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                              aria-label="Удалить точку"
                              title="Удалить"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {points.length > 0 && (
              <div className="border-t border-slate-100 px-4 py-2.5 text-[11px] text-slate-500">
                {atLimit
                  ? `Достигнут предел: ${MAX_COORDINATE_PAIRS} пар координат.`
                  : 'Ctrl+V — быстрая вставка пар. Двойной клик по строке — правка.'}
              </div>
            )}
          </>
        )}

        {/* SEGMENTS TAB */}
        {activeTab === 'segments' && (
          <div>
            {analysis.segments.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-slate-500">
                Добавьте минимум 2 точки для автоматической проверки расстояния ({TARGET_DISTANCE_METERS} м).
              </div>
            ) : (
              <>
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 text-[11px] text-slate-600 flex items-center justify-between">
                  <span>Соседние опоры · норма {TARGET_DISTANCE_METERS} м</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    Σ {formatMeters(summary.totalLengthMeters, 1)}
                  </span>
                </div>
                <ul className="divide-y divide-slate-100">
                  {analysis.segments.map((seg) => {
                    const isSel = selectedId === seg.id;
                    return (
                      <li key={seg.id}>
                        <button
                          type="button"
                          onClick={() => onSelectSegment(seg.id)}
                          className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                            isSel ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900">
                              {seg.fromIndex} → {seg.toIndex}{' '}
                              <span className="font-normal text-slate-500">
                                · {seg.bearing.toFixed(0)}°
                              </span>
                            </div>
                            <div
                              className={`mt-0.5 text-[11px] font-medium ${
                                seg.status === 'short'
                                  ? 'text-red-700'
                                  : seg.status === 'exact'
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {seg.status === 'short'
                                ? 'Нарушение: меньше 26 м'
                                : seg.status === 'exact'
                                  ? 'Норма: строго 26 м'
                                  : 'Отклонение: больше 26 м'}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div
                              className={`font-mono text-xs font-semibold tabular-nums ${
                                seg.status === 'short'
                                  ? 'text-red-700'
                                  : seg.status === 'exact'
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {formatMeters(seg.distance)}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {seg.delta >= 0 ? '+' : '−'}
                              {Math.abs(seg.delta).toFixed(2).replace('.', ',')} м
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {analysis.nonAdjacentShortSegments.length > 0 && (
                  <div className="border-t border-red-200 bg-red-50/40">
                    <div className="px-4 py-2 text-[11px] font-semibold text-red-800 border-b border-red-100">
                      Несмежные пары ближе 26 м ({analysis.nonAdjacentShortSegments.length})
                    </div>
                    <ul className="divide-y divide-red-100">
                      {analysis.nonAdjacentShortSegments.map((seg) => (
                        <li key={seg.id}>
                          <button
                            type="button"
                            onClick={() => onSelectSegment(seg.id)}
                            className="flex w-full items-center justify-between px-4 py-2 text-left hover:bg-red-50 transition-colors cursor-pointer"
                          >
                            <span className="text-xs font-medium text-red-900">
                              Опоры {seg.fromIndex} ↔ {seg.toIndex}
                            </span>
                            <span className="font-mono text-xs font-semibold tabular-nums text-red-700">
                              {formatMeters(seg.distance)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Full all-pairs distance comparison (every i <-> j) */}
                {analysis.allPairs.length > 0 && (
                  <div className="border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => setShowAllPairs((v) => !v)}
                      className="flex w-full items-center justify-between bg-slate-50 px-4 py-2.5 text-left text-[11px] font-semibold text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <span>Сравнение каждой пары ({analysis.allPairs.length})</span>
                      <span className="text-slate-500 font-normal">
                        {showAllPairs ? 'Скрыть' : 'Показать'}
                      </span>
                    </button>

                    {showAllPairs && (
                      <div className="border-t border-slate-100">
                        <div className="flex items-center justify-between gap-2 bg-slate-50/70 px-4 py-2 border-b border-slate-100">
                          <label
                            htmlFor="pair-pole-filter"
                            className="text-[11px] text-slate-600 shrink-0"
                          >
                            Показать для опоры:
                          </label>
                          <select
                            id="pair-pole-filter"
                            value={pairFilterPoleId}
                            onChange={(e) => setPairFilterPoleId(e.target.value)}
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-800 focus:outline-none focus:border-teal-600 min-w-0 max-w-[190px]"
                          >
                            <option value="all">Все опоры</option>
                            {points.map((pt, idx) => (
                              <option key={pt.id} value={pt.id}>
                                {idx + 1}. {pt.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <ul className="divide-y divide-slate-100 max-h-72 overflow-y-auto custom-scroll">
                          {analysis.allPairs
                            .filter(
                              (seg) =>
                                pairFilterPoleId === 'all' ||
                                seg.fromId === pairFilterPoleId ||
                                seg.toId === pairFilterPoleId
                            )
                            .map((seg) => {
                              const isSel = selectedId === seg.id;
                              const isShort = seg.status === 'short';
                              return (
                                <li key={`pair-${seg.id}`}>
                                  <button
                                    type="button"
                                    onClick={() => onSelectSegment(seg.id)}
                                    className={`flex w-full items-center justify-between gap-2 px-4 py-2 text-left transition-colors cursor-pointer ${
                                      isShort
                                        ? isSel
                                          ? 'bg-red-100'
                                          : 'bg-red-50/60 hover:bg-red-100/70'
                                        : isSel
                                          ? 'bg-slate-100'
                                          : 'hover:bg-slate-50'
                                    }`}
                                  >
                                    <span
                                      className={`text-xs truncate ${
                                        isShort
                                          ? 'font-semibold text-red-900'
                                          : 'text-slate-700'
                                      }`}
                                    >
                                      {seg.fromIndex} ↔ {seg.toIndex}
                                      {!seg.isAdjacent && (
                                        <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                                          несмежн.
                                        </span>
                                      )}
                                    </span>
                                    <span
                                      className={`font-mono text-xs tabular-nums shrink-0 ${
                                        isShort
                                          ? 'font-semibold text-red-700'
                                          : 'text-slate-600'
                                      }`}
                                    >
                                      {formatMeters(seg.distance)}
                                    </span>
                                  </button>
                                </li>
                              );
                            })}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ZONES TAB */}
        {activeTab === 'zones' && (
          <div>
            {points.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-slate-500">
                Нет данных для расчёта зон радиусом {ZONE_RADIUS_METERS} м.
              </div>
            ) : (
              <>
                <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 text-[11px] text-slate-600 flex items-center justify-between">
                  <span>Пересечения зон 51 м (справочно)</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {analysis.intersections.length} пар
                  </span>
                </div>

                {analysis.intersections.length === 0 ? (
                  <div className="px-4 py-5 text-xs text-emerald-800 bg-emerald-50/50 border-b border-slate-100">
                    Ни одна зона радиуса {ZONE_RADIUS_METERS} м не пересекается с другими.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {analysis.intersections.map((item) => {
                      const isSel = selectedId === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => onSelectIntersection(item.id)}
                            className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors cursor-pointer ${
                              isSel ? 'bg-blue-50' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900">
                                {item.indexA} ↔ {item.indexB}
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                                Дист. {formatMeters(item.distance, 1)} · Налож.{' '}
                                {formatMeters(item.overlapDepth, 1)}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="font-mono text-xs font-semibold tabular-nums text-blue-700">
                                {formatArea(item.overlapArea)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                площадь
                              </div>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div className="border-t border-slate-200 px-4 py-2 bg-emerald-50/50 text-[11px] font-semibold text-emerald-800 flex items-center justify-between">
                  <span>Зоны без пересечений</span>
                  <span className="font-mono tabular-nums">
                    {summary.isolatedZonesCount}
                  </span>
                </div>
                {summary.isolatedZonesCount === 0 ? (
                  <div className="px-4 py-4 text-xs text-slate-500">
                    Все текущие зоны радиусом {ZONE_RADIUS_METERS} м имеют пересечения с соседними опорами.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {points
                      .filter((p) => analysis.zoneStatuses[p.id]?.isIsolated)
                      .map((p) => {
                        const idx = points.findIndex((item) => item.id === p.id) + 1;
                        return (
                          <li key={p.id}>
                            <button
                              type="button"
                              onClick={() => onSelectPoint(p.id)}
                              className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-emerald-50/40 transition-colors cursor-pointer"
                            >
                              <span className="text-xs font-medium text-slate-900">
                                {idx}. {p.name}
                              </span>
                              <span className="text-[11px] font-medium text-emerald-700">
                                Свободная зона
                              </span>
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                )}
              </>
            )}
          </div>
        )}

        {/* RESTRICTED PLACES TAB */}
        {activeTab === 'restricted' && (
          <div>
            {/* Scan status header */}
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-pink-600" />
                  Поиск на открытой карте
                </div>
                <button
                  type="button"
                  disabled={restrictedLoading || points.length === 0}
                  onClick={onRefreshRestricted}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-700 bg-red-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-red-700 active:bg-red-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {restrictedLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Обновить
                </button>
              </div>

              <p className="text-[11px] text-slate-600 leading-snug">
                {restrictedLoading
                  ? 'Загрузка школ, детсадов, игровых и спортивных площадок, кладбищ и силовых структур с карты…'
                  : restrictedError
                    ? `Ошибка загрузки объектов карты: ${restrictedError}`
                    : `Найдено объектов поблизости: ${activePlacesCount} · ближе ${ZONE_RADIUS_METERS} м к опорам: ${summary.restrictedConflictCount}`}
              </p>
            </div>

            {/* Conflicts (< 51 m) list */}
            {analysis.restrictedConflicts.length > 0 ? (
              <div className="border-b border-pink-200">
                <div className="bg-pink-600 px-4 py-2 text-[11px] font-semibold text-white flex items-center justify-between">
                  <span>Совпадения ближе {ZONE_RADIUS_METERS} м</span>
                  <span className="font-mono tabular-nums">
                    {analysis.restrictedConflicts.length}
                  </span>
                </div>
                <ul className="divide-y divide-pink-100 bg-pink-50/50">
                  {analysis.restrictedConflicts.map((c) => {
                    const isSel = selectedId === c.id;
                    return (
                      <li key={c.id} className={isSel ? 'bg-pink-100' : 'hover:bg-pink-100/60'}>
                        <div className="flex items-start justify-between gap-2 px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => onSelectRestrictedConflict(c.id)}
                            className="min-w-0 flex-1 text-left transition-colors cursor-pointer"
                          >
                            <div className="text-xs font-semibold text-pink-950 truncate">
                              Опора {c.pointIndex} → {c.placeName}
                            </div>
                            <div className="mt-0.5 text-[11px] text-pink-800">
                              {getRestrictedCategoryLabel(c.category)} ·{' '}
                              {c.source === 'osm' ? 'Карта' : 'Вручную'}
                            </div>
                          </button>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <a
                              href={buildYandexMapsUrl(c.nearestCoord[0], c.nearestCoord[1], 19)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex h-5 w-5 items-center justify-center rounded border border-amber-300 bg-amber-50 text-[10px] font-bold text-red-600 hover:bg-amber-100 transition-colors"
                              aria-label="Проверить место в Яндекс Картах"
                              title="Проверить место в Яндекс Картах"
                            >
                              Я
                            </a>
                            <span className="font-mono text-xs font-semibold tabular-nums text-pink-700">
                              {c.isInside ? 'Внутри' : formatMeters(c.distance, 1)}
                            </span>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              !restrictedLoading &&
              points.length > 0 && (
                <div className="border-b border-slate-100 bg-emerald-50/45 px-4 py-3 text-xs text-emerald-800">
                  В радиусе {ZONE_RADIUS_METERS} м от текущих опор запретных объектов не обнаружено.
                </div>
              )
            )}

            {/* Reference icons uploaded by owner */}
            <div className="border-b border-slate-200 px-4 py-3">
              <div className="text-[11px] font-semibold text-slate-700 mb-2">
                Учитываемые знаки карты (недопустимо в радиусе {ZONE_RADIUS_METERS} м)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/70 p-1.5">
                  <img
                    src="./assets/aistudio/________________-_1_5328f1f3.PNG"
                    alt="Спортплощадка на зелёной зоне"
                    className="h-8 w-10 shrink-0 rounded object-cover border border-slate-200"
                  />
                  <span className="text-[10px] leading-tight text-slate-700">
                    Спортплощадки и парковые зоны
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/70 p-1.5">
                  <img
                    src="./assets/aistudio/________________-_4_cea850e4.PNG"
                    alt="Спортивная площадка и воркаут"
                    className="h-8 w-10 shrink-0 rounded object-cover border border-slate-200"
                  />
                  <span className="text-[10px] leading-tight text-slate-700">
                    Корты, воркаут, стадионы
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/70 p-1.5">
                  <img
                    src="./assets/aistudio/________________-_3_8a1d6f64.PNG"
                    alt="Детская игровая площадка"
                    className="h-8 w-10 shrink-0 rounded object-cover border border-slate-200"
                  />
                  <span className="text-[10px] leading-tight text-slate-700">
                    Игровые площадки и песочницы
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/70 p-1.5">
                  <img
                    src="./assets/aistudio/________________-2_6731465f.PNG"
                    alt="Детский сад"
                    className="h-8 w-10 shrink-0 rounded object-cover border border-slate-200"
                  />
                  <span className="text-[10px] leading-tight text-slate-700">
                    Детские сады (в т.ч. д/с)
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/70 p-1.5">
                  <img
                    src="./assets/aistudio/________________-_1_b8b0299b.PNG"
                    alt="Качели-балансир во дворе"
                    className="h-8 w-10 shrink-0 rounded object-cover border border-slate-200"
                  />
                  <span className="text-[10px] leading-tight text-slate-700">
                    Качели-балансир и игровые зоны
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/70 p-1.5">
                  <img
                    src="./assets/aistudio/________________-2_6c9ce823.PNG"
                    alt="Детская площадка в зелёных границах"
                    className="h-8 w-10 shrink-0 rounded object-cover border border-slate-200"
                  />
                  <span className="text-[10px] leading-tight text-slate-700">
                    Площадки с качелями (в границах)
                  </span>
                </div>
              </div>
            </div>

            {/* 9 Category filters */}
            <div className="border-b border-slate-200 px-4 py-3">
              <div className="text-[11px] font-semibold text-slate-700 mb-2">
                Контролируемые категории
              </div>
              <div className="space-y-1.5">
                {RESTRICTED_CATEGORIES.map((cat) => {
                  const count = restrictedPlaces.filter((p) => p.category === cat.id).length;
                  return (
                    <label
                      key={cat.id}
                      className="flex items-start gap-2 text-[11px] text-slate-700 cursor-pointer hover:text-slate-900"
                    >
                      <input
                        type="checkbox"
                        checked={enabledCategories[cat.id]}
                        onChange={() => onToggleCategory(cat.id)}
                        className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 text-pink-600 focus:ring-pink-500 cursor-pointer"
                      />
                      <span className="flex-1 leading-snug">
                        {cat.label}
                        {count > 0 && (
                          <span className="ml-1 font-mono text-slate-500 tabular-nums">
                            ({count})
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Manual restricted object placement (for unmapped 1st-floor private kids centers etc.) */}
            <div className="border-b border-slate-200 px-4 py-3 space-y-2 bg-slate-50/60">
              <div className="text-[11px] font-semibold text-slate-700">
                Отметить объект вручную на карте
              </div>
              <p className="text-[11px] text-slate-500 leading-snug">
                Для не отмеченных на карте частных детских центров на 1-х этажах, песочниц и др.
              </p>
              <select
                value={addRestrictedCategory}
                onChange={(e) => onAddRestrictedCategoryChange(e.target.value as RestrictedCategory)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-pink-600 focus:outline-none"
              >
                {RESTRICTED_CATEGORIES.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.shortLabel}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={addRestrictedName}
                  onChange={(e) => onAddRestrictedNameChange(e.target.value)}
                  placeholder="Название (напр. Детский клуб)"
                  className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-pink-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={onToggleAddRestrictedMode}
                  className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    addRestrictedMode
                      ? 'bg-pink-700 text-white'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  {addRestrictedMode ? 'Отмена' : 'Указать'}
                </button>
              </div>
            </div>

            {/* List of manually added objects */}
            {manualPlaces.length > 0 && (
              <div className="border-b border-slate-200">
                <div className="px-4 py-2 text-[11px] font-semibold text-slate-700 bg-slate-50">
                  Добавлено вручную ({manualPlaces.length})
                </div>
                <ul className="divide-y divide-slate-100">
                  {manualPlaces.map((pl) => (
                    <li key={pl.id} className="flex items-center justify-between gap-2 px-4 py-2">
                      <button
                        type="button"
                        onClick={() => onFocusRestrictedPlace(pl)}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="truncate text-xs font-medium text-slate-900">
                          {pl.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {getRestrictedCategoryLabel(pl.category)}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteManualRestricted(pl.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                        title="Удалить объект"
                        aria-label="Удалить объект"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
