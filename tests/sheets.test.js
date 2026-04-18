'use strict';

jest.mock('googleapis');
jest.mock('dotenv/config', () => {});

afterEach(() => jest.clearAllMocks());

const { withRetry, readContext, updateContext, appendIntelligence, getRecentIntelligence, getIntelligenceByPillar, getBeliefs, appendBelief, updateBelief, syncBeliefStatement } = require('../lib/sheets');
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
    expect(updatedRow[1]).toBe('Integration beats raw model intelligence'); // belief_statement unchanged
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

// ─── Content ─────────────────────────────────────────────────────────────────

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
    expect(updatedRow[8]).toBe('Published');            // status is index 8
    expect(updatedRow[5]).toBe('My final post text');   // final_post is index 5
    expect(updatedRow[1]).toBe('What did you learn from migrating to AI?'); // question unchanged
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

  it('throws if data contains invalid column names', async () => {
    await expect(updateContent(2, { status: 'Published', nonexistent_column: 'x' }))
      .rejects.toThrow('updateContent: invalid columns: nonexistent_column');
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
