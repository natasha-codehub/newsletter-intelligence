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
