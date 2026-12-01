const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');

function renderAbout(file, company, navigation) {
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (initial) => [initial === null ? company : initial === true ? false : initial, () => {}],
    useCallback: (callback) => callback,
  };
  const icon = () => null;
  const modules = {
    react,
    'react-native': {
      View: 'View', Text: 'Text', TextInput: 'TextInput', ScrollView: 'ScrollView', TouchableOpacity: 'TouchableOpacity',
      ActivityIndicator: 'ActivityIndicator', Image: 'Image', ImageBackground: 'ImageBackground',
      StyleSheet: { create: (styles) => styles, absoluteFillObject: {} }, Linking: {}, Alert: {},
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@react-navigation/native': { useRoute: () => ({ params: {} }), useFocusEffect: () => {} },
    'lucide-react-native': { ArrowUpRight: icon, Globe: icon, Mail: icon, MapPin: icon, Phone: icon },
    '../services/api': {},
    '../env': { API_URL: 'https://api.example' },
    '../context/LanguageContext': { useLanguage: () => ({ t: (key, fallback) => fallback || key, language: 'en', activeLanguage: 'en' }) },
    '../utils/profileUtils': { resolveAvatarUri: (value) => value },
    '../utils/categoryLabels': { getCategoryLabel: (value) => value },
    '../components/ReportModal': { __esModule: true, default: 'ReportModal' },
  };
  const source = fs.readFileSync(path.join(__dirname, '../screens', file), 'utf8');
  const code = babel.transformSync(source, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs'), require.resolve('@babel/plugin-transform-react-jsx')] }).code;
  const moduleUnderTest = { exports: {} };
  vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, require: (name) => modules[name], console });
  return moduleUnderTest.exports.default({ companyId: 'company-1', navigation });
}

function findElements(node, predicate, result = []) {
  if (Array.isArray(node)) {
    node.forEach((child) => findElements(child, predicate, result));
  } else if (node && typeof node === 'object') {
    if (predicate(node)) result.push(node);
    findElements(node.children, predicate, result);
  }
  return result;
}

for (const file of ['AboutScreen.js', 'ProAboutScreen.js']) {
  test(`${file} opens the selected company's location from its address`, () => {
    const calls = [];
    const tree = renderAbout(file, { name: 'Business', location: '12 Main St', categoryIds: [] }, { navigate: (...args) => calls.push(args) });
    const address = findElements(tree, (node) => node.type?.name === 'InfoItem' && node.props.value === '12 Main St')[0];
    assert.ok(address);
    assert.equal(typeof address.props.onPress, 'function');
    address.props.onPress();
    assert.equal(calls[0][0], 'BusinessLocation');
    assert.equal(calls[0][1].companyId, 'company-1');
    const emptyActions = findElements(tree, (node) => node.type?.name === 'ActionButton');
    assert.equal(emptyActions.length, 0);
  });
}

test('address links stop the parent card action and leave unavailable addresses disabled', () => {
  const react = { createElement: (type, props, ...children) => ({ type, props: props || {}, children }) };
  const modules = {
    react,
    'react-native': { Text: 'Text', TouchableOpacity: 'TouchableOpacity' },
    'lucide-react-native': { MapPin: () => null },
  };
  const source = fs.readFileSync(path.join(__dirname, '../components/BusinessAddressLink.js'), 'utf8');
  const code = babel.transformSync(source, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs'), require.resolve('@babel/plugin-transform-react-jsx')] }).code;
  const moduleUnderTest = { exports: {} };
  vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, require: (name) => modules[name] });
  const AddressLink = moduleUnderTest.exports.default;
  let stopped = 0;
  let opened = 0;
  const link = AddressLink({ address: '12 Main St', isFrench: false, onPress: () => { opened += 1; } });
  link.props.onPress({ stopPropagation: () => { stopped += 1; } });
  assert.equal(stopped, 1);
  assert.equal(opened, 1);
  assert.match(link.props.accessibilityLabel, /View directions/);
  assert.equal(AddressLink({ address: 'Location unavailable' }).props.disabled, true);
  assert.equal(AddressLink({ address: '' }), null);
});