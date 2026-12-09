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

function installChromeStub() {
  let requests = 0;
  globalThis.chrome ??= {};
  globalThis.chrome.runtime = {
    onMessage: { addListener() {} },
    async sendMessage({ type }) {
      if (type === 'GET_CONFIG') {
        return { autoTranslate: true, displayMode: 'study', activeProvider: 'deepseek',
          providers: { deepseek: { apiKey: 'fixture' } } };
      }
      if (type === 'DO_TRANSLATE') {
        requests++;
        if (requests === 2) await new Promise((resolve) => setTimeout(resolve, 50));
        return requests < 3 ? { ok: false, error: '模拟网络失败' } : { ok: true, translations: ['示例译文'] };
      }
      return { ok: false };
    }
  };
  globalThis.chrome.storage = { onChanged: { addListener() {} } };
  globalThis.translationRequests = () => requests;
}

async function runFixture() {
  const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
  const output = document.getElementById('results');
  function expect(actual, expected) {
    if (actual !== expected) throw new Error(`Expected ${expected}, got ${actual}`);
  }

  try {
    await tick(300);
    const button = document.querySelector('#sample + .tr-target-block .tr-study-toggle');
    const translation = button.nextElementSibling;
    expect(translationRequests(), 0);
    button.click();
    await tick();
    expect(button.textContent, '重试翻译');
    expect(translation.textContent, '翻译失败：模拟网络失败');

    button.click();
    expect(translationRequests(), 2);
    expect(button.getAttribute('aria-expanded'), 'true');
    expect(translation.textContent, '翻译中…');
    button.click();
    await tick(70);
    expect(button.textContent, '查看译文');
    expect(button.getAttribute('aria-expanded'), 'false');
    expect(translation.hidden, true);

    button.click();
    await tick();
    expect(translationRequests(), 3);
    expect(translation.textContent, '示例译文');
    button.click();
    button.click();
    expect(translationRequests(), 3);
    output.textContent = 'ok';
  } catch (error) {
    output.textContent = error.message;
  }
}

test('study translation retries from the error without closing the result', {
  skip: chrome ? false : 'Set CHROME_BIN to run the browser fixture'
}, (t) => {
  const temporary = mkdtempSync(path.join(tmpdir(), 'content-study-'));
  t.after(() => rmSync(temporary, { force: true, recursive: true }));
  const fixture = path.join(temporary, 'index.html');
  const source = readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
  writeFileSync(fixture, `<!doctype html><meta charset="utf-8"><main><p id="sample" lang="en">This is a sample sentence.</p></main>
    <pre id="results"></pre><script>(${installChromeStub})();</script><script>${source}</script>
    <script>(${runFixture})();</script>`);
  const platformArgs = process.platform === 'darwin' ? ['--single-process'] : [];
  const result = spawnSync(chrome, [
    '--headless', '--disable-gpu', '--no-sandbox', '--disable-breakpad', '--disable-background-networking',
    ...platformArgs,
    '--no-first-run', `--user-data-dir=${path.join(temporary, 'profile')}`, '--virtual-time-budget=2000',
    '--dump-dom', pathToFileURL(fixture).href
  ], { encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, [result.error?.message, result.signal, result.stderr].filter(Boolean).join('\n'));
  assert.equal(result.stdout.match(/<pre id="results">(.+?)<\/pre>/)?.[1], 'ok');
});
