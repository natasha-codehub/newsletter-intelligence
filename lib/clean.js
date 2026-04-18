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
