# Newsletter Intelligence Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the newsletter fetching, cleaning, and AI analysis pipeline that writes structured intelligence to Google Sheets and runs a human-approved belief update loop.

**Architecture:** Two scripts (`fetch-newsletters.js`, `update-beliefs.js`) backed by three supporting modules (`lib/gmail.js`, `lib/clean.js`, `lib/analyse.js`). All Sheets access goes through the existing `lib/sheets.js`. No unit tests — Gmail and Gemini are external APIs; verification is via `node --check` and manual runs.

**Tech Stack:** Node.js 18+, `googleapis` ^144.0.0 (Gmail OAuth + API), `@google/generative-ai` ^0.21.0 (Gemini 1.5 Flash), `striptags` ^3.2.0 (HTML stripping), `readline` (built-in, terminal prompts)

---

## File Map

| File | Action | Purpose |
|------|--------|---------|
| `package.json` | Modify | Add new dependencies and npm scripts |
| `.env.example` | Modify | Add GMAIL_CREDENTIALS_PATH, GMAIL_TOKEN_PATH, GEMINI_API_KEY |
| `lib/gmail.js` | Create | OAuth 2.0 client, token persistence, email fetching |
| `lib/clean.js` | Create | Strip HTML, remove newsletter noise |
| `lib/analyse.js` | Create | Gemini calls with pillar-specific prompts |
| `scripts/fetch-newsletters.js` | Create | Orchestrates fetch → clean → analyse → write to Intelligence tab |
| `scripts/update-beliefs.js` | Create | Belief proposal loop with terminal approval gate |

---

## Task 1: Install dependencies and update config

**Files:**
- Modify: `package.json`
- Modify: `.env.example`

- [ ] **Step 1: Install new packages**

```bash
cd newsletter-intelligence
npm install @google/generative-ai@^0.21.0 striptags@^3.2.0
```

Expected: packages added to `node_modules/`, `package-lock.json` updated, no errors.

- [ ] **Step 2: Add npm scripts to package.json**

Replace the `"scripts"` block in `package.json`:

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
    "test": "jest"
  },
  "dependencies": {
    "@google/generative-ai": "^0.21.0",
    "dotenv": "^16.0.0",
    "googleapis": "^144.0.0",
    "striptags": "^3.2.0"
  },
  "devDependencies": {
    "jest": "^29.0.0"
  }
}
```

- [ ] **Step 3: Update .env.example**

Replace the full contents of `.env.example`:

```
# Path to your Google Service Account JSON key file (for Sheets API)
GOOGLE_SERVICE_ACCOUNT_KEY_PATH=./secrets/service-account.json

# The ID from your Google Spreadsheet URL:
# https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit
SPREADSHEET_ID=your-spreadsheet-id-here

# Gmail OAuth credentials (Desktop app type from Google Cloud Console)
GMAIL_CREDENTIALS_PATH=./secrets/gmail-credentials.json

# Gmail OAuth token — created automatically on first run
GMAIL_TOKEN_PATH=./secrets/gmail-token.json

# Gemini API key from https://aistudio.google.com/app/apikey
GEMINI_API_KEY=your-gemini-api-key-here
```

- [ ] **Step 4: Verify tests still pass**

```bash
npm test
```

Expected: 23 tests pass. No regressions.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json .env.example
git commit -m "chore: add @google/generative-ai and striptags, add fetch/update-beliefs scripts"
```

---

## Task 2: lib/gmail.js — OAuth and email fetching

**Files:**
- Create: `lib/gmail.js`

Handles all Gmail interaction. `getGmailClient()` manages OAuth 2.0 — on first run it opens a browser for consent and saves the token; on subsequent runs it loads and auto-refreshes the token. `fetchNewsletters()` queries Gmail by sender and decodes email bodies.

- [ ] **Step 1: Create lib/gmail.js**

```js
'use strict';

require('dotenv/config');
const fs = require('fs');
const readline = require('readline');
const { google } = require('googleapis');

const SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'];

async function getGmailClient() {
  const credentialsPath = process.env.GMAIL_CREDENTIALS_PATH;
  if (!credentialsPath) {
    throw new Error(
      'Missing GMAIL_CREDENTIALS_PATH in .env — download OAuth credentials from Google Cloud Console and save to secrets/gmail-credentials.json'
    );
  }
  const tokenPath = process.env.GMAIL_TOKEN_PATH;
  if (!tokenPath) {
    throw new Error('Missing GMAIL_TOKEN_PATH in .env — see .env.example');
  }

  const credentials = JSON.parse(fs.readFileSync(credentialsPath, 'utf8'));
  const { client_secret, client_id, redirect_uris } = credentials.installed || credentials.web;
  const oAuth2Client = new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);

  if (fs.existsSync(tokenPath)) {
    const token = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));
    oAuth2Client.setCredentials(token);
    // Persist refreshed tokens automatically
    oAuth2Client.on('tokens', (tokens) => {
      const current = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));
      fs.writeFileSync(tokenPath, JSON.stringify(Object.assign({}, current, tokens)));
    });
    return google.gmail({ version: 'v1', auth: oAuth2Client });
  }

  // First-time OAuth consent flow
  const authUrl = oAuth2Client.generateAuthUrl({ access_type: 'offline', scope: SCOPES });
  console.log('\nOpen this URL in your browser to authorise Gmail access:\n');
  console.log(authUrl);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const code = await new Promise(resolve => rl.question('\nPaste the authorisation code here: ', resolve));
  rl.close();

  const { tokens } = await oAuth2Client.getToken(code.trim());
  oAuth2Client.setCredentials(tokens);
  fs.writeFileSync(tokenPath, JSON.stringify(tokens));
  console.log('✓ Token saved to', tokenPath);

  return google.gmail({ version: 'v1', auth: oAuth2Client });
}

async function fetchNewsletters(gmailClient, sources, days) {
  const results = [];

  for (const source of sources) {
    try {
      const listRes = await gmailClient.users.messages.list({
        userId: 'me',
        q: `from:${source.sender} newer_than:${days}d`,
        maxResults: 10,
      });

      const messages = (listRes.data.messages) || [];
      if (messages.length === 0) continue;

      for (const msg of messages) {
        const msgRes = await gmailClient.users.messages.get({
          userId: 'me',
          id: msg.id,
          format: 'full',
        });

        const payload = msgRes.data.payload;
        const headers = payload.headers || [];
        const subject = (headers.find(h => h.name === 'Subject') || {}).value || '(no subject)';
        const dateHeader = (headers.find(h => h.name === 'Date') || {}).value || new Date().toISOString();

        results.push({
          sender: source.sender,
          pillar: source.pillar,
          subject,
          date: new Date(dateHeader).toISOString().split('T')[0],
          rawBody: extractBody(payload),
        });
      }
    } catch (err) {
      console.warn(`⚠ Failed to fetch from ${source.sender}: ${err.message}`);
    }
  }

  return results;
}

function extractBody(payload) {
  // Prefer text/plain, fall back to text/html
  if (payload.mimeType === 'text/plain' && payload.body && payload.body.data) {
    return Buffer.from(payload.body.data, 'base64').toString('utf8');
  }
  if (payload.mimeType === 'text/html' && payload.body && payload.body.data) {
    return Buffer.from(payload.body.data, 'base64').toString('utf8');
  }
  if (payload.parts) {
    const plainPart = payload.parts.find(p => p.mimeType === 'text/plain');
    if (plainPart && plainPart.body && plainPart.body.data) {
      return Buffer.from(plainPart.body.data, 'base64').toString('utf8');
    }
    const htmlPart = payload.parts.find(p => p.mimeType === 'text/html');
    if (htmlPart && htmlPart.body && htmlPart.body.data) {
      return Buffer.from(htmlPart.body.data, 'base64').toString('utf8');
    }
    // Recurse into nested multipart
    for (const part of payload.parts) {
      if (part.parts) {
        const nested = extractBody(part);
        if (nested) return nested;
      }
    }
  }
  return '';
}

module.exports = { getGmailClient, fetchNewsletters };
```

- [ ] **Step 2: Verify syntax**

```bash
node --check lib/gmail.js
```

Expected: No output (no syntax errors).

- [ ] **Step 3: Commit**

```bash
git add lib/gmail.js
git commit -m "feat: add Gmail OAuth client and newsletter fetching"
```

---

## Task 3: lib/clean.js — email body cleaning

**Files:**
- Create: `lib/clean.js`

Strips HTML tags, decodes entities, and removes newsletter noise (unsubscribe links, bare URLs, repeated blank lines).

- [ ] **Step 1: Create lib/clean.js**

```js
'use strict';

const striptags = require('striptags');

function cleanBody(rawBody) {
  let text = rawBody;

  // Strip all HTML tags
  text = striptags(text);

  // Decode common HTML entities
  text = text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');

  // Remove lines containing newsletter noise
  text = text
    .split('\n')
    .filter(line => {
      const lower = line.toLowerCase();
      return !(
        lower.includes('unsubscribe') ||
        lower.includes('manage preferences') ||
        lower.includes('view in browser') ||
        lower.includes('view this email') ||
        lower.includes('email preferences') ||
        lower.includes('opt out')
      );
    })
    .join('\n');

  // Remove lines that are only a URL
  text = text
    .split('\n')
    .filter(line => !/^\s*https?:\/\/\S+\s*$/.test(line))
    .join('\n');

  // Collapse 3+ blank lines to 2
  text = text.replace(/\n{3,}/g, '\n\n');

  return text.trim();
}

module.exports = { cleanBody };
```

- [ ] **Step 2: Verify syntax and quick smoke test**

```bash
node --check lib/clean.js
```

Expected: No output.

```bash
node -e "const { cleanBody } = require('./lib/clean'); console.log(cleanBody('<p>Hello <b>world</b></p>\n\nUnsubscribe here\nhttps://example.com/unsub\n\nReal content'));"
```

Expected output:
```
Hello world

Real content
```

- [ ] **Step 3: Commit**

```bash
git add lib/clean.js
git commit -m "feat: add email body cleaner"
```

---

## Task 4: lib/analyse.js — Gemini analysis

**Files:**
- Create: `lib/analyse.js`

One Gemini API call per newsletter. Contains the three pillar-specific prompts and returns `{ key_insight, analysis, signal_strength }` ready to write to the Intelligence tab.

- [ ] **Step 1: Create lib/analyse.js**

```js
'use strict';

require('dotenv/config');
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
```

- [ ] **Step 2: Verify syntax**

```bash
node --check lib/analyse.js
```

Expected: No output.

- [ ] **Step 3: Commit**

```bash
git add lib/analyse.js
git commit -m "feat: add Gemini analyser with three pillar prompts"
```

---

## Task 5: scripts/fetch-newsletters.js — pipeline orchestrator

**Files:**
- Create: `scripts/fetch-newsletters.js`

Ties together `lib/gmail.js`, `lib/clean.js`, `lib/analyse.js`, and `lib/sheets.js`. Processes each email in sequence, printing progress and skipping failures without stopping the run.

- [ ] **Step 1: Create scripts/fetch-newsletters.js**

```js
'use strict';

require('dotenv/config');
const { readContext, appendIntelligence } = require('../lib/sheets');
const { getGmailClient, fetchNewsletters } = require('../lib/gmail');
const { cleanBody } = require('../lib/clean');
const { analyseNewsletter } = require('../lib/analyse');

// ─── Configure your newsletter sources here ───────────────────────────────────
// Replace sender addresses with the exact From: addresses in your Gmail inbox.
const SOURCES = [
  { sender: 'newsletter@bensbites.co',  pillar: 'Signal'   },
  { sender: 'lenny@substack.com',        pillar: 'Strategy' },
  { sender: 'newsletter@taaft.com',      pillar: 'Signal'   },
  // { sender: 'sender@domain.com',      pillar: 'Market'   },
];
// ─────────────────────────────────────────────────────────────────────────────

const DAYS = 7;

async function main() {
  console.log('\n=== Newsletter Intelligence — Fetch & Analyse ===\n');

  console.log('Loading context from Sheets...');
  const context = await readContext();

  console.log('Authenticating Gmail...');
  const gmailClient = await getGmailClient();

  console.log(`Fetching newsletters from the last ${DAYS} days...\n`);
  const emails = await fetchNewsletters(gmailClient, SOURCES, DAYS);

  if (emails.length === 0) {
    console.log('No newsletters found. Check your SOURCES sender addresses or try a wider date range.');
    return;
  }

  let processed = 0;
  for (const email of emails) {
    try {
      const clean_body = cleanBody(email.rawBody);

      const { key_insight, analysis, signal_strength } = await analyseNewsletter(context, {
        pillar: email.pillar,
        subject: email.subject,
        clean_body,
      });

      await appendIntelligence([{
        date: email.date,
        source: email.sender,
        subject: email.subject,
        pillar: email.pillar,
        clean_body,
        key_insight,
        analysis,
        signal_strength,
      }]);

      console.log(`✓ [${email.pillar}] ${email.sender} — ${email.subject}`);
      processed++;
    } catch (err) {
      console.warn(`⚠ Skipped "${email.subject}" (${email.sender}): ${err.message}`);
    }
  }

  console.log(`\n${processed} of ${emails.length} newsletter${emails.length === 1 ? '' : 's'} processed.`);
  if (processed > 0) {
    console.log('Next: run "npm run update-beliefs" to review belief updates.');
  }
}

main().catch(err => {
  console.error('\n✗ Pipeline failed:', err.message);
  process.exit(1);
});
```

- [ ] **Step 2: Verify syntax**

```bash
node --check scripts/fetch-newsletters.js
```

Expected: No output.

- [ ] **Step 3: Commit**

```bash
git add scripts/fetch-newsletters.js
git commit -m "feat: add fetch-newsletters pipeline script"
```

---

## Task 6: scripts/update-beliefs.js — belief approval loop

**Files:**
- Create: `scripts/update-beliefs.js`

Reads recent Intelligence rows and current Beliefs, asks Gemini to propose updates, and runs an interactive terminal loop. Typed edits replace the `belief_statement` field only. Calls `syncBeliefStatement()` after any accepted proposals.

- [ ] **Step 1: Create scripts/update-beliefs.js**

```js
'use strict';

require('dotenv/config');
const readline = require('readline');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const {
  getRecentIntelligence,
  getBeliefs,
  appendBelief,
  updateBelief,
  syncBeliefStatement,
  readContext,
} = require('../lib/sheets');

const MODEL = 'gemini-1.5-flash';
const DAYS = 7;

function getGenAI() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Missing GEMINI_API_KEY in .env');
  return new GoogleGenerativeAI(apiKey);
}

async function proposeBeliefUpdates(context, intelligence, beliefs) {
  const genAI = getGenAI();
  const model = genAI.getGenerativeModel({ model: MODEL });

  const prompt = `You are a strategic analyst helping evolve a professional thesis based on recent intelligence.

About the analyst:
${context.who_am_i}

Current beliefs:
${JSON.stringify(beliefs.map(b => ({
  belief_id: b.belief_id,
  belief_statement: b.belief_statement,
  confidence_trajectory: b.confidence_trajectory,
  status: b.status,
})), null, 2)}

New intelligence from the last 7 days (key insights only):
${JSON.stringify(intelligence.map(r => ({
  source: r.source,
  pillar: r.pillar,
  subject: r.subject,
  key_insight: r.key_insight,
})), null, 2)}

Based on this intelligence, propose belief updates as a raw JSON array (no markdown, no code fences).
Each item must have:
- "type": "new" or "update"
- For "new": belief_id (url-slug), belief_statement, confidence_trajectory (Forming|Strengthening|Confident|Weakening), time_horizon (Short-term|Long-term|Enduring), supporting_evidence (newsletter names/dates), internal_tensions, origin_pillars (Signal|Strategy|Market), status (Forming|Core Belief)
- For "update": belief_id (must match an existing belief exactly), and only the fields that are changing

Propose only meaningful updates — not one belief per newsletter. Return [] if nothing significant emerged.`;

  const result = await model.generateContent(prompt);
  const raw = result.response.text().trim();
  const cleaned = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(`Gemini returned invalid JSON for belief proposals.\nRaw: ${raw}`);
  }
}

function formatProposal(proposal, beliefs) {
  const divider = '─'.repeat(45);
  const typeLabel = proposal.type === 'new'
    ? 'NEW BELIEF'
    : `UPDATE — ${proposal.belief_id}`;

  // For updates, show the new belief_statement if provided, else show the existing one
  let statement = proposal.belief_statement;
  if (!statement && proposal.type === 'update') {
    const existing = beliefs.find(b => b.belief_id === proposal.belief_id);
    statement = existing ? existing.belief_statement : '(existing statement unchanged)';
  }

  return [
    '',
    divider,
    typeLabel,
    `"${statement}"`,
    `Confidence: ${proposal.confidence_trajectory || '—'} | Horizon: ${proposal.time_horizon || '—'}`,
    `Evidence: ${proposal.supporting_evidence || '—'}`,
    divider,
  ].join('\n');
}

async function main() {
  console.log('\n=== Newsletter Intelligence — Update Beliefs ===\n');

  const [intelligence, beliefs, context] = await Promise.all([
    getRecentIntelligence(DAYS),
    getBeliefs(),
    readContext(),
  ]);

  if (intelligence.length === 0) {
    console.log('No intelligence from the last 7 days. Run "npm run fetch" first.');
    return;
  }

  console.log(`Found ${intelligence.length} intelligence rows and ${beliefs.length} existing beliefs.`);
  console.log('Asking Gemini to propose belief updates...\n');

  let proposals;
  try {
    proposals = await proposeBeliefUpdates(context, intelligence, beliefs);
  } catch (err) {
    console.error('✗ Failed to get belief proposals:', err.message);
    process.exit(1);
  }

  if (!proposals || proposals.length === 0) {
    console.log('No belief updates proposed this week.');
    return;
  }

  console.log(`${proposals.length} proposal${proposals.length === 1 ? '' : 's'} to review:\n`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = q => new Promise(resolve => rl.question(q, resolve));

  let written = 0;
  for (const proposal of proposals) {
    console.log(formatProposal(proposal, beliefs));
    const answer = await ask('Accept? [y] [n] or type an edit to the belief statement: ');
    const trimmed = answer.trim();

    if (trimmed.toLowerCase() === 'n') {
      console.log('Skipped.');
      continue;
    }

    // Typed text replaces belief_statement; anything else is accepted as-is
    if (trimmed.toLowerCase() !== 'y') {
      proposal.belief_statement = trimmed;
    }

    if (proposal.type === 'new') {
      const { type, ...beliefData } = proposal;
      await appendBelief(beliefData);
    } else {
      const { type, belief_id, ...changedFields } = proposal;
      await updateBelief(belief_id, changedFields);
    }

    console.log('✓ Saved.');
    written++;
  }

  rl.close();

  if (written > 0) {
    console.log('\nSyncing belief statements to Context tab...');
    await syncBeliefStatement();
    console.log(`✓ ${written} belief${written === 1 ? '' : 's'} updated. Context tab synced.`);
  } else {
    console.log('\nNo beliefs were accepted. Nothing written.');
  }
}

main().catch(err => {
  console.error('\n✗ Belief update failed:', err.message);
  process.exit(1);
});
```

- [ ] **Step 2: Verify syntax**

```bash
node --check scripts/update-beliefs.js
```

Expected: No output.

- [ ] **Step 3: Run full test suite to confirm no regressions**

```bash
npm test
```

Expected: 23 tests pass.

- [ ] **Step 4: Commit**

```bash
git add scripts/update-beliefs.js
git commit -m "feat: add update-beliefs terminal approval loop"
```

---

## Task 7: Update README and final verification

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Add Sub-project 2 section to README.md**

Add the following after the existing `## Scripts` table:

```markdown
## Sub-project 2: Newsletter Pipeline

### One-time Gmail setup

1. In [Google Cloud Console](https://console.cloud.google.com), enable the **Gmail API** on the same project used for Sheets
2. Go to **APIs & Services → Credentials → Create Credentials → OAuth 2.0 Client ID**
3. Application type: **Desktop app** → download JSON → save to `secrets/gmail-credentials.json`
4. Add to `.env`:
   ```
   GMAIL_CREDENTIALS_PATH=./secrets/gmail-credentials.json
   GMAIL_TOKEN_PATH=./secrets/gmail-token.json
   ```

### One-time Gemini setup

1. Go to [https://aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey)
2. Create an API key → add to `.env`:
   ```
   GEMINI_API_KEY=your-key-here
   ```

### Configure your newsletter sources

Edit the `SOURCES` array in `scripts/fetch-newsletters.js`:
```js
const SOURCES = [
  { sender: 'exact-sender@domain.com', pillar: 'Signal'   },
  { sender: 'exact-sender@domain.com', pillar: 'Strategy' },
  { sender: 'exact-sender@domain.com', pillar: 'Market'   },
];
```
Pillar must be one of: `Signal`, `Strategy`, `Market`.

### Weekly workflow

```bash
npm run fetch           # fetch + analyse newsletters → writes to Intelligence tab
npm run update-beliefs  # review Gemini belief proposals → approves → syncs Context tab
```

First `npm run fetch` will open a browser for Gmail OAuth consent. Subsequent runs are silent.
```

- [ ] **Step 2: Final syntax check all new files**

```bash
node --check lib/gmail.js lib/clean.js lib/analyse.js scripts/fetch-newsletters.js scripts/update-beliefs.js
```

Expected: No output from any file.

- [ ] **Step 3: Confirm test suite still passes**

```bash
npm test
```

Expected: 23 tests pass.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: add Sub-project 2 setup and usage to README"
```

---

## One-Time Manual Setup Checklist

Complete before running the pipeline for the first time:

- [ ] Enable **Gmail API** in Google Cloud Console (same project as Sheets)
- [ ] Create **OAuth 2.0 Client ID** (Desktop app) → download JSON → save to `secrets/gmail-credentials.json`
- [ ] Get **Gemini API key** from aistudio.google.com → add to `.env`
- [ ] Fill in `GMAIL_CREDENTIALS_PATH`, `GMAIL_TOKEN_PATH`, `GEMINI_API_KEY` in `.env`
- [ ] Update `SOURCES` array in `scripts/fetch-newsletters.js` with your exact sender email addresses
- [ ] Run `npm run fetch` — browser will open for Gmail consent on first run
