# Performance Marketing Toolkit

A lightweight, zero-dependency toolkit I built to practice day-to-day junior media buyer workflows: checking Indian D2C unit economics before spending budget, auditing Meta and Google Ads CSV exports, and keeping UTM links clean for GA4.

Live web app (GitHub Pages): `https://abhimanyu0012.github.io/perf-marketing-toolkit/` *(once published)*

## Why I built this

Most fresher portfolios stop at tool certificates or static slide decks. While preparing for performance marketing roles in India, I wanted a working tool that answers three practical questions before and during a campaign:

1. **Can this product afford paid ads?** Calculates contribution margin in INR after COGS, shipping, payment gateway fees, GST, and COD/RTO returns, then outputs Break-Even ROAS and Max CPA.
2. **Where is the campaign leaking money?** Reads a Meta Ads or Google Ads CSV export, flags creative fatigue, hook leaks, landing-page drops, 48-hour learning holds, or zero-conversion search spend, and formats a weekly report in Markdown.
3. **Are the tracking links clean?** Builds lowercase, hyphenated UTM URLs with Meta (`{{campaign.name}}`) and Google (`{keyword}`) dynamic templates so GA4 does not split traffic across duplicate rows.

> **Honest Scope:** The sample CSVs in `samples/` and the MotoGear media plan in `docs/` are **simulated practice datasets**. They are meant to show campaign math, diagnostic logic, and reporting structure rather than claim live client ad spend.

## What is inside

- `index.html` — Dark-mode web app (runs 100% in the browser; no CSV data is uploaded to any server).
- `src/metrics.js` — Shared math, CSV parser, diagnostic rules, report generator, and UTM validator (runs in both Node.js and the browser).
- `bin/cli.js` — Node.js CLI for running audits from the terminal.
- `samples/` — Simulated Meta D2C (`meta-d2c-simulated.csv`) and Google Search (`google-search-simulated.csv`) exports.
- `docs/CASE_STUDY_MOTOGEAR_SIMULATED.md` — A ₹30,000/month simulated pre-spend media plan for my MotoGear storefront prototype.
- `test/metrics.test.js` — Unit tests covering all formulas, CSV edge cases, diagnostic flags, and UTM normalization.

## Quick start (Node.js 18+)

No `npm install` needed. Clone the repo and run directly:

```bash
# Run the test suite
npm test

# Analyze the simulated Meta D2C CSV
node bin/cli.js analyze samples/meta-d2c-simulated.csv --target-cpa 420 --brand "MotoGear (Simulated)"

# Analyze the simulated Google Search CSV
node bin/cli.js analyze samples/google-search-simulated.csv --target-cpa 350 --brand "Local Repair (Simulated)"

# Calculate unit economics from the terminal
node bin/cli.js econ --aov 1499 --cogs 520 --shipping 90 --payment-fee 2 --rto 8 --profit 200 --repeat 1.5

# Build and validate a UTM link
node bin/cli.js utm --url https://abhimanyu0012.github.io/ --source meta --medium paid-social --campaign tof_launch
```

## Deploying to GitHub Pages

1. Push this repository to GitHub (`Abhimanyu0012/perf-marketing-toolkit`).
2. Open **Settings → Pages → Build and deployment → Deploy from a branch (`main` / root)**.
3. The interactive web app will be live at `https://abhimanyu0012.github.io/perf-marketing-toolkit/`.
