const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AUDIENCES,
  createMerchantCampaignService,
  normalizeCampaignInput,
  resolveCampaignStatus,
} = require('../services/merchantCampaignService');
const {
  createMerchantNotificationService,
  normalizeKeys,
} = require('../services/merchantNotificationService');

const NOW = new Date('2026-12-11T12:00:00.000Z');
const now = () => NOW;
const ids = {
  alice: '507f1f77bcf86cd799439101',
  bob: '507f1f77bcf86cd799439102',
  cara: '507f1f77bcf86cd799439103',
  dan: '507f1f77bcf86cd799439104',
  eve: '507f1f77bcf86cd799439105',
  finn: '507f1f77bcf86cd799439106',
  userAlice: '507f1f77bcf86cd799439201',
  userBob: '507f1f77bcf86cd799439202',
  userCara: '507f1f77bcf86cd799439203',
  userDan: '507f1f77bcf86cd799439204',
  company: '507f1f77bcf86cd799439001',
  campaign: '507f1f77bcf86cd799439301',
};

function rowsQuery(rows) {
  const query = {
    select() { return query; },
    sort() { return query; },
    skip() { return query; },
    limit() { return query; },
    lean: async () => rows,
  };
  return query;
}

function singleQuery(row) {
  const query = {
    select() { return query; },
    lean: async () => row,
  };
  return query;
}

function baseData() {
  const customers = [
    { _id: ids.alice, name: 'Alice Martin', email: 'alice@example.com', phone: '', createdAt: new Date('2026-12-05T10:00:00Z') },
    { _id: ids.bob, name: 'Bob Diallo', email: 'bob@example.com', phone: '555-0102', createdAt: new Date('2026-01-10T10:00:00Z') },
    { _id: ids.cara, name: 'Cara Ndiaye', email: 'cara@example.com', phone: '555-0103', createdAt: new Date('2026-01-12T10:00:00Z') },
    { _id: ids.dan, name: 'Dan Petit', email: 'dan@example.com', phone: '555-0104', createdAt: new Date('2026-02-12T10:00:00Z') },
    { _id: ids.eve, name: 'Eve Sans Contact', email: '', phone: '', createdAt: new Date('2026-03-12T10:00:00Z') },
    { _id: ids.finn, name: 'Finn Sans Compte', email: 'finn@example.com', phone: '555-0106', createdAt: new Date('2026-03-12T10:00:00Z') },
  ];
  const users = [
    { _id: ids.userAlice, name: 'Alice Martin', email: 'alice@example.com' },
    { _id: ids.userBob, name: 'Bob Diallo', email: 'bob@example.com' },
    { _id: ids.userCara, name: 'Cara Ndiaye', email: 'cara@example.com' },
    { _id: ids.userDan, name: 'Dan Petit', email: 'dan@example.com' },
  ];
  const orders = [
    { _id: 'o1', customerId: ids.alice, customer: { email: 'alice@example.com' }, paidMinor: 2000, paymentStatus: 'paid', status: 'fulfilled', createdAt: new Date('2026-12-06T10:00:00Z') },
    { _id: 'o2', customerId: ids.bob, customer: { email: 'bob@example.com' }, paidMinor: 3000, paymentStatus: 'paid', status: 'fulfilled', createdAt: new Date('2026-11-01T10:00:00Z') },
    { _id: 'o3', customerId: ids.bob, customer: { email: 'bob@example.com' }, paidMinor: 4000, paymentStatus: 'paid', status: 'fulfilled', createdAt: new Date('2026-11-15T10:00:00Z') },
    { _id: 'o4', customerId: ids.cara, customer: { email: 'cara@example.com' }, paidMinor: 5000, paymentStatus: 'paid', status: 'fulfilled', createdAt: new Date('2026-08-01T10:00:00Z') },
    { _id: 'o5', customerId: ids.finn, customer: { email: 'finn@example.com' }, paidMinor: 1000, paymentStatus: 'paid', status: 'fulfilled', createdAt: new Date('2026-10-01T10:00:00Z') },
  ];
  const appointments = [
    { _id: 'a1', senderId: ids.userBob, status: 'accepted', createdAt: new Date('2026-11-20T10:00:00Z') },
  ];
  const loyalty = [
    { userId: ids.userBob, pointsBalance: 2500 },
    { userId: ids.userCara, pointsBalance: 6000 },
  ];
  const rewards = [{ userId: ids.userDan }];
  return { customers, users, orders, appointments, loyalty, rewards };
}

function campaignModel(overrides = {}) {
  return {
    create: async (doc) => ({ _id: ids.campaign, ...doc }),
    findOne: () => singleQuery(null),
    findOneAndUpdate: () => singleQuery(null),
    findByIdAndUpdate: () => singleQuery(null),
    find: () => rowsQuery([]),
    countDocuments: async () => 0,
    ...overrides,
  };
}

function makeService(overrides = {}) {
  const data = baseData();
  const calls = { notify: [] };
  const notify = overrides.notify || (async (payload) => { calls.notify.push(payload); });
  const service = createMerchantCampaignService({
    customers: { find: () => rowsQuery(overrides.customers || data.customers) },
    salesOrders: { find: () => rowsQuery(overrides.orders || data.orders) },
    appointments: { find: () => rowsQuery(overrides.appointments || data.appointments) },
    users: { find: () => rowsQuery(overrides.users || data.users) },
    loyaltyAccounts: { find: () => rowsQuery(overrides.loyalty || data.loyalty) },
    rewardsAccounts: { find: () => rowsQuery(overrides.rewards || data.rewards) },
    campaigns: overrides.campaigns || campaignModel(),
    notifications: { notify },
    now,
  });
  return { service, calls };
}

test('campaign input validation rejects invalid fields', () => {
  assert.throws(() => normalizeCampaignInput({ name: 'a', messageTitle: 'Titre', messageBody: 'Corps du message', audience: 'all' }), /nom/);
  assert.throws(() => normalizeCampaignInput({ name: 'Campagne', messageTitle: 'Titre', messageBody: 'Corps du message', audience: 'vip' }), /Audience/);
  assert.throws(() => normalizeCampaignInput({ name: 'Campagne', messageTitle: '', messageBody: 'Corps du message', audience: 'all' }), /titre/);
  assert.throws(() => normalizeCampaignInput({ name: 'Campagne', messageTitle: 'Titre', messageBody: 'Corps du message', audience: 'all', scheduledAt: 'not-a-date' }), /date/);
  assert.throws(() => normalizeCampaignInput({ name: 'Campagne', messageTitle: 'Titre', messageBody: 'Corps du message', audience: 'all', budgetMinor: -5 }), /budget/);
  assert.throws(() => normalizeCampaignInput({ name: 'Campagne', messageTitle: 'Titre', messageBody: 'Corps du message', audience: 'all', durationDays: 0 }), /durée/);
  const normalized = normalizeCampaignInput({ name: ' Campagne ', messageTitle: ' Titre ', messageBody: ' Corps ', audience: 'GOLD', scheduledAt: '2026-12-20T09:00:00Z', durationDays: '3', budgetMinor: '500', currency: 'eur' });
  assert.equal(normalized.name, 'Campagne');
  assert.equal(normalized.audience, 'gold');
  assert.equal(normalized.durationDays, 3);
  assert.equal(normalized.budgetMinor, 500);
  assert.equal(normalized.currency, 'EUR');
  assert.equal(resolveCampaignStatus({ scheduledAt: normalized.scheduledAt }, NOW), 'scheduled');
  assert.equal(resolveCampaignStatus({ scheduledAt: null }, NOW), 'draft');
});

test('audience all counts contactable customers and excludes customers without a linked user from reach', async () => {
  const { service } = makeService();
  const result = await service.estimateAudience({ companyId: ids.company, audience: 'all' });
  assert.equal(result.audience, 'all');
  assert.equal(result.total, 5);
  assert.equal(result.reachable, 4);
  assert.deepEqual(result.users.map((user) => user.name).sort(), ['Alice Martin', 'Bob Diallo', 'Cara Ndiaye', 'Dan Petit']);
  assert.ok(result.users.every((user) => user.userId && user.customerId));
});

test('audience rules new, loyal, inactive, gold, platinum and rewards are applied', async () => {
  const { service } = makeService();
  const expected = { new: ['Alice Martin'], loyal: ['Bob Diallo'], inactive: ['Cara Ndiaye'], gold: ['Bob Diallo'], platinum: ['Cara Ndiaye'], rewards: ['Dan Petit'] };
  for (const [audience, names] of Object.entries(expected)) {
    const result = await service.estimateAudience({ companyId: ids.company, audience });
    assert.equal(result.reachable, names.length, `${audience} reachable`);
    assert.deepEqual(result.users.map((user) => user.name), names, `${audience} users`);
  }
  assert.deepEqual(AUDIENCES, ['all', 'new', 'loyal', 'inactive', 'gold', 'platinum', 'rewards']);
});

test('preview returns audience size, sample capped at five and segment counts', async () => {
  const { service } = makeService();
  const preview = await service.previewCampaign({ companyId: ids.company, audience: 'all' });
  assert.equal(preview.audienceSize, 4);
  assert.equal(preview.reachable, 4);
  assert.equal(preview.sample.length, 4);
  assert.deepEqual(Object.keys(preview.segments).sort(), [...AUDIENCES].sort());
  assert.equal(preview.segments.new, 1);
  assert.equal(preview.segments.gold, 1);
  await assert.rejects(() => service.estimateAudience({ companyId: 'invalid', audience: 'all' }), /invalide/);
});

test('createCampaign schedules a future campaign and stores the reachable target', async () => {
  let created;
  const { service } = makeService({ campaigns: campaignModel({ create: async (doc) => { created = doc; return { _id: ids.campaign, ...doc }; } }) });
  const campaign = await service.createCampaign({
    companyId: ids.company,
    actorId: ids.userAlice,
    input: { name: 'Noël', messageTitle: 'Offre', messageBody: 'Profitez de -20 %', audience: 'loyal', scheduledAt: '2026-12-20T09:00:00Z' },
  });
  assert.equal(campaign.status, 'scheduled');
  assert.equal(created.status, 'scheduled');
  assert.equal(created.stats.targeted, 1);
  assert.equal(created.companyId.toString(), ids.company);
});

test('createCampaign keeps an unscheduled campaign in draft', async () => {
  const { service } = makeService();
  const campaign = await service.createCampaign({
    companyId: ids.company,
    actorId: ids.userAlice,
    input: { name: 'Brouillon', messageTitle: 'Titre', messageBody: 'Corps du message', audience: 'all' },
  });
  assert.equal(campaign.status, 'draft');
  assert.equal(campaign.stats.targeted, 4);
});

test('updateCampaign refuses a sent campaign and updates a draft audience', async () => {
  const sentModel = campaignModel({ findOne: () => singleQuery({ _id: ids.campaign, status: 'sent', audience: 'all', stats: {} }) });
  const sentService = makeService({ campaigns: sentModel }).service;
  await assert.rejects(() => sentService.updateCampaign({ companyId: ids.company, campaignId: ids.campaign, input: { name: 'Nouveau nom' } }), /ne peut plus/);

  let update;
  const draftModel = campaignModel({
    findOne: () => singleQuery({ _id: ids.campaign, status: 'draft', audience: 'all', stats: { targeted: 4 } }),
    findOneAndUpdate: (filter, payload) => { update = payload; return singleQuery({ _id: ids.campaign, ...payload.$set }); },
  });
  const draftService = makeService({ campaigns: draftModel }).service;
  const updated = await draftService.updateCampaign({ companyId: ids.company, campaignId: ids.campaign, input: { audience: 'gold', name: 'Clients Gold' } });
  assert.equal(updated.audience, 'gold');
  assert.equal(update.$set.stats.targeted, 1);
});

test('cancelCampaign rejects a sent campaign and cancels a draft', async () => {
  const sentService = makeService({ campaigns: campaignModel({
    findOneAndUpdate: () => singleQuery(null),
    findOne: () => singleQuery({ _id: ids.campaign, status: 'sent' }),
  }) }).service;
  await assert.rejects(() => sentService.cancelCampaign({ companyId: ids.company, campaignId: ids.campaign }), /ne peut plus/);

  const draftService = makeService({ campaigns: campaignModel({
    findOneAndUpdate: (filter, payload) => singleQuery({ _id: ids.campaign, ...payload.$set }),
  }) }).service;
  const cancelled = await draftService.cancelCampaign({ companyId: ids.company, campaignId: ids.campaign });
  assert.equal(cancelled.status, 'cancelled');
});

test('sendCampaign counts successes and failures and never throws for one recipient', async () => {
  const { service, calls } = makeService({
    notify: async (payload) => {
      calls.notify.push(payload);
      if (payload.receiver._id === ids.userBob) throw new Error('push rejected');
    },
    campaigns: campaignModel({
      findOne: () => singleQuery({ _id: ids.campaign, companyId: ids.company, status: 'draft', audience: 'all', messageTitle: 'Offre', messageBody: 'Corps' }),
      findOneAndUpdate: () => singleQuery({ _id: ids.campaign, status: 'sending' }),
      findByIdAndUpdate: (id, payload) => singleQuery({ _id: id, ...payload.$set }),
    }),
  });
  const result = await service.sendCampaign({ companyId: ids.company, campaignId: ids.campaign, actorId: ids.userAlice });
  assert.equal(result.targeted, 4);
  assert.equal(result.sent, 3);
  assert.equal(result.failed, 1);
  assert.equal(result.campaign.status, 'sent');
  assert.equal(result.campaign.stats.sent, 3);
  assert.equal(calls.notify.length, 4);
  const payload = calls.notify[0];
  assert.equal(payload.notification.type, 'campaign');
  assert.equal(payload.notification.title, 'Offre');
  assert.equal(payload.notification.metadata.campaignId, ids.campaign);
  assert.equal(payload.data.companyId, ids.company);
});

test('sendCampaign refuses a campaign already sent', async () => {
  const { service, calls } = makeService({ campaigns: campaignModel({
    findOne: () => singleQuery({ _id: ids.campaign, status: 'sent', audience: 'all' }),
  }) });
  await assert.rejects(() => service.sendCampaign({ companyId: ids.company, campaignId: ids.campaign }), /déjà/);
  assert.equal(calls.notify.length, 0);
});

test('processDueCampaigns sends due scheduled campaigns', async () => {
  let statusUpdates = 0;
  const { service } = makeService({ campaigns: campaignModel({
    find: () => rowsQuery([{ _id: ids.campaign, companyId: ids.company, status: 'scheduled', audience: 'all', createdBy: ids.userAlice }]),
    findOne: () => singleQuery({ _id: ids.campaign, companyId: ids.company, status: 'scheduled', audience: 'all' }),
    findOneAndUpdate: () => { statusUpdates += 1; return singleQuery({ _id: ids.campaign, status: 'sending' }); },
    findByIdAndUpdate: (id, payload) => singleQuery({ _id: id, ...payload.$set }),
  }) });
  const result = await service.processDueCampaigns({ now: NOW });
  assert.equal(result.processed, 1);
  assert.equal(result.sent, 1);
  assert.equal(result.failed, 0);
  assert.equal(statusUpdates, 1);
});

test('listCampaigns builds a search filter and paginates', async () => {
  let capturedFilter;
  const { service } = makeService({ campaigns: campaignModel({
    find: (filter) => { capturedFilter = filter; return rowsQuery([{ _id: ids.campaign, name: 'Noël' }]); },
    countDocuments: async () => 1,
  }) });
  const result = await service.listCampaigns({ companyId: ids.company, status: 'scheduled', q: 'No*ël', page: 2, limit: 10 });
  assert.equal(capturedFilter.status, 'scheduled');
  assert.ok(capturedFilter.name instanceof RegExp);
  assert.equal(result.pagination.page, 2);
  assert.equal(result.pagination.pages, 1);
  assert.equal(result.data.length, 1);
});

function notificationModels() {
  const today = new Date('2026-12-11T09:00:00Z');
  return {
    orders: [{ _id: 'o1', orderNumber: 'SO-1', customer: { name: 'Alice' }, totalMinor: 2500, paidMinor: 2500, currency: 'USD', status: 'fulfilled', paymentStatus: 'paid', createdAt: today }],
    appointments: [{ _id: 'a1', date: '2026-12-14', message: 'Coupe', serviceSelection: { name: 'Coupe' }, status: 'pending', createdAt: today }],
    messages: [{ _id: 'm1', text: 'Bonjour, est-ce ouvert ?', senderId: ids.userAlice, createdAt: today }],
    reviews: [
      { _id: 'r1', rating: 4, comment: 'Très bien', businessResponse: '', createdAt: today },
      { _id: 'r2', rating: 5, comment: 'Déjà répondu', businessResponse: 'Merci', createdAt: today },
    ],
    redemptions: [{ _id: 'rd1', offerId: 'of1', pointsSpent: 300, createdAt: today, expiresAt: new Date('2026-12-20T00:00:00Z') }],
    offers: [{ _id: 'of1', title: 'Café offert' }],
    campaigns: [{ _id: 'c1', name: 'Noël', status: 'sent', stats: { targeted: 10, sent: 9 }, createdAt: today, sentAt: today }],
    payments: [{ _id: 'p1', amountMinor: 2500, currency: 'USD', method: 'cash', salesOrderId: 'o1', receivedAt: today }],
    states: [
      { notificationKey: 'order:o1', readAt: today, dismissedAt: null },
      { notificationKey: 'message:m1', readAt: null, dismissedAt: today },
    ],
  };
}

function makeNotificationService(overrides = {}) {
  const data = { ...notificationModels(), ...overrides };
  const calls = { bulkWrite: [], updateMany: [] };
  const service = createMerchantNotificationService({
    salesOrders: { find: () => rowsQuery(data.orders) },
    appointments: { find: () => rowsQuery(data.appointments) },
    messages: { find: () => rowsQuery(data.messages) },
    appreciations: { find: () => rowsQuery(data.reviews) },
    redemptions: { find: () => rowsQuery(data.redemptions) },
    offers: { find: () => rowsQuery(data.offers) },
    campaigns: { find: () => rowsQuery(data.campaigns) },
    salesOrderPayments: { find: () => rowsQuery(data.payments) },
    states: {
      find: () => rowsQuery(data.states),
      bulkWrite: async (ops) => { calls.bulkWrite.push(ops); return { ok: 1 }; },
      updateMany: async (filter, update) => { calls.updateMany.push({ filter, update }); return { modifiedCount: 1 }; },
    },
    now,
  });
  return { service, calls };
}

test('notifications derive stable keys for every category and hide dismissed items', async () => {
  const { service } = makeNotificationService();
  const result = await service.listNotifications({ companyId: ids.company, limit: 50 });
  const keys = result.data.map((item) => item.key);
  assert.ok(keys.includes('order:o1'));
  assert.ok(keys.includes('appointment:a1'));
  assert.ok(keys.includes('review:r1'));
  assert.ok(keys.includes('reward:rd1'));
  assert.ok(keys.includes('campaign:c1'));
  assert.ok(keys.includes('payment:p1'));
  assert.ok(keys.includes('stats:2026-12-11'));
  assert.ok(!keys.includes('message:m1'), 'dismissed message is hidden');
  assert.ok(!keys.includes('review:r2'), 'responded review is hidden');
  const order = result.data.find((item) => item.key === 'order:o1');
  assert.equal(order.read, true);
  assert.equal(result.counts.messages, 0);
  assert.equal(result.counts.orders, 1);
});

test('notifications filter by category, unread and search with pagination', async () => {
  const { service } = makeNotificationService();
  const category = await service.listNotifications({ companyId: ids.company, category: 'orders' });
  assert.deepEqual(category.data.map((item) => item.key), ['order:o1']);

  const unread = await service.listNotifications({ companyId: ids.company, unread: true });
  assert.ok(unread.data.every((item) => !item.read));
  assert.ok(!unread.data.some((item) => item.key === 'order:o1'));

  const search = await service.listNotifications({ companyId: ids.company, q: 'Alice' });
  assert.deepEqual(search.data.map((item) => item.key), ['order:o1']);

  const paged = await service.listNotifications({ companyId: ids.company, page: 1, limit: 2 });
  assert.equal(paged.data.length, 2);
  assert.ok(paged.pagination.pages > 1);
});

test('markRead, markAllRead and dismiss persist notification state', async () => {
  const { service, calls } = makeNotificationService();
  const read = await service.markRead({ companyId: ids.company, keys: ['order:o1', 'payment:p1'] });
  assert.equal(read.updated, 2);
  assert.equal(calls.bulkWrite[0].length, 2);
  assert.ok(calls.bulkWrite[0][0].updateOne.upsert);
  assert.ok(calls.bulkWrite[0][0].updateOne.update.$set.readAt instanceof Date);

  const unread = await service.markRead({ companyId: ids.company, keys: ['order:o1'], read: false });
  assert.equal(unread.read, false);
  assert.deepEqual(calls.updateMany[0].update.$set, { readAt: null });

  const dismissed = await service.dismiss({ companyId: ids.company, keys: ['review:r1'] });
  assert.equal(dismissed.dismissed, 1);
  assert.ok(calls.bulkWrite[1][0].updateOne.update.$set.dismissedAt instanceof Date);

  const all = await service.markAllRead({ companyId: ids.company });
  assert.ok(all.updated > 0);
});

test('notification service tolerates missing collections and validates keys', async () => {
  const failing = { find: () => { throw new Error('collection unavailable'); } };
  const service = createMerchantNotificationService({
    salesOrders: failing, appointments: failing, messages: failing, appreciations: failing,
    redemptions: failing, offers: failing, campaigns: failing, salesOrderPayments: failing,
    states: failing, now,
  });
  const result = await service.listNotifications({ companyId: ids.company });
  assert.deepEqual(result.data, []);
  assert.equal(result.unreadCount, 0);

  assert.throws(() => normalizeKeys([]), /au moins une/);
  assert.throws(() => normalizeKeys(['ok', '']), /invalide/);
  assert.throws(() => normalizeKeys(Array.from({ length: 101 }, (_, index) => `key:${index}`)), /100/);
});
