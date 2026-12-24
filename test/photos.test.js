const test = require('node:test');
const assert = require('node:assert/strict');
const {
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
} = require('../src/main/services/photos');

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
  assert.equal(parseDs1Data('<html>no payload</html>'), null);
});

test('extractPhotoMetadataFromHtml extracts timestamps, timezone offsets, and media keys', () => {
  const payload = [
    null,
    [
      ['key1', ['https://lh3.googleusercontent.com/pw/PhotoA=w400', 1200, 1600], 1399762496000, 'id1', -18000000],
      ['key2', ['https://lh3.googleusercontent.com/pw/PhotoB', 1600, 1200], 1635717736000, 'id2', 0],
      ['key3', ['https://example.com/not-google'], 1635717736000, 'id3', 0],
      ['key4', ['https://lh3.googleusercontent.com/pw/NoDate'], null, 'id4', null],
      null
    ],
    null
  ];
  const html = `AF_initDataCallback({key: 'ds:1', hash: '1', data:${JSON.stringify(payload)}, sideChannel: {}});`;
  assert.deepEqual(extractPhotoMetadataFromHtml(html), {
    metadata: {
      'https://lh3.googleusercontent.com/pw/PhotoA=s3840': {
        timestamp: 1399762496000,
        tzOffsetMs: -18000000
      },
      'https://lh3.googleusercontent.com/pw/PhotoB=s3840': {
        timestamp: 1635717736000,
        tzOffsetMs: 0
      }
    },
    mediaKeys: {
      'https://lh3.googleusercontent.com/pw/PhotoA=s3840': 'key1',
      'https://lh3.googleusercontent.com/pw/PhotoB=s3840': 'key2',
      'https://lh3.googleusercontent.com/pw/NoDate=s3840': 'key4'
    }
  });
  assert.deepEqual(extractPhotoMetadataFromHtml('<html>no payload</html>'), {
    metadata: {},
    mediaKeys: {}
  });
});

test('extractRpcContextFromHtml, parsePhotoDetailsRpcResponse, and fetchPhotoDetails extract shared location', async () => {
  const html = `<script>var WIZ = {"cfb2h":"boq_photos_1","FdrFJe":"123456"};</script>`;
  const ctx = extractRpcContextFromHtml(html, 'https://photos.google.com/share/album?key=SECRET');
  assert.deepEqual(ctx, { shareKey: 'SECRET', bl: 'boq_photos_1', fsid: '123456' });

  const info = new Array(20).fill(null);
  info[3] = 1551984085000;
  info[4] = -21600000;
  info[13] = [null, null, [[null, [['Iowa City, IA', null, 1]]]]];
  const rpcBody = `)]}'\n\n123\n${JSON.stringify([['wrb.fr', 'fDcn4b', JSON.stringify([info])]])}\n`;

  assert.deepEqual(parsePhotoDetailsRpcResponse(rpcBody), {
    timestamp: 1551984085000,
    tzOffsetMs: -21600000,
    location: 'Iowa City, IA'
  });
  assert.equal(parsePhotoDetailsRpcResponse('invalid'), null);

  let calledUrl = '';
  const result = await fetchPhotoDetails('MEDIA_KEY', ctx, async (url) => {
    calledUrl = url;
    return { ok: true, text: async () => rpcBody };
  });
  assert.match(calledUrl, /batchexecute\?rpcids=fDcn4b/);
  assert.equal(result.location, 'Iowa City, IA');
  assert.equal(await fetchPhotoDetails('', ctx), null);
});

test('fetchGooglePhotosAlbum handles unconfigured and invalid URLs', async () => {
  const empty = await fetchGooglePhotosAlbum('');
  assert.deepEqual(empty, {
    configured: false,
    photos: [],
    metadata: {},
    mediaKeys: {},
    rpcContext: null,
    hasMore: false,
    finalUrl: null
  });

  await assert.rejects(
    () => fetchGooglePhotosAlbum('ftp://example.com/album'),
    /Album URL must be an http\(s\) URL/
  );
});

test('fetchGooglePhotosAlbum parses photos, metadata, pagination, finalUrl, and HTTP errors', async () => {
  const originalFetch = global.fetch;

  try {
    const ds1 = [
      null,
      [['key1', ['https://lh3.googleusercontent.com/pw/Item1=w600', 800, 600], 1399762496000, 'id1', -18000000]],
      'TOKEN'
    ];
    global.fetch = async () => ({
      ok: true,
      status: 200,
      url: 'https://photos.google.com/share/resolved?key=K1',
      text: async () => `
        <img src="https://lh3.googleusercontent.com/pw/Item1=w600">
        <script>{"cfb2h":"bl_v1","FdrFJe":"fs_1"}</script>
        AF_initDataCallback({key: 'ds:1', data:${JSON.stringify(ds1)}, sideChannel: {}});
      `
    });

    const okResult = await fetchGooglePhotosAlbum('https://photos.app.goo.gl/short');
    assert.deepEqual(okResult, {
      configured: true,
      photos: ['https://lh3.googleusercontent.com/pw/Item1=s3840'],
      metadata: {
        'https://lh3.googleusercontent.com/pw/Item1=s3840': {
          timestamp: 1399762496000,
          tzOffsetMs: -18000000
        }
      },
      mediaKeys: {
        'https://lh3.googleusercontent.com/pw/Item1=s3840': 'key1'
      },
      rpcContext: {
        shareKey: 'K1',
        bl: 'bl_v1',
        fsid: 'fs_1'
      },
      hasMore: true,
      finalUrl: 'https://photos.google.com/share/resolved?key=K1'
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
