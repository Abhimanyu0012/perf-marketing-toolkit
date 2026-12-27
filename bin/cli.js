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
      const key = token.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(token);
    }
  }
  return { command, flags, positional };
}

function printHelp() {
  console.log([
    'Performance Marketing Toolkit CLI (by Abhimanyu K)',
    '',
    'Usage:',
    '  node bin/cli.js analyze <csv-path> [--target-cpa 420] [--actual-revenue 82000] [--brand "MotoGear"] [--out report.md]',
    '  node bin/cli.js compare <current.csv> <previous.csv> [--target-cpa 420]',
    '  node bin/cli.js econ --aov 1499 --cogs 520 --shipping 90 --payment-fee 2 --rto 8 --profit 200 --repeat 1.5',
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
    const csvPath = positional[0];
    if (!csvPath) {
      console.error('Error: Please provide a CSV file path.');
      process.exit(1);
    }
    const resolved = path.resolve(process.cwd(), csvPath);
    if (!fs.existsSync(resolved)) {
      console.error('Error: File not found -> ' + resolved);
      process.exit(1);
    }
    const csvText = fs.readFileSync(resolved, 'utf8');
    const analysis = toolkit.analyzeCampaigns(csvText, {
      targetCpa: flags['target-cpa'] || 0,
      actualRevenue: flags['actual-revenue'] || 0
    });
    const report = toolkit.generateWeeklyReport(analysis, {
      brand: flags.brand || path.basename(csvPath, '.csv'),
      period: flags.period || '7-Day Snapshot'
    });

    if (flags.out) {
      const outPath = path.resolve(process.cwd(), flags.out);
      fs.writeFileSync(outPath, report, 'utf8');
      console.log('Report written to ' + outPath);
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
    const currText = fs.readFileSync(path.resolve(process.cwd(), currPath), 'utf8');
    const prevText = fs.readFileSync(path.resolve(process.cwd(), prevPath), 'utf8');
    const targetCpa = flags['target-cpa'] || 0;
    const curr = toolkit.analyzeCampaigns(currText, { targetCpa: targetCpa });
    const prev = toolkit.analyzeCampaigns(prevText, { targetCpa: targetCpa });
    console.log(JSON.stringify(toolkit.comparePeriods(curr, prev), null, 2));
    return;
  }

  if (command === 'econ') {
    const res = toolkit.calculateUnitEconomics({
      aov: flags.aov || 1499,
      cogs: flags.cogs || 520,
      shipping: flags.shipping || 90,
      paymentFeePct: flags['payment-fee'] || 2,
      rtoPct: flags.rto || 8,
      gstPct: flags.gst || 0,
      targetProfit: flags.profit || 200,
      repeatPurchases: flags.repeat || 1.4
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (command === 'utm') {
    const res = toolkit.buildUtmUrl({
      baseUrl: flags.url || '',
      source: flags.source || '',
      medium: flags.medium || '',
      campaign: flags.campaign || '',
      content: flags.content || '',
      term: flags.term || ''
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
