require('dotenv').config();

const { chromium } = require('playwright-core');

// Minimal remote-browser check: Playwright over CDP against Browserless.
// Usage: npm run browserless:smoke (needs BROWSERLESS_TOKEN in backend/.env).
const DEFAULT_ENDPOINT = 'wss://production-sfo.browserless.io';
const TARGET_URL = process.env.BROWSERLESS_TARGET_URL || 'https://example.com/';
const TIMEOUT_MS = Number(process.env.BROWSERLESS_TIMEOUT_MS || 30000);

function redact(value, token) {
  if (!token) return value;
  return String(value).split(token).join('[redacted]');
}

function buildEndpoint(token) {
  const base = String(process.env.BROWSERLESS_URL || DEFAULT_ENDPOINT).replace(/\/+$/, '');
  return `${base}?token=${encodeURIComponent(token)}`;
}

async function main() {
  const token = String(process.env.BROWSERLESS_TOKEN || '').trim();

  if (!token) {
    console.error('BROWSERLESS_TOKEN is not set. Add it to backend/.env, then run this script again.');
    process.exitCode = 1;
    return;
  }

  let browser;

  try {
    browser = await chromium.connectOverCDP(buildEndpoint(token), { timeout: TIMEOUT_MS });

    // The default context keeps the remote launch settings.
    const context = browser.contexts()[0] || (await browser.newContext());
    const page = await context.newPage();

    try {
      const response = await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_MS });
      const title = await page.title();

      console.log(
        `Browserless answered: ${TARGET_URL} -> HTTP ${response ? response.status() : 'n/a'}, title "${title}"`
      );
    } finally {
      await page.close();
    }
  } catch (error) {
    console.error(`Browserless request failed: ${redact(error && error.message, token)}`);
    process.exitCode = 1;
  } finally {
    // Closing the browser also releases the remote Browserless session.
    if (browser) await browser.close().catch(() => {});
  }
}

main().catch((error) => {
  console.error(`Browserless check crashed: ${redact(error && error.message, String(process.env.BROWSERLESS_TOKEN || '').trim())}`);
  process.exitCode = 1;
});
