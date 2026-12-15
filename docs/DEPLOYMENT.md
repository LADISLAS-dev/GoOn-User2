# Déploiement

## 1. Vue d’ensemble

| Service | Type | Dossier | Build | Start |
| --- | --- | --- | --- | --- |
| API | Render Web Service | `backend/` | `npm ci` | `npm start` |
| Admin | Render Static Site | `admin-web/` | `npm ci && npm run build` | statique |
| Marchand | Render Static Site | `merchant-web/` | `npm ci && npm run build` | statique |
| Mobile | Expo / EAS | `frontend/` | EAS Build | stores |

`render.yaml` déclare aujourd’hui uniquement `goon-admin`. Le backend et `merchant-web` doivent être ajoutés avant un déploiement complet.

## 2. Backend Render

Paramètres recommandés :

```text
Runtime: Node
Root Directory: backend
Build Command: npm ci
Start Command: npm start
Health Check Path: /health/ready
```

Variables minimales :

```text
NODE_ENV=production
MONGODB_URI=<Atlas SRV>
MONGODB_URI_DIRECT=<optionnel, repli>
CORS_ORIGINS=https://goon-admin.onrender.com,https://goon-merchant.onrender.com
WORKERS_ENABLED=true
GOON_EVENT_ENGINE_ENABLED=true
LOG_FORMAT=json
LOG_LEVEL=info
```

Ne jamais mettre de secret dans `render.yaml`. Utiliser `sync: false` pour les valeurs sensibles.

## 3. MongoDB Atlas

1. Créer un utilisateur dédié à l’API.
2. Autoriser les IP Render ou utiliser un accès réseau privé.
3. Activer les sauvegardes continues.
4. Créer les index avec `npm run db:indexes` après le déploiement.
5. Vérifier la version et les alertes Atlas.

Ne pas lancer `dropDatabase`, `deleteMany` ou une migration destructive sans sauvegarde.

## 4. Firebase

1. Créer un compte de service.
2. Fournir `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` ou `FIREBASE_SERVICE_ACCOUNT_JSON`.
3. Ajouter les domaines Render aux domaines autorisés Firebase.
4. Vérifier `FIREBASE_CHECK_REVOKED_TOKENS` selon le besoin.

## 5. Stripe et PayPal

Domaine public de l’API : `https://api.goonapp.com` (domaine personnalisé du service Render `goon-user`).
Toutes les URLs de retour et de webhook doivent utiliser ce domaine.
Les anciennes routes `/online-payments/*` et `/payment-accounts/*` restent actives.
Les nouvelles routes canoniques sont sous `/api/payments/*` (voir `docs/payments/API_REFERENCE.md`).

### Stripe

- `STRIPE_SECRET_KEY`
- `STRIPE_CONNECT_CLIENT_ID` / `_TEST` / `_LIVE`
- `STRIPE_WEBHOOK_SECRET` (repli : `STRIPE_CONNECT_WEBHOOK_SECRET`)
- `STRIPE_SUBSCRIPTION_WEBHOOK_SECRET`
- `STRIPE_CONNECT_REDIRECT_URI=https://api.goonapp.com/payment-accounts/stripe/oauth/callback`
- `STRIPE_CONNECT_RETURN_URL`
- Optionnels : `STRIPE_RETURN_URL`, `STRIPE_CANCEL_URL`

Webhooks :

```text
POST https://api.goonapp.com/api/payments/stripe/webhook
POST https://api.goonapp.com/online-payments/webhooks/stripe   (ancienne route conservée)
POST /subscriptions/webhooks/stripe
```

### PayPal

- `PAYPAL_MODE=sandbox|live`
- `PAYPAL_CLIENT_ID`
- `PAYPAL_CLIENT_SECRET`
- `PAYPAL_PARTNER_ID`
- `PAYPAL_PARTNER_ATTRIBUTION_ID`
- `PAYPAL_CONNECT_RETURN_URL` (repli : `ONLINE_PAYMENT_RETURN_URL`)
- `PAYPAL_WEBHOOK_ID`
- `ONLINE_PAYMENT_API_BASE_URL=https://api.goonapp.com`
- `ONLINE_PAYMENT_RETURN_URL=https://app.goonapp.com/payment-result`
- Optionnels : `PAYPAL_RETURN_URL`, `PAYPAL_CANCEL_URL`

Webhooks :

```text
POST https://api.goonapp.com/api/payments/paypal/webhook
POST https://api.goonapp.com/online-payments/webhooks/paypal   (ancienne route conservée)
```

### Variables options

- `PAYMENTS_API_BASE_URL` : alias de `ONLINE_PAYMENT_API_BASE_URL`.
- `PAYMENT_SESSION_TTL_MINUTES` : durée de vie d’une session de paiement (défaut 1440).

Les tests sandbox ne sont pas exécutés par le dépôt. Les valider dans les tableaux de bord fournisseurs avant la production.
Voir `docs/payments/DEPLOYMENT.md` pour le guide paiements complet.

## 6. Médias

### ImageKit

```text
IMAGEKIT_URL_ENDPOINT=https://ik.imagekit.io/<id>
```

### AWS S3 / SQS

```text
MEDIA_PIPELINE_ENABLED=true
MEDIA_STORAGE_PROVIDER=s3
AWS_REGION=
AWS_S3_BUCKET=
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
MEDIA_PROCESSING_QUEUE_URL=
AWS_CLOUDFRONT_DOMAIN=
```

Le worker médias se lance séparément :

```bash
cd backend
npm run media:worker
```

### Cloudinary

Cloudinary reste utilisé pour certains médias. Fournir les variables existantes du projet et vérifier les URLs publiques.

## 7. Admin et marchand

Build :

```bash
cd admin-web
npm ci
npm run build
```

```bash
cd merchant-web
npm ci
npm run build
```

Variables publiques :

```text
VITE_API_URL=https://goon-user.onrender.com
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_APP_ID=
VITE_PREVIEW_AUTH=false
```

Ne jamais activer `VITE_PREVIEW_AUTH` en production.

## 8. En-têtes statiques

Pour chaque site :

```text
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
Cache-Control: no-cache pour index.html
```

## 9. Feature flags

| Variable | Effet |
| --- | --- |
| `WORKERS_ENABLED` | Active les workers dans le processus web |
| `GOON_EVENT_ENGINE_ENABLED` | Active le dispatcher et les consommateurs d’événements |
| `MEDIA_PIPELINE_ENABLED` | Active le pipeline S3/SQS |
| `REWARDS_MAINTENANCE_DISABLED` | Désactive la maintenance Rewards |
| `FIREBASE_CHECK_REVOKED_TOKENS` | Vérifie la révocation Firebase |

## 10. Ordre de déploiement

1. Sauvegarder la base.
2. Déployer le backend.
3. Vérifier `/health/live` et `/health/ready`.
4. Créer les index (`npm run db:indexes`).
5. Déployer admin et marchand.
6. Vérifier les CORS.
7. Vérifier un paiement de test.
8. Vérifier une notification de test.
9. Surveiller 30 minutes.

## 11. Rollback

1. Redéployer la version précédente du backend.
2. Redéployer les sites statiques précédents.
3. Ne pas supprimer les index ajoutés.
4. Ne pas rollback la base sans sauvegarde.
5. Vérifier `/health/ready` et les logs.

## 12. Limites

- Pas de CI/CD versionné dans le dépôt à ce jour.
- Pas de tests Render, Stripe Sandbox, PayPal Sandbox ou Firebase exécutés.
- Les workers doivent tourner sur une seule instance.
