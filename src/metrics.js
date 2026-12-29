(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PerfToolkit = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_THRESHOLDS = {
    minCtrPct: 0.8,
    healthyCtrPct: 1.2,
    fatigueCtrPct: 1.0,
    maxFrequency: 3.0,
    minCvrPct: 1.0,
    minLpvRatePct: 65,
    holdHours: 48,
    minClicksWasted: 25,
    minWinnerConversions: 5,
    highCpaMultiplier: 1.35
  };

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
   * Validate and sanitize monetary and percentage inputs for unit economics.
   */
  function validateEconomicsInput(input) {
    const raw = input || {};
    const errors = [];
    const warnings = [];

    function checkNonNeg(key, label, defVal) {
      const val = raw[key] === undefined || raw[key] === '' ? defVal : Number(String(raw[key]).replace(/[₹$,%\s,]/g, ''));
      if (!Number.isFinite(val)) {
        errors.push(label + ' must be a valid number.');
        return defVal;
      }
      if (val < 0) {
        errors.push(label + ' cannot be negative.');
        return 0;
      }
      return val;
    }

    const aov = checkNonNeg('aov', 'AOV', 0);
    const cogs = checkNonNeg('cogs', 'COGS', 0);
    const shipping = checkNonNeg('shipping', 'Shipping', 0);
    const packagingCost = checkNonNeg('packagingCost', 'Packaging cost', 0);
    const codFee = checkNonNeg('codFee', 'COD handling fee', 0);
    const paymentFeePct = checkNonNeg('paymentFeePct', 'Payment fee %', 2);
    const rtoPct = checkNonNeg('rtoPct', 'RTO %', 8);
    const gstPct = checkNonNeg('gstPct', 'Output GST %', 0);
    const cogsGstPct = checkNonNeg('cogsGstPct', 'COGS GST %', 12);
    const targetProfit = checkNonNeg('targetProfit', 'Target profit', 0);
    const codSharePct = checkNonNeg('codSharePct', 'COD share %', 60);
    const codRtoPct = checkNonNeg('codRtoPct', 'COD RTO %', 15);
    const prepaidReturnPct = checkNonNeg('prepaidReturnPct', 'Prepaid return %', 2);
    const rtoShipping = raw.rtoShipping === undefined || raw.rtoShipping === '' ? round(shipping * 1.5, 2) : checkNonNeg('rtoShipping', 'Reverse shipping', 0);
    const gatewayGstPct = checkNonNeg('gatewayGstPct', 'Gateway GST %', 18);
    const repeatPurchases = checkNonNeg('repeatPurchases', 'Repeat purchases', 1);

    if (paymentFeePct > 25) warnings.push('Payment fee % above 25% is unusually high; verify gateway rate.');
    if (gstPct > 50) warnings.push('Output GST % above 50% exceeds standard Indian GST slabs.');
    if (rtoPct >= 95) warnings.push('RTO % clamped to 95% max to avoid division by zero.');
    if (codSharePct > 100) warnings.push('COD share % clamped to 100%.');
    if (codRtoPct >= 95) warnings.push('COD RTO % clamped to 95%.');
    if (repeatPurchases < 1) warnings.push('Orders per customer clamped to minimum 1.0.');

    return {
      valid: errors.length === 0,
      errors: errors,
      warnings: warnings,
      sanitized: {
        aov: aov,
        cogs: cogs,
        shipping: shipping,
        packagingCost: packagingCost,
        codFee: codFee,
        paymentFeePct: Math.min(25, paymentFeePct),
        rtoPct: Math.min(95, rtoPct),
        gstPct: Math.min(50, gstPct),
        cogsGstPct: Math.min(50, cogsGstPct),
        itcEnabled: Boolean(raw.itcEnabled),
        targetProfit: targetProfit,
        repeatPurchases: Math.max(1, repeatPurchases),
        rtoMode: raw.rtoMode === 'cod' ? 'cod' : 'simple',
        codSharePct: Math.min(100, codSharePct),
        codRtoPct: Math.min(95, codRtoPct),
        prepaidReturnPct: Math.min(50, prepaidReturnPct),
        rtoShipping: rtoShipping,
        gatewayGstPct: Math.min(50, gatewayGstPct)
      }
    };
  }

  /**
   * Calculate Indian D2C / e-commerce unit economics with optional COD/RTO reality & GST Input Tax Credit (ITC).
   */
  function calculateUnitEconomics(input) {
    const check = validateEconomicsInput(input);
    const s = check.sanitized;

    const netRevenue = s.gstPct > 0 ? s.aov / (1 + s.gstPct / 100) : s.aov;
    const gstAmount = s.aov - netRevenue;

    // Input Tax Credit (ITC) reduces net cost of GST-inclusive COGS, forward shipping (18%), and packaging
    const netCogs = s.itcEnabled && s.cogsGstPct > 0 ? s.cogs / (1 + s.cogsGstPct / 100) : s.cogs;
    const netForwardShipping = s.itcEnabled ? s.shipping / 1.18 : s.shipping;
    const netPackaging = s.itcEnabled ? s.packagingCost / 1.18 : s.packagingCost;
    const itcCredit = (s.cogs - netCogs) + (s.shipping - netForwardShipping) + (s.packagingCost - netPackaging);

    if (s.rtoMode === 'cod') {
      const codFrac = s.codSharePct / 100;
      const prepaidFrac = 1 - codFrac;
      const effectiveRtoPct = (codFrac * (s.codRtoPct / 100) + prepaidFrac * (s.prepaidReturnPct / 100)) * 100;
      const deliveredRate = Math.max(0.05, 1 - effectiveRtoPct / 100);

      // Prepaid gateway fee (+18% GST unless reclaimed via ITC) applies only on prepaid share of gross AOV
      const rawGatewayFee = s.aov * (s.paymentFeePct / 100) * prepaidFrac;
      const gatewayGst = rawGatewayFee * (s.gatewayGstPct / 100);
      const paymentFee = s.itcEnabled ? rawGatewayFee : (rawGatewayFee + gatewayGst);
      const effectiveCodFee = s.codFee * codFrac;

      const rtoOrdersPerDelivered = (1 / deliveredRate) - 1;
      const netRtoShipping = s.itcEnabled ? s.rtoShipping / 1.18 : s.rtoShipping;
      const wastedCourierPerDelivered = rtoOrdersPerDelivered * (netForwardShipping + netRtoShipping + netPackaging);

      const variableCost = netCogs + netForwardShipping + netPackaging + paymentFee + effectiveCodFee + wastedCourierPerDelivered;
      const contribution = netRevenue - variableCost;
      const contributionMarginPct = netRevenue > 0 ? (contribution / netRevenue) * 100 : 0;

      // Placed-order CPA must be discounted by deliveredRate because Ads Manager counts placed orders
      const placedBreakEvenCpa = contribution > 0 ? contribution * deliveredRate : 0;
      const placedTargetCpa = contribution > s.targetProfit ? (contribution - s.targetProfit) * deliveredRate : 0;
      const breakEvenRoas = placedBreakEvenCpa > 0 ? s.aov / placedBreakEvenCpa : Infinity;
      const targetRoas = placedTargetCpa > 0 ? s.aov / placedTargetCpa : Infinity;
      const ltv = contribution > 0 ? contribution * s.repeatPurchases : 0;
      const deliveredTargetCpa = Math.max(0, contribution - s.targetProfit);
      const ltvToCac = deliveredTargetCpa > 0 && ltv > 0 ? ltv / deliveredTargetCpa : null;

      return {
        rtoMode: 'cod',
        aov: round(s.aov, 2),
        netRevenue: round(netRevenue, 2),
        gstAmount: round(gstAmount, 2),
        itcCredit: round(itcCredit, 2),
        effectiveRtoPct: round(effectiveRtoPct, 2),
        deliveredRatePct: round(deliveredRate * 100, 1),
        paymentFee: round(paymentFee, 2),
        effectiveCodFee: round(effectiveCodFee, 2),
        rtoAllowance: round(wastedCourierPerDelivered, 2),
        variableCost: round(variableCost, 2),
        contribution: round(contribution, 2),
        contributionMarginPct: round(contributionMarginPct, 1),
        breakEvenRoas: Number.isFinite(breakEvenRoas) ? round(breakEvenRoas, 2) : Infinity,
        breakEvenCpa: round(placedBreakEvenCpa, 2),
        deliveredBreakEvenCpa: round(Math.max(0, contribution), 2),
        deliveredTargetCpa: round(deliveredTargetCpa, 2),
        targetCpa: round(placedTargetCpa, 2),
        targetRoas: Number.isFinite(targetRoas) ? round(targetRoas, 2) : Infinity,
        ltv: round(ltv, 2),
        ltvToCac: ltvToCac !== null ? round(ltvToCac, 2) : null,
        validation: { valid: check.valid, errors: check.errors, warnings: check.warnings }
      };
    }

    // Simple allowance mode (with optional ITC awareness)
    const paymentFee = s.aov * (s.paymentFeePct / 100);
    const rtoAllowance = s.aov * (s.rtoPct / 100);
    const variableCost = netCogs + netForwardShipping + netPackaging + paymentFee + rtoAllowance;
    const contribution = netRevenue - variableCost;
    const contributionMarginPct = netRevenue > 0 ? (contribution / netRevenue) * 100 : 0;

    const breakEvenRoas = contribution > 0 ? s.aov / contribution : Infinity;
    const breakEvenCpa = contribution > 0 ? contribution : 0;
    const targetCpa = Math.max(0, contribution - s.targetProfit);
    const targetRoas = targetCpa > 0 ? s.aov / targetCpa : Infinity;
    const ltv = contribution > 0 ? contribution * s.repeatPurchases : 0;
    const ltvToCac = targetCpa > 0 && ltv > 0 ? ltv / targetCpa : null;

    return {
      rtoMode: 'simple',
      aov: round(s.aov, 2),
      netRevenue: round(netRevenue, 2),
      gstAmount: round(gstAmount, 2),
      itcCredit: round(itcCredit, 2),
      effectiveRtoPct: round(s.rtoPct, 2),
      deliveredRatePct: round(100 - s.rtoPct, 1),
      paymentFee: round(paymentFee, 2),
      effectiveCodFee: 0,
      rtoAllowance: round(rtoAllowance, 2),
      variableCost: round(variableCost, 2),
      contribution: round(contribution, 2),
      contributionMarginPct: round(contributionMarginPct, 1),
      breakEvenRoas: Number.isFinite(breakEvenRoas) ? round(breakEvenRoas, 2) : Infinity,
      breakEvenCpa: round(breakEvenCpa, 2),
      deliveredBreakEvenCpa: round(breakEvenCpa, 2),
      deliveredTargetCpa: round(targetCpa, 2),
      targetCpa: round(targetCpa, 2),
      targetRoas: Number.isFinite(targetRoas) ? round(targetRoas, 2) : Infinity,
      ltv: round(ltv, 2),
      ltvToCac: ltvToCac !== null ? round(ltvToCac, 2) : null,
      validation: { valid: check.valid, errors: check.errors, warnings: check.warnings }
    };
  }

  /**
   * Reverse-engineer monthly ad budget, orders, clicks, and cross-check directly against Target CPA & Break-Even CPA.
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

    const econ = input.unitEconomics || null;
    const breakEvenCpa = econ ? econ.breakEvenCpa : (input.breakEvenCpa !== undefined ? toNum(input.breakEvenCpa) : null);
    const targetCpa = econ ? econ.targetCpa : (input.targetCpa !== undefined ? toNum(input.targetCpa) : null);
    const contribution = econ ? econ.contribution : null;
    const deliveredRate = econ && econ.deliveredRatePct ? (econ.deliveredRatePct / 100) : 1;

    const targetCpaMaxBudget = targetCpa !== null && targetCpa > 0 ? round(ordersNeeded * targetCpa, 0) : null;
    const requiredMerForTargetCpa = targetCpa !== null && targetCpa > 0 ? round(aov / targetCpa, 2) : null;

    let isProfitable = null;
    let meetsTargetCpa = null;
    let projectedNetProfit = null;
    let profitabilityNote = '';

    if (breakEvenCpa !== null) {
      isProfitable = breakEvenCpa > 0 && impliedCpa <= breakEvenCpa;
      if (!isProfitable) {
        profitabilityNote = 'Loss warning: Implied CPA (Rs ' + round(impliedCpa, 2) + ') exceeds Break-Even CPA (Rs ' + breakEvenCpa + '). Raise Target MER or improve margin.';
      }
    }
    if (targetCpa !== null) {
      meetsTargetCpa = targetCpa > 0 && impliedCpa <= targetCpa;
      if (isProfitable && !meetsTargetCpa) {
        profitabilityNote = 'Break-even only: Implied CPA (Rs ' + round(impliedCpa, 2) + ') exceeds Target CPA (Rs ' + targetCpa + '). Max budget for Target CPA is Rs ' + targetCpaMaxBudget + ' (MER ' + requiredMerForTargetCpa + 'x).';
      }
    }
    if (contribution !== null) {
      const deliveredOrders = ordersNeeded * deliveredRate;
      projectedNetProfit = round((deliveredOrders * contribution) - marketingBudget, 0);
    }

    return {
      marketingBudget: round(marketingBudget, 0),
      ordersNeeded: ordersNeeded,
      clicksNeeded: clicksNeeded,
      maxCpc: round(maxCpc, 2),
      impliedCpa: round(impliedCpa, 2),
      targetCpaMaxBudget: targetCpaMaxBudget,
      requiredMerForTargetCpa: requiredMerForTargetCpa,
      isProfitable: isProfitable,
      meetsTargetCpa: meetsTargetCpa,
      projectedNetProfit: projectedNetProfit,
      profitabilityNote: profitabilityNote
    };
  }

  /**
   * Estimate maximum recommended Meta ad sets from budget, expected cost per optimization
   * event, and a planning benchmark (default 50 events/week/ad set — NOT a guaranteed Meta rule).
   * Keeps expectedEventCost strictly distinct from break-even CPA.
   */
  function calculateMetaLearningCapacity(input) {
    const raw = input || {};
    const errors = [];
    const warnings = [];

    const VALID_PERIODS = ['daily', 'weekly', 'monthly'];
    const VALID_EVENTS = {
      purchase: 'Purchase',
      lead: 'Lead',
      add_to_cart: 'Add to Cart'
    };

    const budgetPeriod = String(raw.budgetPeriod === undefined ? 'daily' : raw.budgetPeriod).trim().toLowerCase();
    if (VALID_PERIODS.indexOf(budgetPeriod) === -1) {
      errors.push('Budget period must be daily, weekly, or monthly.');
    }

    const eventType = String(raw.eventType === undefined ? 'purchase' : raw.eventType).trim().toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(VALID_EVENTS, eventType)) {
      errors.push('Event type must be purchase, lead, or add_to_cart.');
    }

    function parseStrictNumber(val, label) {
      if (val === undefined || val === null || String(val).trim() === '') {
        errors.push(label + ' is required.');
        return NaN;
      }
      const cleaned = String(val).replace(/[₹$,%\s,]/g, '').trim();
      if (!cleaned) {
        errors.push(label + ' must be a valid number.');
        return NaN;
      }
      const n = Number(cleaned);
      if (!Number.isFinite(n)) {
        errors.push(label + ' must be a valid number.');
        return NaN;
      }
      return n;
    }

    const budget = parseStrictNumber(raw.budget, 'Budget');
    if (Number.isFinite(budget) && budget < 0) {
      errors.push('Budget cannot be negative.');
    }

    const expectedEventCost = parseStrictNumber(raw.expectedEventCost, 'Expected event cost');
    if (Number.isFinite(expectedEventCost) && expectedEventCost <= 0) {
      errors.push('Expected event cost must be greater than 0.');
    }

    let weeklyEventBenchmark = 50;
    if (raw.weeklyEventBenchmark !== undefined && raw.weeklyEventBenchmark !== null && String(raw.weeklyEventBenchmark).trim() !== '') {
      const bm = parseStrictNumber(raw.weeklyEventBenchmark, 'Weekly event benchmark');
      if (Number.isFinite(bm)) {
        if (!Number.isInteger(bm) || bm < 1) {
          errors.push('Weekly event benchmark must be a whole number of at least 1.');
        } else {
          weeklyEventBenchmark = bm;
        }
      }
    }

    let proposedAdSets = 1;
    if (raw.proposedAdSets !== undefined && raw.proposedAdSets !== null && String(raw.proposedAdSets).trim() !== '') {
      const pa = parseStrictNumber(raw.proposedAdSets, 'Proposed ad sets');
      if (Number.isFinite(pa)) {
        if (!Number.isInteger(pa) || pa < 1) {
          errors.push('Proposed ad sets must be a whole number of at least 1.');
        } else {
          proposedAdSets = pa;
        }
      }
    }

    if (raw.breakEvenCpa !== undefined && raw.breakEvenCpa !== null && String(raw.breakEvenCpa).trim() !== '') {
      const beCpa = Number(String(raw.breakEvenCpa).replace(/[₹$,%\s,]/g, '').trim());
      if (Number.isFinite(beCpa) && beCpa > 0 && Number.isFinite(expectedEventCost) && expectedEventCost > beCpa) {
        warnings.push('Advisory: Expected event cost (Rs ' + round(expectedEventCost, 2) + ') exceeds Break-Even CPA (Rs ' + round(beCpa, 2) + '). These are separate metrics — do not substitute Break-Even CPA as expected event cost.');
      }
    }

    if (errors.length > 0) {
      return {
        platform: 'meta',
        valid: false,
        validation: { valid: false, errors: errors, warnings: warnings },
        inputs: {
          budget: Number.isFinite(budget) ? budget : null,
          budgetPeriod: budgetPeriod,
          expectedEventCost: Number.isFinite(expectedEventCost) ? expectedEventCost : null,
          eventType: eventType,
          eventLabel: VALID_EVENTS[eventType] || null,
          weeklyEventBenchmark: weeklyEventBenchmark,
          proposedAdSets: proposedAdSets
        },
        weeklyBudget: null,
        weeklyBudgetPerAdSet: null,
        exactAdSetCapacity: null,
        maxRecommendedAdSets: null,
        estimatedWeeklyEventsPerAdSet: null,
        requiredWeeklyBudgetForProposed: null,
        budgetShortfallWeekly: null,
        budgetShortfallDaily: null,
        oneAdSetShortfallWeekly: null,
        oneAdSetShortfallDaily: null,
        oneAdSetEstimatedWeeklyEvents: null,
        feasibility: 'invalid',
        consolidationRecommendation: 'Fix validation errors before estimating Meta ad-set capacity.',
        notes: [
          'The 50-event weekly figure is a planning benchmark, not a guaranteed Meta delivery rule.',
          'Expected event cost is distinct from Break-Even CPA.'
        ]
      };
    }

    let weeklyBudget;
    if (budgetPeriod === 'daily') {
      weeklyBudget = budget * 7;
    } else if (budgetPeriod === 'weekly') {
      weeklyBudget = budget;
    } else {
      weeklyBudget = (budget * 7) / 30;
    }

    const weeklyBudgetPerAdSet = expectedEventCost * weeklyEventBenchmark;
    const exactAdSetCapacity = weeklyBudget / weeklyBudgetPerAdSet;
    const maxRecommendedAdSets = Math.floor(exactAdSetCapacity + 1e-9);
    const estimatedWeeklyEventsPerAdSet = (weeklyBudget / proposedAdSets) / expectedEventCost;
    const requiredWeeklyBudgetForProposed = proposedAdSets * weeklyBudgetPerAdSet;
    const budgetShortfallWeekly = Math.max(0, requiredWeeklyBudgetForProposed - weeklyBudget);
    const budgetShortfallDaily = budgetShortfallWeekly / 7;
    const oneAdSetShortfallWeekly = Math.max(0, weeklyBudgetPerAdSet - weeklyBudget);
    const oneAdSetShortfallDaily = oneAdSetShortfallWeekly / 7;
    const oneAdSetEstimatedWeeklyEvents = weeklyBudget / expectedEventCost;

    let feasibility;
    let consolidationRecommendation;
    if (weeklyBudget === 0) {
      feasibility = 'underfunded';
      consolidationRecommendation = 'A zero budget cannot support the ' + weeklyEventBenchmark + '-event weekly ' + VALID_EVENTS[eventType] + ' planning benchmark. 1 ad set needs Rs ' + round(weeklyBudgetPerAdSet, 2) + '/week (shortfall Rs ' + round(oneAdSetShortfallWeekly, 2) + '/week, Rs ' + round(oneAdSetShortfallDaily, 2) + '/day).' + (proposedAdSets > 1 ? ' Keeping ' + proposedAdSets + ' ad sets needs Rs ' + round(requiredWeeklyBudgetForProposed, 2) + '/week (shortfall Rs ' + round(budgetShortfallWeekly, 2) + '/week, Rs ' + round(budgetShortfallDaily, 2) + '/day).' : '');
    } else if (maxRecommendedAdSets === 0) {
      feasibility = 'underfunded';
      const oneSetPart = 'Consolidating to 1 ad set needs Rs ' + round(weeklyBudgetPerAdSet, 2) + '/week (shortfall Rs ' + round(oneAdSetShortfallWeekly, 2) + '/week, Rs ' + round(oneAdSetShortfallDaily, 2) + '/day; ~' + round(oneAdSetEstimatedWeeklyEvents, 1) + ' est. ' + VALID_EVENTS[eventType] + ' events/week at current budget).';
      const proposedPart = proposedAdSets > 1
        ? ' Keeping ' + proposedAdSets + ' proposed ad sets needs Rs ' + round(requiredWeeklyBudgetForProposed, 2) + '/week (shortfall Rs ' + round(budgetShortfallWeekly, 2) + '/week, Rs ' + round(budgetShortfallDaily, 2) + '/day; ~' + round(estimatedWeeklyEventsPerAdSet, 1) + ' est. events/week per ad set).'
        : '';
      const eventHint = eventType === 'purchase'
        ? ' Consider testing an upper-funnel event (e.g., Add to Cart) if Purchase volume is too low.'
        : '';
      consolidationRecommendation = 'Budget is below the ' + weeklyEventBenchmark + '-event weekly planning benchmark for even 1 ' + VALID_EVENTS[eventType] + ' ad set. ' + oneSetPart + proposedPart + eventHint;
    } else if (proposedAdSets > maxRecommendedAdSets) {
      feasibility = 'fragmented';
      consolidationRecommendation = 'Proposed ' + proposedAdSets + ' ad sets exceed capacity (' + maxRecommendedAdSets + ' max). Consolidate into ' + maxRecommendedAdSets + ' ad set(s) (or raise budget by Rs ' + round(budgetShortfallWeekly, 2) + '/week, Rs ' + round(budgetShortfallDaily, 2) + '/day) so each ad set can reach ~' + weeklyEventBenchmark + ' ' + VALID_EVENTS[eventType] + ' events/week.';
    } else {
      feasibility = 'healthy';
      consolidationRecommendation = 'Feasible: ' + proposedAdSets + ' ad set(s) fit within the ' + maxRecommendedAdSets + '-ad-set planning capacity (~' + round(estimatedWeeklyEventsPerAdSet, 1) + ' estimated ' + VALID_EVENTS[eventType] + ' events/week per ad set). Avoid unnecessary splits and hold edits inside the learning window.';
    }

    if (weeklyEventBenchmark !== 50) {
      warnings.push('Using custom weekly event benchmark (' + weeklyEventBenchmark + ') instead of the default 50 planning benchmark.');
    }
    if (budgetPeriod === 'monthly') {
      warnings.push('Monthly budget normalized to weekly using the 30-day convention: budget × 7 / 30.');
    }

    return {
      platform: 'meta',
      valid: true,
      validation: { valid: true, errors: [], warnings: warnings },
      inputs: {
        budget: round(budget, 2),
        budgetPeriod: budgetPeriod,
        expectedEventCost: round(expectedEventCost, 2),
        eventType: eventType,
        eventLabel: VALID_EVENTS[eventType],
        weeklyEventBenchmark: weeklyEventBenchmark,
        proposedAdSets: proposedAdSets
      },
      weeklyBudget: round(weeklyBudget, 2),
      weeklyBudgetPerAdSet: round(weeklyBudgetPerAdSet, 2),
      exactAdSetCapacity: round(exactAdSetCapacity, 4),
      maxRecommendedAdSets: maxRecommendedAdSets,
      estimatedWeeklyEventsPerAdSet: round(estimatedWeeklyEventsPerAdSet, 1),
      requiredWeeklyBudgetForProposed: round(requiredWeeklyBudgetForProposed, 2),
      budgetShortfallWeekly: round(budgetShortfallWeekly, 2),
      budgetShortfallDaily: round(budgetShortfallDaily, 2),
      oneAdSetShortfallWeekly: round(oneAdSetShortfallWeekly, 2),
      oneAdSetShortfallDaily: round(oneAdSetShortfallDaily, 2),
      oneAdSetEstimatedWeeklyEvents: round(oneAdSetEstimatedWeeklyEvents, 1),
      feasibility: feasibility,
      consolidationRecommendation: consolidationRecommendation,
      notes: [
        'Meta-specific planning estimate only.',
        'The ' + weeklyEventBenchmark + '-event weekly threshold is a planning benchmark, not a guaranteed Meta delivery rule.',
        'Expected event cost is kept distinct from Break-Even CPA.'
      ]
    };
  }

  function detectDelimiter(text) {
    const sampleLines = text.split(/\r?\n/).slice(0, 6).join('\n');
    const counts = {
      ',': (sampleLines.match(/,/g) || []).length,
      '\t': (sampleLines.match(/\t/g) || []).length,
      ';': (sampleLines.match(/;/g) || []).length
    };
    let best = ',';
    if (counts['\t'] > counts[best]) best = '\t';
    if (counts[';'] > counts[best]) best = ';';
    return best;
  }

  /**
   * Parse CSV/TSV/semicolon text with full validation metadata.
   */
  function parseCsvWithMeta(csvText) {
    const text = String(csvText || '').replace(/^\uFEFF/, '').trim();
    const errors = [];
    const warnings = [];

    if (!text) {
      errors.push('CSV input is empty.');
      return { rows: [], headers: [], delimiter: ',', skippedRows: 0, errors: errors, warnings: warnings };
    }

    const delimiter = detectDelimiter(text);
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
      } else if (ch === delimiter) {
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

    if (inQuotes) {
      warnings.push('Unclosed quote detected at end of CSV; parsed best-effort.');
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field.trim());
      if (row.some(Boolean)) rows.push(row);
    }

    if (rows.length < 2) {
      errors.push('CSV needs at least a header row and one data row.');
      return { rows: [], headers: [], delimiter: delimiter, skippedRows: 0, errors: errors, warnings: warnings };
    }

    let headerIdx = 0;
    for (let r = 0; r < Math.min(rows.length - 1, 5); r++) {
      const nonEmptyCols = rows[r].filter(Boolean).length;
      if (nonEmptyCols >= 3) {
        headerIdx = r;
        break;
      }
    }

    if (rows.length - headerIdx < 2) {
      errors.push('Could not locate a valid CSV header with >= 3 columns.');
      return { rows: [], headers: [], delimiter: delimiter, skippedRows: 0, errors: errors, warnings: warnings };
    }

    const headers = rows[headerIdx].map(function (h) {
      return h.trim();
    });

    const records = [];
    let skippedRows = 0;
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const values = rows[r];
      if (values.length === 1 && !values[0]) {
        skippedRows++;
        continue;
      }
      const obj = {};
      for (let c = 0; c < headers.length; c++) {
        obj[headers[c]] = values[c] !== undefined ? values[c] : '';
      }
      records.push(obj);
    }

    if (records.length === 0) {
      errors.push('No campaign rows found after header.');
    }

    return {
      rows: records,
      headers: headers,
      delimiter: delimiter,
      skippedRows: skippedRows,
      errors: errors,
      warnings: warnings
    };
  }

  function parseCsv(csvText) {
    return parseCsvWithMeta(csvText).rows;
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

  function isNonConversionResultIndicator(indicator) {
    const s = String(indicator || '').trim().toLowerCase();
    if (!s) return false;
    return /click|reach|impression|thruplay|video_view|engagement|landing_page_view|profile_visit/.test(s);
  }

  function resolveConversionCount(row) {
    const explicitPurchases = pickField(row, ['Purchases', 'Website purchases', 'Purchase', 'purchases']);
    if (explicitPurchases !== undefined && String(explicitPurchases).trim() !== '') {
      return { count: Math.max(0, toNum(explicitPurchases)), type: 'purchases', uncertain: false };
    }

    const explicitConv = pickField(row, ['Conversions', 'Leads', 'Website leads', 'conversions']);
    if (explicitConv !== undefined && String(explicitConv).trim() !== '') {
      return { count: Math.max(0, toNum(explicitConv)), type: 'conversions', uncertain: false };
    }

    const resultsRaw = pickField(row, ['Results', 'results']);
    if (resultsRaw !== undefined && String(resultsRaw).trim() !== '') {
      const indicator = pickField(row, ['Result indicator', 'Result type', 'result_indicator']);
      if (indicator && isNonConversionResultIndicator(indicator)) {
        return {
          count: 0,
          type: 'non-conversion-result',
          indicator: String(indicator),
          uncertain: false
        };
      }
      if (indicator && /purchase|lead|conversion|complete_registration|omni_purchase/.test(String(indicator).toLowerCase())) {
        return { count: Math.max(0, toNum(resultsRaw)), type: 'results-verified', indicator: String(indicator), uncertain: false };
      }
      return { count: Math.max(0, toNum(resultsRaw)), type: 'results-unverified', uncertain: true };
    }

    return { count: 0, type: 'none', uncertain: false };
  }

  function computeDerivedMetrics(c) {
    const ctr = c.impressions > 0 ? (c.clicks / c.impressions) * 100 : 0;
    const cpc = c.clicks > 0 ? c.spend / c.clicks : 0;
    const cpm = c.impressions > 0 ? (c.spend / c.impressions) * 1000 : 0;
    const cvr = c.clicks > 0 ? (c.conversions / c.clicks) * 100 : 0;
    const cpa = c.conversions > 0 ? c.spend / c.conversions : 0;
    const roas = c.spend > 0 ? c.revenue / c.spend : 0;
    const lpvRate = c.hasLpv && c.clicks > 0 ? (c.lpv / c.clicks) * 100 : null;

    return Object.assign({}, c, {
      spend: round(c.spend, 2),
      impressions: Math.round(c.impressions),
      clicks: Math.round(c.clicks),
      lpv: Math.round(c.lpv),
      conversions: round(c.conversions, 2),
      revenue: round(c.revenue, 2),
      frequency: round(c.frequency, 2),
      hoursActive: round(c.hoursActive, 1),
      ctr: round(ctr, 2),
      cpc: round(cpc, 2),
      cpm: round(cpm, 2),
      cvr: round(cvr, 2),
      cpa: round(cpa, 2),
      roas: round(roas, 2),
      lpvRate: lpvRate !== null ? round(lpvRate, 1) : null
    });
  }

  function normalizeRow(row, idx, defaultChannel) {
    const campaignId = pickField(row, ['Campaign ID', 'campaign_id', 'Ad set ID', 'Id']) || '';
    const name = pickField(row, ['Campaign name', 'Campaign', 'Ad name', 'Ad set name', 'campaign_name', 'name']) || ('Row ' + (idx + 1));
    const channel = pickField(row, ['Channel', 'Platform', 'Source', 'Campaign type']) || defaultChannel || 'Ad Platform';
    const date = pickField(row, ['Reporting starts', 'Date', 'Day', 'Week', 'Month']) || '';
    const spend = Math.max(0, toNum(pickField(row, ['Amount spent (INR)', 'Amount spent', 'Spend', 'Cost (INR)', 'Cost', 'spend'])));
    const impressions = Math.max(0, toNum(pickField(row, ['Impressions', 'Impr.', 'impressions'])));
    const clicks = Math.max(0, toNum(pickField(row, ['Link clicks', 'Clicks', 'clicks'])));
    const rawLpv = pickField(row, ['Landing page views', 'LPV', 'lpv']);
    const hasLpv = rawLpv !== undefined && String(rawLpv).trim() !== '';
    const lpv = hasLpv ? Math.max(0, toNum(rawLpv)) : 0;

    const convInfo = resolveConversionCount(row);
    const conversions = convInfo.count;

    let revenue = Math.max(0, toNum(pickField(row, ['Purchase conversion value', 'Purchases conversion value', 'Website purchase conversion value', 'Conversion value', 'Conv. value', 'Revenue', 'revenue'])));
    const rawRoas = Math.max(0, toNum(pickField(row, ['Purchase ROAS', 'Website purchase ROAS', 'ROAS', 'Conv. value / cost'])));
    if (revenue === 0 && rawRoas > 0 && spend > 0) {
      revenue = spend * rawRoas;
    }
    const frequency = Math.max(0, toNum(pickField(row, ['Frequency', 'Freq', 'frequency'])));
    const hoursActive = Math.max(0, toNum(pickField(row, ['Hours active', 'hours_active'])));

    return computeDerivedMetrics({
      campaignId: String(campaignId).trim(),
      name: String(name),
      channel: String(channel),
      date: String(date),
      spend: spend,
      impressions: impressions,
      clicks: clicks,
      lpv: lpv,
      hasLpv: hasLpv,
      conversions: conversions,
      conversionType: convInfo.type,
      resultIndicator: convInfo.indicator || '',
      resultTypeUncertain: convInfo.uncertain,
      revenue: revenue,
      frequency: frequency,
      hoursActive: hoursActive
    });
  }

  /**
   * Aggregate duplicate rows (e.g. daily splits or multiple ad sets under one campaign).
   */
  function aggregateCampaignRows(rows) {
    const groups = new Map();
    rows.forEach(function (c) {
      const key = (c.campaignId ? ('id:' + c.campaignId) : ('name:' + c.name.trim().toLowerCase())) + '|ch:' + c.channel.trim().toLowerCase();
      if (!groups.has(key)) {
        groups.set(key, {
          campaignId: c.campaignId,
          name: c.name,
          channel: c.channel,
          date: c.date,
          spend: 0,
          impressions: 0,
          clicks: 0,
          lpv: 0,
          hasLpv: false,
          conversions: 0,
          conversionType: c.conversionType,
          resultIndicator: c.resultIndicator,
          resultTypeUncertain: c.resultTypeUncertain,
          revenue: 0,
          freqWeightedSum: 0,
          freqImprSum: 0,
          hoursActive: 0,
          rowCount: 0
        });
      }
      const g = groups.get(key);
      g.spend += c.spend;
      g.impressions += c.impressions;
      g.clicks += c.clicks;
      g.lpv += c.lpv;
      if (c.hasLpv) g.hasLpv = true;
      g.conversions += c.conversions;
      g.revenue += c.revenue;
      if (c.frequency > 0 && c.impressions > 0) {
        g.freqWeightedSum += c.frequency * c.impressions;
        g.freqImprSum += c.impressions;
      } else if (c.frequency > 0) {
        g.freqWeightedSum += c.frequency;
        g.freqImprSum += 1;
      }
      g.hoursActive = Math.max(g.hoursActive, c.hoursActive);
      if (c.resultTypeUncertain) g.resultTypeUncertain = true;
      g.rowCount++;
    });

    const out = [];
    groups.forEach(function (g) {
      const freq = g.freqImprSum > 0 ? g.freqWeightedSum / g.freqImprSum : 0;
      out.push(computeDerivedMetrics({
        campaignId: g.campaignId,
        name: g.name,
        channel: g.channel,
        date: g.date,
        spend: g.spend,
        impressions: g.impressions,
        clicks: g.clicks,
        lpv: g.lpv,
        hasLpv: g.hasLpv,
        conversions: g.conversions,
        conversionType: g.conversionType,
        resultIndicator: g.resultIndicator,
        resultTypeUncertain: g.resultTypeUncertain,
        revenue: g.revenue,
        frequency: freq,
        hoursActive: g.hoursActive,
        rowCount: g.rowCount
      }));
    });
    return out;
  }

  function diagnoseCampaign(c, targetCpa, thresholds) {
    const t = Object.assign({}, DEFAULT_THRESHOLDS, thresholds || {});
    const flags = [];

    if (c.hoursActive > 0 && c.hoursActive < t.holdHours) {
      flags.push({
        code: 'LEARNING_HOLD',
        severity: 'info',
        message: 'Active < ' + t.holdHours + 'h (' + c.hoursActive + 'h). Hold edits to avoid resetting learning.'
      });
    }

    if (c.spend > 0 && c.conversions === 0 && c.clicks >= t.minClicksWasted) {
      flags.push({
        code: 'WASTED_SPEND',
        severity: 'high',
        message: '0 conversions across ' + c.clicks + ' clicks (Rs ' + c.spend + ' spent). Audit search terms/targeting or pause.'
      });
    }

    if (c.frequency >= t.maxFrequency && c.ctr < t.fatigueCtrPct && c.impressions >= 1000) {
      flags.push({
        code: 'CREATIVE_FATIGUE',
        severity: 'high',
        message: 'Frequency ' + c.frequency + ' (>=' + t.maxFrequency + ') with CTR ' + c.ctr + '% (<' + t.fatigueCtrPct + '%). Rotate fresh creative hooks.'
      });
    } else if (c.impressions >= 1000 && c.ctr < t.minCtrPct) {
      flags.push({
        code: 'HOOK_LEAK',
        severity: 'medium',
        message: 'CTR ' + c.ctr + '% (<' + t.minCtrPct + '% across ' + c.impressions + ' impr). Opening hook or offer visual needs testing.'
      });
    }

    if (c.lpvRate !== null && c.lpvRate < t.minLpvRatePct && c.clicks >= 25) {
      flags.push({
        code: 'LPV_DROP',
        severity: 'medium',
        message: 'LPV rate ' + c.lpvRate + '% (<' + t.minLpvRatePct + '%). Check page speed on 4G and pixel load.'
      });
    }

    if (c.ctr >= t.healthyCtrPct && c.clicks >= 30 && c.cvr < t.minCvrPct) {
      flags.push({
        code: 'LP_LEAK',
        severity: 'medium',
        message: 'Healthy CTR (' + c.ctr + '%) but CVR is ' + c.cvr + '% (<' + t.minCvrPct + '%). Check landing page trust, price, and UPI/COD flow.'
      });
    }

    if (targetCpa > 0 && c.conversions >= t.minWinnerConversions && c.cpa > 0 && c.cpa <= targetCpa) {
      flags.push({
        code: 'WINNER_SCALE',
        severity: 'win',
        message: 'CPA Rs ' + c.cpa + ' is within target (Rs ' + targetCpa + ') on ' + c.conversions + ' conversions. Eligible for 15-20% budget step-up.'
      });
    } else if (targetCpa > 0 && c.conversions > 0 && c.cpa > targetCpa * t.highCpaMultiplier) {
      flags.push({
        code: 'HIGH_CPA',
        severity: 'high',
        message: 'CPA Rs ' + c.cpa + ' exceeds ' + round(t.highCpaMultiplier * 100 - 100, 0) + '% above target (Rs ' + targetCpa + '). Trim weak placements/ad sets.'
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
   * Analyze a single CSV/array or multiple platform CSV sources (`analyzeMultipleSources`).
   */
  function analyzeCampaigns(input, options) {
    const opts = options || {};
    const targetCpa = Math.max(0, toNum(opts.targetCpa, 0));
    const actualRevenue = Math.max(0, toNum(opts.actualRevenue, 0));
    const otherMarketingSpend = Math.max(0, toNum(opts.otherMarketingSpend, 0));
    const shouldAggregate = opts.aggregate !== false;
    const thresholds = Object.assign({}, DEFAULT_THRESHOLDS, opts.thresholds || {});

    let rawRows = [];
    let csvErrors = [];
    let csvWarnings = [];

    if (typeof input === 'string') {
      const parsed = parseCsvWithMeta(input);
      rawRows = parsed.rows;
      csvErrors = parsed.errors.slice();
      csvWarnings = parsed.warnings.slice();
    } else if (Array.isArray(input)) {
      rawRows = input;
    }

    const normalized = rawRows
      .map(function (r, i) { return normalizeRow(r, i, opts.defaultChannel); })
      .filter(function (c) {
        return !isSummaryRowName(c.name) && (c.spend > 0 || c.impressions > 0 || c.clicks > 0);
      });

    if (rawRows.length > 0 && normalized.length === 0) {
      csvWarnings.push('CSV parsed, but no rows had Spend, Impressions, or Clicks > 0. Verify column names.');
    }

    let duplicateRowsMerged = 0;
    let baseCampaigns = normalized;
    if (shouldAggregate && normalized.length > 0) {
      baseCampaigns = aggregateCampaignRows(normalized);
      duplicateRowsMerged = normalized.length - baseCampaigns.length;
      if (duplicateRowsMerged > 0) {
        csvWarnings.push('Aggregated ' + duplicateRowsMerged + ' duplicate/split campaign row(s) by ID or name.');
      }
    }

    if (baseCampaigns.some(function (c) { return c.conversionType === 'non-conversion-result'; })) {
      csvWarnings.push('Excluded non-conversion Results (clicks/reach/engagement) from purchase/CPA math.');
    }
    if (baseCampaigns.some(function (c) { return c.resultTypeUncertain; })) {
      csvWarnings.push('Generic "Results" column found without "Result indicator"; verify that Results represent purchases/leads.');
    }

    const campaigns = baseCampaigns.map(function (c) {
      return Object.assign({}, c, { flags: diagnoseCampaign(c, targetCpa, thresholds) });
    });

    const totals = campaigns.reduce(
      function (acc, c) {
        acc.spend += c.spend;
        acc.impressions += c.impressions;
        acc.clicks += c.clicks;
        acc.lpv += c.lpv;
        acc.conversions += c.conversions;
        acc.revenue += c.revenue;
        acc.channels.add(c.channel);
        return acc;
      },
      { spend: 0, impressions: 0, clicks: 0, lpv: 0, conversions: 0, revenue: 0, channels: new Set() }
    );

    const totalMarketingSpend = totals.spend + otherMarketingSpend;
    const mer = actualRevenue > 0 && totalMarketingSpend > 0 ? round(actualRevenue / totalMarketingSpend, 2) : null;
    const adSpendEfficiency = actualRevenue > 0 && totals.spend > 0 ? round(actualRevenue / totals.spend, 2) : null;
    const isBlendedMultiSpend = otherMarketingSpend > 0 || totals.channels.size > 1;
    const merLabel = isBlendedMultiSpend ? 'Total Blended MER' : 'Store Revenue / Uploaded Spend (aMER)';
    const attributionGapPct = actualRevenue > 0 && totals.revenue > 0
      ? round(((totals.revenue - actualRevenue) / actualRevenue) * 100, 1)
      : null;

    const blended = {
      spend: round(totals.spend, 2),
      otherMarketingSpend: round(otherMarketingSpend, 2),
      totalMarketingSpend: round(totalMarketingSpend, 2),
      impressions: totals.impressions,
      clicks: totals.clicks,
      lpv: totals.lpv,
      conversions: round(totals.conversions, 2),
      revenue: round(totals.revenue, 2),
      actualRevenue: round(actualRevenue, 2),
      mer: mer,
      adSpendEfficiency: adSpendEfficiency,
      merLabel: merLabel,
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
      thresholds: thresholds,
      campaigns: campaigns,
      blended: blended,
      validation: {
        valid: csvErrors.length === 0,
        errors: csvErrors,
        warnings: csvWarnings,
        duplicateRowsMerged: duplicateRowsMerged
      }
    };
  }

  /**
   * Combine and analyze multiple advertising platform CSV sources together.
   */
  function analyzeMultipleSources(sources, options) {
    const list = Array.isArray(sources) ? sources : [];
    const combinedRows = [];
    const allErrors = [];
    const allWarnings = [];

    list.forEach(function (src) {
      const parsed = parseCsvWithMeta(src.csvText || '');
      parsed.errors.forEach(function (e) { allErrors.push((src.label || 'CSV') + ': ' + e); });
      parsed.warnings.forEach(function (w) { allWarnings.push((src.label || 'CSV') + ': ' + w); });
      parsed.rows.forEach(function (r) {
        const clone = Object.assign({}, r);
        if (!pickField(clone, ['Channel', 'Platform', 'Source']) && src.label) {
          clone.Channel = src.label;
        }
        combinedRows.push(clone);
      });
    });

    const result = analyzeCampaigns(combinedRows, options);
    result.validation.errors = allErrors.concat(result.validation.errors);
    result.validation.warnings = allWarnings.concat(result.validation.warnings);
    result.validation.valid = result.validation.errors.length === 0;
    return result;
  }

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

    const prevById = {};
    const prevByName = {};
    previousAnalysis.campaigns.forEach(function (c) {
      if (c.campaignId) prevById[c.campaignId] = c;
      prevByName[c.name.trim().toLowerCase()] = c;
    });

    const matched = [];
    const newCampaigns = [];
    const matchedPrevRefs = new Set();

    currentAnalysis.campaigns.forEach(function (c) {
      let p = null;
      let matchedBy = '';
      if (c.campaignId && prevById[c.campaignId]) {
        p = prevById[c.campaignId];
        matchedBy = 'id';
      } else if (prevByName[c.name.trim().toLowerCase()]) {
        p = prevByName[c.name.trim().toLowerCase()];
        matchedBy = 'name';
      }

      if (!p) {
        newCampaigns.push(c.name);
        return;
      }

      matchedPrevRefs.add(p);
      matched.push({
        name: c.name,
        previousName: p.name !== c.name ? p.name : null,
        matchedBy: matchedBy,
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

    const pausedOrRemoved = previousAnalysis.campaigns
      .filter(function (p) { return !matchedPrevRefs.has(p); })
      .map(function (p) { return p.name; });

    return {
      blendedDeltas: blendedDeltas,
      matchedCampaigns: matched,
      newCampaigns: newCampaigns,
      pausedOrRemoved: pausedOrRemoved
    };
  }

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
          spend: c.spend,
          issue: 'Rs ' + c.spend + ' spent across ' + c.clicks + ' clicks with 0 conversions.',
          action: isGoogle
            ? 'Open the Search Terms report, add non-buyer queries (DIY/free/jobs) as negatives, and pause broad ad groups until intent tightens.'
            : 'Pause this ad set or inspect landing page tracking; check if objective is set to Traffic instead of Sales/Leads.',
          creativeAngles: []
        });
      }

      if (codes.indexOf('HIGH_CPA') !== -1) {
        const overRatio = analysis.targetCpa > 0 ? round(c.cpa / analysis.targetCpa, 2) : 0;
        recs.push({
          priority: overRatio >= 2 ? 'P0' : 'P1',
          category: 'CPA Control',
          campaign: c.name,
          spend: c.spend,
          issue: 'CPA Rs ' + c.cpa + ' is ' + (overRatio ? (overRatio + 'x') : 'well above') + ' your Target CPA (Rs ' + analysis.targetCpa + ').',
          action: isGoogle
            ? 'Review Search Terms and Match Types, exclude non-converting queries, and lower tCPA / trim weak ad groups.'
            : 'Audit placement & age breakdowns, cut high-spend/low-ROAS creatives, and verify offer-to-landing-page alignment.',
          creativeAngles: []
        });
      }

      if (codes.indexOf('CREATIVE_FATIGUE') !== -1 || codes.indexOf('HOOK_LEAK') !== -1) {
        recs.push({
          priority: codes.indexOf('CREATIVE_FATIGUE') !== -1 ? 'P0' : 'P1',
          category: 'Creative',
          campaign: c.name,
          spend: c.spend,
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
          spend: c.spend,
          issue: codes.indexOf('LPV_DROP') !== -1
            ? 'LPV rate is ' + c.lpvRate + '% (' + c.lpv + '/' + c.clicks + ' clicks) — visitors drop before page load.'
            : 'Clicks arrive (CTR ' + c.ctr + '%) but drop before converting (CVR ' + c.cvr + '%).',
          action: 'Test page speed on 4G mobile (<2.5s LCP), match the landing headline to the ad promise, place UPI Intent first at checkout, and show clear return/COD policy above the fold.',
          creativeAngles: []
        });
      }

      if (codes.indexOf('LEARNING_HOLD') !== -1) {
        recs.push({
          priority: 'P1',
          category: 'Bidding & Hold',
          campaign: c.name,
          spend: c.spend,
          issue: 'Only ' + c.hoursActive + 'h active.',
          action: 'Hold all budget/audience edits until at least ' + (analysis.thresholds ? analysis.thresholds.holdHours : 48) + 'h and enough optimization events accumulate.',
          creativeAngles: []
        });
      }

      if (codes.indexOf('WINNER_SCALE') !== -1) {
        recs.push({
          priority: 'P2',
          category: 'Scale',
          campaign: c.name,
          spend: c.spend,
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
        spend: b.spend,
        issue: 'Platform attributed revenue (Rs ' + b.revenue + ') is ' + b.attributionGapPct + '% higher than actual store revenue (Rs ' + b.actualRevenue + ').',
        action: 'Verify Pixel + CAPI deduplication (matching event_id) and anchor scaling decisions on ' + b.merLabel + ' (' + b.mer + 'x) rather than platform ROAS (' + b.roas + 'x).',
        creativeAngles: []
      });
    }

    const rank = { P0: 0, P1: 1, P2: 2 };
    recs.sort(function (a, bRec) {
      const ra = rank[a.priority] !== undefined ? rank[a.priority] : 9;
      const rb = rank[bRec.priority] !== undefined ? rank[bRec.priority] : 9;
      if (ra !== rb) return ra - rb;
      return (bRec.spend || 0) - (a.spend || 0);
    });

    return recs;
  }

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
      '**Headline:** Spent Rs ' + b.spend + ' on uploaded ad platforms for ' + b.conversions + ' conversions' +
        (b.revenue > 0 ? ' (Rs ' + b.revenue + ' platform revenue, ' + b.roas + 'x platform ROAS)' : '') +
        (b.mer !== null ? ' | ' + b.merLabel + ': ' + b.mer + 'x (Rs ' + b.actualRevenue + ' store revenue / Rs ' + b.totalMarketingSpend + ' total marketing spend)' : '') +
        (b.cpa > 0 ? ' at Rs ' + b.cpa + ' blended CPA.' : '.'),
      '',
      '## Blended KPIs',
      '| Metric | Value | Notes |',
      '|---|---:|---|',
      '| Ad Spend | Rs ' + b.spend + ' | ' + analysis.campaigns.length + ' active campaigns |',
      '| Conversions | ' + b.conversions + ' | CVR ' + b.cvr + '% (' + b.conversions + '/' + b.clicks + ' clicks) |',
      '| CPA | Rs ' + b.cpa + ' | ' + (analysis.targetCpa > 0 ? 'Target: Rs ' + analysis.targetCpa : 'No target CPA set') + ' |',
      '| Platform ROAS | ' + b.roas + 'x | Platform Revenue Rs ' + b.revenue + ' |',
      '| CTR / CPC / CPM | ' + b.ctr + '% / Rs ' + b.cpc + ' / Rs ' + b.cpm + ' | ' + b.clicks + ' clicks / ' + b.impressions + ' impr |'
    ];

    if (b.mer !== null) {
      lines.push('| ' + b.merLabel + ' | ' + b.mer + 'x | Store revenue Rs ' + b.actualRevenue + ' / Total spend Rs ' + b.totalMarketingSpend + ' |');
    }

    lines.push('', '## Wins');
    lines.push(wins.length ? wins.join('\n') : '- No campaigns met scale threshold yet; holding steady for cleaner sample size.');

    lines.push('', '## Bottlenecks & Diagnostic Flags');
    lines.push(issues.length ? issues.join('\n') : '- No critical spend leaks flagged in this period.');

    lines.push('', '## Prioritized Next Actions');
    if (recs.length) {
      recs.slice(0, 6).forEach(function (r) {
        lines.push('- **[' + r.priority + ' · ' + r.category + '] ' + r.campaign + ':** ' + r.action);
      });
    } else {
      lines.push('- Continue monitoring current cohorts until 48h/sample thresholds stabilize.');
    }

    lines.push(
      '',
      '## Attribution Caveats',
      '- Platform ROAS/CPA includes ad-platform attribution (1-day view / modeled conversions); cross-check against GA4 and actual store orders (MER).'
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

  function formatInr(val) {
    const n = toNum(val, 0);
    if (!Number.isFinite(n)) return 'N/A';
    const abs = Math.abs(n);
    const hasDecimals = Math.abs(abs - Math.round(abs)) > 0.005;
    let formatted;
    try {
      formatted = abs.toLocaleString('en-IN', {
        minimumFractionDigits: hasDecimals ? 2 : 0,
        maximumFractionDigits: hasDecimals ? 2 : 0
      });
    } catch (e) {
      formatted = hasDecimals ? abs.toFixed(2) : String(Math.round(abs));
    }
    return (n < 0 ? '-' : '') + '₹' + formatted;
  }

  function createHistorySnapshot(analysis, meta, sources) {
    const b = (analysis && analysis.blended) || {};
    const info = meta || {};
    return {
      id: 'snap-' + Date.now(),
      timestamp: new Date().toISOString(),
      brand: String(info.brand || 'Account Review'),
      period: String(info.period || 'Last 7 Days'),
      isDemo: Boolean(info.isDemo),
      targetCpa: analysis ? analysis.targetCpa : 0,
      actualRevenue: b.actualRevenue || 0,
      otherSpend: b.otherMarketingSpend || 0,
      spend: b.spend || 0,
      revenue: b.revenue || 0,
      conversions: b.conversions || 0,
      cpa: b.cpa || 0,
      roas: b.roas || 0,
      ctr: b.ctr || 0,
      mer: b.mer !== undefined ? b.mer : null,
      campaignCount: analysis && analysis.campaigns ? analysis.campaigns.length : 0,
      sources: Array.isArray(sources) ? sources.map(function (s) {
        return { id: s.id, label: s.label, csvText: s.csvText };
      }) : []
    };
  }

  /**
   * Build a structured PDF report model directly from existing analysis results without recalculating metrics.
   */
  function buildPdfReportModel(analysis, options) {
    if (!analysis || !analysis.blended) return null;
    const opts = options || {};
    const b = analysis.blended;
    const hasPlatformRevenue = b.revenue > 0;
    const hasActualRevenue = b.actualRevenue > 0;
    const displayRevenue = hasActualRevenue ? b.actualRevenue : (hasPlatformRevenue ? b.revenue : null);

    const kpis = [
      { key: 'spend', label: 'Total Ad Spend', value: formatInr(b.spend) },
      {
        key: 'revenue',
        label: hasActualRevenue ? 'Store Revenue' : 'Platform Revenue',
        value: displayRevenue !== null ? formatInr(displayRevenue) : 'N/A (Not tracked)'
      },
      {
        key: 'roas',
        label: 'Platform ROAS',
        value: hasPlatformRevenue && b.spend > 0 ? (b.roas + 'x') : 'N/A'
      },
      {
        key: 'cpa',
        label: 'Blended CPA',
        value: b.conversions > 0 && b.cpa > 0 ? formatInr(b.cpa) : 'N/A'
      },
      { key: 'ctr', label: 'Blended CTR', value: b.impressions > 0 ? (b.ctr + '%') : 'N/A' },
      { key: 'conversions', label: 'Conversions', value: String(b.conversions) }
    ];

    if (b.mer !== null && b.mer !== undefined) {
      kpis.push({ key: 'mer', label: b.merLabel || 'Blended MER', value: b.mer + 'x' });
    }

    const warnings = [];
    if (analysis.validation) {
      (analysis.validation.errors || []).forEach(function (e) { warnings.push('Error: ' + e); });
      (analysis.validation.warnings || []).forEach(function (w) { warnings.push(w); });
    }

    return {
      title: 'Performance Marketing Executive Report',
      brand: opts.brand ? String(opts.brand).trim() : null,
      reportingPeriod: opts.reportingPeriod ? String(opts.reportingPeriod).trim() : 'Current Snapshot',
      generatedAt: opts.generatedAt || new Date().toISOString(),
      isDemo: Boolean(opts.isDemo),
      sources: Array.isArray(opts.sources) ? opts.sources.slice() : [],
      targetCpa: analysis.targetCpa > 0 ? analysis.targetCpa : null,
      kpis: kpis,
      campaigns: Array.isArray(analysis.campaigns) ? analysis.campaigns : [],
      warnings: warnings,
      recommendations: generateRecommendations(analysis),
      unitEconomics: opts.unitEconomics || null,
      periodComparison: opts.periodComparison || null
    };
  }

  var CUSTOMER_CSV_TEMPLATE = [
    'order_id,customer_id,order_date,revenue,cost',
    'ORD-1001,CUST-01,2026-09-05,1499,520',
    'ORD-1002,CUST-02,2026-09-12,1999,780',
    'ORD-1003,CUST-01,2026-10-18,1299,450',
    'ORD-1004,CUST-03,2026-10-22,1499,520',
    'ORD-1005,CUST-01,2026-12-04,999,340'
  ].join('\n');

  function parseOrderDate(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    // Match YYYY-MM-DD or YYYY/MM/DD (with optional ISO time)
    let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
    let y, mo, d;
    if (m) {
      y = Number(m[1]);
      mo = Number(m[2]);
      d = Number(m[3]);
    } else {
      // Match DD-MM-YYYY or DD/MM/YYYY
      m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
      if (!m) return null;
      d = Number(m[1]);
      mo = Number(m[2]);
      y = Number(m[3]);
    }
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
      return null;
    }
    return {
      year: y,
      month: mo,
      day: d,
      ym: y + '-' + String(mo).padStart(2, '0'),
      monthIndex: y * 12 + (mo - 1),
      iso: y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0'),
      ms: dt.getTime()
    };
  }

  /**
   * Analyze customer-level order history CSV for observed LTV, repeat rate, and monthly acquisition cohorts.
   */
  function analyzeCustomerCohorts(input, options) {
    const opts = options || {};
    const projectedMultiplier = Math.max(1, toNum(opts.projectedMultiplier, 1.25));
    const parsed = typeof input === 'string'
      ? parseCsvWithMeta(input)
      : { rows: Array.isArray(input) ? input : [], errors: [], warnings: [] };

    const errors = parsed.errors.slice();
    const warnings = parsed.warnings.slice();
    const rows = parsed.rows || [];

    if (rows.length > 0) {
      const sample = rows[0];
      const hasCustCol = pickField(sample, ['customer_id', 'Customer ID', 'customer', 'client_id', 'email_hash']) !== undefined;
      const hasDateCol = pickField(sample, ['order_date', 'Order Date', 'date', 'created_at', 'purchase_date']) !== undefined;
      const hasRevCol = pickField(sample, ['revenue', 'Revenue', 'total', 'order_value', 'amount', 'net_sales', 'gross_sales']) !== undefined;
      if (!hasCustCol || !hasDateCol || !hasRevCol) {
        errors.push('Customer CSV must include customer_id, order_date, and revenue columns.');
      }
    }

    const seenOrderIds = new Set();
    const seenExactRows = new Set();
    const duplicateOrderIds = [];
    const duplicateRecords = [];
    const invalidRows = [];
    const validOrders = [];
    let hasCostData = false;
    let costedOrdersCount = 0;

    if (errors.length === 0) {
      rows.forEach(function (row, idx) {
        const lineNum = idx + 2;
        const custRaw = pickField(row, ['customer_id', 'Customer ID', 'customer', 'client_id', 'email_hash']);
        const orderIdRaw = pickField(row, ['order_id', 'Order ID', 'order', 'transaction_id', 'id']);
        const dateRaw = pickField(row, ['order_date', 'Order Date', 'date', 'created_at', 'purchase_date']);
        const revRaw = pickField(row, ['revenue', 'Revenue', 'total', 'order_value', 'amount', 'net_sales', 'gross_sales']);
        const costRaw = pickField(row, ['cost', 'Cost', 'cogs', 'COGS', 'product_cost', 'unit_cost']);

        const customerId = custRaw !== undefined ? String(custRaw).trim() : '';
        const orderId = orderIdRaw !== undefined ? String(orderIdRaw).trim() : '';
        const parsedDate = parseOrderDate(dateRaw);
        const revCleaned = revRaw !== undefined ? String(revRaw).replace(/[₹$,\s]/g, '').trim() : '';
        const revNum = revCleaned !== '' ? Number(revCleaned) : NaN;

        if (!customerId) {
          invalidRows.push('Row ' + lineNum + ': missing customer_id.');
          return;
        }
        if (!parsedDate) {
          invalidRows.push('Row ' + lineNum + ': invalid order_date ("' + String(dateRaw || '') + '").');
          return;
        }
        if (!Number.isFinite(revNum) || revNum < 0) {
          invalidRows.push('Row ' + lineNum + ': invalid or negative revenue ("' + String(revRaw || '') + '").');
          return;
        }

        let costNum = null;
        if (costRaw !== undefined && String(costRaw).trim() !== '') {
          const parsedCost = Number(String(costRaw).replace(/[₹$,\s]/g, '').trim());
          if (!Number.isFinite(parsedCost) || parsedCost < 0) {
            invalidRows.push('Row ' + lineNum + ': invalid or negative cost ("' + String(costRaw) + '").');
            return;
          }
          costNum = parsedCost;
          hasCostData = true;
        }

        if (orderId) {
          if (seenOrderIds.has(orderId)) {
            duplicateOrderIds.push(orderId);
            return;
          }
          seenOrderIds.add(orderId);
        } else {
          const sig = customerId + '|' + parsedDate.iso + '|' + revNum + '|' + (costNum !== null ? costNum : '');
          if (seenExactRows.has(sig)) {
            duplicateRecords.push('Row ' + lineNum + ' (' + customerId + ', ' + parsedDate.iso + ')');
            return;
          }
          seenExactRows.add(sig);
        }

        if (costNum !== null) costedOrdersCount++;
        validOrders.push({
          orderId: orderId || ('AUTO-' + lineNum),
          customerId: customerId,
          date: parsedDate,
          revenue: revNum,
          cost: costNum
        });
      });
    }

    if (duplicateOrderIds.length) {
      warnings.push('Removed ' + duplicateOrderIds.length + ' duplicate order_id record(s): ' + duplicateOrderIds.slice(0, 5).join(', ') + (duplicateOrderIds.length > 5 ? '…' : ''));
    }
    if (duplicateRecords.length) {
      warnings.push('Removed ' + duplicateRecords.length + ' exact duplicate record(s) without order_id.');
    }
    if (hasCostData && costedOrdersCount < validOrders.length) {
      warnings.push((validOrders.length - costedOrdersCount) + ' valid order(s) omitted cost; gross margin % is computed on costed orders only.');
    }
    if (invalidRows.length) {
      warnings.push('Skipped ' + invalidRows.length + ' invalid row(s) (' + invalidRows.slice(0, 3).join(' ') + ').');
    }
    if (errors.length === 0 && validOrders.length === 0) {
      errors.push('No valid customer orders found after validation.');
    }

    if (errors.length > 0) {
      return {
        validation: {
          valid: false,
          errors: errors,
          warnings: warnings,
          duplicateCount: duplicateOrderIds.length + duplicateRecords.length,
          invalidCount: invalidRows.length
        },
        summary: null,
        cohorts: [],
        retentionCurve: []
      };
    }

    // Aggregate per customer
    const customers = new Map();
    let totalRevenue = 0;
    let totalCost = 0;
    let costedRevenue = 0;
    let minMs = Infinity;
    let maxMs = -Infinity;
    let latestMonthIndex = -Infinity;

    validOrders.forEach(function (o) {
      totalRevenue += o.revenue;
      if (hasCostData && o.cost !== null) {
        totalCost += o.cost;
        costedRevenue += o.revenue;
      }
      if (o.date.ms < minMs) minMs = o.date.ms;
      if (o.date.ms > maxMs) maxMs = o.date.ms;
      if (o.date.monthIndex > latestMonthIndex) latestMonthIndex = o.date.monthIndex;

      if (!customers.has(o.customerId)) {
        customers.set(o.customerId, {
          customerId: o.customerId,
          orders: [],
          acqMonthIndex: o.date.monthIndex,
          acqYm: o.date.ym,
          totalRevenue: 0,
          totalCost: 0
        });
      }
      const c = customers.get(o.customerId);
      c.orders.push(o);
      c.totalRevenue += o.revenue;
      if (hasCostData && o.cost !== null) c.totalCost += o.cost;
      if (o.date.monthIndex < c.acqMonthIndex) {
        c.acqMonthIndex = o.date.monthIndex;
        c.acqYm = o.date.ym;
      }
    });

    const totalOrders = validOrders.length;
    const uniqueCustomers = customers.size;
    let repeatCustomers = 0;
    customers.forEach(function (c) {
      if (c.orders.length >= 2) repeatCustomers++;
    });

    const aov = totalOrders > 0 ? totalRevenue / totalOrders : 0;
    const repeatPurchaseRatePct = uniqueCustomers > 0 ? (repeatCustomers / uniqueCustomers) * 100 : 0;
    const purchaseFrequency = uniqueCustomers > 0 ? totalOrders / uniqueCustomers : 0;
    const observedLifetimeRevenue = uniqueCustomers > 0 ? totalRevenue / uniqueCustomers : 0;
    const observedContributionLtv = hasCostData && uniqueCustomers > 0 ? (totalRevenue - totalCost) / uniqueCustomers : null;
    const grossMarginPct = hasCostData && costedRevenue > 0 ? ((costedRevenue - totalCost) / costedRevenue) * 100 : null;
    const observationWindowDays = Math.max(1, Math.round((maxMs - minMs) / 86400000) + 1);

    const projectedRevenueLtv = observedLifetimeRevenue * projectedMultiplier;
    const projectedContributionLtv = observedContributionLtv !== null ? observedContributionLtv * projectedMultiplier : null;

    // Build monthly acquisition cohorts
    const cohortMap = new Map();
    customers.forEach(function (c) {
      if (!cohortMap.has(c.acqYm)) {
        cohortMap.set(c.acqYm, {
          cohortMonth: c.acqYm,
          acqMonthIndex: c.acqMonthIndex,
          cohortSize: 0,
          totalRevenue: 0,
          totalCost: 0,
          buckets: {}
        });
      }
      const coh = cohortMap.get(c.acqYm);
      coh.cohortSize++;
      coh.totalRevenue += c.totalRevenue;
      coh.totalCost += c.totalCost;

      c.orders.forEach(function (o) {
        const offset = o.date.monthIndex - c.acqMonthIndex;
        if (!coh.buckets[offset]) {
          coh.buckets[offset] = { activeSet: new Set(), orders: 0, revenue: 0 };
        }
        coh.buckets[offset].activeSet.add(c.customerId);
        coh.buckets[offset].orders++;
        coh.buckets[offset].revenue += o.revenue;
      });
    });

    const sortedCohorts = Array.from(cohortMap.values()).sort(function (a, b) {
      return a.acqMonthIndex - b.acqMonthIndex;
    });

    let maxCohortAge = 0;
    const cohorts = sortedCohorts.map(function (coh) {
      const age = latestMonthIndex - coh.acqMonthIndex;
      if (age > maxCohortAge) maxCohortAge = age;

      const months = [];
      let runningRev = 0;
      for (let off = 0; off <= age; off++) {
        const b = coh.buckets[off];
        const active = b ? b.activeSet.size : 0;
        const rev = b ? b.revenue : 0;
        const ords = b ? b.orders : 0;
        runningRev += rev;
        months.push({
          offset: off,
          activeCustomers: active,
          retentionPct: round((active / coh.cohortSize) * 100, 1),
          orders: ords,
          revenue: round(rev, 2),
          cumulativeLtvRevenue: round(runningRev / coh.cohortSize, 2)
        });
      }

      return {
        cohortMonth: coh.cohortMonth,
        cohortSize: coh.cohortSize,
        maxOffset: age,
        totalRevenue: round(coh.totalRevenue, 2),
        observedLtvRevenue: round(coh.totalRevenue / coh.cohortSize, 2),
        observedLtvContribution: hasCostData ? round((coh.totalRevenue - coh.totalCost) / coh.cohortSize, 2) : null,
        months: months
      };
    });

    // Overall age-weighted retention & cumulative LTV curve
    const retentionCurve = [];
    for (let off = 0; off <= maxCohortAge; off++) {
      let eligibleCustomers = 0;
      let activeSum = 0;
      let cumRevSum = 0;
      cohorts.forEach(function (coh) {
        if (coh.maxOffset >= off) {
          eligibleCustomers += coh.cohortSize;
          const m = coh.months[off];
          activeSum += m.activeCustomers;
          cumRevSum += m.cumulativeLtvRevenue * coh.cohortSize;
        }
      });
      retentionCurve.push({
        offset: off,
        label: 'M' + off,
        eligibleCustomers: eligibleCustomers,
        activeCustomers: activeSum,
        retentionPct: eligibleCustomers > 0 ? round((activeSum / eligibleCustomers) * 100, 1) : 0,
        cumulativeLtvRevenue: eligibleCustomers > 0 ? round(cumRevSum / eligibleCustomers, 2) : 0
      });
    }

    return {
      validation: {
        valid: true,
        errors: [],
        warnings: warnings,
        duplicateCount: duplicateOrderIds.length + duplicateRecords.length,
        invalidCount: invalidRows.length,
        validOrderCount: totalOrders
      },
      summary: {
        totalOrders: totalOrders,
        uniqueCustomers: uniqueCustomers,
        repeatCustomers: repeatCustomers,
        hasCostData: hasCostData,
        totalRevenue: round(totalRevenue, 2),
        totalCost: hasCostData ? round(totalCost, 2) : null,
        grossMarginPct: grossMarginPct !== null ? round(grossMarginPct, 1) : null,
        aov: round(aov, 2),
        repeatPurchaseRatePct: round(repeatPurchaseRatePct, 1),
        purchaseFrequency: round(purchaseFrequency, 2),
        observedLifetimeRevenue: round(observedLifetimeRevenue, 2),
        observedContributionLtv: observedContributionLtv !== null ? round(observedContributionLtv, 2) : null,
        projectedMultiplier: projectedMultiplier,
        projectedRevenueLtv: round(projectedRevenueLtv, 2),
        projectedContributionLtv: projectedContributionLtv !== null ? round(projectedContributionLtv, 2) : null,
        observationWindowDays: observationWindowDays,
        firstOrderDate: new Date(minMs).toISOString().slice(0, 10),
        lastOrderDate: new Date(maxMs).toISOString().slice(0, 10)
      },
      cohorts: cohorts,
      retentionCurve: retentionCurve,
      orders: validOrders
    };
  }

  return {
    DEFAULT_THRESHOLDS: DEFAULT_THRESHOLDS,
    CUSTOMER_CSV_TEMPLATE: CUSTOMER_CSV_TEMPLATE,
    toNum: toNum,
    round: round,
    formatInr: formatInr,
    createHistorySnapshot: createHistorySnapshot,
    buildPdfReportModel: buildPdfReportModel,
    validateEconomicsInput: validateEconomicsInput,
    calculateUnitEconomics: calculateUnitEconomics,
    planMonthlyBudget: planMonthlyBudget,
    calculateMetaLearningCapacity: calculateMetaLearningCapacity,
    parseCsvWithMeta: parseCsvWithMeta,
    parseCsv: parseCsv,
    analyzeCampaigns: analyzeCampaigns,
    analyzeMultipleSources: analyzeMultipleSources,
    analyzeCustomerCohorts: analyzeCustomerCohorts,
    compareTwoCampaigns: compareTwoCampaigns,
    comparePeriods: comparePeriods,
    generateRecommendations: generateRecommendations,
    generateWeeklyReport: generateWeeklyReport,
    buildUtmUrl: buildUtmUrl
  };
});
