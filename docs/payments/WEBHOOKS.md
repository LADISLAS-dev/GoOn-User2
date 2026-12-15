# Webhooks paiements

## URLs

| Provider | Nouvelle URL canonique | Ancienne URL conservée |
| --- | --- | --- |
| Stripe | `POST https://api.goonapp.com/api/payments/stripe/webhook` | `POST https://api.goonapp.com/online-payments/webhooks/stripe` |
| PayPal | `POST https://api.goonapp.com/api/payments/paypal/webhook` | `POST https://api.goonapp.com/online-payments/webhooks/paypal` |

Les deux URLs appellent exactement le même handler. Déclarer une seule URL par provider dans
son tableau de bord (recommandé : l’URL canonique).

## Vérification de signature

### Stripe

- Body brut requis : la route est enregistrée dans `server.js` **avant** `express.json()` avec
  `express.raw({ type: 'application/json' })`.
- Secret : `STRIPE_WEBHOOK_SECRET` en priorité, sinon `STRIPE_CONNECT_WEBHOOK_SECRET`.
- Vérification : `stripe.webhooks.constructEvent(body, sigHeader, secret)`.
- Signature invalide → `400 { "error": "Signature Stripe invalide." }`, aucun traitement.
- Si clé ou secret absent → `503 { "error": "Le webhook Stripe Connect n’est pas configuré." }`.

### PayPal

- Secret : `PAYPAL_WEBHOOK_ID`.
- Vérification : `POST {PAYPAL_API_BASE_URL}/v1/notifications/verify-webhook-signature` avec le
  jeton OAuth partenaire et les en-têtes `paypal-*` transmis par PayPal.
- `verification_status !== 'SUCCESS'` ou réponse non OK → `400 { "error": "Signature PayPal invalide." }`.

## Déduplication et journal `WebhookEvent`

Collection : `WebhookEvents` (modèle `WebhookEvent`).

| Champ | Type | Description |
| --- | --- | --- |
| `provider` | `stripe` \| `paypal` | Fournisseur. |
| `eventId` | String | `event.id` Stripe/PayPal. Si absent (ancien test/événement sans id), hash SHA-256 du payload. |
| `eventType` | String | `event.type` / `event.event_type`. |
| `payload` | Mixed | Événement brut. |
| `status` | Enum | `received`, `processing`, `processed`, `failed`, `ignored`. |
| `retries` | Number | Nombre d’échecs/retries. |
| `lastError` | String | Dernière erreur (300 caractères max). |
| `processedAt` | Date | Date de traitement réussi. |

Index unique : `{ provider: 1, eventId: 1 }`.

Fonctionnement (`services/paymentWebhookService.js`) :

1. Vérification de la signature.
2. Recherche de l’événement :
   - s’il est déjà `processed` ou `ignored` → doublon ignoré, réponse
     `200 { "received": true }` sans retraitement ;
   - sinon (nouveau ou `failed`) création/mise à jour en `processing`.
3. Exécution du handler de réconciliation :
   - succès → statut `processed` (ou `ignored` si l’événement ne concerne pas GoOn) et `processedAt` ;
   - erreur → statut `failed`, `lastError`, `retries += 1`, log d’erreur, réponse avec le code
     d’erreur (`400` pour les incohérences métier, `500` pour une erreur interne).
4. Un événement `failed` peut être renvoyé par le provider : il est retraité (compteur `retries`
   incrémenté à chaque nouvel échec).

Si MongoDB n’est pas connecté (tests unitaires ou mode dégradé), un stockage mémoire borné
(2000 événements) assure la même déduplication. En production, MongoDB Atlas est utilisé.

## Réconciliation métier

### Stripe (`reconcileStripeEvent`)

- `account.application.deauthorized` : déconnecte le compte Standard OAuth.
- `checkout.session.completed` : vérifie la session et autorise le paiement (void si commande annulée).
- `payment_intent.*` : vérifie le compte connecté (`event.account`), la devise et le montant
  (`order.totalMinor`), puis met à jour le paiement :
  - `amount_capturable_updated` + `requires_capture` → `authorized` (ou void si annulé);
  - `succeeded` → `recordCapturedPayment` / `recordCapturedAppointment`;
  - `canceled` → `voided` (sauf déjà `paid`);
  - `payment_failed` → `failed` + événement d’intégration `payment.failed`.
- Toute incohérence (compte, montant, devise) renvoie `400` et marque l’événement `failed`.

### PayPal (`reconcilePaypalEvent`)

- Retrouve la commande/le rendez-vous via `supplementary_data.related_ids.order_id` ou `resource.id`.
- Vérifie que le marchand PayPal est connecté (`company.paymentAccounts.paypal.merchantId`).
- `PAYMENT.AUTHORIZATION.CREATED` : vérifie statut `CREATED`, devise et montant, puis passe
  `authorized` (ou void si commande annulée).
- `PAYMENT.CAPTURE.COMPLETED` : vérifie statut `COMPLETED`, devise et montant, puis
  `recordCapturedPayment` / `recordCapturedAppointment`.
- `PAYMENT.AUTHORIZATION.VOIDED` : passe `voided` (sauf déjà `paid`).

## Logs et monitoring

- Chaque webhook reçu/traité/doublon/erreur est journalisé par `utils/paymentLogger.js`
  (composant `payments`, opération `webhook`), sans exposer le payload complet.
- `GET /health/payments` retourne :
  - `webhookQueue` : nombre `processed`, `failed`, `pending`, `total` (base `WebhookEvent` ou mémoire);
  - `lastWebhookReceived` : provider, type, id, date;
  - `lastError` : dernière erreur paiements (opération, message, date).

## Bonnes pratiques de configuration

- Stripe : créer un endpoint `https://api.goonapp.com/api/payments/stripe/webhook` abonné aux
  événements `account.application.deauthorized`, `checkout.session.completed`,
  `payment_intent.*` du compte plateforme et des comptes connectés (selon la configuration Connect).
  Copier le signing secret dans `STRIPE_WEBHOOK_SECRET` (ou `STRIPE_CONNECT_WEBHOOK_SECRET`).
- PayPal : créer le webhook dans PayPal Developer avec l’URL
  `https://api.goonapp.com/api/payments/paypal/webhook`, les événements
  `PAYMENT.AUTHORIZATION.CREATED`, `PAYMENT.CAPTURE.COMPLETED`,
  `PAYMENT.AUTHORIZATION.VOIDED`, puis copier l’ID dans `PAYPAL_WEBHOOK_ID`.
- Les webhooks sont exclus du rate limiter dans `middleware/security.js`.
- Répondre `2xx` rapidement : la réconciliation est synchrone mais légère (mises à jour atomiques).
