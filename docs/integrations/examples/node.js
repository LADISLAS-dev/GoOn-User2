'use strict';

const { GoOnClient } = require('../../../sdk/goon-api-client');

async function main() {
  const goon = new GoOnClient({
    apiKey: process.env.GOON_API_KEY,
    baseUrl: process.env.GOON_API_BASE || 'http://localhost:3000/api/v1',
  });

  const me = await goon.me();
  console.log('Application:', me.data.application.name);

  const customers = await goon.listCustomers(process.env.GOON_COMPANY_ID, { page: 1, limit: 20 });
  console.log('Clients:', customers.data.length);

  const created = await goon.createCustomer(process.env.GOON_COMPANY_ID, {
    name: 'Jane Doe',
    email: 'jane@example.com',
  });
  console.log('Client créé:', created.data._id);
}

main().catch((error) => {
  console.error(error.status, error.code, error.message);
  process.exitCode = 1;
});
