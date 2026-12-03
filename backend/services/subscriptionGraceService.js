const PLANS = new Set(['starter', 'growth', 'business']);
const MAX_GRACE_DAYS = 90;

function normalizeGraceInput(input = {}, now = new Date()) {
  const plan = String(input.plan || '').trim().toLowerCase();
  const days = Number(input.days);
  const reason = String(input.reason || '').trim();
  if (!PLANS.has(plan) || !Number.isInteger(days) || days < 1 || days > MAX_GRACE_DAYS || reason.length < 8 || reason.length > 500) {
    throw Object.assign(new Error('Choisissez une formule, une durée de 1 à 90 jours et un motif de 8 à 500 caractères.'), { status: 400 });
  }
  return { plan, startsAt: new Date(now), endsAt: new Date(now.getTime() + days * 86400000), reason, revokedAt: null };
}

function activeGrace(subscription, now = new Date()) {
  const grace = subscription?.gracePeriod;
  if (!grace || grace.revokedAt || !PLANS.has(grace.plan)) return null;
  const startsAt = new Date(grace.startsAt).getTime();
  const endsAt = new Date(grace.endsAt).getTime();
  return Number.isFinite(startsAt) && Number.isFinite(endsAt) && startsAt <= now.getTime() && endsAt > now.getTime() ? grace : null;
}

function effectiveSubscription(subscription, now = new Date()) {
  if (!subscription) return null;
  const grace = activeGrace(subscription, now);
  if (!grace || ['active', 'trialing'].includes(subscription.status)) return subscription;
  return {
    ...subscription,
    plan: grace.plan,
    status: 'trialing',
    billingCycle: null,
    trialStartedAt: grace.startsAt,
    trialEndsAt: grace.endsAt,
    currentPeriodStart: grace.startsAt,
    currentPeriodEnd: grace.endsAt,
    cancelAtPeriodEnd: false,
    cancelledAt: null,
    complimentaryAccess: true,
  };
}

module.exports = { normalizeGraceInput, activeGrace, effectiveSubscription, MAX_GRACE_DAYS };