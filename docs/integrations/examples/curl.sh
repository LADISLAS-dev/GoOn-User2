#!/usr/bin/env bash
set -euo pipefail

API_BASE="${GOON_API_BASE:-http://localhost:3000/api/v1}"
API_KEY="${GOON_API_KEY:?Set GOON_API_KEY}"
COMPANY_ID="${GOON_COMPANY_ID:?Set GOON_COMPANY_ID}"

curl -sS "$API_BASE/health"
curl -sS "$API_BASE/me" -H "X-API-Key: $API_KEY"
curl -sS "$API_BASE/companies/$COMPANY_ID/customers?page=1&limit=20" -H "X-API-Key: $API_KEY"
curl -sS "$API_BASE/companies/$COMPANY_ID/orders?page=1&limit=20" -H "X-API-Key: $API_KEY"

curl -sS -X POST "$API_BASE/companies/$COMPANY_ID/customers" \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"Jane Doe","email":"jane@example.com"}'
