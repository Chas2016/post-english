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
  const listeners = [];
  const feed = document.getElementById('fixture-feed');
  globalThis.fixture = { seen, setFeed: (markup) => { feed.innerHTML = markup; } };
  globalThis.chrome ??= {};
  globalThis.chrome.runtime = {
    onMessage: { addListener: (listener) => listeners.push(listener) },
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
      if (id !== 2) throw new Error('No content script');
      return new Promise((resolve) => listeners[0](message, {}, resolve));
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
    const post = (body) => `<article data-testid="tweet">
      <a href="/writer/status/42"><time>Now</time></a>${body}</article>`;
    for (const [name, markup, expected] of [
      ['English post', post('<div data-testid="tweetText" lang="en">A good call.</div>'), ['activate', 2]],
      ['Chinese-only feed', post('<div data-testid="tweetText" lang="zh">一条中文帖。</div>'), ['open', 'https://x.com/NASA/status/1546621144358391808']],
      ['Article without text', post(''), ['open', 'https://x.com/NASA/status/1546621144358391808']],
      ['Empty feed', '', ['open', 'https://x.com/NASA/status/1546621144358391808']]
    ]) {
      fixture.setFeed(markup);
      const start = fixture.seen.length;
      cta.click();
      await tick();
      const actions = fixture.seen.slice(start).filter(([type]) => type !== 'GET_X_LEARNING_PAGE');
      if (JSON.stringify(actions) !== JSON.stringify([expected])) {
        throw new Error(`${name}: expected ${JSON.stringify([expected])}, got ${JSON.stringify(actions)}`);
      }
    }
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
  const learning = ['x-context.js', 'x-learning-ui.js', 'x-learning.js']
    .map((name) => readFileSync(path.join(optionsDir, '..', name), 'utf8')).join('\n');
  writeFileSync(file, html.replace('</body>', `<section id="fixture-feed"></section><pre id="fixture-result"></pre>
    <script>(${installStub})();</script><script>${learning}</script><script>${source}</script>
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
