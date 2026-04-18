# Newsletter Intelligence

Automated newsletter analysis and LinkedIn content generation. Built in Node.js, powered by Google Gemini, backed by Google Sheets.

## One-Time Setup

### 1. Google Cloud credentials

1. Go to [console.cloud.google.com](https://console.cloud.google.com)
2. Create a project → Enable **Google Sheets API**
3. Create a **Service Account** → Actions → Manage Keys → Add Key → JSON → save to `secrets/service-account.json`
4. Create a new Google Spreadsheet called **"Natasha's Intelligence"** with 4 tabs: `Context`, `Intelligence`, `Beliefs`, `Content`
5. Share the spreadsheet with the Service Account email (from `client_email` in the JSON) as **Editor**

### 2. Environment

```bash
cp .env.example .env
# Edit .env: add SPREADSHEET_ID (from the spreadsheet URL) and confirm GOOGLE_SERVICE_ACCOUNT_KEY_PATH
```

### 3. Install and initialise

```bash
npm install
npm run init-spreadsheet   # writes header rows to all 4 tabs (run once)
npm run setup              # writes your profile to the Context tab
```

## Scripts

| Command | What it does |
|---------|-------------|
| `npm run setup` | Write/update your profile in the Context tab |
| `npm run init-spreadsheet` | Write header rows to all 4 tabs (one-time) |
| `npm run fetch` | Fetch + analyse newsletters → writes to Intelligence tab |
| `npm run update-beliefs` | Review belief proposals → approve → sync Context tab |
| `npm run serve` | Start local web server → open http://localhost:3000 to generate posts |
| `npm test` | Run unit tests |

## Structure

```
lib/sheets.js                ← Google Sheets client (all functions, used by all scripts)
scripts/setup.js             ← Interactive profile setup
scripts/init-spreadsheet.js ← One-time header initialisation
tests/sheets.test.js        ← Unit tests
```

## Spreadsheet tabs

| Tab | Purpose |
|-----|---------|
| **Context** | Master profile (who_am_i, audience, topics, pillars, belief_statement) |
| **Intelligence** | One row per newsletter analysed, across 3 pillars: Signal, Strategy, Market |
| **Beliefs** | Evolving thesis layer — Core Beliefs sync back to Context |
| **Content** | LinkedIn post queue — question → answer → short/long post → published |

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
