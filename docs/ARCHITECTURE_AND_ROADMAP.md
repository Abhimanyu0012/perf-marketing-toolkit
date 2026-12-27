# Performance Marketing Toolkit — Architecture & Evolution Plan

> **Current Production State (v2.0):** Static client-side analytics workbench on GitHub Pages (`index.html`, `src/metrics.js`, `bin/cli.js`) with zero backend dependencies. Phase 1 & Phase 2 extend this client-side foundation safely; Phase 3 & Phase 4 below are architectural blueprints awaiting explicit approval before any backend or OAuth implementation begins.

---

## 1. Codebase Inspection Summary & Dependencies

### Existing Modules
- `src/metrics.js` — Zero-dependency UMD engine shared by browser UI and Node CLI (`calculateUnitEconomics`, `planMonthlyBudget`, `parseCsvWithMeta`, `analyzeCampaigns`, `analyzeMultipleSources`, `compareTwoCampaigns`, `comparePeriods`, `generateRecommendations`, `generateWeeklyReport`, `buildPdfReportModel`, `buildUtmUrl`).
- `bin/cli.js` — Node.js (`>=18`) CLI (`analyze`, `compare`, `econ`, `utm`).
- `index.html` — Warm Ivory + Forest Green SaaS UI with Overview, 5 core tools, About & Help, `@media print` PDF export, and browser `localStorage` persistence (`pmt_client_profiles_v1`, `pmt_analysis_history_v1`, `pmt_theme_v1`).

### Dependencies & Complexity Matrix

| Phase | Scope | Dependencies | Key Risks | Estimated Complexity |
|---|---|---|---|---|
| **Phase 1** | Customer LTV & Monthly Cohort Analytics (CSV) | Zero external libs (`src/metrics.js` + inline SVG) | Dirty order dates, duplicate `order_id`s, missing COGS, confusing observed vs predicted LTV | **Medium** |
| **Phase 2** | IndexedDB Saved Reports, Client Workspaces & Migration | Browser `IndexedDB` + `src/storage.js` (zero libs) | Safari private-mode IDB restrictions, `QuotaExceededError`, duplicate migration from `localStorage` | **Medium** |
| **Phase 3** | Cloud Backend, Auth & Multi-Tenant DB *(Approval Required)* | Node.js (Fastify/Express), PostgreSQL / Supabase, Zod, Rate Limiter | Tenant data isolation (IDOR), session security, DB backup/restore drills | **High** |
| **Phase 4** | Live Meta, Google Ads & GA4 Integrations *(Approval Required)* | Official SDKs/REST APIs, OAuth2, Token Encryption (KMS/AES-256-GCM), Cron/Queue workers | Meta App Review & Business Verification delays; Google Ads Developer Token access limits; API rate limits & token revocation | **High** |

---

## 2. Phase 1 & Phase 2 Implementation Design (Approved for Local Build)

### Phase 1 — Customer LTV & Cohort Analytics (`src/metrics.js` + `index.html`)
- **Input CSV:** Accepts `customer_id`, `order_id`, `order_date`, `revenue`, and optional `cost` (plus common Shopify/WooCommerce header aliases).
- **Validation:** Deduplicates repeated `order_id`s, rejects negative/NaN revenue or unparseable dates with line-level counts, and never fabricates COGS when `cost` is absent.
- **Cohort Engine (`analyzeCustomerCohorts`):**
  - Groups orders per customer, determines acquisition month (`YYYY-MM`), calculates AOV, repeat purchase rate, purchase frequency, observed lifetime revenue, and observed contribution LTV (when cost is present).
  - Builds monthly cohort matrix (`M0, M1, M2, ...`) with customer retention % and cumulative revenue per acquired customer, plus an age-weighted overall retention curve.
  - Clearly separates **Observed Value (to date)** from **Projected Future LTV** (optional user-configured expansion multiplier).

### Phase 2 — Saved Reports & Client Workspaces (`src/storage.js` + `index.html`)
- **IndexedDB Store (`perfops_workspace_db`):** Object stores `profiles`, `reports`, and `meta`.
- **Non-Destructive Migration:** On startup, reads legacy `localStorage` keys (`pmt_client_profiles_v1`, `pmt_analysis_history_v1`) once and imports them into IndexedDB without deleting legacy data until verified.
- **Report Lifecycle:** Save campaign or cohort reports, reopen any saved report into the active workspace, rename, delete, and export/import full v2 JSON workspace backups (`{ schemaVersion: 2, profiles, reports }`), while remaining backward-compatible with v1 profile JSON imports.
- **Error & Quota Handling:** Catches `QuotaExceededError` and blocked IndexedDB environments, falls back gracefully to in-memory/`localStorage`, and surfaces actionable UI warnings.

---

## 3. Phase 3 — Cloud Backend Architecture *(Blueprint Only — Do Not Deploy Without Approval)*

### Recommended Stack
- **API Server:** Node.js 20+ (TypeScript + Fastify) hosted on Render / Railway / Fly.io or Vercel Serverless + Queues.
- **Database & Auth:** **PostgreSQL (via Supabase or Neon + RLS)** for relational integrity across users, workspaces, clients, and reports.
- **Authentication:** Proven auth provider (Supabase Auth / Clerk / Better Auth) with short-lived JWTs, HttpOnly `SameSite=Lax` cookies, email verification, and MFA option for agency admins.

### Core Relational Schema
- `users (id, email, name, created_at)`
- `workspaces (id, name, owner_id, created_at)`
- `workspace_members (workspace_id, user_id, role)` — roles: `owner`, `admin`, `analyst`, `viewer`
- `clients (id, workspace_id, name, currency, unit_econ_json, thresholds_json, updated_at)`
- `reports (id, workspace_id, client_id, title, report_type, period_label, payload_json, created_by, created_at, updated_at)`
- `ad_connections (id, workspace_id, client_id, provider, external_account_id, encrypted_refresh_token, token_expires_at, status, last_synced_at)`
- `sync_runs (id, connection_id, status, rows_ingested, error_message, started_at, finished_at)`

### Security, RBAC, Backups & Rate Limiting
- **Authorization:** Every endpoint verifies `session.user_id` membership in `workspace_id` AND role permission (`viewer` read-only; `analyst` create/edit reports; `admin`/`owner` manage connections & members). Never rely on client-sent `workspace_id` without server-side membership checks.
- **API Security:** Zod schema validation on all request bodies, parameterized SQL/ORM queries, strict CORS allowlist (never `*` with credentials), `Helmet` security headers (`CSP`, `HSTS`, `X-Content-Type-Options: nosniff`).
- **Rate Limiting:** Per-IP + per-user sliding window (e.g., 60 req/min general API, 5 req/min auth endpoints, strict quota on AI summary endpoints).
- **Backup Strategy:** Automated daily PostgreSQL snapshots (7–30 day retention) + Point-in-Time Recovery (PITR) + monthly restore verification drill + user-initiated JSON export preserved as portable fallback.

---

## 4. Phase 4 — Live Marketing Platform Integrations *(Blueprint Only — Do Not Implement Without Approval)*

> **Security Rule:** All OAuth client secrets, developer tokens, and refresh tokens live **exclusively on the backend**. Static GitHub Pages never holds privileged credentials.

### 1. Meta Marketing API
- **Official API:** Meta Graph / Marketing API (`v21.0+`, `/{ad_account_id}/insights`).
- **Auth & Approval Requirements:** Facebook Login OAuth 2.0 (`ads_read` scope) → exchange short-lived token for long-lived user/system token on backend. **Requires Meta App Review (`ads_read` Advanced Access) and Business Verification** before onboarding external agency clients.
- **Sync Scope:** Ad Account selection (`/me/adaccounts`), campaign/adset/ad level insights (`spend`, `impressions`, `clicks`, `actions`, `action_values`, `frequency`, `date_start`). Respect `1d_view` attribution windows (7d/28d view deprecated) and parse `action_type` explicitly for purchases vs link clicks.
- **Rate Limits:** Respect `X-Business-Use-Case-Usage` / `X-App-Usage` headers with exponential backoff and per-account sync cooldowns.

### 2. Google Ads API
- **Official API:** Google Ads API (`googleAds:searchStream` GAQL queries on `campaign`, `ad_group`, `ad_group_ad`).
- **Auth & Approval Requirements:** Google OAuth 2.0 (`https://www.googleapis.com/auth/adwords` scope) + **Google Ads Developer Token** (Test Account access initially; **Basic or Standard Access application & review required** for production client accounts) + MCC/Customer ID selection (`listAccessibleCustomers`).
- **Sync Scope:** `metrics.cost_micros` (convert `/ 1_000_000`), `metrics.impressions`, `metrics.clicks`, `metrics.conversions`, `metrics.conversions_value`, segmented by `segments.date`.

### 3. Google Analytics Data API (GA4)
- **Official API:** Google Analytics Data API v1 (`properties/{propertyId}:runReport`) + Admin API (`accountSummaries.list`) for property selection.
- **Auth & Approval Requirements:** Google OAuth 2.0 (`https://www.googleapis.com/auth/analytics.readonly` scope) + **Google OAuth App Verification** for external users.
- **Sync Scope:** Sessions, engaged sessions, key events (`conversions`), `purchaseRevenue`, grouped by `sessionSource`, `sessionMedium`, `sessionCampaignName`, and `date` to cross-check ad-platform attribution vs GA4 and store orders.

### Synchronization & Reliability Design
- **Scheduled Sync:** Backend cron/queue worker (e.g., every 6 hours + manual "Sync Now" button with 5-minute cooldown).
- **Observability:** Store `last_synced_at`, `sync_status` (`idle | syncing | ok | rate_limited | token_expired`), and surface reconnect prompts in UI if refresh tokens expire or get revoked.
