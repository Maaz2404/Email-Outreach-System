// Lead Location → IANA timezone resolution & DST-aware 9:00-17:00 business-hours scheduling.
// Pure: uses Node/V8 built-in Intl.DateTimeFormat with zero external dependencies.

export const FALLBACK_TIMEZONES: { value: string; label: string }[] = [
  { value: "Asia/Karachi", label: "Pakistan (PKT, UTC+5)" },
  { value: "Asia/Dubai", label: "UAE / Gulf (GST, UTC+4)" },
  { value: "Asia/Riyadh", label: "Saudi Arabia (AST, UTC+3)" },
  { value: "Europe/London", label: "United Kingdom (GMT/BST)" },
  { value: "America/New_York", label: "US Eastern (ET)" },
  { value: "America/Chicago", label: "US Central (CT)" },
  { value: "America/Denver", label: "US Mountain (MT)" },
  { value: "America/Los_Angeles", label: "US Pacific (PT)" },
  { value: "Australia/Sydney", label: "Australia Eastern (Sydney/Melbourne)" },
  { value: "Australia/Perth", label: "Australia Western (Perth)" },
];

export const DEFAULT_FALLBACK_TZ = "Asia/Karachi";

// Ordered from most specific (cities, states) to broadest (countries/regions).
const RULES: [RegExp, string][] = [
  // ---- United States: Hawaii & Alaska ----
  [/\b(hawaii|honolulu|maui|oahu)\b/i, "Pacific/Honolulu"],
  [/\b(alaska|anchorage|fairbanks|juneau)\b/i, "America/Anchorage"],

  // ---- United States: Arizona (no DST) ----
  [/\b(arizona|phoenix|tucson|scottsdale|mesa|tempe|chandler)\b/i, "America/Phoenix"],

  // ---- United States: Pacific ----
  [/\b(california|los angeles|san francisco|san diego|san jose|oakland|sacramento|silicon valley|palo alto|santa monica|irvine|fresno|pasadena|berkeley|washington state|seattle|bellevue|tacoma|spokane|oregon|portland|eugene|nevada|las vegas|reno)\b/i, "America/Los_Angeles"],

  // ---- United States: Mountain ----
  [/\b(colorado|denver|boulder|colorado springs|utah|salt lake|provo|lehi|new mexico|albuquerque|santa fe|montana|wyoming|idaho|boise)\b/i, "America/Denver"],

  // ---- United States: Central ----
  [/\b(texas|austin|dallas|houston|san antonio|fort worth|plano|illinois|chicago|minnesota|minneapolis|st\.?\s*paul|wisconsin|milwaukee|madison|missouri|st\.?\s*louis|kansas city|tennessee|nashville|memphis|louisiana|new orleans|baton rouge|oklahoma|tulsa|kansas|wichita|iowa|des moines|nebraska|omaha|arkansas|little rock|alabama|birmingham|mississippi|north dakota|south dakota)\b/i, "America/Chicago"],

  // ---- United States: Eastern ----
  [/\b(new york|nyc|manhattan|brooklyn|buffalo|rochester|massachusetts|boston|cambridge,?\s*ma|florida|miami|orlando|tampa|jacksonville|fort lauderdale|boca raton|georgia|atlanta|north carolina|charlotte|raleigh|durham|south carolina|charleston|virginia|arlington|richmond|reston|tysons|maryland|baltimore|bethesda|washington,?\s*d\.?c\.?|district of columbia|pennsylvania|philadelphia|pittsburgh|new jersey|newark|jersey city|hoboken|connecticut|stamford|hartford|ohio|columbus|cleveland|cincinnati|michigan|detroit|ann arbor|indiana|indianapolis|kentucky|louisville|vermont|new hampshire|maine|rhode island|delaware|west virginia)\b/i, "America/New_York"],

  // ---- US 2-letter state abbreviations (matched only with US context or after comma) ----
  [/,\s*(HI)\b/i, "Pacific/Honolulu"],
  [/,\s*(AK)\b/i, "America/Anchorage"],
  [/,\s*(AZ)\b/i, "America/Phoenix"],
  [/,\s*(CA|OR|NV)\b/i, "America/Los_Angeles"],
  [/,\s*(WA)\b(?=.*\b(us|usa|united states|seattle|tacoma|bellevue)\b)/i, "America/Los_Angeles"],
  [/,\s*(CO|UT|NM|MT|WY|ID)\b/i, "America/Denver"],
  [/,\s*(TX|IL|MN|WI|MO|TN|LA|OK|KS|IA|NE|AR|AL|MS|ND|SD)\b/i, "America/Chicago"],
  [/,\s*(NY|MA|FL|GA|NC|SC|VA|MD|DC|PA|NJ|CT|OH|MI|IN|KY|VT|NH|ME|RI|DE|WV)\b/i, "America/New_York"],

  // ---- Australia: states & major cities ----
  [/\b(western australia|perth|fremantle)\b/i, "Australia/Perth"],
  [/,\s*WA\b(?=.*(australia|au\b|perth))/i, "Australia/Perth"],
  [/\b(northern territory|darwin|alice springs)\b/i, "Australia/Darwin"],
  [/\b(south australia|adelaide)\b/i, "Australia/Adelaide"],
  [/\b(queensland|brisbane|gold coast|sunshine coast|cairns|townsville)\b/i, "Australia/Brisbane"],
  [/,\s*(QLD)\b/i, "Australia/Brisbane"],
  [/,\s*(SA)\b(?=.*(australia|au\b|adelaide))/i, "Australia/Adelaide"],
  [/,\s*(NT)\b(?=.*(australia|au\b|darwin))/i, "Australia/Darwin"],
  [/\b(tasmania|hobart)\b/i, "Australia/Hobart"],
  [/\b(victoria|melbourne|geelong)\b/i, "Australia/Melbourne"],
  [/\b(new south wales|sydney|canberra|newcastle,?\s*nsw|wollongong)\b/i, "Australia/Sydney"],
  [/,\s*(NSW|ACT)\b/i, "Australia/Sydney"],
  [/,\s*(VIC)\b/i, "Australia/Melbourne"],
  [/,\s*(TAS)\b/i, "Australia/Hobart"],

  // ---- Gulf / Middle East ----
  [/\b(uae|u\.a\.e\.?|united arab emirates|dubai|abu dhabi|sharjah|ajman|ras al khaimah|fujairah)\b/i, "Asia/Dubai"],
  [/\b(saudi|ksa|saudi arabia|riyadh|jeddah|dammam|khobar|mecca|makkah|medina|madinah)\b/i, "Asia/Riyadh"],
  [/\b(qatar|doha|lusail)\b/i, "Asia/Qatar"],
  [/\b(kuwait)\b/i, "Asia/Kuwait"],
  [/\b(bahrain|manama)\b/i, "Asia/Bahrain"],
  [/\b(oman|muscat|salalah)\b/i, "Asia/Muscat"],
  [/\b(jordan|amman)\b/i, "Asia/Amman"],
  [/\b(egypt|cairo|alexandria)\b/i, "Africa/Cairo"],

  // ---- UK & Ireland ----
  [/\b(uk|u\.k\.?|united kingdom|great britain|england|scotland|wales|northern ireland|london|manchester|birmingham|leeds|glasgow|edinburgh|bristol|liverpool|sheffield|cambridge,?\s*uk|oxford|brighton|belfast|cardiff|reading)\b/i, "Europe/London"],
  [/\b(ireland|dublin|cork|galway)\b/i, "Europe/Dublin"],

  // ---- Pakistan ----
  [/\b(pakistan|karachi|lahore|islamabad|rawalpindi|faisalabad|peshawar|multan|quetta|sialkot|gujranwala)\b/i, "Asia/Karachi"],

  // ---- Other common markets ----
  [/\b(vancouver|british columbia|victoria,?\s*bc)\b/i, "America/Vancouver"],
  [/\b(calgary|edmonton|alberta)\b/i, "America/Edmonton"],
  [/\b(toronto|ottawa|montreal|ontario|quebec|canada)\b/i, "America/Toronto"],
  [/\b(new zealand|auckland|wellington|christchurch)\b/i, "Pacific/Auckland"],
  [/\b(singapore)\b/i, "Asia/Singapore"],
  [/\b(india|mumbai|delhi|bangalore|bengaluru|hyderabad|chennai|pune|gurgaon|noida)\b/i, "Asia/Kolkata"],
  [/\b(germany|berlin|munich|frankfurt|hamburg|france|paris|lyon|netherlands|amsterdam|rotterdam|spain|madrid|barcelona|italy|milan|rome|switzerland|zurich|geneva|sweden|stockholm|belgium|brussels|austria|vienna|poland|warsaw)\b/i, "Europe/Berlin"],

  // ---- Broad country fallbacks (when no state/city matched) ----
  [/\b(australia|aus)\b/i, "Australia/Sydney"],
  [/\b(usa|u\.s\.a\.?|united states|u\.s\.|america)\b/i, "America/New_York"],
];

/** Resolve a free-form Location string (e.g. "Austin, TX" or "Dubai, UAE") to an IANA timezone. */
export function resolveTimezone(location: string | null | undefined, fallback = DEFAULT_FALLBACK_TZ): { tz: string; matched: boolean } {
  const s = (location ?? "").trim();
  if (s && !/^(not found|not checked|unknown|n\/a|-)$/i.test(s)) {
    for (const [re, tz] of RULES) {
      if (re.test(s)) return { tz, matched: true };
    }
  }
  return { tz: isValidTimezone(fallback) ? fallback : DEFAULT_FALLBACK_TZ, matched: false };
}

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Extract local calendar parts (year, month, day, hour, minute, second) in `tz`. */
function localParts(date: Date, tz: string): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const m: Record<string, number> = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== "literal") m[p.type] = Number(p.value);
  }
  return {
    year: m.year,
    month: m.month,
    day: m.day,
    hour: m.hour === 24 ? 0 : m.hour,
    minute: m.minute,
    second: m.second,
  };
}

/**
 * Convert a local wall-clock time (Y-M-D H:M in `tz`) to a UTC Date, handling DST transitions accurately.
 */
export function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, tz: string): Date {
  // Initial guess treating local components as UTC, then refine twice for DST offset.
  let guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let i = 0; i < 2; i++) {
    const p = localParts(new Date(guess), tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    const target = Date.UTC(year, month - 1, day, hour, minute, 0);
    const diff = target - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

/**
 * Compute all [winStart, winEnd] UTC intervals within [start, end] that fall inside
 * `startHour:00`–`endHour:00` local time in `tz` (default 9:00–17:00).
 */
export function businessWindows(
  start: Date,
  end: Date,
  tz: string,
  startHour = 9,
  endHour = 17,
): { start: Date; end: Date }[] {
  if (end <= start) return [];
  const pStart = localParts(start, tz);
  const pEnd = localParts(end, tz);

  // Iterate calendar days from one day before pStart to one day after pEnd (safe across all UTC offsets).
  const firstDay = new Date(Date.UTC(pStart.year, pStart.month - 1, pStart.day - 1));
  const lastDay = new Date(Date.UTC(pEnd.year, pEnd.month - 1, pEnd.day + 1));

  const windows: { start: Date; end: Date }[] = [];
  for (let d = new Date(firstDay); d <= lastDay; d.setUTCDate(d.getUTCDate() + 1)) {
    const y = d.getUTCFullYear();
    const mo = d.getUTCMonth() + 1;
    const da = d.getUTCDate();
    const wStart = zonedToUtc(y, mo, da, startHour, 0, tz);
    const wEnd = zonedToUtc(y, mo, da, endHour, 0, tz);
    const clippedStart = new Date(Math.max(wStart.getTime(), start.getTime()));
    const clippedEnd = new Date(Math.min(wEnd.getTime(), end.getTime()));
    if (clippedEnd.getTime() > clippedStart.getTime()) {
      windows.push({ start: clippedStart, end: clippedEnd });
    }
  }
  return windows;
}

/**
 * Spread `n` sends across a list of disjoint [start, end] windows proportionally to window duration.
 * Never collides; every returned Date lies inside one of the windows.
 */
export function randomTimesInWindows(
  n: number,
  windows: { start: Date; end: Date }[],
  rand: () => number = Math.random,
): Date[] {
  if (n === 0) return [];
  const totalMs = windows.reduce((sum, w) => sum + Math.max(0, w.end.getTime() - w.start.getTime()), 0);
  if (totalMs <= 0) throw new Error("No business-hours window falls inside the selected period");
  const slot = totalMs / n;
  const mapOffset = (offsetMs: number): Date => {
    let rem = offsetMs;
    for (const w of windows) {
      const len = w.end.getTime() - w.start.getTime();
      if (rem <= len || w === windows[windows.length - 1]) {
        return new Date(w.start.getTime() + Math.min(rem, Math.max(0, len - 1000)));
      }
      rem -= len;
    }
    return windows[windows.length - 1].end;
  };
  return Array.from({ length: n }, (_, i) => mapOffset(slot * i + rand() * slot * 0.8));
}

/** Format a UTC Date into a short local time string with timezone abbreviation, e.g. "10:15 AM EST". */
export function fmtLocalTime(iso: string | Date, tz: string): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone: tz,
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(d);
  } catch {
    return "";
  }
}
