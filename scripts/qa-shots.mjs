import { chromium } from 'playwright';

const url = process.env.URL || 'http://127.0.0.1:4173/';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => { if (m.type() !== 'log') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

const t0 = Date.now();
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#resultLive:not([hidden]), #resultError:not([hidden])', { timeout: 120000 });
console.log('first result after', Date.now() - t0, 'ms');
console.log('backend guess / status:', await page.textContent('#modelStatusText'));

// 激活所有滚动显现元素，方便整页截图检查
await page.evaluate(() => document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible')));
await page.waitForTimeout(900);

async function shot(name, selector) {
  const loc = page.locator(selector).first();
  await loc.scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await loc.screenshot({ path: `/tmp/shots/${name}.png` });
  console.log('shot', name);
}

import fs from 'fs';
fs.mkdirSync('/tmp/shots', { recursive: true });
await shot('hero', '.hero');
await shot('demo-console', '#console');
await shot('featuremaps', '#featureMaps');
await shot('concepts-top', '#concepts .container');
await shot('conv', '#convCard');
await shot('train', '#train .container');
await shot('quiz', '#quiz .container');
await page.locator('#quiz .container').screenshot({ path: '/tmp/shots/quiz.png' });
await page.locator('.glossary').screenshot({ path: '/tmp/shots/glossary.png' });
await page.locator('.site-footer').screenshot({ path: '/tmp/shots/footer.png' });
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(400);
await page.screenshot({ path: '/tmp/shots/top.png' });

console.log('--- non-log console ---');
console.log(logs.join('\n') || '(clean)');
await browser.close();
