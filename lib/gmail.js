'use strict';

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
    throw new Error(
      'Missing GMAIL_TOKEN_PATH in .env — set to a writable path like ./secrets/gmail-token.json (created automatically on first run)'
    );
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
          date: (() => {
            const d = new Date(dateHeader);
            return isNaN(d.getTime()) ? new Date().toISOString().split('T')[0] : d.toISOString().split('T')[0];
          })(),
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
  // Helper: decode a part's inline body data
  function decodePartData(part) {
    if (part && part.body && part.body.data) {
      return Buffer.from(part.body.data, 'base64').toString('utf8');
    }
    return null;
  }

  // Direct single-part payloads
  if (payload.mimeType === 'text/plain') {
    const decoded = decodePartData(payload);
    if (decoded !== null) return decoded;
  }
  if (payload.mimeType === 'text/html') {
    const decoded = decodePartData(payload);
    if (decoded !== null) return decoded;
  }

  if (payload.parts) {
    // Try text/plain first (inline only)
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body && part.body.data) {
        return Buffer.from(part.body.data, 'base64').toString('utf8');
      }
    }
    // Fall back to text/html (inline only)
    for (const part of payload.parts) {
      if (part.mimeType === 'text/html' && part.body && part.body.data) {
        return Buffer.from(part.body.data, 'base64').toString('utf8');
      }
    }
    // Recurse into nested multipart containers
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
