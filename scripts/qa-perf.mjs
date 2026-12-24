import { chromium } from 'playwright';
const args = process.argv.slice(2);
const browser = await chromium.launch({ args });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() !== 'log') logs.push(`[${m.type()}] ${m.text().slice(0, 160)}`); });
const t0 = Date.now();
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#resultLive:not([hidden]), #resultError:not([hidden])', { timeout: 120000 });
const t1 = Date.now();
await page.click('.sample-btn[data-id="dog"]');
await page.waitForFunction(() => document.querySelector('#stageTag').textContent.includes('小狗') && !document.querySelector('#resultLoading').hidden === false, null, { timeout: 120000 });
// wait until loading hidden & top1 is dog-ish
await page.waitForFunction(() => document.querySelector('#resultLoading').hidden && document.querySelector('#top1En').textContent.length > 0, null, { timeout: 120000 });
const t2 = Date.now();
console.log('args:', args.join(' ') || '(none)', '| first:', t1 - t0, 'ms | second:', t2 - t1, 'ms');
console.log('top1:', await page.textContent('#top1Zh'), await page.textContent('#top1Prob'));
console.log(logs.slice(0, 6).join('\n'));
await browser.close();
