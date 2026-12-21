import { useMemo, useState } from 'react';
import { MapPin, Search, Trash2 } from 'lucide-react';
import {
  InspectionAnalysis,
  MAX_COORDINATE_PAIRS,
  PolePoint,
  TARGET_DISTANCE_METERS,
  ZONE_RADIUS_METERS,
} from '../types/geo';
import { buildYandexMapsUrl, formatMeters } from '../utils/geodesy';
import { getRestrictedCategoryLabel } from '../utils/restricted';

type FilterMode = 'all' | 'short' | 'exact' | 'long' | 'restricted' | 'isolated';

interface DataTableViewProps {
  points: PolePoint[];
  analysis: InspectionAnalysis;
  onUpdatePoint: (id: string, patch: Partial<Pick<PolePoint, 'name' | 'lat' | 'lon'>>) => void;
  onDeletePoint: (id: string) => void;
  onFocusOnMap: (id: string) => void;
  onOpenImport: () => void;
}

export function DataTableView({
  points,
  analysis,
  onUpdatePoint,
  onDeletePoint,
  onFocusOnMap,
  onOpenImport,
}: DataTableViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return points
      .map((p, idx) => ({
        point: p,
        index: idx + 1,
        seg: analysis.segments[idx] ?? null,
        zone: analysis.zoneStatuses[p.id],
      }))
      .filter((row) => {
        if (q) {
          const hit =
            row.point.name.toLowerCase().includes(q) ||
            String(row.index).includes(q) ||
            row.point.lat.toFixed(6).includes(q) ||
            row.point.lon.toFixed(6).includes(q) ||
            (row.zone?.nearestRestrictedName || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        if (filter === 'short') return row.seg?.status === 'short';
        if (filter === 'exact') return row.seg?.status === 'exact';
        if (filter === 'long') return row.seg?.status === 'long';
        if (filter === 'restricted') return Boolean(row.zone?.hasRestrictedConflict);
        if (filter === 'isolated') return Boolean(row.zone?.isIsolated);
        return true;
      });
  }, [points, analysis, search, filter]);

  const handleCoordBlur = (id: string, field: 'lat' | 'lon', value: string) => {
    const parsed = Number(value.trim().replace(',', '.'));
    if (!Number.isFinite(parsed)) return;
    if (field === 'lat' && (parsed < -90 || parsed > 90)) return;
    if (field === 'lon' && (parsed < -180 || parsed > 180)) return;
    onUpdatePoint(id, { [field]: Number(parsed.toFixed(7)) });
  };

  return (
    <div className="mx-auto w-full max-w-[1360px] px-6 py-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Ведомость координат и проверок
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {points.length} / {MAX_COORDINATE_PAIRS} точек · Целевой шаг{' '}
            {TARGET_DISTANCE_METERS} м · Радиус контроля запретных мест {ZONE_RADIUS_METERS} м
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по опоре, координатам, объекту"
              className="w-64 rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                ['all', 'Все'],
                ['short', '< 26 м'],
                ['exact', '26 м'],
                ['long', '> 26 м'],
                ['restricted', 'Запрет < 51 м'],
                ['isolated', 'Без пересеч.'],
              ] as Array<[FilterMode, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  filter === key
                    ? key === 'restricted'
                      ? 'bg-pink-600 text-white shadow-sm'
                      : 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="mt-10 rounded-xl border border-slate-200 bg-white px-6 py-16 text-center">
          <p className="text-sm font-medium text-slate-800">Нет загруженных координат</p>
          <p className="mt-1 text-xs text-slate-500">
            Добавьте точки на карте или загрузите файл с координатами.
          </p>
          <button
            type="button"
            onClick={onOpenImport}
            className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Импорт координат
          </button>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[1040px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 pl-4 pr-2 w-12">№</th>
                <th className="py-2.5 px-3">Опора</th>
                <th className="py-2.5 px-3">Широта</th>
                <th className="py-2.5 px-3">Долгота</th>
                <th className="py-2.5 px-3 text-right">До след. точки</th>
                <th className="py-2.5 px-3 text-right">Отклонение</th>
                <th className="py-2.5 px-3">Статус шага 26 м</th>
                <th className="py-2.5 px-3">Запретные места (&lt; 51 м)</th>
                <th className="py-2.5 px-3">Зона 51 м</th>
                <th className="py-2.5 pl-2 pr-4 text-right">Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    По выбранному фильтру записей не найдено.
                  </td>
                </tr>
              ) : (
                rows.map(({ point, index, seg, zone }) => (
                  <tr
                    key={point.id}
                    className={`h-11 transition-colors ${
                      zone?.hasRestrictedConflict
                        ? 'bg-pink-50/55 hover:bg-pink-50'
                        : 'hover:bg-slate-50/90'
                    }`}
                  >
                    <td
                      className={`pl-4 pr-2 font-mono font-semibold tabular-nums ${
                        zone?.hasRestrictedConflict ? 'text-pink-700' : 'text-slate-700'
                      }`}
                    >
                      {index}
                    </td>
                    <td className="px-3">
                      <input
                        type="text"
                        defaultValue={point.name}
                        key={`${point.id}-name-${point.name}`}
                        onBlur={(e) => {
                          const v = e.target.value.trim();
                          if (v && v !== point.name) onUpdatePoint(point.id, { name: v });
                        }}
                        className="w-32 rounded border border-transparent bg-transparent px-1.5 py-1 font-medium text-slate-900 hover:border-slate-200 focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="px-3">
                      <input
                        type="text"
                        defaultValue={point.lat.toFixed(6)}
                        key={`${point.id}-lat-${point.lat}`}
                        onBlur={(e) => handleCoordBlur(point.id, 'lat', e.target.value)}
                        className="w-28 rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-slate-800 tabular-nums hover:border-slate-200 focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="px-3">
                      <input
                        type="text"
                        defaultValue={point.lon.toFixed(6)}
                        key={`${point.id}-lon-${point.lon}`}
                        onBlur={(e) => handleCoordBlur(point.id, 'lon', e.target.value)}
                        className="w-28 rounded border border-transparent bg-transparent px-1.5 py-1 font-mono text-slate-800 tabular-nums hover:border-slate-200 focus:border-teal-600 focus:bg-white focus:outline-none"
                      />
                    </td>
                    <td className="px-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {seg ? formatMeters(seg.distance) : '—'}
                    </td>
                    <td
                      className={`px-3 text-right font-mono tabular-nums ${
                        !seg
                          ? 'text-slate-400'
                          : seg.status === 'short'
                            ? 'text-red-700 font-semibold'
                            : seg.status === 'exact'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                      }`}
                    >
                      {seg
                        ? `${seg.delta >= 0 ? '+' : '−'}${Math.abs(seg.delta).toFixed(2).replace('.', ',')} м`
                        : '—'}
                    </td>
                    <td
                      className={`px-3 font-medium ${
                        !seg
                          ? 'text-slate-400'
                          : seg.status === 'short'
                            ? 'text-red-700'
                            : seg.status === 'exact'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                      }`}
                    >
                      {!seg
                        ? 'Конечная точка'
                        : seg.status === 'short'
                          ? 'Меньше 26 м'
                          : seg.status === 'exact'
                            ? 'Строго 26 м'
                            : 'Больше 26 м'}
                    </td>
                    <td className="px-3">
                      {zone?.hasRestrictedConflict ? (
                        <div className="text-pink-800 font-semibold">
                          <span className="font-mono tabular-nums">
                            {zone.nearestRestrictedDistance !== null && zone.nearestRestrictedDistance < 0.25
                              ? 'Внутри'
                              : zone.nearestRestrictedDistance !== null
                                ? formatMeters(zone.nearestRestrictedDistance, 1)
                                : '< 51 м'}
                          </span>
                          {zone.nearestRestrictedCategory && (
                            <span className="font-normal text-pink-700 ml-1">
                              · {getRestrictedCategoryLabel(zone.nearestRestrictedCategory)}
                            </span>
                          )}
                        </div>
                      ) : zone?.nearestRestrictedDistance !== null && zone?.nearestRestrictedDistance !== undefined ? (
                        <span className="text-emerald-700 font-mono text-[11px] tabular-nums">
                          Чисто ({formatMeters(zone.nearestRestrictedDistance, 0)})
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td
                      className={`px-3 font-medium ${
                        zone?.isIsolated ? 'text-emerald-700' : 'text-blue-700'
                      }`}
                    >
                      {zone?.isIsolated
                        ? 'Без пересечений'
                        : `Пересечений: ${zone?.overlapCount ?? 0}`}
                    </td>
                    <td className="pl-2 pr-4 text-right whitespace-nowrap">
                      <a
                        href={buildYandexMapsUrl(point.lat, point.lon)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded border border-amber-300 bg-amber-50 align-middle text-[10px] font-bold text-red-600 hover:bg-amber-100 transition-colors"
                        title="Открыть в Яндекс Картах"
                        aria-label="Открыть в Яндекс Картах"
                      >
                        Я
                      </a>
                      <button
                        type="button"
                        onClick={() => onFocusOnMap(point.id)}
                        className="inline-flex items-center justify-center rounded p-1.5 align-middle text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                        title="Показать на карте"
                        aria-label="Показать на карте"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePoint(point.id)}
                        className="ml-1 inline-flex items-center justify-center rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer"
                        title="Удалить точку"
                        aria-label="Удалить точку"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
