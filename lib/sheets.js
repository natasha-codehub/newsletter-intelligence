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

module.exports = { withRetry };
