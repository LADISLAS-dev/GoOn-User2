# GoOn AI Business Assistant

## Vision and boundaries

GoOn AI should help a business owner understand, prepare, and execute routine work from the same workspace that already contains the business profile, bookings, customers, messages, products, invoices, and sales orders. It should not become a second source of operational truth: MongoDB remains authoritative, and every proposed write is checked against the existing company permissions and business modules.

The first release is intentionally a copilot, not an autonomous operator. Generated business profiles, prices, marketing content, and actions are drafts. The owner reviews them before saving, publishing, sending, charging, booking, or changing business settings.

## Current GoOn foundation

- React Native and Expo client, including a professional workspace and company creation flow.
- Express API, Firebase ID-token authentication, MongoDB and Mongoose.
- Existing business type catalog and module catalog, including per-type default module assignments.
- Existing company ownership, role permissions, audit logs, customer, appointment, product, invoice, and sales-order data.
- A versioned, allowlisted platform manifest classifies each company into Commerce, Services, Marketplace, or Back Office and configures existing modules and navigation order.

The AI feature reuses these systems. It does not create a parallel company or permission model.

### Reusable platform templates

The platform family is separate from `businessExperience`: the family selects a business model and operational module set, while `businessExperience` selects the safe, reusable company-profile layout and sections. The current family registry is `backend/services/platformTemplateService.js`.

- Commerce: product and order operations, with optional currency-bound coupons, promotions, and post-payment loyalty points alongside bookings and customer tools where appropriate.
- Services: appointment-oriented workflows, staff, invoices, customers, messages, and analytics.
- Marketplace: company listing discovery, search, saved listings, seller messaging, and a map view. The mobile app uses native iOS maps and OpenStreetMap tiles in an Android WebView; web builds fall back to the located listing cards.
- Back Office: tasks, workflows, documents, analytics, customers, team, inventory, procurement, invoices, and activity history.

AI output is only a proposal. The API validates family IDs, module keys, and navigation entries against GoOn's registries, persists the versioned `platformConfig` on the company, and uses the resulting module assignments with existing role permissions. Navigation entries reference module keys rather than model-generated route names. Missing family choices fall back to the known business-type classification. Adding a new executable module still requires a GoOn module definition, permission policy, and registered screen; the AI cannot generate or execute application code.

## Target architecture

```mermaid
flowchart LR
  Owner[Business owner] --> App[GoOn Expo app]
  Customer[Customer] --> App
  App --> Auth[Firebase ID token]
  Auth --> API[Express API]
  API --> Access[Company access and permissions]
  API --> Orchestrator[AI orchestrator]
  Orchestrator --> Catalog[Business types and modules]
  Orchestrator --> Tools[Scoped GoOn tools]
  Tools --> Mongo[(MongoDB operational data)]
  Orchestrator --> Provider[Provider adapter]
  Provider --> Model[LLM provider]
  Orchestrator --> Proposal[Validated response or action proposal]
  Proposal --> App
  App -->|Owner approval| API
  API --> Audit[Audit log]
```

### AI orchestrator

The orchestrator owns provider selection, prompts, typed output validation, tool authorization, timeouts, usage accounting, and trace identifiers. Provider adapters should implement one internal contract so OpenAI-compatible APIs can be replaced or supplemented by Claude, Gemini, or a self-hosted model without changing mobile screens or business routes.

Specialized agents are bounded capabilities selected by the orchestrator, not independent services with unrestricted database access:

- Business agent: profile setup, operational questions, and next-step guidance.
- Marketing agent: post, campaign, audience, and calendar drafts.
- Customer service agent: answers grounded in approved company information and approved FAQs.
- Sales agent: product/service discovery and follow-up suggestions.
- Analytics agent: interprets server-computed business metrics and links every insight to its evidence.

Agents call typed tools such as `getCompanyProfile`, `getBookingsSummary`, `getSalesSummary`, `searchApprovedKnowledge`, and `proposeCompanyUpdate`. Tools receive the authenticated user and company context; the model never supplies an owner ID or permission decision.

## Data model

Keep business data in existing collections. Add AI-specific collections as capabilities are introduced:

- `MarketplaceListing`: company-scoped listing, category, type, optional price, location, coordinates, images, publication status, and saved-by user IDs. Public reads require an active listing and a validated Marketplace company; owner edits use company RBAC and audit logs.
- `BusinessTask`: company-scoped title, description, status, priority, optional due date and active-team assignee, completion time, and creator/updater references. Task writes use task permissions and audit events.
- `BusinessWorkflow` and `BusinessWorkflowRun`: reusable, ordered step templates and company-scoped runs. Starting a run creates linked `BusinessTask` records; progress is derived from those tasks.
- `PromotionCoupon`: company-scoped percentage coupon with currency, minimum spend, optional discount cap, validity window, redemption limit/count, and active/archive status. Checkout snapshots the code and discount on the sales order; failed checkouts and canceled orders release the reserved redemption.
- `LoyaltyAccount` and `LoyaltyTransaction`: company/user/currency-scoped point balance and idempotent earn, redeem, refund, and reversal ledger. Checkout reserves requested points and applies a currency-aware discount; full payment commits the redemption, while cancellation releases reservations or refunds redeemed points. Points accrue only after full payment and exclude tips and delivery fees.
- `BusinessDocument`: company-scoped internal text document with category (`policy`, `procedure`, `template`, or `note`), bounded content, private PDF/TXT attachments, creator/updater references, and soft-archive timestamp. Attachment binaries use Cloudinary authenticated assets and short-lived signed downloads; no local public-upload fallback is allowed.
- `AIConversation`: `companyId`, `ownerId`, `agentKey`, `locale`, `status`, `createdAt`, `updatedAt`, optional `retentionExpiresAt`.
- `AIMessage`: `conversationId`, `role`, `content`, `createdAt`, `provider`, `model`, `traceId`, optional source references. Store only what is needed and define retention/deletion behavior before enabling persistent chat history.
- `AIActionProposal`: `companyId`, `ownerId`, `actionType`, validated `payload`, `evidence`, `status` (`pending`, `approved`, `rejected`, `executed`, `failed`), `expiresAt`, and audit timestamps. Approval is bound to the exact payload hash so a changed proposal cannot inherit approval.
- `BusinessKnowledge`: approved source records such as profile fields, service details, policies, and FAQs, with `companyId`, `sourceType`, `sourceId`, `text`, locale, version, visibility, and update timestamps.
- `BusinessKnowledgeChunk`: chunked content, source/version references, metadata, and embeddings. Use MongoDB Atlas Vector Search initially if available; keep retrieval behind an interface so another vector store can be adopted later.
- `AIUsageLedger`: `ownerId`, `companyId`, `feature`, `model`, input/output tokens, estimated cost, request ID, and timestamp for quotas and billing.

Do not store provider secrets, payment credentials, or raw authentication tokens in AI documents. Store structured operational facts and source references rather than copying entire customer records into prompts.

## API surface

Implemented in the MVP:

- `POST /ai/business-draft` (Firebase-authenticated): accepts `{ brief, language }`; returns a validated profile proposal, known business type, catalog-backed module suggestions, SEO terms, and service ideas. The endpoint is length-limited and rate-limited. It does not write company data.
- Marketplace listing APIs: public search/detail and favorites, plus permission-checked company listing create, update, and archive operations.
- Promotion APIs: owner-managed coupon CRUD, rate-limited public code preview, and authoritative checkout validation for restaurant and retail orders.
- Loyalty APIs: authenticated customer balance/history and permission-checked company summary; checkout redemption is limited by the available balance and remaining subtotal, and balances are awarded from eligible spend on fully paid orders in the order currency.
- Business assistant: authenticated, permission-checked company chat with persistent per-user conversations, server-loaded history, deletion, and 90-day message retention.
- Business insights: permission-checked server aggregates for bookings and authorized sales, with explicit time windows, source citations, and deterministic recommendations.
- Marketing drafts: owner-only AI copy drafts with channel, audience, objective, optional schedule and budget metadata; stored privately and never published or used for ad spend automatically.
- AI action proposals: owner-only, 24-hour description-change proposals with payload-hash approval, stale-description protection, explicit approve/reject actions, and idempotent audit linkage. The first supported action only updates the company description.
- Task APIs: permission-checked company task list, create, update, and cancel operations; assignees are verified as active employees of the same company.
- Workflow APIs: permission-checked template creation/archive and run start; each run snapshots its task IDs and links generated tasks back to the workflow.
- Document APIs: permission-checked company document list, create, update, and archive operations, plus PDF/TXT attachment upload, signed download, and removal. Uploads fail closed when private Cloudinary storage is not configured.

Recommended next endpoints:

- `POST /ai/companies/:companyId/knowledge/reindex`: owner-authorized refresh after profile, service, or policy changes.

All endpoints should return typed, versioned response objects and a trace ID. Never expose raw provider errors to the client.

## Workflows

### AI-assisted business creation

1. Owner describes the activity, location, and intended customers.
2. API authenticates the user, applies request limits, and sends the brief plus the active business-type catalog to the configured provider.
3. Output is parsed and bounded. The selected type must exist in the active GoOn catalog; the platform family, modules, and navigation are restricted to GoOn's allowlists.
4. The app fills only blank form fields and shows the family, navigation, services, SEO terms, and modules as reviewable suggestions.
5. The existing company creation flow saves the owner's final choices as a draft. Existing module assignment and company permission logic remains authoritative.

### Business question or action

1. Authenticate and resolve company membership and permissions before retrieval.
2. Classify intent and select a bounded agent/tool set.
3. Fetch only the minimum required operational data. For analytics, compute aggregates in GoOn services; do not ask the model to calculate totals from raw documents.
4. Ground the answer in company data and include source/time context. If evidence is insufficient, say so or ask a question.
5. Return either an answer or a typed action proposal. Mutations go through existing domain services only after owner approval and are written to the audit log.

### Customer support chatbot

Use approved public profile, services, hours, and FAQs only. Do not expose private messages, customer lists, staff data, or internal analytics. Hand off unresolved, sensitive, or payment-related issues to the business owner. Appointment and order actions require confirmation and the same validation as the existing booking/order APIs.

## UX

- Creation: a single “Créer mon business avec IA” prompt followed by editable name, description, category, location, module suggestions, and service ideas. Keep the existing manual flow available.
- Business home: concise revenue, customers, bookings, and review metrics from real GoOn endpoints; show the time window and empty/loading/error states.
- Assistant: company-scoped conversation, agent selector only when it helps, evidence links for analytics, and separate buttons to review/approve/reject proposed changes.
- Marketing: draft composer with channel, audience, objective, schedule, and budget as explicit fields. Never launch ads or publish without confirmation.
- Content generation: keep generated text and media in drafts; show source assets and usage rights. Media generation is a later provider capability, not implied by text generation.

## Safety, privacy, and operations

- Provider keys stay in backend environment/secret storage and are never bundled in Expo.
- Enforce Firebase authentication, company-level RBAC, per-feature quotas, request-size limits, timeouts, and provider cost limits.
- Use strict response schemas, catalog allowlists, HTML/text sanitation, and domain validation before display or execution.
- Do not train on private GoOn data by default. Disclose what is sent to the selected provider, minimize and redact personal data, and define retention/deletion controls.
- Keep an audit trail for approvals and executed actions. Support idempotency for action execution and prevent duplicate bookings, messages, payments, or campaigns.
- Treat prompt injection in messages, reviews, uploaded files, and retrieved knowledge as untrusted input. Retrieval never grants authorization.
- Evaluate quality by domain and language; measure groundedness, accepted edits, completion rate, latency, cost per active company, failed tool calls, and harmful/unsupported claims.

## Roadmap

### MVP (current implementation)

- OpenAI-compatible server-side provider configuration (`AI_API_KEY`, `AI_MODEL`, optional endpoint).
- Authenticated, rate-limited business-profile draft endpoint.
- Catalog-grounded category and module suggestions; bounded service, price, and SEO suggestions.
- Four-family platform manifest (`commerce`, `services`, `marketplace`, `back_office`) persisted with each AI-created company; module assignment and navigation ordering reuse the existing module catalog and permission checks.
- Category-specific starter descriptions and editable service suggestions cover all 40 built-in business types; unknown custom types retain the generic fallback.
- Professional company creation UI with review-first prefill. Existing manual creation remains unchanged.
- Unit tests for catalog enforcement and response bounds.

### Phase 1: Business copilot

- Persistent company-scoped conversations, server-loaded history, and conversation deletion/retention controls are implemented.
- Business assistant currently provides read-only business profile, booking, and sales context; customer and review tools remain future work.
- Evidence-backed, time-windowed analytics summaries and action proposals.
- Usage quotas, provider adapter interface, structured traces, and owner feedback.

### Phase 2: Controlled automation

- Expand the current description-only approval workflow to profile, service, appointment, messaging, and order actions, each through its existing domain service and permission checks.
- Customer-facing chatbot grounded only in approved business knowledge, with owner handoff.
- Business-specific onboarding templates and service catalog drafts with currency and market caveats.
- Marketing calendar, posts, audience suggestions, and campaign drafts; no automatic ad spending.

### Phase 3: Multimodal and platform scale

- RAG ingestion for owner-approved documents, policies, and media metadata with versioning and deletion.
- Image/flyer generation and short-video workflows with rights-aware assets and explicit review.
- Multi-provider routing, model evaluation, tenant-level budgets, plan entitlements, and scalable queues.
- Measured automation with narrow, reversible actions and per-company opt-in controls.

## MVP setup

Configure `AI_API_KEY` in `backend/.env` (or use `OPENAI_API_KEY`) and optionally set `AI_MODEL` and `AI_API_BASE_URL`. Restart the backend after changing environment variables. The API key must never be placed in the frontend environment. Without a provider key, the endpoint returns a configuration error and the existing manual company creation flow continues to work.
