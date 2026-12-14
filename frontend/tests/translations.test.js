const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { auditTranslations, newGaps } = require('../scripts/i18nAudit');

const rootDir = path.join(__dirname, '..');
const report = auditTranslations(rootDir);

test('no new text is added without its translation', () => {
  const detail = newGaps(rootDir)
    .map((item) => `${item.language}:${item.key} (${item.files[0]})`)
    .join('\n');
  assert.equal(detail, '', `New missing translations:\n${detail}`);
});

// The picker only offers a language whose table is full. This test keeps French
// and English full, so both stay in the list.
test('English and French carry the same keys', () => {
  const source = fs.readFileSync(path.join(rootDir, 'context/LanguageContext.js'), 'utf8');
  const chunk = source
    .slice(source.indexOf('const MESSAGES'), source.indexOf('// A language is offered in the picker'))
    .replace(/^const (MESSAGES|EXTRA_MESSAGES)/gm, 'var $1');
  const tables = new Function(`${chunk}; return MESSAGES;`)();
  const english = Object.keys(tables.en || {});
  const french = tables.fr || {};
  assert.ok(english.length > 0, 'English table is empty');
  assert.equal(english.length, Object.keys(french).length, 'French table has a different number of keys');
  const missing = english.filter((key) => !french[key]);
  assert.equal(missing.join(', '), '', 'French is missing keys');
});

test('no French sentence is typed directly in the screens', () => {
  const detail = report.hardcoded
    .map((item) => `${item.file}:${item.line} ${item.text}`)
    .join('\n');
  assert.equal(report.hardcoded.length, 0, `Hardcoded texts cannot change language:\n${detail}`);
});
