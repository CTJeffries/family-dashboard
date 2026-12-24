const test = require('node:test');
const assert = require('node:assert/strict');
const ical = require('node-ical');
const {
  getEasterSunday,
  getUSHolidaysForYear,
  buildUSHolidaysICS
} = require('../src/main/services/holidays');
const { getTwoWeekRange, extractEventsFromICS } = require('../src/main/services/calendar');

test('getEasterSunday computes known Western Easter dates', () => {
  assert.deepEqual(getEasterSunday(2024), { year: 2024, month: 3, day: 31 });
  assert.deepEqual(getEasterSunday(2025), { year: 2025, month: 4, day: 20 });
  assert.deepEqual(getEasterSunday(2026), { year: 2026, month: 4, day: 5 });
  assert.deepEqual(getEasterSunday(2027), { year: 2027, month: 3, day: 28 });
});

test('getUSHolidaysForYear includes federal and commonly celebrated holidays for 2026', () => {
  const byName = new Map(
    getUSHolidaysForYear(2026).map(h => [h.summary, `${h.date.year}-${h.date.month}-${h.date.day}`])
  );

  // Federal holidays
  assert.equal(byName.get("New Year's Day"), '2026-1-1');
  assert.equal(byName.get('MLK Jr. Day'), '2026-1-19');
  assert.equal(byName.get("Presidents' Day"), '2026-2-16');
  assert.equal(byName.get('Memorial Day'), '2026-5-25');
  assert.equal(byName.get('Juneteenth'), '2026-6-19');
  assert.equal(byName.get('Independence Day'), '2026-7-4');
  assert.equal(byName.get('Independence Day (Observed)'), '2026-7-3'); // Sat Jul 4 -> Fri Jul 3
  assert.equal(byName.get('Labor Day'), '2026-9-7');
  assert.equal(byName.get('Columbus Day'), '2026-10-12');
  assert.equal(byName.get('Veterans Day'), '2026-11-11');
  assert.equal(byName.get('Thanksgiving Day'), '2026-11-26');
  assert.equal(byName.get('Christmas Day'), '2026-12-25');

  // Commonly celebrated holidays
  assert.equal(byName.get("Valentine's Day"), '2026-2-14');
  assert.equal(byName.get("St. Patrick's Day"), '2026-3-17');
  assert.equal(byName.get('Good Friday'), '2026-4-3');
  assert.equal(byName.get('Easter Sunday'), '2026-4-5');
  assert.equal(byName.get('Cinco de Mayo'), '2026-5-5');
  assert.equal(byName.get("Mother's Day"), '2026-5-10');
  assert.equal(byName.get("Father's Day"), '2026-6-21');
  assert.equal(byName.get('Halloween'), '2026-10-31');
  assert.equal(byName.get('Election Day'), '2026-11-3');
  assert.equal(byName.get('Day after Thanksgiving'), '2026-11-27');
  assert.equal(byName.get('Christmas Eve'), '2026-12-24');
  assert.equal(byName.get("New Year's Eve"), '2026-12-31');

  // Major religious & cultural holidays
  assert.equal(byName.get('Ash Wednesday'), '2026-2-18');
  assert.equal(byName.get('Lunar New Year'), '2026-2-17');
  assert.equal(byName.get('Ramadan begins'), '2026-2-18');
  assert.equal(byName.get('Eid al-Fitr'), '2026-3-20');
  assert.equal(byName.get('Passover'), '2026-4-2');
  assert.equal(byName.get('Eid al-Adha'), '2026-5-27');
  assert.equal(byName.get('Rosh Hashanah'), '2026-9-12');
  assert.equal(byName.get('Yom Kippur'), '2026-9-21');
  assert.equal(byName.get('Diwali'), '2026-11-8');
  assert.equal(byName.get('Hanukkah'), '2026-12-5');

  // Astronomical solstices & equinoxes (UTC default)
  assert.equal(byName.get('Spring Equinox'), '2026-3-20');
  assert.equal(byName.get('Summer Solstice'), '2026-6-21');
  assert.equal(byName.get('Autumn Equinox'), '2026-9-23');
  assert.equal(byName.get('Winter Solstice'), '2026-12-21');
});

test('getUSHolidaysForYear localizes solstice/equinox dates to target timezone', () => {
  // 2026 Autumn Equinox is 2026-09-23T00:06Z -> Sep 22 in America/Chicago
  const chicago = new Map(
    getUSHolidaysForYear(2026, 'America/Chicago').map(h => [h.summary, `${h.date.year}-${h.date.month}-${h.date.day}`])
  );
  assert.equal(chicago.get('Autumn Equinox'), '2026-9-22');
  assert.equal(chicago.get('Winter Solstice'), '2026-12-21');
});

test('getUSHolidaysForYear handles cross-year observed New Year Day on Friday Dec 31', () => {
  const byName = new Map(
    getUSHolidaysForYear(2028).map(h => [h.summary, `${h.date.year}-${h.date.month}-${h.date.day}`])
  );
  // Jan 1, 2028 is a Saturday -> observed Friday Dec 31, 2027
  assert.equal(byName.get("New Year's Day"), '2028-1-1');
  assert.equal(byName.get("New Year's Day (Observed)"), '2027-12-31');
});

test('buildUSHolidaysICS produces valid ICS parseable by node-ical across year boundaries', () => {
  const icsText = buildUSHolidaysICS(2026, 2027);
  const parsed = ical.sync.parseICS(icsText);
  const { start, end } = getTwoWeekRange(new Date(2026, 11, 22, 12, 0));
  const events = extractEventsFromICS(parsed, { name: 'Holidays', color: '#4fc3f7' }, start, end);

  assert.deepEqual(
    events.map(e => e.summary).sort(),
    ['Christmas Day', 'Christmas Eve', "New Year's Day", "New Year's Eve", 'Winter Solstice']
  );
  assert.ok(events.every(e => e.isAllDay && e.calendarName === 'Holidays'));
});
