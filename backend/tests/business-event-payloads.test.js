const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildAppointmentCreatedEvent,
  buildMessageReceivedEvent,
  buildOrderBusinessEvent,
  buildReviewCreatedEvent,
} = require('../services/businessEventPayloads');

test('order event payloads distinguish creation from completion without customer data', () => {
  const order = {
    _id: 'order-1', companyId: 'company-1', createdBy: null, orderNumber: 'SO-1',
    channel: 'restaurant_app', fulfillmentType: 'takeaway', totalMinor: 1200, currency: 'XOF',
    customer: { name: 'Private customer', phone: '+10000000' }, lines: [{ productName: 'Meal' }],
  };
  const created = buildOrderBusinessEvent('ORDER_CREATED', order);
  assert.equal(created.eventType, 'ORDER_CREATED');
  assert.equal(created.userId, null);
  assert.equal(created.metadata.lineCount, 1);
  assert.equal(created.metadata.totalMinor, 1200);
  assert.equal(created.metadata.customer, undefined);
  assert.equal(created.metadata.phone, undefined);
  const completed = buildOrderBusinessEvent('ORDER_COMPLETED', order, 'staff-1');
  assert.equal(completed.eventType, 'ORDER_COMPLETED');
  assert.equal(completed.userId, 'staff-1');
  assert.equal(completed.metadata.totalMinor, undefined);
  assert.deepEqual(completed.metadata.products, []);
  assert.equal(created.metadata.products, undefined);
});

test('appointment and message event payloads exclude private content', () => {
  const appointment = buildAppointmentCreatedEvent({
    _id: 'appointment-1', companyId: 'company-1', senderId: 'user-1', receiverId: 'owner-1',
    message: 'private details', date: 'private date', serviceSelections: [{}, {}],
  });
  assert.equal(appointment.metadata.serviceCount, 2);
  assert.equal(appointment.metadata.recipientUserId, 'owner-1');
  assert.equal(appointment.metadata.message, undefined);
  assert.equal(appointment.metadata.date, undefined);

  const message = buildMessageReceivedEvent({
    _id: 'message-1', companyId: 'company-1', senderId: 'user-1', text: 'private message', attachmentUrl: '/private/file',
  }, 'owner-1');
  assert.equal(message.metadata.messageId, 'message-1');
  assert.equal(message.metadata.recipientUserId, 'owner-1');
  assert.equal(message.metadata.hasAttachment, true);
  assert.equal(message.metadata.text, undefined);
  assert.equal(message.metadata.attachmentUrl, undefined);
});

test('review event payload contains rating signals but never the private comment', () => {
  const review = buildReviewCreatedEvent({
    _id: 'review-1', companyId: 'company-1', reviewerId: 'user-1', reviewedUserId: 'owner-1',
    appointmentId: 'appointment-1', liked: true, rating: 5, comment: 'private feedback',
  });
  assert.equal(review.eventType, 'REVIEW_CREATED');
  assert.equal(review.metadata.rating, 5);
  assert.equal(review.metadata.comment, undefined);
});
