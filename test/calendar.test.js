const test = require('node:test');
const assert = require('node:assert/strict');
const ical = require('node-ical');
const {
  getTwoWeekRange,
  parseEnvCalendarEntry,
  extractEventsFromICS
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
