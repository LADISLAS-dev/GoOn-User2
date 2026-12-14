# Guide administrateur — GoOn Growth & Launch

## 1. Accès

La console admin est réservée au Super Admin. Les routes `/growth/admin/*` utilisent `superAdminMiddleware`. Un administrateur délégué ne reçoit pas ces droits automatiquement.

## 2. Tableau de bord Growth

La page affiche les indicateurs de la période et la comparaison avec la période précédente :

- nouveaux utilisateurs ;
- utilisateurs actifs ;
- nouveaux commerces ;
- commandes payées ;
- revenus encaissés ;
- onboarding terminé ;
- parrainages ;
- comptes Rewards et points ;
- utilisateurs gamification ;
- campagnes ;
- jobs et recommandations IA ;
- feedback et NPS ;
- bêta-testeurs.

### AARRR

- **Acquisition** : nouveaux utilisateurs.
- **Activation** : utilisateurs avec onboarding terminé.
- **Rétention** : utilisateurs actifs sur la période.
- **Recommandation** : parrainages récompensés.
- **Revenus** : montant encaissé.

Le funnel compare : utilisateurs, onboarding, commerces, onboarding commerçant, commandes payées.

## 3. Feature flags

Six flags sont créés au démarrage :

| Clé | Usage |
|---|---|
| `growth_onboarding` | Onboarding utilisateur |
| `growth_merchant_onboarding` | Checklist commerçant |
| `growth_help` | Centre d’aide |
| `growth_referrals` | Parrainage |
| `growth_marketing` | Marketing automation |
| `growth_feedback` | Feedback et NPS |

Un flag désactivé renvoie HTTP 403 avec le code `FEATURE_DISABLED`.

Chaque changement est enregistré dans `SystemChange`.

## 4. Annonces et messages système

Créez une annonce avec :

- titre ;
- message ;
- audience : tous, utilisateurs, professionnels, admins ;
- sévérité : info, succès, avertissement, critique ;
- date de début et de fin ;
- publication.

Les annonces publiées et dans leur fenêtre sont visibles sur `GET /growth/announcements`.

Les campagnes globales e-mail et push restent dans le module existant **Email & Push**. Growth ajoute les annonces système, pas un second moteur d’envoi global.

## 5. Bêta-testeurs

Ajoutez un e-mail avec :

- cohorte ;
- statut : invité, actif, retiré ;
- entreprise ou compte lié ;
- notes.

Un e-mail déjà présent est renvoyé sans doublon.

## 6. Feedback

Filtrez par type, statut et audience. Statuts :

- `new`
- `reviewing`
- `planned`
- `resolved`
- `closed`

Les votes de fonctionnalité sont stockés comme feedback de type `feature_vote`.

## 7. Parrainage

La vue admin est en lecture :

- codes ;
- invitations ;
- scores et signaux de fraude ;
- statuts.

Les statuts prévus sont `pending`, `qualified`, `rewarded` et `rejected`. L’attribution automatique de points n’est pas déclenchée par cette interface.

## 8. Observabilité

La route `GET /growth/admin/observability` renvoie :

- requêtes ;
- erreurs serveur ;
- taux d’erreur ;
- mémoire ;
- uptime ;
- état des workers ;
- alertes ;
- cible SLO 99,9 %.

Les métriques brutes restent sur `/metrics`. Les alertes sont calculées à la lecture, pas envoyées automatiquement.

## 9. Journal des changements

`GET /growth/admin/system-changes` retourne les changements de flags, annonces et bêta-testeurs. Les actions métier existantes restent dans `AuditLog`.

## 10. Procédure d’incident

1. Vérifier `/health/ready` et `/metrics`.
2. Ouvrir Growth > Observabilité.
3. Désactiver le flag concerné si la fonctionnalité est en cause.
4. Vérifier `SystemChange`.
5. Corriger, tester, puis réactiver progressivement.
6. Documenter l’incident.

## 11. Limites

- Le canal SMS n’a pas de fournisseur branché.
- Les alertes ne sont pas poussées par e-mail ou Slack.
- Les captures et tests E2E authentifiés ne font pas partie de cette documentation.
