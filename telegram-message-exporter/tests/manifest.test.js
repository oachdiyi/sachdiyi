const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

test('manifest is installable MV3 and every referenced local file exists', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'Telegram Message Exporter');
  assert.ok(manifest.content_scripts[0].matches.includes('https://web.telegram.org/a/*'));
  assert.ok(manifest.content_scripts[0].matches.includes('https://web.telegram.org/k/*'));
  const files = [manifest.background.service_worker, ...manifest.content_scripts[0].js, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon), 'index.html', 'styles.css'];
  for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), file + ' is missing');
  assert.equal(manifest.permissions.includes('unlimitedStorage'), true);
  assert.equal(manifest.host_permissions.length, 1);
});

test('runtime source has no remote scripts, endpoints, or secret-like configuration', () => {
  const files = ['src/shared.js', 'src/extractor.js', 'src/collector.js', 'src/content.js', 'src/db.js', 'src/formats.js', 'src/app.js', 'src/background.js'];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(source, /https?:\/\/(?!web\.telegram\.org|t\.me|example\.test)/i, file + ' contains an unexpected endpoint');
    assert.doesNotMatch(source, /\b(api[_-]?key|api[_-]?secret|access[_-]?token|password)\s*[:=]\s*['"][^'"]+/i, file + ' contains a credential');
    assert.doesNotMatch(source, /\beval\s*\(|new\s+Function\s*\(/, file + ' uses dynamic code');
  }
});

test('dashboard loads only local resources and exposes all export controls', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<script[^>]+src="https?:/i);
  assert.doesNotMatch(html, /<link[^>]+href="https?:/i);
  for (const id of ['telegram-tabs', 'primary-action', 'pause-action', 'cancel-action', 'message-count', 'export-speed', 'elapsed-time', 'recent-messages']) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  for (const format of ['txt', 'json', 'csv', 'html']) assert.match(html, new RegExp('value="' + format + '"'));
});
