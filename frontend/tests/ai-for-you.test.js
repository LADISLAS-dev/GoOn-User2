const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/aiFormat.js'), 'utf8');
const code = babel.transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
}).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, Intl, Date, Number, Math, String, Array, Boolean });
const { confidenceLabel, groupRecommendations, kindLabel, safeReason } = moduleUnderTest.exports;

test('confidenceLabel converts a ratio to a percentage', () => {
  assert.equal(confidenceLabel(0.72, true), 'Confiance 72 %');
  assert.equal(confidenceLabel(0.72, false), 'Confidence 72%');
  assert.equal(confidenceLabel(null, true), 'Confiance inconnue');
});

test('kindLabel is localized and tolerates unknown kinds', () => {
  assert.equal(kindLabel('reward', true), 'Récompenses');
  assert.equal(kindLabel('reward', false), 'Rewards');
  assert.equal(kindLabel('unknown', true), 'Suggestions');
});

test('groupRecommendations groups by kind in stable order', () => {
  const groups = groupRecommendations([
    { kind: 'product', title: 'A' },
    { kind: 'business', title: 'B' },
    { kind: 'product', title: 'C' },
  ]);
  assert.deepEqual([...groups].map((group) => group.kind), ['business', 'product']);
  assert.equal(groups[1].items.length, 2);
});

test('safeReason returns a bounded reason and a fallback', () => {
  assert.equal(safeReason({ reason: '  Parce que  ' }), 'Parce que');
  assert.ok(safeReason({}).includes('activité GoOn'));
});
