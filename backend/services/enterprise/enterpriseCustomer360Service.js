'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const Customer = require('../../models/Customer');
const SalesOrder = require('../../models/SalesOrder');
const SalesOrderPayment = require('../../models/SalesOrderPayment');
const Appointment = require('../../models/Appointment');
const GoOnRewardsAccount = require('../../models/GoOnRewardsAccount');
const GoOnRewardsTransaction = require('../../models/GoOnRewardsTransaction');
const GoOnRewardRedemption = require('../../models/GoOnRewardRedemption');
const UserGamification = require('../../models/UserGamification');
const Notification = require('../../models/Notification');
const FeedbackEntry = require('../../models/FeedbackEntry');
const SupportTicket = require('../../models/SupportTicket');
const EnterpriseSnapshot = require('../../models/EnterpriseSnapshot');

const DAY_MS = 24 * 60 * 60 * 1000;
const CACHE_MS = 10 * 60 * 1000;

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function sum(values) {
  return values.reduce((total, value) => total + (Number(value) || 0), 0);
}

function clamp(value, min = 0, max = 100) {
  return Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
}

function churnProbability({ daysSinceLastOrder, orders, engagementScore }) {
  let base = 35;
  if (orders === 0) base = 45;
  else if (daysSinceLastOrder <= 30) base = 12;
  else if (daysSinceLastOrder <= 60) base = 32;
  else if (daysSinceLastOrder <= 90) base = 55;
  else if (daysSinceLastOrder <= 180) base = 75;
  else base = 88;
  return Math.round(clamp(base - Math.max(0, engagementScore - 50) * 0.25));
}

function segmentFor({ orders, lifetimeValueMinor, daysSinceLastOrder }) {
  if (orders >= 5 && daysSinceLastOrder <= 45) return 'champion';
  if (orders >= 3 && daysSinceLastOrder <= 90) return 'loyal';
  if (orders > 0 && daysSinceLastOrder > 120) return 'at_risk';
  if (orders > 0) return 'regular';
  return 'new';
}

function buildCustomerSuggestions({ summary, rewardsBalance, favorites }) {
  const suggestions = [];
  if (summary.churnProbability >= 70) suggestions.push({ key: 'win_back', title: 'Revenez avec un avantage', body: 'Une récompense simple peut relancer votre prochaine visite.', action: 'open_rewards' });
  if (Number(rewardsBalance) > 0) suggestions.push({ key: 'use_points', title: 'Utilisez vos points', body: `${rewardsBalance} point(s) sont disponibles dans votre portefeuille.`, action: 'open_wallet' });
  if (favorites.length) suggestions.push({ key: 'favorite', title: `Votre favori : ${favorites[0]}`, body: 'Vérifiez les nouveautés de ce commerce.', action: 'open_business' });
  if (!suggestions.length) suggestions.push({ key: 'discover', title: 'Découvrez un commerce', body: 'Explorez les commerces proches de vous.', action: 'open_discovery' });
  return suggestions.slice(0, 3);
}

function createEnterpriseCustomer360Service({
  users = User, customers = Customer, orders = SalesOrder, payments = SalesOrderPayment,
  appointments = Appointment, rewardsAccounts = GoOnRewardsAccount,
  rewardsTransactions = GoOnRewardsTransaction, redemptions = GoOnRewardRedemption,
  gamification = UserGamification, notifications = Notification, feedback = FeedbackEntry,
  tickets = SupportTicket, snapshots = EnterpriseSnapshot, now = () => new Date(),
} = {}) {
  async function compute({ userId }) {
    if (!mongoose.Types.ObjectId.isValid(String(userId))) throw invalid('Identifiant utilisateur invalide.');
    const objectId = new mongoose.Types.ObjectId(String(userId));
    const user = await users.findById(objectId)
      .select('_id name email avatar language createdAt lastActiveAt notificationPreferences')
      .lean();
    if (!user) throw invalid('Utilisateur introuvable.', 404);

    const customerRows = user.email
      ? await customers.find({ email: String(user.email).toLowerCase() }).select('_id companyId name status createdAt updatedAt').limit(50).lean()
      : [];
    const customerIds = customerRows.map((row) => row._id);
    const orderFilter = customerIds.length
      ? { $or: [{ customerId: { $in: customerIds } }, ...(user.email ? [{ 'customer.email': String(user.email).toLowerCase() }] : [])] }
      : (user.email ? { 'customer.email': String(user.email).toLowerCase() } : { _id: null });

    const [orderSummary, recentOrders, appointmentRows, rewardsAccount, rewardTransactions, redemptionRows, game, notificationRows, feedbackRows, ticketRows] = await Promise.all([
      orders.aggregate([
        { $match: orderFilter },
        { $group: { _id: null, count: { $sum: 1 }, paidCount: { $sum: { $cond: [{ $gt: ['$paidMinor', 0] }, 1, 0] } }, lifetimeMinor: { $sum: { $ifNull: ['$paidMinor', 0] } }, lastOrderAt: { $max: '$createdAt' } } },
      ]),
      orders.find(orderFilter).select('_id orderNumber status paymentStatus paidMinor totalMinor currency createdAt companyId lines').sort({ createdAt: -1 }).limit(50).lean(),
      appointments.find({ senderId: objectId }).select('_id companyId status paymentStatus totalMinor paidMinor currency date createdAt').sort({ createdAt: -1 }).limit(50).lean(),
      rewardsAccounts.findOne({ userId: objectId }).lean(),
      rewardsTransactions.find({ userId: objectId }).select('_id type points balanceAfter sourceType sourceId description createdAt').sort({ createdAt: -1 }).limit(100).lean(),
      redemptions.find({ userId: objectId, status: 'redeemed' }).select('_id offerId companyId pointsSpent confirmedAt').sort({ confirmedAt: -1 }).limit(50).lean(),
      gamification.findOne({ userId: objectId }).select('lifetimePoints levelKey streak badges claimedMissions stats history updatedAt').lean(),
      notifications.find({ receiverId: objectId }).select('_id title message type read createdAt deliveryState companyId').sort({ createdAt: -1 }).limit(30).lean(),
      feedback.find({ userId: objectId }).select('_id type score title message status createdAt companyId').sort({ createdAt: -1 }).limit(20).lean(),
      tickets.find({ requesterId: objectId }).select('_id subject category status priority createdAt lastActivityAt events').sort({ createdAt: -1 }).limit(20).lean(),
    ]);

    const aggregate = orderSummary?.[0] || {};
    const orderIds = recentOrders.map((row) => row._id);
    const paymentRows = orderIds.length
      ? await payments.find({ salesOrderId: { $in: orderIds } }).select('_id salesOrderId amountMinor currency method status receivedAt').sort({ receivedAt: -1 }).limit(100).lean()
      : [];
    const lastOrderAt = aggregate.lastOrderAt ? new Date(aggregate.lastOrderAt) : null;
    const daysSinceLastOrder = lastOrderAt ? Math.max(0, Math.floor((now().getTime() - lastOrderAt.getTime()) / DAY_MS)) : 9999;
    const badges = Array.isArray(game?.badges) ? game.badges : [];
    const missions = Array.isArray(game?.claimedMissions) ? game.claimedMissions : [];
    const engagementScore = Math.round(clamp(
      Number(aggregate.paidCount || 0) * 5
      + appointmentRows.length * 4
      + rewardTransactions.length * 2
      + badges.length * 3
      + missions.length * 2
      + (user.lastActiveAt && now().getTime() - new Date(user.lastActiveAt).getTime() < 7 * DAY_MS ? 15 : 0),
    ));
    const lifetimeValueMinor = Number(aggregate.lifetimeMinor || 0);
    const ordersCount = Number(aggregate.count || 0);
    const churn = churnProbability({ daysSinceLastOrder, orders: ordersCount, engagementScore });
    const segment = segmentFor({ orders: ordersCount, lifetimeValueMinor, daysSinceLastOrder });
    const favoriteCompanies = new Map();
    for (const order of recentOrders) {
      const key = String(order.companyId || '');
      if (key) favoriteCompanies.set(key, (favoriteCompanies.get(key) || 0) + 1);
    }
    const summary = {
      orders: ordersCount,
      paidOrders: Number(aggregate.paidCount || 0),
      appointments: appointmentRows.length,
      lifetimeValueMinor,
      averageBasketMinor: ordersCount ? Math.round(lifetimeValueMinor / ordersCount) : 0,
      lastOrderAt,
      daysSinceLastOrder: lastOrderAt ? daysSinceLastOrder : null,
      rewardsBalance: Number(rewardsAccount?.availablePoints || 0),
      rewardsUsed: redemptionRows.length,
      badges: badges.length,
      missions: missions.length,
      engagementScore,
      churnProbability: churn,
      segment,
      notificationCount: notificationRows.length,
      unreadNotifications: notificationRows.filter((row) => !row.read).length,
      feedbackCount: feedbackRows.length,
      openTickets: ticketRows.filter((row) => !['resolved', 'closed'].includes(row.status)).length,
    };
    const predictedNext90Minor = ordersCount && daysSinceLastOrder < 9999
      ? Math.round((lifetimeValueMinor / Math.max(1, ordersCount)) * Math.max(1, Math.round(90 / Math.max(30, daysSinceLastOrder || 30))))
      : 0;
    const timeline = [
      ...recentOrders.map((row) => ({ type: 'order', title: `Commande ${row.orderNumber || ''}`.trim(), amountMinor: Number(row.paidMinor || 0), currency: row.currency, at: row.createdAt, ref: row._id })),
      ...appointmentRows.map((row) => ({ type: 'appointment', title: `Rendez-vous ${row.status || ''}`.trim(), amountMinor: Number(row.paidMinor || 0), currency: row.currency, at: row.createdAt, ref: row._id })),
      ...rewardTransactions.map((row) => ({ type: 'reward', title: row.description || `Points ${row.type}`, amountMinor: 0, points: Number(row.points || 0), at: row.createdAt, ref: row._id })),
      ...badges.map((badge) => ({ type: 'badge', title: `Badge ${badge.key}`, at: badge.earnedAt, ref: badge.key })),
      ...ticketRows.map((row) => ({ type: 'ticket', title: row.subject, status: row.status, at: row.lastActivityAt || row.createdAt, ref: row._id })),
    ].filter((row) => row.at).sort((left, right) => new Date(right.at) - new Date(left.at)).slice(0, 100);

    return {
      version: 1,
      generatedAt: now(),
      user: {
        _id: user._id, name: user.name, email: user.email, avatar: user.avatar || '',
        language: user.language || 'fr', createdAt: user.createdAt, lastActiveAt: user.lastActiveAt || null,
      },
      summary,
      preferences: user.notificationPreferences || {},
      segmentation: { key: segment, label: segment.replace('_', ' ') },
      scores: {
        engagement: engagementScore,
        churnProbability: churn,
        health: Math.round(clamp(engagementScore - churn * 0.35 + 20)),
      },
      forecasts: {
        spendNext90DaysMinor: predictedNext90Minor,
        churnProbability: churn,
        method: 'récence, fréquence et valeur moyenne',
        confidence: ordersCount >= 5 ? 0.75 : ordersCount >= 2 ? 0.55 : 0.3,
      },
      purchases: recentOrders.map((row) => ({
        _id: row._id, orderNumber: row.orderNumber, status: row.status, paymentStatus: row.paymentStatus,
        paidMinor: Number(row.paidMinor || 0), totalMinor: Number(row.totalMinor || 0), currency: row.currency, createdAt: row.createdAt,
      })),
      payments: paymentRows,
      appointments: appointmentRows,
      rewards: {
        account: rewardsAccount || null,
        transactions: rewardTransactions,
        redemptions: redemptionRows,
      },
      gamification: {
        levelKey: game?.levelKey || 'explorer',
        lifetimePoints: Number(game?.lifetimePoints || 0),
        streak: game?.streak || { current: 0, best: 0 },
        badges,
        missions,
        history: game?.history || [],
      },
      notifications: notificationRows,
      feedback: feedbackRows,
      tickets: ticketRows,
      campaigns: notificationRows.filter((row) => row.type === 'campaign'),
      favorites: [...favoriteCompanies.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([companyId, count]) => ({ companyId, orders: count })),
      suggestions: buildCustomerSuggestions({ summary, rewardsBalance: summary.rewardsBalance, favorites: [...favoriteCompanies.keys()] }),
      timeline,
      privacy: 'Données visibles uniquement par le client concerné ou un super-administrateur.',
    };
  }

  return {
    async getCustomer360({ userId, force = false } = {}) {
      if (!force) {
        const cached = await snapshots.findOne({
          scope: 'customer', subjectKey: String(userId), kind: 'customer_360', periodDays: 30,
          expiresAt: { $gt: now() },
        }).lean();
        if (cached?.data) return { ...cached.data, cached: true };
      }
      const data = await compute({ userId });
      await snapshots.findOneAndUpdate(
        { scope: 'customer', subjectKey: String(userId), kind: 'customer_360', periodDays: 30 },
        { $set: { data, generatedAt: data.generatedAt, expiresAt: new Date(now().getTime() + CACHE_MS) } },
        { upsert: true, new: true },
      );
      return { ...data, cached: false };
    },
    compute,
  };
}

const enterpriseCustomer360Service = createEnterpriseCustomer360Service();

module.exports = {
  buildCustomerSuggestions,
  churnProbability,
  createEnterpriseCustomer360Service,
  enterpriseCustomer360Service,
  segmentFor,
};
