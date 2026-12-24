const DEFAULT_TIMEOUT_MS = 10000;
const GOOGLE_PHOTOS_PW_PATTERN = 'https:\\/\\/lh3\\.googleusercontent\\.com\\/pw\\/[A-Za-z0-9_-]+';
const GOOGLE_PHOTOS_PW_REGEX = new RegExp(GOOGLE_PHOTOS_PW_PATTERN, 'g');
const GOOGLE_PHOTOS_FALLBACK_REGEX = /https:\/\/lh3\.googleusercontent\.com\/[A-Za-z0-9_-]{35,}/g;
const PHOTO_SIZE_SUFFIX = '=s3840';
const BRIGHT_HEADER_THRESHOLD = 0.52;
const HEADER_HEIGHT_FRACTION = 0.16;
const LANDSCAPE_CONTAINER_HEIGHT_FRACTION = 0.66;

/**
 * Convert a Google Photos URL to a small thumbnail URL for fast brightness sampling.
 */
function toThumbnailPhotoUrl(url, size = 128) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!/^https:\/\/([a-z0-9-]+\.)*googleusercontent\.com\//i.test(trimmed)) {
    return trimmed;
  }
  const base = trimmed.replace(/=[^/?#]*$/, '');
  return `${base}=s${size}`;
}

/**
 * Compute the normalized [0..1] visible image region when rendered with
 * CSS `background-size: cover; background-position: center;`.
 */
function computeCoverCropBox(imgWidth, imgHeight, containerAspect) {
  if (imgWidth <= 0 || imgHeight <= 0 || !Number.isFinite(containerAspect) || containerAspect <= 0) {
    return { x0: 0, x1: 1, y0: 0, y1: 1 };
  }
  const imgAspect = imgWidth / imgHeight;
  if (imgAspect > containerAspect) {
    const visibleW = containerAspect / imgAspect;
    const x0 = (1 - visibleW) / 2;
    return { x0, x1: x0 + visibleW, y0: 0, y1: 1 };
  }
  const visibleH = imgAspect / containerAspect;
  const y0 = (1 - visibleH) / 2;
  return { x0: 0, x1: 1, y0, y1: y0 + visibleH };
}

function sampleRegionLuminanceBGRA(bitmap, width, height, x0Frac, x1Frac, y0Frac, y1Frac) {
  const startX = Math.max(0, Math.min(width - 1, Math.floor(x0Frac * width)));
  const endX = Math.max(startX + 1, Math.min(width, Math.ceil(x1Frac * width)));
  const startY = Math.max(0, Math.min(height - 1, Math.floor(y0Frac * height)));
  const endY = Math.max(startY + 1, Math.min(height, Math.ceil(y1Frac * height)));

  let sum = 0;
  let count = 0;
  for (let y = startY; y < endY; y++) {
    const rowOffset = y * width * 4;
    for (let x = startX; x < endX; x++) {
      const idx = rowOffset + x * 4;
      const b = bitmap[idx];
      const g = bitmap[idx + 1];
      const r = bitmap[idx + 2];
      sum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

/**
 * Analyze perceived brightness of the image regions behind the clock (top-left)
 * and today's weather (top-right) from an Electron BGRA bitmap buffer.
 */
function analyzeHeaderBrightness(bitmap, width, height, options = {}) {
  const {
    viewportAspect = 9 / 16,
    threshold = BRIGHT_HEADER_THRESHOLD
  } = options;

  if (!bitmap || width <= 0 || height <= 0 || bitmap.length < width * height * 4) {
    return { clockBright: false, weatherBright: false, clockLuminance: 0, weatherLuminance: 0 };
  }

  const isLandscape = width > height;
  const containerAspect = isLandscape
    ? viewportAspect / LANDSCAPE_CONTAINER_HEIGHT_FRACTION
    : viewportAspect;
  const headerFrac = isLandscape
    ? HEADER_HEIGHT_FRACTION / LANDSCAPE_CONTAINER_HEIGHT_FRACTION
    : HEADER_HEIGHT_FRACTION;

  const crop = computeCoverCropBox(width, height, containerAspect);
  const midX = (crop.x0 + crop.x1) / 2;
  const headerBottomY = crop.y0 + (crop.y1 - crop.y0) * headerFrac;

  const clockLuminance = sampleRegionLuminanceBGRA(
    bitmap, width, height, crop.x0, midX, crop.y0, headerBottomY
  );
  const weatherLuminance = sampleRegionLuminanceBGRA(
    bitmap, width, height, midX, crop.x1, crop.y0, headerBottomY
  );

  return {
    clockBright: clockLuminance >= threshold,
    weatherBright: weatherLuminance >= threshold,
    clockLuminance,
    weatherLuminance
  };
}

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
 * Parse the Google Photos shared album's initial `ds:1` AF_initDataCallback payload.
 */
function parseDs1Data(html) {
  if (typeof html !== 'string' || !html) return null;

  const match = html.match(/AF_initDataCallback\(\{key:\s*'ds:1'[\s\S]*?data:([\s\S]*?),\s*sideChannel:/);
  if (!match) return null;
  try {
    const data = JSON.parse(match[1]);
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * Check whether the shared album's initial ds:1 payload contains a pagination token.
 */
function hasMorePagesInHtml(html) {
  const data = parseDs1Data(html);
  return Boolean(data && data[2]);
}

/**
 * Extract the `batchexecute` RPC context (`bl`, `fsid`, `shareKey`) from a resolved
 * Google Photos shared album page so individual photo metadata can be queried lazily.
 */
function extractRpcContextFromHtml(html, finalUrl) {
  let shareKey = '';
  try {
    shareKey = finalUrl ? (new URL(finalUrl).searchParams.get('key') || '') : '';
  } catch {
    shareKey = '';
  }
  if (typeof html !== 'string' || !html) {
    return { shareKey, bl: '', fsid: '' };
  }
  const blMatch = html.match(/"cfb2h":"([^"]+)"/);
  const fsidMatch = html.match(/"FdrFJe":"([^"]+)"/);
  return {
    shareKey,
    bl: blMatch ? blMatch[1] : '',
    fsid: fsidMatch ? fsidMatch[1] : ''
  };
}

/**
 * Parse a Google Photos `batchexecute` response for `fDcn4b` and extract location,
 * capture timestamp, and timezone offset.
 */
function parsePhotoDetailsRpcResponse(responseText) {
  if (typeof responseText !== 'string' || !responseText) return null;
  const lines = responseText.split('\n');
  const jsonLine = lines.find(line => line.startsWith('[['));
  if (!jsonLine) return null;

  try {
    const outer = JSON.parse(jsonLine);
    const innerStr = outer && outer[0] && outer[0][2];
    if (typeof innerStr !== 'string') return null;
    const inner = JSON.parse(innerStr);
    const info = inner && inner[0];
    if (!Array.isArray(info)) return null;

    const details = {};
    if (typeof info[3] === 'number' && Number.isFinite(info[3]) && info[3] > 0) {
      details.timestamp = info[3];
    }
    if (typeof info[4] === 'number' && Number.isFinite(info[4])) {
      details.tzOffsetMs = info[4];
    }

    const locationGroups = info[13] && Array.isArray(info[13][2]) ? info[13][2] : [];
    for (const group of locationGroups) {
      const candidates = Array.isArray(group) && Array.isArray(group[1]) ? group[1] : [];
      for (const candidate of candidates) {
        if (Array.isArray(candidate) && typeof candidate[0] === 'string' && candidate[0].trim()) {
          details.location = candidate[0].trim();
          break;
        }
      }
      if (details.location) break;
    }

    return Object.keys(details).length > 0 ? details : null;
  } catch {
    return null;
  }
}

/**
 * Fetch per-photo details (including shared place name when "Share photo location"
 * is enabled) via Google Photos' `fDcn4b` RPC.
 */
async function fetchPhotoDetails(mediaKey, rpcContext, fetchFn = fetch) {
  const ctx = rpcContext || {};
  if (!mediaKey || !ctx.bl) return null;

  const rpcPayload = JSON.stringify([[[
    'fDcn4b',
    JSON.stringify([mediaKey, 1, ctx.shareKey || null]),
    null,
    'generic'
  ]]]);
  const params = new URLSearchParams({
    rpcids: 'fDcn4b',
    bl: ctx.bl,
    hl: 'en',
    rt: 'c'
  });
  if (ctx.fsid) params.set('f.sid', ctx.fsid);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchFn(`https://photos.google.com/_/PhotosUi/data/batchexecute?${params}`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      },
      body: `f.req=${encodeURIComponent(rpcPayload)}`
    });
    if (!response.ok) return null;
    const text = await response.text();
    return parsePhotoDetailsRpcResponse(text);
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Extract per-photo metadata (capture timestamp, timezone offset, and media key)
 * from a Google Photos shared album's initial `ds:1` payload, keyed by normalized photo URL.
 */
function extractPhotoMetadataFromHtml(html) {
  const data = parseDs1Data(html);
  const items = data && Array.isArray(data[1]) ? data[1] : [];
  const metadata = {};
  const mediaKeys = {};

  for (const item of items) {
    if (!Array.isArray(item) || !Array.isArray(item[1]) || typeof item[1][0] !== 'string') {
      continue;
    }
    const rawUrl = item[1][0].trim();
    if (!/^https:\/\/lh3\.googleusercontent\.com\//i.test(rawUrl)) continue;
    const base = rawUrl.replace(/=[^/?#]*$/, '');
    if (!base) continue;

    const normalizedUrl = `${base}${PHOTO_SIZE_SUFFIX}`;
    const entry = {};

    if (typeof item[2] === 'number' && Number.isFinite(item[2]) && item[2] > 0) {
      entry.timestamp = item[2];
    }
    if (typeof item[4] === 'number' && Number.isFinite(item[4])) {
      entry.tzOffsetMs = item[4];
    }
    if (Object.keys(entry).length > 0) {
      metadata[normalizedUrl] = entry;
    }
    if (typeof item[0] === 'string' && item[0].trim()) {
      mediaKeys[normalizedUrl] = item[0].trim();
    }
  }

  return { metadata, mediaKeys };
}

/**
 * Fetch a public Google Photos shared album link (e.g. https://photos.app.goo.gl/...)
 * and return normalized image URLs and metadata without requiring login or API credentials.
 */
async function fetchGooglePhotosAlbum(albumUrl) {
  const trimmed = (albumUrl || '').trim();
  if (!trimmed) {
    return {
      configured: false,
      photos: [],
      metadata: {},
      mediaKeys: {},
      rpcContext: null,
      hasMore: false,
      finalUrl: null
    };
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
    const { metadata, mediaKeys } = extractPhotoMetadataFromHtml(html);
    const rpcContext = extractRpcContextFromHtml(html, response.url);
    const hasMore = hasMorePagesInHtml(html);

    return {
      configured: true,
      photos,
      metadata,
      mediaKeys,
      rpcContext,
      hasMore,
      finalUrl: response.url
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

module.exports = {
  GOOGLE_PHOTOS_PW_PATTERN,
  BRIGHT_HEADER_THRESHOLD,
  normalizePhotoUrls,
  extractPhotoUrlsFromHtml,
  parseDs1Data,
  hasMorePagesInHtml,
  extractRpcContextFromHtml,
  parsePhotoDetailsRpcResponse,
  fetchPhotoDetails,
  extractPhotoMetadataFromHtml,
  fetchGooglePhotosAlbum,
  toThumbnailPhotoUrl,
  computeCoverCropBox,
  analyzeHeaderBrightness
};
