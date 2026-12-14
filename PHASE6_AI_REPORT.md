# GoOn — Phase 6 : AI Business Intelligence Platform

**Date :** 11 décembre 2026  
**Périmètre :** moteur IA central, recommandations utilisateur, assistant commerçant, campagnes, prévisions, gamification, page « Pour vous », tableau de bord admin, sécurité, tests et rapport.
**Règle respectée :** aucune fonctionnalité existante supprimée, aucune API existante cassée, nouveaux endpoints additifs.

---

## 1. Audit

### 1.1 Méthode

Revue de l’architecture existante : Rewards, Gamification, Merchant, Analytics, CRM, Notifications, Paiements, Commandes, Rendez-vous, Chat, Profils, Admin. Lecture des routes, services, modèles et écrans déjà présents. Les moteurs existants ont été réutilisés :

- `merchantInsightsService`
- `salesPredictionService`
- `customerSegmentationService`
- `campaignSuggestionService`
- `merchantGamificationService`
- `recommendationService`
- `businessRecommendationExplanationService`
- `rbacService`
- `MerchantCampaign` et son worker

### 1.2 P0 — corrigés

| # | Constat | Correction |
|---|---|---|
| P0-1 | Aucun moteur IA central : chaque écran aurait recalculé ses règles. | `AI Engine` modulaire avec registre, timeout, cache, jobs, historique, événements et métriques. |
| P0-2 | Une campagne générée pouvait être planifiée puis envoyée automatiquement par le worker. | L’écran IA crée toujours un brouillon **non programmé**. La programmation, la modification et l’annulation passent par l’écran Campagnes après action explicite du commerçant. |
| P0-3 | Aucun interrupteur admin pour désactiver une fonctionnalité IA. | `AIModuleConfig` + cinq interrupteurs dans `AI Intelligence`. |
| P0-4 | Risque d’exposer des données client dans les explications. | Agrégats uniquement : compteurs, montants, heures, produits, récompenses. Aucun nom, e-mail, message ou paiement client dans les réponses IA. |
| P0-5 | Un module IA en erreur pouvait faire échouer la requête complète. | Isolation par module, timeout, réponse `degraded`, cache et journalisation. Les autres modules et GoOn continuent. |
| P0-6 | Routes IA sans contrôle d’accès adapté. | `authMiddleware`, RBAC entreprise (`analytics:read`, `promotions:manage`, `customers:read`) et `superAdminMiddleware` pour l’admin. |

### 1.3 P1 — corrigés

| # | Constat | Correction |
|---|---|---|
| P1-1 | Recalcul complet à chaque ouverture. | Cache mémoire + MongoDB, TTL par module. |
| P1-2 | Aucune trace des calculs et décisions. | `AIJob`, `AIHistory`, `AIEvent`, `AI Metrics`. |
| P1-3 | Recommandations sans explication ni confiance. | `reason`, `dataSources`, `computedAt`, `score`, `confidence`, `explanation`. |
| P1-4 | Risque de lassitude sur les suggestions gamification. | Fréquence limitée à 7 jours, puis révision. |
| P1-5 | Aucune prévision avec incertitude. | Confiance, facteurs et bornes haute/basse pour ventes, fréquentation et récompenses. |
| P1-6 | Aucun moyen de masquer une suggestion. | `hiddenAt`, endpoint de masquage, retrait du cache utilisateur. |

### 1.4 P2 / P3 — non corrigés

- **P2** : le premier appel après expiration du cache calcule encore dans la requête (timeout 8–12 s). Une pré-cuisson par worker est recommandée.
- **P2** : le moteur est déterministe et statistique ; ce n’est pas un LLM et il n’utilise pas d’embeddings.
- **P2** : la « précision estimée » est un proxy d’acceptation, pas une validation métier.
- **P2** : pas d’opt-out global des recommandations ; l’utilisateur masque suggestion par suggestion.
- **P2** : pas de test de charge à grande échelle, pas de test Firebase authentifié, pas de test appareil/navigateur.
- **P2** : les métriques en mémoire repartent à zéro au redémarrage ; les agrégats MongoDB restent disponibles.
- **P3** : pas d’A/B testing, pas de recherche vectorielle, pas de personnalisation temps réel.

---

## 2. Code review

### 2.1 Backend ajouté

| Fichier | Rôle |
|---|---|
| `backend/services/ai/aiEngine.js` | Registre des modules, activation, cache, timeout, jobs, historique, événements. |
| `backend/services/ai/aiCache.js` | Cache mémoire + MongoDB avec TTL. |
| `backend/services/ai/aiJobs.js` | Exécution tracée d’un job IA. |
| `backend/services/ai/aiEvents.js` | Bus d’événements + persistance. |
| `backend/services/ai/aiHistory.js` | Journal des décisions et exécutions. |
| `backend/services/ai/aiMetrics.js` | Compteurs, erreurs, cache, durées par module. |
| `backend/services/ai/aiModules.js` | Enregistrement des cinq modules. |
| `backend/services/ai/aiUserRecommendationService.js` | Recommandations « Pour vous ». |
| `backend/services/ai/aiMerchantAssistantService.js` | Analyse commerçant explicable. |
| `backend/services/ai/aiCampaignGeneratorService.js` | Brouillons de campagnes. |
| `backend/services/ai/aiAnalyticsService.js` | Prévisions et comparaisons. |
| `backend/services/ai/aiGamificationSuggestionService.js` | Missions, défis, bonus, badges, paliers. |
| `backend/services/ai/aiAdminService.js` | Agrégats du tableau de bord admin. |
| `backend/routes/aiIntelligenceRoutes.js` | API `/ai`. |

### 2.2 Backend modifié

- `backend/server.js` : montage de `/ai`, initialisation des modules au démarrage.
- `backend/tests/ai-core.test.js` : 10 tests.
- `backend/tests/ai-routes.test.js` : 4 tests.
- `backend/tests/ai-performance.test.js` : 3 tests.

### 2.3 Modèles ajoutés

`AIModuleConfig`, `AIRecommendation`, `AIInsight`, `AIForecast`, `AIJob`, `AIEvent`, `AIHistory`, `AICacheEntry`.

Index et TTL ajoutés. `npm run db:indexes` créera les index sur les 87 modèles.

### 2.4 Frontend

- Mobile : `frontend/screens/ForYouScreen.js`, `frontend/utils/aiFormat.js`, API dans `frontend/services/api.js`, route `ForYou`, carte d’entrée dans `HomeScreen`.
- Merchant : `merchant-web/src/pages/AIPage.jsx`, `merchant-web/src/aiFormat.js`, entrée `IA` dans la navigation.
- Admin : `admin-web/src/AIPanel.jsx`, `admin-web/src/aiFormat.js`, entrée `AI Intelligence`.

### 2.5 Compatibilité

Aucune route existante n’a été supprimée ou renommée. Les routes `/ai` existantes (brouillons, conversations, insights) restent montées. Les nouveaux endpoints sont distincts (`/ai/for-you`, `/ai/merchant/...`, `/ai/admin/...`).

---

## 3. Architecture IA

```mermaid
flowchart LR
  U[Utilisateur] --> API[Routes /ai]
  M[Commerçant] --> API
  A[Super Admin] --> API
  API --> E[AI Engine]
  E --> C[AIModuleConfig]
  E --> K[Cache]
  E --> J[Jobs]
  E --> H[History]
  E --> V[Events]
  E --> X[Metrics]
  E --> R1[Recommandations]
  E --> R2[Assistant commerçant]
  E --> R3[Campagnes]
  E --> R4[Prévisions]
  E --> R5[Gamification]
  R1 --> DB[(MongoDB)]
  R2 --> DB
  R3 --> DB
  R4 --> DB
  R5 --> DB
```

Chaque module est indépendant. Le moteur vérifie l’activation, lit le cache, exécute le module dans un job avec timeout, écrit le cache, l’historique, l’événement et les métriques. Une erreur est isolée.

---

## 4. Nouveaux modèles

| Modèle | Contenu | TTL |
|---|---|---|
| `AIModuleConfig` | Activation par module, auteur de la modification. | Non |
| `AIRecommendation` | Recommandation, score, confiance, sources, masquage, clic, acceptation. | 7 jours |
| `AIInsight` | Constat commerçant ou suggestion gamification. | 7 jours |
| `AIForecast` | Dernière prévision par entreprise et métrique. | 30 minutes |
| `AIJob` | Statut, durée, erreur, résultat résumé. | 90 jours |
| `AIEvent` | Événement du moteur. | 90 jours |
| `AIHistory` | Décision ou exécution importante. | 180 jours |
| `AICacheEntry` | Cache persistant. | TTL par entrée |

---

## 5. APIs

| Méthode | Route | Accès |
|---|---|---|
| GET | `/ai/health` | Public, noms des modules |
| GET | `/ai/for-you` | Utilisateur authentifié |
| POST | `/ai/for-you/:id/hide` | Propriétaire |
| POST | `/ai/for-you/:id/click` | Propriétaire |
| POST | `/ai/for-you/:id/accept` | Propriétaire |
| GET | `/ai/merchant/:companyId/assistant` | `analytics:read` |
| POST | `/ai/merchant/:companyId/campaigns/generate` | `promotions:manage` |
| GET | `/ai/merchant/:companyId/forecasts` | `analytics:read` |
| GET | `/ai/merchant/:companyId/gamification-suggestions` | `customers:read` ou `analytics:read` |
| GET | `/ai/admin/dashboard` | Super Admin |
| PATCH | `/ai/admin/modules/:key` | Super Admin |
| POST | `/ai/admin/recompute` | Super Admin |

Les réponses utilisent `{ success, enabled, cached, degraded, data }`. Un module désactivé renvoie `enabled: false`; un module en erreur renvoie `degraded: true` avec `data: null`.

---

## 6. Mobile

Nouvel écran `Pour vous` :

- recommandations groupées par type ;
- explication, confiance et sources ;
- action « Masquer » ;
- clic suivi ;
- navigation vers les écrans existants (commerce, récompense, promotion, événement) ;
- états chargement, vide, erreur et module désactivé ;
- entrée depuis l’accueil.

Le code est couvert par les tests de formatage et la suite mobile. **Aucun test sur appareil, caméra, GPS, rotation, mode sombre ou notification push n’a été exécuté dans cette phase.** L’écran n’a pas été vérifié visuellement.

---

## 7. Merchant

Nouvelle page `IA` :

- ventes payées, évolution, commandes, clients fidèles/perdus, panier moyen ;
- explications « pourquoi les ventes montent/baissent » ;
- heures les plus rentables ;
- produits populaires ;
- récompenses efficaces ;
- moment conseillé pour une campagne ;
- prévisions ventes, fréquentation, récompenses, risque de perte, croissance ;
- générateur de campagne avec aperçu ;
- suggestions gamification avec fréquence limitée.

La génération crée un brouillon non programmé. La page renvoie vers Campagnes pour modifier, planifier ou annuler. Aucun envoi automatique.

---

## 8. Admin

Nouvelle section `AI Intelligence` :

- recommandations, précision estimée, acceptation, clics, utilisation, impact, coût, erreurs, temps moyen ;
- activation/désactivation des cinq modules ;
- derniers jobs IA ;
- historique des décisions ;
- recalcul du cache.

Les routes admin sont réservées au Super Admin.

---

## 9. Analytics

Prévisions produites :

- ventes ;
- fréquentation ;
- utilisation des récompenses ;
- risque de perte client ;
- croissance.

Chaque prévision affiche une confiance, des facteurs et, quand disponible, une borne basse et haute. Les comparaisons portent sur 30 jours contre les 30 jours précédents.

---

## 10. Sécurité

- Aucune donnée de paiement, aucun message privé, aucun token, aucun mot de passe.
- Recommandations basées sur catégories, favoris, signaux, récompenses et catalogues publics.
- Analyses commerçant basées sur des agrégats ; aucun nom ou e-mail client.
- RBAC entreprise sur chaque route commerçant.
- Super Admin sur les routes d’administration.
- Campagnes : brouillon obligatoire, aucune programmation automatique depuis l’IA.
- Modules désactivables ; un module isolé ne bloque pas les autres.
- Journalisation des calculs, masquages, clics, campagnes générées, bascules admin et recalculs.
- Aucun entraînement sur les données utilisateur.

---

## 11. Tests

### 11.1 Résultats exécutés

| Suite | Résultat |
|---|---|
| Backend `npm test` | **735 tests, 730 pass, 5 skipped, 0 fail** |
| AI core | **10/10 pass** |
| AI routes | **4/4 pass** |
| AI performance/consistency | **3/3 pass** |
| AI charge (100 requêtes `/ai/health` simultanées) | **1/1 pass**, 100 × 200 en moins de 5 s (mesure locale 91 ms) |
| Mobile | **224/224 pass** |
| Merchant web | **19/19 pass** |
| Admin web | **14/14 pass** |
| Merchant build | **OK** (AI page 16,26 Ko / 5,36 Ko gzip) |
| Admin build | **OK** (avertissement de chunk existant) |

### 11.2 Vérifications d’intégration

- `/ai/health` sur serveur réel + MongoDB local : **200**, cinq modules.
- `/ai/for-you`, `/ai/merchant/.../assistant`, `/ai/admin/dashboard` sans token : **401**.
- Jeu de données local : 12 commandes, 8 rendez-vous, 1 récompense, 1 utilisation.
- Assistant : **6 insights**, ventes calculées, clients fidèles, heures rentables.
- Prévisions : **5 métriques**, 30 points pour ventes/fréquentation/récompenses/croissance.
- Campagne : **requiresApproval = true**, aucune date programmée automatiquement.
- Gamification : **4 suggestions**, fréquence non limitée au premier calcul.

### 11.3 Non exécuté

- Tests Firebase avec un vrai ID token.
- Tests Stripe/PayPal Sandbox.
- Tests E2E mobile/merchant/admin avec comptes réels.
- Tests appareil Android/iPhone, navigateurs, lecteur d’écran.
- Test de charge des modules IA authentifiés à grande échelle.
- Captures visuelles des nouveaux écrans.

---

## 12. Performances

- Cache par module avec TTL.
- Jobs IA tracés.
- Timeout 8–12 s.
- Index MongoDB et TTL.
- Agrégats et limites de lignes (`limit`) sur les requêtes.
- Recommandations plafonnées à 20.
- Micro-benchmark : classement de 5 000 candidats en moins de 500 ms (test local).
- Test de concurrence : 100 requêtes `/ai/health` simultanées, 100 réponses 200, 91 ms en local.
- Aucun benchmark de charge réel des modules IA authentifiés, aucune mesure de mémoire ou de CPU sous trafic.

---

## 13. Captures

Aucune capture Phase 6 n’a été produite. Les nouveaux écrans sont vérifiés par tests et builds, pas visuellement. Les captures Phase 5 existantes restent disponibles dans `screenshots/` pour les écrans inchangés.

---

## 14. Risques restants

| Risque | Sévérité | Mitigation |
|---|---|---|
| Premier calcul dans la requête après cache expiré | Moyenne | Pré-cuisson par worker, cache plus long. |
| Moteur heuristique, pas de LLM | Moyenne | Les explications sont déterministes et vérifiables. |
| Précision estimée = proxy d’acceptation | Moyenne | Ne pas présenter comme une accuracy métier. |
| Pas d’opt-out global | Moyenne | Masquage par suggestion ; ajouter une préférence utilisateur. |
| Métriques mémoire remises à zéro | Faible | Agrégats MongoDB et `/metrics`. |
| TTL supprime l’historique ancien | Faible | 90/180 jours ; ajuster si audit plus long. |
| Tests Firebase/E2E/appareil absents | Élevée | Exécuter avant go-live. |
| Premier déploiement des index | Moyenne | `npm run db:indexes` avant activation. |
| `AIPage` non vérifiée visuellement | Moyenne | Revue navigateur et accessibilité. |

---

## Checklist de mise en production

- [ ] `npm run db:indexes` exécuté.
- [ ] `GET /ai/health` répond 200.
- [ ] Les cinq modules sont visibles dans l’admin.
- [ ] Un Super Admin peut activer/désactiver un module.
- [ ] Un utilisateur voit « Pour vous » et peut masquer une suggestion.
- [ ] Un commerçant voit l’assistant, les prévisions et les suggestions.
- [ ] Une campagne IA créée reste un brouillon non programmé.
- [ ] Aucun envoi automatique n’est déclenché par l’IA.
- [ ] Les routes IA sans token renvoient 401.
- [ ] Les routes admin sans Super Admin renvoient 403.
- [ ] Les TTL et index sont présents.
- [ ] Les logs `AIJob`/`AIHistory` sont visibles.
- [ ] Tests backend/mobile/merchant/admin verts.
- [ ] Tests Firebase, paiement et appareil exécutés avant go-live.
- [ ] Revue visuelle mobile et web effectuée.
