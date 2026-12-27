'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const toolkit = require('../src/metrics');

test('calculateUnitEconomics matches standard contribution and break-even ROAS math', () => {
  const res = toolkit.calculateUnitEconomics({
    aov: 1500,
    cogs: 600,
    shipping: 120,
    paymentFeePct: 2,
    rtoPct: 6.6667,
    gstPct: 0,
    targetProfit: 300,
    repeatPurchases: 1.6
  });

  assert.equal(res.contribution, 650);
  assert.equal(res.contributionMarginPct, 43.3);
  assert.equal(res.breakEvenRoas, 2.31);
  assert.equal(res.breakEvenCpa, 650);
  assert.equal(res.targetCpa, 350);
  assert.equal(res.targetRoas, 4.29);
  assert.equal(res.ltv, 1040);
  assert.equal(res.ltvToCac, 2.97);
});

test('calculateUnitEconomics handles GST-inclusive pricing and negative margin safely', () => {
  const res = toolkit.calculateUnitEconomics({
    aov: 500,
    cogs: 480,
    shipping: 90,
    paymentFeePct: 2,
    rtoPct: 10,
    gstPct: 12,
    targetProfit: 100,
    repeatPurchases: 1
  });

  assert.ok(res.contribution < 0);
  assert.equal(res.breakEvenCpa, 0);
  assert.equal(res.targetCpa, 0);
  assert.equal(res.breakEvenRoas, Infinity);
  assert.equal(res.ltvToCac, null);
});

test('planMonthlyBudget reverse-engineers spend, orders, clicks, and max CPC', () => {
  const plan = toolkit.planMonthlyBudget({
    targetRevenue: 1000000,
    targetMer: 4,
    aov: 1000,
    assumedCvrPct: 2
  });

  assert.equal(plan.marketingBudget, 250000);
  assert.equal(plan.ordersNeeded, 1000);
  assert.equal(plan.clicksNeeded, 50000);
  assert.equal(plan.maxCpc, 5);
  assert.equal(plan.impliedCpa, 250);
});

test('parseCsv handles Google Ads metadata preamble, quoted commas, and skips Total rows', () => {
  const realStyleGoogleCsv = [
    'Search campaigns report',
    '1 Dec 2026 - 7 Dec 2026',
    'Campaign,Cost (INR),Impr.,Clicks,Conversions,Conv. value',
    '"Brand, Exact",1500,2800,140,22,22000',
    'Total: Account,1500,2800,140,22,22000'
  ].join('\n');

  const analysis = toolkit.analyzeCampaigns(realStyleGoogleCsv, { targetCpa: 100 });
  assert.equal(analysis.campaigns.length, 1);
  assert.equal(analysis.campaigns[0].name, 'Brand, Exact');
  assert.equal(analysis.blended.spend, 1500);
});

test('analyzeCampaigns computes True MER and attribution gap against actual store revenue', () => {
  const csvPath = path.join(__dirname, '..', 'samples', 'meta-d2c-simulated.csv');
  const csvText = fs.readFileSync(csvPath, 'utf8');
  const analysis = toolkit.analyzeCampaigns(csvText, { targetCpa: 420, actualRevenue: 75000 });

  assert.equal(analysis.campaigns.length, 6);
  assert.equal(analysis.blended.spend, 30000);
  assert.equal(analysis.blended.conversions, 59);
  assert.equal(analysis.blended.mer, 2.5);
  assert.ok(analysis.blended.attributionGapPct > 15);
});

test('compareTwoCampaigns and comparePeriods calculate accurate deltas', () => {
  const currCsv = fs.readFileSync(path.join(__dirname, '..', 'samples', 'meta-d2c-simulated.csv'), 'utf8');
  const prevCsv = fs.readFileSync(path.join(__dirname, '..', 'samples', 'meta-d2c-prev-simulated.csv'), 'utf8');

  const curr = toolkit.analyzeCampaigns(currCsv, { targetCpa: 420 });
  const prev = toolkit.analyzeCampaigns(prevCsv, { targetCpa: 420 });

  const sideBySide = toolkit.compareTwoCampaigns(curr.campaigns[0], curr.campaigns[1]);
  assert.equal(sideBySide.length, 8);
  assert.equal(sideBySide[0].metric, 'Spend (Rs)');

  const periodCmp = toolkit.comparePeriods(curr, prev);
  assert.equal(periodCmp.matchedCampaigns.length, 5);
  assert.ok(periodCmp.blendedDeltas.spendDeltaPct > 0);
});

test('generateRecommendations produces prioritized fixes and creative angles', () => {
  const csvText = fs.readFileSync(path.join(__dirname, '..', 'samples', 'meta-d2c-simulated.csv'), 'utf8');
  const analysis = toolkit.analyzeCampaigns(csvText, { targetCpa: 420, actualRevenue: 75000 });
  const recs = toolkit.generateRecommendations(analysis);

  assert.ok(recs.some((r) => r.category === 'Creative' && r.creativeAngles.length === 3));
  assert.ok(recs.some((r) => r.category === 'Attribution Check'));
  assert.ok(recs.some((r) => r.category === 'Scale'));
});

test('analyzeCampaigns flags zero-conversion wasted spend on Google Search sample', () => {
  const csvPath = path.join(__dirname, '..', 'samples', 'google-search-simulated.csv');
  const csvText = fs.readFileSync(csvPath, 'utf8');
  const analysis = toolkit.analyzeCampaigns(csvText, { targetCpa: 350 });

  const wasted = analysis.campaigns.find((c) => c.name.includes('DIY_Terms'));
  assert.ok(wasted);
  assert.ok(wasted.flags.some((f) => f.code === 'WASTED_SPEND'));
});

test('buildUtmUrl normalizes uppercase/spaces and preserves dynamic braces', () => {
  const res = toolkit.buildUtmUrl({
    baseUrl: 'https://abhimanyu0012.github.io/motogear/?ref=bio',
    source: 'Meta Ads',
    medium: 'Paid Social',
    campaign: '{{campaign.name}}',
    content: 'Hook 01'
  });

  assert.equal(res.errors.length, 0);
  assert.ok(res.url.includes('utm_source=meta-ads'));
  assert.ok(res.url.includes('utm_medium=paid-social'));
  assert.ok(res.url.includes('utm_campaign={{campaign.name}}'));
  assert.ok(res.url.includes('ref=bio'));
});

test('buildUtmUrl rejects invalid URLs', () => {
  const res = toolkit.buildUtmUrl({ baseUrl: 'not-a-url', source: 'meta', medium: 'cpc' });
  assert.equal(res.errors.length, 1);
  assert.equal(res.url, '');
});

test('calculateUnitEconomics COD mode models courier loss and discounts placed CPA by delivered rate', () => {
  const res = toolkit.calculateUnitEconomics({
    aov: 1499,
    cogs: 520,
    shipping: 90,
    paymentFeePct: 2,
    gstPct: 12,
    rtoMode: 'cod',
    codSharePct: 60,
    codRtoPct: 15, // 60%*15% + 40%*2% default prepaid return = 9.8% -> 90.2% delivered
    rtoShipping: 135,
    targetProfit: 200
  });

  assert.equal(res.rtoMode, 'cod');
  assert.equal(res.effectiveRtoPct, 9.8);
  assert.equal(res.deliveredRatePct, 90.2);
  assert.ok(res.breakEvenCpa < res.deliveredBreakEvenCpa);
  assert.ok(res.targetCpa < res.breakEvenCpa);
});

test('planMonthlyBudget flags unprofitable MER when implied CPA exceeds Break-Even CPA', () => {
  const econ = toolkit.calculateUnitEconomics({ aov: 1000, cogs: 600, shipping: 100, paymentFeePct: 2, rtoPct: 8, targetProfit: 100 });
  const badPlan = toolkit.planMonthlyBudget({
    targetRevenue: 100000,
    targetMer: 2.0, // implied CPA Rs 500 > breakEvenCpa Rs 200
    aov: 1000,
    assumedCvrPct: 2,
    unitEconomics: econ
  });

  assert.equal(badPlan.isProfitable, false);
  assert.ok(badPlan.profitabilityNote.includes('Loss warning'));
  assert.ok(badPlan.projectedNetProfit < 0);
});

test('parseCsv auto-detects TSV and semicolon delimiters', () => {
  const tsv = 'Campaign\tSpend\tClicks\tConversions\nSearch_A\t2000\t100\t5\n';
  const semi = 'Campaign;Spend;Clicks;Conversions\nMeta_B;3000;150;6\n';
  assert.equal(toolkit.analyzeCampaigns(tsv).blended.spend, 2000);
  assert.equal(toolkit.analyzeCampaigns(semi).blended.spend, 3000);
});

test('comparePeriods matches renamed campaigns by Campaign ID and lists new/paused campaigns', () => {
  const prev = toolkit.analyzeCampaigns('Campaign ID,Campaign,Spend,Clicks,Conversions\n101,Old_Name,4000,200,10\n102,Paused_Camp,2000,100,2\n');
  const curr = toolkit.analyzeCampaigns('Campaign ID,Campaign,Spend,Clicks,Conversions\n101,Renamed_Winner,5000,250,15\n103,Brand_New,1000,50,3\n');

  const cmp = toolkit.comparePeriods(curr, prev);
  assert.equal(cmp.matchedCampaigns.length, 1);
  assert.equal(cmp.matchedCampaigns[0].matchedBy, 'id');
  assert.equal(cmp.matchedCampaigns[0].previousName, 'Old_Name');
  assert.deepEqual(cmp.newCampaigns, ['Brand_New']);
  assert.deepEqual(cmp.pausedOrRemoved, ['Paused_Camp']);
});

test('analyzeCampaigns respects custom configurable diagnostic thresholds', () => {
  const csv = 'Campaign,Spend,Impressions,Clicks,Conversions\nHigh_Ticket_B2B,5000,10000,50,1\n';
  // Default minCtrPct is 0.8 -> 0.5% triggers HOOK_LEAK
  const strict = toolkit.analyzeCampaigns(csv);
  assert.ok(strict.campaigns[0].flags.some((f) => f.code === 'HOOK_LEAK'));

  // Custom threshold minCtrPct: 0.4 -> 0.5% does not trigger HOOK_LEAK
  const relaxed = toolkit.analyzeCampaigns(csv, { thresholds: { minCtrPct: 0.4 } });
  assert.ok(!relaxed.campaigns[0].flags.some((f) => f.code === 'HOOK_LEAK'));
});

test('Phase 1: zero Landing Page Views computes 0% lpvRate and triggers LPV_DROP', () => {
  const csv = 'Campaign,Spend,Impressions,Link clicks,Landing page views,Purchases\nBroken_LP,1500,10000,50,0,0\n';
  const res = toolkit.analyzeCampaigns(csv);
  assert.equal(res.campaigns[0].lpvRate, 0);
  assert.ok(res.campaigns[0].flags.some((f) => f.code === 'LPV_DROP'));
});

test('Phase 1: prevents generic non-conversion Results from counting as purchases', () => {
  const csv = [
    'Campaign,Spend,Impressions,Link clicks,Results,Result indicator',
    'Traffic_Clicks,1000,10000,150,150,link_click',
    'Sales_Orders,2000,10000,120,8,omni_purchase'
  ].join('\n');

  const res = toolkit.analyzeCampaigns(csv);
  assert.equal(res.campaigns[0].conversions, 0);
  assert.equal(res.campaigns[0].conversionType, 'non-conversion-result');
  assert.equal(res.campaigns[1].conversions, 8);
  assert.ok(res.validation.warnings.some((w) => w.includes('non-conversion Results')));
});

test('Phase 1: aggregates duplicate campaign rows cleanly with weighted frequency', () => {
  const csv = [
    'Campaign,Spend,Impressions,Link clicks,Purchases,Purchase conversion value,Frequency',
    'TOF_Hero,1000,10000,100,2,3000,1.5',
    'TOF_Hero,2000,20000,200,4,6000,2.1'
  ].join('\n');

  const res = toolkit.analyzeCampaigns(csv);
  assert.equal(res.campaigns.length, 1);
  assert.equal(res.campaigns[0].spend, 3000);
  assert.equal(res.campaigns[0].conversions, 6);
  assert.equal(res.campaigns[0].cpa, 500);
  assert.equal(res.campaigns[0].frequency, 1.9);
  assert.equal(res.validation.duplicateRowsMerged, 1);
});

test('Phase 1: distinguishes single-channel aMER vs Total Blended MER with otherMarketingSpend', () => {
  const csv = 'Campaign,Channel,Spend,Impressions,Clicks,Purchases\nC1,Meta Ads,10000,50000,500,20\n';
  const single = toolkit.analyzeCampaigns(csv, { actualRevenue: 40000 });
  assert.equal(single.blended.mer, 4);
  assert.equal(single.blended.merLabel, 'Store Revenue / Uploaded Spend (aMER)');

  const blended = toolkit.analyzeCampaigns(csv, { actualRevenue: 40000, otherMarketingSpend: 10000 });
  assert.equal(blended.blended.totalMarketingSpend, 20000);
  assert.equal(blended.blended.mer, 2);
  assert.equal(blended.blended.merLabel, 'Total Blended MER');
});

test('Phase 1: generates HIGH_CPA recommendations and sorts strictly P0 -> P1 -> P2', () => {
  const csv = [
    'Campaign,Spend,Impressions,Clicks,Conversions',
    'Winner_First_In_Csv,1000,10000,200,10',
    'High_CPA_Bleeder,6000,10000,150,4',
    'Wasted_Zero_Conv,3000,10000,40,0'
  ].join('\n');

  const res = toolkit.analyzeCampaigns(csv, { targetCpa: 400 });
  const recs = toolkit.generateRecommendations(res);

  assert.ok(recs.some((r) => r.category === 'CPA Control'));
  assert.equal(recs[0].priority, 'P0');
  assert.equal(recs[recs.length - 1].priority, 'P2');
});

test('Phase 2: GST Input Tax Credit (ITC) and COD fee adjust contribution accurately', () => {
  const noItc = toolkit.calculateUnitEconomics({
    aov: 1499, cogs: 520, shipping: 90, packagingCost: 20, codFee: 25,
    paymentFeePct: 2, gstPct: 12, cogsGstPct: 12, itcEnabled: false,
    rtoMode: 'cod', codSharePct: 60, codRtoPct: 15, prepaidReturnPct: 2, rtoShipping: 135
  });
  const withItc = toolkit.calculateUnitEconomics({
    aov: 1499, cogs: 520, shipping: 90, packagingCost: 20, codFee: 25,
    paymentFeePct: 2, gstPct: 12, cogsGstPct: 12, itcEnabled: true,
    rtoMode: 'cod', codSharePct: 60, codRtoPct: 15, prepaidReturnPct: 2, rtoShipping: 135
  });

  assert.ok(withItc.itcCredit > 0);
  assert.ok(withItc.contribution > noItc.contribution);
  assert.equal(withItc.effectiveCodFee, 15);
});

test('Phase 2: validates negative and out-of-range inputs and computes Target-CPA budget ceiling', () => {
  const bad = toolkit.calculateUnitEconomics({ aov: -100, paymentFeePct: 40, gstPct: 60 });
  assert.equal(bad.validation.valid, false);
  assert.ok(bad.validation.errors.length >= 1);
  assert.ok(bad.validation.warnings.length >= 2);

  const econ = toolkit.calculateUnitEconomics({ aov: 1500, cogs: 500, shipping: 100, paymentFeePct: 2, rtoPct: 8, targetProfit: 200 });
  const plan = toolkit.planMonthlyBudget({ targetRevenue: 150000, targetMer: 4, aov: 1500, assumedCvrPct: 2, unitEconomics: econ });
  assert.ok(plan.targetCpaMaxBudget > 0);
  assert.ok(plan.requiredMerForTargetCpa > 0);
});

test('Phase 3: parseCsvWithMeta rejects empty and single-row malformed CSVs', () => {
  const empty = toolkit.parseCsvWithMeta('   ');
  assert.ok(empty.errors.length > 0);

  const headerOnly = toolkit.parseCsvWithMeta('Campaign,Spend,Clicks');
  assert.ok(headerOnly.errors.length > 0);
});

test('Phase 4: analyzeMultipleSources combines Meta and Google CSVs into blended metrics', () => {
  const metaCsv = fs.readFileSync(path.join(__dirname, '..', 'samples', 'meta-d2c-simulated.csv'), 'utf8');
  const googleCsv = fs.readFileSync(path.join(__dirname, '..', 'samples', 'google-search-simulated.csv'), 'utf8');

  const multi = toolkit.analyzeMultipleSources([
    { label: 'Meta Ads', csvText: metaCsv },
    { label: 'Google Ads', csvText: googleCsv }
  ], { targetCpa: 400, actualRevenue: 120000 });

  assert.equal(multi.blended.spend, 50000);
  assert.equal(multi.blended.merLabel, 'Total Blended MER');
  assert.equal(multi.blended.mer, 2.4);
});

test('Phase 3 CLI: respects zero-value flags (--rto 0 --profit 0) and validates missing files cleanly', () => {
  const cliPath = path.join(__dirname, '..', 'bin', 'cli.js');
  const out = execFileSync(process.execPath, [
    cliPath, 'econ', '--aov', '1000', '--cogs', '500', '--shipping', '0', '--payment-fee', '0', '--rto', '0', '--profit', '0'
  ], { encoding: 'utf8' });

  const parsed = JSON.parse(out);
  assert.equal(parsed.rtoAllowance, 0);
  assert.equal(parsed.paymentFee, 0);
  assert.equal(parsed.contribution, 500);
  assert.equal(parsed.targetCpa, 500);

  assert.throws(() => {
    execFileSync(process.execPath, [cliPath, 'compare', 'does-not-exist.csv', 'samples/meta-d2c-simulated.csv'], {
      cwd: path.join(__dirname, '..'),
      stdio: 'pipe'
    });
  });
});

test('SaaS helpers: formatInr formats Indian commas and createHistorySnapshot stores clean snapshot metadata', () => {
  assert.equal(toolkit.formatInr(149900), '₹1,49,900');
  assert.equal(toolkit.formatInr(-250.5), '-₹250.50');

  const csvText = fs.readFileSync(path.join(__dirname, '..', 'samples', 'meta-d2c-simulated.csv'), 'utf8');
  const analysis = toolkit.analyzeCampaigns(csvText, { targetCpa: 420, actualRevenue: 75000 });
  const snap = toolkit.createHistorySnapshot(analysis, { brand: 'MotoGear', period: '7d', isDemo: true }, [
    { id: 's1', label: 'Meta Ads', csvText: csvText }
  ]);

  assert.equal(snap.brand, 'MotoGear');
  assert.equal(snap.spend, 30000);
  assert.equal(snap.isDemo, true);
  assert.equal(snap.sources.length, 1);
});

test('PDF Report Model: uses existing analysis verbatim and preserves MER, warnings, and metadata', () => {
  const csvText = fs.readFileSync(path.join(__dirname, '..', 'samples', 'meta-d2c-simulated.csv'), 'utf8');
  const analysis = toolkit.analyzeCampaigns(csvText, { targetCpa: 420, actualRevenue: 75000, otherMarketingSpend: 5000 });
  const model = toolkit.buildPdfReportModel(analysis, {
    brand: 'MotoGear India',
    reportingPeriod: 'Dec 20 - Dec 27, 2026',
    generatedAt: '2026-12-27T19:30:00.000Z',
    sources: ['Meta Ads'],
    isDemo: true
  });

  assert.equal(model.brand, 'MotoGear India');
  assert.equal(model.reportingPeriod, 'Dec 20 - Dec 27, 2026');
  assert.equal(model.generatedAt, '2026-12-27T19:30:00.000Z');
  assert.equal(model.isDemo, true);
  assert.equal(model.campaigns.length, 6);
  assert.equal(model.kpis.find((k) => k.key === 'spend').value, '₹30,000');
  assert.equal(model.kpis.find((k) => k.key === 'revenue').value, '₹75,000');
  assert.equal(model.kpis.find((k) => k.key === 'mer').value, '2.14x');
  assert.equal(model.recommendations[0].priority, 'P0');
});

test('PDF Report Model: shows N/A instead of fabricating zero revenue/ROAS/MER for lead-gen CSVs', () => {
  const googleCsv = fs.readFileSync(path.join(__dirname, '..', 'samples', 'google-search-simulated.csv'), 'utf8');
  const analysis = toolkit.analyzeCampaigns(googleCsv, { targetCpa: 350 });
  const model = toolkit.buildPdfReportModel(analysis, { brand: 'Local Repair' });

  assert.equal(model.kpis.find((k) => k.key === 'revenue').value, 'N/A (Not tracked)');
  assert.equal(model.kpis.find((k) => k.key === 'roas').value, 'N/A');
  assert.equal(model.kpis.find((k) => k.key === 'mer'), undefined);
  assert.equal(toolkit.buildPdfReportModel(null), null);
});
