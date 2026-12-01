const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeAppointmentRentalDetails, normalizeAppointmentServiceSelections, priceAppointmentServiceSelections } = require('../services/appointmentSelectionService');

test('appointment requests normalize multiple selected services', () => {
  assert.deepEqual(normalizeAppointmentServiceSelections([
    { _id: 'service-1', name: 'Long-term rental', category: 'Rentals', price: null },
    { serviceId: 'service-2', name: 'Vehicle delivery', categoryId: 'delivery', price: '25' },
  ]), [
    { serviceId: 'service-1', name: 'Long-term rental', quantity: 1, categoryId: '', category: 'Rentals', price: null, selectedImage: '' },
    { serviceId: 'service-2', name: 'Vehicle delivery', quantity: 1, categoryId: 'delivery', category: '', price: 25, selectedImage: '' },
  ]);
});

test('appointment requests retain the legacy single-service payload and reject invalid selections', () => {
  assert.equal(normalizeAppointmentServiceSelections([], { name: 'Oil change' })[0].name, 'Oil change');
  assert.throws(() => normalizeAppointmentServiceSelections([{ name: '' }]), { status: 400 });
  assert.throws(() => normalizeAppointmentServiceSelections(Array.from({ length: 13 }, (_, index) => ({ name: `Service ${index}` }))), { status: 400 });
  assert.throws(() => normalizeAppointmentServiceSelections([{ name: 'Rental', quantity: 11 }]), { status: 400 });
});

test('appointment payment totals use company prices and selected quantities', () => {
  const selections = normalizeAppointmentServiceSelections([
    { serviceId: 'service-1', name: 'Consultation', price: 1 },
    { serviceId: 'service-2', name: 'Treatment', quantity: 2, price: 1 },
  ]);
  const priced = priceAppointmentServiceSelections(selections, [
    { _id: 'service-1', price: 123 },
    { _id: 'service-2', price: 45.5 },
  ]);

  assert.equal(priced.totalMinor, 21400);
  assert.deepEqual(priced.selections.map(({ price }) => price), [123, 45.5]);
  assert.throws(() => priceAppointmentServiceSelections(selections, [{ _id: 'service-1', price: 1 }]), { status: 400 });
});

test('vehicle rental payment totals multiply the stored daily rates by rental duration', () => {
  const selections = normalizeAppointmentServiceSelections([
    { serviceId: 'vehicle-1', name: 'Sedan', price: 1 },
  ]);
  const priced = priceAppointmentServiceSelections(selections, [{ _id: 'vehicle-1', name: 'Sedan', price: 120 }], 3);
  assert.equal(priced.totalMinor, 36000);
  assert.throws(() => priceAppointmentServiceSelections(selections, [{ _id: 'vehicle-1', price: 120 }], 0), { status: 400 });
});

test('vehicle rental details require a later return and bound the rental duration', () => {
  const rental = normalizeAppointmentRentalDetails({
    pickupAt: '2026-12-01T10:00:00.000Z',
    returnAt: '2026-12-04T10:00:00.000Z',
    pickupLocation: 'Airport terminal',
  });
  assert.equal(rental.rentalDays, 3);
  assert.equal(rental.pickupLocation, 'Airport terminal');
  assert.throws(() => normalizeAppointmentRentalDetails({ pickupAt: '2026-12-02', returnAt: '2026-12-01' }), { status: 400 });
  assert.throws(() => normalizeAppointmentRentalDetails({ pickupAt: '2026-01-01', returnAt: '2027-02-01' }), { status: 400 });
});