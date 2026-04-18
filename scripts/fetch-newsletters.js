'use strict';

require('dotenv/config');
const { readContext, appendIntelligence } = require('../lib/sheets');
const { getGmailClient, fetchNewsletters } = require('../lib/gmail');
const { cleanBody } = require('../lib/clean');
const { analyseNewsletter } = require('../lib/analyse');

// ─── Configure your newsletter sources here ───────────────────────────────────
// Replace sender addresses with the exact From: addresses in your Gmail inbox.
const SOURCES = [
  { sender: 'newsletter@bensbites.co',  pillar: 'Signal'   },
  { sender: 'lenny@substack.com',        pillar: 'Strategy' },
  { sender: 'newsletter@taaft.com',      pillar: 'Signal'   },
  // { sender: 'sender@domain.com',      pillar: 'Market'   },
];
// ─────────────────────────────────────────────────────────────────────────────

const DAYS = 7;

async function main() {
  console.log('\n=== Newsletter Intelligence — Fetch & Analyse ===\n');

  console.log('Loading context from Sheets...');
  const context = await readContext();

  console.log('Authenticating Gmail...');
  const gmailClient = await getGmailClient();

  console.log(`Fetching newsletters from the last ${DAYS} days...\n`);
  const emails = await fetchNewsletters(gmailClient, SOURCES, DAYS);

  if (emails.length === 0) {
    console.log('No newsletters found. Check your SOURCES sender addresses or try a wider date range.');
    return;
  }

  let processed = 0;
  for (const email of emails) {
    try {
      const clean_body = cleanBody(email.rawBody);

      const { key_insight, analysis, signal_strength } = await analyseNewsletter(context, {
        pillar: email.pillar,
        subject: email.subject,
        clean_body,
      });

      await appendIntelligence([{
        date: email.date,
        source: email.sender,
        subject: email.subject,
        pillar: email.pillar,
        clean_body,
        key_insight,
        analysis,
        signal_strength,
      }]);

      console.log(`✓ [${email.pillar}] ${email.sender} — ${email.subject}`);
      processed++;
    } catch (err) {
      console.warn(`⚠ Skipped "${email.subject}" (${email.sender}): ${err.message}`);
    }
  }

  console.log(`\n${processed} of ${emails.length} newsletter${emails.length === 1 ? '' : 's'} processed.`);
  if (processed > 0) {
    console.log('Next: run "npm run update-beliefs" to review belief updates.');
  }
}

main().catch(err => {
  console.error('\n✗ Pipeline failed:', err.message);
  process.exit(1);
});
