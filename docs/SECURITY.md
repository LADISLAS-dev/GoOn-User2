# Sécurité GoOn

## 1. Authentification

- Toutes les routes protégées utilisent `Authorization: Bearer <Firebase ID token>`.
- Vérification : `backend/middleware/authMiddleware.js` avec `firebase-admin`.
- Révocation optionnelle : `FIREBASE_CHECK_REVOKED_TOKENS=true`.
- Les comptes supprimés sont refusés via `DeletedAccount`.
- Les comptes suspendus sont refusés via `User.adminAccessStatus`.
- Aucun mot de passe n’est stocké par l’API : Firebase gère l’authentification.

Variables : `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON` ou `FIREBASE_SERVICE_ACCOUNT_PATH`.

## 2. Autorisation

- RBAC : `backend/services/rbacService.js`.
- Accès entreprise : `resolveCompanyAccess`.
- Permissions vérifiées route par route (`analytics:read`, `customers:read`, `orders:read`, etc.).
- Super Admin : `SUPER_ADMIN_UIDS` ou claim Firebase `superAdmin`.
- Les routes `/admin/gamification` utilisent `superAdminMiddleware`.

## 3. En-têtes HTTP

`backend/middleware/security.js` applique Helmet :

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: SAMEORIGIN`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Cross-Origin-Resource-Policy: cross-origin`
- HSTS en production via Helmet.

`x-powered-by` est désactivé.

## 4. CORS

- Liste blanche : `CORS_ORIGINS`, séparée par des virgules.
- Sans `Origin` (mobile, serveur à serveur), la requête est acceptée.
- Si `CORS_ORIGINS` est vide, toutes les origines sont acceptées pour compatibilité. Un avertissement est écrit en production.
- En production, définir au minimum les domaines admin et marchand.

Exemple :

```text
CORS_ORIGINS=https://goon-admin.onrender.com,https://goon-merchant.onrender.com
```

## 5. Rate limiting

- Middleware : `express-rate-limit`.
- Fenêtre : `RATE_LIMIT_WINDOW_MS` (60 000 ms par défaut).
- Maximum : `RATE_LIMIT_MAX` (600 par défaut).
- Les routes `/health`, `/health/*`, `/metrics` et les webhooks sont exclues.
- Le stockage est en mémoire : chaque instance a son propre compteur. Pour plusieurs instances, prévoir Redis.

## 6. Validation et injection

- `sanitizeRequest` supprime les clés commençant par `$`, contenant `.`, et les clés `__proto__`, `constructor`, `prototype`.
- Les identifiants sont validés avec `mongoose.Types.ObjectId.isValid` dans les routes concernées.
- Les corps sont validés par les services métier.
- Les clés pointées sont interdites dans les corps et requêtes. Les clients doivent envoyer des objets imbriqués.

Limite : ce filtre ne remplace pas une validation de schéma complète. Les nouvelles routes doivent valider leurs entrées.

## 7. Fichiers et médias

- Multer : `backend/middleware/upload.js`.
- Images : 10 Mo, type MIME image, vérification des octets avec `file-type`.
- Médias : 50 Mo, images et vidéos.
- Documents privés : PDF/TXT, 20 Mo, stockage temporaire privé.
- Messages : 15 Mo, images et documents bureautiques.
- Les noms de fichiers sont générés, l’extension est conservée.

Risque connu : les pièces jointes de chat sont stockées dans `backend/uploads/messages-media` et servies publiquement par `express.static('/uploads')`. Les noms sont aléatoires, mais l’accès n’est pas authentifié. Une migration vers un stockage privé signé est recommandée.

## 8. Secrets

- Les secrets sont lus dans l’environnement, jamais dans le code.
- `.gitignore` exclut `.env`, les clés Firebase, les fichiers `.p8`, `.p12`, `.jks` et les credentials.
- Ne jamais committer `backend/.env`, `AuthKey_*.p8`, `firebase-service.json`.
- Faire tourner immédiatement toute clé exposée.
- `DELETED_ACCOUNT_EMAIL_SALT` doit être défini en production. La valeur de secours ne doit pas être utilisée en production.

## 9. Webhooks et idempotence

- Stripe : corps brut, signature vérifiée avec `STRIPE_CONNECT_WEBHOOK_SECRET` et `STRIPE_SUBSCRIPTION_WEBHOOK_SECRET`.
- PayPal : vérification avec `PAYPAL_WEBHOOK_ID`.
- Les opérations de points utilisent des clés d’idempotence (`GoOnRewardsTransaction.idempotencyKey`).
- Les campagnes et récompenses utilisent des clés de déduplication.

## 10. CSRF

L’API utilise des jetons Bearer, pas de cookie de session. CSRF n’est donc pas applicable aujourd’hui.

Si un cookie de session est ajouté plus tard, ajouter une protection CSRF et `SameSite`.

## 11. Journalisation

- Chaque requête reçoit un `X-Request-Id`.
- Les logs JSON contiennent la méthode, le chemin, le statut, la durée et l’identifiant de requête.
- Les jetons et mots de passe ne doivent jamais être journalisés.
- Les anciens logs de synchronisation de jetons Expo ont été nettoyés : seul `hasToken` est conservé.
- `LOG_FORMAT=json` active les logs JSON. `LOG_LEVEL` filtre les niveaux.

## 12. Dépendances

`npm audit --omit=dev` signale encore des vulnérabilités, dont deux critiques liées à `mongoose`/`mongodb` (confusion d’environnement OIDC).

Décision : risque accepté temporairement, car l’API utilise une URI MongoDB classique et non l’authentification OIDC. Une montée de version majeure de Mongoose est à planifier avec une campagne de tests complète.

## 13. Points à corriger ensuite

1. Rendre les médias de chat privés.
2. Ajouter un rate limit partagé (Redis) pour plusieurs instances.
3. Définir `DELETED_ACCOUNT_EMAIL_SALT` en production.
4. Ajouter une validation de schéma systématique sur les nouvelles routes.
5. Planifier la montée de version Mongoose.
6. Vérifier les en-têtes des sites statiques marchand et admin dans Render.
