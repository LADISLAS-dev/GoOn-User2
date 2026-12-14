/**
 * Automatic language audit.
 *
 * It answers one question for the whole app: does every text pass through the
 * translation tables? You never have to look for a forgotten text by hand.
 *
 * - missing: a key used with t('key') / tr('key') that has no entry in a table.
 * - hardcoded: a French sentence typed directly in the screen (accented letters,
 *   no t() around it). These can never follow the language.
 */
const fs = require('fs');
const path = require('path');

const LANGUAGE_FILE = 'context/LanguageContext.js';
const SOURCE_DIRS = ['screens', 'components'];
// English and French are the two tables we maintain by hand. Other languages
// fall back to English automatically, so they are not checked here.
const LANGUAGE_CODES = ['en', 'fr'];

function readTableKeys(source) {
  const tables = {};
  let current = null;
  for (const line of source.split('\n')) {
    const section = line.match(/^\s{2}([a-z]{2}):\s*\{/);
    if (section) {
      current = section[1];
      tables[current] = tables[current] || new Set();
      continue;
    }
    if (!current) continue;
    const key = line.match(/^\s{4}([A-Za-z0-9_]+):/);
    if (key) tables[current].add(key[1]);
  }
  return tables;
}

function listSourceFiles(rootDir) {
  const files = [];
  for (const dir of SOURCE_DIRS) {
    const absolute = path.join(rootDir, dir);
    if (!fs.existsSync(absolute)) continue;
    for (const name of fs.readdirSync(absolute)) {
      if (!/\.(js|jsx)$/.test(name)) continue;
      if (name.endsWith('.test.js')) continue;
      files.push(path.join(dir, name));
    }
  }
  return files;
}

function auditTranslations(rootDir = path.join(__dirname, '..')) {
  const languageSource = fs.readFileSync(path.join(rootDir, LANGUAGE_FILE), 'utf8');
  const tables = readTableKeys(languageSource);
  const used = new Map();
  const hardcoded = [];

  for (const file of listSourceFiles(rootDir)) {
    const source = fs.readFileSync(path.join(rootDir, file), 'utf8');
    const keyPattern = /\b(?:t|tr)\(\s*'([A-Za-z0-9_]+)'/g;
    let match;
    while ((match = keyPattern.exec(source))) {
      if (!used.has(match[1])) used.set(match[1], new Set());
      used.get(match[1]).add(file);
    }

    source.split('\n').forEach((line, index) => {
      if (line.trim().startsWith('//') || line.includes('t(') || line.includes('tr(')) return;
      const textNode = line.match(/>\s*([^<>{}]*[éèêàâûôçÉÈÀ][^<>{}]*)\s*</);
      if (textNode && textNode[1].trim().length > 2) {
        hardcoded.push({ file, line: index + 1, text: textNode[1].trim() });
      }
    });
  }

  const missing = [];
  for (const [key, files] of used) {
    for (const code of LANGUAGE_CODES) {
      if (tables[code] && !tables[code].has(key)) {
        missing.push({ key, language: code, files: [...files] });
      }
    }
  }

  return {
    missing,
    hardcoded,
    usedKeys: used.size,
    tableSizes: Object.fromEntries(Object.entries(tables).map(([code, keys]) => [code, keys.size])),
  };
}

const BASELINE_FILE = 'i18n-baseline.json';

function readBaseline(rootDir) {
  const file = path.join(rootDir, BASELINE_FILE);
  if (!fs.existsSync(file)) return new Set();
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch (_) {
    return new Set();
  }
}

// Gaps that exist today. They are written down once, so the test only fails on
// NEW gaps. Fill a gap, run `npm run i18n:check -- --update-baseline`, and the
// list shrinks. It never grows without someone noticing.
function gapId(item) {
  return `${item.language}:${item.key}`;
}

function newGaps(rootDir) {
  const baseline = readBaseline(rootDir);
  return auditTranslations(rootDir).missing.filter((item) => !baseline.has(gapId(item)));
}

function writeBaseline(rootDir) {
  const report = auditTranslations(rootDir);
  const ids = [...new Set(report.missing.map(gapId))].sort();
  fs.writeFileSync(path.join(rootDir, BASELINE_FILE), `${JSON.stringify(ids, null, 2)}\n`);
  return ids.length;
}

module.exports = { auditTranslations, newGaps, readBaseline, writeBaseline };

if (require.main === module) {
  const rootDir = path.join(__dirname, '..');
  if (process.argv.includes('--update-baseline')) {
    console.log(`Baseline written: ${writeBaseline(rootDir)} gaps kept for later.`);
    process.exit(0);
  }
  const report = auditTranslations();
  console.log(`Keys used: ${report.usedKeys}`);
  console.log('Table sizes:', report.tableSizes);
  const baseline = readBaseline(rootDir);
  const fresh = report.missing.filter((item) => !baseline.has(gapId(item)));
  if (report.missing.length) {
    console.log(`\nMissing translations: ${report.missing.length} (${fresh.length} new)`);
    for (const item of report.missing) {
      const mark = baseline.has(gapId(item)) ? ' ' : '!';
      console.log(`  ${mark} ${item.language}  ${item.key}  (${item.files[0]})`);
    }
    console.log('\n! = new gap. Run `npm run i18n:check -- --update-baseline` only after fixing.');
  } else {
    console.log('\nMissing translations: 0');
  }
  if (report.hardcoded.length) {
    console.log(`\nHardcoded texts that cannot follow the language: ${report.hardcoded.length}`);
    for (const item of report.hardcoded) console.log(`  ${item.file}:${item.line}  ${item.text}`);
  } else {
    console.log('\nHardcoded texts: 0');
  }
  process.exit(fresh.length || report.hardcoded.length ? 1 : 0);
}
