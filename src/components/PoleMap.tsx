import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  EyeOff,
  Layers,
  Maximize2,
  ShieldAlert,
} from 'lucide-react';
import {
  BasemapKey,
  InspectionAnalysis,
  MAX_COORDINATE_PAIRS,
  PolePoint,
  RestrictedCategory,
  RestrictedPlace,
  TOLERANCE_OPTIONS,
  ZONE_RADIUS_METERS,
} from '../types/geo';
import {
  buildYandexMapsUrl,
  formatArea,
  formatCoord,
  formatMeters,
} from '../utils/geodesy';
import {
  computeRestrictedOverlapShapes,
  getRestrictedCategoryLabel,
} from '../utils/restricted';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface PoleMapProps {
  points: PolePoint[];
  analysis: InspectionAnalysis;
  restrictedPlaces: RestrictedPlace[];
  enabledCategories: Record<RestrictedCategory, boolean>;
  selectedId: string | null;
  focusRequest: {
    lat: number;
    lon: number;
    zoom?: number;
    bounds?: L.LatLngBoundsExpression;
    seq: number;
  } | null;
  addMode: boolean;
  onExitAddMode: () => void;
  onMapAddPoint: (lat: number, lon: number) => void;
  addRestrictedMode: boolean;
  addRestrictedCategoryLabel: string;
  onExitAddRestrictedMode: () => void;
  onMapAddRestricted: (lat: number, lon: number) => void;
  onMovePoint: (id: string, lat: number, lon: number) => void;
  onSelectPoint: (id: string) => void;
  onSelectSegment: (id: string) => void;
  onSelectIntersection: (id: string) => void;
  onSelectRestrictedConflict: (id: string) => void;
  tolerance: number;
  onToleranceChange: (val: number) => void;
  fitAllSignal: number;
}

const BASEMAPS: Record<
  BasemapKey,
  { label: string; url: string; attribution: string; maxZoom: number }
> = {
  osm: {
    label: 'Карта',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    maxZoom: 19,
  },
  satellite: {
    label: 'Спутник',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri, Maxar, Earthstar Geographics',
    maxZoom: 19,
  },
};

// Crisp white silhouette icons matching the uploaded map signs
const CATEGORY_ICON_SVG: Record<RestrictedCategory, string> = {
  // Running figure (sports grounds / courts / workout / stadiums)
  sports_ground:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="14.5" cy="4.5" r="2.2"/><path d="M13.5 8.2c-.8-.6-2-.6-2.9.1L7.3 11a1.1 1.1 0 1 0 1.4 1.7l2.2-1.7-1.4 3.8-3.7 1.9a1.2 1.2 0 1 0 1.1 2.1l4.4-2.3a1.4 1.4 0 0 0 .7-.8l.7-1.8 2.1 1.8-.9 3.6a1.2 1.2 0 1 0 2.3.6l1.2-4.6a1.3 1.3 0 0 0-.4-1.3l-2.3-2 .9-2.2 1.8 1.5c.3.2.7.3 1.1.3h1.8a1.1 1.1 0 1 0 0-2.2h-1.4l-3.4-2.5z"/></svg>',
  // Two facing playing figures (children's playgrounds)
  playground:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="7" cy="6.2" r="2"/><circle cx="17" cy="6.2" r="2"/><path d="M4.2 13.8c0-2.1 1.2-3.8 2.8-3.8.9 0 1.7.5 2.2 1.3l1.3 1.9V17H8.8v-2.7l-1-1.3v4H6.1v-4c-.4.2-.6.5-.6.9v3.1H4.2v-3.2zm15.6 0v3.2h-1.3v-3.1c0-.4-.2-.7-.6-.9v4h-1.7v-4l-1 1.3V17h-1.7v-3.8l1.3-1.9c.5-.8 1.3-1.3 2.2-1.3 1.6 0 2.8 1.7 2.8 3.8zM10.8 15.5h2.4V20h-2.4z"/></svg>',
  // Rocking horse (kindergartens)
  kindergarten:
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M16.5 4.8l1.8 1.1c.5.3.7 1 .4 1.5l-.8 1.2c-.3.4-.8.6-1.3.5l-.9-.2-1.1 3.1H16l1 3.5c-1.5.5-3.2.8-5 .8s-3.5-.3-5-.8l1.1-3.5H9L7.6 9.8 6 11a1.2 1.2 0 1 1-1.4-1.9l2.4-1.8c.5-.4 1.2-.5 1.8-.3l3.9 1 1.3-2.2c.4-.8 1.6-1.3 2.5-.8zM4.2 17.2a1.1 1.1 0 0 1 1.4-.6c1.9.8 4.1 1.2 6.4 1.2s4.5-.4 6.4-1.2a1.1 1.1 0 1 1 .9 2C17.1 19.5 14.6 20 12 20s-5.1-.5-7.3-1.4a1.1 1.1 0 0 1-.5-1.4z"/></svg>',
  // School / education
  education:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 3L2 8.2 12 13.4l8.3-4.3V15H22V8.2L12 3zm-6.5 8.1v4.2C5.5 17.6 8.4 19.5 12 19.5s6.5-1.9 6.5-4.2v-4.2L12 14.5l-6.5-3.4z"/></svg>',
  // Private child center
  child_center:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.8 5.8 6.4.9-4.6 4.5 1.1 6.4L12 17l-5.7 3.1 1.1-6.4-4.6-4.5 6.4-.9L12 2.5z"/></svg>',
  // Cemetery / memorial
  memorial_cemetery:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2.5l3.2 4.5v10.5H8.8V7L12 2.5zM5.5 19h13v2.5h-13V19z"/></svg>',
  // Law enforcement / security
  law_enforcement:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2.5l8 3.2v5.8c0 5-3.4 9.1-8 10.5-4.6-1.4-8-5.5-8-10.5V5.7L12 2.5zm0 4.5l-4 1.6v2.9c0 2.9 1.7 5.5 4 6.6 2.3-1.1 4-3.7 4-6.6V8.6L12 7z"/></svg>',
  // Medical & social facilities
  medical_social:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6v-6z"/></svg>',
  // Religious buildings (temple / church / mosque / chapel)
  religious:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2.2l1.6 2.6c1.9 1.1 3.4 2.7 3.9 4.7H6.5c.5-2 2-3.6 3.9-4.7L12 2.2zM4.5 11.2h15V21h-5v-4.2a2.5 2.5 0 0 0-5 0V21h-5v-9.8z"/></svg>',
};

// Categories corresponding to the 4 uploaded map icons — always highlighted with a bright circle around the sign
const UPLOADED_SIGN_CATEGORIES = new Set<RestrictedCategory>([
  'sports_ground',
  'playground',
  'kindergarten',
]);

function ensureHatchPattern(map: L.Map): boolean {
  const pane = map.getPane('overlayPane');
  if (!pane) return false;
  const svg = pane.querySelector('svg');
  if (!svg) return false;

  if (svg.querySelector('#overlap-hatch-pattern')) {
    return true;
  }

  const ns = 'http://www.w3.org/2000/svg';
  let defs = svg.querySelector('defs');
  if (!defs) {
    defs = document.createElementNS(ns, 'defs');
    svg.insertBefore(defs, svg.firstChild);
  }

  const pattern = document.createElementNS(ns, 'pattern');
  pattern.setAttribute('id', 'overlap-hatch-pattern');
  pattern.setAttribute('width', '8');
  pattern.setAttribute('height', '8');
  pattern.setAttribute('patternUnits', 'userSpaceOnUse');
  pattern.setAttribute('patternTransform', 'rotate(45)');

  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', '8');
  bg.setAttribute('height', '8');
  bg.setAttribute('fill', '#2563eb');
  bg.setAttribute('fill-opacity', '0.14');
  pattern.appendChild(bg);

  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', '0');
  line.setAttribute('y1', '0');
  line.setAttribute('x2', '0');
  line.setAttribute('y2', '8');
  line.setAttribute('stroke', '#1d4ed8');
  line.setAttribute('stroke-width', '1.8');
  line.setAttribute('stroke-opacity', '0.45');
  pattern.appendChild(line);

  defs.appendChild(pattern);
  return true;
}

function ensureRestrictedHatchPattern(map: L.Map): boolean {
  const pane = map.getPane('overlayPane');
  if (!pane) return false;
  const svg = pane.querySelector('svg');
  if (!svg) return false;

  if (svg.querySelector('#restricted-conflict-hatch')) {
    return true;
  }

  const ns = 'http://www.w3.org/2000/svg';
  let defs = svg.querySelector('defs');
  if (!defs) {
    defs = document.createElementNS(ns, 'defs');
    svg.insertBefore(defs, svg.firstChild);
  }

  const pattern = document.createElementNS(ns, 'pattern');
  pattern.setAttribute('id', 'restricted-conflict-hatch');
  pattern.setAttribute('width', '9');
  pattern.setAttribute('height', '9');
  pattern.setAttribute('patternUnits', 'userSpaceOnUse');
  pattern.setAttribute('patternTransform', 'rotate(-45)');

  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', '9');
  bg.setAttribute('height', '9');
  bg.setAttribute('fill', '#ff007f');
  bg.setAttribute('fill-opacity', '0.42');
  pattern.appendChild(bg);

  const stripe = document.createElementNS(ns, 'line');
  stripe.setAttribute('x1', '0');
  stripe.setAttribute('y1', '0');
  stripe.setAttribute('x2', '0');
  stripe.setAttribute('y2', '9');
  stripe.setAttribute('stroke', '#ffffff');
  stripe.setAttribute('stroke-width', '2');
  stripe.setAttribute('stroke-opacity', '0.5');
  pattern.appendChild(stripe);

  defs.appendChild(pattern);
  return true;
}

export function PoleMap({
  points,
  analysis,
  restrictedPlaces,
  enabledCategories,
  selectedId,
  focusRequest,
  addMode,
  onExitAddMode,
  onMapAddPoint,
  addRestrictedMode,
  addRestrictedCategoryLabel,
  onExitAddRestrictedMode,
  onMapAddRestricted,
  onMovePoint,
  onSelectPoint,
  onSelectSegment,
  onSelectIntersection,
  onSelectRestrictedConflict,
  tolerance,
  onToleranceChange,
  fitAllSignal,
}: PoleMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);

  const zonesLayerRef = useRef<L.LayerGroup | null>(null);
  const intersectionsLayerRef = useRef<L.LayerGroup | null>(null);
  const restrictedLayerRef = useRef<L.LayerGroup | null>(null);
  const restrictedOverlapsLayerRef = useRef<L.LayerGroup | null>(null);
  const linesLayerRef = useRef<L.LayerGroup | null>(null);
  const labelsLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const didInitialFitRef = useRef(false);

  const [basemap, setBasemap] = useState<BasemapKey>('osm');
  const [showZones, setShowZones] = useState(true);
  const [showIntersections, setShowIntersections] = useState(true);
  const [showRestricted, setShowRestricted] = useState(true);
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [legendOpen, setLegendOpen] = useState(true);

  const addModeRef = useRef(addMode);
  const addRestrictedModeRef = useRef(addRestrictedMode);
  const onMapAddPointRef = useRef(onMapAddPoint);
  const onMapAddRestrictedRef = useRef(onMapAddRestricted);
  const onExitAddModeRef = useRef(onExitAddMode);
  const onExitAddRestrictedModeRef = useRef(onExitAddRestrictedMode);
  const onMovePointRef = useRef(onMovePoint);
  const onSelectPointRef = useRef(onSelectPoint);
  const onSelectSegmentRef = useRef(onSelectSegment);
  const onSelectIntersectionRef = useRef(onSelectIntersection);
  const onSelectRestrictedConflictRef = useRef(onSelectRestrictedConflict);

  useEffect(() => {
    addModeRef.current = addMode;
    addRestrictedModeRef.current = addRestrictedMode;
    onMapAddPointRef.current = onMapAddPoint;
    onMapAddRestrictedRef.current = onMapAddRestricted;
    onExitAddModeRef.current = onExitAddMode;
    onExitAddRestrictedModeRef.current = onExitAddRestrictedMode;
    onMovePointRef.current = onMovePoint;
    onSelectPointRef.current = onSelectPoint;
    onSelectSegmentRef.current = onSelectSegment;
    onSelectIntersectionRef.current = onSelectIntersection;
    onSelectRestrictedConflictRef.current = onSelectRestrictedConflict;
  });

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [55.7558, 37.6173],
      zoom: 12,
      zoomControl: false,
      preferCanvas: false, // SVG renderer required for crisp hatch pattern on overlap lenses
    });

    L.control
      .zoom({
        position: 'topleft',
        zoomInTitle: 'Приблизить',
        zoomOutTitle: 'Отдалить',
      })
      .addTo(map);
    L.control.scale({ position: 'bottomright', imperial: false, metric: true }).addTo(map);

    const tile = L.tileLayer(BASEMAPS.osm.url, {
      attribution: BASEMAPS.osm.attribution,
      maxZoom: BASEMAPS.osm.maxZoom,
    }).addTo(map);

    const zonesLayer = L.layerGroup().addTo(map);
    const intersectionsLayer = L.layerGroup().addTo(map);
    const restrictedLayer = L.layerGroup().addTo(map);
    const restrictedOverlapsLayer = L.layerGroup().addTo(map);
    const linesLayer = L.layerGroup().addTo(map);
    const labelsLayer = L.layerGroup().addTo(map);
    const markersLayer = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (addRestrictedModeRef.current) {
        onMapAddRestrictedRef.current(e.latlng.lat, e.latlng.lng);
        return;
      }
      if (addModeRef.current) {
        onMapAddPointRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    mapRef.current = map;
    tileLayerRef.current = tile;
    zonesLayerRef.current = zonesLayer;
    intersectionsLayerRef.current = intersectionsLayer;
    restrictedLayerRef.current = restrictedLayer;
    restrictedOverlapsLayerRef.current = restrictedOverlapsLayer;
    linesLayerRef.current = linesLayer;
    labelsLayerRef.current = labelsLayer;
    markersLayerRef.current = markersLayer;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // ESC exits placement modes
  useEffect(() => {
    if (!addMode && !addRestrictedMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (addModeRef.current) onExitAddModeRef.current();
        if (addRestrictedModeRef.current) onExitAddRestrictedModeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [addMode, addRestrictedMode]);

  // Swap basemap tiles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = BASEMAPS[basemap];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [basemap]);

  const fitAllPoints = (animate = true) => {
    const map = mapRef.current;
    if (!map || points.length === 0) return;

    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lon], 18, { animate });
      return;
    }

    const latLngs: L.LatLngExpression[] = [];
    points.forEach((p) => {
      const z = analysis.zoneStatuses[p.id];
      if (showZones && z) {
        latLngs.push(
          z.circlePolygon[0],
          z.circlePolygon[18],
          z.circlePolygon[36],
          z.circlePolygon[54]
        );
      } else {
        latLngs.push([p.lat, p.lon]);
      }
    });

    const bounds = L.latLngBounds(latLngs);
    map.fitBounds(bounds, {
      padding: [48, 48],
      maxZoom: 19,
      animate,
    });
  };

  useEffect(() => {
    if (!didInitialFitRef.current && points.length > 0 && mapRef.current) {
      didInitialFitRef.current = true;
      setTimeout(() => fitAllPoints(false), 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points.length]);

  useEffect(() => {
    if (fitAllSignal > 0 && points.length > 0) {
      fitAllPoints(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitAllSignal]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusRequest) return;
    if (focusRequest.bounds) {
      map.fitBounds(focusRequest.bounds, {
        padding: [70, 70],
        maxZoom: 19,
        animate: true,
      });
    } else {
      map.flyTo(
        [focusRequest.lat, focusRequest.lon],
        focusRequest.zoom ?? Math.max(map.getZoom(), 18),
        { duration: 0.45 }
      );
    }
  }, [focusRequest]);

  // Render all vector layers
  useEffect(() => {
    const map = mapRef.current;
    const zonesLayer = zonesLayerRef.current;
    const intersectionsLayer = intersectionsLayerRef.current;
    const restrictedLayer = restrictedLayerRef.current;
    const restrictedOverlapsLayer = restrictedOverlapsLayerRef.current;
    const linesLayer = linesLayerRef.current;
    const labelsLayer = labelsLayerRef.current;
    const markersLayer = markersLayerRef.current;

    if (
      !map ||
      !zonesLayer ||
      !intersectionsLayer ||
      !restrictedLayer ||
      !restrictedOverlapsLayer ||
      !linesLayer ||
      !labelsLayer ||
      !markersLayer
    ) {
      return;
    }

    zonesLayer.clearLayers();
    intersectionsLayer.clearLayers();
    restrictedLayer.clearLayers();
    restrictedOverlapsLayer.clearLayers();
    linesLayer.clearLayers();
    labelsLayer.clearLayers();
    markersLayer.clearLayers();

    const conflictingPlaceSet = new Set(analysis.conflictingPlaceIds);

    // 1. Render 51 m radius zones
    if (showZones) {
      // Draw neutral overlapping zones first, then isolated emerald, then bright magenta restricted conflicts on top!
      const overlappingNormal = points.filter((p) => {
        const z = analysis.zoneStatuses[p.id];
        return z && !z.isIsolated && !z.hasRestrictedConflict;
      });
      const isolatedNormal = points.filter((p) => {
        const z = analysis.zoneStatuses[p.id];
        return z && z.isIsolated && !z.hasRestrictedConflict;
      });
      const restrictedConflictPoints = points.filter(
        (p) => analysis.zoneStatuses[p.id]?.hasRestrictedConflict
      );

      overlappingNormal.forEach((p) => {
        const idx = points.findIndex((item) => item.id === p.id) + 1;
        const z = analysis.zoneStatuses[p.id];
        if (!z) return;
        const isSel = selectedId === p.id;
        const poly = L.polygon(z.circlePolygon, {
          color: isSel ? '#1e40af' : '#3b82f6',
          weight: isSel ? 2.5 : 1.5,
          opacity: isSel ? 0.95 : 0.72,
          fillColor: '#60a5fa',
          fillOpacity: isSel ? 0.14 : 0.06,
          dashArray: '5 4',
          interactive: true,
        });
        poly.bindTooltip(
          `<div class="font-semibold">${idx}. ${p.name}</div><div class="text-sky-300 mt-0.5">Радиус 51 м · Пересечений: ${z.overlapCount}</div>`,
          { className: 'geo-tooltip', sticky: true }
        );
        poly.on('click', (e) => {
          if (addModeRef.current || addRestrictedModeRef.current) return;
          L.DomEvent.stopPropagation(e);
          onSelectPointRef.current(p.id);
        });
        zonesLayer.addLayer(poly);
      });

      isolatedNormal.forEach((p) => {
        const idx = points.findIndex((item) => item.id === p.id) + 1;
        const z = analysis.zoneStatuses[p.id];
        if (!z) return;
        const isSel = selectedId === p.id;
        const poly = L.polygon(z.circlePolygon, {
          color: isSel ? '#065f46' : '#059669',
          weight: isSel ? 3 : 2,
          opacity: 0.92,
          fillColor: '#10b981',
          fillOpacity: isSel ? 0.28 : 0.19,
          interactive: true,
        });
        poly.bindTooltip(
          `<div class="font-semibold">${idx}. ${p.name}</div><div class="text-emerald-300 mt-0.5">Радиус 51 м · Пересечений нет</div>`,
          { className: 'geo-tooltip', sticky: true }
        );
        poly.on('click', (e) => {
          if (addModeRef.current || addRestrictedModeRef.current) return;
          L.DomEvent.stopPropagation(e);
          onSelectPointRef.current(p.id);
        });
        zonesLayer.addLayer(poly);
      });

      // Highlight poles closer than 51 m to any restricted place in BRIGHT VIVID MAGENTA
      restrictedConflictPoints.forEach((p) => {
        const idx = points.findIndex((item) => item.id === p.id) + 1;
        const z = analysis.zoneStatuses[p.id];
        if (!z) return;
        const isSel = selectedId === p.id;
        const poly = L.polygon(z.circlePolygon, {
          color: isSel ? '#9d174d' : '#ff006e',
          weight: isSel ? 3.8 : 3,
          opacity: 0.98,
          fillColor: '#ff007f',
          fillOpacity: isSel ? 0.28 : 0.2,
          interactive: true,
        });
        poly.bindTooltip(
          `<div class="font-semibold">${idx}. ${p.name}</div>
           <div class="text-pink-300 mt-0.5 font-medium">Зона 51 м заходит на запретное место (${z.restrictedConflictCount})</div>
           ${z.nearestRestrictedDistance !== null ? `<div class="text-slate-200 tabular-nums">Ближайшее: ${formatMeters(z.nearestRestrictedDistance, 1)}</div>` : ''}`,
          { className: 'geo-tooltip', sticky: true }
        );
        poly.on('click', (e) => {
          if (addModeRef.current || addRestrictedModeRef.current) return;
          L.DomEvent.stopPropagation(e);
          onSelectPointRef.current(p.id);
        });
        zonesLayer.addLayer(poly);
      });
    }

    // 2. Render neutral blue pole-to-pole intersection lenses (NOT a violation!)
    if (showZones && showIntersections && analysis.intersections.length > 0) {
      analysis.intersections.forEach((item) => {
        const isSel = selectedId === item.id;
        const lens = L.polygon(item.polygon, {
          color: isSel ? '#1e3a8a' : '#2563eb',
          weight: isSel ? 2.5 : 1.2,
          opacity: isSel ? 0.95 : 0.65,
          fillColor: '#3b82f6',
          fillOpacity: isSel ? 0.36 : 0.2,
          interactive: true,
        });

        lens.bindTooltip(
          `<div class="font-semibold">Пересечение зон: ${item.indexA} ↔ ${item.indexB}</div>
           <div class="text-slate-200 mt-0.5 tabular-nums">Между опорами: ${formatMeters(item.distance)}</div>
           <div class="text-sky-300 tabular-nums">Общая зона: ${formatMeters(item.overlapDepth)} · ${formatArea(item.overlapArea)}</div>`,
          { className: 'geo-tooltip', sticky: true }
        );

        lens.on('click', (e) => {
          if (addModeRef.current || addRestrictedModeRef.current) return;
          L.DomEvent.stopPropagation(e);
          onSelectIntersectionRef.current(item.id);
        });

        intersectionsLayer.addLayer(lens);
      });

      requestAnimationFrame(() => {
        if (ensureHatchPattern(map)) {
          intersectionsLayer.eachLayer((layer) => {
            if (layer instanceof L.Polygon) {
              const el = layer.getElement();
              if (el) {
                el.setAttribute('fill', 'url(#overlap-hatch-pattern)');
                el.setAttribute('fill-opacity', '0.88');
              }
            }
          });
        }
      });
    }

    // 3. Render restricted places from OSM + manual entries
    if (showRestricted) {
      const visiblePlaces = restrictedPlaces.filter((pl) => enabledCategories[pl.category]);
      const nearbyPlaces = visiblePlaces.filter((pl) => !conflictingPlaceSet.has(pl.id));
      const conflictPlaces = visiblePlaces.filter((pl) => conflictingPlaceSet.has(pl.id));

      const conflictPolygons: L.Polygon[] = [];

      const drawPlace = (place: RestrictedPlace, isConflict: boolean) => {
        const catLabel = getRestrictedCategoryLabel(place.category);
        const srcLabel = place.source === 'osm' ? 'Открытая карта' : 'Добавлено вручную';
        const areaNote =
          place.geometryType === 'polygon'
            ? 'Учитывается вся область внутри границ'
            : 'Точечный объект на карте';
        const safePlaceName = escapeHtml(place.name);
        const yandexPlaceUrl = buildYandexMapsUrl(place.center[0], place.center[1], 19);
        const tooltipHtml = `<div class="font-semibold">${safePlaceName}</div>
          <div class="text-[11px] ${isConflict ? 'text-pink-300 font-medium' : 'text-slate-300'} mt-0.5">${catLabel} · ${srcLabel}</div>
          <div class="text-[11px] text-slate-300 mt-0.5">${areaNote}</div>
          ${isConflict ? '<div class="text-[11px] text-pink-200 font-semibold mt-0.5">Зона 51 м заходит за границы объекта (недопустимо)</div>' : '<div class="text-[11px] text-slate-400 mt-0.5">Вне зоны 51 м от опор</div>'}`;
        const popupHtml = `<div style="min-width:190px;font-family:Manrope,system-ui,sans-serif;font-size:12px;line-height:1.35">
          <div style="font-weight:700;color:#0f172a">${safePlaceName}</div>
          <div style="color:${isConflict ? '#be185d' : '#475569'};margin-top:2px;font-size:11px">${catLabel} · ${srcLabel}</div>
          <a href="${yandexPlaceUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:6px;margin-top:8px;padding:5px 10px;border-radius:6px;border:1px solid #fcd34d;background:#fffbeb;color:#dc2626;font-weight:600;font-size:11px;text-decoration:none">Я · Открыть в Яндекс Картах</a>
        </div>`;

        if (place.geometryType === 'polygon' && place.rings.length > 0) {
          place.rings.forEach((ring) => {
            if (isConflict) {
              // High-contrast white outer casing so vivid magenta pops on both OSM and satellite maps
              const casing = L.polygon(ring, {
                color: '#ffffff',
                weight: 7,
                opacity: 0.9,
                fill: false,
                interactive: false,
              });
              restrictedLayer.addLayer(casing);
            }
            const poly = L.polygon(ring, {
              color: isConflict ? '#ff006e' : '#64748b',
              weight: isConflict ? 3.5 : 1.4,
              opacity: isConflict ? 1 : 0.65,
              fillColor: isConflict ? '#ff007f' : '#94a3b8',
              fillOpacity: isConflict ? 0.46 : 0.14,
              dashArray: isConflict ? undefined : '3 3',
            });
            poly.bindTooltip(tooltipHtml, { className: 'geo-tooltip', sticky: true });
            poly.bindPopup(popupHtml);
            restrictedLayer.addLayer(poly);
            if (isConflict) {
              conflictPolygons.push(poly);
            }
          });
        } else if (place.geometryType === 'polyline' && place.rings.length > 0) {
          place.rings.forEach((ring) => {
            if (isConflict) {
              const casing = L.polyline(ring, {
                color: '#ffffff',
                weight: 9,
                opacity: 0.88,
                interactive: false,
              });
              restrictedLayer.addLayer(casing);
            }
            const pl = L.polyline(ring, {
              color: isConflict ? '#ff006e' : '#64748b',
              weight: isConflict ? 4.5 : 2,
              opacity: isConflict ? 1 : 0.65,
            });
            pl.bindTooltip(tooltipHtml, { className: 'geo-tooltip', sticky: true });
            pl.bindPopup(popupHtml);
            restrictedLayer.addLayer(pl);
          });
        } else if (place.geometryType === 'point' && isConflict) {
          // Draw a vivid highlight halo zone around point-only icons (sports, playground, kindergarten nodes)
          const haloOuter = L.circle(place.center, {
            radius: 16,
            color: '#ffffff',
            weight: 6,
            opacity: 0.88,
            fill: false,
            interactive: false,
          });
          const halo = L.circle(place.center, {
            radius: 16,
            color: '#ff006e',
            weight: 3,
            opacity: 1,
            fillColor: '#ff007f',
            fillOpacity: 0.42,
            interactive: true,
          });
          halo.bindTooltip(tooltipHtml, { className: 'geo-tooltip', sticky: true });
          halo.bindPopup(popupHtml);
          restrictedLayer.addLayer(haloOuter);
          restrictedLayer.addLayer(halo);
        }

        // Crisp category silhouette icon badge at center
        // Uploaded sign categories (sports ground, playground, kindergarten) are ALWAYS circled brightly
        const isUploadedSign = UPLOADED_SIGN_CATEGORIES.has(place.category);
        if (place.geometryType === 'point' || isConflict || isUploadedSign) {
          const size = isUploadedSign
            ? isConflict
              ? 34
              : 28
            : isConflict
              ? 32
              : 24;
          const badgeClass = isUploadedSign
            ? isConflict
              ? 'restricted-dot-sign-active'
              : 'restricted-dot-sign'
            : isConflict
              ? 'restricted-dot-active'
              : 'restricted-dot-nearby';
          const pin = L.marker(place.center, {
            zIndexOffset: isConflict ? 540 : isUploadedSign ? 260 : 120,
            icon: L.divIcon({
              className: 'restricted-marker-wrapper',
              html: `<div class="restricted-dot ${badgeClass}">${CATEGORY_ICON_SVG[place.category]}</div>`,
              iconSize: [size, size],
              iconAnchor: [size / 2, size / 2],
            }),
          });
          pin.bindTooltip(tooltipHtml, {
            className: 'geo-tooltip',
            direction: 'top',
            offset: [0, -(size / 2 + 2)],
          });
          pin.bindPopup(popupHtml);
          restrictedLayer.addLayer(pin);
        }
      };

      nearbyPlaces.forEach((pl) => drawPlace(pl, false));
      conflictPlaces.forEach((pl) => drawPlace(pl, true));

      if (conflictPolygons.length > 0) {
        requestAnimationFrame(() => {
          if (ensureRestrictedHatchPattern(map)) {
            conflictPolygons.forEach((poly) => {
              const el = poly.getElement();
              if (el) {
                el.setAttribute('fill', 'url(#restricted-conflict-hatch)');
                el.setAttribute('fill-opacity', '1');
              }
            });
          }
        });
      }

      // Draw exact translucent-black overlap zones where a pole's 51 m radius enters a forbidden boundary
      const placeById = new Map(visiblePlaces.map((pl) => [pl.id, pl]));
      analysis.restrictedConflicts.forEach((c) => {
        const place = placeById.get(c.placeId);
        if (!place) return;
        const isSel = selectedId === c.id;
        const overlap = computeRestrictedOverlapShapes(
          c.poleCoord,
          ZONE_RADIUS_METERS,
          place,
          16
        );
        const overlapTooltip = `<div class="font-semibold">Заход в запретную зону</div>
          <div class="text-slate-200 mt-0.5">Опора ${c.pointIndex} → ${c.placeName}</div>
          <div class="tabular-nums text-pink-300 mt-0.5">${
            c.isInside ? 'Опора внутри границ объекта' : `Расстояние до границы: ${formatMeters(c.distance, 1)}`
          }</div>`;

        overlap.polygons.forEach((ring) => {
          const poly = L.polygon(ring, {
            color: '#000000',
            weight: isSel ? 3 : 2.2,
            opacity: 0.92,
            fillColor: '#000000',
            fillOpacity: isSel ? 0.62 : 0.48,
            interactive: true,
          });
          poly.bindTooltip(overlapTooltip, { className: 'geo-tooltip', sticky: true });
          poly.on('click', (e) => {
            if (addModeRef.current || addRestrictedModeRef.current) return;
            L.DomEvent.stopPropagation(e);
            onSelectRestrictedConflictRef.current(c.id);
          });
          restrictedOverlapsLayer.addLayer(poly);
        });

        overlap.polylines.forEach((seg) => {
          const pl = L.polyline(seg, {
            color: '#000000',
            weight: isSel ? 7 : 6,
            opacity: isSel ? 0.78 : 0.62,
            interactive: true,
          });
          pl.bindTooltip(overlapTooltip, { className: 'geo-tooltip', sticky: true });
          pl.on('click', (e) => {
            if (addModeRef.current || addRestrictedModeRef.current) return;
            L.DomEvent.stopPropagation(e);
            onSelectRestrictedConflictRef.current(c.id);
          });
          restrictedOverlapsLayer.addLayer(pl);
        });
      });

      // Draw bright vivid magenta connector lines + distance badges for every <= 51 m conflict
      analysis.restrictedConflicts.forEach((c) => {
        const isSel = selectedId === c.id;
        if (!c.isInside) {
          const link = L.polyline([c.poleCoord, c.nearestCoord], {
            color: '#ff006e',
            weight: isSel ? 4.5 : 3,
            opacity: 0.98,
            dashArray: '6 4',
          });
          link.bindTooltip(
            `<div class="font-semibold text-pink-300">Опора ${c.pointIndex} ↔ ${c.placeName}</div>
             <div class="tabular-nums mt-0.5">Расстояние: ${formatMeters(c.distance, 1)} (≤ 51 м)</div>`,
            { className: 'geo-tooltip', sticky: true }
          );
          link.on('click', (e) => {
            if (addModeRef.current || addRestrictedModeRef.current) return;
            L.DomEvent.stopPropagation(e);
            onSelectRestrictedConflictRef.current(c.id);
          });
          linesLayer.addLayer(link);
        }

        const labelText = c.isInside
          ? 'Внутри'
          : `${c.distance.toFixed(1).replace('.', ',')} м`;
        const badge = L.marker(c.isInside ? c.poleCoord : c.midpoint, {
          interactive: true,
          zIndexOffset: 480,
          icon: L.divIcon({
            className: 'distance-label-wrapper',
            html: `<div class="distance-badge distance-badge-restricted">${labelText}</div>`,
            iconSize: [0, 0],
            iconAnchor: [0, c.isInside ? -26 : 0],
          }),
        });
        badge.on('click', (e) => {
          if (addModeRef.current || addRestrictedModeRef.current) return;
          L.DomEvent.stopPropagation(e);
          onSelectRestrictedConflictRef.current(c.id);
        });
        labelsLayer.addLayer(badge);
      });
    }

    // 4. Render non-adjacent < 26 m violations prominently in bright red (dashed)
    analysis.nonAdjacentShortSegments.forEach((seg) => {
      const isSel = selectedId === seg.id;
      const line = L.polyline([seg.from, seg.to], {
        color: '#dc2626',
        weight: isSel ? 5 : 3.5,
        opacity: 0.96,
        dashArray: '6 4',
      });
      line.bindTooltip(
        `<div class="font-semibold text-red-300">Несмежная пара ${seg.fromIndex} ↔ ${seg.toIndex}</div>
         <div class="tabular-nums">${formatMeters(seg.distance)} (&lt; 26 м)</div>`,
        { className: 'geo-tooltip', sticky: true }
      );
      line.on('click', (e) => {
        if (addModeRef.current || addRestrictedModeRef.current) return;
        L.DomEvent.stopPropagation(e);
        onSelectSegmentRef.current(seg.id);
      });
      linesLayer.addLayer(line);

      const badge = L.marker(seg.midpoint, {
        interactive: true,
        zIndexOffset: isSel ? 460 : 390,
        icon: L.divIcon({
          className: 'distance-label-wrapper',
          html: `<div class="distance-badge distance-badge-short">${seg.distance.toFixed(1).replace('.', ',')} м</div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        }),
      });
      badge.on('click', (e) => {
        if (addModeRef.current || addRestrictedModeRef.current) return;
        L.DomEvent.stopPropagation(e);
        onSelectSegmentRef.current(seg.id);
      });
      labelsLayer.addLayer(badge);
    });

    // 4b. If the user explicitly selected a non-adjacent >= 26 m pair from the comparison list, show it temporarily
    if (selectedId && selectedId.startsWith('nonadj-')) {
      const selPair = analysis.allPairs.find(
        (s) => s.id === selectedId && s.status !== 'short'
      );
      if (selPair) {
        const line = L.polyline([selPair.from, selPair.to], {
          color: '#334155',
          weight: 2.5,
          opacity: 0.85,
          dashArray: '5 5',
        });
        line.bindTooltip(
          `<div class="font-semibold">Пара ${selPair.fromIndex} ↔ ${selPair.toIndex}</div>
           <div class="tabular-nums">${formatMeters(selPair.distance)} (норма ≥ 26 м)</div>`,
          { className: 'geo-tooltip', sticky: true }
        );
        linesLayer.addLayer(line);

        const badge = L.marker(selPair.midpoint, {
          interactive: false,
          zIndexOffset: 380,
          icon: L.divIcon({
            className: 'distance-label-wrapper',
            html: `<div class="distance-badge distance-badge-exact">${selPair.distance.toFixed(1).replace('.', ',')} м</div>`,
            iconSize: [0, 0],
            iconAnchor: [0, 0],
          }),
        });
        labelsLayer.addLayer(badge);
      }
    }

    // 5. Render adjacent chain lines + mandatory distance labels for < 26 m
    analysis.segments.forEach((seg) => {
      const isSel = selectedId === seg.id;
      const color =
        seg.status === 'short'
          ? '#dc2626'
          : seg.status === 'exact'
            ? '#059669'
            : '#d97706';

      const line = L.polyline([seg.from, seg.to], {
        color,
        weight: isSel ? 5.5 : seg.status === 'short' ? 4 : 3,
        opacity: isSel ? 1 : 0.92,
        dashArray: seg.status === 'long' ? '7 6' : undefined,
      });

      const statusLabel =
        seg.status === 'short'
          ? 'Меньше допустимого (< 26 м)'
          : seg.status === 'exact'
            ? 'Строго 26 м (норма)'
            : 'Больше 26 м';

      line.bindTooltip(
        `<div class="font-semibold">Отрезок ${seg.fromIndex} → ${seg.toIndex}</div>
         <div class="tabular-nums mt-0.5">Длина: ${formatMeters(seg.distance)} (${seg.delta >= 0 ? '+' : ''}${seg.delta.toFixed(2).replace('.', ',')} м)</div>
         <div class="text-slate-300">${statusLabel}</div>`,
        { className: 'geo-tooltip', sticky: true }
      );
      line.on('click', (e) => {
        if (addModeRef.current || addRestrictedModeRef.current) return;
        L.DomEvent.stopPropagation(e);
        onSelectSegmentRef.current(seg.id);
      });
      linesLayer.addLayer(line);

      if (seg.status === 'short' || showAllLabels || isSel) {
        const badgeClass =
          seg.status === 'short'
            ? 'distance-badge-short'
            : seg.status === 'exact'
              ? 'distance-badge-exact'
              : 'distance-badge-long';

        const badge = L.marker(seg.midpoint, {
          interactive: true,
          zIndexOffset: seg.status === 'short' ? 400 : 300,
          icon: L.divIcon({
            className: 'distance-label-wrapper',
            html: `<div class="distance-badge ${badgeClass}">${seg.distance.toFixed(1).replace('.', ',')} м</div>`,
            iconSize: [0, 0],
            iconAnchor: [0, 0],
          }),
        });
        badge.on('click', (e) => {
          if (addModeRef.current || addRestrictedModeRef.current) return;
          L.DomEvent.stopPropagation(e);
          onSelectSegmentRef.current(seg.id);
        });
        labelsLayer.addLayer(badge);
      }
    });

    // 6. Render draggable numbered pole markers
    points.forEach((p, idx) => {
      const z = analysis.zoneStatuses[p.id];
      const isSel = selectedId === p.id;
      const pinTone = z?.hasRestrictedConflict
        ? 'pole-pin-restricted'
        : z?.hasShortAdjacentSegment || z?.hasShortNonAdjacentSegment
          ? 'pole-pin-violation'
          : z?.isIsolated
            ? 'pole-pin-isolated'
            : 'pole-pin-overlap';

      const marker = L.marker([p.lat, p.lon], {
        draggable: !addMode && !addRestrictedMode,
        zIndexOffset: isSel ? 1000 : z?.hasRestrictedConflict ? 800 + idx : 500 + idx,
        icon: L.divIcon({
          className: 'pole-marker-wrapper',
          html: `<div class="pole-pin ${pinTone} ${isSel ? 'pole-pin-selected' : ''}">${idx + 1}</div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      });

      const safePoleName = escapeHtml(p.name);
      const yandexPoleUrl = buildYandexMapsUrl(p.lat, p.lon, 18);

      marker.bindTooltip(
        `<div class="font-semibold">${idx + 1}. ${safePoleName}</div>
         <div class="font-mono text-[11px] text-slate-300 mt-0.5 tabular-nums">${formatCoord(p.lat, 6)}, ${formatCoord(p.lon, 6)}</div>
         ${
           z?.hasRestrictedConflict
             ? `<div class="text-[11px] text-pink-300 font-medium mt-0.5">Запретное место &lt; 51 м (${z.restrictedConflictCount})</div>`
             : ''
         }
         <div class="text-[11px] ${z?.isIsolated ? 'text-emerald-300' : 'text-sky-300'} mt-0.5">${
           z?.isIsolated
             ? 'Зона 51 м: без пересечений'
             : `Зона 51 м: пересечений ${z?.overlapCount ?? 0}`
         }</div>
         <div class="text-[10px] text-slate-400 mt-1">Клик — открыть в Яндекс Картах · перетаскивание — сдвиг</div>`,
        { className: 'geo-tooltip', direction: 'top', offset: [0, -14] }
      );
      marker.bindPopup(
        `<div style="min-width:190px;font-family:Manrope,system-ui,sans-serif;font-size:12px;line-height:1.35">
          <div style="font-weight:700;color:#0f172a">${idx + 1}. ${safePoleName}</div>
          <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;color:#475569;margin-top:2px">${formatCoord(p.lat, 6)}, ${formatCoord(p.lon, 6)}</div>
          <a href="${yandexPoleUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:6px;margin-top:8px;padding:5px 10px;border-radius:6px;border:1px solid #fcd34d;background:#fffbeb;color:#dc2626;font-weight:600;font-size:11px;text-decoration:none">Я · Открыть в Яндекс Картах</a>
        </div>`
      );

      marker.on('click', (e) => {
        if (addModeRef.current || addRestrictedModeRef.current) return;
        L.DomEvent.stopPropagation(e);
        onSelectPointRef.current(p.id);
      });

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onMovePointRef.current(
          p.id,
          Number(pos.lat.toFixed(7)),
          Number(pos.lng.toFixed(7))
        );
      });

      markersLayer.addLayer(marker);
    });
  }, [
    points,
    analysis,
    restrictedPlaces,
    enabledCategories,
    selectedId,
    showZones,
    showIntersections,
    showRestricted,
    showAllLabels,
    addMode,
    addRestrictedMode,
  ]);

  const anyPlacementMode = addMode || addRestrictedMode;

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-200">
      <div
        ref={containerRef}
        className={`h-full w-full ${anyPlacementMode ? 'cursor-crosshair' : ''}`}
      />

      {/* Placement instruction banner */}
      {addMode && (
        <div className="pointer-events-auto absolute top-4 left-1/2 z-[1000] -translate-x-1/2 flex items-center gap-3 rounded-lg border border-slate-900 bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">
          <Crosshair className="h-4 w-4 shrink-0 text-teal-400" />
          <span className="whitespace-nowrap">
            Нажмите на карту для установки столба ({points.length} / {MAX_COORDINATE_PAIRS})
          </span>
          <button
            type="button"
            onClick={onExitAddMode}
            className="ml-1 rounded bg-white/15 px-2.5 py-0.5 text-xs font-medium text-white hover:bg-white/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Готово
          </button>
        </div>
      )}

      {addRestrictedMode && (
        <div className="pointer-events-auto absolute top-4 left-1/2 z-[1000] -translate-x-1/2 flex items-center gap-3 rounded-lg border border-pink-700 bg-pink-700 px-4 py-2 text-sm text-white shadow-lg">
          <ShieldAlert className="h-4 w-4 shrink-0 text-pink-100" />
          <span className="whitespace-nowrap">
            Нажмите на карту для отметки объекта («{addRestrictedCategoryLabel}»)
          </span>
          <button
            type="button"
            onClick={onExitAddRestrictedMode}
            className="ml-1 rounded bg-white/20 px-2.5 py-0.5 text-xs font-medium text-white hover:bg-white/30 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Готово
          </button>
        </div>
      )}

      {/* Floating top-right map control bar */}
      <div className="no-print absolute top-4 right-4 z-[900] flex flex-col items-end gap-2">
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm backdrop-blur-sm">
          {(Object.keys(BASEMAPS) as BasemapKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setBasemap(key)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                basemap === key
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {BASEMAPS[key].label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setShowRestricted((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showRestricted
                ? 'bg-pink-50 text-pink-800 hover:bg-pink-100'
                : 'text-slate-500 hover:bg-slate-100'
            }`}
            title="Показать или скрыть запретные места (школы, детсады, детские и спортплощадки, кладбища, силовые структуры)"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Запретные
          </button>

          <button
            type="button"
            onClick={() => setShowZones((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showZones
                ? 'bg-teal-50 text-teal-800 hover:bg-teal-100'
                : 'text-slate-500 hover:bg-slate-100'
            }`}
            title="Показать или скрыть зоны радиуса 51 м"
          >
            <Layers className="h-3.5 w-3.5" />
            Зоны 51 м
          </button>

          <button
            type="button"
            onClick={() => setShowIntersections((v) => !v)}
            disabled={!showZones}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              showIntersections && showZones
                ? 'bg-blue-50 text-blue-800 hover:bg-blue-100'
                : 'text-slate-500 hover:bg-slate-100'
            }`}
            title="Показать или скрыть справочные пересечения зон 51 м"
          >
            Пересечения
          </button>

          <button
            type="button"
            onClick={() => setShowAllLabels((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showAllLabels
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
            title="По умолчанию цифры показываются только для участков короче 26 м"
          >
            {showAllLabels ? (
              <Eye className="h-3.5 w-3.5" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" />
            )}
            Все длины
          </button>

          <button
            type="button"
            onClick={() => fitAllPoints(true)}
            disabled={points.length === 0}
            className="inline-flex items-center justify-center rounded-md p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Поместить все точки в кадр"
            aria-label="Поместить все точки в кадр"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Empty map notice */}
      {points.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-[800] flex items-center justify-center p-6">
          <div className="max-w-sm rounded-lg border border-slate-200 bg-white/95 px-6 py-5 text-center shadow-sm backdrop-blur-sm">
            <p className="text-sm font-semibold text-slate-900">Нет точек на карте</p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Загрузите файл, вставьте список координат или включите режим «На карте», чтобы расставить до {MAX_COORDINATE_PAIRS} опор вручную.
            </p>
          </div>
        </div>
      )}

      {/* Compact legend (bottom-left) */}
      <div className="no-print absolute bottom-6 left-4 z-[900] w-64 rounded-lg border border-slate-200 bg-white/95 shadow-sm backdrop-blur-sm">
        <button
          type="button"
          onClick={() => setLegendOpen((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 rounded-t-lg transition-colors cursor-pointer"
        >
          <span>Обозначения</span>
          {legendOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
          )}
        </button>

        {legendOpen && (
          <div className="border-t border-slate-200 px-3 py-2.5 space-y-2 text-[11px] text-slate-700">
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-3.5 w-5 rounded-sm border-2 border-black bg-black/50 shrink-0" />
              <span className="font-semibold text-slate-900">Область захода на запретную границу</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span
                className="inline-block h-3.5 w-5 rounded-sm border-2 border-[#ff006e] shrink-0"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(-45deg, rgba(255,0,127,0.52), rgba(255,0,127,0.52) 2.5px, rgba(255,255,255,0.68) 2.5px, rgba(255,255,255,0.68) 4px)',
                }}
              />
              <span className="font-semibold text-pink-900">Запретное место (зона 51 м заходит)</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-3.5 w-5 rounded-sm border border-dashed border-slate-500 bg-slate-400/20 shrink-0" />
              <span>Запретное место (&gt; 51 м)</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-3.5 w-3.5 ml-0.5 mr-1 rounded-full border-2 border-white bg-[#ff5500] ring-2 ring-[#ff5500]/40 shrink-0" />
              <span>Значки: сад, площадка, спорт</span>
            </div>
            <div className="h-px bg-slate-100 my-1" />
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-0.5 w-5 bg-red-600 shrink-0" />
              <span>Линия &lt; 26 м (с цифрой длины)</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-0.5 w-5 bg-emerald-600 shrink-0" />
              <span>Линия строго 26 м (норма)</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-0 w-5 border-t-2 border-dashed border-amber-600 shrink-0" />
              <span>Линия &gt; 26 м (превышение)</span>
            </div>
            <div className="h-px bg-slate-100 my-1" />
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-3.5 w-5 rounded-sm border border-emerald-600 bg-emerald-500/20 shrink-0" />
              <span>Зона 51 м без пересечений</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-3.5 w-5 rounded-sm border border-dashed border-blue-500 bg-blue-400/12 shrink-0" />
              <span>Зона 51 м с пересечением</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span
                className="inline-block h-3.5 w-5 rounded-sm border border-blue-700 shrink-0"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(45deg, rgba(37,99,235,0.16), rgba(37,99,235,0.16) 2px, rgba(29,78,216,0.44) 2px, rgba(29,78,216,0.44) 3.5px)',
                }}
              />
              <span>Пересечение зон 51 м</span>
            </div>
          </div>
        )}
      </div>

      {/* Precision tolerance selector */}
      <div className="no-print absolute bottom-12 right-4 z-[900] flex items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-sm backdrop-blur-sm">
        <label htmlFor="tolerance-select" className="font-medium text-slate-600 whitespace-nowrap">
          Допуск 26 м:
        </label>
        <select
          id="tolerance-select"
          value={tolerance}
          onChange={(e) => onToleranceChange(Number(e.target.value))}
          className="font-mono text-[11px] font-medium text-slate-900 bg-transparent focus:outline-none cursor-pointer"
        >
          {TOLERANCE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
