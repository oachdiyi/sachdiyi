const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const scripts = ['src/background.js', 'src/content.js', 'src/collector.js', 'src/extractor.js', 'src/shared.js', 'src/db.js', 'src/formats.js', 'src/app.js'];
for (const script of scripts) {
  execFileSync(process.execPath, ['--check', path.join(root, script)], { stdio: 'pipe' });
}
for (const file of ['index.html', 'styles.css', ...Object.values(manifest.icons)]) {
  if (!fs.existsSync(path.join(root, file))) throw new Error('Missing installation file: ' + file);
}
console.log('Manifest, installation files, and JavaScript syntax are valid.');
