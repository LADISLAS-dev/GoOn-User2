# PHASE 10 — DÉPLOIEMENT

## 1. Prérequis

- Node.js ≥ 20.
- MongoDB accessible.
- Variables existantes inchangées : MongoDB, Firebase, CORS, etc.
- Aucun nouveau package npm n’est requis.

## 2. Variables d’environnement

Existantes : aucune modification obligatoire.

Optionnelles :

| Variable | Défaut | Effet |
|---|---|---|
| `ENTERPRISE_SNAPSHOT_WORKER_ENABLED` | `true` | `false` désactive le rafraîchissement périodique |
| `WORKERS_ENABLED` | `true` | `false` désactive tous les workers, dont Enterprise |

Le worker Enterprise rafraîchit le snapshot admin toutes les 30 minutes. Il ne bloque pas le démarrage et ne s’exécute pas immédiatement au boot.

## 3. Ordre de déploiement

1. Sauvegarder la base si la politique locale l’exige.
2. Déployer le code backend.
3. Vérifier que les dépendances n’ont pas changé : `npm ci` reste possible.
4. Créer les index Enterprise :

```bash
cd backend
node scripts/createEnterpriseIndexes.js
```

5. Redémarrer le processus backend.
6. Vérifier `/health`.
7. Vérifier `/enterprise/admin/overview` sans token : doit retourner 401.
8. Déployer Admin et Merchant avec leurs variables de build habituelles.
9. Publier l’application mobile si l’écran `Enterprise` doit être disponible.

Aucune migration de données n’est nécessaire.

## 4. Vérification après déploiement

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://<api>/health
curl -s -o /dev/null -w '%{http_code}\n' https://<api>/enterprise/admin/overview
curl -s -o /dev/null -w '%{http_code}\n' https://<api>/enterprise/me/360
```

Attendu : `200`, puis `401`, puis `401`.

Avec un vrai token super-admin :

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "https://<api>/enterprise/admin/overview?days=30"
```

Vérifier :

- `success: true` ;
- `kpis`, `series`, `funnel`, `health` présents ;
- `roi.campaigns.available: false` avec une raison ;
- `cached: false` au premier appel, puis `true` dans la fenêtre de cache.

## 5. Workers et files

Le worker Enterprise apparaît dans `/health` sous `workers.enterpriseSnapshots`.

Files observées par `/enterprise/admin/monitoring` :

- `AIJob` pour les jobs IA ;
- `EnterpriseWorkflowRun` pour les simulations et exécutions.

Il n’y a pas de file d’envoi email/SMS Enterprise. Les actions externes retournent `queued_adapter_required` et ne sont pas envoyées. Aucun retry automatique n’est configuré pour ces actions.

## 6. Cache et charge

| Vue | Cache | Rafraîchissement |
|---|---|---|
| Admin exécutif | 6 h | Worker toutes les 30 min |
| Merchant 360 | 15 min | À la demande |
| Customer 360 | 10 min | À la demande |

Le premier appel admin peut être plus lent : il exécute plusieurs agrégations. Les appels suivants lisent le snapshot.

Recommandations :

- surveiller la durée du premier calcul admin ;
- surveiller le nombre de snapshots ;
- vérifier que le TTL MongoDB est actif ;
- ne pas lancer plusieurs instances avec un worker agressif sans coordination.

## 7. Supervision

À surveiller :

- `/health` : état de la base et des workers ;
- `/metrics` : requêtes, durées, workers ;
- `/enterprise/admin/monitoring` : alertes, échecs IA, échecs de workflow, snapshots frais ;
- logs : `[ENTERPRISE] snapshot refresh failed` ;
- espace disque MongoDB pour les runs et snapshots.

Alertes attendues :

- base non connectée ;
- worker arrêté ;
- jobs IA en échec ;
- runs de workflow en échec ou partiels.

## 8. Retour arrière

Le module est additif. Pour revenir en arrière :

1. retirer le montage `app.use('/enterprise', enterpriseRoutes)` ;
2. retirer le démarrage du worker ;
3. redéployer ;
4. laisser les collections Enterprise en place ou les archiver.

Aucune collection existante n’est modifiée, donc un retour arrière du module ne casse pas les données existantes.

## 9. Limites de déploiement

- Aucun déploiement Render n’a été exécuté.
- Aucun test de charge n’a été exécuté.
- Aucun test multi-instances du rate limit en mémoire.
- Aucun test de reprise après crash pendant un run de workflow.
- Aucun envoi réel email, SMS, coupon ou campagne.
