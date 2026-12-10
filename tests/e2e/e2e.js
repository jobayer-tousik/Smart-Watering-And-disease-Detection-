/* Browser tests for the PlantRail website.

   Starts its own server with the simulated hardware on port 8765 and an empty temporary data folder,
   opens the site in Chrome (or Edge), clicks through every page and checks the important features.

     cd tests/e2e && npm install && npm test

   Settings (environment variables):
     CHROME_PATH   the browser to drive (found automatically on macOS / Windows / Linux in the usual places)
     PYTHON        the Python with the server requirements (default: the repo's .venv)
     HEADFUL=1     show the browser window while the test runs                                              */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const puppeteer = require('puppeteer-core');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = 8765;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const c = {
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
    win32: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'],
    linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  }[process.platform] || [];
  const hit = c.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('No Chrome / Edge found: set CHROME_PATH');
  return hit;
}

function findPython() {
  if (process.env.PYTHON) return process.env.PYTHON;
  const venv = process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python';
  return fs.existsSync(path.join(ROOT, venv)) ? path.join(ROOT, venv) : 'python3';
}

async function startServer() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'plantrail-e2e-'));
  const srv = spawn(findPython(), ['-m', 'server', '--mock'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: data, AI_PROVIDER: 'demo',
           TELEGRAM_BOT_TOKEN: '', SMTP_HOST: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  srv.stdout.on('data', (d) => { log += d; });
  srv.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE + '/api/status')).ok) return srv; } catch { /* not up yet */ }
    if (srv.exitCode !== null) break;
    await sleep(250);
  }
  srv.kill();
  throw new Error('Server did not start:\n' + log);
}

const results = [];
async function check(name, fn) {
  const t = Date.now();
  try { await fn(); results.push([true, name]); console.log(`  ✓ ${name} (${Date.now() - t} ms)`); }
  catch (e) { results.push([false, name]); console.log(`  ✗ ${name}\n      ${String(e.message).split('\n').join('\n      ')}`); }
}

(async () => {
  const srv = await startServer();
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: process.env.HEADFUL ? false : 'new' });
  const errors = [];
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 860 });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('dialog', (d) => d.accept());
    const go = async (tab) => { await page.evaluate((t) => { location.hash = t; }, tab); await sleep(700); };
    const visible = (sel) => page.$eval(sel, (e) => !e.closest('[hidden]') && e.getBoundingClientRect().height > 0);

    await page.goto(BASE + '/#home', { waitUntil: 'networkidle2' });
    console.log('PlantRail browser tests');

    await check('home: status pills and the 7 status tiles fill in', async () => {
      await page.waitForFunction(() => document.querySelectorAll('#tiles .tile:not(.sk)').length >= 7, { timeout: 8000 });
      await page.waitForFunction(() => document.querySelectorAll('#overview .ov:not(.sk)').length === 4, { timeout: 8000 });
    });

    await check('navigation: every tab opens its page', async () => {
      for (const tab of ['diagnosis', 'care', 'history', 'home']) {
        await go(tab);
        assert.equal(await page.$eval(`.tabs [data-tab="${tab}"], [data-tab="${tab}"]`, (e) => e.classList.contains('on')), true, tab);
        assert.equal(await visible(`#view-${tab}`), true, tab);
      }
    });

    await check('theme: dark mode switches and is remembered', async () => {
      const before = await page.evaluate(() => document.documentElement.dataset.theme || 'light');
      await page.click('#themeBtn'); await sleep(900);
      const after = await page.evaluate(() => document.documentElement.dataset.theme);
      assert.notEqual(after, before);
      assert.equal(await page.evaluate(() => localStorage.getItem('plantrail.theme')), after);
      await page.click('#themeBtn'); await sleep(900);
    });

    await check('care: water pot 1 drives the carriage and logs it', async () => {
      await go('care');
      await page.evaluate(() => fetch('/api/device/water', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pot: 1, secs: 1, force: 1 }) }));
      await page.waitForFunction(() => /moving|watering/.test(document.body.dataset.state || '') || document.querySelector('.carriage'), { timeout: 5000 });
      await page.waitForFunction(async () => (await (await fetch('/api/history/events?limit=50')).json()).events.some((e) => e.type === 'water'), { timeout: 40000, polling: 1000 });
    });

    await check('diagnosis: upload a photo and get a result', async () => {
      await go('diagnosis');
      const png = path.join(os.tmpdir(), 'plantrail-e2e-leaf.png');
      fs.writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqPtfDwAEgQHBVPmz0gAAAABJRU5ErkJggg==', 'base64'));
      const input = await page.$('input[type=file]');
      await input.uploadFile(png);
      await page.waitForFunction(() => { const r = document.querySelector('#resultPanel'); return r && !r.hidden && r.textContent.trim().length > 40; }, { timeout: 20000 });
    });

    await check('history: moisture chart, water-used bars and health timeline', async () => {
      await go('history'); await sleep(1500);
      assert.ok(await page.$('#waterChart svg'), 'water chart drawn');
      assert.ok(await page.$$eval('#waterChart .wbar', (b) => b.length) > 0, 'water bars for the watering above');
      assert.ok(await page.$$eval('#healthChart .hl-dot', (d) => d.length) > 0, 'a dot for the uploaded scan');
      await page.click('#daysSeg [data-d="14"]'); await sleep(1200);
      assert.equal(await page.$eval('#daysSeg [data-d="14"]', (b) => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true' || b.classList.contains('active')), true);
    });

    await check('alerts: the bell shows a test alert', async () => {
      await page.evaluate(() => fetch('/api/alerts/test', { method: 'POST' }));
      await page.waitForFunction(() => !document.querySelector('#bellBadge').hidden, { timeout: 6000 });
      await page.click('#bellBtn'); await sleep(600);
      assert.match(await page.$eval('#alertList', (e) => e.textContent), /Test alert/);
      await page.keyboard.press('Escape'); await sleep(300);
    });

    await check('language: Bangla and back to the same English', async () => {
      await go('care');
      const en = await page.$eval('#h-care', (e) => e.textContent);
      await page.click('#langBtn'); await sleep(600);
      assert.equal(await page.evaluate(() => document.documentElement.lang), 'bn');
      assert.match(await page.$eval('#h-care', (e) => e.textContent), /[\u0980-\u09FF]/);
      assert.ok(await page.$('[data-i18n="turnTest"] #turnDeg'), 'live value kept inside a translated sentence');
      await page.click('#langBtn'); await sleep(600);
      assert.equal(await page.$eval('#h-care', (e) => e.textContent), en);
    });

    await check('installable: manifest, icons and service worker', async () => {
      const m = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
      assert.ok(m.icons.some((i) => i.sizes === '512x512'));
      for (const i of m.icons) assert.equal((await page.evaluate((s) => fetch(s).then((r) => r.status), new URL(i.src, BASE + '/').href)), 200, i.src);
      await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()), { timeout: 8000 });
    });

    await check('server down: the page shows the reconnect banner, then recovers', async () => {
      await page.setOfflineMode(true);
      await page.waitForFunction(() => !document.querySelector('#netBar').hidden, { timeout: 12000 });
      await page.setOfflineMode(false);
      await page.waitForFunction(() => document.querySelector('#netBar').hidden, { timeout: 12000 });
    });

    await check('no JavaScript errors on the page', async () => { assert.deepEqual(errors, []); });
  } finally {
    await browser.close();
    srv.kill();
  }
  const failed = results.filter((r) => !r[0]).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
