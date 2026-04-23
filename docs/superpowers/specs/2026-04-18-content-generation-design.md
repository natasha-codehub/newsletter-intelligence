# Content Generation Pipeline — Design Spec

## Overview

A local Express web server (`npm run serve`) that lets the analyst generate LinkedIn posts from newsletter intelligence. The analyst either browses recent insights or asks Gemini to surface the most interesting ones, answers 3 interview-style questions, and receives a short post (1–5 sentences) and a long post (full LinkedIn) — both written to the Content tab in Google Sheets.

Review and publishing are managed entirely in Google Sheets. The web UI handles generation only.

---

## New Files

| File | Purpose |
|------|---------|
| `scripts/serve.js` | Express entry point — loads dotenv, mounts API routes, serves `public/index.html` on port 3000 |
| `lib/generate.js` | Gemini content generation logic — three exported functions |
| `public/index.html` | Single-page UI, vanilla JS, no build step |

One new dependency: `express`.

New script in `package.json`: `"serve": "node scripts/serve.js"`.

---

## lib/generate.js

Exports three functions. All follow the same pattern as `lib/analyse.js`: strip markdown fences, `JSON.parse`, throw with raw response on failure. No `require('dotenv/config')` — library module.

### `getSuggestedInsights(intelligence)`

- **Input:** array of intelligence row objects (from `getRecentIntelligence`)
- **Output:** array of up to 3 intelligence row objects — the most post-worthy
- **Gemini prompt:** asks for a raw JSON array of 0-based indices; function resolves indices back to row objects before returning

```
You are a content strategist. From the intelligence below, pick the 3 rows most
likely to generate a strong, opinionated LinkedIn post for this analyst.
Return ONLY a raw JSON array of indices (e.g. [0, 3, 7]).
```

### `getInterviewQuestions(context, insight)`

- **Input:** `context` (from `readContext`), `insight` (one intelligence row object)
- **Output:** array of exactly 3 question strings
- **Gemini prompt:**

```
You are an interviewer helping an analyst write an authentic LinkedIn post about
this insight. Generate exactly 3 short, specific questions to draw out their
perspective. Focus on: their take, who it matters most for, and what's missing
or contrarian.
Return ONLY a raw JSON array of 3 question strings.
```

### `generatePosts(context, insight, questions, answers)`

- **Input:** `context`, `insight` (one intelligence row object), `questions` (array of 3 strings from `getInterviewQuestions`), `answers` (array of 3 strings)
- **Output:** `{ short_post, long_post }`
- **Gemini prompt:**

```
You are a LinkedIn ghostwriter. Using the insight and the analyst's answers below, write:
- short_post: 1–5 punchy sentences, strong hook, no hashtags
- long_post: full LinkedIn post — hook, 3–4 body paragraphs, CTA, max 3 relevant hashtags
Return ONLY a raw JSON object with keys short_post and long_post.

About the analyst:
{context.who_am_i}

Target audience: {context.target_audience}

Insight:
{insight.key_insight} ({insight.source}, {insight.pillar})

Q&A:
{questions[0]}: {answers[0]}
{questions[1]}: {answers[1]}
{questions[2]}: {answers[2]}
```

---

## scripts/serve.js

Express server on port 3000. Loads `dotenv/config` at top (entry-point script).

### Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/` | Serves `public/index.html` |
| `GET` | `/api/insights` | Returns last 7 days of intelligence rows |
| `GET` | `/api/suggestions` | Returns top 3 suggested insights (Gemini-ranked) |
| `POST` | `/api/questions` | Body: `{ insight }` → returns 3 interview questions |
| `POST` | `/api/generate` | Body: `{ insight, questions, answers }` → generates posts, calls `appendContent`, returns `{ short_post, long_post }` |

All endpoints return JSON. Errors return `{ error: "..." }` with an appropriate HTTP status code.

`/api/suggestions` falls back to returning the full insight list if Gemini fails, so Flow A is always available.

### What gets written to the Content tab

One row per generation via `appendContent`:

```js
{
  date: today,
  source: insight.source,
  question: questions.join(' | '),
  answer: answers.join(' | '),
  short_post,
  long_post,
  status: 'Review',
}
```

---

## public/index.html

Single HTML file with inline `<script>` and `<style>`. No external dependencies beyond the Express server.

### Three-step flow

**Step 1 — Pick an insight**
- "Browse insights" button: fetches `/api/insights`, renders a list (source, pillar, key_insight). User clicks a row to select it.
- "Suggest for me" button: fetches `/api/suggestions`, renders a shorter list of 3 Gemini-picked rows.

**Step 2 — Answer questions**
- After selecting an insight, `POST /api/questions` is called automatically.
- 3 question labels with `<textarea>` inputs are rendered.
- "Generate posts" button submits answers.

**Step 3 — Preview**
- `POST /api/generate` is called — posts are generated and written to the Content tab in a single request.
- `short_post` and `long_post` are rendered in read-only text areas.
- A "Start over" button resets to Step 1 for another round.

### Error handling
- All fetch errors display an inline error message below the active step.
- No page reloads on error.
- If `/api/suggestions` fails, the UI automatically falls back to showing the full insight list.

---

## Testing

**`tests/generate.test.js`** — same mocking pattern as `sheets.test.js` (jest.mock `@google/generative-ai`):

| Test | What it checks |
|------|---------------|
| `getSuggestedInsights` — valid response | Returns array of insight objects (resolved from indices) |
| `getSuggestedInsights` — invalid JSON | Throws error with raw Gemini response |
| `getInterviewQuestions` — valid response | Returns array of 3 strings |
| `getInterviewQuestions` — invalid JSON | Throws error with raw Gemini response |
| `generatePosts` — valid response | Returns `{ short_post, long_post }` |
| `generatePosts` — invalid JSON | Throws error with raw Gemini response |

`scripts/serve.js` and `public/index.html` are verified manually by running `npm run serve`.

---

## package.json changes

```json
"scripts": {
  "serve": "node scripts/serve.js"
},
"dependencies": {
  "express": "^4.18.0"
}
```
