(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.DashboardUtils = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const WMO_ICON_KEYS = {
    0: 'clear-day', 1: 'partly-cloudy', 2: 'partly-cloudy', 3: 'cloudy',
    45: 'fog', 48: 'fog',
    51: 'sun-rain', 53: 'sun-rain', 55: 'rain', 56: 'sleet', 57: 'sleet',
    61: 'rain', 63: 'rain', 65: 'rain', 66: 'sleet', 67: 'sleet',
    71: 'snow', 73: 'snow', 75: 'snow', 77: 'snow',
    80: 'sun-rain', 81: 'rain', 82: 'rain', 85: 'sleet', 86: 'sleet',
    95: 'thunderstorm', 96: 'thunderstorm', 99: 'thunderstorm'
  };

  function makeWeatherSvg(name, body) {
    return `<svg class="weather-svg" data-icon="${name}" viewBox="0 0 64 64" aria-hidden="true" focusable="false">${body}</svg>`;
  }

  const WEATHER_SVGS = {
    'clear-day': makeWeatherSvg('clear-day',
      '<circle cx="32" cy="32" r="13" fill="#FFD54F"/>' +
      '<g stroke="#FFB300" stroke-width="4" stroke-linecap="round">' +
      '<line x1="32" y1="7" x2="32" y2="14"/>' +
      '<line x1="32" y1="50" x2="32" y2="57"/>' +
      '<line x1="7" y1="32" x2="14" y2="32"/>' +
      '<line x1="50" y1="32" x2="57" y2="32"/>' +
      '<line x1="14.3" y1="14.3" x2="19.3" y2="19.3"/>' +
      '<line x1="44.7" y1="44.7" x2="49.7" y2="49.7"/>' +
      '<line x1="49.7" y1="14.3" x2="44.7" y2="19.3"/>' +
      '<line x1="19.3" y1="44.7" x2="14.3" y2="49.7"/>' +
      '</g>'
    ),
    'clear-night': makeWeatherSvg('clear-night',
      '<path d="M40 12a18 18 0 1 0 12 31.4A14.5 14.5 0 0 1 40 12z" fill="#FFE082"/>' +
      '<circle cx="48" cy="18" r="2.2" fill="#FFF8E1"/>' +
      '<circle cx="53" cy="28" r="1.6" fill="#FFF8E1"/>'
    ),
    'partly-cloudy': makeWeatherSvg('partly-cloudy',
      '<circle cx="24" cy="24" r="10" fill="#FFD54F"/>' +
      '<g stroke="#FFB300" stroke-width="3.2" stroke-linecap="round">' +
      '<line x1="24" y1="8" x2="24" y2="11.5"/>' +
      '<line x1="8" y1="24" x2="11.5" y2="24"/>' +
      '<line x1="12.7" y1="12.7" x2="15.2" y2="15.2"/>' +
      '<line x1="35.3" y1="12.7" x2="32.8" y2="15.2"/>' +
      '</g>' +
      '<path d="M21 48h26a10 10 0 0 0 1.4-19.9A13.5 13.5 0 0 0 22.8 26 11 11 0 0 0 21 48z" fill="#FFFFFF"/>'
    ),
    'cloudy': makeWeatherSvg('cloudy',
      '<path d="M18 37h26a8.5 8.5 0 0 0 1.2-16.9A11.5 11.5 0 0 0 23.2 19a9.5 9.5 0 0 0-5.2 18z" fill="#CFD8DC"/>' +
      '<path d="M16 49h31a10.5 10.5 0 0 0 1.5-20.9A14 14 0 0 0 21.8 25.5 11.8 11.8 0 0 0 16 49z" fill="#FFFFFF"/>'
    ),
    'fog': makeWeatherSvg('fog',
      '<path d="M16 36h31a9.5 9.5 0 0 0 1.3-18.9A13 13 0 0 0 23.4 15 10.5 10.5 0 0 0 16 36z" fill="#ECEFF1"/>' +
      '<g stroke="#CFD8DC" stroke-width="3.8" stroke-linecap="round">' +
      '<line x1="12" y1="43" x2="52" y2="43"/>' +
      '<line x1="17" y1="50" x2="47" y2="50"/>' +
      '<line x1="22" y1="57" x2="42" y2="57"/>' +
      '</g>'
    ),
    'sun-rain': makeWeatherSvg('sun-rain',
      '<circle cx="22" cy="21" r="8.5" fill="#FFD54F"/>' +
      '<g stroke="#FFB300" stroke-width="3" stroke-linecap="round">' +
      '<line x1="22" y1="7" x2="22" y2="10"/>' +
      '<line x1="8" y1="21" x2="11" y2="21"/>' +
      '<line x1="12.1" y1="11.1" x2="14.2" y2="13.2"/>' +
      '<line x1="31.9" y1="11.1" x2="29.8" y2="13.2"/>' +
      '</g>' +
      '<path d="M20 40h26a9 9 0 0 0 1.2-17.9A12.5 12.5 0 0 0 23.4 20 10 10 0 0 0 20 40z" fill="#FFFFFF"/>' +
      '<g stroke="#4FC3F7" stroke-width="3.6" stroke-linecap="round">' +
      '<line x1="24" y1="46" x2="21" y2="55"/>' +
      '<line x1="34" y1="46" x2="31" y2="55"/>' +
      '<line x1="44" y1="46" x2="41" y2="55"/>' +
      '</g>'
    ),
    'rain': makeWeatherSvg('rain',
      '<path d="M16 38h31a10 10 0 0 0 1.4-19.9A13.5 13.5 0 0 0 22.8 16 11 11 0 0 0 16 38z" fill="#ECEFF1"/>' +
      '<g stroke="#4FC3F7" stroke-width="3.8" stroke-linecap="round">' +
      '<line x1="21" y1="44" x2="17" y2="55"/>' +
      '<line x1="32" y1="44" x2="28" y2="55"/>' +
      '<line x1="43" y1="44" x2="39" y2="55"/>' +
      '</g>'
    ),
    'sleet': makeWeatherSvg('sleet',
      '<path d="M16 37h31a10 10 0 0 0 1.4-19.9A13.5 13.5 0 0 0 22.8 15 11 11 0 0 0 16 37z" fill="#ECEFF1"/>' +
      '<g stroke="#4FC3F7" stroke-width="3.6" stroke-linecap="round">' +
      '<line x1="22" y1="43" x2="19" y2="53"/>' +
      '<line x1="42" y1="43" x2="39" y2="53"/>' +
      '</g>' +
      '<circle cx="31" cy="46" r="3" fill="#E1F5FE"/>' +
      '<circle cx="29" cy="55" r="2.6" fill="#FFFFFF"/>'
    ),
    'snow': makeWeatherSvg('snow',
      '<path d="M16 37h31a10 10 0 0 0 1.4-19.9A13.5 13.5 0 0 0 22.8 15 11 11 0 0 0 16 37z" fill="#FFFFFF"/>' +
      '<g fill="#E1F5FE">' +
      '<circle cx="20" cy="45" r="3"/>' +
      '<circle cx="32" cy="47" r="3.2"/>' +
      '<circle cx="44" cy="45" r="3"/>' +
      '<circle cx="26" cy="54" r="2.6"/>' +
      '<circle cx="38" cy="54" r="2.6"/>' +
      '</g>'
    ),
    'thunderstorm': makeWeatherSvg('thunderstorm',
      '<path d="M16 37h31a10 10 0 0 0 1.4-19.9A13.5 13.5 0 0 0 22.8 15 11 11 0 0 0 16 37z" fill="#CFD8DC"/>' +
      '<polygon points="34,37 25,49 32,49 28,60 41,45 34,45" fill="#FFD54F"/>' +
      '<line x1="20" y1="44" x2="17" y2="52" stroke="#4FC3F7" stroke-width="3.4" stroke-linecap="round"/>' +
      '<line x1="45" y1="44" x2="42" y2="52" stroke="#4FC3F7" stroke-width="3.4" stroke-linecap="round"/>'
    )
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function shuffleArray(items, randomFn = Math.random) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  const VALID_WEATHER_EFFECTS = new Set(['rain', 'snow', 'fog']);
  const VALID_WEATHER_EFFECT_MODES = new Set(['normal', 'pi', 'light']);
  const COMPASS_DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const HIGH_UV_ADVISORY_THRESHOLD = 8;
  const ALERT_SEVERITY_RANK = {
    extreme: 4,
    severe: 3,
    moderate: 2,
    minor: 1,
    unknown: 0
  };

  function getWeatherIconKey(wmoCode, isDay = true) {
    if (!isDay && (wmoCode === 0 || wmoCode === 1)) {
      return 'clear-night';
    }
    return WMO_ICON_KEYS[wmoCode] || 'cloudy';
  }

  function getWeatherIcon(wmoCode, isDay = true) {
    return WEATHER_SVGS[getWeatherIconKey(wmoCode, isDay)];
  }

  function getWeatherEffect(wmoCode) {
    if (wmoCode === 45 || wmoCode === 48) return 'fog';
    if (
      wmoCode === 71 || wmoCode === 73 || wmoCode === 75 || wmoCode === 77 ||
      wmoCode === 85 || wmoCode === 86
    ) {
      return 'snow';
    }
    if (
      wmoCode === 51 || wmoCode === 53 || wmoCode === 55 || wmoCode === 56 || wmoCode === 57 ||
      wmoCode === 61 || wmoCode === 63 || wmoCode === 65 || wmoCode === 66 || wmoCode === 67 ||
      wmoCode === 80 || wmoCode === 81 || wmoCode === 82 ||
      wmoCode === 95 || wmoCode === 96 || wmoCode === 99
    ) {
      return 'rain';
    }
    return 'none';
  }

  function resolveWeatherEffect(wmoCode, config) {
    const cfg = config || {};
    const forced = String(cfg.forceWeatherEffect || '').trim().toLowerCase();
    if (VALID_WEATHER_EFFECTS.has(forced)) {
      return forced;
    }
    if (cfg.weatherEffects === false) {
      return 'none';
    }
    return getWeatherEffect(wmoCode);
  }

  function resolveWeatherEffectMode(config) {
    const cfg = config || {};
    const raw = String(cfg.weatherEffectsMode || '').trim().toLowerCase();
    if (VALID_WEATHER_EFFECT_MODES.has(raw)) {
      return raw;
    }
    if (raw === 'lightweight') {
      return 'light';
    }
    return cfg.weatherEffectsLightweight === true ? 'light' : 'normal';
  }

  function parseFiniteNumber(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string' && value.trim() === '') return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }

  function parseNonNegativeNumber(value) {
    const num = parseFiniteNumber(value);
    return num !== null && num >= 0 ? num : null;
  }

  function formatWindDirection(degrees) {
    const num = parseFiniteNumber(degrees);
    if (num === null) return '';
    const normalized = ((num % 360) + 360) % 360;
    const idx = Math.round(normalized / 45) % 8;
    return COMPASS_DIRECTIONS[idx];
  }

  function formatWindSummary(speedMph, directionDeg) {
    const num = parseNonNegativeNumber(speedMph);
    if (num === null) return '';
    const speed = Math.round(num);
    if (speed === 0) return '0 mph';
    const dir = formatWindDirection(directionDeg);
    return dir ? `${speed} mph ${dir}` : `${speed} mph`;
  }

  function formatFeelsLike(apparentTemp) {
    const num = parseFiniteNumber(apparentTemp);
    if (num === null) return '';
    return `Feels ${Math.round(num)}°`;
  }

  function formatUvIndex(uvIndex) {
    const num = parseNonNegativeNumber(uvIndex);
    if (num === null) return '';
    const rounded = Math.round(num * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  }

  function getUvCategory(uvIndex) {
    const num = parseNonNegativeNumber(uvIndex);
    if (num === null) return '';
    if (num < 3) return 'Low';
    if (num < 6) return 'Moderate';
    if (num < 8) return 'High';
    if (num < 11) return 'Very High';
    return 'Extreme';
  }

  function findCurrentHourlyIndex(weatherData) {
    const hourly = weatherData && weatherData.hourly;
    if (!hourly || !Array.isArray(hourly.time) || !Array.isArray(hourly.uv_index)) {
      return -1;
    }
    const currentTime = weatherData.current && typeof weatherData.current.time === 'string'
      ? weatherData.current.time
      : '';
    if (currentTime.length >= 13) {
      const hourPrefix = currentTime.slice(0, 13);
      return hourly.time.findIndex(t => typeof t === 'string' && t.startsWith(hourPrefix));
    }
    return hourly.uv_index.length > 0 ? 0 : -1;
  }

  function extractCurrentUvIndex(weatherData) {
    if (!weatherData || typeof weatherData !== 'object') return null;
    const direct = parseNonNegativeNumber(weatherData.current && weatherData.current.uv_index);
    if (direct !== null) return direct;

    const idx = findCurrentHourlyIndex(weatherData);
    if (idx < 0 || idx >= weatherData.hourly.uv_index.length) return null;
    return parseNonNegativeNumber(weatherData.hourly.uv_index[idx]);
  }

  function findHighUvEndTime(weatherData) {
    const currentTime = weatherData && weatherData.current && typeof weatherData.current.time === 'string'
      ? weatherData.current.time
      : '';
    if (currentTime.length < 13) return '';

    const startIdx = findCurrentHourlyIndex(weatherData);
    if (startIdx < 0) return '';

    const currentDate = currentTime.slice(0, 10);
    const { time, uv_index: uvValues } = weatherData.hourly;
    const limit = Math.min(time.length, uvValues.length, startIdx + 18);
    for (let i = startIdx + 1; i < limit; i++) {
      const t = time[i];
      if (typeof t !== 'string' || !t.startsWith(currentDate)) break;
      const val = parseNonNegativeNumber(uvValues[i]);
      if (val !== null && val <= HIGH_UV_ADVISORY_THRESHOLD) {
        return t.length >= 16 ? t.slice(11, 16) : '';
      }
    }
    return '';
  }

  function buildHighUvAdvisory(uvIndex, weatherData) {
    const num = parseNonNegativeNumber(uvIndex);
    if (num === null || num <= HIGH_UV_ADVISORY_THRESHOLD) return null;

    const formatted = formatUvIndex(num);
    const category = getUvCategory(num);
    const endTime = findHighUvEndTime(weatherData);
    const metaText = endTime
      ? `UV ${formatted} · Until ${endTime}`
      : `UV ${formatted} · ${category}`;

    return {
      id: 'local-high-uv-advisory',
      event: 'High UV Advisory',
      headline: `High UV Advisory (UV ${formatted} - ${category})`,
      severity: 'Moderate',
      urgency: 'Immediate',
      expires: '',
      metaText
    };
  }

  function mergeWeatherAlerts(nwsAlerts, uvAdvisory) {
    const combined = Array.isArray(nwsAlerts)
      ? nwsAlerts.filter(a => a && typeof a.event === 'string' && a.event.trim() !== '')
      : [];
    if (uvAdvisory && typeof uvAdvisory.event === 'string' && uvAdvisory.event.trim() !== '') {
      const targetKey = uvAdvisory.event.trim().toLowerCase();
      const exists = combined.some(a => a.event.trim().toLowerCase() === targetKey);
      if (!exists) {
        combined.push(uvAdvisory);
      }
    }

    return combined.sort((a, b) => {
      const rankA = ALERT_SEVERITY_RANK[String(a.severity || '').trim().toLowerCase()] ?? 0;
      const rankB = ALERT_SEVERITY_RANK[String(b.severity || '').trim().toLowerCase()] ?? 0;
      if (rankB !== rankA) return rankB - rankA;
      return a.event.localeCompare(b.event);
    });
  }

  function parseTimeToMinutes(timeStr) {
    if (!timeStr) return null;
    const normalized = String(timeStr).trim().replace('::', ':');
    const match = normalized.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const hours = Number(match[1]);
    const mins = Number(match[2]);
    if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
    return hours * 60 + mins;
  }

  const MAX_INTL_CACHE_SIZE = 32;
  const validTimeZoneCache = new Map();
  const zonedPartsFormatterCache = new Map();
  const weekdayFormatterCache = new Map();

  function setBoundedCache(cache, key, value) {
    if (cache.size >= MAX_INTL_CACHE_SIZE) {
      const oldestKey = cache.keys().next().value;
      cache.delete(oldestKey);
    }
    cache.set(key, value);
    return value;
  }

  function isValidTimeZone(timeZone) {
    if (!timeZone || typeof timeZone !== 'string') return false;
    if (validTimeZoneCache.has(timeZone)) {
      return validTimeZoneCache.get(timeZone);
    }
    try {
      Intl.DateTimeFormat(undefined, { timeZone });
      return setBoundedCache(validTimeZoneCache, timeZone, true);
    } catch {
      return setBoundedCache(validTimeZoneCache, timeZone, false);
    }
  }

  function getZonedDateParts(date = new Date(), timeZone) {
    if (!isValidTimeZone(timeZone)) {
      return {
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        day: date.getDate(),
        hour: date.getHours(),
        minute: date.getMinutes(),
        second: date.getSeconds()
      };
    }

    let formatter = zonedPartsFormatterCache.get(timeZone);
    if (!formatter) {
      formatter = setBoundedCache(
        zonedPartsFormatterCache,
        timeZone,
        new Intl.DateTimeFormat('en-US', {
          timeZone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hourCycle: 'h23'
        })
      );
    }

    const parts = formatter.formatToParts(date);

    const map = {};
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = Number(part.value);
      }
    }
    return {
      year: map.year,
      month: map.month,
      day: map.day,
      hour: map.hour === 24 ? 0 : map.hour,
      minute: map.minute,
      second: map.second
    };
  }

  /**
   * Return the UTC epoch ms offset (zonedAsUtc - actualUtc) for a given instant
   * in an IANA time zone.
   */
  function getTimeZoneOffsetMs(utcMs, timeZone) {
    const p = getZonedDateParts(new Date(utcMs), timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return asUtc - utcMs;
  }

  /**
   * Return UTC epoch ms bounds [00:00:00.000, 23:59:59.999] for a calendar date
   * (month is 1-based) in the given IANA time zone (or local system time zone).
   */
  function getZonedDayBoundsMs(year, month, day, timeZone) {
    if (!isValidTimeZone(timeZone)) {
      const startMs = new Date(year, month - 1, day, 0, 0, 0, 0).getTime();
      const endMs = new Date(year, month - 1, day, 23, 59, 59, 999).getTime();
      return { startMs, endMs };
    }

    const toUtcMs = (h, m, s, ms) => {
      const naiveUtc = Date.UTC(year, month - 1, day, h, m, s, ms);
      const offset1 = getTimeZoneOffsetMs(naiveUtc, timeZone);
      const candidate = naiveUtc - offset1;
      const offset2 = getTimeZoneOffsetMs(candidate, timeZone);
      return naiveUtc - offset2;
    };

    const startMs = toUtcMs(0, 0, 0, 0);
    const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
    const nextNaiveUtc = Date.UTC(
      nextDay.getUTCFullYear(),
      nextDay.getUTCMonth(),
      nextDay.getUTCDate(),
      0, 0, 0, 0
    );
    const nOff1 = getTimeZoneOffsetMs(nextNaiveUtc, timeZone);
    const nCand = nextNaiveUtc - nOff1;
    const nOff2 = getTimeZoneOffsetMs(nCand, timeZone);
    const endMs = (nextNaiveUtc - nOff2) - 1;

    return { startMs, endMs };
  }

  function isNightModeNow(config, now = new Date(), timeZone) {
    const cfg = config || {};
    if (cfg.forceNightMode) return true;
    const startMins = parseTimeToMinutes(cfg.nightModeStart);
    const endMins = parseTimeToMinutes(cfg.nightModeEnd);
    if (startMins === null || endMins === null || startMins === endMins) {
      return false;
    }
    const parts = getZonedDateParts(now, timeZone);
    const nowMins = parts.hour * 60 + parts.minute;
    if (startMins > endMins) {
      return nowMins >= startMins || nowMins < endMins;
    }
    return nowMins >= startMins && nowMins < endMins;
  }

  function formatEventTime(date, timeZone) {
    const parts = getZonedDateParts(date, timeZone);
    return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
  }

  function parseCalendarEvents(events) {
    const parsed = [];
    for (const ev of events || []) {
      const startDate = new Date(ev.start);
      const startMs = startDate.getTime();
      if (Number.isNaN(startMs)) continue;

      const rawEndMs = new Date(ev.end).getTime();
      let endMs = Number.isNaN(rawEndMs) ? startMs : rawEndMs;
      // iCal all-day DTEND is exclusive (midnight of the day after)
      if (ev.isAllDay && endMs > startMs) {
        endMs -= 1;
      }
      parsed.push({ ...ev, startDate, startMs, endMs });
    }
    return parsed;
  }

  function getEventsForDay(parsedEvents, dayStartMs, dayEndMs, dayKey) {
    return parsedEvents.filter(ev => {
      if (ev.isAllDay && dayKey && ev.startDayKey && ev.endDayKey) {
        return ev.startDayKey <= dayKey && ev.endDayKey >= dayKey;
      }
      return ev.startMs <= dayEndMs && ev.endMs >= dayStartMs;
    });
  }

  function getUpcomingTodayEvents(parsedEvents, todayParts, timeZone, nowMs = Date.now()) {
    const dayKey = todayParts.year * 10000 + todayParts.month * 100 + todayParts.day;
    const { startMs, endMs } = getZonedDayBoundsMs(
      todayParts.year,
      todayParts.month,
      todayParts.day,
      timeZone
    );
    return getEventsForDay(parsedEvents, startMs, endMs, dayKey)
      .filter(ev => ev.isAllDay || ev.startMs > nowMs);
  }

  function formatAlertExpiry(expires, timeZone) {
    if (!expires) return '';
    const expDate = new Date(expires);
    if (Number.isNaN(expDate.getTime())) return '';
    const tz = isValidTimeZone(timeZone) ? timeZone : undefined;
    const cacheKey = tz || '__local__';
    let dayFormatter = weekdayFormatterCache.get(cacheKey);
    if (!dayFormatter) {
      const dayOpts = { weekday: 'short' };
      if (tz) dayOpts.timeZone = tz;
      dayFormatter = setBoundedCache(
        weekdayFormatterCache,
        cacheKey,
        new Intl.DateTimeFormat('en-US', dayOpts)
      );
    }
    const dayLabel = dayFormatter.format(expDate);
    return `Until ${dayLabel} ${formatEventTime(expDate, tz)}`;
  }

  function latLonToWorldPixel(lat, lon, zoom, tileSize = 256) {
    const scale = tileSize * Math.pow(2, zoom);
    const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
    const rad = (clampedLat * Math.PI) / 180;
    const x = ((lon + 180) / 360) * scale;
    const y = (0.5 - Math.log((1 + Math.sin(rad)) / (1 - Math.sin(rad))) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  function computeRadarTileGrid(lat, lon, width, height, zoom = 8, tileSize = 256) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || width <= 0 || height <= 0) {
      return [];
    }
    const maxTile = Math.pow(2, zoom);
    const center = latLonToWorldPixel(lat, lon, zoom, tileSize);
    const topLeftX = center.x - width / 2;
    const topLeftY = center.y - height / 2;
    const minTileX = Math.floor(topLeftX / tileSize);
    const maxTileX = Math.floor((topLeftX + width) / tileSize);
    const minTileY = Math.max(0, Math.floor(topLeftY / tileSize));
    const maxTileY = Math.min(maxTile - 1, Math.floor((topLeftY + height) / tileSize));

    const tiles = [];
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      for (let tx = minTileX; tx <= maxTileX; tx++) {
        tiles.push({
          x: ((tx % maxTile) + maxTile) % maxTile,
          y: ty,
          left: Math.round(tx * tileSize - topLeftX),
          top: Math.round(ty * tileSize - topLeftY)
        });
      }
    }
    return tiles;
  }

  /**
   * Format a photo capture timestamp (epoch ms) shifted by its recorded timezone offset
   * (in ms) into a human-readable date string, e.g. "May 10, 2014".
   */
  function formatPhotoDate(timestampMs, tzOffsetMs = 0) {
    const ts = parseFiniteNumber(timestampMs);
    if (ts === null || ts <= 0) return '';
    const offset = parseFiniteNumber(tzOffsetMs) ?? 0;
    const date = new Date(ts + offset);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    });
  }

  /**
   * Format photo metadata as "Location · Date", returning only whichever fields exist,
   * or an empty string if no metadata is available.
   */
  function formatPhotoMetadata(meta) {
    if (!meta || typeof meta !== 'object') return '';
    const location = typeof meta.location === 'string' ? meta.location.trim() : '';
    const explicitDate = typeof meta.date === 'string' ? meta.date.trim() : '';
    const date = explicitDate || formatPhotoDate(meta.timestamp, meta.tzOffsetMs);
    const parts = [];
    if (location) parts.push(location);
    if (date) parts.push(date);
    return parts.join(' · ');
  }

  /**
   * Manages a shuffled deck of album photo URLs with automatic refresh
   * at the end of each full cycle.
   */
  function createPhotoDeck({ label, fetchAlbum, onEmpty, shuffleFn = shuffleArray }) {
    let photos = [];
    let metadata = {};
    let index = 0;
    let cycleCompleted = false;
    let isRefreshing = false;

    async function refresh() {
      if (isRefreshing) return false;
      isRefreshing = true;
      try {
        const result = await fetchAlbum();
        if (!result || !result.configured || !Array.isArray(result.photos) || result.photos.length === 0) {
          if (onEmpty && (photos.length === 0 || (result && result.configured === false))) {
            onEmpty();
          }
          return false;
        }
        photos = shuffleFn(result.photos);
        metadata = result.metadata && typeof result.metadata === 'object' ? result.metadata : {};
        index = 0;
        cycleCompleted = false;
        console.log(`Loaded ${label}: ${photos.length} photos`);
        return true;
      } catch (error) {
        console.error(`${label} load error:`, error);
        return false;
      } finally {
        isRefreshing = false;
      }
    }

    async function prepareNextTurn() {
      if (!cycleCompleted) return;
      cycleCompleted = false;
      const refreshed = await refresh();
      if (!refreshed && photos.length > 1) {
        photos = shuffleFn(photos);
      }
    }

    function pullIndex() {
      const current = index;
      index += 1;
      if (index >= photos.length) {
        index = 0;
        cycleCompleted = true;
      }
      return current;
    }

    function getMetadata(url) {
      if (!url || !Object.prototype.hasOwnProperty.call(metadata, url)) return null;
      return metadata[url] || null;
    }

    return {
      get photos() { return photos; },
      get index() { return index; },
      get length() { return photos.length; },
      getMetadata,
      refresh,
      prepareNextTurn,
      pullIndex
    };
  }

  /**
   * Pick the next 1 landscape photo or 2 side-by-side portrait photos
   * from a night gallery deck, scanning ahead up to maxLookahead items.
   */
  async function selectNightGalleryBatch(deck, preloadFn, options = {}) {
    const { maxLookahead = 5, shouldContinue = () => true } = options;
    if (!shouldContinue() || deck.length === 0) return null;

    const firstUrl = deck.photos[deck.pullIndex()];
    const first = await preloadFn(firstUrl);
    if (!shouldContinue()) return null;

    const batch = [first];

    if (!first.isLandscape && deck.length > 1) {
      const limit = Math.min(maxLookahead, deck.length - 1);
      for (let offset = 0; offset < limit; offset++) {
        const candidateIdx = (deck.index + offset) % deck.length;
        try {
          const candidate = await preloadFn(deck.photos[candidateIdx]);
          if (!shouldContinue()) return null;
          if (!candidate.isLandscape) {
            if (candidateIdx !== deck.index) {
              const tmp = deck.photos[deck.index];
              deck.photos[deck.index] = deck.photos[candidateIdx];
              deck.photos[candidateIdx] = tmp;
            }
            deck.pullIndex();
            batch.push(candidate);
            break;
          }
        } catch {
          // Ignore failed preload and keep looking
        }
      }
    }

    return shouldContinue() ? batch : null;
  }

  /**
   * Rewrite the Google Photos size suffix (e.g. =s3840 -> =s256 or =s1600)
   * while leaving non-Google Photos URLs unchanged.
   */
  function resizeGooglePhotoUrl(url, size) {
    if (typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!/^https:\/\/([a-z0-9-]+\.)*googleusercontent\.com\//i.test(trimmed)) {
      return trimmed;
    }
    const base = trimmed.replace(/=[^/?#]*$/, '');
    return `${base}=s${size}`;
  }

  return {
    WMO_ICON_KEYS,
    WEATHER_SVGS,
    escapeHtml,
    shuffleArray,
    getWeatherIconKey,
    getWeatherIcon,
    getWeatherEffect,
    resolveWeatherEffect,
    resolveWeatherEffectMode,
    formatWindDirection,
    formatWindSummary,
    formatFeelsLike,
    formatUvIndex,
    getUvCategory,
    extractCurrentUvIndex,
    buildHighUvAdvisory,
    mergeWeatherAlerts,
    parseTimeToMinutes,
    isValidTimeZone,
    getZonedDateParts,
    getZonedDayBoundsMs,
    isNightModeNow,
    formatEventTime,
    parseCalendarEvents,
    getEventsForDay,
    getUpcomingTodayEvents,
    formatAlertExpiry,
    latLonToWorldPixel,
    computeRadarTileGrid,
    resizeGooglePhotoUrl,
    formatPhotoDate,
    formatPhotoMetadata,
    createPhotoDeck,
    selectNightGalleryBatch
  };
});
