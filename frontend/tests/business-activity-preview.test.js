const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');
const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;

function loadFeed(entries = [], loading = false, failed = false) {
  let stateIndex = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (initial) => {
      const index = stateIndex++;
      return [index === 0 ? entries : index === 2 ? loading : index === 5 ? failed : initial, () => {}];
    },
    useEffect: () => {},
    useRef: (initial) => ({ current: initial }),
  };
  const icon = () => null;
  const modules = {
    react,
    'react-native': { ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', Text: 'Text', View: 'View' },
    'lucide-react-native': { ArrowUpRight: icon, BriefcaseBusiness: icon, CalendarDays: icon, Camera: icon, Clock: icon, MapPin: icon, MessageCircle: icon, Package: icon, Tag: icon, Truck: icon },
    '../services/api': {},
    '../context/ThemeContext': { useTheme: () => ({ colors: { text: '#fff', muted: '#aaa', border: '#333' } }) },
  };
  const source = fs.readFileSync(path.join(__dirname, '../components/BusinessActivityFeed.js'), 'utf8');
  const code = babel.transformSync(source, { babelrc: false, configFile: false, plugins: [require.resolve('@babel/plugin-transform-modules-commonjs'), require.resolve('@babel/plugin-transform-react-jsx')] }).code;
  const moduleUnderTest = { exports: {} };
  vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports, require: (name) => modules[name] });
  return moduleUnderTest.exports;
}

test('activity preview groups repeated photos and retains the latest address and hours', () => {
  const { compactActivityEntries } = loadFeed();
  const entries = [
    { _id: 'photo-1', eventType: 'BUSINESS_MEDIA_UPDATED', eventAt: '2026-11-24T10:00:00Z' },
    { _id: 'address-1', eventType: 'BUSINESS_LOCATION_CHANGED' },
    { _id: 'photo-2', eventType: 'BUSINESS_MEDIA_UPDATED', eventAt: '2026-11-24T09:00:00Z' },
    { _id: 'event-1', eventType: 'BUSINESS_EVENT_CREATED' },
    { _id: 'address-2', eventType: 'BUSINESS_LOCATION_CHANGED' },
    { _id: 'photo-3', eventType: 'BUSINESS_MEDIA_UPDATED', eventAt: '2026-11-23T09:00:00Z' },
  ];
  assert.equal(Array.from(compactActivityEntries(entries), (entry) => entry._id).join(','), 'photo-1,address-1,event-1,photo-3');
  assert.equal(entries.length, 6);
});

test('initial activity view shows three items and a see-all action with supplied surface colors', () => {
  const entries = ['PRODUCT_CREATED', 'BUSINESS_LOCATION_CHANGED', 'SERVICE_CREATED', 'BUSINESS_EVENT_CREATED'].map((eventType, index) => ({ _id: String(index), eventType, snapshot: {}, eventAt: '2026-11-24T10:00:00Z' }));
  const feed = loadFeed(entries).default({ companyId: 'company', isFrench: false, onOpenLocation: () => {}, palette: { text: '#202823', muted: '#56635D', border: '#DCE4DE' } });
  assert.equal(feed.children[0].props.style.color, '#202823');
  assert.equal(feed.children[3].length, 3);
  assert.equal(feed.children[4].children[0].children[0], 'See all');
});

test('empty feeds are hidden while failed feeds show a retry action', () => {
  const empty = loadFeed().default({ companyId: 'company', isFrench: false });
  assert.equal(empty, null);
  const failed = loadFeed([], false, true).default({ companyId: 'company', isFrench: false });
  assert.equal(failed.children[2].children[0].children[0], 'Unable to load updates.');
  assert.equal(failed.children[2].children[1].children[0], 'Retry');
});

test('location and published event updates open their matching destination', () => {
  const entries = [
    { _id: 'location', eventType: 'BUSINESS_LOCATION_CHANGED', snapshot: { location: '12 Main St' } },
    { _id: 'event', eventType: 'BUSINESS_EVENT_CREATED', entityId: 'event-1', snapshot: { title: 'Opening' } },
    { _id: 'photo', eventType: 'BUSINESS_MEDIA_UPDATED', snapshot: {} },
  ];
  let locationOpened = 0;
  let eventOpened;
  const feed = loadFeed(entries).default({ companyId: 'company', isFrench: false, onOpenLocation: () => { locationOpened += 1; }, onOpenEvent: (entry) => { eventOpened = entry.entityId; } });
  const rows = feed.children[3];
  rows[0].props.onPress();
  rows[1].props.onPress();
  assert.equal(locationOpened, 1);
  assert.equal(eventOpened, 'event-1');
  assert.equal(rows[2].props.disabled, true);
});

test('all public storefront templates receive and render the activity section', () => {
  const screenSource = fs.readFileSync(path.join(__dirname, '../screens/CompanyDetailScreen.jsx'), 'utf8');
  const screen = parser.parse(screenSource, { sourceType: 'module', plugins: ['jsx'] });
  const templates = new Set();
  traverse(screen, {
    JSXOpeningElement(nodePath) {
      const name = nodePath.node.name.name;
      if (!['BeautyFashionProfileExperience', 'PublicRetailStorefront', 'PublicRestaurantMenuExperience'].includes(name)) return;
      const hasFeed = nodePath.node.attributes.some((attribute) => attribute.type === 'JSXAttribute' && attribute.name.name === 'activityFeed');
      if (hasFeed) templates.add(name);
    },
  });
  assert.deepEqual([...templates].sort(), ['BeautyFashionProfileExperience', 'PublicRestaurantMenuExperience', 'PublicRetailStorefront']);

  for (const file of ['BeautyFashionProfileExperience.js', 'PublicRetailStorefront.js', 'PublicRestaurantMenuExperience.js']) {
    const source = fs.readFileSync(path.join(__dirname, '../components', file), 'utf8');
    const component = parser.parse(source, { sourceType: 'module', plugins: ['jsx'] });
    let rendered = false;
    traverse(component, {
      JSXExpressionContainer(nodePath) {
        if (nodePath.node.expression.type === 'Identifier' && nodePath.node.expression.name === 'activityFeed') rendered = true;
      },
    });
    assert.equal(rendered, true, `${file} must render its activity section`);
  }
});

test('storefront activity sections follow their main catalog content', () => {
  const cases = [
    ['BeautyFashionProfileExperience.js', '{matchingServices.length ?'],
    ['PublicRetailStorefront.js', '<View style={styles.grid}>'],
    ['PublicRestaurantMenuExperience.js', '{!isLoading && !error && items.length > 0 ?'],
  ];
  for (const [file, catalog] of cases) {
    const source = fs.readFileSync(path.join(__dirname, '../components', file), 'utf8');
    assert.ok(source.indexOf(catalog) !== -1, `${file} must contain its catalog`);
    assert.ok(source.indexOf('{activityFeed}') > source.indexOf(catalog), `${file} must place updates after the catalog`);
  }
});

test('admin and app share rental detection, copy, and fallback vehicle photos', () => {
  const source = fs.readFileSync(path.join(__dirname, '../utils/vehicleRentalPresentation.js'), 'utf8');
  const code = babel.transformSync(source, {
    babelrc: false,
    configFile: false,
    plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
  }).code;
  const moduleUnderTest = { exports: {} };
  vm.runInNewContext(code, { module: moduleUnderTest, exports: moduleUnderTest.exports });
  const { VEHICLE_RENTAL_IMAGES, getVehicleRentalCardImage, getVehicleRentalKind, getVehicleRentalVocabulary, isVehicleRentalCompany } = moduleUnderTest.exports;
  const company = { name: 'Car Rental Solutions', description: 'Vehicles for every trip.' };

  assert.equal(isVehicleRentalCompany(company, []), true);
  assert.equal(getVehicleRentalKind(company, []), 'car');
  assert.equal(getVehicleRentalVocabulary('car').find, 'Find your perfect car');
  assert.equal(getVehicleRentalCardImage({ name: 'Dsss' }, 0, 'car'), VEHICLE_RENTAL_IMAGES[0]);
  assert.equal(getVehicleRentalCardImage({ imageSource: 'owner', image: '/uploads/car.jpg' }, 0, 'car'), '/uploads/car.jpg');
});