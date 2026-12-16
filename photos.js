const DEFAULT_TIMEOUT_MS = 10000;

/**
 * Extract unique Google Photos image URLs from a shared album HTML page.
 * Strips any existing size suffix and requests high-res images suitable for 4K.
 */
function extractPhotoUrlsFromHtml(html) {
  const pwMatches = html.match(/https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_-]+/g) || [];
  const rawMatches = pwMatches.length > 0
    ? pwMatches
    : (html.match(/https:\/\/lh3\.googleusercontent\.com\/[A-Za-z0-9_-]{35,}/g) || []);

  const unique = Array.from(new Set(rawMatches));
  return unique.map(url => `${url}=s3840`);
}

/**
 * Fetch a public Google Photos shared album link (e.g. https://photos.app.goo.gl/...)
 * and return normalized image URLs without requiring login or API credentials.
 */
async function fetchGooglePhotosAlbum(albumUrl) {
  const trimmed = (albumUrl || '').trim();
  if (!trimmed) {
    return { configured: false, photos: [] };
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('GOOGLE_PHOTOS_ALBUM_URL must be an http(s) URL');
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

    return { configured: true, photos };
  } finally {
    clearTimeout(timeoutId);
  }
}

module.exports = {
  extractPhotoUrlsFromHtml,
  fetchGooglePhotosAlbum
};
