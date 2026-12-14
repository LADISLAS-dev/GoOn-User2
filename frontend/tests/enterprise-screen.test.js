const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/enterpriseFormat.js'), 'utf8');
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
  clampPercent,
  formatMoneyMinor,
  formatNumber,
  formatShortDate,
  goalPercent,
  safeArray,
  segmentLabel,
  timelineTitle,
} = moduleUnderTest.exports;

const screenSource = fs.readFileSync(path.join(__dirname, '../screens/EnterpriseScreen.js'), 'utf8');
const serviceSource = fs.readFileSync(path.join(__dirname, '../services/enterpriseApi.js'), 'utf8');
const navigatorSource = fs.readFileSync(path.join(__dirname, '../navigation/AppNavigator.js'), 'utf8');
const profileSource = fs.readFileSync(path.join(__dirname, '../screens/ProfileScreen.js'), 'utf8');

test('enterprise percentages are bounded and tolerate missing goals', () => {
  assert.equal(clampPercent(-10), 0);
  assert.equal(clampPercent(42.5), 42.5);
  assert.equal(clampPercent(120), 100);
  assert.equal(clampPercent('invalid'), 0);
  assert.equal(goalPercent({ currentValue: 5, targetValue: 10 }), 50);
  assert.equal(goalPercent({ currentValue: 20, targetValue: 10 }), 100);
  assert.equal(goalPercent({ currentValue: 5, targetValue: 0 }), 0);
  assert.equal(goalPercent(null), 0);
});

test('enterprise display helpers format money, dates and history safely', () => {
  assert.match(formatMoneyMinor(129900), /1[\s\u202f]299,00/);
  assert.equal(formatMoneyMinor(undefined), '—');
    assert.match(formatNumber(1200), /^1\s?200$/);
  assert.equal(formatShortDate('not-a-date'), '');
  assert.equal(formatShortDate(''), '');
  assert.equal(timelineTitle({ type: 'order', title: 'Commande 42' }), 'Commande · Commande 42');
  assert.equal(timelineTitle({ type: 'reward' }), 'Récompense');
  assert.equal(timelineTitle({ type: 'unknown' }), 'Activité');
  assert.equal(segmentLabel('at_risk'), 'À reconquérir');
  assert.equal(segmentLabel('unknown'), 'Client');
  assert.equal(safeArray(null).length, 0);
  assert.equal(safeArray([1]).length, 1);
});

test('mobile enterprise screen exposes every requested section and never executes a proposal', () => {
  for (const label of [
    'Mon évolution', 'Mes objectifs', 'Mes statistiques', 'Mon score', 'Mes badges',
    'Mon IA', 'Mes conseils', 'Mes habitudes', 'Mon portefeuille', 'Mon historique complet',
  ]) {
    assert.ok(screenSource.includes(label), `Missing section: ${label}`);
  }
  assert.match(screenSource, /useFocusEffect/);
  assert.match(screenSource, /RefreshControl/);
  assert.match(screenSource, /askEnterpriseCopilot/);
  assert.match(screenSource, /Aucune proposition n’est exécutée automatiquement/);
  assert.doesNotMatch(screenSource, /\/run|executeWorkflow|autoExecute:\s*true/);
});

test('mobile enterprise service uses only the authenticated /enterprise/me endpoints', () => {
  for (const endpoint of [
    "'/enterprise/me/360'",
    "'/enterprise/me/copilot'",
    "'/enterprise/me/goals'",
    "'/enterprise/me/goals/sync'",
    "'/enterprise/me/export'",
  ]) {
    assert.ok(serviceSource.includes(endpoint), `Missing endpoint: ${endpoint}`);
  }
  assert.match(serviceSource, /from '\.\/api'/);
  assert.match(serviceSource, /\{ question: String\(question \|\| ''\)\.trim\(\) \}/);
  assert.match(serviceSource, /\['json', 'csv', 'pdf'\]/);
});

test('navigator registers Enterprise and Profile opens it', () => {
  assert.match(navigatorSource, /import EnterpriseScreen from "\.\.\/screens\/EnterpriseScreen"/);
  assert.match(navigatorSource, /name="Enterprise"\s+component=\{EnterpriseScreen\}/);
  assert.match(profileSource, /navigation\.navigate\('Enterprise'\)/);
  assert.match(profileSource, /Mon évolution/);
});
