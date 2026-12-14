# Réponse aux incidents

## 1. Niveaux de gravité

| Niveau | Définition | Exemple |
| --- | --- | --- |
| S1 | Service indisponible ou perte de données | API down, paiements perdus |
| S2 | Fonction majeure dégradée | notifications en retard, uploads bloqués |
| S3 | Fonction secondaire dégradée | un rapport lent, un filtre incorrect |
| S4 | Faible impact | erreur visuelle, lenteur localisée |

## 2. Premiers 15 minutes

1. Ouvrir un canal d’incident.
2. Nommer un responsable.
3. Relever l’heure, le service, les symptômes et l’impact.
4. Vérifier `/health/live`, `/health/ready`, `/metrics`.
5. Chercher le `requestId` dans les logs.
6. Vérifier MongoDB, Firebase, Stripe/PayPal, Expo Push.
7. Décider : contenir, rollback ou attendre.
8. Informer les parties prenantes.

## 3. Confinement

- API instable : rollback vers la version précédente.
- Surcharge : réduire le trafic, augmenter le rate limit seulement si légitime.
- Fuite de secret : révoquer la clé, redéployer, vérifier les logs.
- Données corrompues : arrêter les écritures, sauvegarder, ne pas réparer à chaud.
- Paiement : ne pas rejouer les webhooks sans vérifier l’idempotence.

## 4. Communication

Message type :

```text
Incident : [service]
Début : [heure]
Impact : [utilisateurs / paiements / notifications]
État : [en cours / contenu / résolu]
Prochaine mise à jour : [heure]
```

Ne pas promettre de délai non vérifié. Ne pas exposer de données personnelles.

## 5. Postmortem

Créer un document dans `docs/incidents/` avec :

- résumé ;
- chronologie ;
- impact ;
- cause racine ;
- détection ;
- actions de correction ;
- actions préventives ;
- responsables et dates ;
- tests ajoutés.

## 6. Règles

- Aucun secret dans le ticket.
- Aucune suppression de données sans sauvegarde.
- Aucun correctif direct en production sans trace.
- Toute correction doit avoir un test ou une vérification documentée.
