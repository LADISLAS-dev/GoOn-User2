# Remboursements

## Service commun

`backend/services/paymentRefundService.js` expose `refundPayment({ provider, target, targetType, company, amountMinor, reason, idempotencyKey, actorId, deps })`.
Il est appelé par :

- `POST /api/payments/stripe/refund` (marchand `orders:manage`)
- `POST /api/payments/paypal/refund` (marchand `orders:manage`)

Corps de requête :

```json
{
  "orderId": "…",            // ou "appointmentId": "…"
  "amountMinor": 2000,       // optionnel : par défaut tout le solde remboursable
  "reason": "requested_by_customer",
  "idempotencyKey": "refund-2026-001"
}
```

`idempotencyKey` peut aussi être transmis par l’en-tête `Idempotency-Key`.

## Règles métier

- Le paiement doit être capturé : `paymentStatus` dans `paid` / `partially_refunded`.
- Refus `409` explicites :
  - paiement seulement `authorized` → utiliser l’annulation (`void-order`);
  - paiement `voided` → rien à rembourser;
  - commande annulée non payée → aucun paiement capturé;
  - paiement déjà entièrement remboursé;
  - montant supérieur au solde remboursable.
- `amountMinor` doit être un entier positif en unités mineures ; par défaut
  `totalMinor - refundedMinor`.
- Le moyen de paiement de la commande doit correspondre au provider demandé.

## Idempotence

- Clé par défaut si absente : `refund:<provider>:order:<orderId>:full` (remboursement du solde)
  ou `...:amount:<amountMinor>` (remboursement partiel explicite). Une clé explicite est
  recommandée pour plusieurs remboursements partiels du même montant.
- `PaymentRefund` possède un index unique `(provider, idempotencyKey)`.
- Si un remboursement existe déjà avec la même clé :
  - `succeeded` ou en cours → retourné tel quel, `duplicate: true`, aucun nouvel appel provider;
  - `failed` → `409` demandant une nouvelle clé après vérification.
- En cas de course (erreur Mongo `11000`), le document gagnant est relu et retourné.
- Côté provider :
  - Stripe : `idempotencyKey: goon_refund_<clé>`;
  - PayPal : `PayPal-Request-Id: goon_rf_<sha256(clé) tronqué>`.

## Stripe Refund API

- Prérequis : `target.stripePaymentIntentId` présent et compte connecté résolu par
  `getStripeAccountIdForOrder`.
- Appel :
  ```js
  stripe.refunds.create({
    payment_intent,
    amount,
    reason,                    // duplicate | fraudulent | requested_by_customer
    refund_application_fee: true,
    metadata: { goonOrderId, goonCompanyId, goonRefundId },
  }, { stripeAccount, idempotencyKey });
  ```
- `refund_application_fee: true` restitue la commission plateforme (frais d’application
  prélevés lors de la capture sur le compte connecté).
- Statuts provider acceptés : `succeeded` (→ `succeeded`) ou `pending` (→ `pending_provider`).

## PayPal Refund API

- Prérequis : compte PayPal marchand connecté (`paymentAccounts.paypal.merchantId`).
- Identifiant de capture : `SalesOrderPayment.providerTransactionId` (commande, statut
  `captured`/`partially_refunded`) ou à défaut `PaymentTransaction.externalId` (`captured`,
  lié à la commande/au rendez-vous).
- Appel : `POST /v2/payments/captures/{captureId}/refund`
  avec `{ amount: { currency_code, value }, note_to_payer? }`,
  `PayPal-Auth-Assertion` du marchand et `PayPal-Request-Id` idempotent.
- Statuts provider acceptés : `COMPLETED` (→ `succeeded`) ou `PENDING` (→ `pending_provider`).

## Mise à jour MongoDB

Après acceptation du provider :

1. **Historique** `PaymentRefund` : `status`, `refundId`, `transactionId`, `paymentId`,
   `providerPayload`, `processedAt`; conserve `companyId` (marchand), `merchantName`,
   `actorId` (utilisateur demandeur), `customerId` (client), `amountMinor`, `currency`, `reason`.
2. **Commande / rendez-vous** : `refundedMinor += amountMinor` ;
   `paymentStatus = 'refunded'` si le total est remboursé, sinon `'partially_refunded'`.
3. **Paiement commande** `SalesOrderPayment` : `refundedMinor`, `refundedAt`, `refundReason`,
   `lastRefundId`, statut `partially_refunded` ou `refunded`.
4. **Transactions** `PaymentTransaction` : les transactions capturées liées passent à
   `partially_refunded` ou `refunded`.
5. **Audit** `AuditLog` : action `payment.refund`, `companyId`, `actorId`, entité
   `sales_order`/`appointment`, champs `paymentStatus`, `amountMinor`, `status`, `method`,
   `reason`.
6. **Logs** : `paymentLogger.refund` / `paymentLogger.error`.

En cas d’échec provider : le `PaymentRefund` passe à `failed` avec `failureMessage` et
`processedAt`; la commande et le paiement ne sont pas modifiés; réponse `502` (ou code métier
`4xx`).

## Limites actuelles

- Les remboursements sont initiés par le marchand (pas d’endpoint public client).
- Un remboursement `pending_provider` est enregistré comme accepté; la confirmation finale
  dépend du tableau de bord provider (aucun webhook `REFUND.*` n’est encore traité).
- Les paiements de rendez-vous PayPal nécessitent une `PaymentTransaction` de capture pour être
  remboursés (créée automatiquement par `recordCapturedAppointment`).
