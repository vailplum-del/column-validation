import { Download, Printer } from 'lucide-react';
import {
  InspectionAnalysis,
  MAX_COORDINATE_PAIRS,
  PolePoint,
  RESTRICTED_CATEGORIES,
  TARGET_DISTANCE_METERS,
  ZONE_RADIUS_METERS,
} from '../types/geo';
import { exportInspectionCsv, exportInspectionGeoJson } from '../utils/export';
import { formatArea, formatCoord, formatMeters } from '../utils/geodesy';
import { getRestrictedCategoryLabel } from '../utils/restricted';

interface ReportViewProps {
  points: PolePoint[];
  analysis: InspectionAnalysis;
  tolerance: number;
  onGuardAction?: () => boolean;
}

export function ReportView({ points, analysis, tolerance, onGuardAction }: ReportViewProps) {
  const { summary } = analysis;
  const hasSpacingIssue =
    summary.shortSegments > 0 ||
    summary.longSegments > 0 ||
    summary.nonAdjacentShortCount > 0;
  const hasRestrictedIssue = summary.restrictedConflictCount > 0;
  const allStrictValid = points.length >= 2 && !hasSpacingIssue && !hasRestrictedIssue;

  return (
    <div className="mx-auto w-full max-w-[1060px] px-6 py-8">
      {/* Header & actions */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Отчёт проверки координат установки столбов
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Система координат WGS-84 · Нормативный шаг {TARGET_DISTANCE_METERS} м (допуск ±
            {tolerance.toFixed(2).replace('.', ',')} м) · Запретные места в радиусе {ZONE_RADIUS_METERS} м
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={points.length === 0}
            onClick={() => {
              if (onGuardAction && !onGuardAction()) return;
              exportInspectionCsv(points, analysis);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Скачать таблицу (CSV)
          </button>
          <button
            type="button"
            disabled={points.length === 0}
            onClick={() => {
              if (onGuardAction && !onGuardAction()) return;
              exportInspectionGeoJson(points, analysis);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Скачать для карт (GeoJSON)
          </button>
          <button
            type="button"
            disabled={points.length === 0}
            onClick={() => {
              if (onGuardAction && !onGuardAction()) return;
              window.print();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
          >
            <Printer className="h-3.5 w-3.5" />
            Печать / сохранить в PDF
          </button>
        </div>
      </div>

      {/* Verdict */}
      <div
        className={`mt-6 rounded-lg border px-5 py-4 ${
          points.length < 2
            ? 'border-slate-200 bg-slate-50 text-slate-800'
            : hasRestrictedIssue
              ? 'border-pink-300 bg-pink-50 text-pink-950'
              : allStrictValid
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                : 'border-red-200 bg-red-50/60 text-red-950'
        }`}
      >
        <div className="text-sm font-semibold">
          {points.length < 2
            ? 'Недостаточно данных для итогового заключения'
            : allStrictValid
              ? 'Нарушений по шагу 26 м и запретным местам (< 51 м) не обнаружено'
              : hasRestrictedIssue && hasSpacingIssue
                ? 'Обнаружены запретные объекты ближе 51 м и отклонения от шага 26 м'
                : hasRestrictedIssue
                  ? 'Обнаружены запретные места ближе 51 м от установленных опор'
                  : 'Обнаружены отклонения от нормативного расстояния 26 м'}
        </div>
        <p className="mt-1 text-xs opacity-85">
          Точек: {summary.totalPoints} / {MAX_COORDINATE_PAIRS} · Участков &lt; 26 м:{' '}
          {summary.shortSegments} · &gt; 26 м: {summary.longSegments} · Запретных мест &lt; 51 м:{' '}
          {summary.restrictedConflictCount} · Справочно (пересечения зон 51 м):{' '}
          {summary.intersectionPairsCount} пар, без пересечений: {summary.isolatedZonesCount}
        </p>
      </div>

      {/* KPI Row */}
      <div className="mt-6 grid grid-cols-2 divide-y divide-slate-200 sm:grid-cols-4 sm:divide-x sm:divide-y-0 rounded-lg border border-slate-200 bg-white">
        <div className="p-4">
          <div className="text-xs text-slate-500">Общая длина трассы</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">
            {formatMeters(summary.totalLengthMeters, 1)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Нарушения &lt; 26 м</div>
          <div
            className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
              summary.shortSegments > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {summary.shortSegments}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Запретные &lt; 51 м</div>
          <div
            className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
              summary.restrictedConflictCount > 0 ? 'text-pink-700' : 'text-emerald-700'
            }`}
          >
            {summary.restrictedConflictCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Пересечений (справ.)</div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-blue-700">
            {summary.intersectionPairsCount}
          </div>
        </div>
      </div>

      {/* Restricted places conflicts table */}
      <section className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            01. Проверка запретных мест ближе {ZONE_RADIUS_METERS} м
          </h2>
          <span className="text-[11px] text-slate-500">
            По данным открытой карты и отметкам, внесённым вручную
          </span>
        </div>

        {analysis.restrictedConflicts.length === 0 ? (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/50 px-4 py-3 text-xs text-emerald-900">
            Совпадений с запретными объектами в радиусе {ZONE_RADIUS_METERS} м не выявлено.
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-lg border border-pink-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-pink-200 bg-pink-50 text-[11px] font-semibold text-pink-950">
                  <th className="py-2.5 pl-4 pr-3">Опора</th>
                  <th className="py-2.5 px-3">Категория</th>
                  <th className="py-2.5 px-3">Объект</th>
                  <th className="py-2.5 px-3">Источник</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Расст. до границы</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pink-100">
                {analysis.restrictedConflicts.map((c) => (
                  <tr key={c.id} className="bg-pink-50/25">
                    <td className="py-2.5 pl-4 pr-3 font-medium text-slate-900">
                      {c.pointIndex}. {c.pointName}
                    </td>
                    <td className="py-2.5 px-3 text-pink-900">
                      {getRestrictedCategoryLabel(c.category)}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {c.placeName}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {c.source === 'osm' ? 'Открытая карта' : 'Вручную'}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right font-mono font-semibold tabular-nums text-pink-700">
                      {c.isInside ? 'Внутри контура' : formatMeters(c.distance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="mt-2.5 text-[11px] leading-relaxed text-slate-500">
          Контролируемые категории:{' '}
          {RESTRICTED_CATEGORIES.map((c) => c.shortLabel.toLowerCase()).join(', ')}.
          Расстояние измеряется до ближайшей границы контура здания, территории или точки объекта.
        </p>
      </section>

      {/* Segments table */}
      {analysis.segments.length > 0 && (
        <section className="mt-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              02. Контроль расстояний между опорами (проверено пар: {summary.totalPairsCount})
            </h2>
            <span className="text-[11px] text-slate-500">
              Сравнена каждая пара опор · выделены пары короче 26 м
            </span>
          </div>

          {analysis.nonAdjacentShortSegments.length > 0 && (
            <div className="mt-3 overflow-x-auto rounded-lg border border-red-200 bg-red-50/40">
              <div className="border-b border-red-200 bg-red-600 px-4 py-2 text-[11px] font-semibold text-white">
                Нарушения между несмежными парами (&lt; 26 м): {analysis.nonAdjacentShortSegments.length}
              </div>
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-red-200 bg-red-50 text-[11px] font-semibold text-red-900">
                    <th className="py-2 pl-4 pr-3">Несмежная пара опор</th>
                    <th className="py-2 px-3 text-right">Фактическое расст.</th>
                    <th className="py-2 px-3 text-right">Отклонение от 26 м</th>
                    <th className="py-2 pl-3 pr-4">Оценка</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-red-100">
                  {analysis.nonAdjacentShortSegments.map((seg) => (
                    <tr key={seg.id}>
                      <td className="py-2 pl-4 pr-3 font-medium text-red-950">
                        {seg.fromIndex}. {seg.fromName} ↔ {seg.toIndex}. {seg.toName}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-red-700">
                        {formatMeters(seg.distance)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-red-700">
                        {seg.delta >= 0 ? '+' : '−'}
                        {Math.abs(seg.delta).toFixed(2).replace('.', ',')} м
                      </td>
                      <td className="py-2 pl-3 pr-4 font-semibold text-red-700">
                        Меньше допустимого (&lt; 26 м)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 pl-4 pr-3">Соседняя пара опор</th>
                  <th className="py-2.5 px-3 text-right">Фактическое расст.</th>
                  <th className="py-2.5 px-3 text-right">Отклонение от 26 м</th>
                  <th className="py-2.5 px-3 text-right">Азимут</th>
                  <th className="py-2.5 pl-3 pr-4">Оценка</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analysis.segments.map((seg) => (
                  <tr key={seg.id} className={seg.status === 'short' ? 'bg-red-50/40' : ''}>
                    <td className="py-2.5 pl-4 pr-3 font-medium text-slate-900">
                      {seg.fromIndex}. {seg.fromName} → {seg.toIndex}. {seg.toName}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatMeters(seg.distance)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {seg.delta >= 0 ? '+' : '−'}
                      {Math.abs(seg.delta).toFixed(2).replace('.', ',')} м
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {seg.bearing.toFixed(1).replace('.', ',')}°
                    </td>
                    <td
                      className={`py-2.5 pl-3 pr-4 font-medium ${
                        seg.status === 'short'
                          ? 'text-red-700'
                          : seg.status === 'exact'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {seg.status === 'short'
                        ? 'Меньше допустимого (< 26 м)'
                        : seg.status === 'exact'
                          ? 'Соответствует (26 м)'
                          : 'Превышает норму (> 26 м)'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Intersections table (informational) */}
      <section className="mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            03. Пересечения зон (R = {ZONE_RADIUS_METERS} м)
          </h2>
          <span className="text-[11px] text-slate-500">
            Справочные данные — пересечения не являются нарушением
          </span>
        </div>
        {analysis.intersections.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            Пересечений между зонами радиуса {ZONE_RADIUS_METERS} м не выявлено.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 pl-4 pr-3">Опора A</th>
                  <th className="py-2.5 px-3">Опора B</th>
                  <th className="py-2.5 px-3 text-right">Расст. между точками</th>
                  <th className="py-2.5 px-3 text-right">Глубина наложения</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Площадь пересечения</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analysis.intersections.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pl-4 pr-3 font-medium text-slate-900">
                      {item.indexA}. {item.nameA}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {item.indexB}. {item.nameB}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatMeters(item.distance)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {formatMeters(item.overlapDepth)}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right font-mono font-semibold tabular-nums text-blue-700">
                      {formatArea(item.overlapArea)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Isolated zones summary */}
      <section className="mt-8">
        <h2 className="text-sm font-semibold text-slate-900">
          04. Координаты опор с изолированными зонами (без пересечений)
        </h2>
        {summary.isolatedZonesCount === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            Изолированных зон радиуса {ZONE_RADIUS_METERS} м нет — каждая зона пересекается минимум с одной соседней.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 pl-4 pr-3">№</th>
                  <th className="py-2.5 px-3">Опора</th>
                  <th className="py-2.5 px-3">Широта</th>
                  <th className="py-2.5 pl-3 pr-4">Долгота</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {points
                  .filter((p) => analysis.zoneStatuses[p.id]?.isIsolated)
                  .map((p) => {
                    const idx = points.findIndex((x) => x.id === p.id) + 1;
                    return (
                      <tr key={p.id}>
                        <td className="py-2.5 pl-4 pr-3 font-mono font-semibold text-emerald-700 tabular-nums">
                          {idx}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">{p.name}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                          {formatCoord(p.lat, 6)}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 font-mono tabular-nums text-slate-700">
                          {formatCoord(p.lon, 6)}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
