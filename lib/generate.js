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

module.exports = { getSuggestedInsights };
