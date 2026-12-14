# Monitoring

## 1. Endpoints

| Endpoint | Usage |
| --- | --- |
| `/health/live` | liveness, toujours 200 si le processus répond |
| `/health/ready` | readiness, 200 si MongoDB et les workers déclarés sont prêts |
| `/health` | diagnostic lisible |
| `/metrics` | métriques Prometheus |

`METRICS_TOKEN` protège `/metrics` avec `Authorization: Bearer <token>`.

## 2. Métriques exposées

### Requêtes

```text
goon_http_requests_total{method,route,status}
goon_http_request_duration_ms{method,route,le}
goon_http_request_duration_ms_sum{method,route}
goon_http_request_duration_ms_count{method,route}
goon_http_server_errors_total{route}
goon_http_requests_in_flight
```

### Processus

```text
goon_process_uptime_seconds
goon_process_resident_memory_bytes
```

### Workers

```text
goon_worker_up{worker="eventDispatcher"}
goon_worker_up{worker="appointmentReminders"}
goon_worker_up{worker="notificationDigest"}
goon_worker_up{worker="adminCommunications"}
goon_worker_up{worker="rewardsMaintenance"}
goon_worker_up{worker="merchantCampaigns"}
```

Les workers ne sont exposés que s’ils sont démarrés. Avec `WORKERS_ENABLED=false`, la liste est vide.

## 3. Alertes suggérées

| Alerte | Condition | Gravité |
| --- | --- | --- |
| API down | `/health/live` échoue 2 min | S1 |
| Non prêt | `/health/ready` = 503 5 min | S1 |
| Erreurs 5xx | taux > 2 % sur 5 min | S1/S2 |
| Latence | p95 > 1 000 ms sur 10 min | S2 |
| Worker arrêté | `goon_worker_up == 0` 5 min | S2 |
| Mémoire | RSS > 80 % de la limite | S2 |
| MongoDB | déconnexion > 2 min | S1 |
| Rate limit | beaucoup de 429 | S3 |
| Paiements | webhooks en échec > 5 | S1 |
| Notifications | file en retard > 15 min | S2 |

## 4. Tableau de bord

Panneaux recommandés :

1. Requêtes par minute, par route et par statut.
2. Taux d’erreur 4xx / 5xx.
3. Latence p50, p95, p99.
4. Requêtes en cours.
5. Mémoire et uptime.
6. État des workers.
7. État MongoDB via `/health/ready`.
8. Paiements et webhooks (métriques métier à ajouter).
9. Notifications envoyées / échouées (métriques métier à ajouter).
10. Uploads et erreurs médias (métriques métier à ajouter).

Les panneaux 8 à 10 nécessitent des compteurs métier qui ne sont pas encore exposés par `/metrics`.

## 5. Logs

Champs :

```json
{
  "time": "2026-01-01T00:00:00.000Z",
  "level": "info",
  "message": "Request",
  "requestId": "uuid",
  "method": "GET",
  "path": "/health",
  "status": 200,
  "durationMs": 12
}
```

- `LOG_FORMAT=json` pour JSON.
- `LOG_LEVEL=info|warn|error|debug`.
- `SLOW_REQUEST_MS` définit le seuil de requête lente.
- `SLOW_QUERY_MS` définit le seuil de requête MongoDB lente.
- Ne jamais journaliser de jeton, mot de passe ou donnée de carte.

## 6. Corrélation

- Chaque requête reçoit `X-Request-Id`.
- Un `X-Request-Id` ou `X-Correlation-Id` entrant valide est conservé.
- Les erreurs JSON renvoient `requestId`.
- Rechercher ce champ dans les logs pour reconstituer une requête.

## 7. Requêtes lentes

- Requête HTTP : log `Slow request` au-delà de `SLOW_REQUEST_MS`.
- MongoDB : log `Slow MongoDB query` au-delà de `SLOW_QUERY_MS`.
- Le plugin est dans `backend/config/mongooseObservability.js`.

## 8. Limites

- Aucun serveur Prometheus/Grafana n’est fourni dans le dépôt.
- Les métriques sont en mémoire et repartent à zéro au redémarrage.
- Pas de tracing distribué.
- Pas d’alerting branché.
