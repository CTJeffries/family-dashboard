const { isValidTimeZone, getZonedDateParts } = require('../../shared/dashboard-utils');

/**
 * Generate an RFC 5545 iCalendar (.ics) feed containing US federal holidays
 * (including observed weekday dates), commonly celebrated US holidays,
 * major religious holidays, and astronomical solstices and equinoxes.
 */

// Jean Meeus, Astronomical Algorithms, Ch. 27, Table 27.B (years 2000-3000)
const SEASON_COEFFS = {
  spring: [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057],
  summer: [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.00030],
  autumn: [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078],
  winter: [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032]
};

const SEASON_PERIODIC_TERMS = [
  [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186],
  [182, 27.85, 445267.112], [156, 73.14, 45036.886], [136, 171.52, 22518.443],
  [77, 222.54, 65928.934], [74, 296.72, 3034.906], [70, 243.58, 9037.513],
  [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
  [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417],
  [18, 155.12, 67555.328], [17, 288.79, 4562.452], [16, 198.04, 62894.029],
  [14, 199.76, 31436.921], [12, 95.39, 14577.848], [12, 287.11, 31931.756],
  [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074]
];

/**
 * Compute the UTC Date of an equinox or solstice (accurate to ~1 minute).
 */
function getEquinoxOrSolsticeDate(year, season) {
  const c = SEASON_COEFFS[season];
  if (!c) throw new Error(`Unknown season: ${season}`);
  const Y = (year - 2000) / 1000;
  const jde0 = c[0] + c[1] * Y + c[2] * Y * Y + c[3] * Y * Y * Y + c[4] * Y * Y * Y * Y;
  const T = (jde0 - 2451545.0) / 36525;
  const W = ((35999.373 * T - 2.47) * Math.PI) / 180;
  const dLambda = 1 + 0.0334 * Math.cos(W) + 0.0007 * Math.cos(2 * W);
  let sum = 0;
  for (const [A, B, C] of SEASON_PERIODIC_TERMS) {
    sum += A * Math.cos(((B + C * T) * Math.PI) / 180);
  }
  const jde = jde0 + (0.00001 * sum) / dLambda;
  return new Date((jde - 2440587.5) * 86400000);
}

function instantToCalendarDate(instant, timeZone) {
  if (isValidTimeZone(timeZone)) {
    const parts = getZonedDateParts(instant, timeZone);
    return { year: parts.year, month: parts.month, day: parts.day };
  }
  return {
    year: instant.getUTCFullYear(),
    month: instant.getUTCMonth() + 1,
    day: instant.getUTCDate()
  };
}

const DIWALI_DATES = {
  2024: { month: 11, day: 1 },
  2025: { month: 10, day: 20 },
  2026: { month: 11, day: 8 },
  2027: { month: 10, day: 29 },
  2028: { month: 10, day: 17 },
  2029: { month: 11, day: 5 },
  2030: { month: 10, day: 26 },
  2031: { month: 11, day: 14 },
  2032: { month: 11, day: 2 },
  2033: { month: 10, day: 22 },
  2034: { month: 11, day: 10 },
  2035: { month: 10, day: 30 }
};

function createSafeCalendarFormatter(calendar, options) {
  try {
    return new Intl.DateTimeFormat(`en-u-ca-${calendar}`, { ...options, timeZone: 'UTC' });
  } catch {
    return null;
  }
}

const HEBREW_FMT = createSafeCalendarFormatter('hebrew', { month: 'long', day: 'numeric' });
const ISLAMIC_FMT = createSafeCalendarFormatter('islamic-umalqura', { month: 'numeric', day: 'numeric' });
const CHINESE_FMT = createSafeCalendarFormatter('chinese', { month: 'numeric', day: 'numeric' });

function getFormatPartsMap(formatter, date) {
  if (!formatter) return null;
  const parts = {};
  for (const part of formatter.formatToParts(date)) {
    parts[part.type] = part.value;
  }
  return parts;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateKey({ year, month, day }) {
  return `${year}${pad2(month)}${pad2(day)}`;
}

function addDays(year, month, day, deltaDays) {
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate()
  };
}

function getWeekday(year, month, day) {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun .. 6=Sat
}

function nthWeekdayOfMonth(year, month, weekday, n) {
  const firstWeekday = getWeekday(year, month, 1);
  const offset = (weekday - firstWeekday + 7) % 7;
  const day = 1 + offset + (n - 1) * 7;
  return { year, month, day };
}

function lastWeekdayOfMonth(year, month, weekday) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastWeekday = getWeekday(year, month, lastDay);
  const offset = (lastWeekday - weekday + 7) % 7;
  return { year, month, day: lastDay - offset };
}

/**
 * Western (Gregorian) Easter Sunday via the Anonymous Gregorian algorithm.
 */
function getEasterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { year, month, day };
}

function getFederalObservedDate(year, month, day) {
  const weekday = getWeekday(year, month, day);
  if (weekday === 6) return addDays(year, month, day, -1); // Saturday -> Friday
  if (weekday === 0) return addDays(year, month, day, 1);  // Sunday -> Monday
  return null;
}

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/**
 * Return holiday entries for a single calendar year.
 * Each entry has { uid, summary, date: { year, month, day } }.
 */
function getUSHolidaysForYear(year, timeZone) {
  const entries = [];

  const add = (name, date, uidSuffix = '') => {
    const suffix = uidSuffix ? `-${uidSuffix}` : '';
    entries.push({
      uid: `us-holiday-${date.year}-${slugify(name)}${suffix}@family-dashboard`,
      summary: name,
      date
    });
  };

  const addFixedFederal = (name, month, day) => {
    const actual = { year, month, day };
    add(name, actual);
    const observed = getFederalObservedDate(year, month, day);
    if (observed) {
      add(`${name} (Observed)`, observed, 'observed');
    }
  };

  // --- US Federal Holidays ---
  addFixedFederal("New Year's Day", 1, 1);
  add('MLK Jr. Day', nthWeekdayOfMonth(year, 1, 1, 3));          // 3rd Mon of Jan
  add("Presidents' Day", nthWeekdayOfMonth(year, 2, 1, 3));      // 3rd Mon of Feb
  add('Memorial Day', lastWeekdayOfMonth(year, 5, 1));           // Last Mon of May
  addFixedFederal('Juneteenth', 6, 19);
  addFixedFederal('Independence Day', 7, 4);
  add('Labor Day', nthWeekdayOfMonth(year, 9, 1, 1));            // 1st Mon of Sep
  add('Columbus Day', nthWeekdayOfMonth(year, 10, 1, 2));        // 2nd Mon of Oct
  addFixedFederal('Veterans Day', 11, 11);
  const thanksgiving = nthWeekdayOfMonth(year, 11, 4, 4);        // 4th Thu of Nov
  add('Thanksgiving Day', thanksgiving);
  addFixedFederal('Christmas Day', 12, 25);

  // --- Commonly Celebrated US Holidays ---
  const easter = getEasterSunday(year);
  const firstMondayNov = nthWeekdayOfMonth(year, 11, 1, 1);

  add("Valentine's Day", { year, month: 2, day: 14 });
  add("St. Patrick's Day", { year, month: 3, day: 17 });
  add('Good Friday', addDays(easter.year, easter.month, easter.day, -2));
  add('Easter Sunday', easter);
  add('Cinco de Mayo', { year, month: 5, day: 5 });
  add("Mother's Day", nthWeekdayOfMonth(year, 5, 0, 2));         // 2nd Sun of May
  add("Father's Day", nthWeekdayOfMonth(year, 6, 0, 3));         // 3rd Sun of Jun
  add('Halloween', { year, month: 10, day: 31 });
  add('Election Day', addDays(firstMondayNov.year, firstMondayNov.month, firstMondayNov.day, 1));
  add('Day after Thanksgiving', addDays(thanksgiving.year, thanksgiving.month, thanksgiving.day, 1));
  add('Christmas Eve', { year, month: 12, day: 24 });
  add("New Year's Eve", { year, month: 12, day: 31 });

  // --- Major Religious & Cultural Holidays ---
  // Christian (Ash Wednesday is 46 days before Easter Sunday)
  add('Ash Wednesday', addDays(easter.year, easter.month, easter.day, -46));

  // Hindu (Diwali lookup table for 2024-2035)
  const diwali = DIWALI_DATES[year];
  if (diwali) {
    add('Diwali', { year, month: diwali.month, day: diwali.day });
  }

  // Jewish, Islamic, and Lunar New Year via Node's built-in Intl calendars
  if (HEBREW_FMT || ISLAMIC_FMT || CHINESE_FMT) {
    for (let month = 1; month <= 12; month++) {
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      for (let day = 1; day <= daysInMonth; day++) {
        const dt = new Date(Date.UTC(year, month - 1, day, 12));
        const date = { year, month, day };

        const hp = getFormatPartsMap(HEBREW_FMT, dt);
        if (hp) {
          if ((hp.month === 'Tishri' || hp.month === 'Tishrei') && hp.day === '1') {
            add('Rosh Hashanah', date);
          } else if ((hp.month === 'Tishri' || hp.month === 'Tishrei') && hp.day === '10') {
            add('Yom Kippur', date);
          } else if (hp.month === 'Nisan' && hp.day === '15') {
            add('Passover', date);
          } else if (hp.month === 'Kislev' && hp.day === '25') {
            add('Hanukkah', date);
          }
        }

        const ip = getFormatPartsMap(ISLAMIC_FMT, dt);
        if (ip) {
          if (ip.month === '9' && ip.day === '1') {
            add('Ramadan begins', date);
          } else if (ip.month === '10' && ip.day === '1') {
            add('Eid al-Fitr', date);
          } else if (ip.month === '12' && ip.day === '10') {
            add('Eid al-Adha', date);
          }
        }

        const cp = getFormatPartsMap(CHINESE_FMT, dt);
        if (cp && cp.month === '1' && cp.day === '1') {
          add('Lunar New Year', date);
        }
      }
    }
  }

  // --- Astronomical Solstices & Equinoxes ---
  add('Spring Equinox', instantToCalendarDate(getEquinoxOrSolsticeDate(year, 'spring'), timeZone));
  add('Summer Solstice', instantToCalendarDate(getEquinoxOrSolsticeDate(year, 'summer'), timeZone));
  add('Autumn Equinox', instantToCalendarDate(getEquinoxOrSolsticeDate(year, 'autumn'), timeZone));
  add('Winter Solstice', instantToCalendarDate(getEquinoxOrSolsticeDate(year, 'winter'), timeZone));

  return entries;
}

/**
 * Build an RFC 5545 iCalendar string for all years in [startYear, endYear].
 */
function buildUSHolidaysICS(startYear, endYear = startYear, timeZone) {
  const fromYear = Math.min(startYear, endYear);
  const toYear = Math.max(startYear, endYear);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Family Dashboard//US Holidays//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Holidays'
  ];

  const seenUids = new Set();
  for (let year = fromYear; year <= toYear; year++) {
    for (const holiday of getUSHolidaysForYear(year, timeZone)) {
      if (seenUids.has(holiday.uid)) continue;
      seenUids.add(holiday.uid);
      const dtStart = formatDateKey(holiday.date);
      const dtEnd = formatDateKey(addDays(holiday.date.year, holiday.date.month, holiday.date.day, 1));
      lines.push(
        'BEGIN:VEVENT',
        `UID:${holiday.uid}`,
        `SUMMARY:${holiday.summary}`,
        `DTSTART;VALUE=DATE:${dtStart}`,
        `DTEND;VALUE=DATE:${dtEnd}`,
        'END:VEVENT'
      );
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

module.exports = {
  getEasterSunday,
  getEquinoxOrSolsticeDate,
  getUSHolidaysForYear,
  buildUSHolidaysICS
};
