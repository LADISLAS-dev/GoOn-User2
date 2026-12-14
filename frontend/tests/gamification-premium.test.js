const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/gamificationFormat.js'), 'utf8');
const code = babel.transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
}).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, Intl, Date, Number, Math, String, Array, Boolean });
const {
  clampPercent, pointsRemaining, periodLabel, missionProgress, challengeProgress,
  badgeState, nextStreakMilestone, formatShortDate, formatNumber,
} = moduleUnderTest.exports;

test('clampPercent keeps progress between 0 and 100', () => {
  assert.equal(clampPercent(-12), 0);
  assert.equal(clampPercent(48.6), 49);
  assert.equal(clampPercent(140), 100);
  assert.equal(clampPercent('invalid'), 0);
});

test('pointsRemaining never returns a negative value', () => {
  assert.equal(pointsRemaining(430, 500), 70);
  assert.equal(pointsRemaining(500, 500), 0);
  assert.equal(pointsRemaining(620, 500), 0);
  assert.equal(pointsRemaining(0, undefined), 0);
});

test('periodLabel is localized', () => {
  assert.equal(periodLabel('daily', true), 'Quotidienne');
  assert.equal(periodLabel('weekly', false), 'Weekly');
  assert.equal(periodLabel('seasonal', true), 'Saisonnière');
  assert.equal(periodLabel('unknown', false), 'Mission');
});

test('missionProgress caps the visible current value and detects completion', () => {
  const partial = missionProgress({ objective: { target: 3 }, progress: { current: 2 } });
  assert.equal(partial.current, 2);
  assert.equal(partial.rawCurrent, 2);
  assert.equal(partial.target, 3);
  assert.equal(partial.percent, 67);
  assert.equal(partial.complete, false);
  const done = missionProgress({ objective: { target: 3 }, progress: { current: 5, complete: true } });
  assert.equal(done.complete, true);
  assert.equal(done.current, 3);
  assert.equal(done.percent, 100);
});

test('challengeProgress uses the challenge target', () => {
  const progress = challengeProgress({ target: 5, progress: { current: 4 } });
  assert.equal(progress.percent, 80);
  assert.equal(progress.complete, false);
});

test('badgeState marks locked badges without an earned date', () => {
  assert.equal(badgeState({ key: 'first_review' }).locked, true);
  assert.equal(badgeState({ key: 'first_review', earnedAt: '2026-01-01' }).earned, true);
  assert.equal(badgeState({ key: 'first_review', earned: true }).locked, false);
});

test('nextStreakMilestone returns the next target and null after the last one', () => {
  assert.equal(nextStreakMilestone(3), 7);
  assert.equal(nextStreakMilestone(8), 30);
  assert.equal(nextStreakMilestone(30), 100);
  assert.equal(nextStreakMilestone(100), null);
});

test('date and number formatters tolerate bad input', () => {
  assert.equal(formatShortDate('', true), '');
  assert.equal(formatShortDate('not-a-date', true), '');
  assert.equal(formatNumber(1200, false), '1,200');
});
