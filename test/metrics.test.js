'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const toolkit = require('../src/metrics');
const storage = require('../src/storage');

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

test('analyzeCustomerCohorts: parses simulated order history, computes repeat rate, contribution LTV, and monthly cohorts', () => {
  const orderCsv = fs.readFileSync(path.join(__dirname, '..', 'samples', 'customer-orders-simulated.csv'), 'utf8');
  const res = toolkit.analyzeCustomerCohorts(orderCsv, { projectedMultiplier: 1.3 });

  assert.equal(res.validation.valid, true);
  assert.equal(res.validation.duplicateCount, 0);
  assert.equal(res.validation.invalidCount, 0);
  assert.equal(res.summary.totalOrders, 30);
  assert.equal(res.summary.hasCostData, true);
  assert.ok(res.summary.uniqueCustomers >= 15);
  assert.ok(res.summary.repeatCustomers >= 1);
  assert.ok(res.summary.repeatPurchaseRatePct > 0);
  assert.ok(res.summary.purchaseFrequency > 1);
  assert.ok(res.summary.observedLifetimeRevenue > res.summary.aov);
  assert.ok(res.summary.observedContributionLtv !== null && res.summary.observedContributionLtv < res.summary.observedLifetimeRevenue);
  assert.equal(res.summary.projectedMultiplier, 1.3);
  assert.ok(res.summary.projectedRevenueLtv > res.summary.observedLifetimeRevenue);
  assert.equal(res.cohorts[0].cohortMonth, '2026-08');
  assert.equal(res.cohorts[0].months[0].offset, 0);
  assert.equal(res.cohorts[0].months[0].retentionPct, 100);
  assert.equal(res.retentionCurve[0].retentionPct, 100);
});

test('analyzeCustomerCohorts: handles missing cost column, duplicate order_ids, and invalid rows safely', () => {
  const messyCsv = [
    'order_id,customer_id,order_date,revenue',
    'O1,C1,2026-09-01,1000',
    'O1,C1,2026-09-01,1000',
    'O2,C1,2026-10-05,1500',
    'O3,C2,2026-10-10,500',
    'O4,,2026-10-12,500',
    'O5,C3,not-a-date,500',
    'O6,C4,2026-10-15,-200'
  ].join('\n');

  const res = toolkit.analyzeCustomerCohorts(messyCsv);
  assert.equal(res.validation.valid, true);
  assert.equal(res.validation.duplicateCount, 1);
  assert.equal(res.validation.invalidCount, 3);
  assert.equal(res.summary.totalOrders, 3);
  assert.equal(res.summary.uniqueCustomers, 2);
  assert.equal(res.summary.repeatCustomers, 1);
  assert.equal(res.summary.hasCostData, false);
  assert.equal(res.summary.observedContributionLtv, null);
  assert.equal(res.summary.projectedContributionLtv, null);
  assert.equal(res.summary.totalRevenue, 3000);
});

test('analyzeCustomerCohorts: rejects CSV missing required customer_id, order_date, or revenue columns', () => {
  const badCsv = 'order_id,buyer,total\nO1,Alice,1200\n';
  const res = toolkit.analyzeCustomerCohorts(badCsv);
  assert.equal(res.validation.valid, false);
  assert.ok(res.validation.errors.some((e) => e.includes('customer_id, order_date, and revenue')));
  assert.equal(res.summary, null);
});

test('PerfStorage: migrates legacy localStorage profiles and history idempotently, and supports report CRUD', async () => {
  const lsBacking = {
    pmt_client_profiles_v1: JSON.stringify({
      'Keralite Naturals': { brand: 'Keralite Naturals', aov: 1499, targetCpa: 400 }
    }),
    pmt_analysis_history_v1: JSON.stringify([
      { id: 'hist-1', brand: 'Keralite Naturals', period: 'Nov W1', spend: 10000, revenue: 35000, conversions: 25, cpa: 400, roas: 3.5, mer: 3.2 }
    ])
  };
  const mockLs = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(lsBacking, k) ? lsBacking[k] : null),
    setItem: (k, v) => { lsBacking[k] = String(v); }
  };

  const store = storage.createWorkspaceStore({ indexedDB: null, localStorage: mockLs });
  const firstRun = await store.migrateFromLocalStorage();
  assert.equal(firstRun.migrated, true);
  assert.equal(firstRun.profilesCount, 1);
  assert.equal(firstRun.reportsCount, 1);
  assert.equal(firstRun.backend, 'memory');

  const secondRun = await store.migrateFromLocalStorage();
  assert.equal(secondRun.migrated, false);

  const profiles = await store.listProfiles();
  assert.equal(profiles['Keralite Naturals'].aov, 1499);

  const saved = await store.saveReport({
    id: 'rep-custom',
    title: 'Initial Audit',
    clientName: 'Keralite Naturals',
    type: 'cohort-ltv',
    summary: { spend: 0, revenue: 24500 }
  });
  assert.equal(saved.title, 'Initial Audit');

  const renamed = await store.renameReport('rep-custom', 'Q4 Cohort Deep Dive');
  assert.equal(renamed.title, 'Q4 Cohort Deep Dive');
  const loaded = await store.getReport('rep-custom');
  assert.equal(loaded.title, 'Q4 Cohort Deep Dive');

  await store.deleteReport('rep-custom');
  assert.equal(await store.getReport('rep-custom'), null);
});

test('PerfStorage: validates and round-trips v1 and v2 workspace JSON backups', async () => {
  const v1Check = storage.validateBackupPayload(JSON.stringify({
    'MotoGear': { brand: 'MotoGear', targetCpa: 420 }
  }));
  assert.equal(v1Check.valid, true);
  assert.equal(v1Check.format, 'v1-profiles');
  assert.equal(Object.keys(v1Check.profiles).length, 1);

  const badCheck = storage.validateBackupPayload('{not valid json');
  assert.equal(badCheck.valid, false);

  const storeA = storage.createWorkspaceStore({ indexedDB: null, localStorage: null });
  await storeA.saveProfile('Brand A', { brand: 'Brand A', targetCpa: 350 });
  await storeA.saveReport({ id: 'rep-a1', title: 'Meta W1', clientName: 'Brand A', summary: { spend: 5000 } });
  const backup = await storeA.exportBackupJson();
  assert.equal(backup.schemaVersion, 2);
  assert.equal(backup.reports.length, 1);

  const storeB = storage.createWorkspaceStore({ indexedDB: null, localStorage: null });
  const restored = await storeB.importBackupJson(JSON.stringify(backup), 'replace');
  assert.equal(restored.importedProfiles, 1);
  assert.equal(restored.importedReports, 1);
  const profilesB = await storeB.listProfiles();
  const reportsB = await storeB.listReports();
  assert.equal(profilesB['Brand A'].targetCpa, 350);
  assert.equal(reportsB[0].title, 'Meta W1');
});

test('PerfStorage: surfaces a clear QuotaExceededError message when persistence runs out of space', async () => {
  const failingStore = {
    get: () => {
      const req = {};
      setImmediate(() => {
        req.result = null;
        if (typeof req.onsuccess === 'function') req.onsuccess();
      });
      return req;
    },
    put: () => {
      const req = {};
      setImmediate(() => {
        const err = new Error('Storage quota exceeded');
        err.name = 'QuotaExceededError';
        req.error = err;
        if (typeof req.onerror === 'function') req.onerror();
      });
      return req;
    },
    getAll: () => {
      const req = {};
      setImmediate(() => {
        req.result = [];
        if (typeof req.onsuccess === 'function') req.onsuccess();
      });
      return req;
    }
  };
  const fakeDb = {
    objectStoreNames: { contains: () => true },
    transaction: () => ({ objectStore: () => failingStore })
  };
  const mockIdb = {
    open: () => {
      const req = {};
      setImmediate(() => {
        if (typeof req.onsuccess === 'function') req.onsuccess({ target: { result: fakeDb } });
      });
      return req;
    }
  };

  const store = storage.createWorkspaceStore({ indexedDB: mockIdb, localStorage: null });
  await assert.rejects(
    () => store.saveReport({ id: 'rep-big', title: 'Large Snapshot' }),
    /quota exceeded/i
  );
});

test('analyzeCustomerCohorts: handles single-purchase-only, unsorted rows, exact duplicate records without order_id, empty/invalid CSVs, and template', () => {
  // Single purchase per customer + unsorted order + DD-MM-YYYY date + Customer ID alias
  const singleOnly = [
    'Customer ID,Order Date,total,COGS',
    'C2,15-10-2026,2000,800',
    'C1,05-09-2026,1000,400'
  ].join('\n');
  const singleRes = toolkit.analyzeCustomerCohorts(singleOnly, { projectedMultiplier: 1.5 });
  assert.equal(singleRes.validation.valid, true);
  assert.equal(singleRes.summary.uniqueCustomers, 2);
  assert.equal(singleRes.summary.repeatCustomers, 0);
  assert.equal(singleRes.summary.repeatPurchaseRatePct, 0);
  assert.equal(singleRes.summary.purchaseFrequency, 1);
  assert.equal(singleRes.summary.aov, 1500);
  assert.equal(singleRes.summary.observedLifetimeRevenue, 1500);
  assert.equal(singleRes.summary.observedContributionLtv, 900);
  // Strictly separate observed from projected
  assert.equal(singleRes.summary.projectedRevenueLtv, 2250);
  assert.equal(singleRes.summary.projectedContributionLtv, 1350);
  // Unsorted input still produces earliest cohort first
  assert.equal(singleRes.cohorts[0].cohortMonth, '2026-09');
  assert.equal(singleRes.cohorts[1].cohortMonth, '2026-10');

  // Duplicate full records when order_id is omitted + partial missing cost + calendar invalid date
  const dupNoId = [
    'customer_id,order_date,revenue,cost',
    'C1,2026-10-01,1000,400',
    'C1,2026-10-01,1000,400',
    'C2,2026-10-02,1500,',
    'C3,2026-02-30,900,300'
  ].join('\n');
  const dupRes = toolkit.analyzeCustomerCohorts(dupNoId);
  assert.equal(dupRes.validation.valid, true);
  assert.equal(dupRes.validation.duplicateCount, 1);
  assert.equal(dupRes.validation.invalidCount, 1);
  assert.equal(dupRes.summary.totalOrders, 2);
  assert.equal(dupRes.summary.grossMarginPct, 60);
  assert.ok(dupRes.validation.warnings.some((w) => w.includes('omitted cost')));

  // Empty, header-only, and invalid CSVs
  assert.equal(toolkit.analyzeCustomerCohorts('').validation.valid, false);
  assert.equal(toolkit.analyzeCustomerCohorts('order_id,customer_id,order_date,revenue\n').validation.valid, false);
  assert.equal(toolkit.analyzeCustomerCohorts('col1,col2\na,b\n').validation.valid, false);

  // Built-in template validates cleanly
  const tplRes = toolkit.analyzeCustomerCohorts(toolkit.CUSTOMER_CSV_TEMPLATE);
  assert.equal(tplRes.validation.valid, true);
  assert.equal(tplRes.summary.totalOrders, 5);
  assert.equal(tplRes.summary.uniqueCustomers, 3);
});

test('PerfStorage Phase 2: renameProfile migrates client reports, prevents silent overwrite, preserves legacy localStorage, and filters reports', async () => {
  const lsBacking = {
    pmt_client_profiles_v1: JSON.stringify({
      'Old Agency Client': { aov: 1200, targetCpa: 300 },
      'Locked Client': { aov: 2000, targetCpa: 500 }
    }),
    pmt_analysis_history_v1: JSON.stringify([
      { id: 'rep-1', brand: 'Old Agency Client', period: 'Dec W1', spend: 5000, revenue: 18000, conversions: 15, cpa: 333, roas: 3.6 }
    ])
  };
  const mockLs = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(lsBacking, k) ? lsBacking[k] : null),
    setItem: (k, v) => { lsBacking[k] = String(v); },
    removeItem: () => { throw new Error('Legacy localStorage keys must not be deleted'); }
  };

  const store = storage.createWorkspaceStore({ indexedDB: null, localStorage: mockLs });
  await store.migrateFromLocalStorage();

  // Verify legacy localStorage data stayed intact
  assert.ok(lsBacking.pmt_client_profiles_v1.includes('Old Agency Client'));
  assert.ok(lsBacking.pmt_analysis_history_v1.includes('rep-1'));

  // Renaming to existing client rejects without overwrite; renaming cleanly updates reports
  await assert.rejects(() => store.renameProfile('Old Agency Client', 'Locked Client'), /already exists/i);
  const renameRes = await store.renameProfile('Old Agency Client', 'Renamed Client');
  assert.equal(renameRes.reportsUpdated, 1);
  const repLoaded = await store.getReport('rep-1');
  assert.equal(repLoaded.clientName, 'Renamed Client');

  // Preventing silent overwrite on duplicate report ID
  await assert.rejects(
    () => store.saveReport({ id: 'rep-1', title: 'Overwrite Attempt', clientName: 'Renamed Client' }),
    /already exists/i
  );

  // Merge backup avoids silently overwriting modified duplicate report IDs
  const modifiedBackup = JSON.stringify({
    schemaVersion: 2,
    profiles: { 'Renamed Client': { name: 'Renamed Client', aov: 1200 } },
    reports: [{ id: 'rep-1', title: 'Backup Version', clientName: 'Renamed Client', updatedAt: '2026-12-20T00:00:00.000Z' }]
  });
  await store.importBackupJson(modifiedBackup, 'merge');
  const reportsAfterMerge = await store.listReports();
  assert.equal(reportsAfterMerge.length, 2);
  assert.ok(reportsAfterMerge.some((r) => r.title.includes('(Restored Copy)')));

  // Report search and filter helper across types, client, and date
  await store.saveReport({ id: 'rep-econ', title: 'SKUs Q4', clientName: 'Renamed Client', type: 'unit-economics' });
  await store.saveReport({ id: 'rep-intel', title: 'P0 Actions', clientName: 'Locked Client', type: 'intelligence' });
  const allR = await store.listReports();
  assert.equal(storage.filterReports(allR, { type: 'unit-economics' }).length, 1);
  assert.equal(storage.filterReports(allR, { clientName: 'Locked Client' }).length, 1);
  assert.equal(storage.filterReports(allR, { query: 'skus' }).length, 1);
  const datedReports = [
    { id: 'd-old', title: 'Old Snap', clientName: 'A', type: 'ad-analysis', updatedAt: '2026-11-01T10:00:00.000Z' },
    { id: 'd-recent', title: 'Recent Snap', clientName: 'A', type: 'unit-economics', updatedAt: '2026-12-26T10:00:00.000Z' }
  ];
  assert.equal(storage.filterReports(datedReports, { datePreset: '7d', nowMs: Date.parse('2026-12-27T12:00:00Z') }).length, 1);
  assert.equal(storage.filterReports(datedReports, { datePreset: '7d', nowMs: Date.parse('2026-12-27T12:00:00Z') })[0].id, 'd-recent');
  assert.equal(storage.filterReports(datedReports, { dateFrom: '2026-12-25', dateTo: '2026-12-28' }).length, 1);
});

test('calculateMetaLearningCapacity: daily, weekly, and monthly normalization with exact boundaries', () => {
  const daily = toolkit.calculateMetaLearningCapacity({
    budget: 2500,
    budgetPeriod: 'daily',
    expectedEventCost: 350,
    eventType: 'purchase',
    weeklyEventBenchmark: 50,
    proposedAdSets: 1
  });
  assert.equal(daily.valid, true);
  assert.equal(daily.weeklyBudget, 17500);
  assert.equal(daily.weeklyBudgetPerAdSet, 17500);
  assert.equal(daily.maxRecommendedAdSets, 1);
  assert.equal(daily.feasibility, 'healthy');
  assert.equal(daily.budgetShortfallWeekly, 0);
  assert.equal(daily.budgetShortfallDaily, 0);
  assert.equal(daily.estimatedWeeklyEventsPerAdSet, 50);

  const weekly = toolkit.calculateMetaLearningCapacity({
    budget: 35000,
    budgetPeriod: 'weekly',
    expectedEventCost: 350,
    eventType: 'lead',
    weeklyEventBenchmark: 50,
    proposedAdSets: 2
  });
  assert.equal(weekly.weeklyBudget, 35000);
  assert.equal(weekly.maxRecommendedAdSets, 2);
  assert.equal(weekly.inputs.eventLabel, 'Lead');
  assert.equal(weekly.feasibility, 'healthy');

  const monthly = toolkit.calculateMetaLearningCapacity({
    budget: 60000,
    budgetPeriod: 'monthly',
    expectedEventCost: 100,
    eventType: 'add_to_cart',
    weeklyEventBenchmark: 50,
    proposedAdSets: 2
  });
  assert.equal(monthly.weeklyBudget, 14000);
  assert.equal(monthly.weeklyBudgetPerAdSet, 5000);
  assert.equal(monthly.exactAdSetCapacity, 2.8);
  assert.equal(monthly.maxRecommendedAdSets, 2);
  assert.equal(monthly.inputs.eventLabel, 'Add to Cart');
  assert.equal(monthly.feasibility, 'healthy');
  assert.ok(monthly.validation.warnings.some((w) => w.includes('30-day')));
});

test('calculateMetaLearningCapacity: custom benchmarks, zero capacity, fragmented shortfall, and break-even advisory', () => {
  const underfunded = toolkit.calculateMetaLearningCapacity({
    budget: 1500,
    budgetPeriod: 'daily',
    expectedEventCost: 350,
    eventType: 'purchase',
    weeklyEventBenchmark: 50,
    proposedAdSets: 4,
    breakEvenCpa: 300
  });
  assert.equal(underfunded.valid, true);
  assert.equal(underfunded.weeklyBudget, 10500);
  assert.equal(underfunded.weeklyBudgetPerAdSet, 17500);
  assert.equal(underfunded.maxRecommendedAdSets, 0);
  assert.equal(underfunded.feasibility, 'underfunded');
  assert.equal(underfunded.requiredWeeklyBudgetForProposed, 70000);
  assert.equal(underfunded.budgetShortfallWeekly, 59500);
  assert.equal(underfunded.budgetShortfallDaily, 8500);
  assert.equal(underfunded.oneAdSetShortfallWeekly, 7000);
  assert.equal(underfunded.oneAdSetShortfallDaily, 1000);
  assert.equal(underfunded.oneAdSetEstimatedWeeklyEvents, 30);
  assert.equal(underfunded.estimatedWeeklyEventsPerAdSet, 7.5);
  assert.ok(underfunded.consolidationRecommendation.includes('1 ad set needs Rs 17500/week (shortfall Rs 7000/week, Rs 1000/day; ~30 est.'));
  assert.ok(underfunded.consolidationRecommendation.includes('Keeping 4 proposed ad sets needs Rs 70000/week (shortfall Rs 59500/week, Rs 8500/day; ~7.5 est.'));
  assert.ok(underfunded.validation.warnings.some((w) => w.includes('Break-Even CPA')));

  const fragmented = toolkit.calculateMetaLearningCapacity({
    budget: 40000,
    budgetPeriod: 'weekly',
    expectedEventCost: 350,
    eventType: 'purchase',
    weeklyEventBenchmark: 40,
    proposedAdSets: 4
  });
  assert.equal(fragmented.weeklyBudgetPerAdSet, 14000);
  assert.equal(fragmented.maxRecommendedAdSets, 2);
  assert.equal(fragmented.feasibility, 'fragmented');
  assert.equal(fragmented.budgetShortfallWeekly, 16000);
  assert.ok(fragmented.validation.warnings.some((w) => w.includes('custom weekly event benchmark')));
});

test('calculateMetaLearningCapacity: accepts zero budget and rejects negative/invalid inputs safely', () => {
  const zero = toolkit.calculateMetaLearningCapacity({
    budget: 0,
    budgetPeriod: 'daily',
    expectedEventCost: 350,
    eventType: 'purchase',
    weeklyEventBenchmark: 50,
    proposedAdSets: 4
  });
  assert.equal(zero.valid, true);
  assert.equal(zero.weeklyBudget, 0);
  assert.equal(zero.maxRecommendedAdSets, 0);
  assert.equal(zero.feasibility, 'underfunded');
  assert.equal(zero.estimatedWeeklyEventsPerAdSet, 0);
  assert.equal(zero.oneAdSetEstimatedWeeklyEvents, 0);
  assert.equal(zero.oneAdSetShortfallWeekly, 17500);
  assert.equal(zero.oneAdSetShortfallDaily, 2500);
  assert.equal(zero.requiredWeeklyBudgetForProposed, 70000);
  assert.equal(zero.budgetShortfallWeekly, 70000);
  assert.equal(zero.budgetShortfallDaily, 10000);
  assert.ok(zero.consolidationRecommendation.toLowerCase().includes('zero budget cannot support'));

  const bad = toolkit.calculateMetaLearningCapacity({
    budget: -100,
    budgetPeriod: 'yearly',
    expectedEventCost: -10,
    eventType: 'impression',
    weeklyEventBenchmark: 12.5,
    proposedAdSets: 0
  });
  assert.equal(bad.valid, false);
  assert.equal(bad.feasibility, 'invalid');
  assert.equal(bad.maxRecommendedAdSets, null);
  assert.ok(bad.validation.errors.some((e) => e.includes('Budget cannot be negative')));
  assert.ok(bad.validation.errors.length >= 6);

  const missing = toolkit.calculateMetaLearningCapacity({});
  assert.equal(missing.valid, false);
  assert.ok(missing.validation.errors.some((e) => e.includes('Budget is required')));
  assert.ok(missing.validation.errors.some((e) => e.includes('Expected event cost is required')));
});

test('CLI meta-capacity: valid execution and invalid input error handling', () => {
  const { spawnSync } = require('child_process');
  const path = require('path');
  const cli = path.resolve(__dirname, '..', 'bin', 'cli.js');

  const ok = spawnSync(process.execPath, [
    cli, 'meta-capacity',
    '--budget', '1500',
    '--period', 'daily',
    '--event-cost', '350',
    '--event', 'purchase',
    '--benchmark', '50',
    '--ad-sets', '4'
  ], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
  const parsed = JSON.parse(ok.stdout);
  assert.equal(parsed.weeklyBudget, 10500);
  assert.equal(parsed.maxRecommendedAdSets, 0);
  assert.equal(parsed.budgetShortfallWeekly, 59500);
  assert.equal(parsed.feasibility, 'underfunded');

  const fail = spawnSync(process.execPath, [
    cli, 'meta-capacity',
    '--budget', '-500',
    '--period', 'daily',
    '--event-cost', '0',
    '--event', 'purchase'
  ], { encoding: 'utf8' });
  assert.equal(fail.status, 1);
  assert.ok(fail.stderr.includes('Validation Error'));
});
