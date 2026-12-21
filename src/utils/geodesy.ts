import {
  InspectionAnalysis,
  MAX_COORDINATE_PAIRS,
  PointZoneStatus,
  PolePoint,
  SegmentAnalysis,
  SegmentStatus,
  TARGET_DISTANCE_METERS,
  ZONE_RADIUS_METERS,
  ZoneIntersection,
} from '../types/geo';

// WGS-84 ellipsoid constants
const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_B = (1 - WGS84_F) * WGS84_A;

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Computes geodesic distance (meters) and initial forward bearing (degrees 0..360)
 * between two WGS-84 coordinates using Vincenty's inverse formula, with Haversine fallback.
 */
export function geodesicInverse(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): { distance: number; bearing: number } {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const L = (lon2 - lon1) * DEG_TO_RAD;

  if (Math.abs(lat1 - lat2) < 1e-12 && Math.abs(lon1 - lon2) < 1e-12) {
    return { distance: 0, bearing: 0 };
  }

  const U1 = Math.atan((1 - WGS84_F) * Math.tan(phi1));
  const U2 = Math.atan((1 - WGS84_F) * Math.tan(phi2));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);

  let lambda = L;
  let lambdaP = 2 * Math.PI;
  let iterLimit = 100;

  let sinSigma = 0;
  let cosSigma = 0;
  let sigma = 0;
  let sinAlpha = 0;
  let cosSqAlpha = 0;
  let cos2SigmaM = 0;

  while (Math.abs(lambda - lambdaP) > 1e-12 && --iterLimit > 0) {
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    sinSigma = Math.sqrt(
      Math.pow(cosU2 * sinLambda, 2) +
        Math.pow(cosU1 * sinU2 - sinU1 * cosU2 * cosLambda, 2)
    );
    if (sinSigma === 0) {
      return { distance: 0, bearing: 0 };
    }
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM =
      cosSqAlpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
    const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
    lambdaP = lambda;
    lambda =
      L +
      (1 - C) *
        WGS84_F *
        sinAlpha *
        (sigma +
          C *
            sinSigma *
            (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
  }

  if (iterLimit === 0) {
    // Fallback to Haversine for nearly antipodal points
    const dPhi = phi2 - phi1;
    const a =
      Math.sin(dPhi / 2) ** 2 +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(L / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const y = Math.sin(L) * Math.cos(phi2);
    const x =
      Math.cos(phi1) * Math.sin(phi2) -
      Math.sin(phi1) * Math.cos(phi2) * Math.cos(L);
    return {
      distance: 6371008.8 * c,
      bearing: (Math.atan2(y, x) * RAD_TO_DEG + 360) % 360,
    };
  }

  const uSq =
    (cosSqAlpha * (WGS84_A * WGS84_A - WGS84_B * WGS84_B)) / (WGS84_B * WGS84_B);
  const A =
    1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma =
    B *
    sinSigma *
    (cos2SigmaM +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
          (B / 6) *
            cos2SigmaM *
            (-3 + 4 * sinSigma * sinSigma) *
            (-3 + 4 * cos2SigmaM * cos2SigmaM)));

  const distance = WGS84_B * A * (sigma - deltaSigma);
  const fwdAz = Math.atan2(
    cosU2 * Math.sin(lambda),
    cosU1 * sinU2 - sinU1 * cosU2 * Math.cos(lambda)
  );

  return {
    distance,
    bearing: (fwdAz * RAD_TO_DEG + 360) % 360,
  };
}

/**
 * Computes destination WGS-84 coordinates from start, initial bearing (deg), and distance (m)
 * using Vincenty's direct formula.
 */
export function geodesicDirect(
  lat: number,
  lon: number,
  bearingDeg: number,
  distanceMeters: number
): { lat: number; lon: number } {
  if (distanceMeters === 0) {
    return { lat, lon };
  }
  const phi1 = lat * DEG_TO_RAD;
  const alpha1 = bearingDeg * DEG_TO_RAD;
  const sinAlpha1 = Math.sin(alpha1);
  const cosAlpha1 = Math.cos(alpha1);

  const tanU1 = (1 - WGS84_F) * Math.tan(phi1);
  const cosU1 = 1 / Math.sqrt(1 + tanU1 * tanU1);
  const sinU1 = tanU1 * cosU1;
  const sigma1 = Math.atan2(tanU1, cosAlpha1);
  const sinAlpha = cosU1 * sinAlpha1;
  const cosSqAlpha = 1 - sinAlpha * sinAlpha;
  const uSq =
    (cosSqAlpha * (WGS84_A * WGS84_A - WGS84_B * WGS84_B)) / (WGS84_B * WGS84_B);
  const A =
    1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));

  let sigma = distanceMeters / (WGS84_B * A);
  let sigmaP = 2 * Math.PI;
  let cos2SigmaM = 0;
  let sinSigma = 0;
  let cosSigma = 0;
  let iterLimit = 100;

  while (Math.abs(sigma - sigmaP) > 1e-12 && --iterLimit > 0) {
    cos2SigmaM = Math.cos(2 * sigma1 + sigma);
    sinSigma = Math.sin(sigma);
    cosSigma = Math.cos(sigma);
    const deltaSigma =
      B *
      sinSigma *
      (cos2SigmaM +
        (B / 4) *
          (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
            (B / 6) *
              cos2SigmaM *
              (-3 + 4 * sinSigma * sinSigma) *
              (-3 + 4 * cos2SigmaM * cos2SigmaM)));
    sigmaP = sigma;
    sigma = distanceMeters / (WGS84_B * A) + deltaSigma;
  }

  const tmp = sinU1 * sinSigma - cosU1 * cosSigma * cosAlpha1;
  const phi2 = Math.atan2(
    sinU1 * cosSigma + cosU1 * sinSigma * cosAlpha1,
    (1 - WGS84_F) * Math.sqrt(sinAlpha * sinAlpha + tmp * tmp)
  );
  const lambda = Math.atan2(
    sinSigma * sinAlpha1,
    cosU1 * cosSigma - sinU1 * sinSigma * cosAlpha1
  );
  const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
  const L =
    lambda -
    (1 - C) *
      WGS84_F *
      sinAlpha *
      (sigma +
        C *
          sinSigma *
          (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));

  const rawLonDeg = (lon * DEG_TO_RAD + L) * RAD_TO_DEG;
  const normalizedLon = ((((rawLonDeg + 180) % 360) + 360) % 360) - 180;

  return {
    lat: phi2 * RAD_TO_DEG,
    lon: normalizedLon,
  };
}

/**
 * Local ENU (East-North-Up) projection helpers valid to sub-millimeter precision
 * over ranges of a few hundred meters around a reference latitude/longitude.
 */
function metersPerDegree(refLat: number): { mLat: number; mLon: number } {
  const phi = refLat * DEG_TO_RAD;
  const mLat =
    111132.92 -
    559.82 * Math.cos(2 * phi) +
    1.175 * Math.cos(4 * phi) -
    0.0023 * Math.cos(6 * phi);
  const mLon =
    111412.84 * Math.cos(phi) -
    93.5 * Math.cos(3 * phi) +
    0.118 * Math.cos(5 * phi);
  return { mLat, mLon };
}

export function createCirclePolygon(
  lat: number,
  lon: number,
  radiusMeters: number,
  steps = 72
): Array<[number, number]> {
  const { mLat, mLon } = metersPerDegree(lat);
  const safeMLon = Math.abs(mLon) < 1e-6 ? 1e-6 : mLon;
  const coords: Array<[number, number]> = [];
  for (let i = 0; i < steps; i++) {
    const theta = (2 * Math.PI * i) / steps;
    const dx = Math.cos(theta) * radiusMeters;
    const dy = Math.sin(theta) * radiusMeters;
    coords.push([lat + dy / mLat, lon + dx / safeMLon]);
  }
  return coords;
}

/**
 * Exact area of intersection between two circles of equal radius R
 * separated by center distance d.
 */
export function circleIntersectionArea(distance: number, radius: number): number {
  if (distance >= 2 * radius) return 0;
  if (distance <= 1e-6) return Math.PI * radius * radius;
  const ratio = Math.min(1, Math.max(-1, distance / (2 * radius)));
  return (
    2 * radius * radius * Math.acos(ratio) -
    0.5 * distance * Math.sqrt(Math.max(0, 4 * radius * radius - distance * distance))
  );
}

/**
 * Computes the exact lens intersection polygon between two equal-radius circles
 * in local ENU meters, mapped back to [lat, lon].
 */
function buildLensPolygon(
  a: PolePoint,
  b: PolePoint,
  radiusMeters: number,
  arcSteps = 32
): { polygon: Array<[number, number]>; centroid: [number, number]; isCoincident: boolean } {
  const refLat = (a.lat + b.lat) / 2;
  const refLon = (a.lon + b.lon) / 2;
  const { mLat, mLon } = metersPerDegree(refLat);
  const safeMLon = Math.abs(mLon) < 1e-6 ? 1e-6 : mLon;

  const ax = (a.lon - refLon) * safeMLon;
  const ay = (a.lat - refLat) * mLat;
  const bx = (b.lon - refLon) * safeMLon;
  const by = (b.lat - refLat) * mLat;

  const dx = bx - ax;
  const dy = by - ay;
  const d = Math.hypot(dx, dy);

  if (d <= 1e-4) {
    return {
      polygon: createCirclePolygon(refLat, refLon, radiusMeters, 64),
      centroid: [refLat, refLon],
      isCoincident: true,
    };
  }

  // Unit vector from A to B and perpendicular
  const ux = dx / d;
  const uy = dy / d;
  const vx = -uy;
  const vy = ux;

  // Distance along AB from A to chord midpoint is d/2 for equal radii
  const h = Math.sqrt(Math.max(0, radiusMeters * radiusMeters - (d * d) / 4));
  const halfAngle = Math.atan2(h, d / 2);

  const angleAB = Math.atan2(uy, ux);
  const angleBA = Math.atan2(-uy, -ux);

  const ring: Array<[number, number]> = [];

  // Arc on circle A facing B (between intersection points p1 and p2)
  for (let i = 0; i <= arcSteps; i++) {
    const t = i / arcSteps;
    const ang = angleAB - halfAngle + t * (2 * halfAngle);
    const px = ax + radiusMeters * Math.cos(ang);
    const py = ay + radiusMeters * Math.sin(ang);
    ring.push([refLat + py / mLat, refLon + px / safeMLon]);
  }

  // Arc on circle B facing A (closing the lens cleanly without crossing)
  for (let i = 1; i < arcSteps; i++) {
    const t = i / arcSteps;
    const ang = angleBA - halfAngle + t * (2 * halfAngle);
    const px = bx + radiusMeters * Math.cos(ang);
    const py = by + radiusMeters * Math.sin(ang);
    ring.push([refLat + py / mLat, refLon + px / safeMLon]);
  }

  // Ensure centroid lies right on chord midpoint
  const mx = (ax + bx) / 2 + 0 * vx;
  const my = (ay + by) / 2 + 0 * vy;

  return {
    polygon: ring,
    centroid: [refLat + my / mLat, refLon + mx / safeMLon],
    isCoincident: false,
  };
}

function classifyDistance(distance: number, tolerance: number): SegmentStatus {
  if (distance < TARGET_DISTANCE_METERS - tolerance) {
    return 'short';
  }
  if (distance <= TARGET_DISTANCE_METERS + tolerance) {
    return 'exact';
  }
  return 'long';
}

export function analyzePoles(
  points: PolePoint[],
  tolerance: number
): InspectionAnalysis {
  const segments: SegmentAnalysis[] = [];
  const nonAdjacentShortSegments: SegmentAnalysis[] = [];
  const allPairs: SegmentAnalysis[] = [];
  const intersections: ZoneIntersection[] = [];
  const zoneStatuses: Record<string, PointZoneStatus> = {};

  for (const p of points) {
    zoneStatuses[p.id] = {
      pointId: p.id,
      isIsolated: true,
      overlapCount: 0,
      overlappingWithIndices: [],
      hasShortAdjacentSegment: false,
      hasShortNonAdjacentSegment: false,
      hasRestrictedConflict: false,
      restrictedConflictCount: 0,
      nearestRestrictedDistance: null,
      nearestRestrictedName: null,
      nearestRestrictedCategory: null,
      circlePolygon: createCirclePolygon(p.lat, p.lon, ZONE_RADIUS_METERS, 72),
    };
  }

  let totalLengthMeters = 0;
  let exactSegments = 0;
  let shortSegments = 0;
  let longSegments = 0;
  let minDistance: number | null = null;
  let maxDistance: number | null = null;

  // Adjacent chain segments: (i -> i + 1)
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const { distance, bearing } = geodesicInverse(a.lat, a.lon, b.lat, b.lon);
    const status = classifyDistance(distance, tolerance);

    totalLengthMeters += distance;
    if (status === 'short') {
      shortSegments++;
      zoneStatuses[a.id].hasShortAdjacentSegment = true;
      zoneStatuses[b.id].hasShortAdjacentSegment = true;
    } else if (status === 'exact') {
      exactSegments++;
    } else {
      longSegments++;
    }

    if (minDistance === null || distance < minDistance) minDistance = distance;
    if (maxDistance === null || distance > maxDistance) maxDistance = distance;

    const mid = geodesicDirect(a.lat, a.lon, bearing, distance / 2);
    const segRecord: SegmentAnalysis = {
      id: `seg-${a.id}-${b.id}`,
      index: i + 1,
      fromId: a.id,
      toId: b.id,
      fromIndex: i + 1,
      toIndex: i + 2,
      fromName: a.name,
      toName: b.name,
      from: [a.lat, a.lon],
      to: [b.lat, b.lon],
      midpoint: [mid.lat, mid.lon],
      distance,
      delta: distance - TARGET_DISTANCE_METERS,
      bearing,
      status,
      isAdjacent: true,
    };
    segments.push(segRecord);
    allPairs.push(segRecord);
  }

  // Pairwise analysis for 51 m zone intersections & non-adjacent < 26 m checks
  const diameter = ZONE_RADIUS_METERS * 2; // 102 meters
  let totalIntersectionAreaSqm = 0;

  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i];
      const b = points[j];
      const { distance, bearing } = geodesicInverse(a.lat, a.lon, b.lat, b.lon);

      // Non-adjacent pair comparison (always recorded in allPairs; highlighted only if < 26 m)
      if (j > i + 1) {
        const pairStatus = classifyDistance(distance, tolerance);
        const mid = geodesicDirect(a.lat, a.lon, bearing, distance / 2);
        const pairRecord: SegmentAnalysis = {
          id: `nonadj-${a.id}-${b.id}`,
          index: allPairs.length + 1,
          fromId: a.id,
          toId: b.id,
          fromIndex: i + 1,
          toIndex: j + 1,
          fromName: a.name,
          toName: b.name,
          from: [a.lat, a.lon],
          to: [b.lat, b.lon],
          midpoint: [mid.lat, mid.lon],
          distance,
          delta: distance - TARGET_DISTANCE_METERS,
          bearing,
          status: pairStatus,
          isAdjacent: false,
        };
        allPairs.push(pairRecord);
        if (pairStatus === 'short') {
          zoneStatuses[a.id].hasShortNonAdjacentSegment = true;
          zoneStatuses[b.id].hasShortNonAdjacentSegment = true;
          nonAdjacentShortSegments.push(pairRecord);
        }
      }

      // 51 m radius intersection check (distance < 102 m)
      if (distance < diameter - 1e-4) {
        const overlapDepth = diameter - distance;
        const overlapArea = circleIntersectionArea(distance, ZONE_RADIUS_METERS);
        const { polygon, centroid, isCoincident } = buildLensPolygon(
          a,
          b,
          ZONE_RADIUS_METERS,
          30
        );

        totalIntersectionAreaSqm += overlapArea;

        zoneStatuses[a.id].isIsolated = false;
        zoneStatuses[a.id].overlapCount += 1;
        zoneStatuses[a.id].overlappingWithIndices.push(j + 1);

        zoneStatuses[b.id].isIsolated = false;
        zoneStatuses[b.id].overlapCount += 1;
        zoneStatuses[b.id].overlappingWithIndices.push(i + 1);

        intersections.push({
          id: `int-${a.id}-${b.id}`,
          pointAId: a.id,
          pointBId: b.id,
          indexA: i + 1,
          indexB: j + 1,
          nameA: a.name,
          nameB: b.name,
          distance,
          overlapDepth,
          overlapArea,
          isCoincident,
          polygon,
          centroid,
        });
      }
    }
  }

  let isolatedZonesCount = 0;
  let overlappingZonesCount = 0;
  for (const p of points) {
    if (zoneStatuses[p.id].isIsolated) {
      isolatedZonesCount++;
    } else {
      overlappingZonesCount++;
    }
  }

  nonAdjacentShortSegments.sort((a, b) => a.distance - b.distance);
  allPairs.sort((a, b) => a.distance - b.distance);

  return {
    segments,
    nonAdjacentShortSegments,
    allPairs,
    intersections,
    restrictedConflicts: [],
    conflictingPlaceIds: [],
    zoneStatuses,
    summary: {
      totalPoints: points.length,
      maxPoints: MAX_COORDINATE_PAIRS,
      adjacentSegmentCount: segments.length,
      totalPairsCount: allPairs.length,
      exactSegments,
      shortSegments,
      longSegments,
      nonAdjacentShortCount: nonAdjacentShortSegments.length,
      totalLengthMeters,
      minDistance,
      maxDistance,
      isolatedZonesCount,
      overlappingZonesCount,
      intersectionPairsCount: intersections.length,
      totalIntersectionAreaSqm,
      restrictedConflictCount: 0,
      pointsWithRestrictedConflictCount: 0,
    },
  };
}

/**
 * Re-spaces the pole chain along existing consecutive bearings so every adjacent
 * step is strictly 26.00 meters on WGS-84. Point 1 stays anchored.
 */
export function alignPointsToTargetSpacing(
  points: PolePoint[],
  targetMeters = TARGET_DISTANCE_METERS
): PolePoint[] {
  if (points.length < 2) return points;
  const result: PolePoint[] = [{ ...points[0] }];
  let lastBearing = 90;

  for (let i = 1; i < points.length; i++) {
    const prev = result[i - 1];
    const origPrev = points[i - 1];
    const origCurr = points[i];
    const { distance, bearing } = geodesicInverse(
      origPrev.lat,
      origPrev.lon,
      origCurr.lat,
      origCurr.lon
    );
    if (distance > 0.05) {
      lastBearing = bearing;
    }
    const next = geodesicDirect(prev.lat, prev.lon, lastBearing, targetMeters);
    result.push({
      ...origCurr,
      lat: Number(next.lat.toFixed(7)),
      lon: Number(next.lon.toFixed(7)),
    });
  }
  return result;
}

/**
 * Formats numbers in Russian locale with fixed decimal precision.
 */
export function formatMeters(value: number, decimals = 2): string {
  return value.toFixed(decimals).replace('.', ',') + ' м';
}

export function formatCoord(value: number, decimals = 6): string {
  return value.toFixed(decimals);
}

export function formatArea(value: number): string {
  return `${Math.round(value).toLocaleString('ru-RU')} м²`;
}

/**
 * Generates an accurate initial demonstration dataset along an avenue in Moscow
 * (near Sokolniki Park entrance / Rusakovskaya corridor) demonstrating:
 * - Strictly 26.00 m segments (valid green)
 * - Short segments < 26 m (red with permanent distance numbers on map)
 * - Long segment > 26 m (amber)
 * - Overlapping 51 m zones with hatched intersection lenses
 * - One isolated pole whose 51 m zone has zero intersections (emerald green)
 */
export function createDemoPoints(): PolePoint[] {
  const startLat = 55.79245;
  const startLon = 37.6754;

  // Steps from previous pole: [bearingDeg, distanceMeters, label]
  const steps: Array<[number, number, string]> = [
    [52, 26.0, 'Опора 2'],   // 1 -> 2: strictly 26.00 m
    [52, 18.4, 'Опора 3'],   // 2 -> 3: < 26 m VIOLATION (labeled 18,4 м)
    [58, 26.0, 'Опора 4'],   // 3 -> 4: strictly 26.00 m
    [64, 22.7, 'Опора 5'],   // 4 -> 5: < 26 m VIOLATION (labeled 22,7 м)
    [58, 38.5, 'Опора 6'],   // 5 -> 6: > 26 m
    [135, 138.0, 'Опора 7'], // 6 -> 7: isolated zone (no 51m overlaps!)
  ];

  const points: PolePoint[] = [
    {
      id: 'demo-1',
      name: 'Опора 1',
      lat: Number(startLat.toFixed(7)),
      lon: Number(startLon.toFixed(7)),
    },
  ];

  let currLat = startLat;
  let currLon = startLon;

  steps.forEach(([bearing, dist, name], idx) => {
    const next = geodesicDirect(currLat, currLon, bearing, dist);
    currLat = next.lat;
    currLon = next.lon;
    points.push({
      id: `demo-${idx + 2}`,
      name,
      lat: Number(currLat.toFixed(7)),
      lon: Number(currLon.toFixed(7)),
    });
  });

  return points;
}

export function buildYandexMapsUrl(lat: number, lon: number, zoom = 18): string {
  const latStr = lat.toFixed(6);
  const lonStr = lon.toFixed(6);
  return `https://yandex.ru/maps/?pt=${lonStr},${latStr}&z=${zoom}&l=map`;
}

