'use strict';

jest.mock('googleapis');
jest.mock('dotenv/config', () => {});

afterEach(() => jest.clearAllMocks());

const { withRetry, readContext, updateContext, appendIntelligence, getRecentIntelligence, getIntelligenceByPillar } = require('../lib/sheets');
const { google } = require('googleapis');

describe('withRetry', () => {
  it('returns result on first success', async () => {
    const fn = jest.fn().mockResolvedValue('ok');
    const result = await withRetry(fn);
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries on 429 and succeeds on second attempt', async () => {
    const error429 = { status: 429 };
    const fn = jest.fn()
      .mockRejectedValueOnce(error429)
      .mockResolvedValue('ok');
    const result = await withRetry(fn, { baseDelayMs: 0 });
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('throws after 3 failed attempts', async () => {
    const error429 = { status: 429 };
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

  it('writes existing keys to their correct row indices', async () => {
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
            { range: 'Context!A2:B2', values: [['who_am_i', 'Natasha']] },
            { range: 'Context!A3:B3', values: [['target_audience', 'PMs']] },
          ]),
        }),
      })
    );
  });

  it('assigns sequential rows to multiple new keys on a fresh sheet', async () => {
    const batchUpdate = jest.fn().mockResolvedValue({});
    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: { values: [['Key', 'Value']] }, // header only — no data rows
          }),
          batchUpdate,
        },
      },
    });

    await updateContext({ who_am_i: 'Natasha', target_audience: 'PMs', last_updated: '2026-04-17' });

    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        requestBody: expect.objectContaining({
          data: expect.arrayContaining([
            { range: 'Context!A2:B2', values: [['who_am_i', 'Natasha']] },
            { range: 'Context!A3:B3', values: [['target_audience', 'PMs']] },
            { range: 'Context!A4:B4', values: [['last_updated', '2026-04-17']] },
          ]),
        }),
      })
    );
  });
});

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

  it('includes rows dated exactly on the cutoff day', async () => {
    const cutoffDate = new Date();
    cutoffDate.setUTCDate(cutoffDate.getUTCDate() - 7);
    const cutoffStr = cutoffDate.toISOString().split('T')[0];

    google.sheets = jest.fn().mockReturnValue({
      spreadsheets: {
        values: {
          get: jest.fn().mockResolvedValue({
            data: {
              values: [
                INTEL_HEADERS,
                Object.values(makeIntelRow({ date: cutoffStr })),
              ],
            },
          }),
        },
      },
    });

    const rows = await getRecentIntelligence(7);
    expect(rows).toHaveLength(1);
    expect(rows[0].date).toBe(cutoffStr);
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
