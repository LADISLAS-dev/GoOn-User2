# GoOn — Phase 7 : Growth & Launch Platform

**Date :** 11 décembre 2026  
**Périmètre :** onboarding utilisateur et commerçant, centre d’aide, parrainage, import/export, marketing automation, feedback, BI, admin global, observabilité, croissance et documentation.  
**Règle :** aucune fonctionnalité existante supprimée, aucune API existante cassée, nouveaux endpoints additifs.  
**Phase 8 :** non commencée.

---

## 1. Audit

### 1.1 Périmètre examiné

Revue statique des parcours Mobile, Merchant, Admin, IA, Rewards, Gamification, CRM, Notifications, Analytics et Déploiement. Les moteurs existants sont réutilisés : authentification Firebase, RBAC entreprise, campagnes marchand, notifications, e-mails, Rewards, Analytics, gamification et journal d’audit.

### 1.2 P0 traités dans le périmètre Growth

| Risque | Traitement |
|---|---|
| Fonctionnalités Growth accessibles sans contrôle | Routes privées derrière Firebase, RBAC entreprise et Super Admin pour l’admin. |
| Campagne marketing envoyée sans validation | Approbation explicite obligatoire avant envoi. Un brouillon ne peut pas être envoyé. |
| Fonctionnalité impossible à couper en production | Six feature flags avec désactivation à chaud. |
| Import massif ou malformé | Limite de 1 000 lignes, validation des types et des champs. |
| Fuite de données entre commerces | Chaque route commerçant vérifie l’appartenance à l’entreprise. |

### 1.3 P1 traités dans le périmètre Growth

- Anti-fraude de parrainage : auto-parrainage, e-mail jetable, limite quotidienne, limite du code, détection réseau.
- Codes d’invitation à usage limité, expiration et révocation.
- Journalisation des changements de flags, annonces et bêta-testeurs.
- Centre d’aide recherchable et filtré par audience.
- Feedback avec statuts et calcul NPS.
- Observabilité : erreurs, workers, mémoire, SLO et alertes calculées.
- BI avec comparaison de période et funnel.

### 1.4 P2 / P3 non traités

- Fournisseur SMS non branché.
- Alertes non poussées vers Slack ou e-mail.
- QR généré en PNG par le serveur, mais pas encore imprimé dans l’app mobile.
- Pas de récompense de parrainage automatique depuis l’admin.
- PDF limité aux 80 premières lignes.
- Pas d’A/B testing ni de segmentation avancée.
- Pas de test de charge à grande échelle ni de test Firebase authentifié.

---

## 2. Code review

### 2.1 Backend ajouté

| Fichier | Rôle |
|---|---|
| `backend/routes/growthRoutes.js` | API Growth publique, utilisateur, commerçant et admin. |
| `backend/services/growthOnboardingService.js` | Progression utilisateur et checklist commerçant. |
| `backend/services/growthReferralService.js` | Codes, invitations, limites et anti-fraude. |
| `backend/services/growthDataTransferService.js` | Import CSV/JSON et export CSV/JSON/XLS/PDF. |
| `backend/services/growthMarketingService.js` | Automatisations, approbation, envoi et worker. |
| `backend/services/growthBusinessIntelligenceService.js` | BI, AARRR, funnel et observabilité. |
| `backend/services/growthPlatformService.js` | Aide, feedback, flags, annonces, bêta-testeurs et journal. |

### 2.2 Modèles ajoutés

`GrowthOnboarding`, `MerchantOnboarding`, `HelpArticle`, `GrowthReferralCode`, `GrowthReferral`, `FeedbackEntry`, `FeatureFlag`, `PlatformAnnouncement`, `BetaTester`, `MarketingAutomation`, `GrowthEvent`, `SystemChange`.

### 2.3 Intégration

- `backend/server.js` monte `/growth`, initialise les données par défaut et démarre le worker marketing.
- `backend/utils/metrics.js` expose un instantané pour l’observabilité.
- Aucune route existante renommée ou supprimée.

### 2.4 Points de revue

- Approbation obligatoire avant envoi.
- Limites d’audience et d’import.
- Index uniques sur les codes, slugs et clés de flags.
- TTL de 365 jours sur les événements Growth.
- Validation des permissions par entreprise.

---

## 3. Architecture

```mermaid
flowchart LR
  U[Utilisateur] --> API[Routes /growth]
  M[Commerçant] --> API
  A[Super Admin] --> API
  API --> ONB[Onboarding]
  API --> HELP[Centre d’aide]
  API --> REF[Parrainage]
  API --> DATA[Import / Export]
  API --> MKT[Marketing automation]
  API --> FB[Feedback]
  API --> BI[BI / AARRR]
  API --> ADM[Flags / Annonces / Bêta]
  ONB --> DB[(MongoDB)]
  REF --> DB
  DATA --> DB
  MKT --> DB
  FB --> DB
  BI --> DB
  ADM --> DB
  MKT --> NOTIF[Notifications / E-mail]
  BI --> METRICS[/metrics]
```

Les nouveaux modèles sont additifs. Les campagnes marketing restent séparées des campagnes existantes et de l’IA.

---

## 4. APIs

Toutes les routes sont sous `/growth`. Les réponses utilisent `{ success, data }`.

| Méthode | Route | Accès |
|---|---|---|
| GET | `/growth/health` | Public |
| GET | `/growth/help` | Public |
| GET | `/growth/help/:slug` | Public |
| GET | `/growth/announcements` | Public |
| GET | `/growth/invite/:code` | Public |
| GET | `/growth/invite/:code/qr` | Public, PNG |
| GET | `/growth/onboarding` | Utilisateur |
| PATCH | `/growth/onboarding` | Utilisateur |
| GET/POST | `/growth/invites` | Utilisateur |
| POST | `/growth/invites/accept` | Utilisateur |
| POST | `/growth/invites/:codeId/revoke` | Utilisateur |
| GET | `/growth/feedback/mine` | Utilisateur |
| POST | `/growth/feedback` | Utilisateur |
| GET | `/growth/merchant/:companyId/onboarding` | `modules:read` |
| PATCH | `/growth/merchant/:companyId/onboarding` | `modules:manage` |
| GET | `/growth/merchant/:companyId/bi` | `analytics:read` |
| GET/POST | `/growth/merchant/:companyId/automations` | `promotions:read` / `manage` |
| PATCH | `.../automations/:id` | `promotions:manage` |
| POST | `.../automations/:id/approve` | `promotions:manage` |
| POST | `.../automations/:id/send` | `promotions:manage` |
| POST | `.../automations/:id/cancel` | `promotions:manage` |
| GET | `/growth/merchant/:companyId/export` | `analytics:read` |
| POST | `/growth/merchant/:companyId/import` | `customers:create` |
| GET/POST | `/growth/merchant/:companyId/referrals` | `promotions:read` / `manage` |
| POST | `/growth/merchant/:companyId/feedback` | `modules:read` |
| GET | `/growth/admin/bi` | Super Admin |
| GET | `/growth/admin/observability` | Super Admin |
| GET/PATCH | `/growth/admin/flags` | Super Admin |
| GET/POST/PATCH | `/growth/admin/announcements` | Super Admin |
| GET/POST/PATCH | `/growth/admin/beta-testers` | Super Admin |
| GET/PATCH | `/growth/admin/feedback` | Super Admin |
| POST | `/growth/admin/invites` | Super Admin |
| GET | `/growth/admin/referrals` | Super Admin |
| GET | `/growth/admin/system-changes` | Super Admin |
| POST | `/growth/admin/defaults` | Super Admin |

Un flag désactivé renvoie HTTP 403 avec `FEATURE_DISABLED`.

---

## 5. Mobile

Le parcours utilisateur couvre :

- présentation interactive ;
- centres d’intérêt ;
- catégories favorites ;
- autorisation de localisation ;
- autorisation de notifications ;
- import de profil ;
- progression ;
- tutoriel ;
- étape ignorable.

Le centre d’aide permet la recherche, les catégories, les guides, les vidéos et le support. Le parrainage affiche le code, le lien de partage et les statistiques. Le feedback couvre note, avis, suggestion, bug, NPS et vote.

**Vérification :** les tests automatisés et la revue visuelle sont exécutés séparément. Aucun test appareil, caméra, GPS ou lecteur d’écran n’est confirmé dans ce rapport.

---

## 6. Merchant

La page Growth couvre :

- checklist de lancement en 12 étapes ;
- progression calculée depuis les données réelles ;
- indicateurs clients, commandes, revenus, récompenses, campagnes ;
- comparaison avec la période précédente ;
- automatisations marketing ;
- import/export ;
- parrainage ;
- feedback ;
- accès au centre d’aide.

La checklist détecte le commerce, le logo, les photos, les horaires, les services, le catalogue, la récompense, la campagne, les notifications, les paiements, l’employé et l’état de lancement.

---

## 7. Admin

La console Growth affiche :

- utilisateurs, commerces, commandes et revenus ;
- onboarding et activation ;
- rétention et parrainage ;
- Rewards, gamification et IA ;
- campagnes et feedback ;
- NPS et bêta-testeurs ;
- AARRR et funnel ;
- observabilité, alertes et SLO ;
- flags, annonces, bêta-testeurs et journal.

Les campagnes globales existantes e-mail/push restent dans le module **Email & Push**.

---

## 8. Marketing

Types : inactifs, anniversaire, VIP, panier abandonné, déjeuner, week-end, nouveau client, personnalisé.  
Canaux : push, e-mail, SMS.

Le cycle est : brouillon → approbation → programmation → envoi → annulation.  
Un envoi sans approbation est refusé. Le worker ne traite que les campagnes approuvées et programmées.

Le canal SMS est prévu dans le modèle et l’API, mais aucun fournisseur n’est branché. Une campagne SMS est marquée en échec avec un message explicite, sans faux succès.

---

## 9. Analytics

La BI fournit :

- acquisition ;
- activation ;
- rétention ;
- recommandation ;
- revenus ;
- funnel ;
- comparaison avec la période précédente ;
- adoption Rewards, gamification, campagnes et IA ;
- NPS ;
- bêta-testeurs.

Les montants sont stockés en centimes. Les périodes sont paramétrables avec `from` et `to`.

---

## 10. Sécurité

- Authentification Firebase côté serveur.
- RBAC entreprise sur chaque route commerçant.
- Super Admin sur toutes les routes admin.
- Feature flags à chaud.
- Import limité et validé.
- Export limité à l’entreprise.
- Anti-fraude de parrainage.
- Aucune donnée de paiement ou de message privé dans les réponses Growth.
- Journal des changements de configuration.
- Aucun entraînement de modèle dans cette phase.

---

## 11. Tests

### 11.1 Résultats observés

| Suite | Résultat |
|---|---|
| Backend `npm test` | **753 tests, 743 pass, 10 skipped, 0 fail** |
| Backend avec MongoDB de test | **753 tests, 748 pass, 5 skipped, 0 fail** |
| Growth core | **6/6** |
| Growth routes + QR | **6/6** |
| Growth charge (100 requêtes) | **1/1**, 100 × 200 en 91 ms local |
| Growth MongoDB (onboarding, parrainage, marketing, import/export, BI) | **5/5** |
| Mobile | **229/229** |
| Merchant web | **24/24** |
| Admin web | **20/20** |
| Merchant build | **OK** (`GrowthPage` 26.90 kB / 8.29 kB gzip) |
| Admin build | **OK** (avertissement de chunk existant) |
| Index MongoDB | **99 modèles, 0 échec** |

### 11.2 Vérifications exécutées

- onboarding utilisateur : 7 étapes, progression, choix et « tout ignorer » ;
- onboarding commerçant : 12 étapes, checklist issue des données réelles ;
- parrainage : auto-parrainage bloqué, plafond, code inconnu, qualification, récompense ;
- import CSV de produits et JSON de clients ;
- export CSV avec lignes réelles ;
- campagne : envoi refusé avant approbation, envoi après approbation ;
- feedback NPS ;
- BI utilisateur et commerçant ;
- routes publiques, 401 des routes privées et QR PNG ;
- charge publique : 100 requêtes simultanées, 100 réponses 200 ;
- `/growth/health` et `/growth/help` sur serveur local + MongoDB local.

### 11.3 Non exécuté ou non confirmé

- tests Firebase avec un vrai ID token ;
- tests E2E multi-utilisateurs avec comptes réels ;
- tests de montée en charge ;
- tests de récupération après panne ;
- tests navigateur et appareil ;
- captures visuelles.

---

## 12. Documentation

Guides créés :

- `docs/growth/user-guide.md`
- `docs/growth/merchant-guide.md`
- `docs/growth/admin-guide.md`
- `docs/growth/api-guide.md`
- `docs/growth/deployment-guide.md`
- `docs/growth/operations-guide.md`
- `docs/growth/launch-checklist.md`

Le présent rapport complète ces guides. Le guide `PRODUCTION_GUIDE.md` reste la référence pour Firebase, EAS et notifications.

---

## 13. Captures

Aucune capture Phase 7 n’a été produite. Les interfaces n’ont pas été vérifiées visuellement dans ce rapport. Les captures existantes des phases précédentes ne prouvent pas le rendu des nouveaux écrans.

---

## 14. Risques restants

| Risque | Sévérité | Mitigation |
|---|---|---|
| SMS non branché | Moyenne | Architecture prête ; message d’échec explicite ; ne pas annoncer l’envoi. |
| E-mail dépend de Resend | Moyenne | Vérifier `RESEND_API_KEY`, `EMAIL_FROM`, `PUBLIC_API_URL`. |
| PDF limité à 80 lignes | Faible | Utiliser CSV/JSON pour les gros volumes. |
| XLS au format HTML | Faible | Ouvrir avec un tableur compatible ; migrer vers un vrai générateur si besoin. |
| QR non affiché dans l’app mobile | Faible | Endpoint PNG prêt ; ajouter l’image à l’écran de partage. |
| Récompense de parrainage non automatique | Moyenne | Qualifier manuellement ; brancher Rewards après validation. |
| Alertes non poussées | Moyenne | Surveiller le tableau de bord et `/metrics`. |
| Tests E2E et Firebase absents | Élevée | Exécuter avant go-live. |
| UI non vérifiée visuellement | Moyenne | Revue navigateur, appareil et accessibilité. |
| Charge non mesurée | Moyenne | Test de montée en charge avant lancement. |

---

## 15. Checklist de lancement

La checklist complète est dans `docs/growth/launch-checklist.md`. Points bloquants :

- [ ] Index MongoDB créés.
- [ ] `/growth/health` et `/health/ready` en 200.
- [ ] Aucun P0/P1 ouvert.
- [ ] Tests backend et interfaces verts.
- [ ] Tests Firebase authentifiés exécutés.
- [ ] Campagnes : approbation et refus avant approbation vérifiés.
- [ ] Import/export vérifiés sur un fichier réel.
- [ ] Parrainage : plafond, expiration et auto-parrainage vérifiés.
- [ ] Feature flags testés.
- [ ] Sauvegarde et restauration testées.
- [ ] Revue visuelle mobile, merchant et admin effectuée.
- [ ] Plan de rollback prêt.
- [ ] Support et documentation publiés.
- [ ] Décision Go documentée.

**Phase 8 non commencée.**
