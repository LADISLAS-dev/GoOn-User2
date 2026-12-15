# Référence API paiements

Base : `https://api.goonapp.com` (ou `https://goon-user.onrender.com`).

Authentification : `Authorization: Bearer <Firebase ID token>` pour toutes les routes
authentifiées. Les routes publiques sont signalées.

## Correspondance anciennes → nouvelles routes

| Ancienne route (conservée) | Nouvelle route canonique | Handler commun |
| --- | --- | --- |
| `POST /online-payments/webhooks/paypal` | `POST /api/payments/paypal/webhook` | `paypalWebhookHandler` |
| `POST /online-payments/webhooks/stripe` | `POST /api/payments/stripe/webhook` | `stripeWebhookHandler` |
| `GET /online-payments/paypal/return` | `GET /api/payments/paypal/return` | `paypalReturnHandler` |
| `GET /online-payments/stripe/return` | `GET /api/payments/stripe/return` | `stripeReturnHandler` |
| `GET /online-payments/cancel` | `GET /api/payments/paypal/cancel` et `GET /api/payments/stripe/cancel` | `cancelHandler` |
| `GET /payment-accounts/stripe/oauth/callback` | `GET /api/payments/stripe/oauth/callback` | `stripeOAuthCallbackHandler` |
| `/payment-accounts/company/:companyId…` | `/api/payments/accounts/company/:companyId…` | `paymentAccountRoutes` |

## PayPal

### `POST /api/payments/paypal/create-order`

- Accès : payeur propriétaire ou marchand `orders:manage`.
- Corps : `{ "orderId": "<ObjectId>" }` ou `{ "appointmentId": "<ObjectId>" }`.
- Conditions : commande `draft` / rendez-vous `pending`, `paymentMethod = 'paypal'`,
  non annulé/expiré/finalisé.
- Réponse `200` :
  ```json
  { "success": true, "data": {
    "provider": "paypal",
    "orderId": "…",
    "appointmentId": null,
    "paypalOrderId": "…",
    "checkoutUrl": "https://www.sandbox.paypal.com/…",
    "approvalUrl": "https://www.sandbox.paypal.com/…"
  } }
  ```
- Erreurs : `400` identifiant/corps invalide, `401`, `403`, `404`, `409` état/expiration/annulation,
  `502`/`503` provider ou configuration.

### `POST /api/payments/paypal/capture-order`

- Accès : marchand `orders:manage`.
- Corps : `{ "orderId" | "appointmentId" }`.
- Réponse `200` : `{ provider: "paypal", transactionId, amountMinor, status: "captured",
  order | appointment, payment? }`; si déjà payé : `alreadyCaptured: true`.
- Erreurs : `409` si le paiement n’est pas `authorized`, `502`/`503` provider.

### `POST /api/payments/paypal/void-order`

- Accès : marchand `orders:manage`.
- Corps : `{ "orderId" | "appointmentId" }`.
- Réponse `200` : `{ provider: "paypal", status: "voided", order | appointment }`;
  si déjà annulé : `alreadyVoided: true`.
- Erreurs : `409` si le paiement n’est pas `authorized`.

### `POST /api/payments/paypal/refund`

- Accès : marchand `orders:manage`.
- Corps : `{ "orderId" | "appointmentId", "amountMinor"?, "reason"?, "idempotencyKey"? }`
  (ou en-tête `Idempotency-Key`).
- Réponse `201` (ou `200` si doublon idempotent) :
  ```json
  { "success": true, "data": {
    "refund": { "provider": "paypal", "refundId": "…", "status": "succeeded", "amountMinor": 2000, "currency": "USD", "…": "…" },
    "amountMinor": 2000, "currency": "USD", "duplicate": false,
    "order": { "…": "…" }
  } }
  ```
- Erreurs : `400` montant, `409` état/idempotence, `502` refus provider.

### `POST /api/payments/paypal/webhook`

- Public, signature PayPal vérifiée (`PAYPAL_WEBHOOK_ID`).
- Réponse `200 { "received": true }` (y compris doublon ignoré).
- Erreurs : `400` signature ou incohérence, `500` erreur interne.

### `GET /api/payments/paypal/return`

- Public. Query PayPal : `token`, `PayerID`. Redirection vers `ONLINE_PAYMENT_RETURN_URL`.

### `GET /api/payments/paypal/cancel`

- Public. Query : `orderId` ou `appointmentId`. Redirection vers l’application.

## Stripe

### `POST /api/payments/stripe/create-payment-intent`

- Accès : payeur propriétaire ou marchand `orders:manage`.
- Corps : `{ "orderId" | "appointmentId", "savedPaymentMethodId"? }`.
- Conditions : `paymentMethod = 'stripe'`, commande `draft` / rendez-vous `pending`,
  non annulé/expiré/finalisé.
- Réponses :
  - sans carte enregistrée : `{ provider: "stripe", sessionId, paymentIntentId, checkoutUrl, url,
    status: "requires_payment" }`;
  - avec carte enregistrée : `{ provider: "stripe", paymentIntentId, status: "authorized",
    savedCard: true }`;
  - si déjà autorisé : `{ provider: "stripe", paymentIntentId, status: "authorized",
    alreadyAuthorized: true }`.
- Erreurs : `400`, `401`, `403`, `404`, `409`, `502`/`503`.

### `POST /api/payments/stripe/confirm`

- Accès : payeur propriétaire ou marchand `orders:manage`.
- Corps : `{ "orderId" | "appointmentId", "sessionId"? }`.
- Réponse `200` : `{ provider: "stripe", paymentIntentId, status: "authorized" }`;
  `alreadyConfirmed: true` si déjà autorisé.
- Erreurs : `400` session manquante, `409` état/expiré/annulé, `502` session invalide.

### `POST /api/payments/stripe/refund`

- Accès : marchand `orders:manage`.
- Corps et réponse identiques au remboursement PayPal (provider `stripe`).

### `POST /api/payments/stripe/webhook`

- Public, signature Stripe vérifiée (`STRIPE_WEBHOOK_SECRET` ou `STRIPE_CONNECT_WEBHOOK_SECRET`).
- Body brut JSON obligatoire (signature sur les octets exacts).
- Réponse `200 { "received": true }`; `400` signature/incohérence; `503` si non configuré.

### `GET /api/payments/stripe/return`

- Public. Query Stripe : `session_id`. Redirection vers `ONLINE_PAYMENT_RETURN_URL`.

### `GET /api/payments/stripe/cancel`

- Public. Query : `orderId` ou `appointmentId`. Redirection vers l’application.

## Comptes marchands (alias `/api/payments/accounts`)

Identiques aux routes `/payment-accounts` :

- `GET /api/payments/accounts/company/:companyId`
- `POST /api/payments/accounts/company/:companyId/stripe/connect`
- `POST /api/payments/accounts/company/:companyId/stripe/oauth/start`
- `POST /api/payments/accounts/company/:companyId/paypal/connect`
- `GET /api/payments/accounts/stripe/oauth/callback`

Et alias direct : `GET /api/payments/stripe/oauth/callback`.

## Monitoring

### `GET /health/payments`

Public, sans secret. Réponse `200` :

```json
{
  "status": "ok",
  "paypal": { "configured": true, "mode": "sandbox", "partnerConfigured": true, "webhookConfigured": true },
  "stripe": { "configured": true, "mode": "test", "webhookConfigured": true, "apiBaseConfigured": true },
  "mongodb": { "connected": true, "status": "connected" },
  "webhookQueue": { "processed": 12, "failed": 1, "pending": 0, "total": 13 },
  "lastWebhookReceived": { "provider": "stripe", "eventType": "payment_intent.succeeded", "eventId": "evt_…", "receivedAt": "…" },
  "lastError": null,
  "timestamp": "…",
  "uptime": 123.4
}
```

## Format d’erreur

```json
{ "error": "Message lisible", "code": "CODE_OPTIONNEL" }
```

Codes métier notables : `409` (état/expiration/annulation/idempotence), `400` (validation),
`403` (accès), `404` (introuvable), `502`/`503` (provider/configuration).
