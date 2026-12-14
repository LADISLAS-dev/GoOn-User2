# Phase 4 — Contract for implementers

Backend services use dependency injection and a default singleton, in the style of
`createBusinessAnalyticsService` (see `backend/services/businessAnalyticsService.js`).
All service functions must be pure where possible and must not import the Express app.

## Shared rules

- Money values are integers in minor units. Use `paidMinor` for revenue.
- Company ids are strings but cast with `new mongoose.Types.ObjectId(String(companyId))`.
- Pagination: page >= 1, limit 1..100 (default 25).
- Errors: `Object.assign(new Error(message), { status })`.
- Every service exports `{ createXService, ...pureHelpers, xService: createXService() }`.
- Defaults must not connect to MongoDB at import time.

## Models (owned by the lead)

### `MerchantCampaign` (new)

```js
{
  companyId, createdBy, updatedBy,
  name, audience, messageTitle, messageBody,
  scheduledAt, durationDays, budgetMinor, currency,
  status: 'draft'|'scheduled'|'sending'|'sent'|'cancelled',
  stats: { targeted, sent, failed },
  sentAt, lastError
}
```

### `MerchantNotificationState` (new)

```js
{ companyId, notificationKey, readAt, dismissedAt }
```
Unique index `(companyId, notificationKey)`.

### `Customer` (modify)

Add `isFavorite: { type: Boolean, default: false, index: true }`.
Add index `{ companyId: 1, isFavorite: 1, updatedAt: -1 }`.

### `AppointmentAppreciation` (modify)

Add `hiddenAt: Date default null`, `hiddenBy: ObjectId default null`,
`reportedAt: Date default null`, `reportReason: String default ''`.
Add index `{ companyId: 1, createdAt: -1 }`.

## `merchantDashboardService.js`

```js
resolvePeriod(period, now = new Date()) // today|week|month|year -> { key, start, end, previousStart, previousEnd, days }
percentageChange(current, previous) // number|null, rounded 1 decimal
createMerchantDashboardService({
  salesOrders = SalesOrder, appointments = Appointment, customers = Customer,
  redemptions = GoOnRewardRedemption, loyaltyTransactions = LoyaltyTransaction,
  offers = GoOnRewardOffer, coupons = PromotionCoupon,
  appreciations = AppointmentAppreciation, now = () => new Date(),
})
merchantDashboardService.getDashboard({ companyId, period = 'month' })
```

Response:

```js
{
  period: { key, start, end, previousStart, previousEnd, days },
  currency: 'USD' | first currency found,
  kpis: {
    revenueMinor, orders, appointments, newCustomers, returningCustomers,
    averageBasketMinor, pointsDistributed, rewardsUsed, activeCoupons,
    returnRate, conversionRate, cancellationRate, averageRating, reviewsCount
  },
  comparison: { revenuePercent, ordersPercent, appointmentsPercent, customersPercent },
  series: [{ day: 'YYYY-MM-DD', revenueMinor, orders, appointments }],
  topProducts: [{ name, quantity, revenueMinor }],
  recentActivity: [{ type, title, at, amountMinor }]
}
```

Definitions:
- revenue = sum of `paidMinor` for orders (not cancelled) + sum of `paidMinor` for appointments (status accepted/completed) within period.
- returningCustomers = distinct customers with >= 2 paid orders or appointments in period.
- returnRate = returningCustomers / distinct customers with >= 1 transaction in period * 100.
- conversionRate = paid orders / all orders * 100.
- cancellationRate = cancelled orders / all orders * 100.
- rewardsUsed = confirmed GoOn redemptions + loyalty redeem transactions.
- activeCoupons = coupons active and not expired.
- averageRating = average appreciation rating (rating field, 1..5).
- Series must include every day of the period (fill zeros). Cap series at 90 points for year (weekly buckets).

## `merchantAnalyticsService.js`

```js
createMerchantAnalyticsService({ salesOrders, appointments, customers, loyaltyTransactions,
  loyaltyAccounts, loyaltyTransactions, appreciations, now })
getAnalytics({ companyId, days = 30 })
```

Response:

```js
{
  window: { days, start, end, previousStart, previousEnd },
  series: [{ day, orders, appointments, revenueMinor, newCustomers }],
  categories: [{ label, count, revenueMinor }],
  hours: [{ hour: 0..23, count }],
  weekdays: [{ weekday: 1..7, label, count }],
  loyalty: { pointsEarned, pointsRedeemed, newMembers, activeMembers },
  comparison: { revenue: { current, previous, percent }, orders: {...}, appointments: {...}, customers: {...} },
  bestDay: { day, count } | null,
  bestHour: { hour, count } | null
}
```

## `merchantCrmService.js`

```js
createMerchantCrmService({ customers, salesOrders, appointments, users, loyaltyAccounts,
  appreciations, redemptions, now })
listCustomers({ companyId, q, status, favorite, sort, page, limit })
getCustomer({ companyId, customerId })
setFavorite({ companyId, customerId, favorite })
exportCustomersCsv({ companyId })
levelForPoints(points) // Bronze < 500 <= Silver < 2000 <= Gold < 5000 <= Platinum
```

Customer record:

```js
{
  _id, name, email, phone, status, tags, notes, isFavorite,
  photo: '', lastVisitAt, ordersCount, appointmentsCount,
  spendMinor, currency, points, level, reviewsCount, rewardsUsed, createdAt
}
```

Profile adds `history: { orders, appointments, reviews, rewards }` (max 20 each).

## `merchantReviewService.js`

```js
createMerchantReviewService({ appreciations, users, reports, companies, now })
listReviews({ companyId, rating, replied, hidden, q, page, limit })
getSummary({ companyId })
reply({ companyId, reviewId, responderId, response })
report({ companyId, reviewId, reporterId, reason })
setVisibility({ companyId, reviewId, hidden, actorId })
```

Summary: `{ average, total, distribution: {1..5}, satisfied, unsatisfied, trend: [{month, average, count}], repliedRate }`.

## `merchantCampaignService.js`

```js
AUDIENCES = ['all','new','loyal','inactive','gold','platinum','rewards']
createMerchantCampaignService({ campaigns, customers, salesOrders, appointments, users,
  loyaltyAccounts, followers, notifications = notificationEngine, now })
estimateAudience({ companyId, audience })
previewCampaign({ companyId, audience })
createCampaign({ companyId, actorId, input })
updateCampaign({ companyId, campaignId, input })
cancelCampaign({ companyId, campaignId, actorId })
sendCampaign({ companyId, campaignId, actorId })
processDueCampaigns({ now, limit = 5 })
listCampaigns({ companyId, status, q, page, limit })
```

Audience rules:
- new: customers created in last 30 days.
- loyal: >= 2 paid orders or >= 2 appointments.
- inactive: no order/appointment in 90 days.
- gold: loyalty points 2000..4999; platinum: >= 5000; rewards: has a GoOnRewardsAccount.
- all: every customer with an email or phone.
Every audience excludes customers without a linked user for push; return `reachable` and `total`.

Validation: name 2..120, messageTitle 2..80, messageBody 2..500, budgetMinor >= 0, audience in AUDIENCES, scheduledAt valid date, durationDays 1..30.

Send: resolve reachable users, call `notificationEngine.notify({ receiver, notification: { title, message, type: 'campaign', metadata }, data })`; count sent/failed; never throw for one recipient. Status `sent` at end.

## `merchantNotificationService.js`

```js
createMerchantNotificationService({ salesOrders, appointments, messages, appreciations,
  redemptions, offers, campaigns, salesOrderPayments, states, now })
listNotifications({ companyId, category, unread, q, page, limit })
markRead({ companyId, keys, read = true })
markAllRead({ companyId })
dismiss({ companyId, keys })
```

Item: `{ key, category, title, body, createdAt, read, link }`.
Categories: `orders`, `appointments`, `messages`, `reviews`, `rewards`, `campaigns`, `payments`, `stats`.
Use stable keys: `order:<id>`, `appointment:<id>`, `message:<id>`, `review:<id>`, `reward:<id>`, `campaign:<id>`, `payment:<id>`, `stats:<YYYY-MM-DD>`.
`unreadCount` and `counts` are returned. Missing collections must be tolerated (empty arrays).

## AI preparation services

Each returns `{ simulated: true, generatedAt, source, ... }`.

- `merchantInsightsService.getInsights({ companyId })` → `{ insights: [{ key, title, body, severity, action, metric }], healthScore }`.
- `salesPredictionService.getForecast({ companyId, days = 30 })` → `{ forecast: [{ day, predictedRevenueMinor, lowMinor, highMinor }], confidence, method }`.
- `customerSegmentationService.getSegments({ companyId })` → `{ segments: [{ key, label, count, share, revenueMinor, description }], total }` (RFM: champions, loyal, potential, at_risk, dormant).
- `campaignSuggestionService.getSuggestions({ companyId })` → `{ suggestions: [{ key, title, audience, messageTitle, messageBody, expectedOpenRate, reason }] }`.
- `recommendationService` already exists (`backend/services/recommendationService.js`); reuse it. Do not modify it.

## Routes (`backend/routes/merchantRoutes.js`)

- `router.use(authMiddleware)`.
- Single helper `resolveMerchantAccess(req, res, companyId, permission)`.
- `/merchant/companies` does not need a company id.
- Validation errors return 400 with `{ error }`; access errors use the helper status.
- No route may leak another company’s data.

## Frontend (`merchant-web`)

- Pages default-export `function XPage({ tokenUser, company })`.
- Fetch with `tokenFor(tokenUser)` then `apiRequest(path, { token })`.
- Use only components from `src/components/ui.jsx` and `src/components/charts.jsx`.
- No new dependency.
- Every table has an empty state and an error state.
- Keyboard: buttons, labels, `aria-*`, visible focus.
- Responsive: table becomes labelled cards below 760 px.
