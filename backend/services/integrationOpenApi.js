'use strict';

const { EVENT_TYPES, SCOPES } = require('./integrationRegistry');

function buildOpenApi({ baseUrl = process.env.PUBLIC_API_URL || 'https://api.goon.app' } = {}) {
  const errorResponse = {
    description: 'Erreur',
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
  };
  const security = [{ ApiKeyAuth: [] }];
  const listParameters = [
    { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
    { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
  ];
  return {
    openapi: '3.0.3',
    info: {
      title: 'GoOn Public API',
      version: '1.0.0',
      description: 'API publique GoOn pour les applications partenaires. Les clés sont limitées à une entreprise, des scopes et des quotas.',
    },
    servers: [{ url: `${String(baseUrl).replace(/\/$/, '')}/api/v1`, description: 'Production' }],
    tags: [
      { name: 'Meta', description: 'Santé, documentation et informations de la clé.' },
      { name: 'Company', description: 'Entreprise liée à l’application.' },
      { name: 'Customers', description: 'Clients du commerçant.' },
      { name: 'Orders', description: 'Commandes de vente.' },
      { name: 'Rewards', description: 'Récompenses GoOn.' },
    ],
    paths: {
      '/': { get: { tags: ['Meta'], summary: 'Informations de version', responses: { 200: { description: 'Version et catalogue' } } } },
      '/health': { get: { tags: ['Meta'], summary: 'Santé publique', responses: { 200: { description: 'API disponible' } } } },
      '/openapi.json': { get: { tags: ['Meta'], summary: 'Contrat OpenAPI', responses: { 200: { description: 'Document OpenAPI 3.0.3' } } } },
      '/me': {
        get: {
          tags: ['Meta'], summary: 'Application et scopes de la clé', security,
          responses: { 200: { description: 'Contexte de la clé' }, 401: errorResponse, 429: errorResponse },
        },
      },
      '/companies/{companyId}': {
        get: {
          tags: ['Company'], summary: 'Lire l’entreprise', security,
          parameters: [{ name: 'companyId', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Entreprise' }, 403: errorResponse, 404: errorResponse },
        },
      },
      '/companies/{companyId}/customers': {
        get: {
          tags: ['Customers'], summary: 'Lister les clients', security,
          parameters: [{ name: 'companyId', in: 'path', required: true, schema: { type: 'string' } }, ...listParameters],
          responses: { 200: { description: 'Liste paginée' }, 403: errorResponse },
        },
        post: {
          tags: ['Customers'], summary: 'Créer un client', security,
          parameters: [{ name: 'companyId', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/CustomerInput' } } } },
          responses: { 201: { description: 'Client créé' }, 400: errorResponse, 403: errorResponse },
        },
      },
      '/companies/{companyId}/orders': {
        get: {
          tags: ['Orders'], summary: 'Lister les commandes', security,
          parameters: [{ name: 'companyId', in: 'path', required: true, schema: { type: 'string' } }, { name: 'status', in: 'query', schema: { type: 'string' } }, ...listParameters],
          responses: { 200: { description: 'Liste paginée' }, 403: errorResponse },
        },
      },
      '/companies/{companyId}/rewards': {
        get: {
          tags: ['Rewards'], summary: 'Lister les récompenses', security,
          parameters: [{ name: 'companyId', in: 'path', required: true, schema: { type: 'string' } }, ...listParameters],
          responses: { 200: { description: 'Liste paginée' }, 403: errorResponse },
        },
      },
    },
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key', description: 'Clé goon_live_… ou goon_sandbox_…' },
        BearerAuth: { type: 'http', scheme: 'bearer', description: 'La clé peut aussi être envoyée en Bearer.' },
      },
      schemas: {
        Error: { type: 'object', properties: { error: { type: 'string' }, code: { type: 'string' }, request_id: { type: 'string' } } },
        CustomerInput: {
          type: 'object', required: ['name'],
          properties: {
            name: { type: 'string', maxLength: 120 },
            email: { type: 'string', format: 'email' },
            phone: { type: 'string', maxLength: 40 },
            status: { type: 'string', enum: ['lead', 'active', 'inactive'] },
            tags: { type: 'array', items: { type: 'string' } },
            notes: { type: 'string', maxLength: 2000 },
          },
        },
      },
    },
    'x-goon-scopes': SCOPES,
    'x-goon-webhook-events': EVENT_TYPES,
  };
}

module.exports = { buildOpenApi };
