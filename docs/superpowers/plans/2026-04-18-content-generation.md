# Content Generation Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local Express web server (`npm run serve`) that lets the analyst generate LinkedIn posts from newsletter intelligence via a 3-step browser UI.

**Architecture:** Three new files — `lib/generate.js` (Gemini content generation, TDD), `scripts/serve.js` (Express API server), and `public/index.html` (vanilla JS single-page UI). The server reads intelligence from Google Sheets, asks Gemini 3 interview questions, generates short + long posts, and appends one row to the Content tab.

**Tech Stack:** Node.js (CommonJS), Express ^4.18, `@google/generative-ai` ^0.21, Jest, existing `lib/sheets.js` functions.

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `lib/generate.js` | Three Gemini functions: `getSuggestedInsights`, `getInterviewQuestions`, `generatePosts` |
| Create | `tests/generate.test.js` | Unit tests for all three generate functions |
| Create | `scripts/serve.js` | Express server, 5 endpoints, mounts `public/` as static |
| Create | `public/index.html` | 3-step UI: pick insight → answer questions → preview posts |
| Modify | `package.json` | Add `"serve"` script and `express` dependency |

---

## Task 1: Add express dependency and serve script

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Add express and the serve script to package.json**

The full updated `package.json`:

```json
{
  "name": "newsletter-intelligence",
  "version": "1.0.0",
  "type": "commonjs",
  "engines": {
    "node": ">=18.0.0"
  },
  "scripts": {
    "setup": "node scripts/setup.js",
    "init-spreadsheet": "node scripts/init-spreadsheet.js",
    "fetch": "node scripts/fetch-newsletters.js",
    "update-beliefs": "node scripts/update-beliefs.js",
    "serve": "node scripts/serve.js",
    "test": "jest"
  },
  "dependencies": {
    "@google/generative-ai": "^0.21.0",
    "dotenv": "^16.0.0",
    "express": "^4.18.0",
    "googleapis": "^144.0.0",
    "striptags": "^3.2.0"
  },
  "devDependencies": {
    "jest": "^29.0.0"
  }
}
```

- [ ] **Step 2: Install dependencies**

Run:
```bash
npm install
```

Expected: `added N packages` with `express` appearing in the output. No errors.

- [ ] **Step 3: Verify express is available**

Run:
```bash
node -e "require('express'); console.log('ok')"
```

Expected: `ok`

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add express dependency and serve script"
```

---

## Task 2: lib/generate.js — getSuggestedInsights (TDD)

**Files:**
- Create: `lib/generate.js`
- Create: `tests/generate.test.js`

- [ ] **Step 1: Write the failing tests for getSuggestedInsights**

Create `tests/generate.test.js`:

```js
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
```

- [ ] **Step 2: Run to confirm failure**

Run:
```bash
npx jest tests/generate.test.js
```

Expected: FAIL — `Cannot find module '../lib/generate'`

- [ ] **Step 3: Create lib/generate.js with getSuggestedInsights**

Create `lib/generate.js`:

```js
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
```

- [ ] **Step 4: Run tests to confirm they pass**

Run:
```bash
npx jest tests/generate.test.js
```

Expected: PASS — 2 tests passing

- [ ] **Step 5: Confirm existing tests still pass**

Run:
```bash
npm test
```

Expected: All tests pass (23 existing + 2 new = 25 total).

- [ ] **Step 6: Commit**

```bash
git add lib/generate.js tests/generate.test.js
git commit -m "feat: add getSuggestedInsights to lib/generate.js"
```

---

## Task 3: lib/generate.js — getInterviewQuestions (TDD)

**Files:**
- Modify: `tests/generate.test.js`
- Modify: `lib/generate.js`

- [ ] **Step 1: Add getInterviewQuestions tests to tests/generate.test.js**

Add this import at the top of the existing destructure line:

```js
// Change this line:
const { getSuggestedInsights } = require('../lib/generate');
// To:
const { getSuggestedInsights, getInterviewQuestions } = require('../lib/generate');
```

Then add this `describe` block after the existing `getSuggestedInsights` describe block:

```js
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
```

- [ ] **Step 2: Run to confirm failure**

Run:
```bash
npx jest tests/generate.test.js
```

Expected: FAIL — `getInterviewQuestions is not a function`

- [ ] **Step 3: Add getInterviewQuestions to lib/generate.js**

Add this function before the `module.exports` line in `lib/generate.js`:

```js
async function getInterviewQuestions(context, insight) {
  const genAI = getGenAI();
  const model = genAI.getGenerativeModel({ model: MODEL });

  const prompt = `You are an interviewer helping an analyst write an authentic LinkedIn post about this insight. Generate exactly 3 short, specific questions to draw out their perspective. Focus on: their take, who it matters most for, and what's missing or contrarian.
Return ONLY a raw JSON array of 3 question strings.

About the analyst:
${context.who_am_i}

Insight: ${insight.key_insight} (${insight.source}, ${insight.pillar})`;

  const result = await model.generateContent(prompt);
  const raw = result.response.text().trim();
  return parseGeminiJSON(raw, 'getInterviewQuestions');
}
```

Update the `module.exports` line:

```js
module.exports = { getSuggestedInsights, getInterviewQuestions };
```

- [ ] **Step 4: Run tests to confirm they pass**

Run:
```bash
npx jest tests/generate.test.js
```

Expected: PASS — 4 tests passing

- [ ] **Step 5: Commit**

```bash
git add lib/generate.js tests/generate.test.js
git commit -m "feat: add getInterviewQuestions to lib/generate.js"
```

---

## Task 4: lib/generate.js — generatePosts (TDD)

**Files:**
- Modify: `tests/generate.test.js`
- Modify: `lib/generate.js`

- [ ] **Step 1: Add generatePosts tests to tests/generate.test.js**

Add this import to the destructure line:

```js
// Change this line:
const { getSuggestedInsights, getInterviewQuestions } = require('../lib/generate');
// To:
const { getSuggestedInsights, getInterviewQuestions, generatePosts } = require('../lib/generate');
```

Add this `describe` block after the `getInterviewQuestions` describe block:

```js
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
});
```

- [ ] **Step 2: Run to confirm failure**

Run:
```bash
npx jest tests/generate.test.js
```

Expected: FAIL — `generatePosts is not a function`

- [ ] **Step 3: Add generatePosts to lib/generate.js**

Add this function before the `module.exports` line:

```js
async function generatePosts(context, insight, questions, answers) {
  const genAI = getGenAI();
  const model = genAI.getGenerativeModel({ model: MODEL });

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
```

Update the `module.exports` line:

```js
module.exports = { getSuggestedInsights, getInterviewQuestions, generatePosts };
```

- [ ] **Step 4: Run tests to confirm they pass**

Run:
```bash
npx jest tests/generate.test.js
```

Expected: PASS — 6 tests passing

- [ ] **Step 5: Run all tests**

Run:
```bash
npm test
```

Expected: All tests pass (23 + 6 = 29 total).

- [ ] **Step 6: Commit**

```bash
git add lib/generate.js tests/generate.test.js
git commit -m "feat: add generatePosts to lib/generate.js"
```

---

## Task 5: scripts/serve.js — Express API server

**Files:**
- Create: `scripts/serve.js`

- [ ] **Step 1: Create scripts/serve.js**

```js
'use strict';

require('dotenv/config');
const path = require('path');
const express = require('express');
const { readContext, getRecentIntelligence, appendContent } = require('../lib/sheets');
const { getSuggestedInsights, getInterviewQuestions, generatePosts } = require('../lib/generate');

const PORT = 3000;
const DAYS = 7;

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/insights', async (req, res) => {
  try {
    const intelligence = await getRecentIntelligence(DAYS);
    res.json(intelligence);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/suggestions', async (req, res) => {
  try {
    const intelligence = await getRecentIntelligence(DAYS);
    try {
      const suggestions = await getSuggestedInsights(intelligence);
      res.json(suggestions);
    } catch {
      // Gemini failed — fall back to full list so Flow A is always available
      res.json(intelligence);
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/questions', async (req, res) => {
  try {
    const { insight } = req.body;
    if (!insight) return res.status(400).json({ error: 'insight is required' });
    const context = await readContext();
    const questions = await getInterviewQuestions(context, insight);
    res.json({ questions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/generate', async (req, res) => {
  try {
    const { insight, questions, answers } = req.body;
    if (!insight || !questions || !answers) {
      return res.status(400).json({ error: 'insight, questions, and answers are required' });
    }
    const context = await readContext();
    const { short_post, long_post } = await generatePosts(context, insight, questions, answers);

    const today = new Date().toISOString().slice(0, 10);
    await appendContent({
      date: today,
      question: questions.join(' | '),
      answer: answers.join(' | '),
      short_post,
      long_post,
      topic_tag: insight.source,
      pillar_tag: insight.pillar,
      status: 'Review',
    });

    res.json({ short_post, long_post });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log('\n=== Newsletter Intelligence — Content Generator ===');
  console.log(`Open http://localhost:${PORT} in your browser\n`);
});
```

- [ ] **Step 2: Verify the server starts**

Run:
```bash
node scripts/serve.js
```

Expected output:
```
=== Newsletter Intelligence — Content Generator ===
Open http://localhost:3000 in your browser
```

Stop with Ctrl+C.

- [ ] **Step 3: Commit**

```bash
git add scripts/serve.js
git commit -m "feat: add Express API server (scripts/serve.js)"
```

---

## Task 6: public/index.html — Web UI

**Files:**
- Create: `public/index.html`

- [ ] **Step 1: Create the public directory and index.html**

```bash
mkdir -p public
```

Create `public/index.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Newsletter Intelligence — Generate Post</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, sans-serif; background: #f5f5f5; color: #222; padding: 24px; }
    h1 { font-size: 1.2rem; font-weight: 600; margin-bottom: 24px; color: #444; }
    h2 { font-size: 1rem; font-weight: 600; margin-bottom: 12px; }
    .card { background: #fff; border-radius: 8px; padding: 24px; max-width: 720px; margin: 0 auto; }
    .btn { display: inline-block; padding: 10px 20px; border-radius: 6px; border: none; cursor: pointer; font-size: 0.9rem; font-weight: 500; }
    .btn-primary { background: #1a1a1a; color: #fff; }
    .btn-secondary { background: #e5e5e5; color: #333; }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-row { display: flex; gap: 12px; margin-bottom: 20px; }
    .insight-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 16px; }
    .insight-item { padding: 12px; border: 1px solid #e0e0e0; border-radius: 6px; cursor: pointer; }
    .insight-item:hover { border-color: #1a1a1a; background: #fafafa; }
    .insight-item.selected { border-color: #1a1a1a; background: #f0f0f0; }
    .insight-source { font-size: 0.75rem; color: #888; margin-bottom: 4px; }
    .insight-text { font-size: 0.9rem; }
    .question-block { margin-bottom: 16px; }
    .question-block label { display: block; font-size: 0.85rem; font-weight: 500; margin-bottom: 6px; }
    textarea { width: 100%; padding: 10px; border: 1px solid #ddd; border-radius: 6px; font-size: 0.9rem; resize: vertical; font-family: inherit; }
    .post-block { margin-bottom: 20px; }
    .post-block label { display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 8px; color: #444; }
    .post-text { background: #f9f9f9; border: 1px solid #e0e0e0; border-radius: 6px; padding: 14px; font-size: 0.9rem; white-space: pre-wrap; line-height: 1.6; }
    .error { color: #c00; font-size: 0.85rem; margin-top: 8px; }
    .loading { color: #888; font-size: 0.85rem; margin-top: 8px; }
    .step { display: none; }
    .step.active { display: block; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Newsletter Intelligence — Generate Post</h1>

    <div id="step1" class="step active">
      <h2>Step 1 — Pick an insight</h2>
      <div class="btn-row">
        <button class="btn btn-primary" onclick="browseInsights()">Browse recent insights</button>
        <button class="btn btn-secondary" onclick="suggestInsights()">Suggest for me</button>
      </div>
      <div id="insight-list" class="insight-list"></div>
      <div id="step1-status"></div>
    </div>

    <div id="step2" class="step">
      <h2>Step 2 — Answer 3 questions</h2>
      <div id="selected-insight" style="margin-bottom:16px; padding:12px; background:#f0f0f0; border-radius:6px; font-size:0.85rem;"></div>
      <div id="questions-form"></div>
      <button class="btn btn-primary" id="generate-btn" onclick="generatePosts()">Generate posts</button>
      <div id="step2-status"></div>
    </div>

    <div id="step3" class="step">
      <h2>Step 3 — Preview</h2>
      <p style="font-size:0.85rem; color:#666; margin-bottom:16px;">Saved to the Content tab in Google Sheets with status "Review".</p>
      <div class="post-block">
        <label>Short post (1–5 sentences)</label>
        <div id="short-post" class="post-text"></div>
      </div>
      <div class="post-block">
        <label>Long post (full LinkedIn)</label>
        <div id="long-post" class="post-text"></div>
      </div>
      <button class="btn btn-secondary" onclick="startOver()">Start over</button>
    </div>
  </div>

  <script>
    let selectedInsight = null;
    let currentQuestions = [];

    function showStep(n) {
      document.querySelectorAll('.step').forEach(el => el.classList.remove('active'));
      document.getElementById('step' + n).classList.add('active');
    }

    function setStatus(id, msg, isError) {
      const el = document.getElementById(id);
      el.textContent = msg;
      el.className = isError ? 'error' : 'loading';
    }

    async function browseInsights() {
      setStatus('step1-status', 'Loading...');
      try {
        const res = await fetch('/api/insights');
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        renderInsightList(data);
        setStatus('step1-status', '');
      } catch (err) {
        setStatus('step1-status', 'Error: ' + err.message, true);
      }
    }

    async function suggestInsights() {
      setStatus('step1-status', 'Asking Gemini for suggestions...');
      try {
        const res = await fetch('/api/suggestions');
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        renderInsightList(data);
        setStatus('step1-status', '');
      } catch (err) {
        setStatus('step1-status', 'Error: ' + err.message, true);
      }
    }

    function renderInsightList(insights) {
      const container = document.getElementById('insight-list');
      if (insights.length === 0) {
        container.innerHTML = '<p style="color:#888;font-size:0.9rem">No insights found. Run <code>npm run fetch</code> first.</p>';
        container._insights = [];
        return;
      }
      container.innerHTML = insights.map((insight, i) => `
        <div class="insight-item" onclick="selectInsight(${i})" data-index="${i}">
          <div class="insight-source">${insight.source} &middot; ${insight.pillar}</div>
          <div class="insight-text">${insight.key_insight}</div>
        </div>
      `).join('');
      container._insights = insights;
    }

    async function selectInsight(i) {
      const container = document.getElementById('insight-list');
      selectedInsight = container._insights[i];
      document.querySelectorAll('.insight-item').forEach(el => el.classList.remove('selected'));
      document.querySelector('.insight-item[data-index="' + i + '"]').classList.add('selected');

      setStatus('step1-status', 'Loading questions...');
      try {
        const res = await fetch('/api/questions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ insight: selectedInsight }),
        });
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        currentQuestions = data.questions;
        renderQuestionsForm(currentQuestions);
        setStatus('step1-status', '');
        showStep(2);
      } catch (err) {
        setStatus('step1-status', 'Error: ' + err.message, true);
      }
    }

    function renderQuestionsForm(questions) {
      document.getElementById('selected-insight').textContent =
        selectedInsight.source + ' \u00b7 ' + selectedInsight.pillar + ': ' + selectedInsight.key_insight;
      document.getElementById('questions-form').innerHTML = questions.map((q, i) => `
        <div class="question-block">
          <label>${q}</label>
          <textarea id="answer-${i}" rows="3" placeholder="Your answer..."></textarea>
        </div>
      `).join('');
    }

    async function generatePosts() {
      const answers = currentQuestions.map((_, i) =>
        (document.getElementById('answer-' + i).value || '').trim()
      );
      if (answers.some(a => !a)) {
        setStatus('step2-status', 'Please answer all 3 questions.', true);
        return;
      }
      document.getElementById('generate-btn').disabled = true;
      setStatus('step2-status', 'Generating posts...');
      try {
        const res = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ insight: selectedInsight, questions: currentQuestions, answers }),
        });
        const data = await res.json();
        if (data.error) throw new Error(data.error);
        document.getElementById('short-post').textContent = data.short_post;
        document.getElementById('long-post').textContent = data.long_post;
        setStatus('step2-status', '');
        showStep(3);
      } catch (err) {
        setStatus('step2-status', 'Error: ' + err.message, true);
      } finally {
        document.getElementById('generate-btn').disabled = false;
      }
    }

    function startOver() {
      selectedInsight = null;
      currentQuestions = [];
      const container = document.getElementById('insight-list');
      container.innerHTML = '';
      container._insights = [];
      document.getElementById('step1-status').textContent = '';
      showStep(1);
    }
  </script>
</body>
</html>
```

- [ ] **Step 2: Run the server and manually test the UI**

Run:
```bash
npm run serve
```

Open `http://localhost:3000` in a browser. Verify:
- "Browse recent insights" button loads the insight list from `/api/insights`
- "Suggest for me" button calls `/api/suggestions`
- Clicking an insight calls `/api/questions` and advances to Step 2
- Filling in answers and clicking "Generate posts" calls `/api/generate` and advances to Step 3
- Short post and long post are displayed
- "Start over" resets to Step 1

Stop the server with Ctrl+C.

- [ ] **Step 3: Commit**

```bash
git add public/index.html
git commit -m "feat: add content generation web UI (public/index.html)"
```

---

## Done

Run `npm test` — expected: 29 tests passing (23 sheets + 6 generate).
Run `npm run serve` — open `http://localhost:3000` and generate your first LinkedIn post.

Update `README.md` to add:
```
| `npm run serve` | Start local web server → open http://localhost:3000 to generate posts |
```
