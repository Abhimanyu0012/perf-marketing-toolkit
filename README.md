# Performance Marketing Toolkit

A client-side Indian D2C unit economics calculator, Meta/Google Ads CSV diagnostic workbench, campaign & date-period comparator, PDF report generator, and GA4-clean UTM builder.

Live web app (GitHub Pages): `https://abhimanyu0012.github.io/perf-marketing-toolkit/`

## What works today vs. what needs a backend

| Capability | Current Status (Live & Client-Side) | Roadmap (Needs Backend Server) |
|---|---|---|
| **Ad Account Data** | Upload real Meta Ads Manager or Google Ads CSV exports (handles Google report headers and skips `Total:` rows) | Automated Meta / Google Ads / GA4 OAuth API sync |
| **Store Orders & MER** | Enter actual Shopify / Razorpay order revenue to compute **True Blended MER** and platform attribution gap % | Live Shopify / Razorpay webhook sync |
| **Charts & Diagnostics** | SVG charts for CTR, CPC, CPA (vs Target line), and ROAS + rule-based diagnostic flags | Automated scheduled Slack/email alerts |
| **Comparisons** | Side-by-side campaign comparator + Period-over-Period (Current vs Previous CSV) deltas | Multi-month warehouse history |
| **Marketing Intelligence** | Offline deterministic recommendations & creative angle briefs + optional BYOK Groq summary | Server-managed multi-client workspaces |
| **Reports & Clients** | Downloadable clean PDF report (`window.print()`), Markdown copy, and browser `localStorage` client presets | Team login & hosted PDF emails |

> **Honest Scope:** The sample CSVs in `samples/` and the MotoGear plan in `docs/` are **simulated practice data** so anyone can test the tool immediately. When you upload your own exported Meta/Google CSV and enter real store revenue, all calculations run locally in your browser with zero server uploads.

## Project Structure

- `index.html` — Dark-mode web workbench (charts, drag-and-drop CSV upload, client presets, comparisons, PDF print layout).
- `src/metrics.js` — Shared zero-dependency UMD engine running in both Node.js and the browser.
- `bin/cli.js` — Node.js CLI (`analyze`, `compare`, `econ`, `utm`).
- `samples/` — Simulated Meta D2C (`meta-d2c-simulated.csv`, `meta-d2c-prev-simulated.csv`) and Google Search (`google-search-simulated.csv`) exports.
- `docs/CASE_STUDY_MOTOGEAR_SIMULATED.md` — Simulated ₹30,000/mo pre-spend media plan for MotoGear.
- `test/metrics.test.js` — Automated `node --test` suite.

## Quick start (Node.js 18+)

```bash
# Run all tests
npm test

# Analyze a Meta/Google CSV export with optional actual store revenue for True MER
node bin/cli.js analyze samples/meta-d2c-simulated.csv --target-cpa 420 --actual-revenue 75000 --brand "MotoGear (Simulated)"

# Compare current period CSV vs previous period CSV
node bin/cli.js compare samples/meta-d2c-simulated.csv samples/meta-d2c-prev-simulated.csv --target-cpa 420

# Calculate unit economics
node bin/cli.js econ --aov 1499 --cogs 520 --shipping 90 --payment-fee 2 --rto 8 --profit 200 --repeat 1.5

# Build and validate a UTM URL
node bin/cli.js utm --url https://abhimanyu0012.github.io/ --source meta --medium paid-social --campaign tof_launch
```
