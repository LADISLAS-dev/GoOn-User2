# Déploiement paiements

## 1. Domaine et service

- Backend principal : service Render `goon-user` (dossier `backend/`).
- Domaine public cible : `https://api.goonapp.com`.
- L’ancien service `goon-api` n’existe plus; ne plus utiliser son ancien domaine dans aucune variable.
- Render auto-déploie `main`; vérifier `/health` puis `/health/payments`.

## 2. Variables d’environnement

### Obligatoires paiements

```text
ONLINE_PAYMENT_API_BASE_URL=https://api.goonapp.com
ONLINE_PAYMENT_RETURN_URL=https://app.goonapp.com/payment-result
STRIPE_SECRET_KEY=<secret>
STRIPE_WEBHOOK_SECRET=<secret de signature webhook>
STRIPE_CONNECT_REDIRECT_URI=https://api.goonapp.com/payment-accounts/stripe/oauth/callback
STRIPE_CONNECT_RETURN_URL=https://api.goonapp.com/api/payments/stripe/return
STRIPE_CONNECT_REFRESH_URL=<URL de rafraîchissement onboarding>
PAYPAL_MODE=sandbox|live
PAYPAL_CLIENT_ID=<secret>
PAYPAL_CLIENT_SECRET=<secret>
PAYPAL_PARTNER_ID=<secret>
PAYPAL_PARTNER_ATTRIBUTION_ID=<id partenaire>
PAYPAL_WEBHOOK_ID=<id webhook>
```

### Optionnelles

```text
PAYMENTS_API_BASE_URL=https://api.goonapp.com   # alias de ONLINE_PAYMENT_API_BASE_URL
PAYPAL_RETURN_URL=https://api.goonapp.com/api/payments/paypal/return
PAYPAL_CANCEL_URL=https://api.goonapp.com/api/payments/paypal/cancel
STRIPE_RETURN_URL=https://api.goonapp.com/api/payments/stripe/return
STRIPE_CANCEL_URL=https://api.goonapp.com/api/payments/stripe/cancel
PAYPAL_CONNECT_RETURN_URL=https://app.goonapp.com/payment-result
PAYMENT_SESSION_TTL_MINUTES=1440
STRIPE_CONNECT_COUNTRY=US
STRIPE_CONNECT_CURRENCY=usd
STRIPE_CONNECT_WEBHOOK_SECRET=<ancien nom, repli si STRIPE_WEBHOOK_SECRET absent>
```

Règles :

- Aucun secret dans `render.yaml` ou Git (`sync: false` dans `render.yaml`).
- Si `PAYPAL_RETURN_URL` / `PAYPAL_CANCEL_URL` / `STRIPE_RETURN_URL` / `STRIPE_CANCEL_URL`
  sont absents, les URLs sont dérivées de `ONLINE_PAYMENT_API_BASE_URL` avec le domaine
  `https://api.goonapp.com` et les chemins `/api/payments/...`.
- `STRIPE_WEBHOOK_SECRET` est prioritaire sur `STRIPE_CONNECT_WEBHOOK_SECRET`.
- Sans identifiants `PAYPAL_*`, PayPal reste visible comme « non configuré » et renvoie `503`.

## 3. Domaine personnalisé Render

1. Render → service `goon-user` → Settings → Custom Domains → ajouter `api.goonapp.com`.
2. Créer l’enregistrement DNS demandé par Render (CNAME vers `goon-user.onrender.com` ou
   enregistrement fourni).
3. Attendre l’émission TLS puis vérifier `https://api.goonapp.com/health/ready`.
4. Mettre à jour les variables listées ci-dessus avec le domaine `https://api.goonapp.com`.

## 4. Webhooks providers

| Provider | URL à déclarer |
| --- | --- |
| Stripe | `https://api.goonapp.com/api/payments/stripe/webhook` |
| PayPal | `https://api.goonapp.com/api/payments/paypal/webhook` |

Anciennes URLs toujours acceptées : `/online-payments/webhooks/stripe` et
`/online-payments/webhooks/paypal`. Ne pas déclarer les deux à la fois pour un même provider.

Stripe : copier le signing secret dans `STRIPE_WEBHOOK_SECRET`.
PayPal : copier l’ID du webhook dans `PAYPAL_WEBHOOK_ID`.

## 5. Index MongoDB

Les nouveaux modèles créent des index uniques (`WebhookEvent`, `PaymentTransaction`,
`PaymentRefund`) et des index de performance. Après déploiement :

```bash
cd backend
npm run db:indexes
```

## 6. Vérifications post-déploiement

```bash
curl -sS https://api.goonapp.com/health
curl -sS https://api.goonapp.com/health/ready
curl -sS https://api.goonapp.com/health/payments
```

- `/health/payments` : `paypal.configured`, `paypal.webhookConfigured`, `stripe.configured`,
  `stripe.webhookConfigured`, `mongodb.connected`, `webhookQueue`.
- Tester un remboursement de test ou un petit paiement sandbox avant la production.
- Les routes historiques (`/online-payments/*`, `/payment-accounts/*`) restent actives pour
  l’application mobile et les intégrations existantes.

## 7. Checklist avant production

- [ ] Domaine `api.goonapp.com` actif en HTTPS et variables mises à jour.
- [ ] `STRIPE_SECRET_KEY` live et `PAYPAL_MODE=live` (après validation partenaire PayPal).
- [ ] Secrets webhook configurés et URLs déclarées chez Stripe et PayPal.
- [ ] `npm run db:indexes` exécuté.
- [ ] `GET /health/payments` ne montre aucun secret et indique les providers configurés.
- [ ] Tests paiements passés (`node --test tests/payments-*.test.js tests/payment-accounts.test.js`).
- [ ] Sauvegarde MongoDB récente avant mise en production.
