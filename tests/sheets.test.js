'use strict';

jest.mock('googleapis');
jest.mock('dotenv/config', () => {});

afterEach(() => jest.clearAllMocks());

const { withRetry } = require('../lib/sheets');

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
