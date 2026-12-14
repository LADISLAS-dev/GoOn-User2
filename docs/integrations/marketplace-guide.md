# Guide Marketplace développeurs

## Objet

La marketplace regroupe les applications partenaires, leurs clés, leurs quotas, leurs permissions et leur historique. Elle est administrée depuis **Admin → Integrations**.

## Cycle d’une application

1. Création : nom, entreprise, site, scopes, quota.
2. Génération d’une clé `sandbox`.
3. Tests API et webhooks.
4. Passage en clé `live` après validation.
5. Rotation ou révocation.

## Permissions

Les scopes sont déclarés sur l’application, puis réduits sur chaque clé. Une clé ne peut jamais recevoir un scope absent de son application.

Une application ne peut pas changer d’entreprise. Elle ne peut pas élargir ses scopes sans validation administrateur.

## Quotas

- `rateLimitPerMinute` : protection contre les pics.
- `monthlyQuota` : plafond de consommation.
- `requestCount` : compteur cumulé.
- Les requêtes sont aussi stockées dans les journaux d’intégration.

## Sandbox

`sandbox` est un environnement de clé. Il n’isole pas les données. Pour tester sans risque, utilisez :

- une entreprise de démonstration ;
- des clients de test ;
- une URL de webhook de test ;
- des quotas bas.

## Révocation

`POST /integrations/admin/applications/:id/revoke`

Effets :

- application `revoked` ;
- toutes les clés actives révoquées ;
- tous les webhooks désactivés ;
- les livraisons en attente ne sont plus traitées.

## Journal et observabilité

L’admin voit :

- applications actives ;
- clés actives ;
- requêtes API et taux d’erreur ;
- webhooks livrés, en retry ou morts ;
- connecteurs installés et synchronisations ;
- messages e-mail/SMS ;
- erreurs récentes et journaux.

## Documentation

- `api-guide.md`
- `webhooks-guide.md`
- `developer-guide.md`
- `openapi.json`
