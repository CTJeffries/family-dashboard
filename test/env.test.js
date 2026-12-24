const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseEnvContent, loadEnvFile } = require('../src/main/env');

test('parseEnvContent handles comments, blank lines, CRLF, quotes, and = inside values', () => {
  const raw = [
    '# Comment line',
    '',
    'LATITUDE=40.712776',
    'LONGITUDE=" -74.005974 "',
    "CALENDAR_1='Family|https://example.com/cal.ics?foo=bar&baz=1'",
    'EMPTY_VALUE=',
    'SINGLE_QUOTE="',
    'INVALID_LINE_NO_EQUALS',
    'FADE_TRANSITIONS=true'
  ].join('\r\n');

  assert.deepEqual(parseEnvContent(raw), {
    LATITUDE: '40.712776',
    LONGITUDE: ' -74.005974 ',
    CALENDAR_1: 'Family|https://example.com/cal.ics?foo=bar&baz=1',
    SINGLE_QUOTE: '"',
    FADE_TRANSITIONS: 'true'
  });
});

test('loadEnvFile populates missing keys without overwriting existing env vars', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'family-dashboard-env-'));
  const envFile = path.join(tmpDir, '.env');
  fs.writeFileSync(envFile, 'LATITUDE=30.0\nFADE_TRANSITIONS=false\n', 'utf8');

  try {
    const targetEnv = { FADE_TRANSITIONS: 'true' };
    loadEnvFile(envFile, targetEnv);

    assert.equal(targetEnv.LATITUDE, '30.0');
    assert.equal(targetEnv.FADE_TRANSITIONS, 'true');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('loadEnvFile returns empty object when file does not exist', () => {
  const targetEnv = {};
  assert.deepEqual(loadEnvFile('/nonexistent/path/.env', targetEnv), {});
  assert.deepEqual(targetEnv, {});
});
