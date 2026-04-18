'use strict';

jest.mock('@google/generative-ai');

process.env.GEMINI_API_KEY = 'test-key';

afterEach(() => jest.clearAllMocks());

const { GoogleGenerativeAI } = require('@google/generative-ai');
const { getSuggestedInsights, getInterviewQuestions, generatePosts } = require('../lib/generate');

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

const CONTEXT = { who_am_i: 'Senior PM at AI startup', target_audience: 'Product leaders' };
const INSIGHT = INTELLIGENCE[0];

describe('getInterviewQuestions', () => {
  it('returns array of 3 question strings', async () => {
    const questions = ['What is your take?', 'Who does this matter to?', 'What is the contrarian view?'];
    mockGemini(JSON.stringify(questions));
    const result = await getInterviewQuestions(CONTEXT, INSIGHT);
    expect(result).toEqual(questions);
  });

  it('throws with raw response on invalid JSON', async () => {
    mockGemini('bad response');
    await expect(getInterviewQuestions(CONTEXT, INSIGHT))
      .rejects.toThrow('getInterviewQuestions: Gemini returned invalid JSON');
  });
});

describe('generatePosts', () => {
  it('returns short_post and long_post', async () => {
    const posts = { short_post: 'Short take.', long_post: 'Full LinkedIn post here.' };
    mockGemini(JSON.stringify(posts));
    const result = await generatePosts(
      CONTEXT,
      INSIGHT,
      ['What is your take?', 'Who does this matter to?', 'What is contrarian?'],
      ['My take is X', 'PMs', 'Nobody talks about Y']
    );
    expect(result).toEqual(posts);
  });

  it('throws with raw response on invalid JSON', async () => {
    mockGemini('bad json');
    await expect(generatePosts(CONTEXT, INSIGHT, ['Q1'], ['A1']))
      .rejects.toThrow('generatePosts: Gemini returned invalid JSON');
  });

  it('throws if questions and answers lengths differ', async () => {
    await expect(generatePosts(CONTEXT, INSIGHT, ['Q1', 'Q2'], ['A1']))
      .rejects.toThrow('generatePosts: questions (2) and answers (1)');
  });
});
