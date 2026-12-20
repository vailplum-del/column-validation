import { MAX_COORDINATE_PAIRS, PolePoint } from '../types/geo';

export interface ParseResult {
  points: PolePoint[];
  errors: string[];
  truncatedCount: number;
  totalValidFound: number;
}

function makeId(index: number): string {
  return `pt-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`;
}

function isValidLatLon(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

/**
 * Parses numeric value tolerating Russian decimal commas and trailing degree symbols.
 */
function parseNumber(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/^["'()[\]]+|["'()[\]°,;]+$/g, '')
    .replace(',', '.');
  if (!cleaned) return null;
  if (!/^[+-]?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Strips common numbered prefixes like "1)", "2.", "№3:", "#4" while preserving any label text.
 */
function stripPrefix(line: string): { rest: string; label: string | null } {
  const cleaned = line.trim();
  const numbered = cleaned.match(/^(?:№|#)?(\d{1,3})\s*[.):]\s+(.+)$/);
  if (numbered) {
    return { rest: numbered[2].trim(), label: `Опора ${numbered[1]}` };
  }
  const named = cleaned.match(/^([^0-9+-][^:;\t]{0,40}?):\s+(.+)$/);
  if (named) {
    return { rest: named[2].trim(), label: named[1].trim() };
  }
  return { rest: cleaned, label: null };
}

/**
 * Extracts multiple coordinate pairs from a single line like:
 * "(55.79, 37.67) (55.79, 37.68)" or "55.79, 37.67; 55.79, 37.68" or "55.79 37.67 55.79 37.68"
 */
function extractInlinePairs(
  line: string
): Array<{ lat: number; lon: number }> | null {
  // Pattern 1: pairs enclosed in parentheses or separated by semicolons/pipes/slashes
  if (line.includes('(') && line.includes(')')) {
    const groups = Array.from(line.matchAll(/\(([^()]+)\)/g)).map((m) => m[1]);
    if (groups.length >= 2) {
      const pairs: Array<{ lat: number; lon: number }> = [];
      for (const g of groups) {
        const res = parseSingleLine(g);
        if (res && isValidLatLon(res.lat, res.lon)) {
          pairs.push({ lat: res.lat, lon: res.lon });
        }
      }
      if (pairs.length >= 2) return pairs;
    }
  }

  // Pattern 2: semicolon/pipe/slash separated chunks where each chunk holds a full lat,lon pair
  if (/[;|/]/.test(line)) {
    const chunks = line
      .split(/[;|/]/)
      .map((c) => c.trim())
      .filter(Boolean);
    if (chunks.length >= 2) {
      const pairs: Array<{ lat: number; lon: number }> = [];
      let allPairsValid = true;
      for (const chunk of chunks) {
        const single = parseSingleLine(chunk);
        if (single && isValidLatLon(single.lat, single.lon)) {
          pairs.push({ lat: single.lat, lon: single.lon });
        } else {
          allPairsValid = false;
          break;
        }
      }
      if (allPairsValid && pairs.length >= 2) return pairs;
    }
  }

  // Pattern 3: flat even list of 4+ coordinate numbers on one line (e.g. "55.79 37.67 55.79 37.68")
  const flatNums = line
    .replace(/°/g, '')
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (
    flatNums.length >= 4 &&
    flatNums.length % 2 === 0 &&
    flatNums.every((t) => /^[+-]?\d+\.\d+$/.test(t))
  ) {
    const pairs: Array<{ lat: number; lon: number }> = [];
    let valid = true;
    for (let i = 0; i < flatNums.length; i += 2) {
      const lat = Number(flatNums[i]);
      const lon = Number(flatNums[i + 1]);
      if (isValidLatLon(lat, lon)) {
        pairs.push({ lat, lon });
      } else {
        valid = false;
        break;
      }
    }
    if (valid && pairs.length >= 2) return pairs;
  }

  return null;
}

function parseSingleLine(
  rawLine: string
): { lat: number; lon: number; name: string | null } | null {
  const { rest, label: prefixLabel } = stripPrefix(rawLine);
  const cleanLine = rest.replace(/^[([{"']+|[)\]}"']+$/g, '').trim();
  if (!cleanLine) return null;

  let tokens: string[] = [];
  if (cleanLine.includes(';')) {
    tokens = cleanLine.split(';');
  } else if (cleanLine.includes('\t')) {
    tokens = cleanLine.split('\t');
  } else if (cleanLine.includes(',')) {
    const commaParts = cleanLine.split(',');
    const spaceTokens = cleanLine.split(/\s+/);
    // Support Russian decimal commas separated by whitespace: "55,7558 37,6173"
    if (
      spaceTokens.length === 2 &&
      parseNumber(spaceTokens[0]) !== null &&
      parseNumber(spaceTokens[1]) !== null
    ) {
      tokens = spaceTokens;
    } else if (
      commaParts.length === 3 &&
      /^\d{1,3}$/.test(commaParts[0].trim()) === false &&
      spaceTokens.length >= 2 &&
      commaParts.every((p) => p.trim().length > 0)
    ) {
      // Check if "Опора 1, 55.7558, 37.6173" or "55,7558, 37,6173"
      tokens = commaParts;
    } else if (
      commaParts.length === 4 &&
      commaParts.every((p) => /^[+-]?\d+$/.test(p.trim()))
    ) {
      // Rare pasted form "55,7558, 37,6173" (both decimal commas AND comma separator)
      tokens = [`${commaParts[0].trim()}.${commaParts[1].trim()}`, `${commaParts[2].trim()}.${commaParts[3].trim()}`];
    } else {
      tokens = commaParts;
    }
  } else {
    tokens = cleanLine.split(/\s+/);
  }

  tokens = tokens
    .map((t) => t.trim().replace(/^["'()[\]]+|["'()[\]°]+$/g, ''))
    .filter(Boolean);

  let lat: number | null = null;
  let lon: number | null = null;
  let name: string | null = prefixLabel;

  if (tokens.length === 2) {
    lat = parseNumber(tokens[0]);
    lon = parseNumber(tokens[1]);
  } else if (tokens.length >= 3) {
    const n0 = parseNumber(tokens[0]);
    const n1 = parseNumber(tokens[1]);
    const n2 = parseNumber(tokens[2]);

    if (n0 !== null && n1 !== null && n2 === null) {
      // lat, lon, name
      lat = n0;
      lon = n1;
      name = tokens.slice(2).join(' ');
    } else if (n0 === null && n1 !== null && n2 !== null) {
      // name, lat, lon
      name = tokens[0];
      lat = n1;
      lon = n2;
    } else if (n0 !== null && n1 !== null && n2 !== null) {
      // index, lat, lon
      if (Number.isInteger(n0) && Math.abs(n1) <= 90 && Math.abs(n2) <= 180) {
        name = `Опора ${n0}`;
        lat = n1;
        lon = n2;
      } else {
        lat = n0;
        lon = n1;
      }
    }
  }

  if (lat === null || lon === null) return null;
  if (!isValidLatLon(lat, lon)) return null;
  return { lat, lon, name };
}

/**
 * Parses text (CSV, TSV, semicolon-separated, space-separated, multi-pair copy-paste),
 * JSON, or GeoJSON into PolePoint entries, enforcing the 40 coordinate pair cap.
 */
export function parseCoordinatesInput(
  rawText: string,
  startingNumber = 1
): ParseResult {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { points: [], errors: [], truncatedCount: 0, totalValidFound: 0 };
  }

  const parsed: PolePoint[] = [];
  const errors: string[] = [];

  // Try JSON / GeoJSON first if content starts with { or [
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const json = JSON.parse(trimmed);
      if (json && json.type === 'FeatureCollection' && Array.isArray(json.features)) {
        json.features.forEach((feat: unknown, idx: number) => {
          const f = feat as {
            geometry?: { type?: string; coordinates?: unknown };
            properties?: { name?: string; title?: string; id?: string | number };
          };
          if (
            f?.geometry?.type === 'Point' &&
            Array.isArray(f.geometry.coordinates) &&
            f.geometry.coordinates.length >= 2
          ) {
            const lon = Number(f.geometry.coordinates[0]);
            const lat = Number(f.geometry.coordinates[1]);
            if (isValidLatLon(lat, lon)) {
              const name =
                (typeof f.properties?.name === 'string' && f.properties.name.trim()) ||
                (typeof f.properties?.title === 'string' && f.properties.title.trim()) ||
                `Опора ${startingNumber + parsed.length}`;
              parsed.push({ id: makeId(idx), name, lat, lon });
            } else {
              errors.push(`Объект геоданных #${idx + 1}: некорректные координаты`);
            }
          }
        });
      } else if (Array.isArray(json)) {
        json.forEach((item: unknown, idx: number) => {
          if (Array.isArray(item) && item.length >= 2) {
            const lat = Number(item[0]);
            const lon = Number(item[1]);
            if (isValidLatLon(lat, lon)) {
              parsed.push({
                id: makeId(idx),
                name: `Опора ${startingNumber + parsed.length}`,
                lat,
                lon,
              });
            } else {
              errors.push(`Элемент #${idx + 1}: координаты вне диапазона`);
            }
          } else if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            const latVal = obj.lat ?? obj.latitude ?? obj['широта'];
            const lonVal = obj.lon ?? obj.lng ?? obj.longitude ?? obj['долгота'];
            const lat = Number(latVal);
            const lon = Number(lonVal);
            if (isValidLatLon(lat, lon)) {
              const label =
                typeof obj.name === 'string' && obj.name.trim()
                  ? obj.name.trim()
                  : `Опора ${startingNumber + parsed.length}`;
              parsed.push({ id: makeId(idx), name: label, lat, lon });
            } else {
              errors.push(`Запись #${idx + 1}: не найдены корректные поля широты и долготы`);
            }
          }
        });
      }

      const totalValidFound = parsed.length;
      const truncatedCount = Math.max(0, totalValidFound - MAX_COORDINATE_PAIRS);
      return {
        points: parsed.slice(0, MAX_COORDINATE_PAIRS),
        errors,
        truncatedCount,
        totalValidFound,
      };
    } catch {
      errors.push('Не удалось прочитать файл данных (JSON) — проверьте формат.');
      return { points: [], errors, truncatedCount: 0, totalValidFound: 0 };
    }
  }

  // Line-by-line text / CSV / TSV / copy-paste parser
  const lines = trimmed.split(/\r?\n/);

  lines.forEach((line, lineIdx) => {
    const cleanLine = line.trim();
    if (!cleanLine || cleanLine.startsWith('#')) return;

    // Skip likely header row
    const lower = cleanLine.toLowerCase();
    if (
      lineIdx === 0 &&
      (lower.includes('lat') ||
        lower.includes('lon') ||
        lower.includes('широт') ||
        lower.includes('долгот'))
    ) {
      return;
    }

    // Check if multiple coordinate pairs were pasted on a single line
    const inlinePairs = extractInlinePairs(cleanLine);
    if (inlinePairs && inlinePairs.length >= 2) {
      inlinePairs.forEach((pair, pIdx) => {
        parsed.push({
          id: makeId(lineIdx * 100 + pIdx),
          name: `Опора ${startingNumber + parsed.length}`,
          lat: pair.lat,
          lon: pair.lon,
        });
      });
      return;
    }

    const single = parseSingleLine(cleanLine);
    if (!single) {
      errors.push(`Строка ${lineIdx + 1}: не распознаны координаты («${cleanLine.slice(0, 40)}»)`);
      return;
    }

    parsed.push({
      id: makeId(lineIdx),
      name: single.name || `Опора ${startingNumber + parsed.length}`,
      lat: single.lat,
      lon: single.lon,
    });
  });

  const totalValidFound = parsed.length;
  const truncatedCount = Math.max(0, totalValidFound - MAX_COORDINATE_PAIRS);

  return {
    points: parsed.slice(0, MAX_COORDINATE_PAIRS),
    errors,
    truncatedCount,
    totalValidFound,
  };
}
