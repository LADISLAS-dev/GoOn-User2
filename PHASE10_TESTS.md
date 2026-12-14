# PHASE 10 — TESTS

Date des exécutions : 12 décembre 2026.  
Environnement : macOS, Node.js du poste, MongoDB de démonstration.

## 1. Résultats réels

| Suite | Commande | Total | Réussis | Échecs | Ignorés | Résultat |
|---|---|---:|---:|---:|---:|---|
| Backend | `cd backend && node --test tests/` | 818 | 807 | 0 | 11 | OK |
| Admin | `cd admin-web && node --test tests/` | 27 | 27 | 0 | 0 | OK |
| Merchant | `cd merchant-web && node --test tests/` | 30 | 30 | 0 | 0 | OK |
| Mobile | `cd frontend && node --test tests/` | 234 | 234 | 0 | 0 | OK |

Le lint Admin passe avec 0 erreur et 11 avertissements. Ces avertissements existaient avant la Phase 10.

Builds :

| Application | Commande | Résultat |
|---|---|---|
| Admin | build Vite avec variables factices | OK |
| Merchant | build Vite avec variables factices | OK, `EnterprisePage` en chunk séparé de 37,06 kB |
| Mobile | pas de build navigateur | non exécuté |

## 2. Tests Enterprise ajoutés

22 tests backend :

- 12 tests de helpers : funnel, MRR/ARR, séries, KPI, santé, copilote, objectifs, conditions, simulation, CSV, Excel, PDF, JSON ;
- 4 tests de routes et modèles : routes enregistrées, index, versionnement, confirmation ;
- 4 tests d’exécution de workflow avec modèles simulés : refus sans confirmation, tâche + notification, idempotence, conditions non remplies ;
- 2 tests du worker de snapshot : rafraîchissement, arrêt, erreur.

Tests frontend ajoutés :

- Admin : formatage monétaire/pourcentage et helpers ;
- Merchant : helpers de format, conditions, actions, workflow, prévisions ;
- Mobile : source de l’écran, enregistrement de la route, appels API, absence d’action automatique.

La couverture en pourcentage n’a pas été mesurée. Le nombre total de tests augmente : 796 avant Phase 10, 818 après pour le backend.

## 3. Vérifications réelles MongoDB

Ces scripts ont été exécutés en lecture seule, sans écriture de données métier :

1. `computeExecutiveOverview({ days: 30 })` : OK.
   - 30 jours de série ;
   - 30 points de prévision ;
   - 168 cellules de heatmap ;
   - 4 étapes de funnel ;
   - 39 commerces, 15 nouveaux ;
   - 3 DAU, 6 MAU ;
   - 20 recommandations IA.
2. Merchant 360 sur un commerce réel : OK.
   - commerce « Dany hair » ;
   - 4 commerces comparables ;
   - 2 insights ;
   - prévisions sans erreur.
3. Customer 360 sur un utilisateur réel : OK.
   - résumé généré ;
   - score généré ;
   - 1 suggestion ;
   - timeline vide car aucune activité sur ce compte.

Ces vérifications prouvent que les requêtes d’agrégation s’exécutent sur la base réelle. Elles ne prouvent pas la qualité des données de production.

## 4. Vérifications live du serveur

Le serveur a été démarré sur `127.0.0.1:3000` avec MongoDB connecté.

Routes vérifiées sans token :

| Route | Code |
|---|---:|
| `/health` | 200 |
| `/enterprise/admin/overview` | 401 |
| `/enterprise/admin/monitoring` | 401 |
| `/enterprise/me/360` | 401 |
| `/enterprise/merchant/:id/overview` | 401 |

Le 401 prouve que la route est montée et que l’authentification s’exécute. Il ne prouve pas le contenu d’une réponse autorisée.

## 5. Ce qui n’a pas été testé

- Aucun test navigateur ou capture visuelle des écrans Admin, Merchant et Mobile.
- Aucun test sur appareil Android ou iPhone.
- Aucun test avec un vrai token Firebase et un vrai super-admin.
- Aucune exécution de workflow en écriture sur la base réelle : les tests utilisent des modèles simulés pour éviter de créer de fausses tâches ou notifications.
- Aucun test de charge, de performance ou de concurrence multi-instances.
- Aucun test Render, Stripe, PayPal, email ou SMS réel.
- Aucune mesure de couverture.
- Aucun test d’export PDF ouvert dans un lecteur PDF réel ; seuls l’en-tête, la structure et la fin du fichier sont vérifiés.

## 6. Reproductibilité

```bash
cd backend && node --test tests/
cd admin-web && node --test tests/
cd merchant-web && node --test tests/
cd frontend && node --test tests/
```

Build Admin :

```bash
cd admin-web
VITE_API_URL=https://goon.example.com \
VITE_FIREBASE_API_KEY=dummy \
VITE_FIREBASE_AUTH_DOMAIN=dummy.firebaseapp.com \
VITE_FIREBASE_PROJECT_ID=dummy \
VITE_FIREBASE_APP_ID=dummy \
npm run build
```

Build Merchant : même commande dans `merchant-web`.

## 7. Conclusion

Les tests automatiques et les vérifications live de montage passent. La Phase 10 n’est pas validée visuellement ni validée sous charge. Ces deux points restent ouverts.
