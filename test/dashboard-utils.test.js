const test = require('node:test');
const assert = require('node:assert/strict');
const {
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
} = require('../src/shared/dashboard-utils');

test('escapeHtml escapes HTML special characters safely', () => {
  assert.equal(
    escapeHtml(`<div class="x">&'test'</div>`),
    '&lt;div class=&quot;x&quot;&gt;&amp;&#39;test&#39;&lt;/div&gt;'
  );
  assert.equal(escapeHtml(123), '123');
});

test('shuffleArray returns a new array containing the same items without mutating input', () => {
  const original = [1, 2, 3, 4];
  const shuffled = shuffleArray(original, () => 0);
  assert.deepEqual(original, [1, 2, 3, 4]);
  assert.notStrictEqual(shuffled, original);
  assert.deepEqual([...shuffled].sort(), [1, 2, 3, 4]);
});

test('getWeatherIcon maps day, night clear, WMO codes, and unknown fallback to inline SVGs', () => {
  assert.equal(getWeatherIconKey(0, true), 'clear-day');
  assert.equal(getWeatherIconKey(0, false), 'clear-night');
  assert.equal(getWeatherIconKey(1, false), 'clear-night');
  assert.equal(getWeatherIconKey(45, true), 'fog');
  assert.equal(getWeatherIconKey(61, false), 'rain');
  assert.equal(getWeatherIconKey(71, true), 'snow');
  assert.equal(getWeatherIconKey(95, true), 'thunderstorm');
  assert.equal(getWeatherIconKey(999, true), 'cloudy');

  const sunSvg = getWeatherIcon(0, true);
  assert.match(sunSvg, /^<svg class="weather-svg" data-icon="clear-day" viewBox="0 0 64 64"/);
  assert.match(sunSvg, /<\/svg>$/);

  const moonSvg = getWeatherIcon(0, false);
  assert.match(moonSvg, /data-icon="clear-night"/);

  for (const key of Object.values(WMO_ICON_KEYS)) {
    assert.ok(WEATHER_SVGS[key], `Missing SVG for weather key: ${key}`);
  }
});

test('getWeatherEffect and resolveWeatherEffect map rain, snow, fog, overrides, and toggle', () => {
  assert.equal(getWeatherEffect(0), 'none');
  assert.equal(getWeatherEffect(3), 'none');
  assert.equal(getWeatherEffect(45), 'fog');
  assert.equal(getWeatherEffect(48), 'fog');
  assert.equal(getWeatherEffect(51), 'rain');
  assert.equal(getWeatherEffect(63), 'rain');
  assert.equal(getWeatherEffect(95), 'rain');
  assert.equal(getWeatherEffect(71), 'snow');
  assert.equal(getWeatherEffect(86), 'snow');

  assert.equal(resolveWeatherEffect(61, { weatherEffects: true }), 'rain');
  assert.equal(resolveWeatherEffect(61, { weatherEffects: false }), 'none');
  assert.equal(resolveWeatherEffect(0, { weatherEffects: false, forceWeatherEffect: 'SNOW' }), 'snow');
  assert.equal(resolveWeatherEffect(71, { weatherEffects: true, forceWeatherEffect: 'invalid' }), 'snow');
});

test('resolveWeatherEffectMode resolves normal, pi, light, and legacy lightweight fallback', () => {
  assert.equal(resolveWeatherEffectMode({}), 'normal');
  assert.equal(resolveWeatherEffectMode({ weatherEffectsMode: 'normal' }), 'normal');
  assert.equal(resolveWeatherEffectMode({ weatherEffectsMode: 'pi' }), 'pi');
  assert.equal(resolveWeatherEffectMode({ weatherEffectsMode: ' PI ' }), 'pi');
  assert.equal(resolveWeatherEffectMode({ weatherEffectsMode: 'light' }), 'light');
  assert.equal(resolveWeatherEffectMode({ weatherEffectsMode: 'lightweight' }), 'light');
  assert.equal(resolveWeatherEffectMode({ weatherEffectsLightweight: true }), 'light');
  assert.equal(resolveWeatherEffectMode({ weatherEffectsMode: 'pi', weatherEffectsLightweight: true }), 'pi');
  assert.equal(resolveWeatherEffectMode({ weatherEffectsMode: 'invalid', weatherEffectsLightweight: true }), 'light');
  assert.equal(resolveWeatherEffectMode({ weatherEffectsMode: 'invalid' }), 'normal');
});

test('formatWindDirection and formatWindSummary format compass directions and mph speeds', () => {
  assert.equal(formatWindDirection(0), 'N');
  assert.equal(formatWindDirection(45), 'NE');
  assert.equal(formatWindDirection(90), 'E');
  assert.equal(formatWindDirection(180), 'S');
  assert.equal(formatWindDirection(270), 'W');
  assert.equal(formatWindDirection(350), 'N');
  assert.equal(formatWindDirection(-45), 'NW');
  assert.equal(formatWindDirection(null), '');

  assert.equal(formatWindSummary(12.4, 315), '12 mph NW');
  assert.equal(formatWindSummary(8.6, null), '9 mph');
  assert.equal(formatWindSummary(0.2, 180), '0 mph');
  assert.equal(formatWindSummary(-5, 90), '');
  assert.equal(formatWindSummary('   ', 90), '');
  assert.equal(formatWindSummary(undefined, 90), '');
});

test('formatFeelsLike formats apparent temperature rounded to nearest degree and ignores invalid values', () => {
  assert.equal(formatFeelsLike(68.4), 'Feels 68°');
  assert.equal(formatFeelsLike(95.6), 'Feels 96°');
  assert.equal(formatFeelsLike(-4.7), 'Feels -5°');
  assert.equal(formatFeelsLike(-0.2), 'Feels 0°');
  assert.equal(formatFeelsLike('72.2'), 'Feels 72°');
  assert.equal(formatFeelsLike(null), '');
  assert.equal(formatFeelsLike(undefined), '');
  assert.equal(formatFeelsLike('   '), '');
  assert.equal(formatFeelsLike(NaN), '');
  assert.equal(formatFeelsLike(Infinity), '');
});

test('UV index helpers extract current UV, trigger advisory strictly above 8, and merge with NWS alerts', () => {
  assert.equal(formatUvIndex(0), '0');
  assert.equal(formatUvIndex(6.04), '6');
  assert.equal(formatUvIndex(8.34), '8.3');
  assert.equal(formatUvIndex(-1), '');
  assert.equal(formatUvIndex(null), '');
  assert.equal(formatUvIndex('  '), '');
  assert.equal(getUvCategory(null), '');
  assert.equal(getUvCategory('  '), '');
  assert.equal(getUvCategory(1), 'Low');
  assert.equal(getUvCategory(4), 'Moderate');
  assert.equal(getUvCategory(7), 'High');
  assert.equal(getUvCategory(9.2), 'Very High');
  assert.equal(getUvCategory(11.5), 'Extreme');

  const weatherData = {
    current: { time: '2026-07-15T13:15' },
    hourly: {
      time: [
        '2026-07-15T12:00',
        '2026-07-15T13:00',
        '2026-07-15T14:00',
        '2026-07-15T15:00'
      ],
      uv_index: [8.4, 9.2, 8.6, 7.1]
    }
  };

  assert.equal(extractCurrentUvIndex(weatherData), 9.2);
  assert.equal(extractCurrentUvIndex({ current: { uv_index: 5.5 } }), 5.5);
  assert.equal(
    extractCurrentUvIndex({
      current: { time: '2026-07-15T13:00' },
      hourly: { time: ['2026-07-15T13:00'], uv_index: [null] }
    }),
    null
  );
  assert.equal(extractCurrentUvIndex({}), null);

  assert.equal(buildHighUvAdvisory(8, weatherData), null);
  assert.equal(buildHighUvAdvisory(7.9, weatherData), null);

  const advisory = buildHighUvAdvisory(9.2, weatherData);
  assert.equal(advisory.event, 'High UV Advisory');
  assert.equal(advisory.severity, 'Moderate');
  assert.equal(advisory.metaText, 'UV 9.2 · Until 15:00');

  // Null hourly slots should not be coerced to 0 and falsely end the advisory early
  const gappyHourly = {
    current: { time: '2026-07-15T13:00' },
    hourly: {
      time: ['2026-07-15T13:00', '2026-07-15T14:00', '2026-07-15T15:00'],
      uv_index: [9.2, null, 7.0]
    }
  };
  assert.equal(buildHighUvAdvisory(9.2, gappyHourly).metaText, 'UV 9.2 · Until 15:00');

  const noHourlyAdvisory = buildHighUvAdvisory(11.3, null);
  assert.equal(noHourlyAdvisory.metaText, 'UV 11.3 · Extreme');

  const merged = mergeWeatherAlerts(
    [
      null,
      { event: '' },
      { event: 'Frost Advisory', severity: 'Minor' },
      { event: 'Severe Thunderstorm Warning', severity: 'Severe' }
    ],
    advisory
  );
  assert.deepEqual(
    merged.map(a => a.event),
    ['Severe Thunderstorm Warning', 'High UV Advisory', 'Frost Advisory']
  );

  // Avoid duplicate High UV Advisory if already present
  const deduped = mergeWeatherAlerts([{ event: 'high uv advisory', severity: 'Moderate' }], advisory);
  assert.equal(deduped.length, 1);
});

test('parseTimeToMinutes parses valid 24h times and rejects invalid input', () => {
  assert.equal(parseTimeToMinutes('00:00'), 0);
  assert.equal(parseTimeToMinutes('7:05'), 425);
  assert.equal(parseTimeToMinutes('21:30'), 1290);
  assert.equal(parseTimeToMinutes('21::00'), 1260);
  assert.equal(parseTimeToMinutes('24:00'), null);
  assert.equal(parseTimeToMinutes('12:60'), null);
  assert.equal(parseTimeToMinutes('abc'), null);
  assert.equal(parseTimeToMinutes(''), null);
});

test('isNightModeNow handles forceNightMode, overnight wrap, same-day range, and invalid configs', () => {
  assert.equal(isNightModeNow({ forceNightMode: true }, new Date(2026, 11, 18, 12, 0)), true);

  const overnight = { nightModeStart: '21:00', nightModeEnd: '07:00' };
  assert.equal(isNightModeNow(overnight, new Date(2026, 11, 18, 21, 0)), true);
  assert.equal(isNightModeNow(overnight, new Date(2026, 11, 18, 0, 30)), true);
  assert.equal(isNightModeNow(overnight, new Date(2026, 11, 18, 6, 59)), true);
  assert.equal(isNightModeNow(overnight, new Date(2026, 11, 18, 7, 0)), false);
  assert.equal(isNightModeNow(overnight, new Date(2026, 11, 18, 14, 0)), false);

  const sameDay = { nightModeStart: '01:00', nightModeEnd: '05:00' };
  assert.equal(isNightModeNow(sameDay, new Date(2026, 11, 18, 2, 0)), true);
  assert.equal(isNightModeNow(sameDay, new Date(2026, 11, 18, 6, 0)), false);

  assert.equal(isNightModeNow({ nightModeStart: '21:00', nightModeEnd: '21:00' }, new Date(2026, 11, 18, 21, 0)), false);
  assert.equal(isNightModeNow({}, new Date(2026, 11, 18, 23, 0)), false);
});

test('formatEventTime formats local hours and minutes with leading zeros', () => {
  assert.equal(formatEventTime(new Date(2026, 11, 18, 8, 5)), '08:05');
  assert.equal(formatEventTime(new Date(2026, 11, 18, 19, 45)), '19:45');
});

test('parseCalendarEvents and getEventsForDay respect exclusive all-day DTEND and skip invalid dates', () => {
  const day1Start = new Date(2026, 11, 18, 0, 0, 0, 0).getTime();
  const day1End = new Date(2026, 11, 18, 23, 59, 59, 999).getTime();
  const day2Start = new Date(2026, 11, 19, 0, 0, 0, 0).getTime();
  const day2End = new Date(2026, 11, 19, 23, 59, 59, 999).getTime();

  const parsed = parseCalendarEvents([
    {
      summary: 'All Day Friday',
      start: new Date(2026, 11, 18, 0, 0, 0, 0).toISOString(),
      end: new Date(2026, 11, 19, 0, 0, 0, 0).toISOString(),
      isAllDay: true
    },
    {
      summary: 'Friday Meeting',
      start: new Date(2026, 11, 18, 14, 0, 0, 0).toISOString(),
      end: new Date(2026, 11, 18, 15, 0, 0, 0).toISOString(),
      isAllDay: false
    },
    {
      summary: 'Bad Date Event',
      start: 'not-a-date',
      end: 'not-a-date',
      isAllDay: false
    }
  ]);

  assert.equal(parsed.length, 2);
  assert.deepEqual(
    getEventsForDay(parsed, day1Start, day1End).map(e => e.summary),
    ['All Day Friday', 'Friday Meeting']
  );
  assert.deepEqual(getEventsForDay(parsed, day2Start, day2End), []);
});

test('createPhotoDeck cycles, refreshes after full cycle, and preserves cached photos on transient empty refresh', async () => {
  let fetchCalls = 0;
  let emptyCalls = 0;
  const responses = [
    { configured: true, photos: ['a', 'b'] },
    { configured: true, photos: [] }, // transient empty response
    { configured: true, photos: ['c', 'd'] }
  ];

  const deck = createPhotoDeck({
    label: 'Test Album',
    fetchAlbum: async () => responses[fetchCalls++],
    onEmpty: () => { emptyCalls++; },
    shuffleFn: items => items.slice()
  });

  assert.equal(await deck.refresh(), true);
  assert.equal(deck.length, 2);
  assert.equal(deck.photos[deck.pullIndex()], 'a');
  assert.equal(deck.photos[deck.pullIndex()], 'b'); // completes cycle

  // Transient empty response should not trigger onEmpty when photos are already cached
  await deck.prepareNextTurn();
  assert.equal(fetchCalls, 2);
  assert.equal(emptyCalls, 0);
  assert.deepEqual(deck.photos, ['a', 'b']);

  // Complete another cycle and verify fresh photos replace the deck
  deck.pullIndex();
  deck.pullIndex();
  await deck.prepareNextTurn();
  assert.equal(fetchCalls, 3);
  assert.deepEqual(deck.photos, ['c', 'd']);
});

test('selectNightGalleryBatch returns 1 landscape or pairs 2 portraits with lookahead swap', async () => {
  const orientation = {
    p1: false,
    l1: true,
    broken: null,
    p2: false
  };

  const deck = createPhotoDeck({
    label: 'Night',
    fetchAlbum: async () => ({ configured: true, photos: ['p1', 'l1', 'broken', 'p2'] }),
    shuffleFn: items => items.slice()
  });
  await deck.refresh();

  const preload = async (url) => {
    if (orientation[url] === null) throw new Error('broken image');
    return { url, isLandscape: orientation[url] };
  };

  // First pull is p1 (portrait); lookahead skips l1 (landscape) and broken, pairs with p2
  const firstBatch = await selectNightGalleryBatch(deck, preload);
  assert.deepEqual(firstBatch.map(p => p.url), ['p1', 'p2']);

  // Next pull should now encounter the swapped photo (broken fails -> throws, or landscape l1)
  // After swapping index 1 ('l1') with index 3 ('p2'), index 2 is 'broken' and index 3 is 'l1'
  await assert.rejects(() => selectNightGalleryBatch(deck, preload), /broken image/);
  const nextBatch = await selectNightGalleryBatch(deck, preload);
  assert.deepEqual(nextBatch.map(p => p.url), ['l1']);
});

test('selectNightGalleryBatch aborts cleanly if shouldContinue returns false mid-preload', async () => {
  const deck = createPhotoDeck({
    label: 'Night',
    fetchAlbum: async () => ({ configured: true, photos: ['p1', 'p2'] }),
    shuffleFn: items => items.slice()
  });
  await deck.refresh();

  let active = true;
  const batch = await selectNightGalleryBatch(
    deck,
    async (url) => {
      active = false; // night mode turns off while image loads
      return { url, isLandscape: false };
    },
    { shouldContinue: () => active }
  );

  assert.equal(batch, null);
});

test('timezone helpers validate zones, extract zoned parts, and compute day bounds', () => {
  assert.equal(isValidTimeZone('America/Chicago'), true);
  assert.equal(isValidTimeZone('Invalid/Zone'), false);
  assert.equal(isValidTimeZone(''), false);

  // 2026-12-19T05:30:00Z is 2026-12-18 23:30 in America/Chicago (UTC-6)
  // and 2026-12-19 00:30 in America/New_York (UTC-5)
  const instant = new Date('2026-12-19T05:30:00.000Z');
  assert.deepEqual(getZonedDateParts(instant, 'America/Chicago'), {
    year: 2026,
    month: 12,
    day: 18,
    hour: 23,
    minute: 30,
    second: 0
  });
  assert.equal(formatEventTime(instant, 'America/Chicago'), '23:30');
  assert.equal(formatEventTime(instant, 'America/New_York'), '00:30');

  const cfg = { nightModeStart: '22:00', nightModeEnd: '06:00' };
  // 2026-12-19T03:30:00Z is 21:30 CST (not night) and 22:30 EST (night)
  const evening = new Date('2026-12-19T03:30:00.000Z');
  assert.equal(isNightModeNow(cfg, evening, 'America/Chicago'), false);
  assert.equal(isNightModeNow(cfg, evening, 'America/New_York'), true);

  // 2026-12-19 in America/Chicago (CST, UTC-6): 06:00Z to next day 05:59:59.999Z
  const bounds = getZonedDayBoundsMs(2026, 12, 19, 'America/Chicago');
  assert.equal(new Date(bounds.startMs).toISOString(), '2026-12-19T06:00:00.000Z');
  assert.equal(new Date(bounds.endMs).toISOString(), '2026-12-20T05:59:59.999Z');

  // Invalid timezone gracefully falls back to local date without throwing
  const fallback = getZonedDateParts(instant, 'Not/A_Zone');
  assert.equal(fallback.hour, instant.getHours());
});

test('getEventsForDay respects all-day dayKey across timezones and getUpcomingTodayEvents filters past timed events', () => {
  const events = parseCalendarEvents([
    {
      summary: 'Holiday',
      // Simulates an all-day event serialized in UTC midnight while viewing in America/Chicago
      start: '2026-12-19T00:00:00.000Z',
      end: '2026-12-20T00:00:00.000Z',
      isAllDay: true,
      startDayKey: 20261219,
      endDayKey: 20261219
    },
    {
      summary: 'Past Meeting',
      start: '2026-12-19T15:00:00.000Z', // 09:00 CST
      end: '2026-12-19T16:00:00.000Z',
      isAllDay: false
    },
    {
      summary: 'Future Dinner',
      start: '2026-12-20T00:00:00.000Z', // 18:00 CST on Dec 19
      end: '2026-12-20T01:00:00.000Z',
      isAllDay: false
    }
  ]);

  const dec18 = getZonedDayBoundsMs(2026, 12, 18, 'America/Chicago');
  const dec19 = getZonedDayBoundsMs(2026, 12, 19, 'America/Chicago');

  assert.deepEqual(getEventsForDay(events, dec18.startMs, dec18.endMs, 20261218), []);
  assert.deepEqual(
    getEventsForDay(events, dec19.startMs, dec19.endMs, 20261219).map(e => e.summary),
    ['Holiday', 'Past Meeting', 'Future Dinner']
  );

  // At 12:00 CST (18:00Z), Past Meeting has started, Holiday & Future Dinner remain
  const noonCstMs = Date.parse('2026-12-19T18:00:00.000Z');
  const upcoming = getUpcomingTodayEvents(
    events,
    { year: 2026, month: 12, day: 19 },
    'America/Chicago',
    noonCstMs
  );
  assert.deepEqual(upcoming.map(e => e.summary), ['Holiday', 'Future Dinner']);
});

test('formatAlertExpiry formats valid expiration in target timezone and handles invalid input', () => {
  // 2026-12-20T03:00:00Z is Sat 21:00 in America/Chicago (UTC-6)
  assert.equal(formatAlertExpiry('2026-12-20T03:00:00Z', 'America/Chicago'), 'Until Sat 21:00');
  assert.equal(formatAlertExpiry('2026-12-20T03:00:00Z', 'UTC'), 'Until Sun 03:00');
  assert.equal(formatAlertExpiry('', 'America/Chicago'), '');
  assert.equal(formatAlertExpiry('not-a-date', 'America/Chicago'), '');
});

test('latLonToWorldPixel and computeRadarTileGrid compute centered tiles with antimeridian wrap', () => {
  const equatorPrime = latLonToWorldPixel(0, 0, 1, 256);
  assert.equal(Math.round(equatorPrime.x), 256);
  assert.equal(Math.round(equatorPrime.y), 256);

  const tiles = computeRadarTileGrid(41.6611, -91.5302, 540, 600, 8, 256);
  assert.ok(tiles.length >= 9);
  assert.ok(tiles.every(t => t.x >= 0 && t.x < 256 && t.y >= 0 && t.y < 256));

  // Antimeridian wrap at lon 179.9 should wrap tile x cleanly into [0, 2^zoom)
  const wrapped = computeRadarTileGrid(0, 179.9, 512, 256, 4, 256);
  assert.ok(wrapped.some(t => t.x === 0));
  assert.ok(wrapped.some(t => t.x === 15));

  assert.deepEqual(computeRadarTileGrid(NaN, -91, 540, 600), []);
  assert.deepEqual(computeRadarTileGrid(41, -91, 0, 600), []);
});

test('resizeGooglePhotoUrl rewrites googleusercontent size suffixes and preserves other URLs', () => {
  assert.equal(
    resizeGooglePhotoUrl('https://lh3.googleusercontent.com/pw/ABC123=s3840', 256),
    'https://lh3.googleusercontent.com/pw/ABC123=s256'
  );
  assert.equal(
    resizeGooglePhotoUrl('https://lh3.googleusercontent.com/pw/ABC123', 1600),
    'https://lh3.googleusercontent.com/pw/ABC123=s1600'
  );
  assert.equal(resizeGooglePhotoUrl('placeholder-background.jpg', 256), 'placeholder-background.jpg');
  assert.equal(resizeGooglePhotoUrl('', 256), '');
  assert.equal(resizeGooglePhotoUrl(null, 256), '');
});

test('formatPhotoDate and formatPhotoMetadata format location and local capture date cleanly', () => {
  // 2014-05-11T01:30:00Z with UTC-5 (-18000000ms) is May 10, 2014 local time
  const ts = Date.parse('2014-05-11T01:30:00.000Z');
  assert.equal(formatPhotoDate(ts, -18000000), 'May 10, 2014');
  assert.equal(formatPhotoDate(ts, 0), 'May 11, 2014');
  assert.equal(formatPhotoDate(null, 0), '');
  assert.equal(formatPhotoDate(0, 0), '');

  assert.equal(formatPhotoMetadata({ location: 'Yosemite', timestamp: ts, tzOffsetMs: -18000000 }), 'Yosemite · May 10, 2014');
  assert.equal(formatPhotoMetadata({ timestamp: ts, tzOffsetMs: -18000000 }), 'May 10, 2014');
  assert.equal(formatPhotoMetadata({ location: '  Chicago, IL  ' }), 'Chicago, IL');
  assert.equal(formatPhotoMetadata({ location: 'Paris', date: 'Jul 14, 2022' }), 'Paris · Jul 14, 2022');
  assert.equal(formatPhotoMetadata({}), '');
  assert.equal(formatPhotoMetadata(null), '');
});

test('createPhotoDeck stores and returns per-photo metadata', async () => {
  const deck = createPhotoDeck({
    label: 'Meta Album',
    fetchAlbum: async () => ({
      configured: true,
      photos: ['u1', 'u2'],
      metadata: { u1: { timestamp: 1399762496000, tzOffsetMs: -18000000 } }
    }),
    shuffleFn: items => items.slice()
  });

  await deck.refresh();
  assert.deepEqual(deck.getMetadata('u1'), { timestamp: 1399762496000, tzOffsetMs: -18000000 });
  assert.equal(deck.getMetadata('u2'), null);
  assert.equal(deck.getMetadata('placeholder-background.jpg'), null);
});
