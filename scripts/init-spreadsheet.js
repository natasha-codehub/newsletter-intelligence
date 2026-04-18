'use strict';

require('dotenv/config');
const { google } = require('googleapis');

async function main() {
  if (!process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH || !process.env.SPREADSHEET_ID) {
    console.error('✗ Missing .env variables. Copy .env.example to .env and fill in your values.');
    process.exit(1);
  }

  const auth = new google.auth.GoogleAuth({
    keyFile: process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = process.env.SPREADSHEET_ID;

  const headers = [
    { range: 'Context!A1:B1',      values: [['Key', 'Value']] },
    { range: 'Intelligence!A1:H1', values: [['date', 'source', 'subject', 'pillar', 'clean_body', 'key_insight', 'analysis', 'signal_strength']] },
    { range: 'Beliefs!A1:H1',      values: [['belief_id', 'belief_statement', 'confidence_trajectory', 'time_horizon', 'supporting_evidence', 'internal_tensions', 'origin_pillars', 'status']] },
    { range: 'Content!A1:J1',      values: [['date', 'question', 'answer', 'short_post', 'long_post', 'final_post', 'topic_tag', 'pillar_tag', 'status', 'priority']] },
  ];

  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: { valueInputOption: 'RAW', data: headers },
  });

  console.log('✓ Headers written to Context, Intelligence, Beliefs, and Content tabs.');
  console.log('Next: run "npm run setup" to write your profile to the Context tab.');
}

main().catch(err => {
  console.error('✗ Failed:', err.message);
  process.exit(1);
});
