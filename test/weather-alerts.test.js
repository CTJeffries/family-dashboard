const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeWeatherAlerts,
  hasSevereWeatherAlert,
  fetchWeatherAlerts
} = require('../src/main/services/weather-alerts');

test('normalizeWeatherAlerts deduplicates by event and sorts by severity', () => {
  const payload = {
    features: [
      {
        properties: {
          id: '1',
          event: 'Wind Advisory',
          headline: 'Wind Advisory until 6 PM',
          severity: 'Minor',
          urgency: 'Expected',
          expires: '2026-12-20T00:00:00Z'
        }
      },
      {
        properties: {
          id: '2',
          event: 'Winter Storm Warning',
          headline: 'Winter Storm Warning',
          severity: 'Severe',
          urgency: 'Immediate',
          expires: '2026-12-20T12:00:00Z'
        }
      },
      {
        properties: {
          id: '3',
          event: 'wind advisory',
          headline: 'Upgraded Wind Advisory',
          severity: 'Moderate',
          urgency: 'Expected',
          expires: '2026-12-20T02:00:00Z'
        }
      },
      { properties: null },
      {}
    ]
  };

  const alerts = normalizeWeatherAlerts(payload, Date.parse('2026-12-19T12:00:00Z'));
  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].event, 'Winter Storm Warning');
  assert.equal(alerts[0].severity, 'Severe');
  assert.equal(alerts[1].event, 'Wind Advisory');
  assert.equal(alerts[1].severity, 'Moderate');
  assert.equal(hasSevereWeatherAlert(alerts), true);
  assert.equal(hasSevereWeatherAlert([{ event: 'Wind Advisory', severity: 'Moderate' }]), false);
  assert.equal(hasSevereWeatherAlert([{ event: 'Tornado Warning', severity: 'Extreme' }]), true);
  assert.equal(hasSevereWeatherAlert([]), false);
});

test('normalizeWeatherAlerts filters expired alerts and prefers later expiry on severity ties', () => {
  const nowMs = Date.parse('2026-12-19T18:00:00Z');
  const payload = {
    features: [
      {
        properties: {
          id: 'expired',
          event: 'Frost Advisory',
          severity: 'Minor',
          expires: '2026-12-19T17:00:00Z'
        }
      },
      {
        properties: {
          id: 'earlier',
          event: 'Winter Weather Advisory',
          severity: 'Moderate',
          expires: '2026-12-19T22:00:00Z'
        }
      },
      {
        properties: {
          id: 'later',
          event: 'winter weather advisory',
          severity: 'Moderate',
          expires: '2026-12-20T04:00:00Z'
        }
      }
    ]
  };

  const alerts = normalizeWeatherAlerts(payload, nowMs);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].id, 'later');
  assert.equal(alerts[0].event, 'Winter Weather Advisory');
  assert.equal(alerts[0].expires, '2026-12-20T04:00:00Z');
});

test('fetchWeatherAlerts validates coordinates and sends NWS headers with rounded point', async () => {
  const badResult = await fetchWeatherAlerts('', '-91.5');
  assert.deepEqual(badResult, { alerts: [], hasSevereAlert: false, ok: false });

  let requestedUrl = '';
  let requestedHeaders = null;
  const mockFetch = async (url, options) => {
    requestedUrl = url;
    requestedHeaders = options.headers;
    return {
      ok: true,
      json: async () => ({
        features: [
          {
            properties: {
              id: 'a1',
              event: 'Dense Fog Advisory',
              severity: 'Minor',
              expires: '2099-12-20T15:00:00Z'
            }
          }
        ]
      })
    };
  };

  const result = await fetchWeatherAlerts('41.661129', '-91.530167', mockFetch);
  assert.equal(requestedUrl, 'https://api.weather.gov/alerts/active?point=41.6611,-91.5302');
  assert.equal(requestedHeaders.Accept, 'application/geo+json');
  assert.ok(requestedHeaders['User-Agent']);
  assert.equal(result.ok, true);
  assert.equal(result.hasSevereAlert, false);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].event, 'Dense Fog Advisory');
});

test('fetchWeatherAlerts returns ok=false on HTTP error', async () => {
  const mockFetch = async () => ({ ok: false, status: 503 });
  const result = await fetchWeatherAlerts('41.6611', '-91.5302', mockFetch);
  assert.deepEqual(result, { alerts: [], hasSevereAlert: false, ok: false });
});
