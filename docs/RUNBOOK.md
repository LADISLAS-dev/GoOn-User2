# Runbook d’exploitation

## 1. Démarrage local

```bash
cd backend
npm ci
npm start
```

Développement :

```bash
cd backend
npm run dev
```

Le port vient de `PORT` (3000 dans `backend/.env`, 1992 par défaut). Vérifier :

```bash
curl -s http://localhost:3000/health
curl -s http://localhost:3000/health/ready
```

### Navigateur distant (Browserless)

`npm run browserless:smoke` ouvre `https://example.com/` dans un Chromium géré par Browserless, via Playwright et le protocole CDP.

1. Copier le jeton depuis <https://browserless.io/account/>.
2. Renseigner `BROWSERLESS_TOKEN` dans `backend/.env`. La variable existe, vide, dans `backend/.env.example`.
3. Lancer `cd backend && npm run browserless:smoke`.

Variables optionnelles : `BROWSERLESS_URL` (défaut `wss://production-sfo.browserless.io`) et `BROWSERLESS_TARGET_URL` (défaut `https://example.com/`).

Sans `BROWSERLESS_TOKEN`, le script s’arrête avec un message et ne contacte aucun service. Le jeton n’est jamais affiché : il est masqué dans les erreurs.

## 2. Arrêt

- `Ctrl+C` en local.
- En production, envoyer `SIGTERM`.
- `backend/server.js` ferme HTTP, arrête les workers, ferme MongoDB et quitte.
- Délai maximal de fermeture HTTP : 10 secondes.

## 3. Santé

| Endpoint | Usage | Réponse |
| --- | --- | --- |
| `/health/live` | liveness | 200 si le processus répond |
| `/health/ready` | readiness | 200 si MongoDB est connecté et les workers déclarés sont actifs, sinon 503 |
| `/health` | diagnostic historique | statut, uptime, base, workers, moteur d’événements |
| `/metrics` | Prometheus | texte Prometheus |

`/metrics` peut être protégé par `METRICS_TOKEN` (Bearer).

## 4. Logs

- Sortie standard et erreur du processus.
- Sur Render : onglet Logs du service.
- Format JSON si `LOG_FORMAT=json` ou `NODE_ENV=production`.
- Chaque ligne de requête contient `requestId`, `method`, `path`, `status`, `durationMs`.
- Les requêtes lentes sont marquées `Slow request`.
- Les requêtes MongoDB lentes sont marquées `Slow MongoDB query`.

Rechercher une requête :

```bash
# Render : filtrer sur le requestId renvoyé au client
requestId
```

## 5. Incidents fréquents

### MongoDB indisponible

Symptômes : `/health/ready` renvoie 503, logs `MongoDB disconnected`, erreurs 500.

Actions :

1. Vérifier `MONGODB_URI` et `MONGODB_URI_DIRECT`.
2. Vérifier l’accès réseau Atlas (IP allowlist).
3. Vérifier l’état du cluster Atlas.
4. Redémarrer le service si la reconnexion ne se fait pas.
5. Ne pas lancer de migration pendant l’incident.

### Port déjà utilisé

Symptôme : `EADDRINUSE`.

```bash
lsof -nP -iTCP:3000 -sTCP:LISTEN
```

Arrêter l’ancien processus ou changer `PORT`.

### Firebase renvoie 503

Symptôme : `Authentication temporarily unavailable`.

Actions :

1. Vérifier les variables Firebase.
2. Vérifier le compte de service et l’horloge système.
3. Vérifier l’état de Firebase.
4. Ne pas désactiver l’authentification.

### Worker bloqué

Symptôme : `goon_worker_up{worker="..."} 0`, campagnes ou notifications en retard.

Actions :

1. Lire les logs du worker.
2. Redémarrer l’instance.
3. Vérifier qu’une seule instance exécute les workers (`WORKERS_ENABLED`).
4. Vérifier MongoDB et les files de médias.

### Webhook de paiement en échec

Actions :

1. Vérifier le secret du webhook.
2. Vérifier que le corps brut est conservé.
3. Vérifier l’événement dans Stripe/PayPal.
4. Vérifier l’idempotence et l’état de la commande.
5. Ne pas rejouer manuellement sans vérifier le journal.

### Upload en échec

Actions :

1. Vérifier la taille (10/15/20/50 Mo selon la route).
2. Vérifier le type MIME et les octets du fichier.
3. Vérifier l’espace disque ou le stockage S3/ImageKit.
4. Vérifier `MEDIA_PIPELINE_ENABLED` et les variables du fournisseur.

### CORS bloque une origine

Symptôme : erreur `Origin not allowed by CORS`.

Ajouter l’origine exacte dans `CORS_ORIGINS`, puis redémarrer.

### Trop de requêtes (429)

Ajuster `RATE_LIMIT_MAX` ou `RATE_LIMIT_WINDOW_MS`. Vérifier qu’un client ne boucle pas.

## 6. Redéploiement et rollback

1. Déployer la version précédente depuis Render.
2. Vérifier `/health/ready`.
3. Vérifier les logs et les métriques.
4. Les index ajoutés sont additifs ; ne pas les supprimer pendant un rollback.
5. Ne pas rollback la base sans sauvegarde.

## 7. Escalade

- Incident paiement : responsable paiements + support.
- Incident sécurité : responsable sécurité + direction.
- Incident données : responsable base de données + sauvegarde Atlas.
- Incident mobile : responsable application mobile.
- Toujours fournir : heure, service, `requestId`, statut HTTP, message d’erreur, impact.
