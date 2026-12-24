import { chromium } from 'playwright';
const url = process.env.URL || 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ args: ['--disable-gpu'] });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => { if (m.type() !== 'log') logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#resultLive:not([hidden])', { timeout: 120000 });
const out = {};
out.cat = await page.textContent('#top1Zh');

// 1) 轻点熊猫样例
await page.locator('.sample-btn', { hasText: '熊猫' }).first().tap();
await page.waitForFunction(() => document.querySelector('#top1Zh')?.textContent?.includes('熊猫'), null, { timeout: 30000 });
out.panda = (await page.textContent('#top1Zh')).trim();

// 2) 卷积实验室：轻点输出画布，看是否给出读数
await page.locator('#conv').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
const box = await page.locator('#convOutput').boundingBox();
await page.touchscreen.tap(box.x + box.width * 0.55, box.y + box.height * 0.5);
await page.waitForTimeout(200);
out.convReadout = (await page.textContent('#convReadoutText')).replace(/\s+/g, ' ').slice(0, 120);
await page.locator('#filterTabs .filter-btn', { hasText: '浮雕' }).tap();
await page.waitForTimeout(250);
out.convFilter = (await page.textContent('#filterTag')).trim() + ' / ' + (await page.textContent('#filterDesc')).trim();

// 3) 训练场：切到同心圆并训练几步
await page.locator('#nnDataset .seg-btn', { hasText: '同心圆' }).tap();
await page.waitForTimeout(200);
out.nnDataset = await page.evaluate(() => document.querySelector('#nnDataset .seg-btn.is-active')?.textContent);
await page.locator('#nnStepBtn').tap();
await page.locator('#nnStepBtn').tap();
out.nnAfterStep = await page.evaluate(() => ({ epoch: document.querySelector('#nnEpoch').textContent, loss: document.querySelector('#nnLoss').textContent, acc: document.querySelector('#nnAcc').textContent }));
// 轻点画布上的数据点
const nb = await page.locator('#nnCanvas').boundingBox();
await page.locator('#nnCanvas').scrollIntoViewIfNeeded();
await page.waitForTimeout(200);
const nb2 = await page.locator('#nnCanvas').boundingBox();
await page.touchscreen.tap(nb2.x + nb2.width * 0.5, nb2.y + nb2.height * 0.5);
await page.waitForTimeout(250);
out.nnHover = await page.evaluate(() => ({ hidden: document.querySelector('#nnTooltip').hidden, text: document.querySelector('#nnHoverInfo').textContent.slice(0, 60) }));

// 4) 小测：点第一题选项 C
await page.locator('#quiz').scrollIntoViewIfNeeded();
await page.waitForTimeout(200);
await page.locator('.quiz-card[data-q="0"] .quiz-opt').nth(2).tap();
await page.waitForTimeout(200);
out.quiz = await page.evaluate(() => ({ answered: document.querySelector('#quizAnswered').textContent, correct: document.querySelector('#quizCorrect').textContent, explain: !!document.querySelector('.quiz-card[data-q="0"] .quiz-explain') }));

// 5) 样例行横向滚动是否顺滑（列表可滚）
out.sampleStrip = await page.evaluate(() => { const el = document.querySelector('.sample-strip'); if (!el) return null; const cs = getComputedStyle(el); return { overflowX: cs.overflowX, sw: el.scrollWidth, cw: el.clientWidth }; });

console.log(JSON.stringify(out, null, 1));
console.log('issues:', logs.length ? logs.join(' | ') : '(clean)');
await browser.close();
