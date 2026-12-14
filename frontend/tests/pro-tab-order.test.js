const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

const source = fs.readFileSync(path.join(__dirname, '../navigation/MainTabs/ProCustomTabBar.js'), 'utf8');
const compiled = babel.transformSync(source, {
  babelrc: false,
  configFile: false,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs'), require.resolve('@babel/plugin-transform-react-jsx')],
}).code;
const moduleUnderTest = { exports: {} };
const mocks = {
  react: {},
  'react-native': { StyleSheet: { create: (styles) => styles }, Platform: { select: () => ({}) } },
  'react-native-safe-area-context': {},
  '../../context/NotificationContext': {},
  '../../context/LanguageContext': {},
  '../../context/UserContext': {},
  '../../components/AuthPromptModal': {},
  'lucide-react-native': new Proxy({}, { get: () => () => null }),
};
vm.runInNewContext(compiled, { module: moduleUnderTest, exports: moduleUnderTest.exports, require: (name) => mocks[name] });
const { orderProfessionalTabs } = moduleUnderTest.exports;

test('primary tabs precede configured modules without changing the route list', () => {
  const names = ['About', 'Inventory', 'Messages', 'CompanyHome', 'Tasks', 'Booking'];
  const routes = names.map((name) => ({ name }));
  const sorted = orderProfessionalTabs(routes, [{ screen: 'Tasks' }, { screen: 'Inventory' }, { screen: 'Messages' }]);
  assert.equal(Array.from(sorted, (route) => route.name).join(','), 'CompanyHome,Booking,Messages,About,Tasks,Inventory');
  assert.deepEqual(routes.map((route) => route.name), names);
});

test('missing optional tabs are not introduced', () => {
  const sorted = orderProfessionalTabs([{ name: 'About' }, { name: 'CompanyHome' }, { name: 'Inventory' }], []);
  assert.equal(Array.from(sorted, (route) => route.name).join(','), 'CompanyHome,About,Inventory');
});

test('job listings remain easy to find next to company home', () => {
  const routes = [{ name: 'Messages' }, { name: 'MarketplaceListings' }, { name: 'CompanyHome' }, { name: 'Booking' }];
  assert.equal(Array.from(orderProfessionalTabs(routes, []), (route) => route.name).join(','), 'CompanyHome,MarketplaceListings,Booking,Messages');
});