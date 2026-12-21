import {
  InspectionAnalysis,
  PolePoint,
  RESTRICTED_CATEGORIES,
  RestrictedCategory,
  RestrictedConflict,
  RestrictedPlace,
  ZONE_RADIUS_METERS,
} from '../types/geo';
import { geodesicInverse } from './geodesy';

const DEG_TO_RAD = Math.PI / 180;

const OVERPASS_ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.vk.com/osm/tools/overpass/api/interpreter',
];

const OSM_MAP_API_BASE = 'https://api.openstreetmap.org/api/0.6/map.json';

const CATEGORY_LABEL_MAP: Record<RestrictedCategory, string> = RESTRICTED_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item.shortLabel;
    return acc;
  },
  {} as Record<RestrictedCategory, string>
);

export function getRestrictedCategoryLabel(category: RestrictedCategory): string {
  return CATEGORY_LABEL_MAP[category];
}

const DEFAULT_NAMES: Record<RestrictedCategory, string> = {
  education: 'Образовательное учреждение',
  kindergarten: 'Детский сад',
  child_center: 'Детский развивающий центр',
  playground: 'Детская площадка',
  sports_ground: 'Спортивная площадка',
  memorial_cemetery: 'Кладбище / мемориал',
  law_enforcement: 'Правоохранительная / силовая структура',
  medical_social: 'Медицинское / социальное учреждение',
  religious: 'Религиозный объект',
};

const LAW_ENFORCEMENT_NAME_RE =
  /(мвд|овд|омвд|умвд|увд|гувд|гибдд|гаи|фсб|фсо|укон|фскн|росгвард|омон|собр|следственн|ск\s*рф|прокурат|полици|участков|военком|отдел\s*полиц|пункт\s*полиц|police|fsb|gibdd)/i;

const CHILD_CENTER_NAME_RE =
  /(детск\w*\s*(центр|клуб|студ|академ|развив|досуг|творч|школ|кружок|секци|площад)|центр\s*развити|развивающ|монтессори|логопед|продл[её]нк|бэби|беби|малыш|ясли|юный|подготовк\w*\s*к\s*школе|кружок|робототехник|ментальн\w*\s*арифм|скорочтени|мини[- ]?сад)/i;

const KINDERGARTEN_NAME_RE =
  /(детск\w*\s*сад|дет\.?\s*сад|детсад|д\/с\b|доу\b|мдоу\b|мбдоу\b|мадоу\b|гбдоу\b|ндоу\b|чдоу\b|ясли[- ]?сад|ясли\b|кристаллик|kindergarten|preschool|nursery)/i;

const PLAYGROUND_NAME_RE =
  /(детск\w*\s*(площад|зон|городок)|игров\w*\s*(площад|зон|комплекс|городок)|песочниц|карусел|качел|балансир|качал|горк[аи]\b|лазалк|seesaw|springy|climbingframe|playhouse|zipwire|balance[_\s-]*beam|playground|play[_\s-]*area)/i;

const SPORTS_GROUND_NAME_RE =
  /(спорт\w*\s*площад|спортплощад|спортивн\w*\s*(площад|комплекс|центр|зал|школ|ядро|корт)|воркаут|workout|турник|тренаж[её]р|баскетбольн|волейбольн|футбольн|мини[- ]?футбол|хоккейн|корт\b|стадион|дюсш|сдюсшор|фок\b|фск\b|физкультурн|спортзал|площадк\w*\s*для\s*игр)/i;

const EDUCATION_NAME_RE = /(школ|лицей|гимнази|колледж|техникум|училищ|университет|институт|академи|сош\b|гбоу|мбоу|school|college)/i;

const MEMORIAL_NAME_RE = /(кладбищ|мемориал|памятник|памятн\w*\s*комплекс|братск\w*\s*могил|вечный\s*огонь|обелиск|монумент|склеп|погост|cemetery|memorial)/i;

const MEDICAL_SOCIAL_NAME_RE =
  /(больниц|поликлиник|диспансер|роддом|родильн\w*\s*дом|медцентр|мед\.?\s*центр|медицинск\w*\s*(центр|учрежден|клиник)|клиник|госпитал|хоспис|интернат|детск\w*\s*дом|дом\s*реб[её]нка|дом\s*престарел|общежити|пансионат|реабилитацион\w*\s*центр|санатори|психоневролог|наркологич|противотуберкул|кожно[- ]?венер|онкодиспансер|женск\w*\s*консультац|hospital|clinic|maternity|dormitory|orphanage|nursing\s*home|hospice)/i;

const VET_OR_EXCLUDED_HEALTH_RE = /(ветеринар|\bвет\.?\b|\bзоо|аптек|оптик|veterinar|pharmacy)/i;

const RELIGIOUS_NAME_RE =
  /(храм|церков|церкви|собор|часовн|монастыр|мечет|синагог|кост[её]л|кирх|дацан|подворь|молитвенн|дом\s*молитв|приход|епархи|church|cathedral|chapel|mosque|synagogue|monastery|temple)/i;

interface OverpassCoord {
  lat: number;
  lon: number;
}

interface OverpassMember {
  type: 'node' | 'way' | 'relation';
  role?: string;
  geometry?: OverpassCoord[];
  lat?: number;
  lon?: number;
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  tags?: Record<string, string>;
  geometry?: OverpassCoord[];
  center?: OverpassCoord;
  members?: OverpassMember[];
}

function classifyTags(tags: Record<string, string>): RestrictedCategory | null {
  const amenity = (tags.amenity || '').toLowerCase();
  const building = (tags.building || '').toLowerCase();
  const landuse = (tags.landuse || '').toLowerCase();
  const leisure = (tags.leisure || '').toLowerCase();
  const historic = (tags.historic || '').toLowerCase();
  const office = (tags.office || '').toLowerCase();
  const gov = (tags.government || '').toLowerCase();
  const education = (tags.education || '').toLowerCase();
  const social = (tags.social_facility || '').toLowerCase();
  const nameCombined = `${tags.name || ''} ${tags['name:ru'] || ''} ${tags.official_name || ''} ${tags.description || ''} ${tags.operator || ''}`;

  // 1. Law enforcement & security agencies
  if (
    amenity === 'police' ||
    amenity === 'courthouse' ||
    amenity === 'prison' ||
    landuse === 'military' ||
    building === 'military' ||
    /^(police|security|law_enforcement|intelligence|customs|prosecutor|court|prison|military)$/.test(
      gov
    ) ||
    ((office === 'government' || office === 'administrative' || amenity === 'public_building' || Boolean(building)) &&
      LAW_ENFORCEMENT_NAME_RE.test(nameCombined))
  ) {
    return 'law_enforcement';
  }

  // 2. Playgrounds, seesaws, sandpits, carousels, swings
  if (
    leisure === 'playground' ||
    leisure === 'play_area' ||
    amenity === 'playground' ||
    landuse === 'playground' ||
    Boolean(tags.playground) ||
    Boolean(tags['playground:theme']) ||
    (!tags.shop && PLAYGROUND_NAME_RE.test(nameCombined))
  ) {
    return 'playground';
  }

  // 2b. Sports grounds, workout zones, courts, stadiums, pitches (running figure map icon)
  if (
    !tags.shop &&
    (
      /^(pitch|sports_centre|sports_pitch|fitness_station|fitness_centre|track|stadium|ice_rink|sports_hall)$/.test(leisure) ||
      Boolean(tags.fitness_station) ||
      tags.club === 'sport' ||
      (Boolean(tags.sport) && tags.sport !== 'shooting' && amenity !== 'parking' && !office) ||
      /^(sports_hall|sports_centre|stadium)$/.test(building) ||
      /^(dojo|sports_centre|sports_hall)$/.test(amenity) ||
      /^(recreation_ground|winter_sports)$/.test(landuse) ||
      SPORTS_GROUND_NAME_RE.test(nameCombined)
    )
  ) {
    return 'sports_ground';
  }

  // 3. Cemeteries, memorials, monuments
  if (
    landuse === 'cemetery' ||
    amenity === 'grave_yard' ||
    /^(memorial|monument|battlefield|tomb|wayside_cross)$/.test(historic) ||
    Boolean(tags.memorial) ||
    ((Boolean(historic) || leisure === 'park') && MEMORIAL_NAME_RE.test(nameCombined))
  ) {
    return 'memorial_cemetery';
  }

  // 4. Kindergartens (public and private)
  if (
    /^(kindergarten|preschool|nursery)$/.test(amenity) ||
    building === 'kindergarten' ||
    education === 'kindergarten' ||
    (KINDERGARTEN_NAME_RE.test(nameCombined) && !amenity.includes('parking'))
  ) {
    return 'kindergarten';
  }

  // 5. Private child educational & developmental centers (incl. 1st floor of residential buildings)
  if (
    /^(childcare|prep_school|music_school|language_school|dancing_school|art_school|training|youth_centre)$/.test(
      amenity
    ) ||
    /^(day_care|youth_centre|group_home)$/.test(social) ||
    tags.community_centre === 'youth_centre' ||
    /^(centre|tutoring|music_school|language_school|dancing_school)$/.test(education) ||
    ((Boolean(office) || Boolean(tags.shop) || Boolean(tags.club) || amenity === 'community_centre' || leisure === 'dance' || leisure === 'sports_centre') &&
      CHILD_CENTER_NAME_RE.test(nameCombined)) ||
    CHILD_CENTER_NAME_RE.test(nameCombined)
  ) {
    return 'child_center';
  }

  // 6. Schools, lyceums, gymnasiums, colleges, universities
  if (
    /^(school|college|university)$/.test(amenity) ||
    /^(school|college|university)$/.test(building) ||
    landuse === 'education' ||
    office === 'educational_institution' ||
    /^(school|college|university|academy)$/.test(education) ||
    ((Boolean(office) || Boolean(building)) && EDUCATION_NAME_RE.test(nameCombined))
  ) {
    return 'education';
  }

  // 7. Religious buildings & worship sites (churches, mosques, chapels, synagogues, monasteries)
  if (
    /^(place_of_worship|monastery)$/.test(amenity) ||
    /^(church|cathedral|chapel|mosque|synagogue|temple|shrine|monastery|religious)$/.test(building) ||
    landuse === 'religious' ||
    /^(monastery|wayside_shrine)$/.test(historic) ||
    (!tags.shop &&
      !tags.highway &&
      amenity !== 'parking' &&
      amenity !== 'restaurant' &&
      amenity !== 'cafe' &&
      amenity !== 'bus_station' &&
      tags.railway !== 'station' &&
      RELIGIOUS_NAME_RE.test(nameCombined) &&
      (Boolean(building) || Boolean(amenity) || Boolean(landuse) || Boolean(historic)))
  ) {
    return 'religious';
  }

  // 8. Medical & social institutions (hospitals, clinics, dispensaries, maternity, orphanages, boarding schools, dormitories)
  const healthcare = (tags.healthcare || '').toLowerCase();
  const isExcludedHealthcare =
    healthcare === 'veterinary' ||
    healthcare === 'pharmacy' ||
    healthcare === 'optometrist' ||
    amenity === 'pharmacy' ||
    amenity === 'veterinary' ||
    tags.shop === 'chemist' ||
    tags.shop === 'optician';

  if (
    !isExcludedHealthcare &&
    !VET_OR_EXCLUDED_HEALTH_RE.test(nameCombined) &&
    (
      /^(hospital|clinic|doctors|nursing_home|social_facility|hospice|maternity)$/.test(amenity) ||
      /^(hospital|dormitory)$/.test(building) ||
      Boolean(social) ||
      (Boolean(healthcare) &&
        /^(hospital|clinic|centre|center|doctor|hospice|rehabilitation|dialysis|nursing_home|blood_bank|blood_donation|laboratory|psychotherapist|counselling|midwife|birthing_centre|sanatorium|dentist)$/.test(
          healthcare
        )) ||
      (!tags.shop &&
        !tags.highway &&
        amenity !== 'parking' &&
        (Boolean(building) || Boolean(amenity) || Boolean(office) || Boolean(landuse)) &&
        MEDICAL_SOCIAL_NAME_RE.test(nameCombined))
    )
  ) {
    return 'medical_social';
  }

  return null;
}

function summarizeTags(tags: Record<string, string>, category: RestrictedCategory): string {
  const parts: string[] = [];
  if (tags.playground) {
    const pg = tags.playground.toLowerCase();
    if (pg.includes('seesaw') || pg.includes('teeter')) parts.push('качели-балансир');
    else if (pg.includes('sand')) parts.push('песочница');
    else if (pg.includes('carousel') || pg.includes('roundabout')) parts.push('карусель');
    else if (pg.includes('swing')) parts.push('качели');
    else if (pg.includes('slide')) parts.push('горка');
    else if (pg.includes('springy')) parts.push('качалка');
    else if (pg.includes('climbing')) parts.push('лазалка');
    else if (pg.includes('playhouse')) parts.push('игровой домик');
    else if (pg.includes('balance')) parts.push('балансир');
    else parts.push(`элемент: ${tags.playground}`);
  }
  if (tags.healthcare) parts.push(`healthcare: ${tags.healthcare}`);
  else if (tags.social_facility) parts.push(`social: ${tags.social_facility}`);
  else if (tags.amenity) parts.push(tags.amenity);
  else if (tags.leisure) parts.push(tags.leisure);
  else if (tags.landuse) parts.push(tags.landuse);
  else if (tags.historic) parts.push(tags.historic);
  else if (tags.office) parts.push(tags.office);
  else if (tags.building && tags.building !== 'yes') parts.push(tags.building);

  if (tags['addr:street'] && tags['addr:housenumber']) {
    parts.push(`${tags['addr:street']}, ${tags['addr:housenumber']}`);
  }

  return parts.length > 0 ? parts.slice(0, 2).join(' · ') : getRestrictedCategoryLabel(category);
}

function computeCentroid(rings: Array<Array<[number, number]>>): [number, number] {
  let sumLat = 0;
  let sumLon = 0;
  let count = 0;
  for (const ring of rings) {
    for (const [lat, lon] of ring) {
      sumLat += lat;
      sumLon += lon;
      count++;
    }
  }
  if (count === 0) return [0, 0];
  return [sumLat / count, sumLon / count];
}

function coordsClose(a: [number, number], b: [number, number]): boolean {
  return Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
}

/**
 * Connects split outer member ways of an OSM multipolygon relation into continuous rings
 * so point-in-polygon checks work accurately when a pole sits inside a large territory.
 */
function stitchOuterRings(segments: Array<Array<[number, number]>>): Array<Array<[number, number]>> {
  const remaining = segments.filter((s) => s.length >= 2).map((s) => s.slice());
  const rings: Array<Array<[number, number]>> = [];

  while (remaining.length > 0) {
    const current = remaining.shift()!;
    let merged = true;
    while (merged && !coordsClose(current[0], current[current.length - 1])) {
      merged = false;
      const tail = current[current.length - 1];
      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        if (coordsClose(tail, cand[0])) {
          current.push(...cand.slice(1));
          remaining.splice(i, 1);
          merged = true;
          break;
        }
        if (coordsClose(tail, cand[cand.length - 1])) {
          current.push(...cand.slice(0, -1).reverse());
          remaining.splice(i, 1);
          merged = true;
          break;
        }
      }
    }
    rings.push(current);
  }

  return rings;
}

function elementToRestrictedPlace(el: OverpassElement): RestrictedPlace | null {
  const tags = el.tags || {};
  const category = classifyTags(tags);
  if (!category) return null;

  const rawName =
    tags['name:ru'] ||
    tags.name ||
    tags.short_name ||
    tags.official_name ||
    tags.description;

  const name = rawName?.trim() || DEFAULT_NAMES[category];
  const tagSummary = summarizeTags(tags, category);

  if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
    return {
      id: `osm-node-${el.id}`,
      category,
      name,
      source: 'osm',
      osmType: 'node',
      osmId: el.id,
      center: [el.lat, el.lon],
      geometryType: 'point',
      rings: [[[el.lat, el.lon]]],
      tagSummary,
    };
  }

  if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 2) {
    const ring: Array<[number, number]> = el.geometry.map((g) => [g.lat, g.lon]);
    const isClosed = ring.length >= 4 && coordsClose(ring[0], ring[ring.length - 1]);
    const center: [number, number] = el.center
      ? [el.center.lat, el.center.lon]
      : computeCentroid([ring]);

    return {
      id: `osm-way-${el.id}`,
      category,
      name,
      source: 'osm',
      osmType: 'way',
      osmId: el.id,
      center,
      geometryType: isClosed ? 'polygon' : 'polyline',
      rings: [ring],
      tagSummary,
    };
  }

  if (el.type === 'relation' && Array.isArray(el.members)) {
    const rawRings: Array<Array<[number, number]>> = [];
    for (const m of el.members) {
      if (m.role === 'inner') continue;
      if (Array.isArray(m.geometry) && m.geometry.length >= 2) {
        rawRings.push(m.geometry.map((g) => [g.lat, g.lon]));
      }
    }
    const rings = stitchOuterRings(rawRings);
    if (rings.length === 0 && el.center) {
      return {
        id: `osm-rel-${el.id}`,
        category,
        name,
        source: 'osm',
        osmType: 'relation',
        osmId: el.id,
        center: [el.center.lat, el.center.lon],
        geometryType: 'point',
        rings: [[[el.center.lat, el.center.lon]]],
        tagSummary,
      };
    }
    if (rings.length > 0) {
      return {
        id: `osm-rel-${el.id}`,
        category,
        name,
        source: 'osm',
        osmType: 'relation',
        osmId: el.id,
        center: el.center ? [el.center.lat, el.center.lon] : computeCentroid(rings),
        geometryType: 'polygon',
        rings,
        tagSummary,
      };
    }
  }

  if (el.center) {
    return {
      id: `osm-${el.type}-${el.id}`,
      category,
      name,
      source: 'osm',
      osmType: el.type,
      osmId: el.id,
      center: [el.center.lat, el.center.lon],
      geometryType: 'point',
      rings: [[[el.center.lat, el.center.lon]]],
      tagSummary,
    };
  }

  return null;
}

export interface BoundingBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export function computePointsBbox(
  points: PolePoint[],
  marginMeters = 120
): BoundingBox | null {
  if (points.length === 0) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }

  const midLat = (minLat + maxLat) / 2;
  const latDegMargin = marginMeters / 111132.9;
  const cosLat = Math.max(0.15, Math.cos(midLat * DEG_TO_RAD));
  const lonDegMargin = marginMeters / (111412.8 * cosLat);

  return {
    south: Number((minLat - latDegMargin).toFixed(6)),
    west: Number((minLon - lonDegMargin).toFixed(6)),
    north: Number((maxLat + latDegMargin).toFixed(6)),
    east: Number((maxLon + lonDegMargin).toFixed(6)),
  };
}

export function isBboxContained(inner: BoundingBox, outer: BoundingBox): boolean {
  return (
    inner.south >= outer.south &&
    inner.west >= outer.west &&
    inner.north <= outer.north &&
    inner.east <= outer.east
  );
}

/**
 * Groups nearby poles into tight bounding boxes so spread-out sets of up to 40 points
 * query only the relevant corridors instead of one huge slow rectangle.
 */
export function computeClusterBboxes(
  points: PolePoint[],
  marginMeters = 140,
  mergeDistanceMeters = 320
): BoundingBox[] {
  if (points.length === 0) return [];
  const clusters: PolePoint[][] = [];
  const visited = new Array(points.length).fill(false);

  for (let i = 0; i < points.length; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const cluster: PolePoint[] = [points[i]];
    const queue: PolePoint[] = [points[i]];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (let j = 0; j < points.length; j++) {
        if (visited[j]) continue;
        const { distance } = geodesicInverse(curr.lat, curr.lon, points[j].lat, points[j].lon);
        if (distance <= mergeDistanceMeters) {
          visited[j] = true;
          cluster.push(points[j]);
          queue.push(points[j]);
        }
      }
    }
    clusters.push(cluster);
  }

  const boxes: BoundingBox[] = [];
  for (const cluster of clusters) {
    const box = computePointsBbox(cluster, marginMeters);
    if (box) boxes.push(box);
  }
  // Keep query size compact if points are scattered into many isolated islands
  if (boxes.length > 6) {
    const single = computePointsBbox(points, marginMeters);
    return single ? [single] : boxes.slice(0, 6);
  }
  return boxes;
}

function buildTagOverpassQuery(bboxes: BoundingBox[]): string {
  const statements: string[] = [];
  for (const bbox of bboxes) {
    const b = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
    statements.push(
      `  nwr["amenity"~"^(school|college|university|kindergarten|preschool|nursery|childcare|prep_school|music_school|language_school|dancing_school|art_school|training|police|courthouse|prison|grave_yard|dojo|playground|sports_centre|sports_hall|youth_centre|hospital|clinic|doctors|nursing_home|social_facility|hospice|maternity|place_of_worship|monastery)$"](${b});`,
      `  nwr["building"~"^(school|college|university|kindergarten|military|sports_hall|sports_centre|stadium|hospital|dormitory|church|cathedral|chapel|mosque|synagogue|temple|shrine|monastery|religious)$"](${b});`,
      `  nwr["landuse"~"^(education|cemetery|military|recreation_ground|winter_sports|playground|religious)$"](${b});`,
      `  nwr["leisure"~"^(playground|play_area|pitch|sports_centre|sports_pitch|fitness_station|fitness_centre|track|stadium|ice_rink|sports_hall)$"](${b});`,
      `  nwr["playground"](${b});`,
      `  nwr["playground:theme"](${b});`,
      `  nwr["fitness_station"](${b});`,
      `  nwr["club"="sport"](${b});`,
      `  nwr["sport"](${b});`,
      `  nwr["healthcare"~"^(hospital|clinic|centre|center|doctor|hospice|rehabilitation|dialysis|nursing_home|blood_bank|blood_donation|laboratory|psychotherapist|counselling|midwife|birthing_centre|sanatorium|dentist)$"](${b});`,
      `  nwr["historic"~"^(memorial|monument|battlefield|tomb|monastery|wayside_shrine)$"](${b});`,
      `  nwr["memorial"](${b});`,
      `  nwr["office"="educational_institution"](${b});`,
      `  nwr["education"~"^(school|college|university|kindergarten|centre|academy|tutoring|music_school|language_school|dancing_school)$"](${b});`,
      `  nwr["social_facility"](${b});`,
      `  nwr["community_centre"="youth_centre"](${b});`,
      `  nwr["government"~"^(police|security|law_enforcement|intelligence|customs|prosecutor|court|prison|military)$"](${b});`
    );
  }

  return `
[out:json][timeout:12];
(
${statements.join('\n')}
);
out geom;
`.trim();
}

function buildNameRegexOverpassQuery(bboxes: BoundingBox[]): string {
  const statements: string[] = [];
  for (const bbox of bboxes) {
    const b = `${bbox.south},${bbox.west},${bbox.north},${bbox.east}`;
    statements.push(
      `  nwr["name"~"МВД|ОВД|ОМВД|УМВД|УВД|ГУВД|ГИБДД|ГАИ|ФСБ|ФСО|УКОН|ФСКН|Росгвард|ОМОН|СОБР|Следственн|Прокурат|Полици|Военком",i](${b});`,
      `  nwr["name"~"детск.*(сад|центр|клуб|студ|развив|школ|кружок|секци|творч|площад|городок|зон)|дет\\.?[[:space:]]*сад|детсад|д/с|мдоу|мбдоу|мадоу|гбдоу|чдоу|кристаллик|игров.*(площад|зон|комплекс|городок)|песочниц|карусел|качел|балансир|seesaw|центр[[:space:]]+развити|развивающ|монтессори|логопед|продл[её]нк|ясли|лицей|гимнази|колледж|кладбищ|мемориал",i](${b});`,
      `  nwr["name"~"спорт.*площад|спортплощад|спортивн.*(площад|комплекс|центр|зал|корт)|воркаут|workout|турник|тренаж[её]р|баскетбольн|волейбольн|футбольн|хоккейн|корт|стадион|дюсш|сдюсшор|фок|фск|физкультурн|спортзал",i](${b});`,
      `  nwr["name"~"больниц|поликлиник|диспансер|роддом|родильн|медцентр|мед\\.?[[:space:]]*центр|медицинск.*(центр|учрежден|клиник)|клиник|госпитал|хоспис|интернат|детск.*дом|дом[[:space:]]+реб[её]нка|дом[[:space:]]+престарел|общежити|пансионат|реабилитацион|санатори|психоневролог|наркологич|онкодиспансер|женск.*консультац",i](${b});`,
      `  nwr["name"~"храм|церков|церкви|собор|часовн|монастыр|мечет|синагог|кост[её]л|кирх|дацан|подворь|молитвенн|дом[[:space:]]+молитв|приход",i](${b});`
    );
  }

  return `
[out:json][timeout:12];
(
${statements.join('\n')}
);
out geom;
`.trim();
}

async function runOverpassElementsRace(
  query: string,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<OverpassElement[]> {
  if (externalSignal?.aborted) {
    throw new DOMException('Запрос отменён', 'AbortError');
  }

  const controllers = OVERPASS_ENDPOINTS.map(() => new AbortController());
  const abortAll = () => controllers.forEach((c) => c.abort());

  const onExternalAbort = () => abortAll();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  const timeoutId = window.setTimeout(() => abortAll(), timeoutMs);

  try {
    const requests = OVERPASS_ENDPOINTS.map(async (endpoint, i) => {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          Accept: 'application/json',
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: controllers[i].signal,
      });

      if (!response.ok) {
        throw new Error(`Код ответа сервера: ${response.status}`);
      }

      const rawText = await response.text();
      const trimmed = rawText.trimStart();
      if (!trimmed.startsWith('{')) {
        // Broken mirrors (e.g. kumi.systems) can return HTTP 200 with an XML/HTML error page
        throw new Error('Сервер вернул некорректный ответ вместо JSON');
      }

      const data = JSON.parse(trimmed) as { elements?: OverpassElement[] };
      if (!Array.isArray(data.elements)) {
        throw new Error('Некорректная структура данных Overpass');
      }
      return data.elements;
    });

    const winner = await Promise.any(requests);
    abortAll();
    return winner;
  } catch (err) {
    if (externalSignal?.aborted) {
      throw new DOMException('Запрос отменён', 'AbortError');
    }
    if (err instanceof AggregateError) {
      throw new Error('Серверы открытых карт не ответили вовремя (повторите позже)');
    }
    throw err instanceof Error ? err : new Error(String(err));
  } finally {
    window.clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function runOverpassRace(
  query: string,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<RestrictedPlace[]> {
  const elements = await runOverpassElementsRace(query, timeoutMs, externalSignal);
  const seen = new Set<string>();
  const results: RestrictedPlace[] = [];
  for (const el of elements) {
    const mapped = elementToRestrictedPlace(el);
    if (!mapped) continue;
    if (seen.has(mapped.id)) continue;
    seen.add(mapped.id);
    results.push(mapped);
  }
  return results;
}

interface OsmApiRawElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  members?: Array<{ type: 'node' | 'way' | 'relation'; ref: number; role?: string }>;
  tags?: Record<string, string>;
}

function convertOsmApiElementsToOverpass(raw: OsmApiRawElement[]): OverpassElement[] {
  const nodeCoords = new Map<number, OverpassCoord>();
  const wayGeoms = new Map<number, OverpassCoord[]>();

  for (const el of raw) {
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      nodeCoords.set(el.id, { lat: el.lat, lon: el.lon });
    }
  }

  const out: OverpassElement[] = [];

  for (const el of raw) {
    if (el.type === 'node') {
      if (el.tags && typeof el.lat === 'number' && typeof el.lon === 'number') {
        out.push({
          type: 'node',
          id: el.id,
          lat: el.lat,
          lon: el.lon,
          tags: el.tags,
        });
      }
      continue;
    }

    if (el.type === 'way' && Array.isArray(el.nodes)) {
      const geometry: OverpassCoord[] = [];
      for (const nid of el.nodes) {
        const pt = nodeCoords.get(nid);
        if (pt) geometry.push(pt);
      }
      if (geometry.length >= 2) {
        wayGeoms.set(el.id, geometry);
      }
      if (el.tags && geometry.length >= 2) {
        out.push({
          type: 'way',
          id: el.id,
          tags: el.tags,
          geometry,
        });
      }
    }
  }

  for (const el of raw) {
    if (el.type === 'relation' && el.tags && Array.isArray(el.members)) {
      const members: OverpassMember[] = [];
      for (const m of el.members) {
        if (m.type === 'way') {
          const geom = wayGeoms.get(m.ref);
          if (geom) {
            members.push({ type: 'way', role: m.role, geometry: geom });
          }
        } else if (m.type === 'node') {
          const pt = nodeCoords.get(m.ref);
          if (pt) {
            members.push({ type: 'node', role: m.role, lat: pt.lat, lon: pt.lon });
          }
        }
      }
      if (members.length > 0) {
        out.push({
          type: 'relation',
          id: el.id,
          tags: el.tags,
          members,
        });
      }
    }
  }

  return out;
}

async function fetchRestrictedPlacesFromOsmApiFallback(
  bboxes: BoundingBox[],
  signal?: AbortSignal
): Promise<RestrictedPlace[]> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort, { once: true });
  const timeoutId = window.setTimeout(() => controller.abort(), 14000);

  try {
    const safeBoxes = bboxes.slice(0, 6).filter((b) => {
      const latSpan = Math.abs(b.north - b.south);
      const lonSpan = Math.abs(b.east - b.west);
      return latSpan > 0 && lonSpan > 0 && latSpan * lonSpan <= 0.02;
    });
    if (safeBoxes.length === 0) {
      throw new Error('Область поиска слишком велика для резервного запроса');
    }

    const batches = await Promise.all(
      safeBoxes.map(async (b) => {
        const url = `${OSM_MAP_API_BASE}?bbox=${b.west},${b.south},${b.east},${b.north}`;
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Код ответа OSM API: ${res.status}`);
        }
        const data = (await res.json()) as { elements?: OsmApiRawElement[] };
        return Array.isArray(data.elements) ? data.elements : [];
      })
    );

    const allOverpassElements = batches.flatMap((batch) =>
      convertOsmApiElementsToOverpass(batch)
    );
    const seen = new Set<string>();
    const results: RestrictedPlace[] = [];
    for (const el of allOverpassElements) {
      const mapped = elementToRestrictedPlace(el);
      if (!mapped) continue;
      if (seen.has(mapped.id)) continue;
      seen.add(mapped.id);
      results.push(mapped);
    }

    return upgradePlacesWithEnclosingElements(results, allOverpassElements);
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function fetchRestrictedPlacesFromOSM(
  bboxOrBoxes: BoundingBox | BoundingBox[],
  signal?: AbortSignal
): Promise<RestrictedPlace[]> {
  const bboxes = Array.isArray(bboxOrBoxes) ? bboxOrBoxes : [bboxOrBoxes];
  if (bboxes.length === 0) return [];
  try {
    return await runOverpassRace(buildTagOverpassQuery(bboxes), 11000, signal);
  } catch (err) {
    if (signal?.aborted) throw err;
    return await fetchRestrictedPlacesFromOsmApiFallback(bboxes, signal);
  }
}

/**
 * Optional best-effort supplement for objects tagged only by Russian name (no standard OSM tag).
 * Never blocks the UI spinner when Overpass is slow.
 */
export async function fetchRestrictedPlacesByNameFromOSM(
  bboxOrBoxes: BoundingBox | BoundingBox[],
  signal?: AbortSignal
): Promise<RestrictedPlace[]> {
  const bboxes = Array.isArray(bboxOrBoxes) ? bboxOrBoxes : [bboxOrBoxes];
  if (bboxes.length === 0) return [];
  return runOverpassRace(buildNameRegexOverpassQuery(bboxes), 10000, signal);
}

const EXCLUDED_ENCLOSING_LANDUSE = new Set([
  'residential',
  'commercial',
  'retail',
  'industrial',
  'forest',
  'meadow',
  'farmland',
  'construction',
  'allotments',
  'village_green',
  'garages',
  'brownfield',
  'railway',
]);

const EXCLUDED_ENCLOSING_BUILDING = new Set([
  'apartments',
  'residential',
  'house',
  'detached',
  'terrace',
  'semidetached_house',
  'bungalow',
  'garages',
  'garage',
  'retail',
  'commercial',
]);

function extractClosedPolygonRings(el: OverpassElement): Array<Array<[number, number]>> {
  if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length >= 4) {
    const ring: Array<[number, number]> = el.geometry.map((g) => [g.lat, g.lon]);
    return coordsClose(ring[0], ring[ring.length - 1]) ? [ring] : [];
  }
  if (el.type === 'relation' && Array.isArray(el.members)) {
    const rawRings: Array<Array<[number, number]>> = [];
    for (const m of el.members) {
      if (m.role === 'inner') continue;
      if (Array.isArray(m.geometry) && m.geometry.length >= 2) {
        rawRings.push(m.geometry.map((g) => [g.lat, g.lon]));
      }
    }
    return stitchOuterRings(rawRings).filter(
      (ring) => ring.length >= 4 && coordsClose(ring[0], ring[ring.length - 1])
    );
  }
  return [];
}

function measureRingStats(ring: Array<[number, number]>): { spanMeters: number; areaSqm: number } {
  const refLat = ring[0][0];
  const refLon = ring[0][1];
  const phi = refLat * DEG_TO_RAD;
  const mLat =
    111132.92 -
    559.82 * Math.cos(2 * phi) +
    1.175 * Math.cos(4 * phi) -
    0.0023 * Math.cos(6 * phi);
  const mLon = Math.max(
    1e-6,
    111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi)
  );

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let twiceArea = 0;

  for (let i = 0; i < ring.length - 1; i++) {
    const x1 = (ring[i][1] - refLon) * mLon;
    const y1 = (ring[i][0] - refLat) * mLat;
    const x2 = (ring[i + 1][1] - refLon) * mLon;
    const y2 = (ring[i + 1][0] - refLat) * mLat;
    if (x1 < minX) minX = x1;
    if (x1 > maxX) maxX = x1;
    if (y1 < minY) minY = y1;
    if (y1 > maxY) maxY = y1;
    twiceArea += x1 * y2 - x2 * y1;
  }

  return {
    spanMeters: Math.max(maxX - minX, maxY - minY),
    areaSqm: Math.abs(twiceArea) * 0.5,
  };
}

function isPointInsideRings(
  pt: [number, number],
  rings: Array<Array<[number, number]>>
): boolean {
  const [lat, lon] = pt;
  const phi = lat * DEG_TO_RAD;
  const mLat = 111132.92 - 559.82 * Math.cos(2 * phi);
  const mLon = Math.max(1e-6, 111412.84 * Math.cos(phi));
  for (const ring of rings) {
    if (ring.length < 4 || !coordsClose(ring[0], ring[ring.length - 1])) continue;
    const ringXY: Array<[number, number]> = ring.map(([rlat, rlon]) => [
      (rlon - lon) * mLon,
      (rlat - lat) * mLat,
    ]);
    if (pointInRing(0, 0, ringXY)) return true;
  }
  return false;
}

/**
 * When a forbidden object (kindergarten, playground, sports ground, school, cemetery, etc.)
 * is mapped in OSM only as a center node sitting inside a bordered building or fenced yard,
 * upgrades it to that full enclosing polygon so the 51 m check respects the entire outer border.
 */
export async function enrichPointPlacesWithEnclosingPolygons(
  places: RestrictedPlace[],
  signal?: AbortSignal
): Promise<RestrictedPlace[]> {
  const candidates = places.filter(
    (p) =>
      p.source === 'osm' &&
      p.geometryType === 'point' &&
      typeof p.osmId === 'number' &&
      p.osmType === 'node' &&
      p.category !== 'child_center'
  );
  if (candidates.length === 0) return places;

  const nodeIds = candidates.slice(0, 35).map((p) => p.osmId!);
  const query = `
[out:json][timeout:10];
node(id:${nodeIds.join(',')});
is_in;
area._[!"boundary"][!"place"];
(way(pivot); rel(pivot););
out geom;
`.trim();

  const elements = await runOverpassElementsRace(query, 9500, signal);
  if (elements.length === 0) return places;
  return upgradePlacesWithEnclosingElements(places, elements);
}

function upgradePlacesWithEnclosingElements(
  places: RestrictedPlace[],
  elements: OverpassElement[]
): RestrictedPlace[] {
  interface EnclosingCandidate {
    rings: Array<Array<[number, number]>>;
    areaSqm: number;
    isSite: boolean;
  }

  const enclosing: EnclosingCandidate[] = [];
  for (const el of elements) {
    const tags = el.tags || {};
    if (tags.boundary || tags.place || tags.highway || tags.waterway || tags.natural) {
      continue;
    }
    const landuse = (tags.landuse || '').toLowerCase();
    const building = (tags.building || '').toLowerCase();
    const leisure = (tags.leisure || '').toLowerCase();
    const amenity = (tags.amenity || '').toLowerCase();
    const barrier = (tags.barrier || '').toLowerCase();

    if (landuse && EXCLUDED_ENCLOSING_LANDUSE.has(landuse)) continue;
    if (building && EXCLUDED_ENCLOSING_BUILDING.has(building)) continue;
    if (leisure === 'park' && !tags.sport && !tags.playground && !tags.fitness_station) continue;

    const isSite =
      Boolean(tags.playground) ||
      Boolean(tags['playground:theme']) ||
      Boolean(tags.fitness_station) ||
      Boolean(tags.sport) ||
      /^(playground|play_area|pitch|sports_centre|sports_pitch|fitness_station|fitness_centre|track|stadium|ice_rink|sports_hall)$/.test(
        leisure
      ) ||
      /^(school|college|university|kindergarten|preschool|nursery|police|courthouse|prison|grave_yard|sports_centre|sports_hall|playground|hospital|clinic|doctors|nursing_home|social_facility|hospice|maternity|place_of_worship|monastery)$/.test(
        amenity
      ) ||
      /^(education|cemetery|military|recreation_ground|winter_sports|playground|religious)$/.test(landuse) ||
      Boolean(tags.social_facility) ||
      (Boolean(tags.healthcare) &&
        tags.healthcare !== 'veterinary' &&
        tags.healthcare !== 'pharmacy') ||
      /^(fence|wall)$/.test(barrier);

    const isAllowedBuilding = Boolean(building);
    if (!isSite && !isAllowedBuilding) continue;

    const rings = extractClosedPolygonRings(el);
    if (rings.length === 0) continue;

    const mainStats = measureRingStats(rings[0]);
    if (mainStats.spanMeters > 320 || mainStats.areaSqm < 20 || mainStats.areaSqm > 45000) {
      continue;
    }

    enclosing.push({
      rings,
      areaSqm: mainStats.areaSqm,
      isSite,
    });
  }

  if (enclosing.length === 0) return places;

  let changed = false;
  const upgraded = places.map((place) => {
    if (
      place.source !== 'osm' ||
      place.geometryType !== 'point' ||
      place.category === 'child_center'
    ) {
      return place;
    }

    const matches = enclosing.filter((enc) => isPointInsideRings(place.center, enc.rings));
    if (matches.length === 0) return place;

    // Prefer the full outer site/fenced yard boundary (largest site polygon); otherwise smallest building outline
    const sites = matches.filter((m) => m.isSite);
    const chosen =
      sites.length > 0
        ? sites.reduce((best, curr) => (curr.areaSqm > best.areaSqm ? curr : best))
        : matches.reduce((best, curr) => (curr.areaSqm < best.areaSqm ? curr : best));

    changed = true;
    return {
      ...place,
      geometryType: 'polygon' as const,
      rings: chosen.rings,
      tagSummary: place.tagSummary
        ? `${place.tagSummary} · граница территории`
        : 'граница территории',
    };
  });

  return changed ? upgraded : places;
}

/**
 * Clips a subject polygon ring against a convex CCW polygon in 2D meters (Sutherland-Hodgman).
 */
function clipPolygonToConvex(
  subject: Array<[number, number]>,
  clipCCW: Array<[number, number]>
): Array<[number, number]> {
  let output = subject;
  for (let i = 0; i < clipCCW.length; i++) {
    if (output.length === 0) return [];
    const a = clipCCW[i];
    const b = clipCCW[(i + 1) % clipCCW.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];

    const input = output;
    output = [];

    const isInside = (p: [number, number]) => ex * (p[1] - a[1]) - ey * (p[0] - a[0]) >= -1e-9;
    const intersect = (p1: [number, number], p2: [number, number]): [number, number] => {
      const dx = p2[0] - p1[0];
      const dy = p2[1] - p1[1];
      const denom = ex * dy - ey * dx;
      if (Math.abs(denom) < 1e-12) return p1;
      const t = (ex * (a[1] - p1[1]) - ey * (a[0] - p1[0])) / denom;
      return [p1[0] + t * dx, p1[1] + t * dy];
    };

    for (let j = 0; j < input.length; j++) {
      const curr = input[j];
      const prev = input[(j + input.length - 1) % input.length];
      const currIn = isInside(curr);
      const prevIn = isInside(prev);

      if (currIn) {
        if (!prevIn) output.push(intersect(prev, curr));
        output.push(curr);
      } else if (prevIn) {
        output.push(intersect(prev, curr));
      }
    }
  }
  return output;
}

/**
 * Clips a single 2D segment AB against a circle centered at origin with radius R.
 */
function clipSegmentToCircle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  radius: number
): [[number, number], [number, number]] | null {
  const dx = bx - ax;
  const dy = by - ay;
  const a = dx * dx + dy * dy;
  if (a < 1e-10) {
    return ax * ax + ay * ay <= radius * radius ? [[ax, ay], [bx, by]] : null;
  }
  const b = 2 * (ax * dx + ay * dy);
  const c = ax * ax + ay * ay - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtDisc = Math.sqrt(disc);
  const t1 = Math.max(0, (-b - sqrtDisc) / (2 * a));
  const t2 = Math.min(1, (-b + sqrtDisc) / (2 * a));
  if (t1 > t2) return null;
  return [
    [ax + t1 * dx, ay + t1 * dy],
    [ax + t2 * dx, ay + t2 * dy],
  ];
}

/**
 * Builds the exact intersection lens between two circles in local 2D meters.
 */
function buildTwoCircleOverlapXY(
  cx: number,
  cy: number,
  r1: number,
  r2: number,
  steps = 40
): Array<[number, number]> {
  const d = Math.hypot(cx, cy);
  if (d >= r1 + r2 - 1e-4) return [];
  // Second circle fully inside first circle
  if (d + r2 <= r1 + 1e-4) {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < steps; i++) {
      const ang = (2 * Math.PI * i) / steps;
      out.push([cx + r2 * Math.cos(ang), cy + r2 * Math.sin(ang)]);
    }
    return out;
  }
  // First circle fully inside second circle
  if (d + r1 <= r2 + 1e-4) {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < steps; i++) {
      const ang = (2 * Math.PI * i) / steps;
      out.push([r1 * Math.cos(ang), r1 * Math.sin(ang)]);
    }
    return out;
  }

  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const angC = Math.atan2(cy, cx);
  const half1 = Math.atan2(h, a);
  const angBack = angC + Math.PI;
  const half2 = Math.atan2(h, d - a);

  const ring: Array<[number, number]> = [];
  for (let i = 0; i <= 24; i++) {
    const ang = angC - half1 + (i / 24) * (2 * half1);
    ring.push([r1 * Math.cos(ang), r1 * Math.sin(ang)]);
  }
  for (let i = 1; i < 24; i++) {
    const ang = angBack - half2 + (i / 24) * (2 * half2);
    ring.push([cx + r2 * Math.cos(ang), cy + r2 * Math.sin(ang)]);
  }
  return ring;
}

/**
 * Computes exact overlap shapes (polygons or polylines) where a pole's 51 m radius circle
 * enters or crosses a forbidden place's boundary.
 */
export function computeRestrictedOverlapShapes(
  poleCoord: [number, number],
  radiusMeters: number,
  place: RestrictedPlace,
  pointFallbackRadius = 16
): {
  polygons: Array<Array<[number, number]>>;
  polylines: Array<Array<[number, number]>>;
} {
  const [refLat, refLon] = poleCoord;
  const phi = refLat * DEG_TO_RAD;
  const mLat =
    111132.92 -
    559.82 * Math.cos(2 * phi) +
    1.175 * Math.cos(4 * phi) -
    0.0023 * Math.cos(6 * phi);
  const mLon = Math.max(
    1e-6,
    111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi)
  );

  const toLatLon = (xy: [number, number]): [number, number] => [
    refLat + xy[1] / mLat,
    refLon + xy[0] / mLon,
  ];

  const polygons: Array<Array<[number, number]>> = [];
  const polylines: Array<Array<[number, number]>> = [];

  if (place.geometryType === 'polygon' && place.rings.length > 0) {
    const clipCircle: Array<[number, number]> = [];
    const steps = 64;
    for (let i = 0; i < steps; i++) {
      const theta = (2 * Math.PI * i) / steps;
      clipCircle.push([radiusMeters * Math.cos(theta), radiusMeters * Math.sin(theta)]);
    }

    for (const ring of place.rings) {
      if (ring.length < 3) continue;
      const isClosed = coordsClose(ring[0], ring[ring.length - 1]);
      const raw = isClosed ? ring.slice(0, -1) : ring;
      if (raw.length < 3) continue;
      const subjectXY: Array<[number, number]> = raw.map(([lat, lon]) => [
        (lon - refLon) * mLon,
        (lat - refLat) * mLat,
      ]);
      const clipped = clipPolygonToConvex(subjectXY, clipCircle);
      if (clipped.length >= 3) {
        polygons.push(clipped.map(toLatLon));
      }
    }
    return { polygons, polylines };
  }

  if (place.geometryType === 'polyline' && place.rings.length > 0) {
    for (const ring of place.rings) {
      for (let i = 0; i < ring.length - 1; i++) {
        const ax = (ring[i][1] - refLon) * mLon;
        const ay = (ring[i][0] - refLat) * mLat;
        const bx = (ring[i + 1][1] - refLon) * mLon;
        const by = (ring[i + 1][0] - refLat) * mLat;
        const seg = clipSegmentToCircle(ax, ay, bx, by, radiusMeters);
        if (seg) {
          polylines.push([toLatLon(seg[0]), toLatLon(seg[1])]);
        }
      }
    }
    return { polygons, polylines };
  }

  // Point-only fallback: clip its 16 m halo against the 51 m circle
  const cx = (place.center[1] - refLon) * mLon;
  const cy = (place.center[0] - refLat) * mLat;
  const overlapXY = buildTwoCircleOverlapXY(cx, cy, radiusMeters, pointFallbackRadius);
  if (overlapXY.length >= 3) {
    polygons.push(overlapXY.map(toLatLon));
  }
  return { polygons, polylines };
}

function pointInRing(px: number, py: number, ringXY: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ringXY.length - 1; i < ringXY.length; j = i++) {
    const xi = ringXY[i][0];
    const yi = ringXY[i][1];
    const xj = ringXY[j][0];
    const yj = ringXY[j][1];
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Computes exact minimum distance (meters) from a pole point to a restricted place's
 * geometry (node point, polyline, or closed polygon boundary / interior).
 */
export function distanceToRestrictedPlace(
  pole: PolePoint,
  place: RestrictedPlace
): { distance: number; nearestCoord: [number, number]; isInside: boolean } {
  if (place.geometryType === 'point' || place.rings.length === 0) {
    const pt = place.center;
    const { distance } = geodesicInverse(pole.lat, pole.lon, pt[0], pt[1]);
    return { distance, nearestCoord: pt, isInside: distance < 0.25 };
  }

  const refLat = pole.lat;
  const refLon = pole.lon;
  const phi = refLat * DEG_TO_RAD;
  const mLat =
    111132.92 -
    559.82 * Math.cos(2 * phi) +
    1.175 * Math.cos(4 * phi) -
    0.0023 * Math.cos(6 * phi);
  const mLon = Math.max(
    1e-6,
    111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi)
  );

  let bestDist = Infinity;
  let bestNearest: [number, number] = place.center;

  for (const ring of place.rings) {
    if (ring.length === 0) continue;
    const ringXY: Array<[number, number]> = ring.map(([lat, lon]) => [
      (lon - refLon) * mLon,
      (lat - refLat) * mLat,
    ]);

    // Check containment for closed polygon rings
    const first = ring[0];
    const last = ring[ring.length - 1];
    const isClosedRing =
      place.geometryType === 'polygon' &&
      ring.length >= 4 &&
      Math.abs(first[0] - last[0]) < 1e-6 &&
      Math.abs(first[1] - last[1]) < 1e-6;

    if (isClosedRing && pointInRing(0, 0, ringXY)) {
      return {
        distance: 0,
        nearestCoord: [pole.lat, pole.lon],
        isInside: true,
      };
    }

    if (ringXY.length === 1) {
      const d = Math.hypot(ringXY[0][0], ringXY[0][1]);
      if (d < bestDist) {
        bestDist = d;
        bestNearest = ring[0];
      }
      continue;
    }

    // Distance to every edge segment
    for (let i = 0; i < ringXY.length - 1; i++) {
      const ax = ringXY[i][0];
      const ay = ringXY[i][1];
      const bx = ringXY[i + 1][0];
      const by = ringXY[i + 1][1];

      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      const t = lenSq > 1e-10 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq)) : 0;

      const cx = ax + t * dx;
      const cy = ay + t * dy;
      const d = Math.hypot(cx, cy);
      if (d < bestDist) {
        bestDist = d;
        bestNearest = [refLat + cy / mLat, refLon + cx / mLon];
      }
    }
  }

  return {
    distance: bestDist,
    nearestCoord: bestNearest,
    isInside: bestDist < 0.25,
  };
}

/**
 * Enriches an InspectionAnalysis with exact proximity checks (< 51 m)
 * against all enabled restricted places (OSM + manually placed).
 */
export function applyRestrictedAnalysis(
  base: InspectionAnalysis,
  points: PolePoint[],
  places: RestrictedPlace[],
  enabledCategories: Record<RestrictedCategory, boolean>
): InspectionAnalysis {
  const activePlaces = places.filter((p) => enabledCategories[p.category]);
  if (activePlaces.length === 0 || points.length === 0) {
    return base;
  }

  const nextZoneStatuses = { ...base.zoneStatuses };
  const conflicts: RestrictedConflict[] = [];
  const conflictingPlaceSet = new Set<string>();
  let pointsWithConflict = 0;

  points.forEach((pole, idx) => {
    let conflictCount = 0;
    let nearestDist: number | null = null;
    let nearestName: string | null = null;
    let nearestCategory: RestrictedCategory | null = null;

    for (const place of activePlaces) {
      const { distance, nearestCoord, isInside } = distanceToRestrictedPlace(
        pole,
        place
      );

      if (nearestDist === null || distance < nearestDist) {
        nearestDist = distance;
        nearestName = place.name;
        nearestCategory = place.category;
      }

      if (distance <= ZONE_RADIUS_METERS) {
        conflictCount++;
        conflictingPlaceSet.add(place.id);
        conflicts.push({
          id: `res-${pole.id}-${place.id}`,
          pointId: pole.id,
          pointIndex: idx + 1,
          pointName: pole.name,
          placeId: place.id,
          placeName: place.name,
          category: place.category,
          source: place.source,
          distance,
          isInside,
          poleCoord: [pole.lat, pole.lon],
          nearestCoord,
          midpoint: [
            (pole.lat + nearestCoord[0]) / 2,
            (pole.lon + nearestCoord[1]) / 2,
          ],
        });
      }
    }

    if (conflictCount > 0) {
      pointsWithConflict++;
    }

    nextZoneStatuses[pole.id] = {
      ...nextZoneStatuses[pole.id],
      hasRestrictedConflict: conflictCount > 0,
      restrictedConflictCount: conflictCount,
      nearestRestrictedDistance: nearestDist,
      nearestRestrictedName: nearestName,
      nearestRestrictedCategory: nearestCategory,
    };
  });

  conflicts.sort((a, b) => a.distance - b.distance);

  return {
    ...base,
    restrictedConflicts: conflicts,
    conflictingPlaceIds: Array.from(conflictingPlaceSet),
    zoneStatuses: nextZoneStatuses,
    summary: {
      ...base.summary,
      restrictedConflictCount: conflicts.length,
      pointsWithRestrictedConflictCount: pointsWithConflict,
    },
  };
}
