# Performance Marketing Toolkit (PerfOps v2.2)

A client-side analytics workbench and Node.js CLI for Indian D2C unit economics, Meta & Google Ads CSV diagnostics, MER tracking, campaign comparisons, customer LTV & monthly cohort analysis, and GA4-clean UTM governance.

- **Live Web App (GitHub Pages):** https://abhimanyu0012.github.io/perf-marketing-toolkit/
- **GitHub Repository:** https://github.com/Abhimanyu0012/perf-marketing-toolkit
- **Author Portfolio:** https://abhimanyu0012.github.io/abhimanyu-portfolio/

## Overview

Most fresher marketing portfolios stop at certificates or static slides. PerfOps is a working, zero-dependency browser dashboard and CLI built around the daily checks a junior media buyer runs before and during campaigns:

- **Honest Empty-State Overview:** Starts clean with zero placeholder numbers until you upload your real Meta/Google CSVs or click **Load Demo Dataset** (explicitly tagged as simulated data).
- **Warm Ivory + Forest Green SaaS UI (with Dark Mode):** Themeable Light/Dark interface with responsive desktop sidebar and mobile drawer.
- **Private Local Persistence (`IndexedDB` + Fallback):** Uploaded CSVs, store revenue figures, client profiles, and saved analysis/cohort reports stay in your browser (`IndexedDB` via `src/storage.js`, with automatic one-time migration from legacy `localStorage`). *(Only the optional Groq AI summary button sends anonymized summary text when you supply your own key.)*

## Features

1. **Performance Overview & Saved Reports Library** — Blended KPIs, 4 coordinated SVG charts with legends and hover tooltips, `IndexedDB`-backed Saved Reports across all 4 analysis types (Campaign, Unit Economics, Cohort LTV, Marketing Intelligence) with search + client/type/date filtering, reopen, rename, confirmation-guarded delete, non-overwrite prompts, and empty states.
2. **Unit Economics & Budget Planner** — INR contribution margin with Indian COD/prepaid return modelling, reverse courier costs, Output GST + optional Input Tax Credit (`ITC`), multi-SKU profitability comparison, and a budget planner tied directly to Target CPA.
3. **Multi-Platform Ad CSV Diagnostics & MER** — Drag-and-drop single or multiple Meta/Google CSV/TSV files, handles Google report preambles and `Total:` rows, aggregates duplicate campaign rows, prevents non-conversion `Results` from inflating purchases, and distinguishes single-channel `aMER` from `Total Blended MER`.
4. **Campaign & Date Comparison** — Side-by-side campaign comparator (absolute + `%` diff) and week-over-week Period Comparison matched by `Campaign ID` then name (`newCampaigns` & `pausedOrRemoved` tracked).
5. **Marketing Intelligence & Export** — `P0 → P2` prioritized fixes explaining *why* each flag triggered, creative concept angles, copy/download `.md` weekly reports, `@media print` PDF export, and optional BYOK Groq summary.
6. **UTM Builder & Tracking QA** — Lowercase GA4-clean URL generator with Meta (`{{campaign.name}}`) and Google (`{keyword}`) dynamic templates plus a 6-point pre-launch QA checklist.
7. **Customer LTV & Monthly Cohort Analytics** — Import customer order CSVs (`order_id`, `customer_id`, `order_date`, `revenue`, optional `cost`), validate missing/negative rows and deduplicate `order_id`s, compute AOV, Repeat Purchase Rate, Purchase Frequency, Observed Lifetime Revenue vs. Contribution LTV (when `cost` exists) and Projected LTV (`1.0x–3.0x` sensitivity), render retention & cumulative LTV SVG curves + monthly acquisition cohort heatmap, and download a sample CSV template (`samples/customer-orders-simulated.csv`).
8. **Agency Client Workspaces & Workspace Backup** — Create, rename (migrating linked client reports automatically), and delete custom client profiles with confirmation dialogs, plus full workspace JSON export/import (`Merge Safely` or `Replace Workspace`; accepts `v1` profile backups and `v2` profiles + reports backups).

## Backup & Restore Instructions

- **Export Workspace Backup:** Open the **Saved Reports & Backup** panel inside **Overview** or **About & Help** and click **Export Full Backup (.json)**. This downloads a `schemaVersion: 2` JSON file containing all client profiles and saved campaign/cohort reports.
- **Restore Workspace Backup:** Click **Import Backup JSON**, choose **Merge** (keeps existing profiles/reports and updates matching keys) or **Replace**, and select your `.json` backup file. Legacy v1 client-profile JSON exports are also accepted.
- **Architecture & Phase 3/4 Roadmap:** See [docs/ARCHITECTURE_AND_ROADMAP.md](docs/ARCHITECTURE_AND_ROADMAP.md) for the cloud backend architecture (Node.js + PostgreSQL/Supabase + RBAC) and live API integration plan (Meta Marketing API, Google Ads API, Google Analytics Data API).

## Technology Stack

- **Frontend:** Vanilla HTML5, CSS3 (Warm Ivory + Forest Green Light/Dark theme tokens, Plus Jakarta Sans & Instrument Serif, responsive mobile drawer, `@media print` PDF styles), Vanilla ES5/ES6 JavaScript, inline SVG charts.
- **Persistence:** Client-side `IndexedDB` (`src/storage.js`) with `localStorage` one-time migration and memory fallback.
- **Core Engine & CLI:** Zero-dependency Node.js (`>=18`) UMD module (`src/metrics.js`) + CLI (`bin/cli.js`).
- **Testing:** Built-in Node test runner (`node --test`).

## Sample Use Cases

- **Pre-launch D2C sanity check:** Test if a ₹1,499 COD-heavy product can afford a ₹420 CPA after 15% COD RTO, courier fees, and 12% GST before turning on ads.
- **Weekly client audit:** Drop your exported Meta Ads + Google Ads CSVs, enter actual Shopify/Razorpay revenue, check `aMER`/`MER` vs platform ROAS, and export a clean PDF report.
- **Search waste cleanup:** Upload a Google Search CSV/TSV to catch 0-conversion ad groups and export a prioritized `P0` action list.

## Local Setup & CLI Usage

```bash
git clone https://github.com/Abhimanyu0012/perf-marketing-toolkit.git
cd perf-marketing-toolkit

# Run all automated tests (no npm install required)
npm test

# Analyze single or multiple CSVs from terminal
node bin/cli.js analyze samples/meta-d2c-simulated.csv samples/google-search-simulated.csv --target-cpa 400 --actual-revenue 120000 --other-spend 5000

# Compare current vs previous period CSV
node bin/cli.js compare samples/meta-d2c-simulated.csv samples/meta-d2c-prev-simulated.csv --target-cpa 420

# Calculate COD + ITC unit economics
node bin/cli.js econ --aov 1499 --cogs 520 --shipping 90 --packaging 20 --cod-fee 25 --payment-fee 2 --gst 12 --cogs-gst 12 --rto-mode cod --itc --profit 200
```

> **Honest Scope:** The sample CSVs in `samples/` and MotoGear media plan in `docs/` are simulated practice data.
