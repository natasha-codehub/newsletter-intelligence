# Newsletter Intelligence Pipeline — Design Spec

**Date:** 2026-04-18
**Project:** newsletter-intelligence
**Sub-project:** 2 of 3 — Newsletter Intelligence Pipeline
**Status:** Approved

---

## Overview

The Newsletter Intelligence Pipeline fetches newsletters from Gmail, cleans and analyses them using Gemini AI across three analytical pillars, writes the results to the Intelligence tab, and runs a human-approved belief update loop that compounds intelligence over time.

The pipeline is split into two manually-invoked scripts:
- `scripts/fetch-newsletters.js` — fetch, clean, analyse, write to Intelligence tab
- `scripts/update-beliefs.js` — propose belief updates, human approval gate, sync to Context tab

Both scripts read/write through the existing `lib/sheets.js` module and never touch the Sheets API directly.

---

## Goals

- Fetch the last 7 days of newsletters from Gmail using OAuth 2.0
- Clean email bodies (strip HTML, remove noise)
- Analyse each newsletter through its assigned pillar using Gemini 1.5 Flash
- Write structured results to the Intelligence tab
- Propose belief updates in a terminal approval loop
- Sync approved Core Beliefs back to the Context tab via `syncBeliefStatement()`

---

## Non-Goals

- No scheduling or automation — all scripts are invoked manually
- No unit tests — Gmail and Gemini are external APIs; `lib/sheets.js` is already tested
- No migration of existing intelligence data
- Sub-project 3 (Content Generation Pipeline) is not covered here

---

## File Structure

```
scripts/
  fetch-newsletters.js     ← orchestrates fetch → clean → analyse → write
  update-beliefs.js        ← belief proposal loop with terminal approval gate

lib/
  gmail.js                 ← OAuth setup, token persistence, email fetching
  clean.js                 ← HTML stripping and noise removal
  analyse.js               ← Gemini calls, pillar-specific prompts
  sheets.js                ← unchanged (Sub-project 1)
```

---

## Newsletter Source → Pillar Mapping

Defined as a plain array in `scripts/fetch-newsletters.js`. Easy to add or remove sources without touching any module.

```js
const SOURCES = [
  { sender: 'newsletter@bensbites.co',       pillar: 'Signal'   },
  { sender: 'lenny@substack.com',             pillar: 'Strategy' },
  { sender: 'newsletter@taaft.com',           pillar: 'Signal'   },
  // add your exact sender addresses here
];
```

Each newsletter is assigned to exactly one pillar. It is not analysed through multiple pillars.

---

## Authentication

### Google Sheets (existing)
Service Account JSON key — already configured in Sub-project 1.

### Gmail — OAuth 2.0
OAuth 2.0 is required for personal Gmail access. A Service Account cannot access personal Gmail.

**One-time setup:**
1. In Google Cloud Console, enable the **Gmail API** on the same project used for Sheets
2. Create an **OAuth 2.0 Client ID** (Desktop app type) → download JSON → save to `secrets/gmail-credentials.json`
3. Add `secrets/gmail-credentials.json` path to `.env`
4. First script run opens browser for consent → token saved to `secrets/gmail-token.json`
5. All future runs load the token silently; token is auto-refreshed when expired

**`.env` additions:**
```
GMAIL_CREDENTIALS_PATH=./secrets/gmail-credentials.json
GMAIL_TOKEN_PATH=./secrets/gmail-token.json
GEMINI_API_KEY=your-gemini-api-key
```

---

## lib/gmail.js

Handles all Gmail interaction. Callers never touch the Google API directly.

```js
getGmailClient()                    // → authenticated Gmail client (handles OAuth + token refresh)
fetchNewsletters(gmailClient, sources, days)
                                    // → array of { sender, pillar, subject, date, rawBody }
```

**`fetchNewsletters` logic:**
- For each source, queries Gmail: `from:<sender> newer_than:<days>d`
- Fetches subject, date, and body
- Body extraction: prefers `text/plain` MIME part; falls back to `text/html`
- Body is base64url-decoded from the Gmail API payload
- If no emails found for a source, silently skips (not an error)

---

## lib/clean.js

Strips noise from raw email bodies.

```js
cleanBody(rawBody)                  // → clean plain-text string
```

**Cleaning steps:**
1. Decode HTML entities
2. Strip all HTML tags (`striptags`)
3. Remove unsubscribe links and "view in browser" lines
4. Remove lines that are only URLs
5. Collapse repeated blank lines to a single blank line
6. Trim leading/trailing whitespace

---

## lib/analyse.js

Runs one Gemini API call per newsletter. Returns the three Intelligence tab fields that vary by pillar.

```js
analyseNewsletter(context, newsletter)
// newsletter = { pillar, subject, clean_body }
// → { key_insight, analysis (JSON string), signal_strength }
```

**Behaviour:**
- `context` is the result of `readContext()` — passed in once at pipeline start, not re-fetched per email
- Each pillar has its own system prompt that specifies the expected JSON output shape
- Gemini is instructed to respond with raw JSON only (no markdown fences)
- `signal_strength` is only populated for the Signal pillar; empty string otherwise
- If the response cannot be parsed as JSON, throws an error with the raw response text so the caller can handle it

**Model:** `gemini-1.5-flash` (free tier)

### Pillar prompt shapes

**Signal pillar** — returns:
```json
{
  "key_insight": "one sentence",
  "signal_strength": "Noise | Weak Signal | Strong Signal",
  "analysis": {
    "idea_clusters": [],
    "repeated_patterns": [],
    "contradictions": [],
    "emerging_povs": [],
    "mental_models": [],
    "strong_opinions": [],
    "weak_areas": []
  }
}
```

**Strategy pillar** — returns:
```json
{
  "key_insight": "one sentence",
  "signal_strength": "",
  "analysis": {
    "core_problem": "",
    "user_segment": "",
    "options_considered": [],
    "chosen_direction": "",
    "tradeoffs": [],
    "strategic_lesson": "",
    "where_logic_breaks": ""
  }
}
```

**Market pillar** — returns:
```json
{
  "key_insight": "one sentence",
  "signal_strength": "",
  "analysis": {
    "brand_signals": [],
    "moat_type": "",
    "moat_strength": "",
    "transferability_ai_products": "",
    "transferability_personal_brand": "",
    "summary_insight": ""
  }
}
```

---

## scripts/fetch-newsletters.js

Orchestrates the full fetch → clean → analyse → write cycle.

```
1. Load context via readContext()
2. Authenticate Gmail via getGmailClient()
3. For each source in SOURCES:
   a. Fetch emails via fetchNewsletters()
   b. For each email:
      - cleanBody() → clean_body
      - analyseNewsletter() → { key_insight, analysis, signal_strength }
      - appendIntelligence() writes one row to Intelligence tab
      - Print: "✓ [source] — [subject]"
4. Print summary: "N newsletters processed."
```

**Error handling per email:**
- Gmail fetch error → print warning, skip source, continue
- Gemini parse error → print warning with raw response, skip that email, continue
- One failure does not stop the rest of the run

---

## scripts/update-beliefs.js

Reads the last 7 days of Intelligence rows and current Beliefs, asks Gemini to propose updates, and runs a terminal approval loop.

```
1. getRecentIntelligence(7) + getBeliefs()
2. If no Intelligence rows: print "No intelligence from the last 7 days." and exit
3. Call Gemini with combined data → array of belief proposals
4. If no proposals: print "No belief updates proposed this week." and exit
5. For each proposal:
   - Print formatted summary (see below)
   - Prompt: "Accept? [y] [n] or type an edit:"
   - y → write as-is: NEW proposals call `appendBelief()`, UPDATE proposals call `updateBelief(belief_id, changedFields)`
   - n → skip
   - typed text → replaces the `belief_statement` field only; all other proposed fields (confidence_trajectory, status, evidence) accepted as-is
6. syncBeliefStatement() → updates Context tab
7. Print: "Beliefs updated. Context tab synced."
```

**Terminal output format per proposal:**
```
─────────────────────────────────────────
NEW BELIEF  (or: UPDATE — <belief_id>)
"<belief_statement>"
Confidence: <confidence_trajectory> | Horizon: <time_horizon>
Evidence: <supporting_evidence>
─────────────────────────────────────────
Accept? [y] [n] or type an edit:
```

**Gemini prompt for belief proposals:**
Passes current beliefs + new intelligence rows + user context. Asks Gemini to return a JSON array of proposals, each with fields matching the Beliefs tab schema. Instructs Gemini to propose only meaningful updates — not a belief per newsletter.

---

## Dependencies

**New packages:**
```json
{
  "@google/generative-ai": "^0.21.0",
  "striptags": "^3.2.0"
}
```

`googleapis` (already installed) handles both Sheets and Gmail API calls.

---

## Error Handling Summary

| Scenario | Behaviour |
|----------|-----------|
| Missing credentials file | Fail fast with setup instructions |
| No Gmail token (first run) | Open browser for OAuth consent |
| Gmail fetch fails for one source | Print warning, skip source, continue |
| Gemini returns invalid JSON | Print warning + raw response, skip email |
| No emails found for a source | Silently skip |
| No belief proposals from Gemini | Print message and exit cleanly |
| Sheets API rate limit | Handled by `withRetry` in `lib/sheets.js` |

---

## What This Does Not Include

- The Telegram Q&A loop and LinkedIn post generation (Sub-project 3)
- Scheduling or cron — all scripts are invoked manually
- Unit tests for Gmail or Gemini integration
