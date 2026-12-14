'use strict';

class GoOnApiError extends Error {
  constructor(message, { status = 0, code = '', requestId = '', body = null } = {}) {
    super(message);
    this.name = 'GoOnApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.body = body;
  }
}

class GoOnClient {
  constructor({ apiKey, baseUrl = 'https://api.goon.app/api/v1', fetchImpl = globalThis.fetch } = {}) {
    if (!apiKey || !/^goon_(sandbox|live)_/.test(String(apiKey))) throw new Error('A GoOn API key is required.');
    if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required.');
    this.apiKey = String(apiKey);
    this.baseUrl = String(baseUrl).replace(/\/$/, '');
    this.fetchImpl = fetchImpl;
  }

  async request(path, { method = 'GET', body, query = {} } = {}) {
    const url = new URL(`${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }
    const response = await this.fetchImpl(url.toString(), {
      method,
      headers: {
        'X-API-Key': this.apiKey,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new GoOnApiError(payload.error || `GoOn API request failed (${response.status}).`, {
        status: response.status,
        code: payload.code || '',
        requestId: payload.request_id || response.headers?.get?.('x-request-id') || '',
        body: payload,
      });
    }
    return payload;
  }

  me() { return this.request('/me'); }
  getCompany(companyId) { return this.request(`/companies/${encodeURIComponent(companyId)}`); }
  listCustomers(companyId, query = {}) { return this.request(`/companies/${encodeURIComponent(companyId)}/customers`, { query }); }
  createCustomer(companyId, customer) { return this.request(`/companies/${encodeURIComponent(companyId)}/customers`, { method: 'POST', body: customer }); }
  listOrders(companyId, query = {}) { return this.request(`/companies/${encodeURIComponent(companyId)}/orders`, { query }); }
  listRewards(companyId, query = {}) { return this.request(`/companies/${encodeURIComponent(companyId)}/rewards`, { query }); }
}

function createClient(options) {
  return new GoOnClient(options);
}

module.exports = { GoOnApiError, GoOnClient, createClient };
