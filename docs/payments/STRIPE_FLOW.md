# Flux Stripe

## Prérequis serveur

- `STRIPE_SECRET_KEY` (clé test ou live; le mode est déduit du préfixe `sk_test_` / `sk_live_`)
- `STRIPE_CONNECT_CLIENT_ID_TEST` / `STRIPE_CONNECT_CLIENT_ID_LIVE` (ou `STRIPE_CONNECT_CLIENT_ID`)
- `STRIPE_WEBHOOK_SECRET` (repli : `STRIPE_CONNECT_WEBHOOK_SECRET`)
- `STRIPE_CONNECT_REDIRECT_URI=https://api.goonapp.com/payment-accounts/stripe/oauth/callback`
  (l’alias `https://api.goonapp.com/api/payments/stripe/oauth/callback` fonctionne aussi)
- `STRIPE_CONNECT_RETURN_URL`, `STRIPE_CONNECT_REFRESH_URL`
- `ONLINE_PAYMENT_API_BASE_URL=https://api.goonapp.com`
- `ONLINE_PAYMENT_RETURN_URL=https://app.goonapp.com/payment-result`
- Optionnels : `STRIPE_RETURN_URL`, `STRIPE_CANCEL_URL`
- `STRIPE_CONNECT_COUNTRY` (défaut `US`), `STRIPE_CONNECT_CURRENCY` (déduite du pays)

## 1. Onboarding marchand Stripe Connect

Deux parcours sont conservés dans `paymentAccountService` :

1. **Compte Stripe v2 (recommandé)** : `POST /api/payments/accounts/company/:companyId/stripe/connect`
   (ancienne route `POST /payment-accounts/company/:companyId/stripe/connect`).
   - Crée un compte `v2.core.accounts` (`dashboard: 'express'`, `identity.entity_type: 'company'`,
     `defaults.responsibilities.fees_collector: 'application'`, `losses_collector: 'stripe'`,
     capability `card_payments`).
   - Crée un lien d’onboarding `v2.core.accountLinks`.
   - Nécessite le SDK `stripe` `^23.3.0` (API `2026-11-18.endive`).
2. **Stripe Connect Standard OAuth** : `POST /api/payments/accounts/company/:companyId/stripe/oauth/start`
   (ancienne route `/payment-accounts/company/:companyId/stripe/oauth/start`).
   - Génère un `state` aléatoire (hash SHA-256 stocké, expiration 15 min).
   - Retourne l’URL `https://connect.stripe.com/oauth/authorize`.
   - Callback : `GET /payment-accounts/stripe/oauth/callback` (ou
     `GET /api/payments/stripe/oauth/callback`), échange le code contre `stripe_user_id`,
     vérifie le mode, stocke le compte `standard` et redirige vers `STRIPE_CONNECT_RETURN_URL`.
   - Déconnexion : webhook `account.application.deauthorized` traité par
     `disconnectStripeOAuthAccount` (archive le compte et révoque les capacités).

Le statut marchand (`chargesEnabled`, `payoutsEnabled`, `detailsSubmitted`, `requirementsDue`,
destination de versement) est vérifié par `GET /api/payments/accounts/company/:companyId`
(ou `/payment-accounts/company/:companyId`).

## 2. Création du paiement

Route : `POST /api/payments/stripe/create-payment-intent`

- Corps : `{ "orderId" | "appointmentId", "savedPaymentMethodId"? }`
- Accès : payeur propriétaire ou marchand (`orders:manage`).
- Le paiement doit être en `paymentMethod = 'stripe'`.
- Contrôles : commande `draft` / rendez-vous `pending`, non annulé, non expiré
  (`PAYMENT_SESSION_TTL_MINUTES`, défaut 24 h), non déjà payé/remboursé/annulé.
- Deux cas :
  1. **Carte enregistrée** (`savedPaymentMethodId`) : `authorizeSavedStripeCard` clone la carte
     sur le compte connecté et crée un `PaymentIntent` `capture_method: manual` avec
     `application_fee_amount`. Le paiement passe à `authorized`.
  2. **Checkout Stripe** : `createStripeCheckoutSession` crée une session Checkout sur le compte
     connecté (`stripeAccount`, `idempotencyKey: goon_checkout_<id>`, `capture_method: manual`,
     `application_fee_amount` calculé par `calculateStripeApplicationFee` = 3 % + 30 centimes
     plafonné au total).
     - `success_url` : `STRIPE_RETURN_URL` ou
       `https://api.goonapp.com/api/payments/stripe/return?session_id={CHECKOUT_SESSION_ID}`.
     - `cancel_url` : `STRIPE_CANCEL_URL` ou
       `https://api.goonapp.com/api/payments/stripe/cancel?orderId=...` (ou `appointmentId`).
- Réponse : `checkoutUrl`, `sessionId`, `paymentIntentId`, `status: 'requires_payment'`.
- Une `PaymentTransaction` `pending` (ou `authorized` pour une carte enregistrée) est enregistrée.
- Le checkout public existant continue d’appeler `createStripeCheckoutSession` sans changement.

## 3. Retour et confirmation

1. Stripe redirige vers `GET /api/payments/stripe/return?session_id=...`
   (ancienne route `GET /online-payments/stripe/return` conservée, même handler).
2. Le handler `onlinePaymentRoutes.stripeReturnHandler` :
   - retrouve la commande/le rendez-vous ;
   - appelle `verifyStripeCheckoutSession` (session `payment`, montant, devise et métadonnées
     identiques, `PaymentIntent` en `requires_capture`) ;
   - passe `paymentStatus` à `authorized`, enregistre l’audit et redirige vers
     `ONLINE_PAYMENT_RETURN_URL` (`paymentStatus=authorized` ou `failed`).
3. Alternative API : `POST /api/payments/stripe/confirm` avec
   `{ "orderId" | "appointmentId", "sessionId"? }` effectue la même vérification et retourne
   `{ paymentIntentId, status: 'authorized' }`. Idempotent si déjà `authorized` (`alreadyConfirmed: true`).
4. `GET /api/payments/stripe/cancel` (ou `/online-payments/cancel`) redirige vers l’application.

## 4. Capture

La capture Stripe utilise le flux marchand existant :
`POST /sales-orders/...` action `confirm` (ou l’acceptation d’un rendez-vous) appelle
`captureOnlinePayment` (`paymentIntents.capture` avec `stripeAccount` et `idempotencyKey`),
puis `recordCapturedPayment` / `recordCapturedAppointment` (statut `paid`, `PaymentTransaction`
`captured`). Un webhook `payment_intent.succeeded` peut aussi déclencher
`recordCapturedPayment` de façon idempotente.

## 5. Remboursement

Route : `POST /api/payments/stripe/refund` (marchand `orders:manage`) avec
`{ "orderId" | "appointmentId", "amountMinor"?, "reason"?, "idempotencyKey"? }`.
`PaymentRefundService` appelle `stripe.refunds.create({ payment_intent, amount, refund_application_fee: true, ... },
{ stripeAccount, idempotencyKey: 'goon_refund_<clé>' })`.
Voir `REFUNDS.md`.

## 6. Webhooks Stripe

- URL canonique : `POST https://api.goonapp.com/api/payments/stripe/webhook`
  (body brut `express.raw`, monté dans `server.js` avant `express.json()`).
- Ancienne URL conservée : `POST https://api.goonapp.com/online-payments/webhooks/stripe`.
- Signature vérifiée par `stripe.webhooks.constructEvent` avec
  `STRIPE_WEBHOOK_SECRET` (repli `STRIPE_CONNECT_WEBHOOK_SECRET`).
- Événements traités :
  - `account.application.deauthorized` (déconnexion OAuth);
  - `checkout.session.completed` (autorisation de la session);
  - `payment_intent.amount_capturable_updated` (passage `authorized`, void si annulé);
  - `payment_intent.succeeded` (capture, commande ou rendez-vous);
  - `payment_intent.canceled` (`voided`);
  - `payment_intent.payment_failed` (`failed` + événement d’intégration `payment.failed`).
- Déduplication `WebhookEvent` (`eventId = event.id`).

## Erreurs fréquentes

| Message | Cause | Action |
| --- | --- | --- |
| « Stripe Connect n’est pas configuré sur le serveur. » | `STRIPE_SECRET_KEY` absente | Renseigner la clé. |
| « Le webhook Stripe Connect n’est pas configuré. » | `STRIPE_WEBHOOK_SECRET` et `STRIPE_CONNECT_WEBHOOK_SECRET` absents | Configurer le secret de signature. |
| `account_controller_unsupported_configuration` | SDK Stripe trop ancien | Utiliser `stripe ^23.3.0`. |
| « Compte Stripe non correspondant. » | Webhook d’un autre compte connecté | Vérifier la configuration Connect du webhook. |
