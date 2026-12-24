import { chromium } from 'playwright';

const url = process.env.URL || 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#resultLive:not([hidden]), #resultError:not([hidden])', { timeout: 90000 });
console.log('first result after', Date.now() - t0, 'ms');
console.log('state:', await page.evaluate(() => ({
  errorHidden: document.querySelector('#resultError').hidden,
  liveHidden: document.querySelector('#resultLive').hidden,
  status: document.querySelector('#modelStatusText').textContent,
  top1: document.querySelector('#top1Zh').textContent,
  en: document.querySelector('#top1En').textContent,
  prob: document.querySelector('#top1Prob').textContent,
  note: document.querySelector('#confNote').textContent,
  probs: [...document.querySelectorAll('.prob-row')].map((r) => r.querySelector('.prob-zh').textContent + ' ' + r.querySelector('.prob-pct').textContent),
  rest: document.querySelector('#restProb').textContent,
  fmHidden: document.querySelector('#featureMaps').hidden,
  fmCells: [...document.querySelectorAll('.fm-grid')].map((g) => g.children.length),
  hero: document.querySelector('#heroTopZh').textContent + ' ' + document.querySelector('#heroTopProb').textContent,
  backend: window.tf ? 'n/a' : 'n/a',
})));
await page.waitForTimeout(600);
await page.screenshot({ path: '/tmp/qa-hero.png', fullPage: false });
await page.locator('#demo').scrollIntoViewIfNeeded();
await page.waitForTimeout(900);
await page.screenshot({ path: '/tmp/qa-demo.png' });
console.log('--- console ---');
console.log(logs.join('\n'));
await browser.close();
