#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const toolkit = require('../src/metrics');

function parseArgs(argv) {
  const args = argv.slice(2);
  const command = args[0] || 'help';
  const flags = {};
  const positional = [];

  for (let i = 1; i < args.length; i++) {
    const token = args[i];
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        flags[key] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { command, flags, positional };
}

function numFlag(flags, key, fallback) {
  if (flags[key] === undefined || flags[key] === true || flags[key] === '') {
    return fallback;
  }
  const n = Number(flags[key]);
  if (!Number.isFinite(n)) {
    console.error('Error: Flag --' + key + ' must be a valid number (got "' + flags[key] + '").');
    process.exit(1);
  }
  return n;
}

function readFileSafe(filePath, label) {
  const resolved = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(resolved)) {
    console.error('Error: ' + label + ' file not found -> ' + resolved);
    process.exit(1);
  }
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch (e) {
    console.error('Error: Cannot access ' + label + ' -> ' + e.message);
    process.exit(1);
  }
  if (!stat.isFile()) {
    console.error('Error: ' + label + ' path is not a regular file -> ' + resolved);
    process.exit(1);
  }
  return { resolved: resolved, content: fs.readFileSync(resolved, 'utf8') };
}

function writeOutSafe(outFlag, content) {
  const outPath = path.resolve(process.cwd(), outFlag);
  const dir = path.dirname(outPath);
  if (!fs.existsSync(dir)) {
    console.error('Error: Output directory does not exist -> ' + dir);
    process.exit(1);
  }
  if (fs.existsSync(outPath) && fs.statSync(outPath).isDirectory()) {
    console.error('Error: Output path points to a directory -> ' + outPath);
    process.exit(1);
  }
  fs.writeFileSync(outPath, content, 'utf8');
  console.log('Report written to ' + outPath);
}

function printHelp() {
  console.log([
    'Performance Marketing Toolkit CLI (by Abhimanyu K)',
    '',
    'Usage:',
    '  node bin/cli.js analyze <csv-path...> [--target-cpa 420] [--actual-revenue 82000] [--other-spend 5000] [--brand "MotoGear"] [--out report.md]',
    '  node bin/cli.js compare <current.csv> <previous.csv> [--target-cpa 420]',
    '  node bin/cli.js econ --aov 1499 --cogs 520 --shipping 90 --payment-fee 2 --rto 8 --gst 12 --profit 200 --repeat 1.5 [--rto-mode cod] [--itc]',
    '  node bin/cli.js meta-capacity --budget 1500 --period daily --event-cost 350 --event purchase [--benchmark 50] [--ad-sets 4]',
    '  node bin/cli.js utm --url https://example.com --source meta --medium paid-social --campaign tof_launch [--content video_01]',
    ''
  ].join('\n'));
}

function main() {
  const { command, flags, positional } = parseArgs(process.argv);

  if (command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    process.exit(0);
  }

  if (command === 'analyze') {
    if (positional.length === 0) {
      console.error('Error: Please provide at least one CSV file path.');
      process.exit(1);
    }

    let thresholds = {};
    if (flags.thresholds && flags.thresholds !== true) {
      try {
        thresholds = JSON.parse(flags.thresholds);
      } catch (e) {
        console.error('Error: --thresholds must be valid JSON.');
        process.exit(1);
      }
    }

    const opts = {
      targetCpa: numFlag(flags, 'target-cpa', 0),
      actualRevenue: numFlag(flags, 'actual-revenue', 0),
      otherMarketingSpend: numFlag(flags, 'other-spend', 0),
      thresholds: thresholds
    };

    let analysis;
    if (positional.length === 1) {
      const loaded = readFileSafe(positional[0], 'CSV');
      analysis = toolkit.analyzeCampaigns(loaded.content, opts);
    } else {
      const sources = positional.map(function (p) {
        const loaded = readFileSafe(p, 'CSV');
        return { label: path.basename(p, path.extname(p)), csvText: loaded.content };
      });
      analysis = toolkit.analyzeMultipleSources(sources, opts);
    }

    if (!analysis.validation.valid) {
      console.error('CSV Error(s): ' + analysis.validation.errors.join(' | '));
      process.exit(1);
    }
    if (analysis.validation.warnings.length) {
      console.error('Warnings: ' + analysis.validation.warnings.join(' | '));
    }

    const report = toolkit.generateWeeklyReport(analysis, {
      brand: (flags.brand && flags.brand !== true) ? flags.brand : path.basename(positional[0], path.extname(positional[0])),
      period: (flags.period && flags.period !== true) ? flags.period : '7-Day Snapshot'
    });

    if (flags.out && flags.out !== true) {
      writeOutSafe(flags.out, report);
    } else {
      console.log(report);
    }
    return;
  }

  if (command === 'compare') {
    const currPath = positional[0];
    const prevPath = positional[1];
    if (!currPath || !prevPath) {
      console.error('Error: Provide both <current.csv> and <previous.csv>.');
      process.exit(1);
    }
    const currFile = readFileSafe(currPath, 'Current CSV');
    const prevFile = readFileSafe(prevPath, 'Previous CSV');
    const targetCpa = numFlag(flags, 'target-cpa', 0);
    const curr = toolkit.analyzeCampaigns(currFile.content, { targetCpa: targetCpa });
    const prev = toolkit.analyzeCampaigns(prevFile.content, { targetCpa: targetCpa });

    if (!curr.validation.valid || !prev.validation.valid) {
      console.error('CSV Error(s): ' + curr.validation.errors.concat(prev.validation.errors).join(' | '));
      process.exit(1);
    }
    console.log(JSON.stringify(toolkit.comparePeriods(curr, prev), null, 2));
    return;
  }

  if (command === 'econ') {
    const res = toolkit.calculateUnitEconomics({
      aov: numFlag(flags, 'aov', 1499),
      cogs: numFlag(flags, 'cogs', 520),
      shipping: numFlag(flags, 'shipping', 90),
      packagingCost: numFlag(flags, 'packaging', 0),
      codFee: numFlag(flags, 'cod-fee', 0),
      paymentFeePct: numFlag(flags, 'payment-fee', 2),
      rtoPct: numFlag(flags, 'rto', 8),
      rtoMode: flags['rto-mode'] === 'cod' ? 'cod' : 'simple',
      codSharePct: numFlag(flags, 'cod-share', 60),
      codRtoPct: numFlag(flags, 'cod-rto', 15),
      prepaidReturnPct: numFlag(flags, 'prepaid-return', 2),
      rtoShipping: flags['rto-shipping'] !== undefined ? numFlag(flags, 'rto-shipping', 0) : undefined,
      gstPct: numFlag(flags, 'gst', 0),
      cogsGstPct: numFlag(flags, 'cogs-gst', 12),
      itcEnabled: Boolean(flags.itc),
      targetProfit: numFlag(flags, 'profit', 200),
      repeatPurchases: numFlag(flags, 'repeat', 1.4)
    });
    if (!res.validation.valid) {
      console.error('Validation Error(s): ' + res.validation.errors.join(' | '));
      process.exit(1);
    }
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (command === 'meta-capacity') {
    const res = toolkit.calculateMetaLearningCapacity({
      budget: flags.budget !== undefined && flags.budget !== true ? flags.budget : '',
      budgetPeriod: flags.period !== undefined && flags.period !== true ? flags.period : 'daily',
      expectedEventCost: flags['event-cost'] !== undefined && flags['event-cost'] !== true ? flags['event-cost'] : '',
      eventType: flags.event !== undefined && flags.event !== true ? flags.event : 'purchase',
      weeklyEventBenchmark: flags.benchmark !== undefined && flags.benchmark !== true ? flags.benchmark : 50,
      proposedAdSets: flags['ad-sets'] !== undefined && flags['ad-sets'] !== true ? flags['ad-sets'] : 1
    });
    if (!res.validation.valid) {
      console.error('Validation Error(s): ' + res.validation.errors.join(' | '));
      process.exit(1);
    }
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (command === 'utm') {
    const res = toolkit.buildUtmUrl({
      baseUrl: (flags.url && flags.url !== true) ? flags.url : '',
      source: (flags.source && flags.source !== true) ? flags.source : '',
      medium: (flags.medium && flags.medium !== true) ? flags.medium : '',
      campaign: (flags.campaign && flags.campaign !== true) ? flags.campaign : '',
      content: (flags.content && flags.content !== true) ? flags.content : '',
      term: (flags.term && flags.term !== true) ? flags.term : ''
    });
    if (res.errors.length) {
      console.error('Errors:', res.errors.join(' '));
      process.exit(1);
    }
    console.log('URL:', res.url);
    if (res.warnings.length) {
      console.log('Warnings:', res.warnings.join(' | '));
    }
    return;
  }

  console.error('Unknown command: ' + command);
  printHelp();
  process.exit(1);
}

main();
