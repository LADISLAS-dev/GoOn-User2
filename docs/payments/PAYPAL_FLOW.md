# Flux PayPal

## Prérequis serveur

Variables d’environnement :

- `PAYPAL_MODE` (`sandbox` ou `live`)
- `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_PARTNER_ID`
- `PAYPAL_PARTNER_ATTRIBUTION_ID` (optionnel mais recommandé)
- `PAYPAL_WEBHOOK_ID`
- `ONLINE_PAYMENT_API_BASE_URL=https://api.goonapp.com`
- `ONLINE_PAYMENT_RETURN_URL=https://app.goonapp.com/payment-result`
- Optionnels : `PAYPAL_RETURN_URL`, `PAYPAL_CANCEL_URL`, `PAYPAL_CONNECT_RETURN_URL`

Sans ces identifiants, l’API répond `503` avec « PayPal Commerce Platform n’est pas configuré
sur le serveur. ». Aucun code ne peut fournir ces secrets à la place du marchand.

## 1. Onboarding marchand (Commerces / PayPal Commerce Platform)

1. Le propriétaire appelle `POST /api/payments/accounts/company/:companyId/paypal/connect`
   (ou l’ancienne route `POST /payment-accounts/company/:companyId/paypal/connect`) avec
   `{ "shareDataConsent": true }`.
2. `paymentAccountService.createPaypalOnboarding` :
   - obtient un jeton OAuth partenaire ;
   - crée une demande `POST /v2/customer/partner-referrals` avec les fonctionnalités
     `PAYMENT` et `REFUND`, le consentement `SHARE_DATA_CONSENT` et l’URL de retour
     `PAYPAL_CONNECT_RETURN_URL` (repli : `ONLINE_PAYMENT_RETURN_URL`) ;
   - enregistre `trackingId` et `onboardingStatus = 'pending'`.
3. Le marchand complète l’onboarding sur PayPal, puis revient sur GoOn.
4. `GET /api/payments/accounts/company/:companyId` (ou `/payment-accounts/company/:companyId`)
   vérifie l’intégration marchand et passe `onboardingStatus` à `connected` avec `merchantId`.
5. Les moyens de paiement publics n’exposent PayPal (`paymentOptions.paypal = true`) que si
   `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_PARTNER_ID`, `PAYPAL_WEBHOOK_ID` sont
   présents et que le commerce est connecté.

## 2. Création de commande PayPal

- Commande : `POST /api/payments/paypal/create-order` avec `{ "orderId": "..." }`
  (commande en `draft`, `paymentMethod = 'paypal'`).
- Rendez-vous : `POST /api/payments/paypal/create-order` avec `{ "appointmentId": "..." }`
  (rendez-vous `pending`, `paymentMethod = 'paypal'`).
- Accès : utilisateur propriétaire de la commande/rendez-vous ou marchand avec `orders:manage`.
- Contrôles : commande/rendez-vous non annulé, non expiré (`PAYMENT_SESSION_TTL_MINUTES`, défaut 24 h),
  non déjà payé/remboursé/annulé.
- `onlinePaymentService.createPaypalOrder` envoye `POST /v2/checkout/orders` avec
  `intent: AUTHORIZE`, `PayPal-Request-Id: goon_order_<id>` (idempotent), le marchand en `payee`
  et `PayPal-Auth-Assertion`.
- `return_url` : `PAYPAL_RETURN_URL` ou `https://api.goonapp.com/api/payments/paypal/return`.
- `cancel_url` : `PAYPAL_CANCEL_URL` ou `https://api.goonapp.com/api/payments/paypal/cancel?orderId=...`.
- Réponse : `paypalOrderId`, `checkoutUrl` / `approvalUrl`.
- Une `PaymentTransaction` `pending` est enregistrée (clé unique par commande/rendez-vous + commande PayPal).

Le checkout public existant (`POST /sales-orders/public/company/:companyId/checkout`) continue
d’appeler `createPaypalOrder` : aucun parcours existant n’est cassé.

## 3. Retour / autorisation

1. PayPal redirige le payeur vers `GET /api/payments/paypal/return?token=<paypalOrderId>&PayerID=...`
   (l’ancienne route `GET /online-payments/paypal/return` reste active).
2. Le handler (`onlinePaymentRoutes.paypalReturnHandler`) retrouve la commande/le rendez-vous par
   `paypalOrderId`, appelle `authorizePaypalOrder` (`POST /v2/checkout/orders/{id}/authorize`),
   stocke `paypalAuthorizationId` et passe `paymentStatus` à `authorized`.
3. Redirection finale vers `ONLINE_PAYMENT_RETURN_URL` avec `orderId`/`appointmentId` et
   `paymentStatus=authorized` (ou `failed`).

En cas d’annulation, `GET /api/payments/paypal/cancel` (ou `/online-payments/cancel`) marque la
commande/rendez-vous comme annulé si aucun paiement n’est capturé et redirige vers l’application.

## 4. Capture

- `POST /api/payments/paypal/capture-order` avec `{ "orderId": "..." }` ou
  `{ "appointmentId": "..." }`, authentifié marchand (`orders:manage`).
- Réutilise `captureOnlinePayment` (`POST /v2/payments/authorizations/{id}/capture`,
  `PayPal-Request-Id: goon_capture_<id>`) puis `recordCapturedPayment` /
  `recordCapturedAppointment` (statut `paid`, `PaymentTransaction` `captured`, points/coupons).
- Idempotent : si `paymentStatus === 'paid'`, retourne `alreadyCaptured: true`.
- Le flux existant de confirmation de commande (`POST /sales-orders/...` action confirm)
  continue d’utiliser le même service.

## 5. Annulation (void)

- `POST /api/payments/paypal/void-order` avec `{ "orderId": "..." }` ou `{ "appointmentId": "..." }`,
  marchand (`orders:manage`).
- Réutilise `voidOnlinePayment` (`POST /v2/payments/authorizations/{id}/void`) pour un paiement
  `authorized` uniquement, passe `paymentStatus` à `voided`, met à jour `PaymentTransaction`.
- Idempotent : si déjà `voided`, retourne `alreadyVoided: true`.

## 6. Remboursement

Voir `REFUNDS.md`. Route : `POST /api/payments/paypal/refund` avec
`{ "orderId" | "appointmentId", "amountMinor"?, "reason"?, "idempotencyKey"? }`.
Le remboursement PayPal s’appuie sur la capture enregistrée (`SalesOrderPayment.providerTransactionId`
ou `PaymentTransaction`) et appelle `POST /v2/payments/captures/{captureId}/refund`.

## 7. Webhook PayPal

- URL canonique : `POST https://api.goonapp.com/api/payments/paypal/webhook`
- Ancienne URL conservée : `POST https://api.goonapp.com/online-payments/webhooks/paypal`
- Vérification de signature via `POST /v1/notifications/verify-webhook-signature` avec
  `PAYPAL_WEBHOOK_ID`.
- Événements traités : `PAYMENT.AUTHORIZATION.CREATED`, `PAYMENT.CAPTURE.COMPLETED`,
  `PAYMENT.AUTHORIZATION.VOIDED`.
- Déduplication via `WebhookEvent` (`provider = 'paypal'`, `eventId = event.id`).
- En cas de montant/devise non conforme ou de compte non connecté : réponse `400` et événement
  marqué `failed` (retry possible).

## Erreurs fréquentes

| Message | Cause | Action |
| --- | --- | --- |
| « PayPal Commerce Platform n’est pas configuré sur le serveur. » | Identifiants `PAYPAL_*` absents | Renseigner les variables sur Render. |
| « Le webhook PayPal n’est pas configuré. » | `PAYPAL_WEBHOOK_ID` absent | Créer le webhook dans PayPal Developer et renseigner l’ID. |
| « Le compte PayPal du marchand n’est pas connecté. » | Onboarding marchand incomplet | Terminer l’onboarding puis rafraîchir le statut. |
| « L’URL de retour PayPal doit être configurée. » | `PAYPAL_CONNECT_RETURN_URL` et `ONLINE_PAYMENT_RETURN_URL` absents | Configurer une URL HTTPS. |
