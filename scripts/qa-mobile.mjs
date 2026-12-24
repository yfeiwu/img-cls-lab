import { chromium } from 'playwright';
import fs from 'fs';

const url = process.env.URL || 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ args: ['--disable-gpu'] });
fs.mkdirSync('/tmp/mobile', { recursive: true });

for (const [tag, width, height] of [['m375', 375, 812], ['t768', 768, 1024]]) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() !== 'log') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#resultLive:not([hidden]), #resultError:not([hidden])', { timeout: 120000 });
  console.log(tag, 'first result after', Date.now() - t0, 'ms');

  await page.evaluate(() => document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-visible')));
  await page.waitForTimeout(700);

  const overflow = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const bad = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.position === 'fixed') continue;
      if (r.right > vw + 1.5 || r.left < -1.5) {
        // 忽略在可横向滚动容器内的元素
        let p = el.parentElement, scrollable = false;
        while (p) { const s = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 2) { scrollable = true; break; } p = p.parentElement; }
        if (!scrollable) bad.push(`${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ').slice(0,2).join('.')} L${r.left.toFixed(0)} R${r.right.toFixed(0)} (vw ${vw})`);
      }
    }
    return { docSW: document.documentElement.scrollWidth, vw, bad: bad.slice(0, 25) };
  });
  console.log(tag, 'overflow:', JSON.stringify(overflow));

  async function shot(name, selector) {
    const loc = page.locator(selector).first();
    await loc.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await loc.screenshot({ path: `/tmp/mobile/${tag}-${name}.png` });
  }
  await page.screenshot({ path: `/tmp/mobile/${tag}-top.png` });
  await shot('demo', '#console');
  await shot('fm', '#featureMaps');
  await shot('concepts', '#concepts .container');
  await shot('conv', '#convCard');
  await shot('train', '#nnCard');
  await shot('quiz', '#quiz .container');
  await shot('footer', '.site-footer');

  // 触摸交互验证
  const headerH = await page.evaluate(() => Math.round(document.querySelector('.site-header').getBoundingClientRect().height));
  console.log(tag, 'headerH', headerH);
  console.log(tag, 'console issues:', logs.length ? logs.join(' | ') : '(clean)');
  await ctx.close();
}
await browser.close();
