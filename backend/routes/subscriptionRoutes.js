const express = require('express');
const mongoose = require('mongoose');
const Company = require('../models/company');
const CompanySubscription = require('../models/CompanySubscription');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');
const { resolveCompanyAccess } = require('../services/rbacService');
const { effectiveSubscription } = require('../services/subscriptionGraceService');

const router = express.Router();

const PLANS = {
  starter: {
    key: 'starter',
    monthlyMinor: 999,
    yearlyMinor: 9990,
    currency: 'USD',
    trialDays: 3,
  },
  growth: {
    key: 'growth',
    monthlyMinor: 1999,
    yearlyMinor: 19990,
    currency: 'USD',
    trialDays: 3,
  },
  business: {
    key: 'business',
    monthlyMinor: 3999,
    yearlyMinor: 39990,
    currency: 'USD',
    trialDays: 3,
  },
};

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) throw Object.assign(new Error('Stripe n’est pas configuré.'), { status: 503 });
  const Stripe = require('stripe');
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

function publicSubscription(subscription) {
  subscription = effectiveSubscription(subscription);
  if (!subscription) return null;
  return {
    plan: subscription.plan,
    billingCycle: subscription.billingCycle,
    status: subscription.status,
    trialUsedAt: subscription.trialUsedAt || null,
    trialStartedAt: subscription.trialStartedAt || null,
    trialEndsAt: subscription.trialEndsAt || null,
    currentPeriodStart: subscription.currentPeriodStart || null,
    currentPeriodEnd: subscription.currentPeriodEnd || null,
    cancelAtPeriodEnd: Boolean(subscription.cancelAtPeriodEnd),
    cancelledAt: subscription.cancelledAt || null,
    complimentaryAccess: Boolean(subscription.complimentaryAccess),
  };
}

router.get('/plans', (req, res) => {
  res.json({
    success: true,
    data: {
      trialDays: 3,
      currency: 'USD',
      plans: [
        {
          key: 'starter',
          monthlyMinor: PLANS.starter.monthlyMinor,
          yearlyMinor: PLANS.starter.yearlyMinor,
          features: ['create_business', 'profile', 'services', 'appointments', 'messages', 'marketplace_listings'],
        },
        {
          key: 'growth',
          monthlyMinor: PLANS.growth.monthlyMinor,
          yearlyMinor: PLANS.growth.yearlyMinor,
          features: ['create_business', 'profile', 'services', 'appointments', 'messages', 'marketplace_listings', 'products_stock', 'promotions', 'customers', 'analytics'],
        },
        {
          key: 'business',
          monthlyMinor: PLANS.business.monthlyMinor,
          yearlyMinor: PLANS.business.yearlyMinor,
          features: ['create_business', 'profile', 'services', 'appointments', 'messages', 'marketplace_listings', 'products_stock', 'promotions', 'customers', 'analytics', 'team', 'workflows', 'documents', 'sales_orders', 'procurement', 'invoices', 'priority_support'],
        },
      ],
    },
  });
});

router.use(authMiddleware);

const AccountSubscription = require('../models/AccountSubscription');

async function resolveOwner(req, res, companyId) {
  if (!mongoose.Types.ObjectId.isValid(companyId)) {
    res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    return null;
  }
  const access = await resolveCompanyAccess({ firebaseUid: req.user.uid, companyId, permission: 'modules:manage' });
  if (access.error) {
    res.status(access.error.status).json({ error: access.error.message });
    return null;
  }
  if (!access.isOwner) {
    res.status(403).json({ error: 'Seul le propriétaire peut gérer l’abonnement.' });
    return null;
  }
  return access;
}

router.get('/company/:companyId', async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
      return res.status(400).json({ error: 'Identifiant d’entreprise invalide.' });
    }
    const access = await resolveCompanyAccess({
      firebaseUid: req.user.uid,
      companyId: req.params.companyId,
      permission: 'modules:read',
    });
    if (access.error) {
      return res.status(access.error.status).json({ error: access.error.message });
    }
    const subscription = await CompanySubscription.findOne({ companyId: access.company._id }).lean();
    return res.json({ success: true, data: publicSubscription(subscription) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de charger l’abonnement.' });
  }
});

router.post('/company/:companyId/checkout', async (req, res) => {
  try {
    const access = await resolveOwner(req, res, req.params.companyId);
    if (!access) return;

    const plan = String(req.body?.plan || '').toLowerCase();
    const billingCycle = String(req.body?.billingCycle || '').toLowerCase();
    if (!PLANS[plan] || !['monthly', 'yearly'].includes(billingCycle)) {
      return res.status(400).json({ error: 'Plan ou fréquence invalide.' });
    }

    const stripe = getStripe();
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('+stripeCustomerId');
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });

    let customerId = user.stripeCustomerId || '';
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: user.name,
        metadata: { firebaseUid: req.user.uid, companyId: String(access.company._id) },
      });
      customerId = customer.id;
      user.stripeCustomerId = customerId;
      await user.save();
    }

    let subscription = await CompanySubscription.findOne({ companyId: access.company._id });
    if (!subscription) subscription = new CompanySubscription({ companyId: access.company._id, ownerId: access.user._id });

    if (['active', 'trialing'].includes(subscription.status)) {
      return res.status(409).json({ error: 'Cet abonnement est déjà actif.' });
    }

    const amountMinor = billingCycle === 'yearly' ? PLANS[plan].yearlyMinor : PLANS[plan].monthlyMinor;
    const interval = billingCycle === 'yearly' ? 'year' : 'month';
    const successUrl = String(process.env.SUBSCRIPTION_SUCCESS_URL || 'goon://SubscriptionPlan?status=success&companyId=' + String(access.company._id));
    const cancelUrl = String(process.env.SUBSCRIPTION_CANCEL_URL || 'goon://SubscriptionPlan?status=cancelled&companyId=' + String(access.company._id));

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: amountMinor,
          recurring: { interval },
          product_data: {
            name: `GoOn ${plan === 'starter' ? 'Starter' : plan === 'growth' ? 'Growth' : 'Business'} Plan`,
            description: billingCycle === 'yearly' ? 'GoOn Pro annual subscription' : 'GoOn Pro monthly subscription',
          },
        },
      }],
      subscription_data: subscription.trialUsedAt
        ? {}
        : { trial_period_days: 3 },
      metadata: { companyId: String(access.company._id), ownerId: String(access.user._id), plan, billingCycle },
      success_url: successUrl.includes('{companyId}') ? successUrl.replace('{companyId}', String(access.company._id)) : successUrl,
      cancel_url: cancelUrl.includes('{companyId}') ? cancelUrl.replace('{companyId}', String(access.company._id)) : cancelUrl,
      allow_promotion_codes: true,
      billing_address_collection: 'auto',
    });

    subscription.plan = plan;
    subscription.billingCycle = billingCycle;
    subscription.status = 'incomplete';
    subscription.stripeCustomerId = customerId;
    subscription.stripeCheckoutSessionId = session.id;
    await subscription.save();

    return res.json({ success: true, data: { url: session.url, status: 'incomplete' } });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de démarrer l’abonnement.' });
  }
});

router.post('/company/:companyId/cancel', async (req, res) => {
  try {
    const access = await resolveOwner(req, res, req.params.companyId);
    if (!access) return;
    const subscription = await CompanySubscription.findOne({ companyId: access.company._id });
    if (!subscription?.stripeSubscriptionId) return res.status(409).json({ error: 'Aucun abonnement Stripe actif.' });
    const stripe = getStripe();
    await stripe.subscriptions.update(subscription.stripeSubscriptionId, { cancel_at_period_end: true });
    subscription.cancelAtPeriodEnd = true;
    subscription.cancelledAt = new Date();
    await subscription.save();
    return res.json({ success: true, data: publicSubscription(subscription) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible d’annuler l’abonnement.' });
  }
});

router.post('/company/:companyId/resume', async (req, res) => {
  try {
    const access = await resolveOwner(req, res, req.params.companyId);
    if (!access) return;
    const subscription = await CompanySubscription.findOne({ companyId: access.company._id });
    if (!subscription?.stripeSubscriptionId) return res.status(409).json({ error: 'Aucun abonnement à reprendre.' });
    const stripe = getStripe();
    await stripe.subscriptions.update(subscription.stripeSubscriptionId, { cancel_at_period_end: false });
    subscription.cancelAtPeriodEnd = false;
    subscription.cancelledAt = null;
    await subscription.save();
    return res.json({ success: true, data: publicSubscription(subscription) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de reprendre l’abonnement.' });
  }
});

router.get('/account/me', async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });

    const subscription = await AccountSubscription.findOne({ userId: user._id }).lean();
    return res.json({ success: true, data: publicSubscription(subscription) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de charger l’abonnement.' });
  }
});

router.post('/account/checkout', async (req, res) => {
  try {
    const plan = String(req.body?.plan || '').toLowerCase();
    const billingCycle = String(req.body?.billingCycle || '').toLowerCase();
    if (!PLANS[plan] || !['monthly', 'yearly'].includes(billingCycle)) {
      return res.status(400).json({ error: 'Plan ou fréquence invalide.' });
    }

    const user = await User.findOne({ firebaseUid: req.user.uid }).select('+stripeCustomerId');
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    const activeCompanySubscription = await CompanySubscription.findOne({
      ownerId: user._id,
      status: { $in: ['active', 'trialing'] },
    }).select('_id');
    if (activeCompanySubscription) {
      return res.status(409).json({ error: 'Cet utilisateur possède déjà un abonnement actif.' });
    }

    const stripe = getStripe();
    let customerId = user.stripeCustomerId || '';
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: user.name,
        metadata: { firebaseUid: req.user.uid, userId: String(user._id), accountSubscription: 'true' },
      });
      customerId = customer.id;
      user.stripeCustomerId = customerId;
      await user.save();
    }

    let subscription = await AccountSubscription.findOne({ userId: user._id });
    if (!subscription) subscription = new AccountSubscription({ userId: user._id });
    if (['active', 'trialing'].includes(subscription.status)) {
      return res.status(409).json({ error: 'Cet abonnement est déjà actif.' });
    }

    const amountMinor = billingCycle === 'yearly' ? PLANS[plan].yearlyMinor : PLANS[plan].monthlyMinor;
    const interval = billingCycle === 'yearly' ? 'year' : 'month';
    const successUrl = String(process.env.SUBSCRIPTION_SUCCESS_URL || 'goon://SubscriptionPlan?status=success');
    const cancelUrl = String(process.env.SUBSCRIPTION_CANCEL_URL || 'goon://SubscriptionPlan?status=cancelled');

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customerId,
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: amountMinor,
          recurring: { interval },
          product_data: {
            name: `GoOn ${plan === 'starter' ? 'Starter' : plan === 'growth' ? 'Growth' : 'Business'} Plan`,
            description: billingCycle === 'yearly' ? 'GoOn Pro annual subscription' : 'GoOn Pro monthly subscription',
          },
        },
      }],
      subscription_data: subscription.trialUsedAt ? {} : { trial_period_days: 3 },
      metadata: { userId: String(user._id), ownerId: String(user._id), accountSubscription: 'true', plan, billingCycle },
      success_url: successUrl,
      cancel_url: cancelUrl,
      allow_promotion_codes: true,
      billing_address_collection: 'auto',
    });

    subscription.plan = plan;
    subscription.billingCycle = billingCycle;
    subscription.status = 'incomplete';
    subscription.stripeCustomerId = customerId;
    subscription.stripeCheckoutSessionId = session.id;
    await subscription.save();

    return res.json({ success: true, data: { url: session.url, status: 'incomplete' } });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de démarrer l’abonnement.' });
  }
});

router.post('/account/cancel', async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });

    const subscription = await AccountSubscription.findOne({ userId: user._id }).select('+stripeSubscriptionId');
    if (!subscription?.stripeSubscriptionId || !['active', 'trialing'].includes(subscription.status)) {
      return res.status(409).json({ error: 'Aucun abonnement actif à annuler.' });
    }

    const stripe = getStripe();
    await stripe.subscriptions.update(subscription.stripeSubscriptionId, { cancel_at_period_end: true });
    subscription.cancelAtPeriodEnd = true;
    subscription.cancelledAt = new Date();
    await subscription.save();
    return res.json({ success: true, data: publicSubscription(subscription) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible d’annuler l’abonnement.' });
  }
});

router.post('/account/resume', async (req, res) => {
  try {
    const user = await User.findOne({ firebaseUid: req.user.uid }).select('_id');
    if (!user) return res.status(404).json({ error: 'Utilisateur introuvable.' });

    const subscription = await AccountSubscription.findOne({ userId: user._id }).select('+stripeSubscriptionId');
    if (!subscription?.stripeSubscriptionId || !subscription.cancelAtPeriodEnd) {
      return res.status(409).json({ error: 'Aucun abonnement à reprendre.' });
    }

    const stripe = getStripe();
    await stripe.subscriptions.update(subscription.stripeSubscriptionId, { cancel_at_period_end: false });
    subscription.cancelAtPeriodEnd = false;
    subscription.cancelledAt = null;
    await subscription.save();
    return res.json({ success: true, data: publicSubscription(subscription) });
  } catch (error) {
    return res.status(error.status || 500).json({ error: error.message || 'Impossible de reprendre l’abonnement.' });
  }
});

async function handleSubscriptionWebhook(req, res) {
  const secret = process.env.STRIPE_SUBSCRIPTION_WEBHOOK_SECRET;
  if (!process.env.STRIPE_SECRET_KEY || !secret) return res.status(503).json({ error: 'Webhook abonnement Stripe non configuré.' });
  let event;
  try {
    const Stripe = require('stripe');
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), secret);
  } catch (_) {
    return res.status(400).json({ error: 'Signature webhook Stripe invalide.' });
  }

  const resource = event.data?.object;
  try {
    if (event.type === 'checkout.session.completed' && resource?.mode === 'subscription') {
      const metadata = resource.metadata || {};
      if (metadata.accountSubscription === 'true' && mongoose.Types.ObjectId.isValid(metadata.userId)) {
        const local = await AccountSubscription.findOne({ userId: metadata.userId });
        if (local) {
          local.stripeCheckoutSessionId = resource.id;
          local.stripeSubscriptionId = resource.subscription || local.stripeSubscriptionId;
          local.stripeCustomerId = resource.customer || local.stripeCustomerId;
          if (!local.trialUsedAt) {
            local.trialUsedAt = new Date();
            local.trialStartedAt = new Date();
            local.trialEndsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
            local.status = 'trialing';
          } else {
            local.status = 'active';
          }
          await local.save();
        }
      }
      const companyId = metadata.companyId;
      if (mongoose.Types.ObjectId.isValid(companyId)) {
        const local = await CompanySubscription.findOne({ companyId });
        if (local) {
          local.stripeCheckoutSessionId = resource.id;
          local.stripeSubscriptionId = resource.subscription || local.stripeSubscriptionId;
          local.stripeCustomerId = resource.customer || local.stripeCustomerId;
          if (!local.trialUsedAt) {
            local.trialUsedAt = new Date();
            local.trialStartedAt = new Date();
            local.trialEndsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
            local.status = 'trialing';
          } else {
            local.status = 'active';
          }
          await local.save();
        }
      }
    }

    if (event.type.startsWith('customer.subscription.') && resource?.id) {
      const account = await AccountSubscription.findOne({ stripeSubscriptionId: resource.id });
      if (account) {
        const status = resource.status === 'trialing' ? 'trialing'
          : resource.status === 'active' ? 'active'
            : resource.status === 'past_due' ? 'past_due'
              : resource.status === 'canceled' ? 'cancelled'
                : resource.status === 'paused' ? 'paused' : 'incomplete';
        account.status = status;
        account.cancelAtPeriodEnd = Boolean(resource.cancel_at_period_end);
        account.cancelledAt = resource.canceled_at ? new Date(resource.canceled_at * 1000) : account.cancelledAt;
        account.currentPeriodStart = resource.current_period_start ? new Date(resource.current_period_start * 1000) : account.currentPeriodStart;
        account.currentPeriodEnd = resource.current_period_end ? new Date(resource.current_period_end * 1000) : account.currentPeriodEnd;
        if (status === 'trialing') {
          account.trialUsedAt = account.trialUsedAt || new Date();
          account.trialStartedAt = account.trialStartedAt || new Date();
          account.trialEndsAt = resource.trial_end ? new Date(resource.trial_end * 1000) : account.trialEndsAt;
        }
        await account.save();
      }
      const local = await CompanySubscription.findOne({ stripeSubscriptionId: resource.id });
      if (local) {
        const status = resource.status === 'trialing' ? 'trialing'
          : resource.status === 'active' ? 'active'
            : resource.status === 'past_due' ? 'past_due'
              : resource.status === 'canceled' ? 'cancelled'
                : resource.status === 'paused' ? 'paused' : 'incomplete';
        local.status = status;
        local.cancelAtPeriodEnd = Boolean(resource.cancel_at_period_end);
        local.cancelledAt = resource.canceled_at ? new Date(resource.canceled_at * 1000) : local.cancelledAt;
        local.currentPeriodStart = resource.current_period_start ? new Date(resource.current_period_start * 1000) : local.currentPeriodStart;
        local.currentPeriodEnd = resource.current_period_end ? new Date(resource.current_period_end * 1000) : local.currentPeriodEnd;
        if (status === 'trialing') {
          const trialEnd = resource.trial_end ? new Date(resource.trial_end * 1000) : null;
          local.trialUsedAt = local.trialUsedAt || new Date();
          local.trialStartedAt = local.trialStartedAt || new Date();
          local.trialEndsAt = trialEnd;
        }
        await local.save();
      }
    }
    return res.json({ received: true });
  } catch (error) {
    console.error('Subscription webhook failed:', error?.message || error);
    return res.status(500).json({ error: 'Impossible de traiter le webhook abonnement.' });
  }
}

module.exports = { router, handleSubscriptionWebhook };
