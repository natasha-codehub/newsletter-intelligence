'use strict';

require('dotenv/config');
const readline = require('readline');
const { updateContext, syncBeliefStatement } = require('../lib/sheets');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise(resolve => rl.question(q, resolve));

async function main() {
  console.log("\n=== Natasha's Intelligence — Setup ===\n");
  console.log('This writes your profile to the Context tab.');
  console.log('Answer in your natural voice — no formatting needed.\n');

  const who_am_i = await ask('Who are you and what are you building?\n> ');
  const target_audience = await ask('\nWho is your target audience?\n> ');
  const topicsRaw = await ask('\nList your topics, separated by commas:\n> ');
  const pillarsRaw = await ask(
    '\nContent pillars (press Enter to use defaults: AISignalvsNoise, AIProductStrategy&Tradeoffs, MarketBrand&MoatAnalysis):\n> '
  );

  rl.close();

  const topics = topicsRaw.split(',').map(t => t.trim()).filter(Boolean);
  const content_pillars = pillarsRaw.trim()
    ? pillarsRaw.split(',').map(p => p.trim()).filter(Boolean)
    : ['AISignalvsNoise', 'AIProductStrategy&Tradeoffs', 'MarketBrand&MoatAnalysis'];

  const context = {
    who_am_i,
    target_audience,
    topics,
    content_pillars,
    last_updated: new Date().toISOString().split('T')[0],
  };

  console.log('\nWriting to Context tab...');
  await updateContext(context);

  console.log('Syncing belief statements...');
  await syncBeliefStatement();

  console.log('\n✓ Context tab updated successfully.');
  console.log('Next: run "node scripts/init-spreadsheet.js" if you have not already.');
}

main().catch(err => {
  console.error('\n✗ Setup failed:', err.message);
  process.exit(1);
});
