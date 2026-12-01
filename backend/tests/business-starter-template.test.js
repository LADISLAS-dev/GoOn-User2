const test = require('node:test');
const assert = require('node:assert/strict');

const { getBusinessStarterTemplate } = require('../services/businessStarterTemplateService');
const { BUSINESS_TYPES } = require('../services/businessTypeService');

test('every catalog business type receives a tailored starter template', () => {
  const fallback = getBusinessStarterTemplate({ businessTypeId: 'unknown', language: 'en' });
  for (const businessType of BUSINESS_TYPES) {
    const template = getBusinessStarterTemplate({ businessTypeId: businessType.key, language: 'en' });
    assert.notEqual(template.description, fallback.description, businessType.key);
    assert.equal(template.services.length, 3, businessType.key);
    assert.ok(template.carouselImages.length, businessType.key);
    assert.ok(template.services.every((service) => service.name && service.description && service.image), businessType.key);
  }
});

test('restaurant starter template contains a description, media, and editable services', () => {
  const template = getBusinessStarterTemplate({ businessTypeId: '2', language: 'fr' });

  assert.match(template.description, /cuisine|plats/i);
  assert.equal(template.carouselImages.length, 1);
  assert.equal(template.galleryImages.length, 2);
  assert.equal(template.services.length, 3);
  assert.ok(template.services.every((service) => service.name && service.description));
  assert.ok(template.services.every((service) => !Object.hasOwn(service, 'price')));
});

test('starter template uses AI-selected services without duplicating examples', () => {
  const template = getBusinessStarterTemplate({
    businessTypeId: '8',
    language: 'en',
    selectedServices: [
      { name: 'Airport pickup', description: 'Vehicle delivery at the airport.', category: 'Airport transfer', price: 99 },
    ],
  });

  assert.deepEqual(template.services, [
    { name: 'Airport pickup', description: 'Vehicle delivery at the airport.', category: 'Airport transfer', image: template.carouselImages[0], imageSource: 'industry-template' },
  ]);
  assert.equal(template.carouselImages.length, 1);
});

test('starter images match education, property, agriculture, retail, pet, cleaning, and garden categories', () => {
  const expectedPhotoIds = {
    '5': ['photo-1503676260728-1c00da094a0b', 'photo-1427504494785-3a9ca7044f45', 'photo-1509062522246-3755977927d7'],
    '7': ['photo-1600596542815-ffad4c1539a9', 'photo-1600607687939-ce8a6c25118c', 'photo-1600585154340-be6161a56a0c'],
    '13': ['photo-1500382017468-9049fed747ef', 'photo-1499529112087-3cb3b73cec95', 'photo-1500937386664-56d1dfef3854'],
    '15': ['photo-1441986300917-64674bd600d8', 'photo-1472851294608-062f824d29cc', 'photo-1556742049-0cfed4f6a45d'],
    '26': ['photo-1543466835-00a7907e9de1', 'photo-1534361960057-19889db9621e', 'photo-1517849845537-4d257902454a'],
    '34': ['photo-1581578731548-c64695cc6952', 'photo-1527515637462-cff94eecc1ac', 'photo-1585421514284-efb74c2b69ba'],
    '35': ['photo-1416879595882-3373a0480b5b', 'photo-1558618666-fcd25c85cd64', 'photo-1466692476868-aef1dfb1e735'],
  };

  Object.entries(expectedPhotoIds).forEach(([businessTypeId, photoIds]) => {
    const template = getBusinessStarterTemplate({ businessTypeId, language: 'en' });
    assert.ok(template.carouselImages[0].includes(photoIds[0]), businessTypeId);
    assert.ok(template.services.every((service, index) => service.image.includes(photoIds[index])), businessTypeId);
  });
});

test('unknown business types get a safe generic starter template', () => {
  const template = getBusinessStarterTemplate({ businessTypeId: 'unknown', language: 'en' });

  assert.equal(template.services.length, 3);
  assert.match(template.description, /professional services/i);
});

test('glacier starter template provides unpublished ice-cream menu examples without prices', () => {
  const template = getBusinessStarterTemplate({
    businessTypeId: '2',
    companyName: 'Glacier',
    language: 'fr',
  });

  assert.equal(template.menuSuggestions.length, 3);
  assert.match(template.menuSuggestions[0].name, /glace/i);
  assert.ok(template.menuSuggestions.every((item) => item.imageUrl && item.description && !Object.hasOwn(item, 'price')));
});
