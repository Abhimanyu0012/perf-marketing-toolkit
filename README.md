# Performance Marketing Toolkit

A zero-dependency Indian D2C unit economics calculator, multi-platform Meta/Google Ads CSV diagnostic workbench, campaign & period comparator, PDF report generator, and GA4-clean UTM builder.

Live web app (GitHub Pages): `https://abhimanyu0012.github.io/perf-marketing-toolkit/`

## Capabilities & Limitations

| Area | Implemented (Client-Side & CLI) | Remaining Limitations |
|---|---|---|
| **Ad Account Data** | Upload single or multiple Meta Ads / Google Ads CSV or TSV exports (`parseCsvWithMeta` handles metadata preambles, `;`/`\t`/`,` delimiters, skips `Total:` rows, aggregates duplicate rows, and respects `Result indicator`) | No live Meta/Google/GA4 OAuth API sync (intentionally excluded for static GitHub Pages security) |
| **Store Orders & MER** | Enter actual Shopify/Razorpay store revenue + other marketing spend to compute **aMER** (single channel) or **Total Blended MER** (multi-channel / total spend) | Manual store revenue input rather than live webhook sync |
| **Unit Economics** | COD + Prepaid return modeling (`codSharePct`, `codRtoPct`, `prepaidReturnPct`, `codFee`, `packagingCost`, `rtoShipping`), Output GST + optional Input Tax Credit (`itcEnabled`), Target-CPA budget ceiling, and Multi-SKU comparison | LTV uses contribution × repeat orders rather than cohort-level retention tables |
| **Diagnostics & AI** | All 10 thresholds configurable; `HIGH_CPA` & `LPV_DROP` (`0%` LPV supported); recommendations sorted `P0 → P1 → P2` by spend; optional in-memory BYOK Groq summary with timeout & error handling | Groq BYOK requires user's own API key in browser memory |
| **Comparisons & PDF** | Side-by-side campaign comparator (diff + % diff), Period-over-Period matching by `Campaign ID` then name (`newCampaigns` / `pausedOrRemoved`), and clean `@media print` PDF export | Date-period comparison requires uploading/loading Current + Previous CSVs |
| **Agency Workspaces** | Browser `localStorage` client presets (save, update, delete custom, JSON export/import) | Local to browser unless exported as JSON |

> **Honest Scope:** The sample CSVs in `samples/` and the MotoGear media plan in `docs/` are **simulated practice data**. Real uploaded CSVs are processed 100% locally in your browser or Node CLI.

## Project Structure

- `index.html` — 5-tab dark-mode web workbench (Unit Economics, Multi-CSV & Charts, Comparisons, Intelligence, UTM & QA).
- `src/metrics.js` — Shared zero-dependency UMD engine used by both the browser app and Node CLI.
- `bin/cli.js` — Node.js CLI (`analyze`, `compare`, `econ`, `utm`) with safe file validation and zero-value flag support.
- `samples/` — Simulated Meta D2C (`meta-d2c-simulated.csv`, `meta-d2c-prev-simulated.csv`) and Google Search (`google-search-simulated.csv`) exports.
- `docs/CASE_STUDY_MOTOGEAR_SIMULATED.md` — Simulated ₹30,000/mo pre-spend media plan for MotoGear.
- `test/metrics.test.js` — Automated `node --test` suite.

## Quick start (Node.js 18+)

```bash
# Run full automated test suite
npm test

# Analyze single or multiple CSV exports with actual store revenue & other spend
node bin/cli.js analyze samples/meta-d2c-simulated.csv samples/google-search-simulated.csv --target-cpa 400 --actual-revenue 120000 --other-spend 5000 --brand "Multi-Channel (Simulated)"

# Compare current period CSV vs previous period CSV
node bin/cli.js compare samples/meta-d2c-simulated.csv samples/meta-d2c-prev-simulated.csv --target-cpa 420

# Calculate COD + ITC unit economics (supports zero values like --rto 0 --profit 0)
node bin/cli.js econ --aov 1499 --cogs 520 --shipping 90 --packaging 20 --cod-fee 25 --payment-fee 2 --gst 12 --cogs-gst 12 --rto-mode cod --itc --profit 200 --repeat 1.5

# Build and validate a UTM URL
node bin/cli.js utm --url https://abhimanyu0012.github.io/ --source meta --medium paid-social --campaign tof_launch
```
