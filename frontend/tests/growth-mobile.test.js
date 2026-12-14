const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/growthFormat.js'), 'utf8');
const code = babel.transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
}).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(code, {
  module: moduleUnderTest,
  exports: moduleUnderTest.exports,
  Intl, Date, Number, Math, String, Array, Boolean, RegExp,
});
const {
  articleSteps,
  filterHelpArticles,
  helpCategoryLabel,
  inviteShareText,
  normalizeInviteCode,
  progressLabel,
  referralStatusLabel,
  safeArticleSummary,
  stepStatusLabel,
} = moduleUnderTest.exports;

test('progressLabel renders a bounded French progress line', () => {
  assert.equal(progressLabel({ total: 6, done: 3, percent: 50 }, true), '3 sur 6 étapes · 50 %');
  assert.equal(progressLabel({ total: 6, completed: 2, skipped: 1 }, false), '3 of 6 steps · 50%');
  assert.equal(progressLabel({}, true), 'Aucune étape');
});

test('step and referral status labels are localized', () => {
  assert.equal(stepStatusLabel('completed', true), 'Terminé');
  assert.equal(stepStatusLabel('skipped', false), 'Skipped');
  assert.equal(stepStatusLabel('unknown', true), 'À faire');
  assert.equal(referralStatusLabel('rewarded', true), 'Récompensé');
  assert.equal(referralStatusLabel('active', false), 'Active');
});

test('help categories and invite codes are normalized', () => {
  assert.equal(helpCategoryLabel('getting_started', true), 'Premiers pas');
  assert.equal(helpCategoryLabel('unknown', false), 'Help');
  assert.equal(normalizeInviteCode(' goon-2026! '), 'GOON2026');
  assert.equal(normalizeInviteCode('abcdefghijklmnopq'), 'ABCDEFGHIJKLMNOP');
  assert.equal(inviteShareText('goon2026', true), 'Rejoins GoOn avec mon code GOON2026 : goon://invite/GOON2026');
});

test('help search filters title, summary, body and steps', () => {
  const articles = [
    { slug: 'a', title: 'Récompenses', summary: 'Points', body: 'Gagner des points', steps: ['Scanner'] },
    { slug: 'b', title: 'Paiement', summary: 'Carte', body: 'Stripe', steps: [] },
  ];
  assert.equal(filterHelpArticles(articles, 'scanner').length, 1);
  assert.equal(filterHelpArticles(articles, 'stripe')[0].slug, 'b');
  assert.equal(filterHelpArticles(articles, '').length, 2);
  assert.equal(filterHelpArticles(null, 'x').length, 0);
});

test('article helpers bound content safely', () => {
  assert.deepEqual(articleSteps({ steps: ['A', '', 'B'] }), ['A', 'B']);
  assert.equal(articleSteps({}).length, 0);
  assert.equal(safeArticleSummary({ summary: 'Court' }, true), 'Court');
  assert.ok(safeArticleSummary({}, true).includes('article'));
});
