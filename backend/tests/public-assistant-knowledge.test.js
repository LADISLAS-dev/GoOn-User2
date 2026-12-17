const test = require('node:test');
const assert = require('node:assert/strict');

const {
  buildGoOnAppGuide,
  buildPublicAssistantContext,
  loadOpenPublicSlots,
  stripMarkdown,
} = require('../services/publicAssistantKnowledgeService');
const { normalizeBookingAssistantResult } = require('../services/aiBusinessSuiteService');

test('stripMarkdown removes bold, code and headings and keeps bullets', () => {
  const raw = '## Titre\n**Bonjour** `monde`\n* point un\n- point deux\n\n\nFin';
  const clean = stripMarkdown(raw);
  assert.equal(clean, 'Titre\nBonjour monde\n• point un\n• point deux\n\nFin');
});

test('stripMarkdown keeps plain text unchanged', () => {
  const plain = 'Ouvrez la fiche de l’entreprise et choisissez l’onglet Réservation.';
  assert.equal(stripMarkdown(plain), plain);
});

test('booking assistant result strips markdown from the answer', () => {
  const result = normalizeBookingAssistantResult({ answer: '**Important** : vendredi 16 h.', slotIds: [] }, []);
  assert.equal(result.answer, 'Important : vendredi 16 h.');
});

test('app guide lists client navigation, page tabs and assistant steps', () => {
  const guide = buildGoOnAppGuide();
  const tabs = guide.businessPage.tabs.map((tab) => tab.fr);
  assert.ok(tabs.includes('Réservation'));
  assert.ok(tabs.includes('Avis'));
  const menu = guide.home.sideMenu.map((item) => item.fr);
  assert.ok(menu.includes('Recherche'));
  assert.match(guide.businessPage.assistant.bookingSteps, /Prendre rendez-vous/);
  assert.ok(guide.rules.length >= 3);
});

test('public assistant context includes company data, booking slots, reviews and app guide', () => {
  const company = {
    name: '  La main d’Or ',
    description: 'Salon de coiffure',
    location: '12 rue Test',
    city: 'Arlington',
    country: 'USA',
    openingHours: 'Lun-Ven 9h-18h',
    phone: '+1 555 0100',
    website: 'https://example.com',
    services: [
      { name: 'Coupe', description: 'Coupe simple', price: 25 },
      { name: '', description: 'Sans nom' },
    ],
    bookingSettings: {
      enabled: true,
      timezone: 'America/Chicago',
      autoAccept: true,
      weekly: [
        { day: 0, closed: true },
        { day: 1, closed: false, open: '09:00', close: '17:00', breakStart: '12:00', breakEnd: '13:00' },
        { day: 2, closed: false, open: '09:00', close: '17:00' },
        { day: 3, closed: false, open: '09:00', close: '17:00' },
        { day: 4, closed: false, open: '09:00', close: '17:00' },
        { day: 5, closed: false, open: '09:00', close: '17:00' },
        { day: 6, closed: false, open: '09:00', close: '13:00' },
      ],
      deposit: { enabled: true, type: 'percent', value: 20, minAmount: 5, refundWindowHours: 24 },
    },
  };
  const context = buildPublicAssistantContext({
    company,
    businessTypeLabel: 'Beauté',
    products: [{ name: 'Shampoing', category: 'Soin', priceMinor: 1500, currency: 'usd' }],
    reviews: [
      { rating: 5, comment: 'Très bien', businessResponse: 'Merci' },
      { rating: 4, comment: '' },
    ],
    ratingSummary: { total: 2, likes: 2, averageRating: 4.5 },
    slots: [{ id: 's1', start: '2026-12-20T15:00:00.000Z', end: '', date: '2026-12-20', weekday: 'sunday' }],
  });
  assert.equal(context.business.name, 'La main d’Or');
  assert.equal(context.business.address, '12 rue Test, Arlington, USA');
  assert.equal(context.business.services.length, 1);
  assert.equal(context.business.services[0].price, 25);
  assert.equal(context.business.menu[0].price, 15);
  assert.equal(context.business.menu[0].currency, 'USD');
  assert.equal(context.booking.enabled, true);
  assert.equal(context.booking.autoAccept, true);
  assert.equal(context.booking.deposit.value, 20);
  assert.equal(context.booking.weeklySchedule.length, 7);
  assert.equal(context.booking.weeklySchedule[0], 'sunday: closed');
  assert.equal(context.booking.weeklySchedule[1], 'monday: 09:00-17:00 (break 12:00-13:00)');
  assert.equal(context.booking.nextOpenSlots.length, 1);
  assert.equal(context.reviews.averageRating, 4.5);
  assert.equal(context.reviews.recent.length, 1);
  assert.equal(context.reviews.recent[0].businessResponse, 'Merci');
  assert.ok(context.appGuide.businessPage);
});

test('public assistant context keeps booking empty when booking is disabled', () => {
  const context = buildPublicAssistantContext({
    company: { name: 'Boutique', bookingSettings: { enabled: false } },
  });
  assert.deepEqual(context.booking, { enabled: false });
  assert.equal(context.business.bookingSettings !== undefined, false);
});

test('open slots loader returns an empty list when booking is disabled', async () => {
  const company = { bookingSettings: { enabled: false } };
  assert.deepEqual(await loadOpenPublicSlots({ company }), []);
});
