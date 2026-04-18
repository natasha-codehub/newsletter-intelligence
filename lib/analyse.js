'use strict';

const { GoogleGenerativeAI } = require('@google/generative-ai');

const MODEL = 'gemini-1.5-flash';

function getGenAI() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Missing GEMINI_API_KEY in .env — get your key from https://aistudio.google.com/app/apikey'
    );
  }
  return new GoogleGenerativeAI(apiKey);
}

const PILLAR_PROMPTS = {
  Signal: `You are an expert analyst. Analyse this newsletter for AI signals and patterns.
Return ONLY a raw JSON object (no markdown, no code fences) with this exact shape:
{
  "key_insight": "one sentence — the single most important takeaway",
  "signal_strength": "Noise | Weak Signal | Strong Signal",
  "analysis": {
    "idea_clusters": ["recurring themes identified"],
    "repeated_patterns": ["patterns appearing across multiple items"],
    "contradictions": ["conflicting claims or tensions"],
    "emerging_povs": ["new perspectives emerging in the field"],
    "mental_models": ["frameworks or models referenced"],
    "strong_opinions": ["confident takes with clear reasoning"],
    "weak_areas": ["topics with thin coverage or unclear thinking"]
  }
}`,

  // signal_strength is intentionally blank for Strategy and Market pillars —
  // it is only meaningful for the Signal pillar where noise vs. signal classification applies.
  Strategy: `You are an expert product strategist. Analyse this newsletter for product strategy insights.
Return ONLY a raw JSON object (no markdown, no code fences) with this exact shape:
{
  "key_insight": "one sentence — the single most important strategic takeaway",
  "signal_strength": "",
  "analysis": {
    "core_problem": "the central problem being addressed",
    "user_segment": "who this is for",
    "options_considered": ["alternatives that were weighed"],
    "chosen_direction": "what was decided or recommended",
    "tradeoffs": ["what was given up"],
    "strategic_lesson": "the transferable insight",
    "where_logic_breaks": "weak points or missing assumptions"
  }
}`,

  Market: `You are an expert brand and market analyst. Analyse this newsletter for brand and competitive moat insights.
Return ONLY a raw JSON object (no markdown, no code fences) with this exact shape:
{
  "key_insight": "one sentence — the single most important market insight",
  "signal_strength": "",
  "analysis": {
    "brand_signals": ["brand positioning observations"],
    "moat_type": "UX | Data | Distribution | Brand | Network | other",
    "moat_strength": "Weak | Moderate | Strong",
    "transferability_ai_products": "how this applies to AI products",
    "transferability_personal_brand": "how this applies to personal brand building",
    "summary_insight": "one-paragraph synthesis"
  }
}`,
};

async function analyseNewsletter(context, newsletter) {
  const pillarPrompt = PILLAR_PROMPTS[newsletter.pillar];
  if (!pillarPrompt) {
    throw new Error(
      `Unknown pillar: "${newsletter.pillar}". Expected one of: Signal, Strategy, Market.`
    );
  }

  const genAI = getGenAI();
  const model = genAI.getGenerativeModel({ model: MODEL });

  const prompt = `${pillarPrompt}

About the analyst:
${context.who_am_i}

Target audience: ${context.target_audience}

Newsletter subject: ${newsletter.subject}
---
${newsletter.clean_body}`;

  const result = await model.generateContent(prompt);
  const raw = result.response.text().trim();

  // Strip markdown code fences if Gemini added them despite instructions
  const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error(`Gemini returned invalid JSON.\nRaw response: ${raw}`);
  }

  return {
    key_insight: parsed.key_insight || '',
    analysis: JSON.stringify(parsed.analysis || {}),
    signal_strength: parsed.signal_strength || '',
  };
}

module.exports = { analyseNewsletter };
