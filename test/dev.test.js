const test = require('node:test');
const assert = require('node:assert/strict');
const { shouldWatch } = require('../scripts/dev');

test('shouldWatch matches app source files and .env while ignoring tests, build artifacts, and scripts', () => {
  assert.equal(shouldWatch('src/renderer/renderer.js'), true);
  assert.equal(shouldWatch('src/renderer/styles.css'), true);
  assert.equal(shouldWatch('src/renderer/index.html'), true);
  assert.equal(shouldWatch('.env'), true);
  assert.equal(shouldWatch('src/shared/dashboard-utils.js'), true);

  assert.equal(shouldWatch('scripts/dev.js'), false);
  assert.equal(shouldWatch('scripts\\dev.js'), false);
  assert.equal(shouldWatch('dev.js'), false);
  assert.equal(shouldWatch('test/calendar.test.js'), false);
  assert.equal(shouldWatch('test\\calendar.test.js'), false);
  assert.equal(shouldWatch('node_modules/foo/index.js'), false);
  assert.equal(shouldWatch('dist/app.js'), false);
  assert.equal(shouldWatch('.git/HEAD'), false);
  assert.equal(shouldWatch('README.md'), false);
  assert.equal(shouldWatch(''), false);
  assert.equal(shouldWatch(null), false);
});
