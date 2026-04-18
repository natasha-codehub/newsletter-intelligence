'use strict';

require('dotenv/config');
const readline = require('readline');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const {
  getRecentIntelligence,
  getBeliefs,
  appendBelief,
  updateBelief,
  syncBeliefStatement,
  readContext,
} = require('../lib/sheets');

const MODEL = 'gemini-1.5-flash';
const DAYS = 7;

function getGenAI() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Missing GEMINI_API_KEY in .env');
  return new GoogleGenerativeAI(apiKey);
}

async function proposeBeliefUpdates(context, intelligence, beliefs) {
  const genAI = getGenAI();
  const model = genAI.getGenerativeModel({ model: MODEL });

  const prompt = `You are a strategic analyst helping evolve a professional thesis based on recent intelligence.

About the analyst:
${context.who_am_i}

Current beliefs:
${JSON.stringify(beliefs.map(b => ({
  belief_id: b.belief_id,
  belief_statement: b.belief_statement,
  confidence_trajectory: b.confidence_trajectory,
  status: b.status,
})), null, 2)}

New intelligence from the last ${DAYS} days (key insights only):
${JSON.stringify(intelligence.map(r => ({
  source: r.source,
  pillar: r.pillar,
  subject: r.subject,
  key_insight: r.key_insight,
})), null, 2)}

Based on this intelligence, propose belief updates as a raw JSON array (no markdown, no code fences).
Each item must have:
- "type": "new" or "update"
- For "new": belief_id (url-slug), belief_statement, confidence_trajectory (Forming|Strengthening|Confident|Weakening), time_horizon (Short-term|Long-term|Enduring), supporting_evidence (newsletter names/dates), internal_tensions, origin_pillars (Signal|Strategy|Market), status (Forming|Core Belief)
- For "update": belief_id (must match an existing belief exactly), and only the fields that are changing

Propose only meaningful updates — not one belief per newsletter. Return [] if nothing significant emerged.`;

  const result = await model.generateContent(prompt);
  const raw = result.response.text().trim();
  const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(`Gemini returned invalid JSON for belief proposals.\nRaw: ${raw}`);
  }
}

function formatProposal(proposal, beliefs) {
  const divider = '─'.repeat(45);
  const typeLabel = proposal.type === 'new'
    ? 'NEW BELIEF'
    : `UPDATE — ${proposal.belief_id}`;

  // For updates, show the new belief_statement if provided, else show the existing one
  let statement = proposal.belief_statement;
  if (!statement && proposal.type === 'update') {
    const existing = beliefs.find(b => b.belief_id === proposal.belief_id);
    statement = existing ? existing.belief_statement : '(existing statement unchanged)';
  }

  return [
    '',
    divider,
    typeLabel,
    `"${statement}"`,
    `Confidence: ${proposal.confidence_trajectory || '—'} | Horizon: ${proposal.time_horizon || '—'}`,
    `Evidence: ${proposal.supporting_evidence || '—'}`,
    divider,
  ].join('\n');
}

async function main() {
  console.log('\n=== Newsletter Intelligence — Update Beliefs ===\n');

  const [intelligence, beliefs, context] = await Promise.all([
    getRecentIntelligence(DAYS),
    getBeliefs(),
    readContext(),
  ]);

  if (intelligence.length === 0) {
    console.log('No intelligence from the last 7 days. Run "npm run fetch" first.');
    return;
  }

  console.log(`Found ${intelligence.length} intelligence rows and ${beliefs.length} existing beliefs.`);
  console.log('Asking Gemini to propose belief updates...\n');

  let proposals;
  try {
    proposals = await proposeBeliefUpdates(context, intelligence, beliefs);
  } catch (err) {
    console.error('✗ Failed to get belief proposals:', err.message);
    process.exit(1);
  }

  if (!proposals || proposals.length === 0) {
    console.log('No belief updates proposed this week.');
    return;
  }

  console.log(`${proposals.length} proposal${proposals.length === 1 ? '' : 's'} to review:\n`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = q => new Promise(resolve => rl.question(q, resolve));

  let written = 0;
  for (const proposal of proposals) {
    console.log(formatProposal(proposal, beliefs));
    const answer = await ask('Accept? [y] [n] or type an edit to the belief statement: ');
    const trimmed = answer.trim();

    if (trimmed.toLowerCase() === 'n') {
      console.log('Skipped.');
      continue;
    }

    // Typed text replaces belief_statement; anything else is accepted as-is
    if (trimmed.toLowerCase() !== 'y') {
      proposal.belief_statement = trimmed;
    }

    if (proposal.type === 'new') {
      const { type, ...beliefData } = proposal;
      await appendBelief(beliefData);
    } else {
      const { type, belief_id, ...changedFields } = proposal;
      await updateBelief(belief_id, changedFields);
    }

    console.log('✓ Saved.');
    written++;
  }

  rl.close();

  if (written > 0) {
    console.log('\nSyncing belief statements to Context tab...');
    await syncBeliefStatement();
    console.log(`✓ ${written} belief${written === 1 ? '' : 's'} updated. Context tab synced.`);
  } else {
    console.log('\nNo beliefs were accepted. Nothing written.');
  }
}

main().catch(err => {
  console.error('\n✗ Belief update failed:', err.message);
  process.exit(1);
});
