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

module.exports = {
  withRetry,
  readContext, updateContext,
  appendIntelligence, getRecentIntelligence, getIntelligenceByPillar,
};
