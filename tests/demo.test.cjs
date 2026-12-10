'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { homedir, tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

const chrome = process.env.CHROME_BIN || [
  ...globSync(path.join(homedir(), '.cache/puppeteer/chrome-headless-shell/*/*/chrome-headless-shell')),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].find(existsSync);
const root = path.join(__dirname, '..');

function exerciseDemo() {
  const get = (id) => document.getElementById(id);
  const assert = (condition, message) => { if (!condition) throw new Error(message); };
  const visible = (id) => get(id).getClientRects().length > 0;
  const form = get('review-form');
  const choose = (value) => form.querySelector('input[value="' + value + '"]').click();
  const attempt = form.querySelector('button[type="submit"]');

  try {
    assert(visible('read-step') && !visible('saved-step') && !visible('review-step'), 'initial read step');
    get('explain').click();
    assert(visible('explanation') && get('explain').getAttribute('aria-expanded') === 'true', 'explanation opens');
    get('save').click();
    assert(visible('saved-step') && document.activeElement === get('saved-heading'), 'save and focus');
    get('next-post').click();
    assert(visible('review-step') && !visible('review-result'), 'answer is hidden before trying');
    attempt.click();
    assert(!visible('review-result'), 'requires a choice');
    choose('remove');
    attempt.click();
    assert(visible('review-result') && get('result-heading').textContent.includes('这次的答案'), 'wrong answer feedback');
    assert(document.activeElement === get('result-heading'), 'focus moves to result');
    get('restart').click();
    assert(visible('read-step') && !visible('explanation'), 'restart returns to the initial step');
    assert(!form.querySelector('input:checked'), 'restart clears the last answer');
    get('explain').click();
    get('save').click();
    get('next-post').click();
    choose('launch');
    attempt.click();
    assert(visible('review-result') && get('result-heading').textContent.includes('答对了'), 'correct answer feedback');
    assert(window.demoExternalCalls === 0, 'demo does not call network or storage APIs');
    get('test-result').textContent = 'passed';
  } catch (error) {
    get('test-result').textContent = error.message;
  }
}

test('popup offers a local demo without changing declared permissions', () => {
  const popup = readFileSync(path.join(root, 'popup/popup.html'), 'utf8');
  assert.match(popup, /href="\.\.\/demo\/demo\.html" target="_blank" rel="noopener"/);
  const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.ok(manifest.web_accessible_resources.every(({ resources }) => !resources.some((p) => p.startsWith('demo/'))));
});

test('demo reads, saves and reviews without network or storage access', { skip: !chrome }, (t) => {
  const work = mkdtempSync(path.join(tmpdir(), 'post-english-demo-test-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const html = readFileSync(path.join(root, 'demo/demo.html'), 'utf8');
  const demo = readFileSync(path.join(root, 'demo/demo.js'), 'utf8');
  const fixture = path.join(work, 'demo.html');
  const guard = `<script>
    window.demoExternalCalls = 0;
    const forbidden = () => { window.demoExternalCalls++; throw new Error('External call'); };
    for (const key of ['chrome', 'fetch', 'XMLHttpRequest', 'localStorage', 'sessionStorage', 'indexedDB']) {
      Object.defineProperty(window, key, { get: forbidden });
    }
  </script>`;
  writeFileSync(fixture, html.replace('</head>', guard + '</head>').replace('</body>',
    `<output id="test-result"></output><script>document.addEventListener('DOMContentLoaded', ${exerciseDemo});</script></body>`));
  writeFileSync(path.join(work, 'demo.js'), demo);
  writeFileSync(path.join(work, 'demo.css'), readFileSync(path.join(root, 'demo/demo.css'), 'utf8'));

  const run = spawnSync(chrome, [
    '--headless', '--no-sandbox', '--disable-gpu', '--no-first-run',
    '--disable-background-networking',
    ...(process.platform === 'darwin' ? ['--single-process'] : []),
    `--user-data-dir=${path.join(work, 'profile')}`, '--dump-dom', pathToFileURL(fixture).href
  ], { encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0, run.error?.message || run.stderr);
  assert.equal(run.stdout.match(/<output id="test-result">(.*?)<\/output>/)?.[1], 'passed');
});

test('popup prioritizes the offline demo only when neither provider is configured', { skip: !chrome }, (t) => {
  const work = mkdtempSync(path.join(tmpdir(), 'post-english-popup-test-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const file = path.join(work, 'popup.html');
  const popupDir = path.join(root, 'popup');
  const html = readFileSync(path.join(popupDir, 'popup.html'), 'utf8');
  const setup = `<script>
    let onStorageChange;
    const providers = { deepseek: { hasKey: false }, minimax: { hasKey: false } };
    const calls = [];
    globalThis.chrome ??= {};
    Object.assign(chrome, {
      runtime: { async sendMessage({ type }) {
        calls.push(type);
        if (type === 'GET_CONFIG') return { activeProvider: 'deepseek', providers: structuredClone(providers) };
        return { ok: false };
      } },
      tabs: {
        async query() { return [{ id: 1, url: 'https://example.test/' }]; },
        async sendMessage() { return { enabled: false, mode: 'study' }; }
      },
      commands: { async getAll() { return []; } },
      storage: { onChanged: { addListener(listener) { onStorageChange = listener; } } }
    });
  </script>`;
  const exercise = `<output id="test-result"></output><script>
    async function runTest() {
      const out = document.getElementById('test-result');
      const tick = () => new Promise(resolve => setTimeout(resolve, 0));
      const demo = document.querySelector('.demo-link');
      const reading = document.querySelector('.reading');
      try {
        await tick();
        if (reading.previousElementSibling !== demo) throw Error('fresh install did not put demo first');
        if (demo.getBoundingClientRect().top >= reading.getBoundingClientRect().top) throw Error('demo not visually above reading');
        if (!demo.getAttribute('href').endsWith('/demo/demo.html')) throw Error('demo is not a local link');
        providers.minimax.hasKey = true;
        onStorageChange({ providerApiKeys: {} }, 'local');
        await tick();
        if (reading.nextElementSibling !== demo) throw Error('alternate configured provider should keep reading first');
        providers.minimax.hasKey = false;
        onStorageChange({ providerApiKeys: {} }, 'local');
        await tick();
        if (reading.previousElementSibling !== demo) throw Error('removing the last key did not restore demo first');
        if (calls.some(type => !['GET_CONFIG', 'GET_TOKEN_USAGE'].includes(type))) throw Error('unexpected background request');
        out.textContent = 'passed';
      } catch (error) {
        out.textContent = error.message;
      }
    }
    runTest();
  </script>`;
  writeFileSync(file, html.replace('</head>', setup + '</head>').replace('</body>', exercise + '</body>'));
  for (const name of ['popup.js', 'popup.css']) {
    writeFileSync(path.join(work, name), readFileSync(path.join(popupDir, name)));
  }

  const run = spawnSync(chrome, [
    '--headless', '--no-sandbox', '--disable-gpu', '--no-first-run',
    '--disable-background-networking',
    ...(process.platform === 'darwin' ? ['--single-process'] : []),
    `--user-data-dir=${path.join(work, 'profile')}`, '--virtual-time-budget=2000',
    '--dump-dom', pathToFileURL(file).href
  ], { encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0, run.error?.message || run.stderr);
  assert.equal(run.stdout.match(/<output id="test-result">(.*?)<\/output>/)?.[1], 'passed');
});
