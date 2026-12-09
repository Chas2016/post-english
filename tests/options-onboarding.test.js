'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { homedir, tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

// Use CHROME_BIN to run against another Chrome or Chromium installation.
const chrome = process.env.CHROME_BIN || [
  ...(globSync?.(path.join(homedir(), '.cache/puppeteer/chrome-headless-shell/*/*/chrome-headless-shell')) || []),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].find(existsSync);

function installStub() {
  const config = { activeProvider: 'deepseek', providers: {
    deepseek: { apiKey: '', model: 'ds-fixture' },
    minimax: { apiKey: '', model: 'mm-fixture' }
  } };
  const seen = [];
  let reusable = true;
  globalThis.fixture = { seen, setReusable: (value) => { reusable = value; } };
  globalThis.chrome ??= {};
  globalThis.chrome.runtime = {
    async sendMessage(message) {
      seen.push([message.type]);
      if (message.type === 'GET_CONFIG') return structuredClone(config);
      if (message.type === 'SAVE_CONFIG') {
        const { providers, ...settings } = message.config;
        Object.assign(config, settings);
        Object.assign(config.providers, providers);
        return { ok: true, config: structuredClone(config) };
      }
      return { ok: false };
    }
  };
  globalThis.chrome.tabs = {
    async query() { return [{ id: 1, lastAccessed: 1 }, { id: 2, lastAccessed: 5 }]; },
    async sendMessage(id, message) {
      seen.push([message.type, id]);
      return { available: reusable };
    },
    async update(id) { seen.push(['activate', id]); return { id }; },
    async create({ url }) { seen.push(['open', url]); return { id: 3 }; }
  };
}

async function runFixture() {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  const output = document.getElementById('fixture-result');
  function expect(value) { if (!value) throw new Error('Assertion failed'); }
  try {
    await tick();
    const panel = document.getElementById('first-post');
    const advanced = document.getElementById('mm-model-choice').closest('details');
    expect(panel.hidden && !advanced.open);
    document.getElementById('mm-key').value = 'synthetic-test-key';
    document.querySelector('[data-provider="minimax"]').requestSubmit();
    await tick();
    expect(!panel.hidden && document.getElementById('default-provider').value === 'minimax');
    expect(!fixture.seen.some(([type]) => type === 'open' || type === 'DO_TRANSLATE'));
    const cta = document.getElementById('open-first-post');
    cta.click();
    await tick();
    expect(fixture.seen.some(([type, id]) => type === 'activate' && id === 2));
    fixture.setReusable(false);
    cta.click();
    await tick();
    expect(fixture.seen.some(([type, url]) => type === 'open' &&
      url === 'https://x.com/NASA/status/1546621144358391808'));
    expect(!fixture.seen.some(([type]) => type === 'DO_TRANSLATE'));
    const provider = document.getElementById('default-provider');
    provider.value = 'deepseek';
    provider.dispatchEvent(new Event('change'));
    await tick();
    expect(panel.hidden);
    output.textContent = 'ok';
  } catch (error) {
    output.textContent = encodeURIComponent(error.stack);
  }
}

test('settings guide a saved provider to a real X post without generating automatically', {
  skip: chrome ? false : 'Set CHROME_BIN to run the browser fixture'
}, (t) => {
  const temporary = mkdtempSync(path.join(tmpdir(), 'options-onboarding-'));
  t.after(() => rmSync(temporary, { force: true, recursive: true }));
  const file = path.join(temporary, 'index.html');
  const optionsDir = path.join(__dirname, '..', 'options');
  const html = readFileSync(path.join(optionsDir, 'options.html'), 'utf8')
    .replace('<script src="options.js" defer></script>', '');
  const source = readFileSync(path.join(optionsDir, 'options.js'), 'utf8');
  writeFileSync(file, html.replace('</body>', `<pre id="fixture-result"></pre>
    <script>(${installStub})();</script><script>${source}</script>
    <script>(${runFixture})();</script></body>`));
  const result = spawnSync(chrome, [
    '--headless', '--disable-gpu', '--no-sandbox', '--disable-breakpad', '--disable-background-networking',
    ...(process.platform === 'darwin' ? ['--single-process'] : []),
    '--no-first-run', `--user-data-dir=${path.join(temporary, 'profile')}`, '--virtual-time-budget=2000',
    '--dump-dom', pathToFileURL(file).href
  ], { encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, [result.error?.message, result.signal, result.stderr].filter(Boolean).join('\n'));
  const report = result.stdout.match(/<pre id="fixture-result">(.+?)<\/pre>/)?.[1];
  assert.equal(report && decodeURIComponent(report), 'ok');
});
