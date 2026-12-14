# Guide Intégrations e-mail et SMS

## E-mail

Fournisseurs abstraits : Resend, SendGrid, Amazon SES.

Variables d’environnement :

```env
EMAIL_PROVIDER=resend
RESEND_API_KEY=
SENDGRID_API_KEY=
EMAIL_FROM="GoOn <hello@example.com>"
EMAIL_BOUNCE_WEBHOOK_SECRET=
```

Routes :

- `POST /integrations/companies/:companyId/messages/email`
- `GET /integrations/companies/:companyId/messages`
- `GET /integrations/admin/messages/stats`
- `POST /integrations/admin/email/bounces`

Chaque envoi crée une ligne `IntegrationMessage` : fournisseur, destinataire, template, statut, tentative, identifiant fournisseur, erreur.

### Templates

`test`, `welcome`, `receipt`, `campaign`, `password_reset`.

### Retry et bounce

- 3 tentatives pour les erreurs réseau, `429` et `5xx`.
- Un bounce fournisseur peut être envoyé à `/integrations/providers/email/bounce`.
- Le callback exige une signature HMAC `X-GoOn-Signature` avec `EMAIL_BOUNCE_WEBHOOK_SECRET`.

Amazon SES est prévu dans l’architecture. Le client SES n’est pas installé ; un envoi SES retourne `501` tant que l’adaptateur SDK n’est pas ajouté.

## SMS

Fournisseurs : Twilio, Vonage, MessageBird.

Variables :

```env
SMS_PROVIDER=twilio
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_FROM=
VONAGE_API_KEY=
VONAGE_API_SECRET=
VONAGE_FROM=
MESSAGEBIRD_ACCESS_KEY=
MESSAGEBIRD_ORIGINATOR=
```

### Opt-in et opt-out

Un SMS marketing exige un accord `SmsConsent.optedIn = true` pour le numéro et l’entreprise.

- `POST /integrations/companies/:companyId/sms/consent`
- `GET /integrations/companies/:companyId/sms/consent?phone=...`
- `POST /integrations/companies/:companyId/messages/sms`

Le numéro est normalisé au format international. `STOP` doit être traité par le fournisseur et enregistré en opt-out.

### Templates

`test`, `verification`, `campaign`, `appointment_reminder`.

## Journal et statistiques

`GET /integrations/admin/messages?channel=email|sms`

`GET /integrations/admin/messages/stats?days=30`

Les messages sont aussi comptés dans l’observabilité admin.

## Limites

- Les secrets fournisseurs sont chiffrés dans `ConnectorInstallation`.
- Aucun secret n’est affiché par l’API.
- Les webhooks de bounce SendGrid ne sont pas vérifiés avec leur signature ECDSA native ; le callback GoOn utilise HMAC.
