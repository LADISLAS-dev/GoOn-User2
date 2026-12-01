const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../utils/businessContact.js'), 'utf8');
const code = babel.transformSync(source, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')] }).code;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, Date });
const { getBusinessContactErrors, appendBusinessHours } = moduleUnderTest.exports;

test('optional contacts accept valid international telephone numbers and email', () => {
  assert.equal(Object.keys(getBusinessContactErrors({ phone: '', email: '' })).length, 0);
  assert.equal(Object.keys(getBusinessContactErrors({ phone: '+1 (817) 555-0123', email: 'contact@example.com' })).length, 0);
});

test('invalid new contact details are rejected while unchanged legacy data is preserved', () => {
  const invalid = getBusinessContactErrors({ phone: '123', email: 'contact@' });
  assert.equal(invalid.phone, 'invalidPhone');
  assert.equal(invalid.email, 'invalidEmail');
  assert.equal(Object.keys(getBusinessContactErrors({ phone: '123', email: 'contact@' }, { phone: '123', email: 'contact@' })).length, 0);
});

test('guided hours preserve existing text and support closed days and overnight periods', () => {
  const start = new Date(2000, 0, 1, 21, 0);
  const end = new Date(2000, 0, 1, 2, 30);
  assert.equal(appendBusinessHours('Existing', [0, 4], start, end, false, false).value, 'Existing\nMon, Fri: 21:00 - 02:30');
  assert.equal(appendBusinessHours('', [6], start, end, true, true).value, 'Dim: Fermé');
  assert.equal(appendBusinessHours('', [], start, end, false, false).error, 'noDays');
  assert.equal(appendBusinessHours('', [0], start, start, false, false).error, 'sameTime');
  assert.equal(appendBusinessHours('x'.repeat(175), [0], start, end, false, false).error, 'tooLong');
});