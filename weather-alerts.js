const FETCH_TIMEOUT_MS = 10000;
const USER_AGENT = 'family-dashboard/1.0 (https://github.com/family-dashboard)';

const SEVERITY_RANK = {
  extreme: 4,
  severe: 3,
  moderate: 2,
  minor: 1,
  unknown: 0
};

function getSeverityRank(severity) {
  const key = String(severity || '').trim().toLowerCase();
  return SEVERITY_RANK[key] ?? 0;
}

function parseTimestampMs(value) {
  if (!value) return Number.NaN;
  return new Date(value).getTime();
}

/**
 * Normalize a GeoJSON FeatureCollection from the NWS active alerts API
 * into a deduplicated, severity-sorted list of active (non-expired) alerts.
 */
function normalizeWeatherAlerts(payload, nowMs = Date.now()) {
  const features = payload && Array.isArray(payload.features) ? payload.features : [];
  const byEvent = new Map();

  for (const feature of features) {
    const props = feature && feature.properties;
    if (!props || !props.event) continue;

    const event = String(props.event).trim();
    if (!event) continue;

    const expires = props.expires ? String(props.expires) : '';
    const expiresMs = parseTimestampMs(expires);
    if (!Number.isNaN(expiresMs) && expiresMs <= nowMs) {
      continue;
    }

    const severity = String(props.severity || 'Unknown').trim();
    const alert = {
      id: String(props.id || event),
      event,
      headline: String(props.headline || '').trim(),
      severity,
      urgency: String(props.urgency || '').trim(),
      expires
    };

    const key = event.toLowerCase();
    const existing = byEvent.get(key);
    if (!existing) {
      byEvent.set(key, alert);
    } else {
      const nextRank = getSeverityRank(alert.severity);
      const prevRank = getSeverityRank(existing.severity);
      const prevExpiresMs = parseTimestampMs(existing.expires);
      const hasLaterExpiry =
        !Number.isNaN(expiresMs) &&
        (Number.isNaN(prevExpiresMs) || expiresMs > prevExpiresMs);

      if (nextRank > prevRank || (nextRank === prevRank && hasLaterExpiry)) {
        byEvent.set(key, { ...alert, event: existing.event });
      }
    }
  }

  return Array.from(byEvent.values()).sort((a, b) => {
    const rankDiff = getSeverityRank(b.severity) - getSeverityRank(a.severity);
    if (rankDiff !== 0) return rankDiff;
    return a.event.localeCompare(b.event);
  });
}

/**
 * Return true if any normalized alert has Extreme or Severe severity.
 */
function hasSevereWeatherAlert(alerts) {
  if (!Array.isArray(alerts)) return false;
  return alerts.some(alert => getSeverityRank(alert && alert.severity) >= SEVERITY_RANK.severe);
}

/**
 * Fetch active NWS weather alerts/advisories for a lat/lon point.
 */
async function fetchWeatherAlerts(lat, lon, fetchFn = fetch) {
  const numLat = Number(lat);
  const numLon = Number(lon);
  if (
    lat === '' || lat == null || lon === '' || lon == null ||
    !Number.isFinite(numLat) || !Number.isFinite(numLon)
  ) {
    return { alerts: [], hasSevereAlert: false, ok: false };
  }

  const point = `${numLat.toFixed(4)},${numLon.toFixed(4)}`;
  const url = `https://api.weather.gov/alerts/active?point=${point}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetchFn(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/geo+json'
      }
    });

    if (!response.ok) {
      throw new Error(`NWS API HTTP ${response.status}`);
    }

    const payload = await response.json();
    const alerts = normalizeWeatherAlerts(payload);
    return {
      alerts,
      hasSevereAlert: hasSevereWeatherAlert(alerts),
      ok: true
    };
  } catch (error) {
    console.error('Failed to fetch NWS weather alerts:', error.message || error);
    return { alerts: [], hasSevereAlert: false, ok: false };
  } finally {
    clearTimeout(timeoutId);
  }
}

module.exports = {
  normalizeWeatherAlerts,
  hasSevereWeatherAlert,
  fetchWeatherAlerts
};
