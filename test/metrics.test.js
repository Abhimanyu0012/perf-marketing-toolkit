'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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
