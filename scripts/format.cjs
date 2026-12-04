const fs = require('fs');
const path = require('path');
const beautify = require('js-beautify');

const [mode, scope, ...extra] = process.argv.slice(2);
if (!['--write', '--check'].includes(mode) ||
    (scope && !['js', 'html', 'css'].includes(scope)) || extra.length) {
  console.error('Usage: node scripts/format.cjs <--write|--check> [js|html|css]');
  process.exit(2);
}

const root = path.resolve(__dirname, '..');
const options = JSON.parse(fs.readFileSync(path.join(root, '.jsbeautifyrc'), 'utf8'));
const files = [];

// Recurse only through website-owned source trees, never through symlinks.
function collectFiles(directory, kind) {
  for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
    const relative = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      collectFiles(relative, kind);
    } else if (entry.isFile() && entry.name.endsWith('.' + kind)) {
      files.push([relative, kind]);
    }
  }
}

if (!scope || scope === 'js') collectFiles('js', 'js');
if (!scope || scope === 'html') {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.html')) files.push([entry.name, 'html']);
  }
}
if (!scope || scope === 'css') collectFiles('css', 'css');

let changed = 0;
for (const [relative, kind] of files.sort(([a], [b]) => a.localeCompare(b))) {
  const filename = path.join(root, relative);
  const original = fs.readFileSync(filename, 'utf8');
  const formatted = beautify[kind](original, options);
  if (original === formatted) continue;
  changed += 1;
  if (mode === '--write') fs.writeFileSync(filename, formatted);
  console.log(`${mode === '--write' ? 'Formatted' : 'Needs formatting'}: ${relative}`);
}

if (mode === '--check') {
  console.log(`Checked ${files.length} files; ${changed} need formatting.`);
  process.exitCode = changed ? 1 : 0;
} else {
  console.log(`Formatted ${changed} of ${files.length} files.`);
}
