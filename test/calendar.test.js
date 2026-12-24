const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ical = require('node-ical');
const {
  getTwoWeekRange,
  parseEnvCalendarEntry,
  isHolidaysCalendarEnabled,
  getCalendarSources,
  extractEventsFromICS,
  loadCalendarEvents
} = require('../src/main/services/calendar');

test('getTwoWeekRange spans Monday 00:00 through next Sunday 23:59:59.999', () => {
  // Wednesday, Dec 16, 2026
  const { start, end } = getTwoWeekRange(new Date(2026, 11, 16, 14, 30));
  assert.equal(start.getDay(), 1); // Monday
  assert.equal(start.getFullYear(), 2026);
  assert.equal(start.getMonth(), 11);
  assert.equal(start.getDate(), 14);
  assert.equal(start.getHours(), 0);

  assert.equal(end.getDay(), 0); // Sunday
  assert.equal(end.getDate(), 27);
  assert.equal(end.getHours(), 23);
  assert.equal(end.getMinutes(), 59);
  assert.equal(end.getSeconds(), 59);
  assert.equal(end.getMilliseconds(), 999);

  // Sunday edge case (should start on Monday of the same week, 6 days earlier)
  const sundayRange = getTwoWeekRange(new Date(2026, 11, 20, 9, 0));
  assert.equal(sundayRange.start.getDate(), 14);
  assert.equal(sundayRange.end.getDate(), 27);

  // Timezone edge case: 2026-12-21T02:00:00Z is Monday in UTC,
  // but still Sunday Dec 20 20:00 in America/Chicago (week of Mon Dec 14 - Sun Dec 27)
  const boundaryInstant = new Date('2026-12-21T02:00:00.000Z');
  const chicagoRange = getTwoWeekRange(boundaryInstant, 'America/Chicago');
  assert.equal(chicagoRange.start.toISOString(), '2026-12-14T06:00:00.000Z');
  assert.equal(chicagoRange.end.toISOString(), '2026-12-28T05:59:59.999Z');

  const utcRange = getTwoWeekRange(boundaryInstant, 'UTC');
  assert.equal(utcRange.start.toISOString(), '2026-12-21T00:00:00.000Z');
  assert.equal(utcRange.end.toISOString(), '2027-01-03T23:59:59.999Z');
});

test('parseEnvCalendarEntry parses labeled and unlabeled URLs', () => {
  assert.deepEqual(
    parseEnvCalendarEntry('Family | https://example.com/cal.ics', 'Fallback'),
    { name: 'Family', url: 'https://example.com/cal.ics' }
  );
  assert.deepEqual(
    parseEnvCalendarEntry('https://example.com/cal.ics', 'Fallback'),
    { name: 'Fallback', url: 'https://example.com/cal.ics' }
  );
  assert.equal(parseEnvCalendarEntry('   ', 'Fallback'), null);
});

test('getCalendarSources discovers local .ics files and numbered env vars in numeric order', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'family-dashboard-cals-'));
  fs.writeFileSync(path.join(tmpDir, 'Zebra.ics'), '');
  fs.writeFileSync(path.join(tmpDir, 'Alpha.ics'), '');
  fs.writeFileSync(path.join(tmpDir, 'ignore.txt'), '');

  const prevEnv = {
    CALENDAR_URLS: process.env.CALENDAR_URLS,
    CALENDAR_1: process.env.CALENDAR_1,
    CALENDAR_2: process.env.CALENDAR_2,
    CALENDAR_10: process.env.CALENDAR_10,
    US_HOLIDAYS: process.env.US_HOLIDAYS
  };

  process.env.CALENDAR_URLS = 'Shared|https://example.com/shared.ics';
  process.env.CALENDAR_10 = 'Ten|https://example.com/10.ics';
  process.env.CALENDAR_2 = 'Two|https://example.com/2.ics';
  process.env.CALENDAR_1 = 'One|https://example.com/1.ics';
  process.env.US_HOLIDAYS = 'false';

  try {
    const sources = getCalendarSources(tmpDir);
    assert.deepEqual(
      sources.map(s => s.name),
      ['Alpha', 'Zebra', 'Shared', 'One', 'Two', 'Ten']
    );
    assert.ok(sources.every(s => /^#[0-9a-f]{6}$/i.test(s.color)));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('extractEventsFromICS expands timed and all-day events within range', () => {
  const icsText = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:timed-1',
    'SUMMARY:Dentist',
    'DTSTART:20261216T150000Z',
    'DTEND:20261216T160000Z',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:allday-1',
    'SUMMARY:Holiday',
    'DTSTART;VALUE=DATE:20261218',
    'DTEND;VALUE=DATE:20261219',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const parsed = ical.sync.parseICS(icsText);
  const { start, end } = getTwoWeekRange(new Date(2026, 11, 16));
  const events = extractEventsFromICS(parsed, { name: 'Test', color: '#4fc3f7' }, start, end);

  assert.equal(events.length, 2);
  const timed = events.find(e => e.summary === 'Dentist');
  const allDay = events.find(e => e.summary === 'Holiday');

  assert.ok(timed);
  assert.equal(timed.isAllDay, false);
  assert.equal(timed.calendarName, 'Test');

  assert.ok(allDay);
  assert.equal(allDay.isAllDay, true);
  assert.equal(allDay.color, '#4fc3f7');
  assert.equal(allDay.startDayKey, 20261218);
  assert.equal(allDay.endDayKey, 20261218);
  assert.equal('startDayKey' in timed, false);
});

test('loadCalendarEvents loads local files, sorts all-day before timed, and strips internal startMs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'family-dashboard-load-'));
  const { start } = getTwoWeekRange();
  const pad = n => String(n).padStart(2, '0');
  const dateStr = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}`;
  const nextDay = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  const nextDateStr = `${nextDay.getFullYear()}${pad(nextDay.getMonth() + 1)}${pad(nextDay.getDate())}`;

  const icsText = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:later',
    'SUMMARY:Dinner',
    `DTSTART:${dateStr}T180000Z`,
    `DTEND:${dateStr}T190000Z`,
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:earlier',
    'SUMMARY:Breakfast',
    `DTSTART:${dateStr}T080000Z`,
    `DTEND:${dateStr}T090000Z`,
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:allday',
    'SUMMARY:Day Off',
    `DTSTART;VALUE=DATE:${dateStr}`,
    `DTEND;VALUE=DATE:${nextDateStr}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  fs.writeFileSync(path.join(tmpDir, 'Local.ics'), icsText, 'utf8');

  const savedEnv = {};
  for (const key of Object.keys(process.env)) {
    if (key === 'CALENDAR_URLS' || key === 'US_HOLIDAYS' || /^CALENDAR_\d+$/.test(key)) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  }
  process.env.US_HOLIDAYS = 'false';

  try {
    const result = await loadCalendarEvents(tmpDir);
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].ok, true);
    assert.deepEqual(
      result.events.map(e => e.summary),
      ['Day Off', 'Breakfast', 'Dinner']
    );
    assert.equal('startMs' in result.events[0], false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    delete process.env.US_HOLIDAYS;
    Object.assign(process.env, savedEnv);
  }
});

test('getCalendarSources shares color and display name for duplicate calendar names', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'family-dashboard-dup-'));
  fs.writeFileSync(path.join(tmpDir, 'Family.ics'), '');

  const prevEnv = {
    CALENDAR_URLS: process.env.CALENDAR_URLS,
    CALENDAR_1: process.env.CALENDAR_1,
    CALENDAR_2: process.env.CALENDAR_2,
    US_HOLIDAYS: process.env.US_HOLIDAYS
  };

  delete process.env.CALENDAR_URLS;
  process.env.CALENDAR_1 = 'family|https://example.com/family-2.ics';
  process.env.CALENDAR_2 = 'Work|https://example.com/work.ics';
  process.env.US_HOLIDAYS = 'false';

  try {
    const sources = getCalendarSources(tmpDir);
    assert.equal(sources.length, 3);
    assert.deepEqual(sources.map(s => s.name), ['Family', 'Family', 'Work']);
    assert.equal(sources[0].color, sources[1].color);
    assert.notEqual(sources[0].color, sources[2].color);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('loadCalendarEvents merges sources with the same name into one legend entry and combines events', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'family-dashboard-merge-'));
  const { start } = getTwoWeekRange();
  const pad = n => String(n).padStart(2, '0');
  const dateStr = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}`;

  const makeIcs = (uid, summary, hour) => [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `SUMMARY:${summary}`,
    `DTSTART:${dateStr}T${pad(hour)}0000Z`,
    `DTEND:${dateStr}T${pad(hour + 1)}0000Z`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  fs.writeFileSync(path.join(tmpDir, 'Family.ics'), makeIcs('e1', 'Event A', 9), 'utf8');

  const savedEnv = {};
  for (const key of Object.keys(process.env)) {
    if (key === 'CALENDAR_URLS' || key === 'US_HOLIDAYS' || /^CALENDAR_\d+$/.test(key)) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  }
  process.env.CALENDAR_1 = 'family|https://example.com/family-2.ics';
  process.env.US_HOLIDAYS = 'false';
  const origFromURL = ical.async.fromURL;
  ical.async.fromURL = async () => ical.sync.parseICS(makeIcs('e2', 'Event B', 10));

  try {
    const result = await loadCalendarEvents(tmpDir);
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].name, 'Family');
    assert.equal(result.sources[0].ok, true);
    assert.equal(result.events.length, 2);
    assert.deepEqual(
      result.events.map(e => e.summary),
      ['Event A', 'Event B']
    );
    assert.equal(result.events[0].color, result.events[1].color);
    assert.equal(result.events[0].color, result.sources[0].color);
    assert.equal('hasUid' in result.events[0], false);
  } finally {
    ical.async.fromURL = origFromURL;
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const key of Object.keys(process.env)) {
      if (key === 'CALENDAR_URLS' || key === 'US_HOLIDAYS' || /^CALENDAR_\d+$/.test(key)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, savedEnv);
  }
});

test('loadCalendarEvents marks merged source ok=false if any source with that name fails', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'family-dashboard-merge-fail-'));
  const { start } = getTwoWeekRange();
  const pad = n => String(n).padStart(2, '0');
  const dateStr = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}`;

  const icsText = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:e1',
    'SUMMARY:Local Event',
    `DTSTART:${dateStr}T090000Z`,
    `DTEND:${dateStr}T100000Z`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  fs.writeFileSync(path.join(tmpDir, 'Family.ics'), icsText, 'utf8');

  const savedEnv = {};
  for (const key of Object.keys(process.env)) {
    if (key === 'CALENDAR_URLS' || key === 'US_HOLIDAYS' || /^CALENDAR_\d+$/.test(key)) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  }
  process.env.CALENDAR_1 = 'Family|https://example.com/broken.ics';
  process.env.US_HOLIDAYS = 'false';
  const origFromURL = ical.async.fromURL;
  ical.async.fromURL = async () => {
    throw new Error('network error');
  };

  try {
    const result = await loadCalendarEvents(tmpDir);
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].name, 'Family');
    assert.equal(result.sources[0].ok, false);
    assert.deepEqual(result.events.map(e => e.summary), ['Local Event']);
  } finally {
    ical.async.fromURL = origFromURL;
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const key of Object.keys(process.env)) {
      if (key === 'CALENDAR_URLS' || key === 'US_HOLIDAYS' || /^CALENDAR_\d+$/.test(key)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, savedEnv);
  }
});

test('loadCalendarEvents deduplicates identical UID events across merged same-name sources', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'family-dashboard-dedup-'));
  const { start } = getTwoWeekRange();
  const pad = n => String(n).padStart(2, '0');
  const dateStr = `${start.getFullYear()}${pad(start.getMonth() + 1)}${pad(start.getDate())}`;

  const sharedIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:same-uid-1',
    'SUMMARY:Soccer Practice',
    `DTSTART:${dateStr}T150000Z`,
    `DTEND:${dateStr}T160000Z`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  fs.writeFileSync(path.join(tmpDir, 'Family.ics'), sharedIcs, 'utf8');

  const savedEnv = {};
  for (const key of Object.keys(process.env)) {
    if (key === 'CALENDAR_URLS' || key === 'US_HOLIDAYS' || /^CALENDAR_\d+$/.test(key)) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  }
  process.env.CALENDAR_1 = 'Family|https://example.com/family.ics';
  process.env.US_HOLIDAYS = 'false';
  const origFromURL = ical.async.fromURL;
  ical.async.fromURL = async () => ical.sync.parseICS(sharedIcs);

  try {
    const result = await loadCalendarEvents(tmpDir);
    assert.equal(result.sources.length, 1);
    assert.equal(result.events.length, 1);
    assert.equal(result.events[0].summary, 'Soccer Practice');
  } finally {
    ical.async.fromURL = origFromURL;
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const key of Object.keys(process.env)) {
      if (key === 'CALENDAR_URLS' || key === 'US_HOLIDAYS' || /^CALENDAR_\d+$/.test(key)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, savedEnv);
  }
});

test('isHolidaysCalendarEnabled defaults to true and parses booleans case-insensitively', () => {
  assert.equal(isHolidaysCalendarEnabled(undefined), true);
  assert.equal(isHolidaysCalendarEnabled(''), true);
  assert.equal(isHolidaysCalendarEnabled('   '), true);
  assert.equal(isHolidaysCalendarEnabled('true'), true);
  assert.equal(isHolidaysCalendarEnabled(' TRUE '), true);
  assert.equal(isHolidaysCalendarEnabled('false'), false);
  assert.equal(isHolidaysCalendarEnabled(' FALSE '), false);
  assert.equal(isHolidaysCalendarEnabled('invalid'), true);
});

test('getCalendarSources includes Holidays by default and omits it when US_HOLIDAYS=false', () => {
  const prevHolidays = process.env.US_HOLIDAYS;
  const prevUrls = process.env.CALENDAR_URLS;
  delete process.env.US_HOLIDAYS;
  delete process.env.CALENDAR_URLS;

  try {
    const defaultSources = getCalendarSources(null);
    const holidays = defaultSources.find(s => s.name === 'Holidays');
    assert.ok(holidays);
    assert.equal(holidays.type, 'builtin');
    assert.ok(/^#[0-9a-f]{6}$/i.test(holidays.color));

    process.env.US_HOLIDAYS = 'false';
    const disabledSources = getCalendarSources(null);
    assert.equal(disabledSources.find(s => s.name === 'Holidays'), undefined);
  } finally {
    if (prevHolidays === undefined) delete process.env.US_HOLIDAYS;
    else process.env.US_HOLIDAYS = prevHolidays;
    if (prevUrls === undefined) delete process.env.CALENDAR_URLS;
    else process.env.CALENDAR_URLS = prevUrls;
  }
});

test('loadCalendarEvents loads built-in Holidays calendar when US_HOLIDAYS is unset', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'family-dashboard-holidays-'));
  const savedEnv = {};
  for (const key of Object.keys(process.env)) {
    if (key === 'CALENDAR_URLS' || key === 'US_HOLIDAYS' || /^CALENDAR_\d+$/.test(key)) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  }

  try {
    const result = await loadCalendarEvents(tmpDir);
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].name, 'Holidays');
    assert.equal(result.sources[0].ok, true);
    assert.ok(result.events.every(e => e.calendarName === 'Holidays' && e.isAllDay));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const key of Object.keys(process.env)) {
      if (key === 'CALENDAR_URLS' || key === 'US_HOLIDAYS' || /^CALENDAR_\d+$/.test(key)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, savedEnv);
  }
});
