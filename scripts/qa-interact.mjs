import { chromium } from 'playwright';
import fs from 'fs';

const browser = await chromium.launch({ args: ['--disable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const logs = [];
page.on('console', (m) => { if (m.type() !== 'log') logs.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

const out = {};
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#resultLive:not([hidden]), #resultError:not([hidden])', { timeout: 120000 });
// 结果先于特征图呈现，等特征图渲染完成后再统计
await page.waitForSelector('#fmStage0 .fm-cell', { timeout: 60000 });
out.cat = await page.evaluate(() => ({
  zh: document.querySelector('#top1Zh').textContent,
  p: document.querySelector('#top1Prob').textContent,
  fm: [...document.querySelectorAll('.fm-grid')].map((g) => g.children.length),
}));

async function waitResultSettled(prevProbText) {
  await page.waitForFunction(
    (prev) => {
      const loadingHidden = document.querySelector('#resultLoading').hidden;
      const live = !document.querySelector('#resultLive').hidden;
      const err = !document.querySelector('#resultError').hidden;
      return (err || (loadingHidden && live)) && document.querySelector('#top1Prob').textContent + '|' + document.querySelector('#top1Zh').textContent !== prev;
    },
    prevProbText,
    { timeout: 60000 }
  );
  await page.waitForTimeout(250);
}

/* ---------- 1. 视力测试：四种模式 ---------- */
out.modes = {};
for (const mode of ['pixel', 'gray', 'blur', 'normal']) {
  const prev = await page.evaluate(() => document.querySelector('#top1Prob').textContent + '|' + document.querySelector('#top1Zh').textContent);
  await page.click(`#modeControl .seg-btn[data-mode="${mode}"]`);
  if (mode === 'normal') {
    await page.waitForFunction(() => document.querySelector('#resultLoading').hidden && !document.querySelector('#resultLive').hidden, null, { timeout: 60000 });
    await page.waitForTimeout(300);
  } else {
    await waitResultSettled(prev);
  }
  out.modes[mode] = await page.evaluate(() => ({
    zh: document.querySelector('#top1Zh').textContent,
    p: document.querySelector('#top1Prob').textContent,
    deltaHidden: document.querySelector('#modeDelta').hidden,
    delta: document.querySelector('#modeDelta').textContent,
    desc: document.querySelector('#modeDesc').textContent,
  }));
}
await page.locator('#console').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await page.evaluate(() => document.querySelector('#siteHeader').style.visibility = 'hidden');
await page.locator('#console').screenshot({ path: '/tmp/shots/console-full.png' });
await page.evaluate(() => (document.querySelector('#siteHeader').style.visibility = ''));

/* ---------- 2. 示例切换 + 网格 ---------- */
let prev = await page.evaluate(() => document.querySelector('#top1Zh').textContent);
await page.click('.sample-btn[data-id="panda"]');
await page.waitForFunction(() => !document.querySelector('#resultLoading').hidden || document.querySelector('#top1Zh').textContent !== '埃及猫', null, { timeout: 10000 });
await page.waitForSelector('#resultLive:not([hidden])', { timeout: 60000 });
await page.waitForTimeout(400);
out.panda = await page.evaluate(() => ({
  stage: document.querySelector('#stageTag').textContent,
  zh: document.querySelector('#top1Zh').textContent,
  p: document.querySelector('#top1Prob').textContent,
  probs: [...document.querySelectorAll('.prob-row')].map((r) => r.querySelector('.prob-zh').textContent + ' ' + r.querySelector('.prob-pct').textContent),
  deltaHidden: document.querySelector('#modeDelta').hidden,
}));
await page.click('#gridToggle');
out.grid = await page.evaluate(() => ({
  hidden: document.querySelector('#pixelGrid').hidden,
  pressed: document.querySelector('#gridToggle').getAttribute('aria-pressed'),
  label: document.querySelector('#gridToggle').textContent,
}));

/* ---------- 3. 上传图片 ---------- */
await page.setInputFiles('#fileInput', 'public/samples/pizza.jpg');
await page.waitForFunction(() => document.querySelector('#stageTag').textContent === '我的图片' && document.querySelector('#resultLoading').hidden && !document.querySelector('#resultLive').hidden, null, { timeout: 60000 });
await page.waitForTimeout(400);
out.upload = await page.evaluate(() => ({
  stage: document.querySelector('#stageTag').textContent,
  meta: document.querySelector('#inputMeta').textContent,
  zh: document.querySelector('#top1Zh').textContent,
  p: document.querySelector('#top1Prob').textContent,
  previewVisible: !document.querySelector('#sourcePreview').hidden,
  activeSamples: document.querySelectorAll('.sample-btn.is-active').length,
  convName: document.querySelector('#convSourceName').textContent,
}));

/* ---------- 4. 卷积实验室 ---------- */
await page.locator('#convCard').scrollIntoViewIfNeeded();
await page.click('.filter-btn[data-filter="blur"]');
out.convBlur = await page.evaluate(() => ({
  kernel: [...document.querySelectorAll('.kernel-cell')].map((c) => c.textContent),
  formula: document.querySelector('#kernelFormula').textContent,
  desc: document.querySelector('#filterDesc').textContent.slice(0, 30),
}));
const outCanvas = page.locator('#convOutput');
const box = await outCanvas.boundingBox();
await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.45);
await page.waitForTimeout(250);
out.convHover = await page.evaluate(() => ({
  readout: document.querySelector('#convReadoutText').textContent.slice(0, 160),
  highlightOpacity: document.querySelector('#convWindow').style.opacity,
  highlightLeft: document.querySelector('#convWindow').style.left,
}));
await page.evaluate(() => document.querySelector('#siteHeader').style.visibility = 'hidden');
await page.locator('#convCard').screenshot({ path: '/tmp/shots/conv-hover.png' });
await page.evaluate(() => (document.querySelector('#siteHeader').style.visibility = ''));
await page.click('#convCycleBtn');
await page.waitForFunction(() => document.querySelector('#convSourceName').textContent.includes('示例「猫」') && document.querySelector('#stageTag').textContent.includes('示例 · 猫'), null, { timeout: 10000 });
out.cycle = await page.evaluate(() => ({
  conv: document.querySelector('#convSourceName').textContent,
  stage: document.querySelector('#stageTag').textContent,
  active: document.querySelector('.sample-btn.is-active')?.dataset.id,
}));
await page.waitForFunction(() => document.querySelector('#resultLoading').hidden, null, { timeout: 60000 });
await page.waitForTimeout(300);
out.afterCycle = await page.evaluate(() => ({ zh: document.querySelector('#top1Zh').textContent, p: document.querySelector('#top1Prob').textContent }));

/* ---------- 5. 训练场 ---------- */
await page.locator('#nnCard').scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
const trainState = async () =>
  page.evaluate(() => ({
    epoch: document.querySelector('#nnEpoch').textContent,
    loss: document.querySelector('#nnLoss').textContent,
    acc: document.querySelector('#nnAcc').textContent,
    label: document.querySelector('#nnTrainLabel').textContent,
    params: document.querySelector('#nnParamCount').textContent,
    insight: document.querySelector('#nnInsightText').textContent.slice(0, 100),
  }));

out.nnInitial = await trainState();
await page.click('#nnTrainBtn');
await page.waitForFunction(() => document.querySelector('#nnTrainLabel').textContent === '重新训练', null, { timeout: 30000 });
await page.waitForTimeout(300);
out.nnMoons = await trainState();

// 悬停一个数据点：扫描画布中心附近
const nnBox = await page.locator('#nnCanvas').boundingBox();
let hoverFound = null;
outer: for (let gy = 0.2; gy <= 0.8; gy += 0.08) {
  for (let gx = 0.2; gx <= 0.8; gx += 0.06) {
    await page.mouse.move(nnBox.x + nnBox.width * gx, nnBox.y + nnBox.height * gy);
    await page.waitForTimeout(35);
    const vis = await page.evaluate(() => !document.querySelector('#nnTooltip').hidden);
    if (vis) {
      await page.waitForTimeout(120);
      hoverFound = await page.evaluate(() => ({
        tooltip: document.querySelector('#nnTooltip').textContent,
        bar: document.querySelector('#nnHoverInfo').textContent.slice(0, 120),
      }));
      break outer;
    }
  }
}
out.nnHover = hoverFound;
await page.evaluate(() => document.querySelector('#siteHeader').style.visibility = 'hidden');
await page.locator('#nnCard').screenshot({ path: '/tmp/shots/nn-trained.png' });
await page.evaluate(() => (document.querySelector('#siteHeader').style.visibility = ''));

// 切换同心圆 + 1 层 4 个神经元（故意让容量偏小）
await page.click('#nnDataset .seg-btn[data-value="circles"]');
await page.click('#nnLayers .seg-btn[data-value="1"]');
await page.click('#nnWidth .seg-btn[data-value="4"]');
await page.waitForTimeout(200);
out.nnSmallInit = await trainState();
await page.click('#nnTrainBtn');
await page.waitForFunction(() => document.querySelector('#nnTrainLabel').textContent === '重新训练', null, { timeout: 30000 });
await page.waitForTimeout(300);
out.nnSmallDone = await trainState();
await page.evaluate(() => document.querySelector('#siteHeader').style.visibility = 'hidden');
await page.locator('#nnCard').screenshot({ path: '/tmp/shots/nn-small.png' });
await page.evaluate(() => (document.querySelector('#siteHeader').style.visibility = ''));

// 重置
await page.click('#nnResetBtn');
await page.waitForTimeout(200);
out.nnReset = await trainState();

/* ---------- 6. 对比切换 & 小测 ---------- */
await page.click('#compareSwitch .seg-btn[data-compare="deep"]');
out.compare = await page.evaluate(() => ({
  activePane: document.querySelector('.compare-pane.is-active')?.dataset.pane,
  deepText: document.querySelector('.compare-pane.is-active .flow')?.textContent.replace(/\s+/g, ' ').slice(0, 80),
}));

await page.locator('#quiz .container').scrollIntoViewIfNeeded();
const cards = page.locator('.quiz-card');
await cards.nth(0).locator('.quiz-opt').nth(2).click();
await cards.nth(1).locator('.quiz-opt').nth(0).click();
await cards.nth(2).locator('.quiz-opt').nth(2).click();
await cards.nth(3).locator('.quiz-opt').nth(1).click();
await page.waitForTimeout(300);
out.quiz = await page.evaluate(() => ({
  answered: document.querySelector('#quizAnswered').textContent,
  correct: document.querySelector('#quizCorrect').textContent,
  resultHidden: document.querySelector('#quizResult').hidden,
  resultTitle: document.querySelector('#quizResultTitle').textContent,
  explains: [...document.querySelectorAll('.quiz-explain')].length,
  cardClasses: [...document.querySelectorAll('.quiz-card')].map((c) => c.className),
}));
await page.evaluate(() => document.querySelector('#siteHeader').style.visibility = 'hidden');
await page.locator('#quiz .container').screenshot({ path: '/tmp/shots/quiz-answered.png' });
await page.evaluate(() => (document.querySelector('#siteHeader').style.visibility = ''));
await page.click('#quizReset');
out.quizReset = await page.evaluate(() => ({
  answered: document.querySelector('#quizAnswered').textContent,
  correct: document.querySelector('#quizCorrect').textContent,
  explains: document.querySelectorAll('.quiz-explain').length,
  resultHidden: document.querySelector('#quizResult').hidden,
}));

console.log(JSON.stringify(out, null, 2));
console.log('--- console issues ---');
console.log(logs.join('\n') || '(clean)');
await browser.close();
