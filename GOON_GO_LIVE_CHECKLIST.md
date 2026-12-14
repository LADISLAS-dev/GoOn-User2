# GoOn — Checklist Go-Live

Date : 12 décembre 2026  
Statut : **checklist à exécuter**. Les cases ne sont cochées que si l’action a réellement été faite.

## 1. Avant le déploiement

- [ ] Sauvegarde Atlas complète et restauration testée sur staging.
- [ ] `INTEGRATIONS_ENCRYPTION_KEY` générée et stockée dans le gestionnaire de secrets.
- [ ] `CORS_ORIGINS` contient uniquement les domaines admin et merchant de production.
- [ ] `NODE_ENV=production`.
- [ ] `MONGODB_URI` et `MONGODB_URI_DIRECT` valides.
- [ ] Compte de service Firebase complet fourni.
- [ ] Clés Stripe live, PayPal live, e-mail et SMS configurées.
- [ ] `PUBLIC_API_URL` pointe vers le domaine public HTTPS.
- [ ] `render.yaml` relu : `numInstances: 1`, workers activés.
- [ ] Doublons `WebhookDelivery` détectés et nettoyés.
- [ ] Index créés et validés par `getIndexes()`.
- [ ] Politique de rotation des secrets définie.
- [ ] Plan de rollback écrit et testé.

## 2. Déploiement Render

- [ ] Déployer d’abord en staging.
- [ ] Vérifier les logs de démarrage : MongoDB, Firebase, workers.
- [ ] Vérifier `GET /health/ready` = 200.
- [ ] Vérifier `GET /api/v1/health` = 200.
- [ ] Vérifier `GET /api/v1/openapi.json` = 200.
- [ ] Vérifier `GET /api/v1/docs` = 200.
- [ ] Vérifier `GET /api/v1/me` sans jeton = 401.
- [ ] Vérifier `GET /admin/notifications` sans jeton = 401, avec un super-admin = 200.
- [ ] Vérifier `GET /metrics` et les histogrammes `_bucket`.
- [ ] Vérifier que les 9 workers sont à `true`.
- [ ] Vérifier l’absence de secret dans les logs.
- [ ] Vérifier le healthcheck Docker/Render sur `/health/ready`.

## 3. Tests Firebase réels

- [ ] Inscription e-mail.
- [ ] Connexion e-mail.
- [ ] Google Sign-In.
- [ ] Apple Sign-In (iOS).
- [ ] Rafraîchissement de jeton.
- [ ] Déconnexion.
- [ ] Suppression de compte.
- [ ] Règles Firestore/Storage.
- [ ] Push token réel Android.
- [ ] Push token réel iPhone.

## 4. Tests Stripe Sandbox

- [ ] Paiement carte réussi.
- [ ] Paiement refusé.
- [ ] 3D Secure.
- [ ] Webhook `checkout.session.completed`.
- [ ] Webhook rejoué sans double crédit.
- [ ] Remboursement.
- [ ] Abonnement.
- [ ] Échec de renouvellement.
- [ ] Timeout fournisseur.

## 5. Tests PayPal Sandbox

- [ ] Création d’ordre.
- [ ] Capture.
- [ ] Annulation.
- [ ] Webhook rejoué.
- [ ] Remboursement.
- [ ] Timeout fournisseur.

## 6. Tests Google Maps / Apple Maps

- [ ] Affichage de la carte Google sur Android.
- [ ] Affichage Apple Maps sur iPhone.
- [ ] Géocodage d’une adresse.
- [ ] Marqueurs de commerces.
- [ ] Recherche par rayon.
- [ ] Permission refusée.
- [ ] Position indisponible.
- [ ] Clé API absente ou invalide.

## 7. Tests navigateur admin

- [ ] Connexion Firebase.
- [ ] Dashboard.
- [ ] Recovery.
- [ ] Claims.
- [ ] Gamification.
- [ ] IA.
- [ ] Growth.
- [ ] Intégrations.
- [ ] Analytics.
- [ ] Permissions.
- [ ] Logs et audit.
- [ ] Export.
- [ ] Responsive desktop.
- [ ] Responsive tablette.
- [ ] Erreur réseau et reprise.

## 8. Tests navigateur merchant

- [ ] Dashboard.
- [ ] Analytics.
- [ ] CRM.
- [ ] Campagnes.
- [ ] Growth.
- [ ] Gamification.
- [ ] Rewards.
- [ ] Notifications.
- [ ] Import.
- [ ] Export.
- [ ] Responsive desktop.
- [ ] Responsive tablette.
- [ ] Campagne SMS avec fournisseur configuré et opt-in.
- [ ] Campagne SMS sans opt-in : refus attendu.

## 9. Tests Android

- [ ] Build EAS réel, pas Expo Go.
- [ ] Démarrage à froid.
- [ ] Connexion.
- [ ] Navigation.
- [ ] Notifications push.
- [ ] Deep links.
- [ ] Paiement.
- [ ] Upload média.
- [ ] Mode hors ligne.
- [ ] Rotation d’écran.
- [ ] Petite police / grande police.
- [ ] TalkBack.
- [ ] Consommation mémoire.
- [ ] Crash et reprise.

## 10. Tests iPhone

- [ ] Build EAS réel, pas Expo Go.
- [ ] Démarrage à froid.
- [ ] Connexion Apple.
- [ ] Navigation.
- [ ] Notifications push.
- [ ] Deep links.
- [ ] Paiement.
- [ ] Upload média.
- [ ] Mode hors ligne.
- [ ] Dynamic Type.
- [ ] VoiceOver.
- [ ] Consommation mémoire.
- [ ] Crash et reprise.

## 11. Tests de fiabilité

- [ ] MongoDB indisponible au démarrage.
- [ ] MongoDB coupé pendant une requête.
- [ ] Worker crash.
- [ ] Redémarrage serveur pendant un envoi.
- [ ] Webhook timeout.
- [ ] Stripe timeout.
- [ ] PayPal timeout.
- [ ] Double webhook.
- [ ] Double paiement.
- [ ] Double récompense.
- [ ] Double mission.
- [ ] Double badge.
- [ ] Double commande.
- [ ] File messaging saturée.
- [ ] Lease expiré repris.

## 12. Trafic réel

- [ ] Test de charge contrôlé (nombre d’utilisateurs et de commerces défini).
- [ ] Surveillance CPU, mémoire, event loop lag.
- [ ] Surveillance Mongo : connexions, latence, index.
- [ ] Surveillance workers : files, retries, dead letters.
- [ ] Surveillance webhooks : taux de succès, 4xx/5xx, latence.
- [ ] Surveillance notifications : push, digest, rappels.
- [ ] Alertes Grafana/Prometheus.
- [ ] Seuils d’alerte validés.
- [ ] Astreinte définie.

## 13. Rollback

- [ ] Ancienne image Render conservée.
- [ ] Procédure de rollback applicatif documentée.
- [ ] Rollback des index documenté.
- [ ] Sauvegarde Atlas disponible.
- [ ] Communication client préparée.
- [ ] Décision de rollback basée sur des seuils (erreurs 5xx, latence, paiements).

## 14. Ce qui n’a pas été coché

Toutes les cases de tests externes restent **non cochées**. Elles n’ont pas été exécutées dans cette phase. Ne pas considérer GoOn comme validé sur Render, Android, iPhone, navigateur réel, Firebase réel, Stripe Sandbox, PayPal Sandbox, Google Maps, Apple Maps ou trafic réel avant leur exécution.
