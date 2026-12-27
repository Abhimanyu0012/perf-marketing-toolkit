# Performance Marketing Toolkit (PerfOps v2.0)

A client-side analytics workbench and Node.js CLI for Indian D2C unit economics, Meta & Google Ads CSV diagnostics, MER tracking, campaign comparisons, and GA4-clean UTM governance.

- **Live Web App (GitHub Pages):** https://abhimanyu0012.github.io/perf-marketing-toolkit/
- **GitHub Repository:** https://github.com/Abhimanyu0012/perf-marketing-toolkit
- **Author Portfolio:** https://abhimanyu0012.github.io/abhimanyu-portfolio/

## Overview

Most fresher marketing portfolios stop at certificates or static slides. PerfOps is a working, zero-dependency browser dashboard and CLI built around the daily checks a junior media buyer runs before and during campaigns:

- **Honest Empty-State Overview:** Starts clean with zero placeholder numbers until you upload your real Meta/Google CSVs or click **Load Demo Dataset** (explicitly tagged as simulated data).
- **Dark Navy Sidebar + Light Workspace (with Dark Mode toggle):** Clean Linear/Stripe-inspired interface that works on desktop, tablet, and mobile.
- **100% Local Processing:** Uploaded CSVs, store revenue figures, client workspaces, and analysis history stay in your browser (`localStorage`). No login, database, or backend server required. *(Only the optional Groq AI summary button sends anonymized summary text when you supply your own key.)*

## Features

1. **Performance Overview & Analysis History** — Blended KPIs, interactive SVG charts with legends and hover tooltips, recent analysis history (`localStorage`), and quick access to all 5 modules.
2. **Unit Economics & Budget Planner** — INR contribution margin with Indian COD/prepaid return modelling, reverse courier costs, Output GST + optional Input Tax Credit (`ITC`), multi-SKU profitability comparison, and a budget planner tied directly to Target CPA.
3. **Multi-Platform Ad CSV Diagnostics & MER** — Drag-and-drop single or multiple Meta/Google CSV/TSV files, handles Google report preambles and `Total:` rows, aggregates duplicate campaign rows, prevents non-conversion `Results` from inflating purchases, and distinguishes single-channel `aMER` from `Total Blended MER`.
4. **Campaign & Date Comparison** — Side-by-side campaign comparator (absolute + `%` diff) and week-over-week Period Comparison matched by `Campaign ID` then name (`newCampaigns` & `pausedOrRemoved` tracked).
5. **Marketing Intelligence & Export** — `P0 → P2` prioritized fixes explaining *why* each flag triggered, creative concept angles, copy/download `.md` weekly reports, `@media print` PDF export, and optional BYOK Groq summary.
6. **UTM Builder & Tracking QA** — Lowercase GA4-clean URL generator with Meta (`{{campaign.name}}`) and Google (`{keyword}`) dynamic templates plus a 6-point pre-launch QA checklist.
7. **Agency Client Workspaces** — Save, update, delete, export, and import client presets as JSON.

## Technology Stack

- **Frontend:** Vanilla HTML5, CSS3 (Light/Dark theme tokens, responsive mobile drawer, `@media print` PDF styles), Vanilla ES5/ES6 JavaScript, inline SVG charts.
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

# Run all 26 automated tests (no npm install required)
npm test

# Analyze single or multiple CSVs from terminal
node bin/cli.js analyze samples/meta-d2c-simulated.csv samples/google-search-simulated.csv --target-cpa 400 --actual-revenue 120000 --other-spend 5000

# Compare current vs previous period CSV
node bin/cli.js compare samples/meta-d2c-simulated.csv samples/meta-d2c-prev-simulated.csv --target-cpa 420

# Calculate COD + ITC unit economics
node bin/cli.js econ --aov 1499 --cogs 520 --shipping 90 --packaging 20 --cod-fee 25 --payment-fee 2 --gst 12 --cogs-gst 12 --rto-mode cod --itc --profit 200
```

> **Honest Scope:** The sample CSVs in `samples/` and MotoGear media plan in `docs/` are simulated practice data.
