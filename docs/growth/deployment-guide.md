# Guide de déploiement — GoOn Growth

## 1. Prérequis

- Node.js 20 ou plus.
- MongoDB accessible depuis le service backend.
- Projet Firebase configuré côté backend et interfaces.
- Variables d’environnement serveur renseignées.
- `SUPER_ADMIN_UIDS` contient les UID Firebase des Super Admins.
- `CORS_ORIGINS` contient les origines des interfaces web.
- Pour les e-mails : `RESEND_API_KEY`, `EMAIL_FROM` et, si nécessaire, `PUBLIC_API_URL`.
- Pour les métriques protégées : `METRICS_TOKEN`.

Aucune variable spécifique n’est obligatoire pour activer Growth. Les flags sont stockés en base et activés par défaut.

## 2. Base de données

Avant le premier démarrage :

```bash
cd backend
npm ci
npm run db:indexes
```

Cela crée les index des modèles Growth, dont :

- `GrowthOnboarding.userId` unique ;
- `MerchantOnboarding.companyId` unique ;
- `GrowthReferralCode.code` unique ;
- `GrowthReferral` par invitation et code ;
- `HelpArticle.slug` unique ;
- `FeatureFlag.key` unique ;
- `GrowthEvent` avec rétention de 365 jours.

Les index doivent être créés avant d’exposer les routes en production.

## 3. Démarrage backend

```bash
cd backend
NODE_ENV=production PORT=3000 npm start
```

Au démarrage, le serveur :

1. se connecte à MongoDB ;
2. initialise la gamification ;
3. initialise les modules IA ;
4. crée les articles d’aide et les flags Growth ;
5. synchronise les catalogues ;
6. démarre les workers, dont le worker marketing.

Vérifications :

```bash
curl -fsS https://votre-api/growth/health
curl -fsS https://votre-api/health/ready
curl -fsS https://votre-api/metrics
```

`/growth/health` doit renvoyer `success: true`, le nombre de flags et d’articles.

## 4. Interfaces web

### Merchant

```bash
cd merchant-web
npm ci
VITE_API_URL=https://votre-api npm run build
```

Servir `dist/` avec le domaine merchant. Configurer Firebase dans `.env.production` ou dans le système de secrets du fournisseur.

### Admin

```bash
cd admin-web
npm ci
VITE_API_URL=https://votre-api npm run build
```

Servir `dist/` sur un domaine séparé. Vérifier que le compte de test est Super Admin via `/admin/access`.

## 5. Application mobile

Suivre `PRODUCTION_GUIDE.md` pour Firebase, EAS, notifications et signatures.

Avant publication :

- vérifier les permissions de localisation et de notifications ;
- tester l’onboarding sur un appareil réel ;
- vérifier les liens `goon://invite/CODE` ;
- vérifier le centre d’aide hors ligne et en ligne ;
- tester le masquage des recommandations ;
- vérifier la suppression de compte et le cache privé.

## 6. Ordre de déploiement recommandé

1. Sauvegarde MongoDB.
2. Déployer le backend avec les flags Growth à `false` si nécessaire.
3. Exécuter `npm run db:indexes`.
4. Vérifier `/growth/health` et `/health/ready`.
5. Déployer l’admin.
6. Déployer le merchant.
7. Publier l’application mobile.
8. Activer les flags un par un :
   - `growth_help`
   - `growth_onboarding`
   - `growth_merchant_onboarding`
   - `growth_feedback`
   - `growth_referrals`
   - `growth_marketing`
9. Surveiller erreurs, latence et adoption.

## 7. Rollback

Rollback applicatif :

1. redéployer la version précédente du backend et des interfaces ;
2. ne pas supprimer les nouvelles collections ;
3. désactiver les flags Growth ;
4. conserver les données pour analyse.

Les modèles ajoutés sont additifs. Aucune migration destructive n’est nécessaire pour revenir à la version précédente.

## 8. Vérifications après déploiement

- Connexion utilisateur.
- Onboarding : étape terminée et étape ignorée.
- Centre d’aide : recherche et article.
- Feedback : création et lecture.
- Code d’invitation : création, acceptation, limite.
- Merchant : checklist et progression.
- Import CSV de 2 lignes.
- Export CSV et JSON.
- Campagne : brouillon, approbation, envoi refusé avant approbation.
- Admin : BI, flags, annonce, bêta-testeur.
- Observabilité : erreurs et workers.
- Aucun 5xx dans les logs.

## 9. Variables sensibles

Ne jamais placer dans Git ou dans une variable `EXPO_PUBLIC_*` :

- clé de service Firebase ;
- `MONGODB_URI` ;
- `RESEND_API_KEY` ;
- `METRICS_TOKEN` ;
- secrets Stripe ou PayPal.

Utiliser le gestionnaire de secrets du fournisseur.

## 10. Limites de cette phase

- Aucun fournisseur SMS n’est configuré.
- Les exports PDF sont simples et limités.
- Les tests Firebase authentifiés et les tests appareil doivent être exécutés avant go-live.
