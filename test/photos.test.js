const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizePhotoUrls,
  extractPhotoUrlsFromHtml,
  hasMorePagesInHtml,
  fetchGooglePhotosAlbum,
  toThumbnailPhotoUrl,
  computeCoverCropBox,
  analyzeHeaderBrightness
} = require('../photos');

test('normalizePhotoUrls deduplicates, strips size suffixes, and appends =s3840', () => {
  const input = [
    'https://lh3.googleusercontent.com/pw/ABC123',
    'https://lh3.googleusercontent.com/pw/ABC123=w1200-h800',
    '  https://lh3.googleusercontent.com/pw/DEF456=s512  ',
    '',
    null,
    42
  ];

  assert.deepEqual(normalizePhotoUrls(input), [
    'https://lh3.googleusercontent.com/pw/ABC123=s3840',
    'https://lh3.googleusercontent.com/pw/DEF456=s3840'
  ]);
});

test('extractPhotoUrlsFromHtml prefers /pw/ URLs and falls back to long lh3 URLs', () => {
  const pwHtml = `
    <img src="https://lh3.googleusercontent.com/pw/PhotoOne123=w400">
    <img src="https://lh3.googleusercontent.com/pw/PhotoTwo456">
    <img src="https://lh3.googleusercontent.com/pw/PhotoOne123=w800">
  `;
  assert.deepEqual(extractPhotoUrlsFromHtml(pwHtml), [
    'https://lh3.googleusercontent.com/pw/PhotoOne123=s3840',
    'https://lh3.googleusercontent.com/pw/PhotoTwo456=s3840'
  ]);

  const fallbackHtml = `<img src="https://lh3.googleusercontent.com/ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890=w400">`;
  assert.deepEqual(extractPhotoUrlsFromHtml(fallbackHtml), [
    'https://lh3.googleusercontent.com/ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890=s3840'
  ]);
});

test('hasMorePagesInHtml detects pagination token in ds:1 payload', () => {
  const withToken = `AF_initDataCallback({key: 'ds:1', hash: '1', data:[[],[],"NEXT_PAGE_TOKEN"], sideChannel: {}});`;
  const withoutToken = `AF_initDataCallback({key: 'ds:1', hash: '1', data:[[],[],null], sideChannel: {}});`;

  assert.equal(hasMorePagesInHtml(withToken), true);
  assert.equal(hasMorePagesInHtml(withoutToken), false);
  assert.equal(hasMorePagesInHtml('<html>no payload</html>'), false);
});

test('fetchGooglePhotosAlbum handles unconfigured and invalid URLs', async () => {
  const empty = await fetchGooglePhotosAlbum('');
  assert.deepEqual(empty, {
    configured: false,
    photos: [],
    hasMore: false,
    finalUrl: null
  });

  await assert.rejects(
    () => fetchGooglePhotosAlbum('ftp://example.com/album'),
    /Album URL must be an http\(s\) URL/
  );
});

test('fetchGooglePhotosAlbum parses photos, pagination, finalUrl, and HTTP errors', async () => {
  const originalFetch = global.fetch;

  try {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      url: 'https://photos.google.com/share/resolved',
      text: async () => `
        <img src="https://lh3.googleusercontent.com/pw/Item1=w600">
        AF_initDataCallback({key: 'ds:1', data:[[],[],"TOKEN"], sideChannel: {}});
      `
    });

    const okResult = await fetchGooglePhotosAlbum('https://photos.app.goo.gl/short');
    assert.deepEqual(okResult, {
      configured: true,
      photos: ['https://lh3.googleusercontent.com/pw/Item1=s3840'],
      hasMore: true,
      finalUrl: 'https://photos.google.com/share/resolved'
    });

    global.fetch = async () => ({ ok: false, status: 404, text: async () => '' });
    await assert.rejects(
      () => fetchGooglePhotosAlbum('https://photos.app.goo.gl/missing'),
      /HTTP 404/
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('toThumbnailPhotoUrl rewrites googleusercontent size suffixes and preserves other URLs', () => {
  assert.equal(
    toThumbnailPhotoUrl('https://lh3.googleusercontent.com/pw/ABC123=s3840', 128),
    'https://lh3.googleusercontent.com/pw/ABC123=s128'
  );
  assert.equal(
    toThumbnailPhotoUrl('https://lh3.googleusercontent.com/pw/ABC123', 64),
    'https://lh3.googleusercontent.com/pw/ABC123=s64'
  );
  assert.equal(toThumbnailPhotoUrl('placeholder-background.jpg', 128), 'placeholder-background.jpg');
  assert.equal(toThumbnailPhotoUrl('', 128), '');
});

test('computeCoverCropBox calculates centered horizontal and vertical cover crops', () => {
  // Wide 2:1 image in 1:1 container -> crops 25% off left and right
  const wideCrop = computeCoverCropBox(200, 100, 1);
  assert.equal(wideCrop.x0, 0.25);
  assert.equal(wideCrop.x1, 0.75);
  assert.equal(wideCrop.y0, 0);
  assert.equal(wideCrop.y1, 1);

  // Tall 1:2 image in 1:1 container -> crops 25% off top and bottom
  const tallCrop = computeCoverCropBox(100, 200, 1);
  assert.equal(tallCrop.x0, 0);
  assert.equal(tallCrop.x1, 1);
  assert.equal(tallCrop.y0, 0.25);
  assert.equal(tallCrop.y1, 0.75);
});

test('analyzeHeaderBrightness independently detects bright clock and weather regions', () => {
  // 16x32 portrait bitmap (matches 9:16 closely):
  // Top-left quadrant is bright white, top-right is dark, bottom is bright white
  const w = 16;
  const h = 32;
  const bitmap = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const isTopHalf = y < 10;
      const isLeftHalf = x < w / 2;
      const val = (!isTopHalf || isLeftHalf) ? 240 : 20;
      bitmap[idx] = val;     // B
      bitmap[idx + 1] = val; // G
      bitmap[idx + 2] = val; // R
      bitmap[idx + 3] = 255; // A
    }
  }

  const split = analyzeHeaderBrightness(bitmap, w, h, { viewportAspect: 0.5 });
  assert.equal(split.clockBright, true);
  assert.equal(split.weatherBright, false);
  assert.ok(split.clockLuminance > 0.9);
  assert.ok(split.weatherLuminance < 0.15);

  // Landscape photo whose outer cropped edges are bright, but visible center is dark
  const lw = 40;
  const lh = 20;
  const landBitmap = Buffer.alloc(lw * lh * 4);
  for (let y = 0; y < lh; y++) {
    for (let x = 0; x < lw; x++) {
      const idx = (y * lw + x) * 4;
      const inCenter = x >= 10 && x < 30;
      const val = inCenter ? 25 : 250;
      landBitmap[idx] = val;
      landBitmap[idx + 1] = val;
      landBitmap[idx + 2] = val;
      landBitmap[idx + 3] = 255;
    }
  }
  const landResult = analyzeHeaderBrightness(landBitmap, lw, lh, { viewportAspect: 9 / 16 });
  assert.equal(landResult.clockBright, false);
  assert.equal(landResult.weatherBright, false);

  // Invalid / empty buffer returns safe defaults
  assert.deepEqual(analyzeHeaderBrightness(null, 0, 0), {
    clockBright: false,
    weatherBright: false,
    clockLuminance: 0,
    weatherLuminance: 0
  });
});
