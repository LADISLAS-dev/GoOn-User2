# PHASE 10 — CONTRAT ENTERPRISE

Version : 1.0  
Compatibilité : additive. Les routes, modèles et réponses existants ne changent pas.

## 1. Portée

Le module Enterprise fournit :

- une vue exécutive admin ;
- une fiche Customer 360 ;
- une fiche Merchant 360 ;
- un copilote admin, commerçant et client ;
- des objectifs persistants ;
- des workflows versionnés avec simulation, confirmation et historique ;
- des scores de santé ;
- des exports PDF, Excel, CSV et JSON ;
- un monitoring des workers, files, caches, audit et alertes.

## 2. Hors portée

- Envoi réel d’email, SMS, coupon ou campagne depuis un workflow sans adaptateur.
- Calcul d’un ROI non attribuable.
- Modification des collections existantes.
- Remplacement de `MarketingAutomation`, des services AI existants ou de Growth BI.
- Promesse de temps réel : les vues lourdes utilisent un snapshot.

## 3. Invariants

1. **Aucune action automatique.** Le copilote retourne toujours `autoExecute: false`.
2. **Confirmation obligatoire.** Une exécution de workflow exige `confirm === true` et une clé d’idempotence.
3. **Pas de doublon.** Une même clé d’idempotence rejoue le résultat existant.
4. **Pas de fausse donnée.** Un ROI non mesurable vaut `null`, avec `available: false` et `reason`.
5. **Cache explicite.** Chaque réponse de snapshot contient `cached: true` ou `false`.
6. **Isolation des permissions.** Admin = super-admin ; commerçant = RBAC de son entreprise ; client = son propre identifiant.
7. **Pas de secret dans les réponses.** Aucun token, clé ou mot de passe n’est renvoyé.
8. **Validation avant écriture.** Les entrées objectifs/workflows sont normalisées et limitées.
9. **Versionnement.** Chaque modification d’un workflow incrémente `version`.
10. **Archivage, pas suppression.** `DELETE` sur un workflow le met en pause et l’archive.

## 4. Enveloppe de réponse

Succès :

```json
{ "success": true, "data": {} }
```

Erreur :

```json
{ "error": "Message lisible", "code": "OPTIONNEL" }
```

Codes HTTP utilisés : 200, 201, 400, 401, 403, 404, 409, 429, 500.

## 5. Identités et permissions

| Surface | Middleware | Permission |
|---|---|---|
| `/enterprise/admin/*` | `superAdminMiddleware` | Super-admin |
| `/enterprise/merchant/:companyId/overview` | `authMiddleware` + RBAC | `analytics:read` |
| Goals/Workflows écriture | `authMiddleware` + RBAC | `modules:manage` |
| `/enterprise/me/*` | `authMiddleware` | Utilisateur courant uniquement |

Le commerçant ne peut pas lire une autre entreprise : `companyId` est validé par `resolveCompanyAccess`, puis remplacé par l’identifiant d’entreprise autorisé.

## 6. Fenêtres et cache

| Vue | Fenêtre | Cache | Clé de snapshot |
|---|---|---|---|
| Admin exécutif | 7, 30, 90, 365 jours | 6 h | `admin:platform:executive:<jours>` |
| Merchant 360 | 30 jours | 15 min | `merchant:<companyId>:merchant_360:30` |
| Customer 360 | données courantes | 10 min | `customer:<userId>:customer_360:30` |

`force=1` ignore la lecture du cache pour l’admin et les fiches 360. Les snapshots expirés restent au maximum 7 jours en base avant suppression TTL.

## 7. Santé

Chaque score est compris entre 0 et 100.

| Type | Facteurs |
|---|---|
| Plateforme | croissance 25, rétention 25, monétisation 15, engagement 20, acquisition 15 |
| Commerce | croissance, rétention, conversion, satisfaction, récompenses |
| Campagne | couverture de l’audience 50, livraison 50 |
| Récompense | activation 20, taux d’utilisation 80 |
| IA | acceptation 60, fiabilité 40 |

Chaque score contient `score`, `grade`, `factors`, `explanation`. Un score ne prouve pas un revenu attribué.

## 8. Workflows

### Conditions

Champs : `segment`, `days_since_purchase`, `lifetime_points`, `total_orders`, `health_score`, `city`, `reward_redemptions`, `average_basket_minor`.  
Opérateurs : `eq`, `neq`, `gte`, `lte`, `gt`, `lt`, `in`, `contains`.

### Actions

Types : `create_task`, `notify_merchant`, `send_notification`, `send_campaign`, `create_coupon`, `send_email`, `send_sms`, `wait`.

| Action | Comportement |
|---|---|
| `create_task` | Crée une `BusinessTask` après confirmation |
| `notify_merchant` | Crée une notification système au propriétaire |
| `send_notification` | Crée une notification au client du contexte, si fourni |
| `wait` | Retourne une date planifiée ; aucun moteur de reprise n’est promis |
| campagne, coupon, email, SMS | `queued_adapter_required` : aucun envoi réel |

### Exécution

- statut `active` requis ;
- `confirm: true` requis ;
- `idempotencyKey` unique requise ;
- conditions toutes vraies, sinon run `skipped` ;
- erreur partielle => statut `partial`.

## 9. Copilote

Réponse :

```json
{
  "role": "admin",
  "answer": "...",
  "why": "...",
  "evidence": [{ "label": "...", "value": "...", "source": "..." }],
  "proposals": [{ "label": "...", "action": "...", "executable": false, "requiresConfirmation": true }],
  "requiresConfirmation": true,
  "autoExecute": false,
  "privacy": "..."
}
```

Le copilote est déterministe et basé sur des règles. Il ne prétend pas être un modèle génératif. Il refuse de conclure quand la donnée manque.

## 10. Compatibilité

- Aucun endpoint existant modifié.
- Aucune collection existante migrée.
- Aucun champ existant renommé.
- Aucun package ajouté.
- Le worker Enterprise est optionnel via `ENTERPRISE_SNAPSHOT_WORKER_ENABLED=false`.
