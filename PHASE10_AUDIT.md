# PHASE 10 — AUDIT ENTERPRISE

Date : 12 décembre 2026  
Périmètre : backend, admin-web, merchant-web, mobile, données, sécurité, tests.  
Méthode : lecture du code existant, recherche des modèles/routes/services, exécution des tests et lectures MongoDB réelles en lecture seule.

## 1. Conclusion

GoOn possède déjà les briques nécessaires : commandes, rendez-vous, abonnements, récompenses, gamification, CRM, campagnes, IA, analytics commerçant et supervision. Il manquait une couche Enterprise unifiée, des snapshots, des objectifs persistants, des workflows versionnés, un copilote transverse et des exports.

La Phase 10 ajoute cette couche dans un module séparé. Aucune route existante n’est supprimée ou déplacée. Aucun modèle existant n’est modifié. Aucun champ d’API existant n’est renommé.

## 2. Existant réutilisé

| Domaine | Service ou modèle existant | Réutilisation Phase 10 |
|---|---|---|
| Analytics commerçant | `merchantAnalyticsService` | Séries, catégories, heures, comparaison 30 jours |
| Insights commerçant | `merchantInsightsService` | Score de santé, insights, métriques 90 jours |
| Prévisions | `ai/aiAnalyticsService`, `salesPredictionService` | Prévisions revenu, fréquentation, récompenses, churn |
| BI Growth | `growthBusinessIntelligenceService` | Non dupliqué ; Enterprise ajoute la vue transverse |
| Marketing | `growthMarketingService`, `MarketingAutomation` | Conservés ; workflows Enterprise séparés |
| IA admin/commerçant | `aiAdminService`, `aiMerchantAssistantService` | Conservés ; copilote Enterprise ajouté |
| Récompenses | `GoOnRewardOffer`, `GoOnRewardRedemption` | Top récompenses et indicateurs d’usage |
| Gamification | `UserGamification` | Badges, missions, historique |
| CRM | `Customer`, `SalesOrder`, `Appointment` | Customer 360 |
| Sécurité | `authMiddleware`, `superAdminMiddleware`, `rbacService` | Mêmes contrôles |
| Observabilité | `AuditLog`, `AIJob`, `utils/metrics` | Monitoring Enterprise |

## 3. Constats de l’audit

1. Les analytics existants sont surtout commerçant ou Growth. Il n’existe pas de KPI exécutif unique pour la plateforme.
2. Les calculs lourds sont parfois exécutés directement dans une requête HTTP. Phase 10 ajoute un cache MongoDB avec TTL pour les vues coûteuses.
3. Il n’existe pas de modèle d’objectif commun admin/commerçant/client.
4. `MarketingAutomation` est un modèle Growth existant. Le remplacer aurait cassé Growth. Phase 10 crée donc `EnterpriseWorkflow` et `EnterpriseWorkflowRun`.
5. Les ROI campagne, récompense, gamification et IA ne sont pas attribuables avec les données actuelles. Les forcer aurait produit des chiffres faux. Ils sont exposés à `null` avec une raison.
6. L’Admin Web est une application principalement monolithique. Le panneau Enterprise est isolé dans un composant et branché à la navigation existante.
7. Le mobile n’a pas de vue « évolution » consolidée. Une route `Enterprise` et un point d’entrée Profil sont ajoutés.
8. Les tests existants sont majoritairement des tests de helpers purs et de sources, pas des tests navigateur.

## 4. Données réellement observées

Les vérifications MongoDB en lecture seule du 12 décembre 2026 ont retourné :

- 39 commerces, 15 nouveaux sur 30 jours ;
- 3 utilisateurs actifs sur 24 h et 6 sur 30 jours ;
- peu ou pas de commandes payées sur la fenêtre ;
- 20 recommandations IA récentes ;
- 2 clés de badges agrégées ;
- 1 récompense active ;
- 1 ville renseignée ;
- 4 commerces comparables pour le commerce testé ;
- 1 rendez-vous pour le commerce testé.

Conséquence : les agrégats s’exécutent sans erreur, mais les valeurs métier restent faibles parce que la base de démonstration contient peu de commandes. Cela ne prouve pas la qualité des données de production.

## 5. Décisions d’architecture

- Nouveau préfixe `/enterprise`, sans toucher aux préfixes existants.
- Services isolés dans `backend/services/enterprise/`.
- Modèles préfixés `Enterprise*`.
- Snapshots pour les vues admin et commerçant, avec expiration logique et TTL MongoDB.
- Aucun nouveau package : PDF et Excel sont générés sans dépendance.
- Aucune action externe automatique : les emails, SMS, coupons et campagnes sont seulement mis en file ou refusés si aucun adaptateur n’existe.
- Les actions internes disponibles sont la tâche et la notification, après confirmation explicite.
- Les permissions existantes sont réutilisées : super-admin pour l’admin, `resolveCompanyAccess` pour le commerçant.

## 6. Risques et limites

| Risque | Traitement |
|---|---|
| Double calcul avec Growth | Pas de suppression ; Enterprise lit les mêmes sources et reste séparé |
| Chiffres ROI faux | `null` + raison explicite |
| Exécution automatique dangereuse | Confirmation `true`, idempotence, aucune action externe |
| Croissance du volume de snapshots | TTL 7 jours après expiration, index unique par vue |
| Requêtes lentes | Cache 6 h admin, 15 min commerçant, 10 min client, worker de rafraîchissement |
| Fuite de données client | Customer 360 réservé au client ou au super-admin |
| Régression frontend | Ajouts seulement ; tests, lint et builds exécutés |

## 7. Ce qui n’a pas été audité

- Trafic réel et charge de production.
- Accès Render, Firebase réel, Stripe/PayPal Sandbox.
- Applications Android/iOS sur appareil.
- Rendu visuel navigateur et captures.
- Attribution marketing réelle par commande.
- Conformité légale ou audit de sécurité externe.
