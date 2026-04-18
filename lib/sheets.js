'use strict';

require('dotenv/config');
const { google } = require('googleapis');

// ─── Internal helpers ────────────────────────────────────────────────────────

function loadAuth() {
  const keyPath = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH;
  if (!keyPath) {
    throw new Error(
      'Missing GOOGLE_SERVICE_ACCOUNT_KEY_PATH in .env — see .env.example for setup instructions.'
    );
  }
  return new google.auth.GoogleAuth({
    keyFile: keyPath,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
}

function getSpreadsheetId() {
  const id = process.env.SPREADSHEET_ID;
  if (!id) {
    throw new Error(
      'Missing SPREADSHEET_ID in .env — see .env.example for setup instructions.'
    );
  }
  return id;
}

async function getSheetsClient() {
  const auth = loadAuth();
  return google.sheets({ version: 'v4', auth });
}

/**
 * Retries fn up to maxAttempts times on HTTP 429 (rate-limit) errors.
 * Checks both err.code and err.status to handle googleapis (GaxiosError uses .status)
 * and other HTTP clients (which use .code).
 * Uses linear back-off: attempt N waits baseDelayMs * N ms before retrying.
 * Non-429 errors are thrown immediately without retrying.
 */
async function withRetry(fn, { baseDelayMs = 1000, maxAttempts = 3 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (err.code !== 429 && err.status !== 429) throw err;
      if (attempt < maxAttempts) {
        await new Promise(r => setTimeout(r, baseDelayMs * attempt));
      }
    }
  }
  throw lastError;
}

// ─── Context ─────────────────────────────────────────────────────────────────

const CONTEXT_RANGE = 'Context!A:B';
const JSON_KEYS = ['topics', 'content_pillars'];

async function readContext() {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: CONTEXT_RANGE })
  );

  const rows = (res.data.values) || [];
  if (rows.length < 2) throw new Error('Context tab is empty — run scripts/setup.js first.');

  const ctx = {};
  for (const [key, value] of rows.slice(1)) {
    if (!key) continue;
    if (JSON_KEYS.includes(key)) {
      try {
        ctx[key] = JSON.parse(value);
      } catch {
        throw new Error(`Context tab: field '${key}' contains invalid JSON: ${value}`);
      }
    } else {
      ctx[key] = value;
    }
  }
  return ctx;
}

async function updateContext(data) {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: CONTEXT_RANGE })
  );

  const rows = (res.data.values) || [['Key', 'Value']];
  const keyToRowIndex = {};
  rows.forEach(([key], i) => { if (key) keyToRowIndex[key] = i + 1; });

  let nextNewRow = rows.length + 1;
  const updates = Object.entries(data).map(([key, value]) => {
    let rowIndex = keyToRowIndex[key];
    if (!rowIndex) {
      rowIndex = nextNewRow++;
    }
    const serialized = (typeof value === 'string') ? value : JSON.stringify(value);
    return {
      range: `Context!A${rowIndex}:B${rowIndex}`,
      values: [[key, serialized]],
    };
  });

  await withRetry(() =>
    sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: 'RAW', data: updates },
    })
  );
}

// ─── Intelligence ─────────────────────────────────────────────────────────────

const INTEL_COLUMNS = ['date', 'source', 'subject', 'pillar', 'clean_body', 'key_insight', 'analysis', 'signal_strength'];
const INTEL_RANGE = 'Intelligence!A:H';

function rowToIntel(row) {
  const obj = {};
  INTEL_COLUMNS.forEach((col, i) => { obj[col] = row[i] || ''; });
  return obj;
}

async function appendIntelligence(rows) {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const values = rows.map(row => INTEL_COLUMNS.map(col => row[col] || ''));

  await withRetry(() =>
    sheets.spreadsheets.values.append({
      spreadsheetId,
      range: INTEL_RANGE,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values },
    })
  );
}

async function getRecentIntelligence(days) {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: INTEL_RANGE })
  );

  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - days);
  cutoff.setUTCHours(0, 0, 0, 0);

  return ((res.data.values) || [])
    .slice(1)
    .map(rowToIntel)
    .filter(r => r.date && new Date(r.date) >= cutoff);
}

async function getIntelligenceByPillar(pillar) {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: INTEL_RANGE })
  );

  return ((res.data.values) || []).slice(1).map(rowToIntel).filter(r => r.pillar === pillar);
}

// ─── Beliefs ─────────────────────────────────────────────────────────────────

const BELIEF_COLUMNS = ['belief_id', 'belief_statement', 'confidence_trajectory', 'time_horizon', 'supporting_evidence', 'internal_tensions', 'origin_pillars', 'status'];
const BELIEFS_RANGE = 'Beliefs!A:H';

function rowToBelief(row) {
  const obj = {};
  BELIEF_COLUMNS.forEach((col, i) => { obj[col] = row[i] || ''; });
  return obj;
}

async function getBeliefs() {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: BELIEFS_RANGE })
  );

  return ((res.data.values) || []).slice(1).map(rowToBelief);
}

async function appendBelief(belief) {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  await withRetry(() =>
    sheets.spreadsheets.values.append({
      spreadsheetId,
      range: BELIEFS_RANGE,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [BELIEF_COLUMNS.map(col => belief[col] || '')] },
    })
  );
}

async function updateBelief(beliefId, data) {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: BELIEFS_RANGE })
  );

  const rows = (res.data.values) || [];
  const rowIndex = rows.findIndex((row, i) => i > 0 && row[0] === beliefId);
  if (rowIndex === -1) throw new Error(`Belief '${beliefId}' not found in Beliefs tab.`);

  // rowIndex is 0-based array index (0 = header); +1 converts to 1-based Sheets row number.
  const sheetRow = rowIndex + 1;
  const existing = rowToBelief(rows[rowIndex]);
  const updated = Object.assign({}, existing, data);

  await withRetry(() =>
    sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data: [{
          range: `Beliefs!A${sheetRow}:H${sheetRow}`,
          values: [BELIEF_COLUMNS.map(col => updated[col] || '')],
        }],
      },
    })
  );
}

async function syncBeliefStatement() {
  const beliefs = await getBeliefs();
  const coreBeliefs = beliefs.filter(b => b.status === 'Core Belief');
  if (coreBeliefs.length === 0) return;

  const combined = coreBeliefs.map(b => b.belief_statement).join('\n');
  await updateContext({ belief_statement: combined });
}

// ─── Content ─────────────────────────────────────────────────────────────────

const CONTENT_COLUMNS = ['date', 'question', 'answer', 'short_post', 'long_post', 'final_post', 'topic_tag', 'pillar_tag', 'status', 'priority'];
const CONTENT_RANGE = 'Content!A:J';

function rowToContent(row) {
  const obj = {};
  CONTENT_COLUMNS.forEach((col, i) => { obj[col] = row[i] || ''; });
  return obj;
}

async function appendContent(row) {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  await withRetry(() =>
    sheets.spreadsheets.values.append({
      spreadsheetId,
      range: CONTENT_RANGE,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [CONTENT_COLUMNS.map(col => row[col] || '')] },
    })
  );
}

async function updateContent(rowIndex, data) {
  const invalidKeys = Object.keys(data).filter(k => !CONTENT_COLUMNS.includes(k));
  if (invalidKeys.length > 0) throw new Error(`updateContent: invalid columns: ${invalidKeys.join(', ')}`);

  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: CONTENT_RANGE })
  );

  const rows = (res.data.values) || [];
  // rowIndex is 1-based (matches Sheets row numbers); array index is rowIndex - 1
  const sheetRowData = rows[rowIndex - 1];
  if (!sheetRowData) throw new Error(`Content row ${rowIndex} not found.`);

  const existing = rowToContent(sheetRowData);
  const updated = Object.assign({}, existing, data);

  await withRetry(() =>
    sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data: [{
          range: `Content!A${rowIndex}:J${rowIndex}`,
          values: [CONTENT_COLUMNS.map(col => updated[col] || '')],
        }],
      },
    })
  );
}

async function getRegenerateQueue() {
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: CONTENT_RANGE })
  );

  const rows = (res.data.values) || [];
  const queue = [];
  rows.forEach((row, i) => {
    if (i === 0) return; // skip header
    const content = rowToContent(row);
    if (content.status === 'regenerate') {
      queue.push({ rowIndex: i + 1, row: content }); // i+1 = 1-based Sheets row number
    }
  });
  return queue;
}

module.exports = {
  withRetry,
  readContext, updateContext,
  appendIntelligence, getRecentIntelligence, getIntelligenceByPillar,
  getBeliefs, appendBelief, updateBelief, syncBeliefStatement,
  appendContent, updateContent, getRegenerateQueue,
};
