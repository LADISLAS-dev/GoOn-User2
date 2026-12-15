# Architecture des paiements GoOn

## Vue d’ensemble

Tous les paiements sont centralisés dans le backend principal (`backend/`, service Render `goon-user`).
Le domaine public cible est `https://api.goonapp.com` (domaine personnalisé du service `goon-user`).
L’ancien service `goon-api` n’existe plus et son ancien domaine n’est plus utilisé.

Le namespace canonique est `/api/payments`. Les anciennes routes `/online-payments/*`
et `/payment-accounts/*` restent montées et appellent exactement la même logique métier.

## Couches

| Couche | Fichier | Rôle |
| --- | --- | --- |
| Routes canoniques | `backend/routes/paymentRoutes.js` | Routes `/api/payments/*` (PayPal, Stripe, alias OAuth). |
| Routes historiques | `backend/routes/onlinePaymentRoutes.js` | Retours et annulations `/online-payments/*` (handlers exportés et réutilisés). |
| Routes comptes marchands | `backend/routes/paymentAccountRoutes.js` | Onboarding Stripe/PayPal, statut, callback OAuth. Monté sur `/payment-accounts` et `/api/payments/accounts`. |
| Webhooks | `backend/routes/providerWebhookRoutes.js` | Signature Stripe/PayPal, réconciliation commandes/rendez-vous. |
| Contrôleur paiements | `backend/controllers/paymentController.js` | Validation des requêtes, contrôle d’accès, orchestration des services. |
| Services métier | `backend/services/onlinePaymentService.js` | Création Checkout PayPal/Stripe, capture, void, vérification, capture enregistrée. |
| Comptes marchands | `backend/services/paymentAccountService.js` | Création de compte Stripe v2, OAuth Standard, onboarding PayPal partenaire. |
| Remboursements | `backend/services/paymentRefundService.js` | `PaymentRefundService` : remboursement Stripe/PayPal idempotent. |
| Idempotence webhooks | `backend/services/paymentWebhookService.js` | Déduplication et journalisation des événements provider. |
| Idempotence paiements | `backend/services/paymentTransactionService.js` | Journal `PaymentTransaction` et mises à jour de statut. |
| Configuration URLs | `backend/utils/paymentConfig.js` | URLs retour/annulation/webhooks dérivées de `ONLINE_PAYMENT_API_BASE_URL`. |
| Logs dédiés | `backend/utils/paymentLogger.js` | Logs structurés création/capture/remboursement/annulation/webhook/erreur. |
| Monitoring | `backend/routes/paymentHealthRoutes.js` | `GET /health/payments`. |

## Nouvelles routes `/api/payments`

| Méthode | Route | Accès |
| --- | --- | --- |
| POST | `/api/payments/paypal/create-order` | Payeur (propriétaire de la commande/rendez-vous) ou marchand |
| POST | `/api/payments/paypal/capture-order` | Marchand (`orders:manage`) |
| POST | `/api/payments/paypal/void-order` | Marchand (`orders:manage`) |
| POST | `/api/payments/paypal/refund` | Marchand (`orders:manage`) |
| POST | `/api/payments/paypal/webhook` | Public, signature PayPal vérifiée |
| GET | `/api/payments/paypal/return` | Public (retour PayPal) |
| GET | `/api/payments/paypal/cancel` | Public (annulation) |
| POST | `/api/payments/stripe/create-payment-intent` | Payeur ou marchand |
| POST | `/api/payments/stripe/confirm` | Payeur ou marchand |
| POST | `/api/payments/stripe/refund` | Marchand (`orders:manage`) |
| POST | `/api/payments/stripe/webhook` | Public, signature Stripe vérifiée, body brut |
| GET | `/api/payments/stripe/return` | Public (retour Stripe Checkout) |
| GET | `/api/payments/stripe/cancel` | Public (annulation) |
| GET | `/api/payments/stripe/oauth/callback` | Public (callback OAuth Stripe Connect) |

Alias comptes marchands : `/api/payments/accounts/...` réutilise `paymentAccountRoutes`.
Exemple : `POST /api/payments/accounts/company/:companyId/paypal/connect`.

## Routes historiques conservées

- `POST /online-payments/webhooks/stripe` et `POST /online-payments/webhooks/paypal`
- `GET /online-payments/stripe/return`, `GET /online-payments/paypal/return`, `GET /online-payments/cancel`
- `GET /payment-accounts/stripe/oauth/callback`
- `GET /payment-accounts/company/:companyId`
- `POST /payment-accounts/company/:companyId/stripe/connect`
- `POST /payment-accounts/company/:companyId/stripe/oauth/start`
- `POST /payment-accounts/company/:companyId/paypal/connect`

## Modèles MongoDB

### Nouveaux modèles

- `WebhookEvent` : `provider`, `eventId`, `eventType`, `payload`, `status`
  (`received|processing|processed|failed|ignored`), `retries`, `lastError`, `processedAt`.
  Index unique `(provider, eventId)`.
- `PaymentTransaction` : `provider`, `externalId`, `idempotencyKey` (unique), `amount`
  (unités mineures), `currency`, `orderId`, `appointmentId`, `merchantId`, `customerId`, `status`.
  Index unique `idempotencyKey`.
- `PaymentRefund` : historique complet d’un remboursement (`provider`, `idempotencyKey` unique,
  `status`, `refundId`, `transactionId`, `orderId`/`appointmentId`, `paymentId`, `companyId`
  marchand, `merchantName`, `actorId` utilisateur demandeur, `customerId` client, `amountMinor`,
  `currency`, `reason`, `failureMessage`, `providerPayload`, `processedAt`).

### Champs ajoutés aux modèles existants

- `SalesOrder` : `refundedMinor`; statuts `paymentStatus` étendus à `partially_refunded`, `refunded`.
- `Appointment` : `refundedMinor`; statuts `paymentStatus` étendus à `partially_refunded`, `refunded`.
- `SalesOrderPayment` : `refundedMinor`, `refundedAt`, `refundReason`, `lastRefundId`;
  statut `partially_refunded` ajouté à l’énumération.
- `AuditLog` : action `payment.refund` ajoutée.

## Idempotence

- **Création de paiement** : clés d’idempotence Stripe (`idempotencyKey`) et PayPal
  (`PayPal-Request-Id`) déjà utilisées par `onlinePaymentService`; chaque création enregistre une
  `PaymentTransaction` avec `idempotencyKey` unique (`create:<provider>:...`).
- **Capture** : `recordCapturedPayment` reste idempotent via
  `SalesOrderPayment.idempotencyKey = online_<provider>_<transactionId>`; une transaction
  `capture:<provider>:<transactionId>` est enregistrée une seule fois.
- **Annulation (`void`)** : idempotente côté métier; les transactions `pending|authorized` passent à `voided`.
- **Remboursement** : clé unique `PaymentRefund.idempotencyKey`; une même clé renvoie l’historique
  existant sans rappeler le provider. Une clé réutilisée avec un autre montant/commande est refusée.
- **Webhooks** : `WebhookEvent` unique `(provider, eventId)`; un événement `processed`/`ignored`
  est ignoré; un événement `failed` peut être réessayé et incrémente `retries`.

## Sécurité

- `helmet`, CORS (`CORS_ORIGINS`), compression et rate limiting globaux conservés.
- Les webhooks `/api/payments/stripe/webhook` et `/api/payments/paypal/webhook` sont exclus du
  rate limiter, comme les anciens webhooks.
- Le body Stripe brut est capturé avec `express.raw({ type: 'application/json' })` avant
  `express.json()` pour la vérification de signature.
- `sanitizeRequest` retire les clés `$`, `.`, `__proto__`, `constructor`, `prototype`.
- Authentification par jeton Bearer Firebase (`authMiddleware`).
- Contrôle d’accès :
  - actions marchand : `resolveCompanyAccess` avec permission `orders:manage`;
  - actions payeur : utilisateur propriétaire (`createdBy` pour une commande, `senderId` pour un
    rendez-vous) ou membre autorisé de l’entreprise.
- Validation des identifiants (`ObjectId`), des montants (entiers positifs en unités mineures),
  des devises (ISO 4217 sur 3 lettres) et des longueurs de champs.
- Aucun secret n’est exposé : `/health/payments` ne retourne que des booléens et des modes.
- CSRF : non nécessaire, l’API n’utilise pas de cookie de session; les mutations exigent un
  `Authorization: Bearer <Firebase ID token>`. Les webhooks sont authentifiés par signature.

## Logs et monitoring

- `utils/paymentLogger.js` écrit via `utils/structuredLogger.js` avec le composant `payments` et
  des champs nettoyés (jamais de secret ni de payload complet).
- Opérations journalisées : `create`, `capture`, `refund`, `void`, `webhook`, `confirm`,
  `return`, `error`.
- `GET /health/payments` retourne : état Stripe/PayPal (configuré, mode, webhook), état MongoDB,
  file de webhooks (`processed`, `failed`, `pending`, `total`), dernier webhook reçu et dernière erreur.

## Tests

- `backend/tests/payment-accounts.test.js` : onboarding Stripe/PayPal, OAuth, options publiques.
- `backend/tests/payments-refund.test.js` : remboursements Stripe/PayPal, idempotence, refus,
  doublon de transaction.
- `backend/tests/payments-webhooks.test.js` : signatures, doublons, retry.
- `backend/tests/payments-routes.test.js` : routes nouvelles/anciennes, alias, URLs, expiration,
  annulation, `/health/payments`.
