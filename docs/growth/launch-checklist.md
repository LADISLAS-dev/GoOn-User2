# Checklist de lancement — GoOn Growth & Launch

## 1. Audit et décisions

- [ ] Revue Mobile, Merchant, Admin, IA, Rewards, Gamification, CRM, Notifications, Analytics et Déploiement terminée.
- [ ] Problèmes P0 et P1 traités.
- [ ] Problèmes P2 et P3 documentés.
- [ ] Aucune fonctionnalité existante supprimée.
- [ ] Aucune API existante cassée.
- [ ] Aucune Phase 8 commencée.

## 2. Backend

- [ ] `npm ci` exécuté.
- [ ] `npm run db:indexes` exécuté.
- [ ] `/growth/health` répond 200.
- [ ] `/health/ready` répond 200.
- [ ] Les flags Growth existent.
- [ ] Les articles d’aide par défaut existent.
- [ ] Les routes publiques répondent sans token.
- [ ] Les routes privées répondent 401 sans token.
- [ ] Les routes admin répondent 403 sans Super Admin.

## 3. Onboarding utilisateur

- [ ] Les sept étapes s’affichent.
- [ ] Une étape peut être terminée.
- [ ] Une étape peut être ignorée.
- [ ] La progression est sauvegardée.
- [ ] Les centres d’intérêt sont limités et validés.
- [ ] Les catégories favorites sont sauvegardées.
- [ ] La localisation peut être accordée ou ignorée.
- [ ] Les notifications peuvent être accordées ou ignorées.
- [ ] Le profil peut être importé.
- [ ] Le tutoriel peut être terminé.

## 4. Onboarding commerçant

- [ ] Les 12 étapes s’affichent.
- [ ] La création du commerce est détectée.
- [ ] Le logo est détecté.
- [ ] Les photos sont détectées.
- [ ] Les horaires sont détectés.
- [ ] Les services sont détectés.
- [ ] Le catalogue est détecté.
- [ ] La récompense active est détectée.
- [ ] La campagne est détectée.
- [ ] Les notifications sont configurables.
- [ ] Le paiement connecté est détecté.
- [ ] L’employé est détecté.
- [ ] L’étape de lancement est validée.
- [ ] La progression est exacte.

## 5. Centre d’aide

- [ ] Recherche par mot-clé.
- [ ] Filtre par catégorie.
- [ ] Filtre par audience.
- [ ] Article détaillé.
- [ ] Étapes numérotées.
- [ ] Vidéo si disponible.
- [ ] Lien vers le support.
- [ ] Signalement de bug.
- [ ] Documentation intégrée.

## 6. Invitations et parrainage

- [ ] Création d’un code utilisateur.
- [ ] Création d’un code commerçant.
- [ ] Lien `goon://invite/CODE`.
- [ ] Limite d’utilisation.
- [ ] Date d’expiration.
- [ ] Révocation.
- [ ] Acceptation par un compte.
- [ ] Refus d’auto-parrainage.
- [ ] Refus d’un code expiré.
- [ ] Refus au-delà de la limite.
- [ ] Détection e-mail jetable.
- [ ] Limite quotidienne.
- [ ] Suivi des statuts.
- [ ] Journalisation.

## 7. Import / export

- [ ] Import CSV produits.
- [ ] Import JSON produits.
- [ ] Import CSV clients.
- [ ] Import CSV services.
- [ ] Limite de 1 000 lignes.
- [ ] Fichier vide refusé.
- [ ] Format inconnu refusé.
- [ ] Export CSV.
- [ ] Export JSON.
- [ ] Export XLS.
- [ ] Export PDF.
- [ ] Export analytics.
- [ ] Export commandes.
- [ ] Export campagnes.
- [ ] Export récompenses.
- [ ] Export CRM.
- [ ] En-tête `Content-Disposition`.
- [ ] Permission entreprise vérifiée.

## 8. Marketing automation

- [ ] Création d’un brouillon.
- [ ] Modification.
- [ ] Prévisualisation.
- [ ] Approbation explicite.
- [ ] Programmation.
- [ ] Annulation.
- [ ] Envoi push après approbation.
- [ ] Envoi e-mail après approbation.
- [ ] SMS non envoyé sans fournisseur.
- [ ] Envoi refusé avant approbation.
- [ ] Audience limitée à 1 000 destinataires.
- [ ] Statistiques cibles, envoyés, échecs.
- [ ] Aucun envoi automatique non approuvé.

## 9. Feedback

- [ ] Note.
- [ ] Avis.
- [ ] Suggestion.
- [ ] Bug.
- [ ] NPS.
- [ ] Satisfaction.
- [ ] Vote de fonctionnalité.
- [ ] Mes retours.
- [ ] Filtres admin.
- [ ] Changement de statut.
- [ ] Calcul NPS.

## 10. BI, AARRR et admin

- [ ] Acquisition.
- [ ] Activation.
- [ ] Rétention.
- [ ] Recommandation.
- [ ] Revenus.
- [ ] Comparaison de période.
- [ ] Funnel.
- [ ] Feature flags.
- [ ] Annonces.
- [ ] Bêta-testeurs.
- [ ] Journal des changements.
- [ ] Observabilité.

## 11. Sécurité

- [ ] Firebase vérifié côté serveur.
- [ ] RBAC entreprise appliqué.
- [ ] `superAdminMiddleware` appliqué.
- [ ] Aucun secret dans Git.
- [ ] Aucun secret dans `EXPO_PUBLIC_*`.
- [ ] Import limité et validé.
- [ ] Export limité à l’entreprise.
- [ ] Pas de données de paiement dans les réponses.
- [ ] Pas de contenu de message privé.
- [ ] Logs sans token ni mot de passe.
- [ ] Feature flags testés.
- [ ] Anti-fraude parrainage testé.

## 12. Tests

- [x] Tests backend : 753 tests, 0 échec (5 MongoDB ignorés sans variable de test).
- [x] Tests mobile : 229/229.
- [x] Tests merchant : 24/24.
- [x] Tests admin : 20/20.
- [x] Builds merchant et admin.
- [x] Index MongoDB : 99 modèles, 0 échec.
- [ ] Tests onboarding.
- [ ] Tests import/export.
- [ ] Tests campagnes.
- [ ] Tests invitations.
- [ ] Tests multi-utilisateurs.
- [ ] Tests de montée en charge.
- [ ] Tests de récupération.
- [ ] Tests E2E avec Firebase réel.
- [ ] Tests appareil Android.
- [ ] Tests appareil iPhone.
- [ ] Tests navigateur.
- [ ] Tests lecteur d’écran.

## 13. Documentation

- [ ] Guide utilisateur.
- [ ] Guide commerçant.
- [ ] Guide administrateur.
- [ ] Guide API.
- [ ] Guide déploiement.
- [ ] Guide exploitation.
- [ ] Checklist de lancement.
- [ ] Rapport final.

## 14. Déploiement

- [ ] Sauvegarde MongoDB.
- [ ] Index créés.
- [ ] Backend déployé.
- [ ] Admin déployé.
- [ ] Merchant déployé.
- [ ] Application mobile publiée.
- [ ] `CORS_ORIGINS` correct.
- [ ] `SUPER_ADMIN_UIDS` correct.
- [ ] E-mail configuré.
- [ ] Métriques protégées.
- [ ] Plan de rollback prêt.
- [ ] Flags activés progressivement.
- [ ] Surveillance active.

## 15. Go / No-Go

- [ ] Aucun P0 ouvert.
- [ ] Aucun P1 ouvert.
- [ ] Tests critiques verts.
- [ ] Sauvegarde et restauration vérifiées.
- [ ] Support prêt.
- [ ] Documentation publiée.
- [ ] Responsable lancement désigné.
- [ ] Fenêtre de surveillance définie.
- [ ] Décision Go documentée.
