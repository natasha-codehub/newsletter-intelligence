'use strict';

jest.mock('@google/generative-ai');

process.env.GEMINI_API_KEY = 'test-key';

afterEach(() => jest.clearAllMocks());

const { GoogleGenerativeAI } = require('@google/generative-ai');
const { getSuggestedInsights } = require('../lib/generate');

function mockGemini(responseText) {
  const mockGenerateContent = jest.fn().mockResolvedValue({
    response: { text: () => responseText },
  });
  GoogleGenerativeAI.mockImplementation(() => ({
    getGenerativeModel: () => ({ generateContent: mockGenerateContent }),
  }));
  return mockGenerateContent;
}

const INTELLIGENCE = [
  { source: 'TLDR AI', pillar: 'Signal', key_insight: 'GPT-5 released' },
  { source: 'Lenny', pillar: 'Strategy', key_insight: 'PLG is dead' },
  { source: 'The Diff', pillar: 'Market', key_insight: 'Fintech moats weaken' },
];

describe('getSuggestedInsights', () => {
  it('returns insight objects resolved from Gemini indices', async () => {
    mockGemini('[0, 2]');
    const result = await getSuggestedInsights(INTELLIGENCE);
    expect(result).toEqual([INTELLIGENCE[0], INTELLIGENCE[2]]);
  });

  it('throws with raw response on invalid JSON', async () => {
    mockGemini('not json');
    await expect(getSuggestedInsights(INTELLIGENCE))
      .rejects.toThrow('getSuggestedInsights: Gemini returned invalid JSON');
  });
});
