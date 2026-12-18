const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ical = require('node-ical');
const {
  getTwoWeekRange,
  parseEnvCalendarEntry,
  getCalendarSources,
  extractEventsFromICS,
  loadCalendarEvents
} = require('../calendar');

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
    CALENDAR_10: process.env.CALENDAR_10
  };

  process.env.CALENDAR_URLS = 'Shared|https://example.com/shared.ics';
  process.env.CALENDAR_10 = 'Ten|https://example.com/10.ics';
  process.env.CALENDAR_2 = 'Two|https://example.com/2.ics';
  process.env.CALENDAR_1 = 'One|https://example.com/1.ics';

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
    if (key === 'CALENDAR_URLS' || /^CALENDAR_\d+$/.test(key)) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
  }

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
    Object.assign(process.env, savedEnv);
  }
});
