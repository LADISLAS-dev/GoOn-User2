'use strict';

const EVENT_TYPES = Object.freeze([
  'order.created',
  'order.paid',
  'reward.redeemed',
  'customer.created',
  'customer.updated',
  'campaign.sent',
  'badge.earned',
  'level.changed',
  'mission.completed',
  'payment.failed',
  'connector.sync.completed',
]);

const EVENT_LABELS = Object.freeze({
  'order.created': 'Commande créée',
  'order.paid': 'Commande payée',
  'reward.redeemed': 'Récompense utilisée',
  'customer.created': 'Client créé',
  'customer.updated': 'Client mis à jour',
  'campaign.sent': 'Campagne envoyée',
  'badge.earned': 'Badge obtenu',
  'level.changed': 'Niveau changé',
  'mission.completed': 'Mission terminée',
  'payment.failed': 'Paiement échoué',
  'connector.sync.completed': 'Synchronisation connecteur terminée',
});

const SCOPES = Object.freeze({
  'companies:read': 'Lire les informations de l’entreprise.',
  'customers:read': 'Lire les clients.',
  'customers:write': 'Créer et modifier les clients.',
  'orders:read': 'Lire les commandes.',
  'orders:write': 'Créer et modifier les commandes.',
  'rewards:read': 'Lire les récompenses.',
  'rewards:write': 'Confirmer ou utiliser les récompenses.',
  'campaigns:read': 'Lire les campagnes.',
  'campaigns:write': 'Créer et envoyer les campagnes.',
  'webhooks:manage': 'Gérer les webhooks.',
  'integrations:read': 'Lire les connecteurs.',
  'integrations:manage': 'Gérer les connecteurs.',
});

const DEFAULT_SCOPES = Object.freeze(['companies:read', 'customers:read', 'orders:read']);

function field(key, label, { required = true, secret = false, placeholder = '' } = {}) {
  return { key, label, required, secret, placeholder };
}

const connectors = [
  {
    key: 'square', name: 'Square', category: 'pos', vendor: 'Square', version: '1.0.0',
    status: 'available', authType: 'oauth2', docsUrl: 'https://developer.squareup.com/docs',
    capabilities: ['catalog', 'orders', 'payments', 'locations'],
    scopes: ['catalog:read', 'orders:read', 'payments:read'],
    configFields: [field('accessToken', 'Jeton d’accès', { secret: true }), field('locationId', 'Identifiant du point de vente')],
  },
  {
    key: 'stripe_terminal', name: 'Stripe Terminal', category: 'pos', vendor: 'Stripe', version: '1.0.0',
    status: 'available', authType: 'api_key', docsUrl: 'https://docs.stripe.com/terminal',
    capabilities: ['readers', 'payments', 'orders'],
    scopes: ['terminal:read', 'terminal:write'],
    configFields: [field('secretKey', 'Clé secrète Stripe', { secret: true }), field('accountId', 'Identifiant du compte connecté')],
  },
  {
    key: 'toast', name: 'Toast', category: 'pos', vendor: 'Toast', version: '1.0.0',
    status: 'preview', authType: 'oauth2', docsUrl: 'https://doc.toasttab.com/',
    capabilities: ['orders', 'menu', 'payments'],
    scopes: ['orders:read', 'menus:read'],
    configFields: [field('clientId', 'Client ID'), field('clientSecret', 'Client secret', { secret: true }), field('restaurantGuid', 'Restaurant GUID')],
  },
  {
    key: 'clover', name: 'Clover', category: 'pos', vendor: 'Clover', version: '1.0.0',
    status: 'available', authType: 'oauth2', docsUrl: 'https://docs.clover.com/',
    capabilities: ['inventory', 'orders', 'payments'],
    scopes: ['inventory:read', 'orders:read'],
    configFields: [field('accessToken', 'Jeton d’accès', { secret: true }), field('merchantId', 'Merchant ID')],
  },
  {
    key: 'lightspeed', name: 'Lightspeed', category: 'pos', vendor: 'Lightspeed', version: '1.0.0',
    status: 'available', authType: 'oauth2', docsUrl: 'https://developers.lightspeedhq.com/',
    capabilities: ['catalog', 'orders', 'customers'],
    scopes: ['catalog:read', 'orders:read'],
    configFields: [field('accessToken', 'Jeton d’accès', { secret: true }), field('accountId', 'Compte')],
  },
  {
    key: 'google_business_profile', name: 'Google Business Profile', category: 'local', vendor: 'Google', version: '1.0.0',
    status: 'preview', authType: 'oauth2', docsUrl: 'https://developers.google.com/my-business',
    capabilities: ['hours', 'photos', 'reviews'],
    scopes: ['business.manage'],
    configFields: [field('accessToken', 'Jeton OAuth', { secret: true }), field('locationName', 'Nom de la fiche')],
  },
  {
    key: 'apple_business_connect', name: 'Apple Business Connect', category: 'local', vendor: 'Apple', version: '1.0.0',
    status: 'preview', authType: 'api_key', docsUrl: 'https://businessconnect.apple.com/',
    capabilities: ['hours', 'photos'],
    scopes: ['business.manage'],
    configFields: [field('apiKey', 'Clé API', { secret: true }), field('locationId', 'Identifiant de la fiche')],
  },
  {
    key: 'google_maps', name: 'Google Maps', category: 'local', vendor: 'Google', version: '1.0.0',
    status: 'available', authType: 'api_key', docsUrl: 'https://developers.google.com/maps',
    capabilities: ['geocoding', 'places'],
    scopes: ['places:read'],
    configFields: [field('apiKey', 'Clé API', { secret: true }), field('placeId', 'Place ID')],
  },
  {
    key: 'apple_maps', name: 'Apple Maps', category: 'local', vendor: 'Apple', version: '1.0.0',
    status: 'preview', authType: 'token', docsUrl: 'https://developer.apple.com/maps/',
    capabilities: ['geocoding', 'places'],
    scopes: ['places:read'],
    configFields: [field('token', 'Jeton MapKit', { secret: true }), field('placeId', 'Identifiant du lieu')],
  },
  {
    key: 'google_calendar', name: 'Google Calendar', category: 'calendar', vendor: 'Google', version: '1.0.0',
    status: 'available', authType: 'oauth2', docsUrl: 'https://developers.google.com/calendar',
    capabilities: ['appointments', 'conflicts'],
    scopes: ['calendar.events'],
    configFields: [field('accessToken', 'Jeton OAuth', { secret: true }), field('calendarId', 'Identifiant du calendrier')],
  },
  {
    key: 'microsoft_outlook', name: 'Microsoft Outlook', category: 'calendar', vendor: 'Microsoft', version: '1.0.0',
    status: 'available', authType: 'oauth2', docsUrl: 'https://learn.microsoft.com/graph/',
    capabilities: ['appointments', 'conflicts'],
    scopes: ['Calendars.ReadWrite'],
    configFields: [field('accessToken', 'Jeton Microsoft Graph', { secret: true }), field('calendarId', 'Identifiant du calendrier')],
  },
  {
    key: 'apple_calendar', name: 'Apple Calendar', category: 'calendar', vendor: 'Apple', version: '1.0.0',
    status: 'preview', authType: 'caldav', docsUrl: 'https://developer.apple.com/documentation/eventkit',
    capabilities: ['appointments', 'conflicts'],
    scopes: ['calendar:write'],
    configFields: [field('username', 'Identifiant Apple'), field('appPassword', 'Mot de passe application', { secret: true }), field('calendarUrl', 'URL CalDAV')],
  },
  {
    key: 'resend', name: 'Resend', category: 'email', vendor: 'Resend', version: '1.0.0',
    status: 'available', authType: 'api_key', docsUrl: 'https://resend.com/docs',
    capabilities: ['email', 'templates', 'bounces'],
    scopes: ['email:send'],
    configFields: [field('apiKey', 'Clé API', { secret: true }), field('from', 'Adresse d’envoi')],
  },
  {
    key: 'sendgrid', name: 'SendGrid', category: 'email', vendor: 'Twilio SendGrid', version: '1.0.0',
    status: 'available', authType: 'api_key', docsUrl: 'https://docs.sendgrid.com/',
    capabilities: ['email', 'templates', 'bounces'],
    scopes: ['mail.send'],
    configFields: [field('apiKey', 'Clé API', { secret: true }), field('from', 'Adresse d’envoi')],
  },
  {
    key: 'amazon_ses', name: 'Amazon SES', category: 'email', vendor: 'Amazon Web Services', version: '1.0.0',
    status: 'preview', authType: 'aws_iam', docsUrl: 'https://docs.aws.amazon.com/ses/',
    capabilities: ['email', 'templates', 'bounces'],
    scopes: ['ses:SendEmail'],
    configFields: [field('region', 'Région AWS'), field('accessKeyId', 'Access key ID'), field('secretAccessKey', 'Secret access key', { secret: true }), field('from', 'Adresse d’envoi')],
  },
  {
    key: 'twilio', name: 'Twilio', category: 'sms', vendor: 'Twilio', version: '1.0.0',
    status: 'available', authType: 'api_key', docsUrl: 'https://www.twilio.com/docs',
    capabilities: ['sms', 'status_callbacks'],
    scopes: ['sms:send'],
    configFields: [field('accountSid', 'Account SID'), field('authToken', 'Auth token', { secret: true }), field('from', 'Numéro expéditeur')],
  },
  {
    key: 'vonage', name: 'Vonage', category: 'sms', vendor: 'Vonage', version: '1.0.0',
    status: 'available', authType: 'api_key', docsUrl: 'https://developer.vonage.com/',
    capabilities: ['sms', 'status_callbacks'],
    scopes: ['sms:send'],
    configFields: [field('apiKey', 'Clé API'), field('apiSecret', 'Secret API', { secret: true }), field('from', 'Numéro expéditeur')],
  },
  {
    key: 'messagebird', name: 'MessageBird', category: 'sms', vendor: 'Bird', version: '1.0.0',
    status: 'available', authType: 'api_key', docsUrl: 'https://developers.messagebird.com/',
    capabilities: ['sms', 'status_callbacks'],
    scopes: ['sms:send'],
    configFields: [field('accessKey', 'Clé d’accès', { secret: true }), field('originator', 'Expéditeur')],
  },
];

const byKey = new Map(connectors.map((connector) => [connector.key, Object.freeze(connector)]));

function listConnectors(category) {
  const normalized = String(category || '').trim().toLowerCase();
  return connectors.filter((connector) => !normalized || connector.category === normalized);
}

function getConnector(key) {
  return byKey.get(String(key || '').trim().toLowerCase()) || null;
}

function normalizeScopes(input) {
  const values = Array.isArray(input) ? input : [];
  return [...new Set(values.map((value) => String(value || '').trim()).filter((value) => SCOPES[value]))];
}

function normalizeEvents(input) {
  const values = Array.isArray(input) ? input : [];
  const normalized = [...new Set(values.map((value) => String(value || '').trim().toLowerCase()).filter((value) => EVENT_TYPES.includes(value)))];
  if (values.length && !normalized.length) {
    const error = new Error('Aucun événement webhook valide.');
    error.status = 400;
    throw error;
  }
  return normalized;
}

function validateConnectorConfig(connectorKey, config = {}) {
  const connector = getConnector(connectorKey);
  if (!connector) {
    const error = new Error('Connecteur inconnu.');
    error.status = 404;
    throw error;
  }
  const normalized = {};
  for (const definition of connector.configFields) {
    const value = config?.[definition.key];
    if (definition.required && !String(value || '').trim()) {
      const error = new Error(`Le champ « ${definition.label} » est requis.`);
      error.status = 400;
      throw error;
    }
    if (value !== undefined && value !== null) normalized[definition.key] = String(value).trim();
  }
  return normalized;
}

function maskConnectorConfig(connectorKey, config = {}) {
  const connector = getConnector(connectorKey);
  if (!connector) return {};
  const output = {};
  for (const definition of connector.configFields) {
    const value = String(config?.[definition.key] || '');
    if (!value) continue;
    if (definition.secret) output[definition.key] = value.length > 4 ? `••••••${value.slice(-4)}` : '••••';
    else output[definition.key] = value;
  }
  return output;
}

module.exports = {
  DEFAULT_SCOPES,
  EVENT_LABELS,
  EVENT_TYPES,
  SCOPES,
  getConnector,
  listConnectors,
  maskConnectorConfig,
  normalizeEvents,
  normalizeScopes,
  validateConnectorConfig,
};
