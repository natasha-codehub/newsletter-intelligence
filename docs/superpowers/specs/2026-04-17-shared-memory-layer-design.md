# Shared Memory Layer — Design Spec

**Date:** 2026-04-17
**Project:** newsletter-intelligence
**Sub-project:** 1 of 3 — Shared Memory Layer
**Status:** Approved

---

## Overview

The Shared Memory Layer is the foundation of the newsletter intelligence system. It is a Google Spreadsheet called "Natasha's Intelligence" with 4 tabs, accessed exclusively through a single Node.js module `lib/sheets.js`. Both downstream pipelines (Newsletter Intelligence Pipeline and Content Generation Pipeline) read and write through this module — never directly to the Sheets API.

The system's core value is compounding intelligence: newsletters are distilled into structured analysis, analysis shapes evolving beliefs, beliefs flow back into the master context, and that context makes every generated LinkedIn post more grounded and relevant.

---

## Goals

- Replace the existing "Natasha's Content" spreadsheet with a lean, purpose-built structure
- Provide a single access module (`lib/sheets.js`) used by all scripts
- Establish the data schema that both pipelines depend on
- Implement the Beliefs → Context sync loop that makes the system compound over time

---

## Non-goals

- This spec does not cover the Newsletter pipeline or Content pipeline (Sub-projects 2 and 3)
- No migration of data from the old spreadsheet — clean start
- No scheduling or automation — all scripts are invoked manually

---

## Spreadsheet Structure

**Name:** Natasha's Intelligence
**Access:** Google Sheets API v4 via Service Account

### Tab 1: Context

Single-row key-value store. This is the master profile injected into every AI prompt across both pipelines.

| Key | Value | Notes |
|-----|-------|-------|
| who_am_i | string | Full profile description |
| target_audience | string | Audience description |
| topics | JSON array of strings | Full topic list |
| content_pillars | JSON array of strings | AISignalvsNoise, AIProductStrategy&Tradeoffs, MarketBrand&MoatAnalysis |
| belief_statement | string | Auto-synced from active Core Beliefs in the Beliefs tab |
| last_updated | ISO date string | Set by setup script on each write |

Written by: `scripts/setup.js`
Read by: Newsletter pipeline, Content pipeline

### Tab 2: Intelligence

One row per newsletter processed. All three analytical pillars live in this single tab, distinguished by a `pillar` column. The `analysis` column holds pillar-specific structured JSON so each pillar's unique fields are preserved without requiring separate tabs.

| Column | Type | Notes |
|--------|------|-------|
| date | ISO date | Run date |
| source | string | Newsletter name (Ben's Bites, Lenny's, TAAFT, etc.) |
| subject | string | Email subject line |
| pillar | string | Signal \| Strategy \| Market |
| clean_body | string | Cleaned email text (noise stripped) |
| key_insight | string | One-sentence distillation of the most important takeaway |
| analysis | JSON string | Pillar-specific fields (see below) |
| signal_strength | string | Noise \| Weak Signal \| Strong Signal (Signal pillar only) |

**Analysis JSON shape by pillar:**

*Signal pillar:*
```json
{
  "idea_clusters": [],
  "repeated_patterns": [],
  "contradictions": [],
  "emerging_povs": [],
  "mental_models": [],
  "strong_opinions": [],
  "weak_areas": []
}
```

*Strategy pillar:*
```json
{
  "core_problem": "",
  "user_segment": "",
  "options_considered": [],
  "chosen_direction": "",
  "tradeoffs": [],
  "strategic_lesson": "",
  "where_logic_breaks": ""
}
```

*Market pillar:*
```json
{
  "brand_signals": [],
  "moat_type": "",
  "moat_strength": "",
  "transferability_ai_products": "",
  "transferability_personal_brand": "",
  "summary_insight": ""
}
```

Written by: Newsletter pipeline
Read by: Content pipeline

### Tab 3: Beliefs

One row per named belief. This is the thesis layer — the evolving POV that compounds over time. The newsletter pipeline auto-populates `supporting_evidence` and `origin_pillars`. The user approves `confidence_trajectory`, `internal_tensions`, and `status` via a terminal prompt. Active Core Beliefs are synced back to the `belief_statement` field in the Context tab.

| Column | Type | Notes |
|--------|------|-------|
| belief_id | string | URL-slug (e.g. `integration-beats-raw-intelligence`) |
| belief_statement | string | The belief in one sentence |
| confidence_trajectory | string | Forming \| Strengthening \| Confident \| Weakening |
| time_horizon | string | Short-term / Long-term / Enduring |
| supporting_evidence | string | Newsletter sources and signals that reinforce this belief |
| internal_tensions | string | Counter-evidence or contradictions seen so far |
| origin_pillars | string | Which analysis tabs generated this belief |
| status | string | Forming \| Core Belief \| Archived |

**Semi-automatic update flow:**
1. Newsletter pipeline completes and writes to Intelligence tab
2. Gemini reads current Beliefs + new Intelligence rows
3. Drafts suggested belief updates (new beliefs or updates to existing ones) printed to terminal
4. User responds: `y` (accept), `n` (skip), or types an edit
5. Only on approval: belief written/updated in Beliefs tab
6. `syncBeliefStatement()` reads all rows where `status === 'Core Belief'`, joins their `belief_statement` values as a newline-separated list, and writes the result to the `belief_statement` field in the Context tab. If no Core Beliefs exist, the field is left unchanged.

Written by: Newsletter pipeline (with human approval gate)
Read by: Content pipeline

### Tab 4: Content

One row per Q&A content generation session. Tracks the full lifecycle of a LinkedIn post from raw answer to published.

| Column | Type | Notes |
|--------|------|-------|
| date | ISO date | Generation date |
| question | string | The interview-style question asked |
| answer | string | The user's raw voice response |
| short_post | string | 1–5 sentence punchy post |
| long_post | string | Full LinkedIn post with scroll-stopping hook |
| final_post | string | User-selected or edited version for publishing |
| topic_tag | string | Matched topic from Context topics list |
| pillar_tag | string | Content pillar matched |
| status | string | Review \| Published \| regenerate |
| priority | string | High \| Normal |

Status `regenerate` causes the content pipeline to re-run post generation for that row and overwrite `short_post` and `long_post`.

Written by: Content pipeline
Read by: Content pipeline (regenerate queue)

---

## lib/sheets.js — Module Interface

Single shared module. All functions are async. Authentication is handled internally — callers never touch credentials.

```js
// Context
readContext()                        // → { who_am_i, target_audience, topics[], content_pillars[], belief_statement }
updateContext(data)                  // writes key-value pairs to Context tab
syncBeliefStatement()               // reads Core Beliefs → concatenates → writes to Context.belief_statement

// Intelligence
appendIntelligence(rows[])          // appends one or more intelligence rows
getRecentIntelligence(days)         // → rows from last N days, all pillars
getIntelligenceByPillar(pillar)     // → rows filtered by Signal | Strategy | Market

// Beliefs
getBeliefs()                        // → all belief rows
appendBelief(belief)                // appends a new belief row
updateBelief(beliefId, data)        // updates fields on an existing belief by belief_id

// Content
appendContent(row)                  // appends a new content row
updateContent(rowIndex, data)       // updates fields on an existing content row by row index
getRegenerateQueue()                // → content rows where status === 'regenerate'
```

---

## Authentication

Google Service Account is used for silent, browser-free authentication suitable for CLI scripts.

**Setup (one-time):**
1. Create a project in Google Cloud Console
2. Enable the Google Sheets API
3. Create a Service Account and download the JSON key
4. Store the JSON key path in `.env` as `GOOGLE_SERVICE_ACCOUNT_KEY_PATH`
5. Share the "Natasha's Intelligence" spreadsheet with the Service Account email (Editor access)
6. Store the Spreadsheet ID in `.env` as `SPREADSHEET_ID`

**`.env` file (gitignored):**
```
GOOGLE_SERVICE_ACCOUNT_KEY_PATH=./secrets/service-account.json
SPREADSHEET_ID=<your-spreadsheet-id>
```

---

## Project Structure

```
newsletter-intelligence/
  lib/
    sheets.js          ← this module
  scripts/
    setup.js           ← writes initial Context tab
    fetch-newsletters.js
    generate-content.js
  secrets/             ← gitignored
    service-account.json
  .env                 ← gitignored
  .gitignore
  package.json
```

---

## Error Handling

- All Sheets API calls wrapped in try/catch with descriptive error messages printed to terminal
- Rate limit errors (HTTP 429): exponential backoff, max 3 retries
- Auth errors: fail fast with a clear message pointing to `.env` setup
- Missing spreadsheet or tab: fail fast with the sheet name in the error message

---

## Dependencies

```json
{
  "googleapis": "^144.0.0",
  "dotenv": "^16.0.0"
}
```

No framework, no CLI library. Plain Node.js scripts.

---

## What This Does Not Include

- The newsletter fetching logic (Sub-project 2)
- The Gmail cleaning logic (Sub-project 2)
- The Gemini AI calls (Sub-project 2 and 3)
- The Telegram integration (Sub-project 3)
- The content generation logic (Sub-project 3)

These are addressed in their own specs once this layer is built and tested.
