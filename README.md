# Performance Marketing Toolkit (PerfOps v2.2)

A zero-dependency browser analytics workbench and Node.js CLI for Indian D2C unit economics, Meta & Google Ads CSV diagnostics, MER tracking, customer LTV & monthly cohort analysis, and GA4-clean UTM governance.

- **Live Web App (GitHub Pages):** https://abhimanyu0012.github.io/perf-marketing-toolkit/
- **GitHub Repository:** https://github.com/Abhimanyu0012/perf-marketing-toolkit
- **Author Portfolio:** https://abhimanyu0012.github.io/abhimanyu-portfolio/

---

## Problem Being Solved

Junior media buyers and D2C operators spend hours reconciling Meta Ads Manager and Google Ads CSV exports against real Shopify/Razorpay revenue, Indian COD Return-to-Origin (RTO) losses, and GST Input Tax Credit (ITC) inside fragile spreadsheets. PerfOps centralizes pre-spend unit economics, weekly multi-channel CSV auditing, and cohort LTV tracking in one private, zero-backend workspace.

## Main Features

1. **Performance Overview & Saved Reports Library** — Blended KPIs, 4 coordinated SVG charts with hover tooltips, and `IndexedDB`-backed Saved Reports (search, filter by client/type/date, reopen, rename, delete).
2. **Unit Economics & Budget Planner** — INR contribution margin with COD/prepaid return modelling, reverse courier costs, Output GST + optional Input Tax Credit (`ITC`), multi-SKU comparison, and Target-CPA budget planning.
3. **Multi-Platform Ad CSV Diagnostics & MER** — Drag-and-drop Meta/Google CSV/TSV files, handles Google report preambles and `Total:` rows, aggregates duplicate campaign rows, and separates single-channel `aMER` from `Total Blended MER`.
4. **Campaign & Date Comparison** — Side-by-side campaign comparator and week-over-week Period Comparison matched by `Campaign ID` then name.
5. **Customer LTV & Monthly Cohort Analytics** — Order CSV import (`order_id`, `customer_id`, `order_date`, `revenue`, optional `cost`), deduplication, Repeat Purchase Rate, Observed vs. Contribution LTV, and monthly cohort heatmap.
6. **Marketing Intelligence, UTM Builder & Exports** — `P0 → P2` prioritized fixes, `.md` weekly reports, `@media print` PDF export, lowercase GA4-clean UTM builder, and `schemaVersion: 2` workspace JSON backup/restore.

## Screenshot

![Performance Marketing Toolkit Dashboard](docs/screenshot.png)

## Technology Stack

- **Frontend:** Vanilla HTML5, CSS3 (Warm Ivory + Forest Green Light/Dark theme tokens, `@media print` PDF styles), Vanilla ES5/ES6 JavaScript, inline SVG charts.
- **Persistence:** Client-side `IndexedDB` (`src/storage.js`) with one-time `localStorage` migration and memory fallback.
- **Core Engine & CLI:** Zero-dependency Node.js (`>=18`) UMD module (`src/metrics.js`) + CLI (`bin/cli.js`).
- **Testing:** Built-in Node test runner (`node --test`).

## Architecture

- `src/metrics.js` — Shared UMD calculation, CSV parsing, MER, cohort LTV, and diagnostic engine used by both the browser UI and CLI.
- `src/storage.js` — `IndexedDB` client profile & report CRUD layer with JSON v1/v2 backup export/import.
- `bin/cli.js` — Terminal CLI (`analyze`, `compare`, `econ`).
- `index.html` — Single-file responsive dashboard shell and SVG visualization layer.
- `test/metrics.test.js` — 36 automated unit tests.

## Installation & Usage

```bash
git clone https://github.com/Abhimanyu0012/perf-marketing-toolkit.git
cd perf-marketing-toolkit

# Analyze Meta + Google CSVs from terminal
node bin/cli.js analyze samples/meta-d2c-simulated.csv samples/google-search-simulated.csv --target-cpa 400 --actual-revenue 120000 --other-spend 5000

# Compare current vs previous period CSV
node bin/cli.js compare samples/meta-d2c-simulated.csv samples/meta-d2c-prev-simulated.csv --target-cpa 420

# Calculate COD + ITC unit economics
node bin/cli.js econ --aov 1499 --cogs 520 --shipping 90 --packaging 20 --cod-fee 25 --payment-fee 2 --gst 12 --cogs-gst 12 --rto-mode cod --itc --profit 200
```

Or open `index.html` via any local static server (e.g., `python -m http.server 8768`) or use the live GitHub Pages app.

## Testing

```bash
npm test
```

Runs `node --test test/metrics.test.js` (36/36 tests passing across unit economics, CSV parsing, MER/aMER, cohort LTV, PDF report models, and `IndexedDB` storage).

## Calculation Methodology

- **Contribution Margin (D2C):** Deducts COGS, forward/reverse shipping, packaging, COD fee, payment gateway fee, and net GST (Output GST minus optional ITC on eligible costs) adjusted by delivery vs. RTO rate.
- **MER vs. aMER:** `aMER = Actual Store Revenue / Single-Channel Ad Spend`; `Total Blended MER = Actual Store Revenue / (Ad Spend + Other Marketing Spend)`.
- **LTV & Cohorts:** Deduplicates `order_id`s, groups customers by first-order month, and computes both Observed Revenue LTV and Contribution LTV (when `cost` is supplied).

## Data Storage & Privacy

All uploaded CSVs, client profiles, and saved reports remain strictly in your browser (`IndexedDB` / `localStorage`). No telemetry or backend server receives your ad data. *(Only the optional BYOK Groq AI summary button sends anonymized summary metrics if you explicitly enter your own API key.)*

## Current Limitations

- Sample CSVs in `samples/` and the MotoGear media plan in `docs/` are **simulated practice data**, not live client accounts.
- Does not connect directly to Meta Marketing API or Google Ads API (CSV-first workflow).

## Future Roadmap

- Optional cloud sync backend (Node.js + PostgreSQL/Supabase) as outlined in [docs/ARCHITECTURE_AND_ROADMAP.md](docs/ARCHITECTURE_AND_ROADMAP.md).
- Live Meta/Google Ads OAuth read-only connectors.
