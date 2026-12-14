# Guide d’exploitation — GoOn Growth

## 1. Objectifs de service

| Indicateur | Cible |
|---|---|
| Disponibilité API | 99,9 % |
| Erreurs HTTP 5xx | moins de 5 % |
| Latence médiane | moins de 500 ms |
| Latence lente | alerte au-delà de 1 s |
| Sauvegarde MongoDB | quotidienne |
| Rétention des événements Growth | 365 jours |

La cible est une intention opérationnelle. Elle n’est pas une mesure validée par un test de charge dans cette phase.

## 2. Tableaux de bord

- `/metrics` : métriques Prometheus.
- `/health` : état général.
- `/health/ready` : base et workers.
- `/growth/health` : plateforme Growth.
- Admin > Growth : BI, AARRR, observabilité.
- Admin > Growth > Journal : changements de flags et annonces.

## 3. Alertes calculées

La route admin d’observabilité signale :

- taux d’erreur HTTP supérieur à 5 % ;
- worker arrêté ;
- mémoire résidente supérieure à 900 Mo.

Ces alertes sont visibles dans l’interface. Elles ne sont pas encore envoyées par e-mail ou Slack.

## 4. Runbook — API indisponible

1. Vérifier `/health/live`.
2. Vérifier `/health/ready`.
3. Vérifier les logs `Request failed`.
4. Vérifier MongoDB et les workers.
5. Redémarrer l’instance si nécessaire.
6. Vérifier `/growth/health`.
7. Documenter l’incident.

## 5. Runbook — erreurs 5xx

1. Identifier la route dans `/metrics`.
2. Chercher `requestId` dans les logs.
3. Vérifier la dernière modification déployée.
4. Désactiver le flag Growth concerné.
5. Corriger et redéployer.
6. Réactiver progressivement.

## 6. Runbook — worker marketing arrêté

1. Vérifier `goon_worker_up{worker="marketingAutomation"}`.
2. Vérifier `WORKERS_ENABLED`.
3. Redémarrer le backend.
4. Vérifier les campagnes approuvées et programmées.
5. Aucune campagne non approuvée ne doit être envoyée.

## 7. Runbook — e-mail en échec

1. Vérifier `RESEND_API_KEY` et `EMAIL_FROM`.
2. Vérifier `PUBLIC_API_URL` pour les médias locaux.
3. Vérifier le statut `failed` de l’automatisation.
4. Corriger la configuration.
5. Relancer manuellement après validation.

## 8. Runbook — SMS

Le canal SMS est prévu mais aucun fournisseur n’est branché. Une campagne SMS est marquée en échec avec un message explicite. Ne pas annoncer l’envoi SMS aux commerçants tant que le fournisseur n’est pas intégré et testé.

## 9. Runbook — fraude de parrainage

1. Ouvrir Admin > Parrainage.
2. Examiner les scores et les flags :
   - `self_referral`
   - `disposable_email`
   - `daily_limit`
   - `code_limit`
   - `same_network`
3. Suspendre ou révoquer le code.
4. Ne pas récompenser une invitation en attente.
5. Conserver les données pour analyse.

## 10. Sauvegarde et restauration

- Sauvegarde MongoDB quotidienne avec rétention définie.
- Tester une restauration sur une base isolée au moins une fois avant lancement.
- Les collections Growth sont additives ; une restauration complète reste possible.
- Ne pas restaurer partiellement un index unique sans vérifier les doublons.

## 11. Confidentialité

- Ne pas exporter de données personnelles sans base légale.
- Les exports commerçant sont limités à l’entreprise et au rôle autorisé.
- Les logs ne doivent pas contenir de token, mot de passe ou contenu de message privé.
- Les adresses e-mail des bêta-testeurs et feedbacks sont des données personnelles.
- Les événements Growth ne doivent pas contenir de données sensibles.

## 12. Maintenance des flags

- Un flag désactivé coupe la route concernée.
- Les données existantes ne sont pas supprimées.
- Un flag réactivé restaure l’accès.
- Chaque changement est journalisé.
- Éviter de laisser un flag partiellement déployé sans surveillance.

## 13. Cadence recommandée

**Quotidien** : erreurs, workers, files, campagnes bloquées.  
**Hebdomadaire** : activation, rétention, NPS, feedback.  
**Mensuel** : AARRR, coûts, limites, revue des flags.  
**Avant chaque version** : tests, sauvegarde, plan de rollback.
