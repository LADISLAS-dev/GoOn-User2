# Checklist de mise en production

## Avant le déploiement

- [ ] `npm test` passe dans `backend/`.
- [ ] Les tests de `frontend/`, `merchant-web/` et `admin-web/` passent.
- [ ] Les builds admin et marchand passent avec les variables publiques.
- [ ] `npm audit --omit=dev` est relu et les risques acceptés sont documentés.
- [ ] `MONGODB_URI` pointe vers la bonne base.
- [ ] Une sauvegarde Atlas récente existe.
- [ ] `CORS_ORIGINS` contient les domaines exacts.
- [ ] `WORKERS_ENABLED` est défini.
- [ ] `GOON_EVENT_ENGINE_ENABLED` est défini.
- [ ] Les secrets Firebase, Stripe, PayPal, Resend et médias sont présents.
- [ ] `DELETED_ACCOUNT_EMAIL_SALT` est défini.
- [ ] `VITE_PREVIEW_AUTH=false` pour admin et marchand.
- [ ] Les webhooks Stripe/PayPal pointent vers la bonne URL.
- [ ] Les domaines Firebase autorisés incluent les domaines Render.

## Déploiement

- [ ] Déployer le backend.
- [ ] Vérifier `/health/live`.
- [ ] Vérifier `/health/ready`.
- [ ] Exécuter `npm run db:indexes`.
- [ ] Déployer admin.
- [ ] Déployer marchand.
- [ ] Vérifier les en-têtes statiques.
- [ ] Vérifier une connexion Firebase.
- [ ] Vérifier une route protégée.
- [ ] Vérifier un paiement de test.
- [ ] Vérifier une notification de test.
- [ ] Vérifier un upload de test.

## Sécurité

- [ ] Aucun secret dans Git.
- [ ] `.env` absent du dépôt.
- [ ] Clés `.p8`, `.p12`, `.jks` absentes du dépôt.
- [ ] Rate limit actif.
- [ ] CORS restreint.
- [ ] En-têtes Helmet présents.
- [ ] `/metrics` protégé si nécessaire.
- [ ] Logs sans jeton ni donnée sensible.
- [ ] Comptes Super Admin limités.
- [ ] Rôles et permissions vérifiés.

## Base de données

- [ ] Index créés.
- [ ] Index vérifiés avec `getIndexes()`.
- [ ] Aucune migration destructive prévue.
- [ ] Sauvegarde avant migration.
- [ ] Plan de rollback écrit.
- [ ] TTL validés ou refusés explicitement.

## Workers

- [ ] Une seule instance exécute les workers.
- [ ] `goon_worker_up` à 1 pour chaque worker.
- [ ] Campagnes programmées testées.
- [ ] Rappels de rendez-vous testés.
- [ ] Digest testé.
- [ ] Maintenance Rewards testée.

## Paiements

- [ ] Clés live configurées.
- [ ] Webhooks signés vérifiés.
- [ ] Idempotence vérifiée.
- [ ] Remboursement et annulation vérifiés.
- [ ] Journal des points cohérent.
- [ ] Aucun test sandbox présenté comme un test live.

## Mobile et web

- [ ] Build mobile EAS produit.
- [ ] Permissions caméra, galerie, GPS et notifications vérifiées sur appareil.
- [ ] Mode sombre vérifié.
- [ ] Mode hors ligne vérifié.
- [ ] Rotation vérifiée.
- [ ] Chrome, Safari, Firefox et Edge vérifiés.
- [ ] Navigation clavier vérifiée.
- [ ] Lecteur d’écran vérifié.
- [ ] Aucun test appareil/navigateur non exécuté n’est déclaré comme réussi.

## Après le déploiement

- [ ] Surveiller 30 minutes.
- [ ] Vérifier les 5xx.
- [ ] Vérifier la latence.
- [ ] Vérifier la mémoire.
- [ ] Vérifier les workers.
- [ ] Vérifier les paiements.
- [ ] Vérifier les notifications.
- [ ] Vérifier les uploads.
- [ ] Consigner l’heure et la version déployée.

## Rollback

- [ ] Version précédente identifiée.
- [ ] Commande de rollback connue.
- [ ] Base sauvegardée.
- [ ] Index additifs conservés.
- [ ] Communication préparée.
- [ ] `/health/ready` vérifié après rollback.
