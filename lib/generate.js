'use strict';

const { GoogleGenerativeAI } = require('@google/generative-ai');

const MODEL = 'gemini-1.5-flash';

function getGenAI() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Missing GEMINI_API_KEY in .env');
  return new GoogleGenerativeAI(apiKey);
}

function parseGeminiJSON(raw, fnName) {
  const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(`${fnName}: Gemini returned invalid JSON.\nRaw: ${raw}`);
  }
}

async function getSuggestedInsights(intelligence) {
  const genAI = getGenAI();
  const model = genAI.getGenerativeModel({ model: MODEL });

  const prompt = `You are a content strategist. From the intelligence below, pick the 3 rows most likely to generate a strong, opinionated LinkedIn post for this analyst.
Return ONLY a raw JSON array of indices (e.g. [0, 3, 7]).

Intelligence:
${JSON.stringify(intelligence.map((r, i) => ({ index: i, source: r.source, pillar: r.pillar, key_insight: r.key_insight })), null, 2)}`;

  const result = await model.generateContent(prompt);
  const raw = result.response.text().trim();
  const indices = parseGeminiJSON(raw, 'getSuggestedInsights');
  return indices.map(i => intelligence[i]).filter(Boolean);
}

async function getInterviewQuestions(context, insight) {
  const genAI = getGenAI();
  const model = genAI.getGenerativeModel({ model: MODEL });

  const prompt = `You are an interviewer helping an analyst write an authentic LinkedIn post about this insight. Generate exactly 3 short, specific questions to draw out their perspective. Focus on: their take, who it matters most for, and what's missing or contrarian.
Return ONLY a raw JSON array of 3 question strings.

About the analyst:
${context.who_am_i}

Target audience: ${context.target_audience}

Insight: ${insight.key_insight} (${insight.source}, ${insight.pillar})`;

  const result = await model.generateContent(prompt);
  const raw = result.response.text().trim();
  return parseGeminiJSON(raw, 'getInterviewQuestions');
}

async function generatePosts(context, insight, questions, answers) {
  const genAI = getGenAI();
  const model = genAI.getGenerativeModel({ model: MODEL });

  if (questions.length !== answers.length) {
    throw new Error(`generatePosts: questions (${questions.length}) and answers (${answers.length}) must be the same length`);
  }

  const qa = questions.map((q, i) => `${q}: ${answers[i]}`).join('\n');

  const prompt = `You are a LinkedIn ghostwriter. Using the insight and the analyst's answers below, write:
- short_post: 1-5 punchy sentences, strong hook, no hashtags
- long_post: full LinkedIn post — hook, 3-4 body paragraphs, CTA, max 3 relevant hashtags
Return ONLY a raw JSON object with keys short_post and long_post.

About the analyst:
${context.who_am_i}

Target audience: ${context.target_audience}

Insight: ${insight.key_insight} (${insight.source}, ${insight.pillar})

Q&A:
${qa}`;

  const result = await model.generateContent(prompt);
  const raw = result.response.text().trim();
  return parseGeminiJSON(raw, 'generatePosts');
}

module.exports = { getSuggestedInsights, getInterviewQuestions, generatePosts };
