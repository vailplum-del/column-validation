import {
  InspectionAnalysis,
  PolePoint,
  TARGET_DISTANCE_METERS,
  ZONE_RADIUS_METERS,
} from '../types/geo';
import { getRestrictedCategoryLabel } from './restricted';

function escapeCsvCell(val: string | number): string {
  const str = String(val);
  if (str.includes(';') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportInspectionCsv(
  points: PolePoint[],
  analysis: InspectionAnalysis
): void {
  const rows: string[] = [];
  rows.push(
    [
      '№',
      'Название опоры',
      'Широта',
      'Долгота',
      'Расстояние до след. (м)',
      'Отклонение от 26 м (м)',
      'Азимут (°)',
      'Статус шага (26 м)',
      'Зона 51 м (справочно)',
      'Пересечений с опорами',
      'Запретные места (< 51 м)',
      'Мин. расст. до запретного объекта (м)',
    ]
      .map(escapeCsvCell)
      .join(';')
  );

  points.forEach((p, idx) => {
    const seg = analysis.segments[idx];
    const zone = analysis.zoneStatuses[p.id];
    const stepStatus = !seg
      ? 'Конечная точка'
      : seg.status === 'short'
        ? 'Нарушение (< 26 м)'
        : seg.status === 'exact'
          ? 'Норма (строго 26 м)'
          : 'Превышение (> 26 м)';

    rows.push(
      [
        idx + 1,
        p.name,
        p.lat.toFixed(7),
        p.lon.toFixed(7),
        seg ? seg.distance.toFixed(2).replace('.', ',') : '',
        seg ? seg.delta.toFixed(2).replace('.', ',') : '',
        seg ? seg.bearing.toFixed(1).replace('.', ',') : '',
        stepStatus,
        zone?.isIsolated ? 'Без пересечений' : 'Есть пересечение',
        zone ? zone.overlapCount : 0,
        zone?.hasRestrictedConflict
          ? `Нарушение (${zone.restrictedConflictCount})`
          : 'Нет',
        zone?.nearestRestrictedDistance !== null && zone?.nearestRestrictedDistance !== undefined
          ? zone.nearestRestrictedDistance.toFixed(2).replace('.', ',')
          : '',
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  });

  if (analysis.restrictedConflicts.length > 0) {
    rows.push('');
    rows.push(
      [
        'Запретные места (< 51 м)',
        'Опора',
        'Категория',
        'Название объекта',
        'Источник',
        'Расстояние до границы (м)',
      ]
        .map(escapeCsvCell)
        .join(';')
    );
    analysis.restrictedConflicts.forEach((c, i) => {
      rows.push(
        [
          i + 1,
          `${c.pointIndex}. ${c.pointName}`,
          getRestrictedCategoryLabel(c.category),
          c.placeName,
          c.source === 'osm' ? 'Открытая карта' : 'Вручную',
          c.isInside ? '0,00 (внутри)' : c.distance.toFixed(2).replace('.', ','),
        ]
          .map(escapeCsvCell)
          .join(';')
      );
    });
  }

  if (analysis.intersections.length > 0) {
    rows.push('');
    rows.push(
      [
        'Пересечение зон 51 м (справочно)',
        'Опора A',
        'Опора B',
        'Расстояние между центрами (м)',
        'Глубина наложения (м)',
        'Площадь пересечения (м²)',
      ]
        .map(escapeCsvCell)
        .join(';')
    );
    analysis.intersections.forEach((item, i) => {
      rows.push(
        [
          i + 1,
          `${item.indexA}. ${item.nameA}`,
          `${item.indexB}. ${item.nameB}`,
          item.distance.toFixed(2).replace('.', ','),
          item.overlapDepth.toFixed(2).replace('.', ','),
          Math.round(item.overlapArea),
        ]
          .map(escapeCsvCell)
          .join(';')
      );
    });
  }

  // UTF-8 BOM for proper Cyrillic rendering in Excel
  triggerDownload(
    `\uFEFF${rows.join('\r\n')}`,
    `geoopora-report-${new Date().toISOString().slice(0, 10)}.csv`,
    'text/csv;charset=utf-8;'
  );
}

export function exportInspectionGeoJson(
  points: PolePoint[],
  analysis: InspectionAnalysis
): void {
  const features: Array<Record<string, unknown>> = [];

  points.forEach((p, idx) => {
    const zone = analysis.zoneStatuses[p.id];
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [p.lon, p.lat],
      },
      properties: {
        kind: 'pole',
        index: idx + 1,
        name: p.name,
        isolatedZone: zone?.isIsolated ?? true,
        overlapCount: zone?.overlapCount ?? 0,
        hasRestrictedConflict: zone?.hasRestrictedConflict ?? false,
        restrictedConflictCount: zone?.restrictedConflictCount ?? 0,
      },
    });

    if (zone) {
      const ring = zone.circlePolygon.map(([lat, lon]) => [lon, lat]);
      ring.push(ring[0]);
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [ring],
        },
        properties: {
          kind: 'zone_51m',
          poleIndex: idx + 1,
          name: p.name,
          radiusMeters: ZONE_RADIUS_METERS,
          hasIntersection: !zone.isIsolated,
          hasRestrictedConflict: zone.hasRestrictedConflict,
        },
      });
    }
  });

  analysis.segments.forEach((seg) => {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [seg.from[1], seg.from[0]],
          [seg.to[1], seg.to[0]],
        ],
      },
      properties: {
        kind: 'segment',
        fromIndex: seg.fromIndex,
        toIndex: seg.toIndex,
        distanceMeters: Number(seg.distance.toFixed(2)),
        targetMeters: TARGET_DISTANCE_METERS,
        deltaMeters: Number(seg.delta.toFixed(2)),
        status: seg.status,
      },
    });
  });

  analysis.restrictedConflicts.forEach((c) => {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [
          [c.poleCoord[1], c.poleCoord[0]],
          [c.nearestCoord[1], c.nearestCoord[0]],
        ],
      },
      properties: {
        kind: 'restricted_conflict',
        poleIndex: c.pointIndex,
        poleName: c.pointName,
        placeName: c.placeName,
        category: getRestrictedCategoryLabel(c.category),
        distanceMeters: Number(c.distance.toFixed(2)),
      },
    });
  });

  analysis.intersections.forEach((int) => {
    const ring = int.polygon.map(([lat, lon]) => [lon, lat]);
    if (ring.length > 0) ring.push(ring[0]);
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
      properties: {
        kind: 'zone_intersection',
        poleA: int.nameA,
        poleB: int.nameB,
        distanceMeters: Number(int.distance.toFixed(2)),
        overlapAreaSqm: Math.round(int.overlapArea),
      },
    });
  });

  const geojson = {
    type: 'FeatureCollection',
    name: 'Проверка координат столбов — ГеоОпора',
    features,
  };

  triggerDownload(
    JSON.stringify(geojson, null, 2),
    `geoopora-map-${new Date().toISOString().slice(0, 10)}.geojson`,
    'application/geo+json;charset=utf-8;'
  );
}
