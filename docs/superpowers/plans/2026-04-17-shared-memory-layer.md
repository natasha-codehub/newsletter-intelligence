# Shared Memory Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the `lib/sheets.js` module and `scripts/setup.js` that form the data foundation for the newsletter intelligence system — a Google Spreadsheet with 4 tabs (Context, Intelligence, Beliefs, Content) accessed through a single clean Node.js module.

**Architecture:** A thin wrapper around the Google Sheets API v4 authenticated via Service Account. All data transformation (row arrays ↔ plain objects) happens inside `lib/sheets.js` so callers work with clean JS objects. A retry wrapper handles rate limit errors transparently. CommonJS (`require`) is used throughout for straightforward Jest mocking.

**Tech Stack:** Node.js 18+, `googleapis` ^144.0.0, `dotenv` ^16.0.0, `jest` ^29 (dev), `readline` (built-in, for setup prompts)

---

## File Map

| File | Purpose |
|------|---------|
| `package.json` | Project config, scripts, dependencies |
| `.gitignore` | Excludes `.env`, `secrets/`, `node_modules/` |
| `.env.example` | Template showing required env vars |
| `lib/sheets.js` | Single Sheets API module — all 11 public functions |
| `scripts/setup.js` | Interactive CLI to write initial Context tab |
| `scripts/init-spreadsheet.js` | One-time script to write header rows to all 4 tabs |
| `tests/sheets.test.js` | Unit tests for all `lib/sheets.js` functions (mocked API) |

---

## Task 1: Project scaffold

**Files:**
- Create: `package.json`
- Create: `.gitignore`
- Create: `.env.example`
- Create: `secrets/.gitkeep`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "newsletter-intelligence",
  "version": "1.0.0",
  "scripts": {
    "setup": "node scripts/setup.js",
    "init-spreadsheet": "node scripts/init-spreadsheet.js",
    "test": "jest"
  },
  "dependencies": {
    "dotenv": "^16.0.0",
    "googleapis": "^144.0.0"
  },
  "devDependencies": {
    "jest": "^29.0.0"
  }
}
```

- [ ] **Step 2: Create .gitignore**

```
.env
secrets/
node_modules/
```

- [ ] **Step 3: Create .env.example**

```
# Path to your Google Service Account JSON key file
GOOGLE_SERVICE_ACCOUNT_KEY_PATH=./secrets/service-account.json

# The ID from your Google Spreadsheet URL:
# https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit
SPREADSHEET_ID=your-spreadsheet-id-here
```

- [ ] **Step 4: Create secrets directory**

```bash
mkdir -p secrets
touch secrets/.gitkeep
```

- [ ] **Step 5: Install dependencies**

```bash
npm install
```

Expected: `node_modules/` created, no errors.

- [ ] **Step 6: Commit**

```bash
git add package.json .gitignore .env.example secrets/.gitkeep
git commit -m "chore: scaffold project with dependencies"
```

---

## Task 2: Auth + base client + retry wrapper

**Files:**
- Create: `lib/sheets.js`
- Create: `tests/sheets.test.js`

Builds the internal plumbing. No public functions yet — just the auth helper, the Sheets client factory, and the retry wrapper used by every function in later tasks.

- [ ] **Step 1: Write the failing test for withRetry**

Create `tests/sheets.test.js`:

```js
'use strict';

jest.mock('googleapis');
jest.mock('dotenv/config', () => {});

const { withRetry } = require('../lib/sheets');

describe('withRetry', () => {
  it('returns result on first success', async () => {
    const fn = jest.fn().mockResolvedValue('ok');
    const result = await withRetry(fn);
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries on 429 and succeeds on second attempt', async () => {
    const error429 = { code: 429 };
    const fn = jest.fn()
      .mockRejectedValueOnce(error429)
      .mockResolvedValue('ok');
    const result = await withRetry(fn, { baseDelayMs: 0 });
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('throws after 3 failed attempts', async () => {
    const error429 = { code: 429 };
    const fn = jest.fn().mockRejectedValue(error429);
    await expect(withRetry(fn, { baseDelayMs: 0 })).rejects.toEqual(error429);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('does not retry on non-429 errors', async () => {
    const error500 = { code: 500, message: 'Server error' };
    const fn = jest.fn().mockRejectedValue(error500);
    await expect(withRetry(fn, { baseDelayMs: 0 })).rejects.toEqual(error500);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npm test -- --testPathPattern=sheets
```

Expected: FAIL — `Cannot find module '../lib/sheets'`.

- [ ] **Step 3: Create lib/sheets.js with auth + retry**

```js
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

async function withRetry(fn, { baseDelayMs = 1000, maxAttempts = 3 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (err.code !== 429) throw err;
      if (attempt < maxAttempts) {
        await new Promise(r => setTimeout(r, baseDelayMs * attempt));
      }
    }
  }
  throw lastError;
}

module.exports = { withRetry };
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- --testPathPattern=sheets
```

Expected: All 4 `withRetry` tests PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/sheets.js tests/sheets.test.js
git commit -m "feat: add sheets module foundation with retry wrapper"
```

---

## Task 3: Context tab functions

**Files:**
- Modify: `lib/sheets.js`
- Modify: `tests/sheets.test.js`

The Context tab is a key-value store. Row 1 is a header (`Key`, `Value`). Rows 2+ are key-value pairs, one per field. `topics` and `content_pillars` are stored as JSON strings and parsed on read.

- [ ] **Step 1: Write failing tests for readContext and updateContext**

Add to `tests/sheets.test.js` (after the withRetry tests):

```js
const { readContext, updateContext } = require('../lib/sheets');
const { google } = require('googleapis');

describe('readContext', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('parses key-value rows into a plain object, JSON-parsing array fields', async () => {
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: {
              values: [
                ['Key', 'Value'],
                ['who_am_i', 'Natasha Agarwal, Senior PM'],
                ['target_audience', 'PMs and tech leaders'],
                ['topics', '["AI","Product strategy"]'],
                ['content_pillars', '["AISignalvsNoise","AIProductStrategy&Tradeoffs"]'],
                ['belief_statement', 'Integration beats raw intelligence'],
                ['last_updated', '2026-04-17'],
              ],
            },
          }),
        },
      },
    });

    const ctx = await readContext();
    expect(ctx.who_am_i).toBe('Natasha Agarwal, Senior PM');
    expect(ctx.topics).toEqual(['AI', 'Product strategy']);
    expect(ctx.content_pillars).toEqual(['AISignalvsNoise', 'AIProductStrategy&Tradeoffs']);
    expect(ctx.belief_statement).toBe('Integration beats raw intelligence');
  });

  it('throws a clear error if Context tab is empty', async () => {
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({ data: { values: [] } }),
        },
      },
    });
    await expect(readContext()).rejects.toThrow('Context tab is empty');
  });
});

describe('updateContext', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('reads existing rows then writes each key-value pair at its row index', async () => {
    const batchUpdate = jest.fn().mockResolvedValue({});
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: {
              values: [
                ['Key', 'Value'],
                ['who_am_i', 'Old value'],
                ['target_audience', 'Old audience'],
              ],
            },
          }),
          batchUpdate,
        },
      },
    });

    await updateContext({ who_am_i: 'Natasha', target_audience: 'PMs' });

    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({
          data: expect.arrayContaining([
            expect.objectContaining({ values: [['who_am_i', 'Natasha']] }),
            expect.objectContaining({ values: [['target_audience', 'PMs']] }),
          ]),
        }),
      })
    );
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npm test -- --testPathPattern=sheets
```

Expected: FAIL — `readContext` and `updateContext` are not exported.

- [ ] **Step 3: Add readContext and updateContext to lib/sheets.js**

Add after the `withRetry` definition, before `module.exports`:

```js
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
    ctx[key] = JSON_KEYS.includes(key) ? JSON.parse(value) : value;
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

  const updates = Object.entries(data).map(([key, value]) => {
    const rowIndex = keyToRowIndex[key] || (rows.length + 1);
    const serialized = Array.isArray(value) ? JSON.stringify(value) : String(value);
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
```

Update `module.exports` at the bottom of `lib/sheets.js`:

```js
module.exports = { withRetry, readContext, updateContext };
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npm test -- --testPathPattern=sheets
```

Expected: All 7 tests (4 withRetry + 3 Context) PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/sheets.js tests/sheets.test.js
git commit -m "feat: add readContext and updateContext"
```

---

## Task 4: Intelligence tab functions

**Files:**
- Modify: `lib/sheets.js`
- Modify: `tests/sheets.test.js`

Intelligence tab column order (A→H): `date, source, subject, pillar, clean_body, key_insight, analysis, signal_strength`

- [ ] **Step 1: Write failing tests**

Add to `tests/sheets.test.js`:

```js
const { appendIntelligence, getRecentIntelligence, getIntelligenceByPillar } = require('../lib/sheets');

const INTEL_HEADERS = ['date', 'source', 'subject', 'pillar', 'clean_body', 'key_insight', 'analysis', 'signal_strength'];

const makeIntelRow = (overrides = {}) => ({
  date: '2026-04-17',
  source: "Ben's Bites",
  subject: 'AI roundup',
  pillar: 'Signal',
  clean_body: 'Content here',
  key_insight: 'Models are commoditising fast',
  analysis: JSON.stringify({ idea_clusters: ['commoditisation'] }),
  signal_strength: 'Strong Signal',
  ...overrides,
});

describe('appendIntelligence', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('appends rows with correct column order', async () => {
    const append = jest.fn().mockResolvedValue({});
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: { values: { append } },
    });

    await appendIntelligence([makeIntelRow()]);

    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        range: 'Intelligence!A:H',
        requestBody: {
          values: [[
            '2026-04-17', "Ben's Bites", 'AI roundup', 'Signal',
            'Content here', 'Models are commoditising fast',
            JSON.stringify({ idea_clusters: ['commoditisation'] }),
            'Strong Signal',
          ]],
        },
      })
    );
  });
});

describe('getRecentIntelligence', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('returns only rows within the last N days', async () => {
    const today = new Date().toISOString().split('T')[0];
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: {
              values: [
                INTEL_HEADERS,
                Object.values(makeIntelRow({ date: today })),
                Object.values(makeIntelRow({ date: '2020-01-01' })),
              ],
            },
          }),
        },
      },
    });

    const rows = await getRecentIntelligence(7);
    expect(rows).toHaveLength(1);
    expect(rows[0].date).toBe(today);
  });
});

describe('getIntelligenceByPillar', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('returns only rows matching the given pillar', async () => {
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: {
              values: [
                INTEL_HEADERS,
                Object.values(makeIntelRow({ pillar: 'Signal' })),
                Object.values(makeIntelRow({ pillar: 'Strategy' })),
                Object.values(makeIntelRow({ pillar: 'Signal' })),
              ],
            },
          }),
        },
      },
    });

    const rows = await getIntelligenceByPillar('Signal');
    expect(rows).toHaveLength(2);
    expect(rows.every(r => r.pillar === 'Signal')).toBe(true);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npm test -- --testPathPattern=sheets
```

Expected: FAIL — Intelligence functions not exported.

- [ ] **Step 3: Add Intelligence functions to lib/sheets.js**

Add after the `updateContext` function:

```js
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
  cutoff.setDate(cutoff.getDate() - days);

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
```

Update `module.exports`:

```js
module.exports = {
  withRetry,
  readContext, updateContext,
  appendIntelligence, getRecentIntelligence, getIntelligenceByPillar,
};
```

- [ ] **Step 4: Run tests**

```bash
npm test -- --testPathPattern=sheets
```

Expected: All 10 tests PASS (4 withRetry + 3 Context + 3 Intelligence).

- [ ] **Step 5: Commit**

```bash
git add lib/sheets.js tests/sheets.test.js
git commit -m "feat: add Intelligence tab functions"
```

---

## Task 5: Beliefs tab functions + syncBeliefStatement

**Files:**
- Modify: `lib/sheets.js`
- Modify: `tests/sheets.test.js`

Beliefs tab column order (A→H): `belief_id, belief_statement, confidence_trajectory, time_horizon, supporting_evidence, internal_tensions, origin_pillars, status`

- [ ] **Step 1: Write failing tests**

Add to `tests/sheets.test.js`:

```js
const { getBeliefs, appendBelief, updateBelief, syncBeliefStatement } = require('../lib/sheets');

const BELIEF_HEADERS = ['belief_id', 'belief_statement', 'confidence_trajectory', 'time_horizon', 'supporting_evidence', 'internal_tensions', 'origin_pillars', 'status'];

const makeBelief = (overrides = {}) => ({
  belief_id: 'integration-beats-raw-intelligence',
  belief_statement: 'Integration beats raw model intelligence',
  confidence_trajectory: 'Strengthening',
  time_horizon: 'Enduring',
  supporting_evidence: "Ben's Bites 2026-04-10",
  internal_tensions: 'GPT-5 may close the gap',
  origin_pillars: 'Signal',
  status: 'Core Belief',
  ...overrides,
});

describe('getBeliefs', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('returns all belief rows as objects', async () => {
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: { values: [BELIEF_HEADERS, Object.values(makeBelief())] },
          }),
        },
      },
    });

    const beliefs = await getBeliefs();
    expect(beliefs).toHaveLength(1);
    expect(beliefs[0].belief_id).toBe('integration-beats-raw-intelligence');
    expect(beliefs[0].status).toBe('Core Belief');
  });
});

describe('appendBelief', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('appends a belief row in correct column order', async () => {
    const append = jest.fn().mockResolvedValue({});
    google.sheets = jest.fn().mockReturnValue({ spreadsheets: { values: { append } } });

    await appendBelief(makeBelief());

    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        range: 'Beliefs!A:H',
        requestBody: {
          values: [[
            'integration-beats-raw-intelligence',
            'Integration beats raw model intelligence',
            'Strengthening', 'Enduring',
            "Ben's Bites 2026-04-10",
            'GPT-5 may close the gap',
            'Signal', 'Core Belief',
          ]],
        },
      })
    );
  });
});

describe('updateBelief', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('updates only the specified fields on the matching row', async () => {
    const batchUpdate = jest.fn().mockResolvedValue({});
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: { values: [BELIEF_HEADERS, Object.values(makeBelief())] },
          }),
          batchUpdate,
        },
      },
    });

    await updateBelief('integration-beats-raw-intelligence', { status: 'Archived' });

    const calledWith = batchUpdate.mock.calls[0][0];
    const updatedRow = calledWith.requestBody.data[0].values[0];
    // status is column index 7 (0-based)
    expect(updatedRow[7]).toBe('Archived');
  });

  it('throws if belief_id not found', async () => {
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: { values: [BELIEF_HEADERS] },
          }),
        },
      },
    });

    await expect(updateBelief('nonexistent-id', { status: 'Archived' }))
      .rejects.toThrow("Belief 'nonexistent-id' not found");
  });
});

describe('syncBeliefStatement', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('joins Core Belief statements and writes to Context belief_statement', async () => {
    const batchUpdate = jest.fn().mockResolvedValue({});
    // get is called twice: once by getBeliefs, once by updateContext
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn()
            .mockResolvedValueOnce({
              data: {
                values: [
                  BELIEF_HEADERS,
                  Object.values(makeBelief({ belief_statement: 'Belief one', status: 'Core Belief' })),
                  Object.values(makeBelief({ belief_id: 'b2', belief_statement: 'Belief two', status: 'Core Belief' })),
                  Object.values(makeBelief({ belief_id: 'b3', belief_statement: 'Belief three', status: 'Forming' })),
                ],
              },
            })
            .mockResolvedValueOnce({
              data: { values: [['Key', 'Value'], ['belief_statement', 'old value']] },
            }),
          batchUpdate,
        },
      },
    });

    await syncBeliefStatement();

    const calledWith = batchUpdate.mock.calls[0][0];
    const beliefUpdate = calledWith.requestBody.data.find(d => d.values[0][0] === 'belief_statement');
    expect(beliefUpdate.values[0][1]).toBe('Belief one\nBelief two');
  });

  it('does not update Context if no Core Beliefs exist', async () => {
    const batchUpdate = jest.fn();
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: { values: [BELIEF_HEADERS, Object.values(makeBelief({ status: 'Forming' }))] },
          }),
          batchUpdate,
        },
      },
    });

    await syncBeliefStatement();
    expect(batchUpdate).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npm test -- --testPathPattern=sheets
```

Expected: FAIL — Beliefs functions not exported.

- [ ] **Step 3: Add Beliefs functions to lib/sheets.js**

Add after the Intelligence functions:

```js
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
```

Update `module.exports`:

```js
module.exports = {
  withRetry,
  readContext, updateContext,
  appendIntelligence, getRecentIntelligence, getIntelligenceByPillar,
  getBeliefs, appendBelief, updateBelief, syncBeliefStatement,
};
```

- [ ] **Step 4: Run tests**

```bash
npm test -- --testPathPattern=sheets
```

Expected: All 17 tests PASS (4 + 3 + 3 + 5 + 2 = 17).

- [ ] **Step 5: Commit**

```bash
git add lib/sheets.js tests/sheets.test.js
git commit -m "feat: add Beliefs tab functions and syncBeliefStatement"
```

---

## Task 6: Content tab functions

**Files:**
- Modify: `lib/sheets.js`
- Modify: `tests/sheets.test.js`

Content tab column order (A→J): `date, question, answer, short_post, long_post, final_post, topic_tag, pillar_tag, status, priority`

- [ ] **Step 1: Write failing tests**

Add to `tests/sheets.test.js`:

```js
const { appendContent, updateContent, getRegenerateQueue } = require('../lib/sheets');

const CONTENT_HEADERS = ['date', 'question', 'answer', 'short_post', 'long_post', 'final_post', 'topic_tag', 'pillar_tag', 'status', 'priority'];

const makeContent = (overrides = {}) => ({
  date: '2026-04-17',
  question: 'What did you learn from migrating to AI?',
  answer: 'The hard part is not the model, it is the data.',
  short_post: 'The hard part of AI is data, not models.',
  long_post: 'Everyone talks about picking the right model...',
  final_post: '',
  topic_tag: 'AI in Products',
  pillar_tag: 'AISignalvsNoise',
  status: 'Review',
  priority: 'Normal',
  ...overrides,
});

describe('appendContent', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('appends a content row in correct column order', async () => {
    const append = jest.fn().mockResolvedValue({});
    google.sheets = jest.fn().mockReturnValue({ spreadsheets: { values: { append } } });

    await appendContent(makeContent());

    expect(append).toHaveBeenCalledWith(
      expect.objectContaining({
        range: 'Content!A:J',
        requestBody: {
          values: [[
            '2026-04-17',
            'What did you learn from migrating to AI?',
            'The hard part is not the model, it is the data.',
            'The hard part of AI is data, not models.',
            'Everyone talks about picking the right model...',
            '',
            'AI in Products', 'AISignalvsNoise', 'Review', 'Normal',
          ]],
        },
      })
    );
  });
});

describe('updateContent', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('merges new fields with existing row and writes back at correct row index', async () => {
    const batchUpdate = jest.fn().mockResolvedValue({});
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: { values: [CONTENT_HEADERS, Object.values(makeContent())] },
          }),
          batchUpdate,
        },
      },
    });

    await updateContent(2, { status: 'Published', final_post: 'My final post text' });

    const calledWith = batchUpdate.mock.calls[0][0];
    const updatedRow = calledWith.requestBody.data[0].values[0];
    expect(calledWith.requestBody.data[0].range).toBe('Content!A2:J2');
    expect(updatedRow[8]).toBe('Published');   // status is index 8
    expect(updatedRow[5]).toBe('My final post text'); // final_post is index 5
  });

  it('throws if row index does not exist', async () => {
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: { values: [CONTENT_HEADERS] },
          }),
        },
      },
    });

    await expect(updateContent(99, { status: 'Published' }))
      .rejects.toThrow('Content row 99 not found');
  });
});

describe('getRegenerateQueue', () => {
  beforeEach(() => {
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH = './secrets/fake.json';
    process.env.SPREADSHEET_ID = 'fake-id';
    google.auth = { GoogleAuth: jest.fn().mockReturnValue({}) };
  });

  it('returns rows with status regenerate, including their 1-based rowIndex', async () => {
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: {
              values: [
                CONTENT_HEADERS,
                Object.values(makeContent({ status: 'Review' })),      // sheet row 2
                Object.values(makeContent({ status: 'regenerate' })),  // sheet row 3
                Object.values(makeContent({ status: 'Published' })),   // sheet row 4
                Object.values(makeContent({ status: 'regenerate' })),  // sheet row 5
              ],
            },
          }),
        },
      },
    });

    const queue = await getRegenerateQueue();
    expect(queue).toHaveLength(2);
    expect(queue[0].rowIndex).toBe(3);
    expect(queue[1].rowIndex).toBe(5);
    expect(queue.every(r => r.row.status === 'regenerate')).toBe(true);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npm test -- --testPathPattern=sheets
```

Expected: FAIL — Content functions not exported.

- [ ] **Step 3: Add Content functions to lib/sheets.js**

Add after the Beliefs functions:

```js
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
  const sheets = await getSheetsClient();
  const spreadsheetId = getSpreadsheetId();

  const res = await withRetry(() =>
    sheets.spreadsheets.values.get({ spreadsheetId, range: CONTENT_RANGE })
  );

  const rows = (res.data.values) || [];
  const sheetRowData = rows[rowIndex - 1]; // rowIndex is 1-based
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
      queue.push({ rowIndex: i + 1, row: content }); // 1-based sheet row
    }
  });
  return queue;
}
```

Update `module.exports` to the final complete export:

```js
module.exports = {
  withRetry,
  readContext, updateContext,
  appendIntelligence, getRecentIntelligence, getIntelligenceByPillar,
  getBeliefs, appendBelief, updateBelief, syncBeliefStatement,
  appendContent, updateContent, getRegenerateQueue,
};
```

- [ ] **Step 4: Run full test suite**

```bash
npm test
```

Expected: All 22 tests PASS (4 withRetry + 3 Context + 3 Intelligence + 5 Beliefs + 4 Content + 3 getRegenerateQueue = 22). Zero failures.

- [ ] **Step 5: Commit**

```bash
git add lib/sheets.js tests/sheets.test.js
git commit -m "feat: add Content tab functions — lib/sheets.js complete"
```

---

## Task 7: setup.js script

**Files:**
- Create: `scripts/setup.js`

Interactive CLI to write your profile to the Context tab. Run once to initialise, re-run any time to update.

- [ ] **Step 1: Create scripts/setup.js**

```js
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
```

- [ ] **Step 2: Verify syntax**

```bash
node --check scripts/setup.js
```

Expected: No output (no syntax errors).

- [ ] **Step 3: Commit**

```bash
git add scripts/setup.js
git commit -m "feat: add interactive setup script"
```

---

## Task 8: init-spreadsheet.js script

**Files:**
- Create: `scripts/init-spreadsheet.js`

One-time script that writes header rows to all 4 tabs. Run once after creating the Google Spreadsheet.

- [ ] **Step 1: Create scripts/init-spreadsheet.js**

```js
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
```

- [ ] **Step 2: Verify syntax**

```bash
node --check scripts/init-spreadsheet.js
```

Expected: No output.

- [ ] **Step 3: Run final full test suite**

```bash
npm test
```

Expected: 22 tests, all PASS.

- [ ] **Step 4: Commit**

```bash
git add scripts/init-spreadsheet.js
git commit -m "feat: add init-spreadsheet script for one-time header setup"
```

---

## Task 9: README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Create README.md**

```markdown
# Newsletter Intelligence

Automated newsletter analysis and LinkedIn content generation. Built in Node.js, powered by Google Gemini, backed by Google Sheets.

## One-Time Setup

### 1. Google Cloud credentials

1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Create a project → Enable **Google Sheets API**
3. Create a **Service Account** → Actions → Manage Keys → Add Key → JSON → save to `secrets/service-account.json`
4. Create a new Google Spreadsheet called **"Natasha's Intelligence"** with 4 tabs: `Context`, `Intelligence`, `Beliefs`, `Content`
5. Share the spreadsheet with the Service Account email (from `client_email` in the JSON) as **Editor**

### 2. Environment

\`\`\`bash
cp .env.example .env
# Edit .env: add SPREADSHEET_ID (from the spreadsheet URL) and confirm GOOGLE_SERVICE_ACCOUNT_KEY_PATH
\`\`\`

### 3. Install and initialise

\`\`\`bash
npm install
npm run init-spreadsheet   # writes header rows to all 4 tabs (run once)
npm run setup              # writes your profile to the Context tab
\`\`\`

## Scripts

| Command | What it does |
|---------|-------------|
| `npm run setup` | Write/update your profile in the Context tab |
| `npm run init-spreadsheet` | Write header rows to all 4 tabs (one-time) |
| `npm test` | Run unit tests |

## Structure

\`\`\`
lib/sheets.js                ← Google Sheets client (11 functions, used by all scripts)
scripts/setup.js             ← Interactive profile setup
scripts/init-spreadsheet.js ← One-time header initialisation
tests/sheets.test.js        ← 22 unit tests
\`\`\`
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: add README with setup instructions"
```

---

## One-Time Manual Setup Checklist

Complete before running any script for the first time:

- [ ] Go to [console.cloud.google.com](https://console.cloud.google.com) → create a project
- [ ] Enable **Google Sheets API**
- [ ] Create a **Service Account** → Add Key → JSON → save to `secrets/service-account.json`
- [ ] Create a Google Spreadsheet named **"Natasha's Intelligence"**
- [ ] Add 4 tabs: `Context`, `Intelligence`, `Beliefs`, `Content`
- [ ] Share spreadsheet with the `client_email` from the JSON key as **Editor**
- [ ] Copy `.env.example` → `.env`, fill in `SPREADSHEET_ID` and confirm `GOOGLE_SERVICE_ACCOUNT_KEY_PATH`
- [ ] `npm run init-spreadsheet`
- [ ] `npm run setup`
