const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizePhotoUrls,
  extractPhotoUrlsFromHtml,
  hasMorePagesInHtml,
  fetchGooglePhotosAlbum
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
