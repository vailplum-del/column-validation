export interface PolePoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export type RestrictedCategory =
  | 'education'
  | 'kindergarten'
  | 'child_center'
  | 'playground'
  | 'sports_ground'
  | 'memorial_cemetery'
  | 'law_enforcement'
  | 'medical_social'
  | 'religious';

export interface RestrictedCategoryMeta {
  id: RestrictedCategory;
  label: string;
  shortLabel: string;
  description: string;
}

export const RESTRICTED_CATEGORIES: RestrictedCategoryMeta[] = [
  {
    id: 'education',
    label: 'Школы, лицеи, гимназии, колледжи и другие образовательные учреждения',
    shortLabel: 'Образование',
    description: 'Школы, лицеи, гимназии, колледжи, университеты и учебные территории',
  },
  {
    id: 'kindergarten',
    label: 'Государственные и частные детские сады',
    shortLabel: 'Детские сады',
    description: 'Дошкольные учреждения и здания детских садов',
  },
  {
    id: 'child_center',
    label: 'Частные детские образовательные и развивающие центры (в т.ч. на 1-х этажах жилых домов)',
    shortLabel: 'Детские центры',
    description: 'Центры развития, языковые, художественные, музыкальные и танцевальные студии для детей',
  },
  {
    id: 'playground',
    label: 'Детские и игровые площадки, песочницы, карусели',
    shortLabel: 'Площадки',
    description: 'Игровые зоны, песочницы, карусели, качели и горки',
  },
  {
    id: 'sports_ground',
    label: 'Спортивные площадки, корты, воркаут, стадионы, ФОК и спортзалы',
    shortLabel: 'Спортплощадки',
    description: 'Уличные спортплощадки, игровые корты, турники, воркаут, стадионы и спортивные центры',
  },
  {
    id: 'memorial_cemetery',
    label: 'Кладбища, мемориалы и памятные комплексы',
    shortLabel: 'Кладбища и мемориалы',
    description: 'Кладбища, места захоронений, памятники и мемориальные комплексы',
  },
  {
    id: 'law_enforcement',
    label: 'МВД, ОВД, ГИБДД, ФСБ, УКОН и другие правоохранительные и силовые структуры',
    shortLabel: 'Силовые структуры',
    description: 'Полиция, ведомственные объекты, суды, военные и правоохранительные учреждения',
  },
  {
    id: 'medical_social',
    label: 'Больницы, поликлиники, диспансеры, роддома, медцентры, интернаты, детские дома, общежития',
    shortLabel: 'Медицина и соц.',
    description: 'Медицинские учреждения, диспансеры, роддома, интернаты, детдома и общежития',
  },
  {
    id: 'religious',
    label: 'Храмы, церкви, мечети, часовни, синагоги и монастыри',
    shortLabel: 'Религиозные',
    description: 'Религиозные сооружения и их ограждённые территории',
  },
];

export interface RestrictedPlace {
  id: string;
  category: RestrictedCategory;
  name: string;
  source: 'osm' | 'manual';
  osmType?: 'node' | 'way' | 'relation';
  osmId?: number;
  center: [number, number]; // [lat, lon]
  geometryType: 'point' | 'polygon' | 'polyline';
  rings: Array<Array<[number, number]>>; // outer/component rings in [lat, lon]
  tagSummary?: string;
}

export interface RestrictedConflict {
  id: string;
  pointId: string;
  pointIndex: number; // 1-based
  pointName: string;
  placeId: string;
  placeName: string;
  category: RestrictedCategory;
  source: 'osm' | 'manual';
  distance: number; // exact meters to nearest edge/point (0 if inside)
  isInside: boolean;
  poleCoord: [number, number];
  nearestCoord: [number, number];
  midpoint: [number, number];
}

export type SegmentStatus = 'short' | 'exact' | 'long';

export interface SegmentAnalysis {
  id: string;
  index: number;
  fromId: string;
  toId: string;
  fromIndex: number; // 1-based
  toIndex: number; // 1-based
  fromName: string;
  toName: string;
  from: [number, number]; // [lat, lon]
  to: [number, number]; // [lat, lon]
  midpoint: [number, number]; // [lat, lon]
  distance: number; // meters (WGS-84)
  delta: number; // distance - TARGET_DISTANCE (26m)
  bearing: number; // degrees 0..360
  status: SegmentStatus;
  isAdjacent: boolean;
}

export interface ZoneIntersection {
  id: string;
  pointAId: string;
  pointBId: string;
  indexA: number; // 1-based
  indexB: number; // 1-based
  nameA: string;
  nameB: string;
  distance: number; // meters between centers
  overlapDepth: number; // 2 * RADIUS - distance
  overlapArea: number; // square meters (exact lens area)
  isCoincident: boolean;
  polygon: Array<[number, number]>; // [lat, lon] ring
  centroid: [number, number];
}

export interface PointZoneStatus {
  pointId: string;
  isIsolated: boolean; // true if no 51m zone overlaps any other point's 51m zone
  overlapCount: number;
  overlappingWithIndices: number[]; // 1-based
  hasShortAdjacentSegment: boolean;
  hasShortNonAdjacentSegment: boolean;
  hasRestrictedConflict: boolean; // true if strictly <= 51 m from any active restricted place
  restrictedConflictCount: number;
  nearestRestrictedDistance: number | null;
  nearestRestrictedName: string | null;
  nearestRestrictedCategory: RestrictedCategory | null;
  circlePolygon: Array<[number, number]>; // accurate 51m geodesic polygon
}

export interface AnalysisSummary {
  totalPoints: number;
  maxPoints: number;
  adjacentSegmentCount: number;
  totalPairsCount: number;
  exactSegments: number;
  shortSegments: number;
  longSegments: number;
  nonAdjacentShortCount: number;
  totalLengthMeters: number;
  minDistance: number | null;
  maxDistance: number | null;
  isolatedZonesCount: number;
  overlappingZonesCount: number;
  intersectionPairsCount: number;
  totalIntersectionAreaSqm: number;
  restrictedConflictCount: number;
  pointsWithRestrictedConflictCount: number;
}

export interface InspectionAnalysis {
  segments: SegmentAnalysis[];
  nonAdjacentShortSegments: SegmentAnalysis[];
  allPairs: SegmentAnalysis[];
  intersections: ZoneIntersection[];
  restrictedConflicts: RestrictedConflict[];
  conflictingPlaceIds: string[];
  zoneStatuses: Record<string, PointZoneStatus>;
  summary: AnalysisSummary;
}

export type BasemapKey = 'osm' | 'satellite';
export type MainTab = 'map' | 'table' | 'report' | 'admin';
export type SidebarTab = 'points' | 'segments' | 'zones' | 'restricted';

export const MAX_COORDINATE_PAIRS = 40;
export const TARGET_DISTANCE_METERS = 26;
export const ZONE_RADIUS_METERS = 51;
export const RESTRICTED_SCAN_BUFFER_METERS = 110;
export const TOLERANCE_OPTIONS = [
  { value: 0.01, label: '±0,01 м (строгий)' },
  { value: 0.05, label: '±0,05 м (по умолчанию)' },
  { value: 0.15, label: '±0,15 м (точность 6 знаков)' },
  { value: 0.5, label: '±0,50 м (допуск)' },
] as const;
