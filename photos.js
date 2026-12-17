const DEFAULT_TIMEOUT_MS = 10000;
const GOOGLE_PHOTOS_PW_PATTERN = 'https:\\/\\/lh3\\.googleusercontent\\.com\\/pw\\/[A-Za-z0-9_-]+';
const GOOGLE_PHOTOS_PW_REGEX = new RegExp(GOOGLE_PHOTOS_PW_PATTERN, 'g');
const GOOGLE_PHOTOS_FALLBACK_REGEX = /https:\/\/lh3\.googleusercontent\.com\/[A-Za-z0-9_-]{35,}/g;
const PHOTO_SIZE_SUFFIX = '=s3840';

/**
 * Normalize raw Google Photos base URLs into deduplicated high-res URLs.
 */
function normalizePhotoUrls(rawUrls) {
  if (!Array.isArray(rawUrls)) return [];

  const seen = new Set();
  const normalized = [];

  for (const raw of rawUrls) {
    if (typeof raw !== 'string') continue;
    const base = raw.trim().replace(/=[^/?#]*$/, '');
    if (!base || seen.has(base)) continue;
    seen.add(base);
    normalized.push(`${base}${PHOTO_SIZE_SUFFIX}`);
  }

  return normalized;
}

/**
 * Extract unique Google Photos image URLs from a shared album HTML page.
 * Strips any existing size suffix and requests high-res images suitable for 4K.
 */
function extractPhotoUrlsFromHtml(html) {
  if (typeof html !== 'string' || !html) return [];

  const pwMatches = html.match(GOOGLE_PHOTOS_PW_REGEX) || [];
  const rawMatches = pwMatches.length > 0
    ? pwMatches
    : (html.match(GOOGLE_PHOTOS_FALLBACK_REGEX) || []);

  return normalizePhotoUrls(rawMatches);
}

/**
 * Check whether the shared album's initial ds:1 payload contains a pagination token.
 */
function hasMorePagesInHtml(html) {
  if (typeof html !== 'string') return false;

  const match = html.match(/AF_initDataCallback\(\{key:\s*'ds:1'[\s\S]*?data:([\s\S]*?),\s*sideChannel:/);
  if (!match) return false;
  try {
    const data = JSON.parse(match[1]);
    return Boolean(Array.isArray(data) && data[2]);
  } catch {
    return false;
  }
}

/**
 * Fetch a public Google Photos shared album link (e.g. https://photos.app.goo.gl/...)
 * and return normalized image URLs without requiring login or API credentials.
 */
async function fetchGooglePhotosAlbum(albumUrl) {
  const trimmed = (albumUrl || '').trim();
  if (!trimmed) {
    return { configured: false, photos: [], hasMore: false, finalUrl: null };
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('Album URL must be an http(s) URL');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(trimmed, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} fetching Google Photos album`);
    }

    const html = await response.text();
    const photos = extractPhotoUrlsFromHtml(html);
    const hasMore = hasMorePagesInHtml(html);

    return { configured: true, photos, hasMore, finalUrl: response.url };
  } finally {
    clearTimeout(timeoutId);
  }
}

module.exports = {
  GOOGLE_PHOTOS_PW_PATTERN,
  normalizePhotoUrls,
  extractPhotoUrlsFromHtml,
  hasMorePagesInHtml,
  fetchGooglePhotosAlbum
};
