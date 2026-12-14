# GoOn — Rapport de performance (Phase 9)

Date : 12 décembre 2026  
Méthode : audit statique du backend, des workers et des frontends ; tests locaux ; mesures des endpoints sur le serveur local. Aucun profiler CPU/mémoire et aucun test de charge réel n’ont été exécutés.

## 1. Résumé

Les optimisations de cette phase visent les scans non bornés, les doublons d’écriture, les workers concurrents et les fuites de logs. Elles réduisent le travail par cycle et évitent des écritures inutiles. **Aucun gain de performance avant/après n’est chiffré**, car aucune mesure de référence n’a été prise avant modification.

## 2. Optimisations appliquées

| Zone | Avant | Après | Effet attendu |
|---|---|---|---|
| Digest notifications | `User.find()` sur tous les utilisateurs digest, toutes les minutes | curseur `_id`, tri `_id`, lot de 250 | mémoire et durée de cycle bornées |
| Rappels rendez-vous | tous les rendez-vous `pending/accepted` | fenêtre date `-20 min / +24 h 20`, tri, limite 500 | nombre de documents lus fortement réduit |
| Retries e-mail/SMS | `find` puis update non atomique | lease atomique par message, limite 25 | pas de double envoi entre workers |
| Campagnes Growth | `sending` pouvait rester bloqué | reprise des campagnes > 15 min, échec explicite | déblocage automatique |
| Livraisons webhook | un `create` par endpoint et par événement | upsert idempotent | moins de doublons, moins d’écritures en course |
| Réponse webhook | `response.text()` intégral | lecture en flux plafonnée à 1 000 caractères | mémoire protégée contre une réponse géante |
| Pool Mongo | pool par défaut | `maxPoolSize=20`, `minPoolSize=2`, timeouts | connexions bornées |
| Index digest | aucun index dédié | index préférences + `_id` | filtre et pagination couverts |
| Index rendez-vous | pas d’index `status/date` | `{status:1,date:1}` | fenêtre de rappel couverte |
| Index messages | `{status,availableAt}` | `{status,availableAt,leaseUntil}` | reprise des leases couverte |
| Métriques | histogrammes invalides | séries Prometheus valides | monitoring exploitable |

## 3. Détail des bornes

### Digest

- lot : **250 utilisateurs par tick** ;
- curseur `_id` conservé entre les ticks ;
- remise à zéro en fin de collection ;
- notifications d’un utilisateur : **1 000 maximum** ;
- lease de 5 minutes ;
- un utilisateur en échec n’arrête pas le lot.

### Rappels

- horizon : 24 h + 15 min de retard + 5 min de marge ;
- rétrospective : 20 minutes ;
- **500 rendez-vous maximum par tick** ;
- utilisateurs chargés en une requête `$in`, pas de N+1 ;
- notifications déjà envoyées vérifiées par `Notification.exists`.

### Retries messaging

- **25 messages par cycle** (paramètre `limit`, plafond 100) ;
- lease de 2 minutes ;
- récupération des `processing` expirés ;
- pas de double incrément d’`attempts`.

### Webhooks

- **25 livraisons par cycle** (plafond 100) ;
- lease de 60 secondes ;
- timeout HTTP de 10 secondes ;
- réponse plafonnée à 1 000 caractères ;
- retry exponentiel plafonné à 1 heure ;
- 6 tentatives par défaut.

## 4. Mesures locales observées

Serveur local, MongoDB Atlas, un seul processus, sans charge :

| Endpoint | Temps |
|---|---:|
| `/health/ready` | 2,4 ms |
| `/api/v1/health` | 1,4 ms |
| `/api/v1/openapi.json` | 1,6 ms |
| `/api/v1/docs` | 1,4 ms |
| `/metrics` | 1,7 ms |

Ces valeurs mesurent la latence HTTP locale, pas la capacité de la plateforme. Elles ne doivent pas être présentées comme un benchmark.

Pendant l’observation live, Atlas a régulièrement dépassé le seuil de requête lente : `BusinessEventCheckpoint.findOne` 520–960 ms, `BusinessEventDelivery.findOneAndUpdate` 590–780 ms, `GamificationSeason.updateOne` 1 100–1 400 ms. Les index existent pour ces requêtes ; la latence ressemble à une latence réseau/Atlas plutôt qu’à un scan complet. Elle doit être confirmée avec le profiler Atlas et non supposée résolue.

Durées des suites :

| Suite | Durée observée |
|---|---:|
| Backend (796 tests) | ~12,8 s |
| Mobile (229 tests) | ~3,2 s |
| Merchant (24 tests) | ~0,08 s |
| Admin (24 tests) | ~0,06 s |

## 5. Points chauds encore ouverts

### P1 — Admin bundle

Le build admin produit un chunk JS de **650,31 kB** (176,68 kB gzip), au-dessus du seuil Vite de 500 kB. Le code splitting n’a pas été introduit dans cette phase pour ne pas modifier la structure de l’application.

### P1 — Écrans mobiles volumineux

Plusieurs écrans dépassent 1 000 lignes (`HomeScreen`, `ProAnalyticsDashboardScreen`, écrans de détails). Les re-rendus ne sont pas profilés. Aucun `React.memo` ou découpage n’a été ajouté sans mesure.

### P2 — Scans restants

- `rewardsMaintenanceService` et certains consommateurs d’événements gardent leurs propres bornes ; ils n’ont pas été re-profilés.
- Les agrégations analytics et growth n’ont pas été mesurées sur de gros volumes.
- Les `populate` multiples n’ont pas été audités un par un sur les endpoints métier.

### P2 — Workers dans le processus web

Une seule instance Render est forcée. Ce choix évite les doublons, mais le CPU des workers partage le processus HTTP. Pour monter en charge, il faut séparer les workers.

### P3 — Logs

Des `console.log` restent dans le mobile (screens, notifications), mais les logs de requêtes et de tokens les plus sensibles ont été supprimés ou conditionnés à `__DEV__`.

## 6. Ce qui n’a pas été mesuré

- Temps de réponse MongoDB par requête avant/après.
- Nombre de documents scannés avant/après sur la base Atlas réelle.
- CPU, mémoire, event loop lag et GC.
- Débit HTTP sous concurrence.
- Comportement à 100, 1 000, 10 000 ou 100 000 commerces.
- Latence des fournisseurs Stripe, PayPal, Firebase, SMS et e-mail.
- Impact réel du bundle admin sur le temps de chargement navigateur.
