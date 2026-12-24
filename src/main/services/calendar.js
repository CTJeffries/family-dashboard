const fs = require('fs');
const path = require('path');
const ical = require('node-ical');
const {
  isValidTimeZone,
  getZonedDateParts,
  getZonedDayBoundsMs
} = require('../../shared/dashboard-utils');
const { buildUSHolidaysICS } = require('./holidays');

const FETCH_TIMEOUT_MS = 15000;

const CALENDAR_COLORS = [
  '#4fc3f7', // sky blue
  '#81c784', // green
  '#ffb74d', // amber
  '#ba68c8', // purple
  '#f06292', // pink
  '#4db6ac'  // teal
];

/**
 * Compute the 2-week window starting Monday 00:00:00 of the current week
 * through Sunday 23:59:59.999 of next week in the target time zone (or local OS TZ).
 */
function getTwoWeekRange(referenceDate = new Date(), timeZone) {
  if (isValidTimeZone(timeZone)) {
    const parts = getZonedDateParts(referenceDate, timeZone);
    const day = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const mondayUtc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + diffToMonday));
    const sundayUtc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + diffToMonday + 13));

    const start = new Date(
      getZonedDayBoundsMs(
        mondayUtc.getUTCFullYear(),
        mondayUtc.getUTCMonth() + 1,
        mondayUtc.getUTCDate(),
        timeZone
      ).startMs
    );
    const end = new Date(
      getZonedDayBoundsMs(
        sundayUtc.getUTCFullYear(),
        sundayUtc.getUTCMonth() + 1,
        sundayUtc.getUTCDate(),
        timeZone
      ).endMs
    );
    return { start, end };
  }

  const day = referenceDate.getDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const start = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + diffToMonday,
    0, 0, 0, 0
  );
  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + 13,
    23, 59, 59, 999
  );
  return { start, end };
}

/**
 * Parse a calendar entry from env like "Family|https://..." or "https://...".
 */
function parseEnvCalendarEntry(rawEntry, fallbackName) {
  const trimmed = String(rawEntry || '').trim();
  if (!trimmed) return null;

  const pipeIdx = trimmed.indexOf('|');
  if (pipeIdx > 0 && /^https?:\/\//i.test(trimmed.slice(pipeIdx + 1).trim())) {
    return {
      name: trimmed.slice(0, pipeIdx).trim() || fallbackName,
      url: trimmed.slice(pipeIdx + 1).trim()
    };
  }
  return { name: fallbackName, url: trimmed };
}

/**
 * Check whether the built-in US Holidays calendar is enabled via env (defaults to true).
 */
function isHolidaysCalendarEnabled(value = process.env.US_HOLIDAYS) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return true;
  }
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return true;
}

/**
 * Discover all configured calendar sources from calendars/*.ics, env vars,
 * and the optional built-in US Holidays calendar.
 */
function getCalendarSources(calendarsDir) {
  const sources = [];

  // 1. Local .ics files in calendars/
  if (calendarsDir && fs.existsSync(calendarsDir)) {
    const files = fs.readdirSync(calendarsDir)
      .filter(f => f.toLowerCase().endsWith('.ics'))
      .sort((a, b) => a.localeCompare(b));

    for (const file of files) {
      sources.push({
        type: 'file',
        name: file.replace(/\.ics$/i, ''),
        target: path.join(calendarsDir, file)
      });
    }
  }

  // 2. Comma-separated CALENDAR_URLS in .env
  if (process.env.CALENDAR_URLS) {
    process.env.CALENDAR_URLS.split(',').forEach((entry, idx) => {
      const parsed = parseEnvCalendarEntry(entry, `Calendar ${idx + 1}`);
      if (parsed) {
        sources.push({ type: 'url', name: parsed.name, target: parsed.url });
      }
    });
  }

  // 3. Numbered CALENDAR_1, CALENDAR_2, ... in .env
  const numberedKeys = Object.keys(process.env)
    .filter(k => /^CALENDAR_\d+$/.test(k))
    .sort((a, b) => Number(a.split('_')[1]) - Number(b.split('_')[1]));

  for (const key of numberedKeys) {
    const parsed = parseEnvCalendarEntry(process.env[key], key.replace('_', ' '));
    if (parsed) {
      sources.push({ type: 'url', name: parsed.name, target: parsed.url });
    }
  }

  // 4. Built-in US Holidays calendar (controlled by US_HOLIDAYS, defaults to true)
  if (isHolidaysCalendarEnabled()) {
    sources.push({ type: 'builtin', name: 'Holidays', target: 'us-holidays' });
  }

  const nameColors = new Map();
  const displayNames = new Map();

  return sources.map((src) => {
    const key = src.name.trim().toLowerCase();
    if (!nameColors.has(key)) {
      nameColors.set(key, CALENDAR_COLORS[nameColors.size % CALENDAR_COLORS.length]);
      displayNames.set(key, src.name.trim());
    }
    return {
      ...src,
      name: displayNames.get(key),
      color: nameColors.get(key)
    };
  });
}

/**
 * Expand all VEVENT items from a parsed ICS object within [start, end].
 */
function extractEventsFromICS(parsedICS, source, start, end) {
  const events = [];

  for (const item of Object.values(parsedICS || {})) {
    if (!item || item.type !== 'VEVENT') continue;

    let occurrences = [];
    try {
      occurrences = ical.expandRecurringEvent(item, {
        from: start,
        to: end,
        expandOngoing: true
      });
    } catch (err) {
      console.warn(`Skipping malformed event "${item.summary || 'Untitled'}" in ${source.name}:`, err.message);
      continue;
    }

    for (const occ of occurrences) {
      if (!occ.start || Number.isNaN(occ.start.getTime())) continue;

      const isAllDay = Boolean(occ.isFullDay || item.datetype === 'date' || item.start?.dateOnly);
      const occEnd = occ.end && !Number.isNaN(occ.end.getTime()) ? occ.end : occ.start;
      const startIso = occ.start.toISOString();
      let startDayKey;
      let endDayKey;
      if (isAllDay) {
        startDayKey =
          occ.start.getFullYear() * 10000 +
          (occ.start.getMonth() + 1) * 100 +
          occ.start.getDate();
        const inclusiveEnd = occEnd.getTime() > occ.start.getTime()
          ? new Date(occEnd.getTime() - 1)
          : occ.start;
        endDayKey =
          inclusiveEnd.getFullYear() * 10000 +
          (inclusiveEnd.getMonth() + 1) * 100 +
          inclusiveEnd.getDate();
      }

      events.push({
        id: `${source.name}-${item.uid || item.summary || ''}-${startIso}`,
        hasUid: Boolean(item.uid),
        summary: item.summary || '(No title)',
        start: startIso,
        end: occEnd.toISOString(),
        startMs: occ.start.getTime(),
        isAllDay,
        ...(isAllDay ? { startDayKey, endDayKey } : {}),
        calendarName: source.name,
        color: source.color
      });
    }
  }

  return events;
}

/**
 * Fetch and parse a remote iCal URL with a timeout guard.
 */
async function fetchRemoteICS(url) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await ical.async.fromURL(url, { signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Load and merge events from all configured iCal files and URLs.
 */
async function loadCalendarEvents(calendarsDir, timeZone) {
  const { start, end } = getTwoWeekRange(new Date(), timeZone);
  const sources = getCalendarSources(calendarsDir);

  const results = await Promise.allSettled(
    sources.map(async (source) => {
      let parsed;
      if (source.type === 'file') {
        parsed = await ical.async.parseFile(source.target);
      } else if (source.type === 'builtin' && source.target === 'us-holidays') {
        const icsText = buildUSHolidaysICS(start.getFullYear() - 1, end.getFullYear() + 1, timeZone);
        parsed = ical.sync.parseICS(icsText);
      } else {
        parsed = await fetchRemoteICS(source.target);
      }
      return extractEventsFromICS(parsed, source, start, end);
    })
  );

  const rawEvents = [];
  const seenUidEventIds = new Set();
  const mergedSources = new Map();

  sources.forEach((source, idx) => {
    const res = results[idx];
    const ok = res.status === 'fulfilled';
    if (ok) {
      for (const ev of res.value) {
        if (ev.hasUid) {
          if (seenUidEventIds.has(ev.id)) continue;
          seenUidEventIds.add(ev.id);
        }
        rawEvents.push(ev);
      }
    } else {
      console.error(`Failed to load calendar "${source.name}":`, res.reason);
    }

    const key = source.name.toLowerCase();
    const existing = mergedSources.get(key);
    if (existing) {
      existing.ok = existing.ok && ok;
    } else {
      mergedSources.set(key, {
        name: source.name,
        color: source.color,
        type: source.type,
        ok
      });
    }
  });

  const sourceStatus = Array.from(mergedSources.values());

  rawEvents.sort((a, b) => {
    if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
    if (a.startMs !== b.startMs) return a.startMs - b.startMs;
    return a.summary.localeCompare(b.summary);
  });

  const events = rawEvents.map(({ startMs: _startMs, hasUid: _hasUid, ...event }) => event);

  return {
    rangeStart: start.toISOString(),
    rangeEnd: end.toISOString(),
    sources: sourceStatus,
    events
  };
}

module.exports = {
  getTwoWeekRange,
  parseEnvCalendarEntry,
  isHolidaysCalendarEnabled,
  getCalendarSources,
  extractEventsFromICS,
  loadCalendarEvents
};
