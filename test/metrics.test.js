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
    paymentFeePct: 2,     // Rs 30
    rtoPct: 6.6667,       // ~Rs 100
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

test('parseCsv handles quoted commas and BOM cleanly', () => {
  const csv = '\uFEFF"Campaign name",Spend,Clicks,Purchases\n"TOF, Broad (India)","₹4,500",150,10\n';
  const rows = toolkit.parseCsv(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]['Campaign name'], 'TOF, Broad (India)');
  assert.equal(toolkit.toNum(rows[0].Spend), 4500);
});

test('analyzeCampaigns detects all key diagnostic rules on simulated Meta CSV', () => {
  const csvPath = path.join(__dirname, '..', 'samples', 'meta-d2c-simulated.csv');
  const csvText = fs.readFileSync(csvPath, 'utf8');
  const analysis = toolkit.analyzeCampaigns(csvText, { targetCpa: 420 });

  assert.equal(analysis.campaigns.length, 6);
  assert.equal(analysis.blended.spend, 30000);
  assert.equal(analysis.blended.conversions, 59);

  const byName = Object.fromEntries(analysis.campaigns.map((c) => [c.name, c.flags.map((f) => f.code)]));
  assert.ok(byName['MG_TOF_Broad_HelmetMount_UGC (Simulated)'].includes('WINNER_SCALE'));
  assert.ok(byName['MG_TOF_Interest_Riders_Static (Simulated)'].includes('HOOK_LEAK'));
  assert.ok(byName['MG_MOF_ProductDemo_Carousel (Simulated)'].includes('CREATIVE_FATIGUE'));
  assert.ok(byName['MG_TOF_Test_Gloves_Hook2 (Simulated)'].includes('LEARNING_HOLD'));
  assert.ok(byName['MG_LP_Test_PhoneMount_Static (Simulated)'].includes('LP_LEAK'));
  assert.ok(byName['MG_LP_Test_PhoneMount_Static (Simulated)'].includes('LPV_DROP'));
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
  assert.ok(res.warnings.length >= 2);
});

test('buildUtmUrl rejects invalid URLs', () => {
  const res = toolkit.buildUtmUrl({ baseUrl: 'not-a-url', source: 'meta', medium: 'cpc' });
  assert.equal(res.errors.length, 1);
  assert.equal(res.url, '');
});
