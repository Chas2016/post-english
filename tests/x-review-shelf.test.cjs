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

async function exerciseShelf() {
  const check = (actual, expected) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error('Expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
    }
  };
  const summary = () => [...document.querySelectorAll('.xl-saved-heading')].map(node => node.textContent);
  const jump = () => document.querySelector('.xl-review-jump');
  const label = () => document.activeElement.textContent;
  const fixture = (id, value, dueAt) => ({
    id, expression: { text: value }, post: { id, url: 'https://x.com/example/status/' + id },
    ...(dueAt !== undefined ? { review: { attempts: 0, dueAt } } : {})
  });
  const anchor = document.querySelector('button');
  const output = document.querySelector('output');
  const now = Date.now();
  const realNow = Date.now;
  Date.now = () => now;
  const first = fixture('100', 'roll out', now - 1000);
  const second = fixture('200', 'look up', now);
  const future = fixture('300', 'try out', now + 100000);
  const legacy = fixture('400', 'stand out');
  let items = [future, second, legacy, first];
  let reviewed = [];
  let progress = [];

  const ui = globalThis.XLearningUI.create({
    onList: async () => items,
    onReview: async ({ item, context }) => {
      reviewed.push([item.id, context.current.id]);
      return { prompt: 'Choose the meaning.', quote: 'They roll out a tool.', options: ['Launch', 'Cancel'],
        answerIndex: 0, explanation: 'Launch.' };
    },
    onProgress: async ({ item, correct }) => {
      progress.push([item.id, correct]);
      item.review.dueAt = now + 100000;
    }
  });
  try {
    await ui.openSaved({ anchor, context: { current: { id: '100' } } });
    check(summary(), ['roll out', 'look up', 'try out', 'stand out']);
    check(items.map(item => item.id), ['300', '200', '400', '100']);
    check(jump().textContent, '今日可复习 2 条');
    check(document.querySelector('.xl-saved-item .xl-progress').textContent, '待复习');
    jump().click();
    check(label(), '在 X 找例句');
    check(new URL(document.activeElement.href).searchParams.get('q'), '"roll out" lang:en');
    check(reviewed, []);

    ui.closeShelf();
    await ui.openSaved({ anchor, context: { current: { id: '500' } } });
    jump().click();
    check(label(), '用当前帖复习');
    check(reviewed, []);
    document.activeElement.click();
    await Promise.resolve();
    check(reviewed, [['100', '500']]);
    document.querySelector('.xl-answer').click();
    await Promise.resolve();
    check(progress, [['100', true]]);
    document.querySelector('.xl-review > button').click();
    await Promise.resolve();
    check(jump().textContent, '今日可复习 1 条');
    check(summary(), ['look up', 'try out', 'stand out', 'roll out']);
    check(label(), 'roll out');

    ui.closeShelf();
    items = [legacy, future];
    await ui.openSaved({ anchor });
    check(jump(), null);
    check(document.querySelector('.xl-shelf-body > .xl-status').textContent, '今日可复习 0 条');
    check(summary(), ['stand out', 'try out']);

    ui.closeShelf();
    items = [];
    await ui.openSaved({ anchor });
    check(jump(), null);
    check(document.querySelector('.xl-shelf-body > .xl-status').textContent.startsWith('还没有收藏'), true);
    output.textContent = 'passed';
  } catch (error) {
    output.textContent = error.message;
  } finally {
    Date.now = realNow;
  }
}

test('due review shelf prioritizes and focuses actionable review without starting a request', { skip: !chrome }, (t) => {
  const temporary = mkdtempSync(path.join(tmpdir(), 'x-review-shelf-'));
  t.after(() => rmSync(temporary, { force: true, recursive: true }));
  const fixture = path.join(temporary, 'index.html');
  const source = readFileSync(path.join(__dirname, '..', 'x-learning-ui.js'), 'utf8');
  writeFileSync(fixture, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body><button>我的表达</button>
    <output></output><script>${source}\n(${exerciseShelf})();</script></body></html>`);
  const platformArgs = process.platform === 'darwin' ? ['--single-process'] : [];
  const result = spawnSync(chrome, [
    '--headless', '--disable-gpu', '--no-sandbox', '--disable-breakpad', '--disable-background-networking',
    ...platformArgs,
    '--no-first-run', `--user-data-dir=${path.join(temporary, 'profile')}`, '--dump-dom', pathToFileURL(fixture).href
  ], { encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, [result.error?.message, result.signal, result.stderr].filter(Boolean).join('\n'));
  assert.equal(result.stdout.match(/<output>(.*?)<\/output>/)?.[1], 'passed');
});
