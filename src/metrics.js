(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PerfToolkit = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function toNum(val, fallback) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : (fallback || 0);
    if (val === null || val === undefined) return fallback || 0;
    const cleaned = String(val).replace(/[₹$,%\s,]/g, '').trim();
    if (!cleaned || cleaned === '--' || cleaned === '—') return fallback || 0;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : (fallback || 0);
  }

  function round(n, decimals) {
    if (!Number.isFinite(n)) return n;
    const factor = Math.pow(10, decimals !== undefined ? decimals : 2);
    return Math.round(n * factor) / factor;
  }

  /**
   * Calculate Indian D2C / e-commerce unit economics and break-even thresholds.
   */
  function calculateUnitEconomics(input) {
    const aov = Math.max(0, toNum(input.aov));
    const cogs = Math.max(0, toNum(input.cogs));
    const shipping = Math.max(0, toNum(input.shipping));
    const paymentFeePct = Math.max(0, toNum(input.paymentFeePct, 2));
    const rtoPct = Math.max(0, toNum(input.rtoPct, 8));
    const gstPct = Math.max(0, toNum(input.gstPct, 0));
    const targetProfit = Math.max(0, toNum(input.targetProfit, 0));
    const repeatPurchases = Math.max(1, toNum(input.repeatPurchases, 1));

    const netRevenue = gstPct > 0 ? aov / (1 + gstPct / 100) : aov;
    const gstAmount = aov - netRevenue;
    const paymentFee = aov * (paymentFeePct / 100);
    const rtoAllowance = aov * (rtoPct / 100);
    const variableCost = cogs + shipping + paymentFee + rtoAllowance;
    const contribution = netRevenue - variableCost;
    const contributionMarginPct = netRevenue > 0 ? (contribution / netRevenue) * 100 : 0;

    const breakEvenRoas = contribution > 0 ? aov / contribution : Infinity;
    const breakEvenCpa = contribution > 0 ? contribution : 0;
    const targetCpa = Math.max(0, contribution - targetProfit);
    const targetRoas = targetCpa > 0 ? aov / targetCpa : Infinity;
    const ltv = contribution > 0 ? contribution * repeatPurchases : 0;
    const ltvToCac = targetCpa > 0 && ltv > 0 ? ltv / targetCpa : null;

    return {
      aov: round(aov, 2),
      netRevenue: round(netRevenue, 2),
      gstAmount: round(gstAmount, 2),
      paymentFee: round(paymentFee, 2),
      rtoAllowance: round(rtoAllowance, 2),
      variableCost: round(variableCost, 2),
      contribution: round(contribution, 2),
      contributionMarginPct: round(contributionMarginPct, 1),
      breakEvenRoas: Number.isFinite(breakEvenRoas) ? round(breakEvenRoas, 2) : Infinity,
      breakEvenCpa: round(breakEvenCpa, 2),
      targetCpa: round(targetCpa, 2),
      targetRoas: Number.isFinite(targetRoas) ? round(targetRoas, 2) : Infinity,
      ltv: round(ltv, 2),
      ltvToCac: ltvToCac !== null ? round(ltvToCac, 2) : null
    };
  }

  /**
   * Reverse-engineer monthly ad budget, orders, and click volume from revenue + MER goals.
   */
  function planMonthlyBudget(input) {
    const targetRevenue = Math.max(0, toNum(input.targetRevenue));
    const targetMer = Math.max(0.1, toNum(input.targetMer, 3));
    const aov = Math.max(1, toNum(input.aov, 1000));
    const assumedCvrPct = Math.max(0.1, toNum(input.assumedCvrPct, 2));

    const marketingBudget = targetRevenue / targetMer;
    const ordersNeeded = targetRevenue > 0 ? Math.ceil(targetRevenue / aov) : 0;
    const clicksNeeded = ordersNeeded > 0 ? Math.ceil(ordersNeeded / (assumedCvrPct / 100)) : 0;
    const maxCpc = clicksNeeded > 0 ? marketingBudget / clicksNeeded : 0;
    const impliedCpa = ordersNeeded > 0 ? marketingBudget / ordersNeeded : 0;

    return {
      marketingBudget: round(marketingBudget, 0),
      ordersNeeded: ordersNeeded,
      clicksNeeded: clicksNeeded,
      maxCpc: round(maxCpc, 2),
      impliedCpa: round(impliedCpa, 2)
    };
  }

  /**
   * Parse CSV text into objects, skipping Google Ads / Meta banner lines before the header row.
   */
  function parseCsv(csvText) {
    const text = String(csvText || '').replace(/^\uFEFF/, '').trim();
    if (!text) return [];

    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field.trim());
        if (row.some(Boolean)) rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field.trim());
        if (row.some(Boolean)) rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
    }

    if (rows.length < 2) return [];

    // Locate real header row (handles Google Ads 1-2 title/date preamble lines)
    let headerIdx = 0;
    for (let r = 0; r < Math.min(rows.length - 1, 5); r++) {
      const nonEmptyCols = rows[r].filter(Boolean).length;
      if (nonEmptyCols >= 3) {
        headerIdx = r;
        break;
      }
    }

    if (rows.length - headerIdx < 2) return [];
    const headers = rows[headerIdx].map(function (h) {
      return h.trim();
    });

    const records = [];
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const values = rows[r];
      const obj = {};
      for (let c = 0; c < headers.length; c++) {
        obj[headers[c]] = values[c] !== undefined ? values[c] : '';
      }
      records.push(obj);
    }
    return records;
  }

  function pickField(row, candidates) {
    const keys = Object.keys(row);
    for (let i = 0; i < candidates.length; i++) {
      const target = candidates[i].toLowerCase();
      for (let k = 0; k < keys.length; k++) {
        if (keys[k].toLowerCase() === target) return row[keys[k]];
      }
    }
    for (let i = 0; i < candidates.length; i++) {
      const target = candidates[i].toLowerCase();
      for (let k = 0; k < keys.length; k++) {
        if (keys[k].toLowerCase().indexOf(target) !== -1) return row[keys[k]];
      }
    }
    return undefined;
  }

  function isSummaryRowName(name) {
    const n = String(name || '').trim().toLowerCase();
    return n === 'total' || n === 'account total' || n.indexOf('total:') === 0;
  }

  function normalizeRow(row, idx) {
    const name = pickField(row, ['Campaign name', 'Campaign', 'Ad name', 'Ad set name', 'campaign_name', 'name']) || ('Row ' + (idx + 1));
    const channel = pickField(row, ['Channel', 'Platform', 'Source', 'Campaign type']) || 'Ad Platform';
    const date = pickField(row, ['Reporting starts', 'Date', 'Day', 'Week', 'Month']) || '';
    const spend = Math.max(0, toNum(pickField(row, ['Amount spent (INR)', 'Amount spent', 'Spend', 'Cost (INR)', 'Cost', 'spend'])));
    const impressions = Math.max(0, toNum(pickField(row, ['Impressions', 'Impr.', 'impressions'])));
    const clicks = Math.max(0, toNum(pickField(row, ['Link clicks', 'Clicks', 'clicks'])));
    const lpv = Math.max(0, toNum(pickField(row, ['Landing page views', 'LPV', 'lpv'])));
    const conversions = Math.max(0, toNum(pickField(row, ['Purchases', 'Website purchases', 'Conversions', 'Results', 'Leads', 'conversions'])));
    let revenue = Math.max(0, toNum(pickField(row, ['Purchase conversion value', 'Purchases conversion value', 'Website purchase conversion value', 'Conversion value', 'Conv. value', 'Revenue', 'revenue'])));
    const rawRoas = Math.max(0, toNum(pickField(row, ['Purchase ROAS', 'Website purchase ROAS', 'ROAS', 'Conv. value / cost'])));
    if (revenue === 0 && rawRoas > 0 && spend > 0) {
      revenue = spend * rawRoas;
    }
    const frequency = Math.max(0, toNum(pickField(row, ['Frequency', 'Freq', 'frequency'])));
    const hoursActive = Math.max(0, toNum(pickField(row, ['Hours active', 'hours_active'])));

    const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;
    const cpc = clicks > 0 ? spend / clicks : 0;
    const cpm = impressions > 0 ? (spend / impressions) * 1000 : 0;
    const cvr = clicks > 0 ? (conversions / clicks) * 100 : 0;
    const cpa = conversions > 0 ? spend / conversions : 0;
    const roas = spend > 0 ? revenue / spend : 0;
    const lpvRate = clicks > 0 && lpv > 0 ? (lpv / clicks) * 100 : null;

    return {
      name: String(name),
      channel: String(channel),
      date: String(date),
      spend: round(spend, 2),
      impressions: Math.round(impressions),
      clicks: Math.round(clicks),
      lpv: Math.round(lpv),
      conversions: round(conversions, 2),
      revenue: round(revenue, 2),
      frequency: round(frequency, 2),
      hoursActive: round(hoursActive, 1),
      ctr: round(ctr, 2),
      cpc: round(cpc, 2),
      cpm: round(cpm, 2),
      cvr: round(cvr, 2),
      cpa: round(cpa, 2),
      roas: round(roas, 2),
      lpvRate: lpvRate !== null ? round(lpvRate, 1) : null
    };
  }

  function diagnoseCampaign(c, targetCpa) {
    const flags = [];

    if (c.hoursActive > 0 && c.hoursActive < 48) {
      flags.push({
        code: 'LEARNING_HOLD',
        severity: 'info',
        message: 'Active < 48h (' + c.hoursActive + 'h). Hold edits to avoid resetting learning.'
      });
    }

    if (c.spend > 0 && c.conversions === 0 && c.clicks >= 25) {
      flags.push({
        code: 'WASTED_SPEND',
        severity: 'high',
        message: '0 conversions across ' + c.clicks + ' clicks (Rs ' + c.spend + ' spent). Audit search terms/targeting or pause.'
      });
    }

    if (c.frequency >= 3.0 && c.ctr < 1.0 && c.impressions >= 1000) {
      flags.push({
        code: 'CREATIVE_FATIGUE',
        severity: 'high',
        message: 'Frequency ' + c.frequency + ' with CTR ' + c.ctr + '%. Rotate fresh creative hooks.'
      });
    } else if (c.impressions >= 1000 && c.ctr < 0.8) {
      flags.push({
        code: 'HOOK_LEAK',
        severity: 'medium',
        message: 'CTR ' + c.ctr + '% (' + c.clicks + '/' + c.impressions + '). Opening hook or offer visual needs testing.'
      });
    }

    if (c.lpvRate !== null && c.lpvRate < 65 && c.clicks >= 25) {
      flags.push({
        code: 'LPV_DROP',
        severity: 'medium',
        message: 'LPV rate ' + c.lpvRate + '% (' + c.lpv + '/' + c.clicks + ' clicks). Check page speed on 4G and pixel load.'
      });
    }

    if (c.ctr >= 1.2 && c.clicks >= 30 && c.cvr < 1.0) {
      flags.push({
        code: 'LP_LEAK',
        severity: 'medium',
        message: 'Healthy CTR (' + c.ctr + '%) but CVR is ' + c.cvr + '% (' + c.conversions + '/' + c.clicks + '). Check landing page trust, price, and UPI/COD flow.'
      });
    }

    if (targetCpa > 0 && c.conversions >= 5 && c.cpa > 0 && c.cpa <= targetCpa) {
      flags.push({
        code: 'WINNER_SCALE',
        severity: 'win',
        message: 'CPA Rs ' + c.cpa + ' is within target (Rs ' + targetCpa + ') on ' + c.conversions + ' conversions. Eligible for 15-20% budget step-up.'
      });
    } else if (targetCpa > 0 && c.conversions > 0 && c.cpa > targetCpa * 1.35) {
      flags.push({
        code: 'HIGH_CPA',
        severity: 'high',
        message: 'CPA Rs ' + c.cpa + ' is >35% above target (Rs ' + targetCpa + '). Trim weak placements/ad sets.'
      });
    }

    if (flags.length === 0) {
      flags.push({
        code: 'MONITOR',
        severity: 'neutral',
        message: 'Insufficient variance or sample size to call yet. Continue monitoring.'
      });
    }

    return flags;
  }

  /**
   * Analyze parsed campaign rows or raw CSV text, optionally comparing against actual store revenue for MER.
   */
  function analyzeCampaigns(input, options) {
    const opts = options || {};
    const targetCpa = Math.max(0, toNum(opts.targetCpa, 0));
    const actualRevenue = Math.max(0, toNum(opts.actualRevenue, 0));
    const rawRows = typeof input === 'string' ? parseCsv(input) : (Array.isArray(input) ? input : []);

    const campaigns = rawRows
      .map(normalizeRow)
      .filter(function (c) {
        return !isSummaryRowName(c.name) && (c.spend > 0 || c.impressions > 0 || c.clicks > 0);
      })
      .map(function (c) {
        return Object.assign({}, c, { flags: diagnoseCampaign(c, targetCpa) });
      });

    const totals = campaigns.reduce(
      function (acc, c) {
        acc.spend += c.spend;
        acc.impressions += c.impressions;
        acc.clicks += c.clicks;
        acc.lpv += c.lpv;
        acc.conversions += c.conversions;
        acc.revenue += c.revenue;
        return acc;
      },
      { spend: 0, impressions: 0, clicks: 0, lpv: 0, conversions: 0, revenue: 0 }
    );

    const mer = actualRevenue > 0 && totals.spend > 0 ? round(actualRevenue / totals.spend, 2) : null;
    const attributionGapPct = actualRevenue > 0 && totals.revenue > 0
      ? round(((totals.revenue - actualRevenue) / actualRevenue) * 100, 1)
      : null;

    const blended = {
      spend: round(totals.spend, 2),
      impressions: totals.impressions,
      clicks: totals.clicks,
      lpv: totals.lpv,
      conversions: round(totals.conversions, 2),
      revenue: round(totals.revenue, 2),
      actualRevenue: round(actualRevenue, 2),
      mer: mer,
      attributionGapPct: attributionGapPct,
      ctr: totals.impressions > 0 ? round((totals.clicks / totals.impressions) * 100, 2) : 0,
      cpc: totals.clicks > 0 ? round(totals.spend / totals.clicks, 2) : 0,
      cpm: totals.impressions > 0 ? round((totals.spend / totals.impressions) * 1000, 2) : 0,
      cvr: totals.clicks > 0 ? round((totals.conversions / totals.clicks) * 100, 2) : 0,
      cpa: totals.conversions > 0 ? round(totals.spend / totals.conversions, 2) : 0,
      roas: totals.spend > 0 ? round(totals.revenue / totals.spend, 2) : 0
    };

    return {
      targetCpa: targetCpa,
      campaigns: campaigns,
      blended: blended
    };
  }

  /**
   * Compare two campaigns side by side.
   */
  function compareTwoCampaigns(a, b) {
    if (!a || !b) return [];
    const specs = [
      { key: 'spend', label: 'Spend (Rs)', higherIsBetter: null },
      { key: 'ctr', label: 'CTR (%)', higherIsBetter: true },
      { key: 'cpc', label: 'CPC (Rs)', higherIsBetter: false },
      { key: 'cpm', label: 'CPM (Rs)', higherIsBetter: false },
      { key: 'conversions', label: 'Conversions', higherIsBetter: true },
      { key: 'cvr', label: 'CVR (%)', higherIsBetter: true },
      { key: 'cpa', label: 'CPA (Rs)', higherIsBetter: false },
      { key: 'roas', label: 'ROAS (x)', higherIsBetter: true }
    ];

    return specs.map(function (spec) {
      const valA = toNum(a[spec.key]);
      const valB = toNum(b[spec.key]);
      const diff = round(valA - valB, 2);
      let leader = 'Tie';
      if (spec.higherIsBetter !== null && valA !== valB) {
        if (spec.key === 'cpa' && (valA === 0 || valB === 0)) {
          leader = valA > 0 ? a.name : b.name;
        } else if (spec.higherIsBetter) {
          leader = valA > valB ? a.name : b.name;
        } else {
          leader = valA < valB ? a.name : b.name;
        }
      }
      return {
        metric: spec.label,
        a: valA,
        b: valB,
        diff: diff,
        leader: leader
      };
    });
  }

  function pctChange(curr, prev) {
    if (!prev || prev === 0) return null;
    return round(((curr - prev) / prev) * 100, 1);
  }

  /**
   * Compare Current period analysis against Previous period analysis.
   */
  function comparePeriods(currentAnalysis, previousAnalysis) {
    const curr = currentAnalysis.blended;
    const prev = previousAnalysis.blended;

    const blendedDeltas = {
      spendDeltaPct: pctChange(curr.spend, prev.spend),
      conversionsDeltaPct: pctChange(curr.conversions, prev.conversions),
      cpaDeltaPct: pctChange(curr.cpa, prev.cpa),
      roasDeltaPct: pctChange(curr.roas, prev.roas),
      ctrDeltaPct: pctChange(curr.ctr, prev.ctr),
      cpcDeltaPct: pctChange(curr.cpc, prev.cpc)
    };

    const prevMap = {};
    previousAnalysis.campaigns.forEach(function (c) {
      prevMap[c.name] = c;
    });

    const matched = [];
    currentAnalysis.campaigns.forEach(function (c) {
      const p = prevMap[c.name];
      if (!p) return;
      matched.push({
        name: c.name,
        spendNow: c.spend,
        spendPrev: p.spend,
        cpaNow: c.cpa,
        cpaPrev: p.cpa,
        cpaDeltaPct: pctChange(c.cpa, p.cpa),
        roasNow: c.roas,
        roasPrev: p.roas,
        ctrDeltaPct: pctChange(c.ctr, p.ctr)
      });
    });

    return {
      blendedDeltas: blendedDeltas,
      matchedCampaigns: matched
    };
  }

  /**
   * Deterministic marketing intelligence & creative improvement recommendations
   * grounded in Meta Ads, Google Ads, and CRO playbooks.
   */
  function generateRecommendations(analysis) {
    const recs = [];
    const campaigns = analysis.campaigns || [];
    const b = analysis.blended;

    campaigns.forEach(function (c) {
      const codes = c.flags.map(function (f) { return f.code; });
      const isGoogle = c.channel.toLowerCase().indexOf('google') !== -1 || c.name.toLowerCase().indexOf('search') !== -1;

      if (codes.indexOf('WASTED_SPEND') !== -1) {
        recs.push({
          priority: 'P0',
          category: 'Spend Leak',
          campaign: c.name,
          issue: 'Rs ' + c.spend + ' spent across ' + c.clicks + ' clicks with 0 conversions.',
          action: isGoogle
            ? 'Open the Search Terms report, add non-buyer queries (DIY/free/jobs) as negatives, and pause broad ad groups until intent tightens.'
            : 'Pause this ad set or inspect landing page tracking; check if objective is set to Traffic instead of Sales/Leads.',
          creativeAngles: []
        });
      }

      if (codes.indexOf('CREATIVE_FATIGUE') !== -1 || codes.indexOf('HOOK_LEAK') !== -1) {
        recs.push({
          priority: codes.indexOf('CREATIVE_FATIGUE') !== -1 ? 'P0' : 'P1',
          category: 'Creative',
          campaign: c.name,
          issue: codes.indexOf('CREATIVE_FATIGUE') !== -1
            ? 'Creative fatigue (Frequency ' + c.frequency + ', CTR ' + c.ctr + '%).'
            : 'Weak thumbstop/CTR (' + c.ctr + '% across ' + c.impressions + ' impressions).',
          action: 'Do not swap button colors or minor words. Launch 3 genuinely different concepts in parallel while keeping targeting broad.',
          creativeAngles: [
            'Concept 1 (Pain-Point POV): Open the first 3 seconds with the specific friction your buyer hates.',
            'Concept 2 (Proof / Demo): 15s unpolished UGC demo showing the product solving the problem in real use.',
            'Concept 3 (Offer / Comparison): Static split-card comparing your price, warranty, and UPI/COD convenience vs generic alternatives.'
          ]
        });
      }

      if (codes.indexOf('LP_LEAK') !== -1 || codes.indexOf('LPV_DROP') !== -1) {
        recs.push({
          priority: 'P1',
          category: 'Landing Page CRO',
          campaign: c.name,
          issue: 'Clicks arrive (CTR ' + c.ctr + '%) but drop before converting (CVR ' + c.cvr + '%).',
          action: 'Test page speed on 4G mobile (<2.5s LCP), match the landing headline to the ad promise, place UPI Intent first at checkout, and show clear return/COD policy above the fold.',
          creativeAngles: []
        });
      }

      if (codes.indexOf('LEARNING_HOLD') !== -1) {
        recs.push({
          priority: 'P1',
          category: 'Bidding & Hold',
          campaign: c.name,
          issue: 'Only ' + c.hoursActive + 'h active.',
          action: 'Hold all budget/audience edits until at least 48h and enough optimization events accumulate.',
          creativeAngles: []
        });
      }

      if (codes.indexOf('WINNER_SCALE') !== -1) {
        recs.push({
          priority: 'P2',
          category: 'Scale',
          campaign: c.name,
          issue: 'CPA Rs ' + c.cpa + ' beats target (Rs ' + analysis.targetCpa + ') on ' + c.conversions + ' conversions.',
          action: 'Increase daily budget by 15-20% every 48-72h (or duplicate into a fresh test) while watching blended MER.',
          creativeAngles: []
        });
      }
    });

    if (b.mer !== null && b.attributionGapPct !== null && b.attributionGapPct > 15) {
      recs.push({
        priority: 'P1',
        category: 'Attribution Check',
        campaign: 'Account-Wide',
        issue: 'Platform attributed revenue (Rs ' + b.revenue + ') is ' + b.attributionGapPct + '% higher than actual store revenue (Rs ' + b.actualRevenue + ').',
        action: 'Verify Pixel + CAPI deduplication (matching event_id) and anchor scaling decisions on True Blended MER (' + b.mer + 'x) rather than platform ROAS (' + b.roas + 'x).',
        creativeAngles: []
      });
    }

    return recs;
  }

  /**
   * Generate a concise weekly agency report in Markdown.
   */
  function generateWeeklyReport(analysis, meta) {
    const info = meta || {};
    const period = info.period || 'Last 7 Days';
    const brand = info.brand || 'Account Review';
    const b = analysis.blended;

    const wins = [];
    const issues = [];
    analysis.campaigns.forEach(function (c) {
      c.flags.forEach(function (f) {
        if (f.severity === 'win') wins.push('- **' + c.name + '**: ' + f.message);
        if (f.severity === 'high' || f.severity === 'medium') issues.push('- **' + c.name + '**: ' + f.message);
      });
    });

    const recs = generateRecommendations(analysis);
    const lines = [
      '# Weekly Performance Report — ' + brand + ' (' + period + ')',
      '',
      '**Headline:** Spent Rs ' + b.spend + ' for ' + b.conversions + ' conversions' +
        (b.revenue > 0 ? ' (Rs ' + b.revenue + ' platform revenue, ' + b.roas + 'x platform ROAS)' : '') +
        (b.mer !== null ? ' | True Store MER: ' + b.mer + 'x (Rs ' + b.actualRevenue + ' actual orders)' : '') +
        (b.cpa > 0 ? ' at Rs ' + b.cpa + ' blended CPA.' : '.'),
      '',
      '## Blended KPIs',
      '| Metric | Value | Notes |',
      '|---|---:|---|',
      '| Spend | Rs ' + b.spend + ' | ' + analysis.campaigns.length + ' active campaigns |',
      '| Conversions | ' + b.conversions + ' | CVR ' + b.cvr + '% (' + b.conversions + '/' + b.clicks + ' clicks) |',
      '| CPA | Rs ' + b.cpa + ' | ' + (analysis.targetCpa > 0 ? 'Target: Rs ' + analysis.targetCpa : 'No target CPA set') + ' |',
      '| Platform ROAS | ' + b.roas + 'x | Platform Revenue Rs ' + b.revenue + ' |',
      '| CTR / CPC / CPM | ' + b.ctr + '% / Rs ' + b.cpc + ' / Rs ' + b.cpm + ' | ' + b.clicks + ' clicks / ' + b.impressions + ' impr |'
    ];

    if (b.mer !== null) {
      lines.push('| True Blended MER | ' + b.mer + 'x | Actual store revenue Rs ' + b.actualRevenue + (b.attributionGapPct !== null ? ' (platform gap ' + b.attributionGapPct + '%)' : '') + ' |');
    }

    lines.push('', '## Wins');
    lines.push(wins.length ? wins.join('\n') : '- No campaigns met scale threshold yet; holding steady for cleaner sample size.');

    lines.push('', '## Bottlenecks & Diagnostic Flags');
    lines.push(issues.length ? issues.join('\n') : '- No critical spend leaks flagged in this period.');

    lines.push('', '## Prioritized Next Actions');
    if (recs.length) {
      recs.slice(0, 5).forEach(function (r) {
        lines.push('- **[' + r.priority + ' · ' + r.category + '] ' + r.campaign + ':** ' + r.action);
      });
    } else {
      lines.push('- Continue monitoring current cohorts until 48h/sample thresholds stabilize.');
    }

    lines.push(
      '',
      '## Attribution Caveats',
      '- Platform ROAS/CPA includes ad-platform attribution (1-day view / modeled conversions); always cross-check against GA4 and actual store orders (MER).'
    );

    return lines.join('\n');
  }

  function sanitizeUtmPart(str) {
    return String(str || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9\-_{}.]/g, '');
  }

  /**
   * Build and validate a standardized GA4-clean UTM URL.
   */
  function buildUtmUrl(params) {
    const baseRaw = String(params.baseUrl || '').trim();
    const warnings = [];
    const errors = [];

    if (!baseRaw) {
      errors.push('Base URL is required.');
      return { url: '', errors: errors, warnings: warnings };
    }

    let parsed;
    try {
      parsed = new URL(baseRaw);
    } catch (e) {
      errors.push('Invalid URL. Include https:// (e.g. https://example.com/product).');
      return { url: '', errors: errors, warnings: warnings };
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      errors.push('URL must use http:// or https://.');
      return { url: '', errors: errors, warnings: warnings };
    }

    const fields = [
      ['utm_source', params.source, true],
      ['utm_medium', params.medium, true],
      ['utm_campaign', params.campaign, true],
      ['utm_content', params.content, false],
      ['utm_term', params.term, false]
    ];

    fields.forEach(function (entry) {
      const key = entry[0];
      const raw = String(entry[1] || '').trim();
      const required = entry[2];

      if (!raw) {
        if (required) warnings.push(key + ' is empty — recommended for clean GA4 attribution.');
        return;
      }
      if (/[A-Z]/.test(raw) && raw.indexOf('{{') === -1 && raw.indexOf('{') === -1) {
        warnings.push(key + ' had uppercase letters; normalized to lowercase to prevent GA4 split rows.');
      }
      if (/\s/.test(raw)) {
        warnings.push(key + ' had spaces; replaced with hyphens.');
      }
      parsed.searchParams.set(key, sanitizeUtmPart(raw));
    });

    const finalUrl = parsed.toString()
      .replace(/%7B%7B/g, '{{')
      .replace(/%7D%7D/g, '}}')
      .replace(/%7B/g, '{')
      .replace(/%7D/g, '}');

    return {
      url: finalUrl,
      errors: errors,
      warnings: warnings
    };
  }

  return {
    toNum: toNum,
    round: round,
    calculateUnitEconomics: calculateUnitEconomics,
    planMonthlyBudget: planMonthlyBudget,
    parseCsv: parseCsv,
    analyzeCampaigns: analyzeCampaigns,
    compareTwoCampaigns: compareTwoCampaigns,
    comparePeriods: comparePeriods,
    generateRecommendations: generateRecommendations,
    generateWeeklyReport: generateWeeklyReport,
    buildUtmUrl: buildUtmUrl
  };
});
