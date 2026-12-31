/**
 * 模型动物园 QA：在真实浏览器里切换 MobileNetV2 / MobileNetV3-Large / EfficientNet-B0 / ResNet50，
 * 验证加载、推理、特征图形状、文案、输入扰动实验与中英切换。
 * 用法：先 npm run preview，再 node scripts/qa-models.mjs
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.QA_URL || 'http://127.0.0.1:4173/';
const EXE = process.env.CHROME_EXE || undefined;
const OUT = 'test-results';
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

const errors = [];
const browser = await chromium.launch({ headless: true, ...(EXE ? { executablePath: EXE } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push('console: ' + msg.text());
});
page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
page.on('requestfailed', (req) => errors.push('requestfailed: ' + req.url()));

const snapshot = () =>
  page.evaluate(() => {
    const vis = (sel) => {
      const el = document.querySelector(sel);
      return Boolean(el) && !el.hidden;
    };
    return {
      active: document.querySelector('.model-chip.is-active')?.dataset.model || '',
      chipCount: document.querySelectorAll('.model-chip').length,
      chipLabels: [...document.querySelectorAll('.model-chip small')].map((e) => e.textContent.trim()),
      tag: document.querySelector('#modelTag')?.textContent || '',
      desc: document.querySelector('#modelDesc')?.textContent || '',
      specs: document.querySelector('#modelSpecs')?.textContent || '',
      status: document.querySelector('#modelStatusText')?.textContent || '',
      live: vis('#resultLive'),
      error: vis('#resultError'),
      top1: document.querySelector('#top1Zh')?.textContent || '',
      top1En: document.querySelector('#top1En')?.textContent || '',
      prob: parseFloat(document.querySelector('#top1Prob')?.textContent || '0') || 0,
      probs: [...document.querySelectorAll('#probList .prob-row')].length,
      fmCells: [...document.querySelectorAll('.fm-grid')].map((g) => g.children.length),
      fmShapes: [...document.querySelectorAll('.fm-shape')].map((e) => e.textContent.trim()),
      fmVisible: vis('#featureMaps'),
      deltaVisible: vis('#modeDelta'),
      deltaText: document.querySelector('#modeDelta')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      mode: document.querySelector('#modeControl .seg-btn.is-active')?.dataset.mode || '',
      placeholder: /\{\w+\}/.test(document.querySelector('#modelBar')?.innerText || ''),
    };
  });

const waitModelWith = (id, needle) =>
  page.waitForFunction(
    ({ id, needle }) => {
      const a = document.querySelector('.model-chip.is-active')?.dataset.model;
      const live = document.querySelector('#resultLive');
      const cells = document.querySelectorAll('#fmStage0 .fm-cell').length;
      const text = (document.querySelector('#top1Zh')?.textContent || '') + ' ' + (document.querySelector('#top1En')?.textContent || '');
      return (
        a === id &&
        live &&
        !live.hidden &&
        cells > 0 &&
        document.querySelector('#featureMaps')?.hidden === false &&
        (!needle || new RegExp(needle, 'i').test(text))
      );
    },
    { id, needle },
    { timeout: 180000 }
  );

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#resultLive:not([hidden]), #resultError:not([hidden])', { timeout: 120000 });
await page.waitForSelector('#fmStage0 .fm-cell', { timeout: 60000 });
await page.waitForTimeout(200);
const s0 = await snapshot();
check(
  '默认 MobileNetV2：四个模型可选、识别为猫、三层特征图',
  s0.chipCount === 4 && s0.active === 'mobilenetv2' && s0.live && !s0.error && s0.top1.includes('猫') && s0.probs === 5 && s0.fmCells.join(',') === '4,4,4',
  `${s0.top1} ${s0.prob}% · ${s0.chipLabels.join(' / ')}`
);
check(
  'MobileNetV2 文案 / 形状 / 规格',
  /TensorFlow\.js/.test(s0.specs) && /14 MB/.test(s0.specs) && s0.fmShapes.join('|') === '112 × 112 × 32|28 × 28 × 32|7 × 7 × 1280',
  `${s0.specs} · ${s0.tag}`
);
await page.screenshot({ path: `${OUT}/zoo-mv2.png` });

/* ---------- MobileNetV3-Large ---------- */
let t = Date.now();
await page.locator('.model-chip[data-model="mobilenetv3"]').click();
await page.waitForFunction(
  () => document.querySelector('#resultLoading') && !document.querySelector('#resultLoading').hidden && /MobileNetV3/.test(document.querySelector('#loadingTitle')?.textContent || ''),
  null,
  { timeout: 30000 }
);
const loadText = await page.evaluate(() => ({
  title: document.querySelector('#loadingTitle').textContent,
  sub: document.querySelector('#loadingSub').textContent,
  shown: !document.querySelector('#resultLoading').hidden,
}));
check('切换时加载态提示模型名与权重体积', loadText.shown && /MobileNetV3-Large/.test(loadText.title) && /21\.9 MB/.test(loadText.sub), `${loadText.title} · ${loadText.sub.slice(0, 30)}…`);
await waitModelWith('mobilenetv3', '猫');
await page.waitForTimeout(200);
const tMv3 = Date.now() - t;
const s1 = await snapshot();
check(
  '切到 MobileNetV3-Large：同一张猫图出结果 + 特征图',
  s1.active === 'mobilenetv3' && s1.live && !s1.error && s1.top1.includes('猫') && s1.fmCells.join(',') === '4,4,4',
  `${s1.top1} ${s1.prob}% · 切换+加载+推理 ${tMv3}ms`
);
check(
  'MobileNetV3 文案 / 形状 / 规格随模型切换',
  /5\.5M/.test(s1.specs) && /75\.3%/.test(s1.specs) && /ONNX Runtime/.test(s1.specs) && s1.fmShapes.join('|') === '112 × 112 × 16|28 × 28 × 40|7 × 7 × 960' && /h-swish/.test(s1.tag),
  `${s1.specs} · ${s1.fmShapes.join(' / ')}`
);

/* ---------- EfficientNet-B0 ---------- */
t = Date.now();
await page.locator('.model-chip[data-model="efficientnet"]').click();
await waitModelWith('efficientnet', '猫');
await page.waitForTimeout(200);
const tEff = Date.now() - t;
const s2 = await snapshot();
check(
  '切到 EfficientNet-B0：同一张图出结果，特征图形状切到 320 通道',
  s2.active === 'efficientnet' && s2.live && !s2.error && s2.top1.includes('猫') && s2.fmShapes.join('|') === '112 × 112 × 16|28 × 28 × 40|7 × 7 × 320' && s2.fmCells.join(',') === '4,4,4',
  `${s2.top1} ${s2.prob}% · 切换+加载+推理 ${tEff}ms`
);
check('EfficientNet 规格与指标文案', /5\.3M/.test(s2.specs) && /77\.7%/.test(s2.specs) && /21\.1 MB/.test(s2.specs) && /MBConv/.test(s2.tag), s2.specs);

/* ---------- ResNet50（int8）+ 换图 ---------- */
await page.locator('.sample-btn[data-id="pizza"]').click();
await waitModelWith('efficientnet', '披萨|pizza');
await page.waitForTimeout(150);
const sPizza = await snapshot();
check('切示例图（披萨）在 EfficientNet 下重新识别', sPizza.top1.includes('披萨') && sPizza.live, `${sPizza.top1} ${sPizza.prob}%`);

t = Date.now();
await page.locator('.model-chip[data-model="resnet50"]').click();
await waitModelWith('resnet50', '披萨|pizza');
await page.waitForTimeout(200);
const tR50 = Date.now() - t;
const s3 = await snapshot();
check(
  '切到 ResNet50（int8）：同一张披萨图出结果，特征图 56×56 / 14×14 / 7×7',
  s3.active === 'resnet50' && s3.live && !s3.error && s3.top1.includes('披萨') && s3.fmShapes.join('|') === '56 × 56 × 256|14 × 14 × 1024|7 × 7 × 2048' && s3.fmCells.join(',') === '4,4,4',
  `${s3.top1} ${s3.prob}% · 切换+加载+推理 ${tR50}ms`
);
check('ResNet50 规格标注 int8 与参数量', /int8/.test(s3.specs) && /25\.6M/.test(s3.specs) && /80\.9%/.test(s3.specs), s3.specs);
await page.screenshot({ path: `${OUT}/zoo-r50.png` });

/* 视力测试（黑白）在 ResNet50 下：重跑并显示与基准的差值 */
await page.locator('#modeControl .seg-btn[data-mode="gray"]').click();
await page.waitForFunction(
  () => {
    const live = document.querySelector('#resultLive');
    const delta = document.querySelector('#modeDelta');
    return live && !live.hidden && delta && !delta.hidden && document.querySelector('#modeControl .seg-btn.is-active')?.dataset.mode === 'gray';
  },
  null,
  { timeout: 60000 }
);
const gray = await snapshot();
check('ResNet50 下黑白扰动：重跑模型并显示与基准的差值', gray.deltaVisible && /→|%/.test(gray.deltaText), gray.deltaText.slice(0, 70));
await page.locator('#modeControl .seg-btn[data-mode="normal"]').click();
await page.waitForTimeout(400);

/* ---------- 切回 MobileNetV2（复用已加载的 tfjs 模型） ---------- */
t = Date.now();
await page.locator('.model-chip[data-model="mobilenetv2"]').click();
await waitModelWith('mobilenetv2', null);
await page.waitForTimeout(200);
const tBack = Date.now() - t;
const s4 = await snapshot();
check(
  '切回 MobileNetV2：复用已加载模型、形状恢复（同一张披萨图允许与 ONNX 模型答案不同）',
  s4.active === 'mobilenetv2' && s4.live && s4.top1 !== '—' && s4.fmShapes.join('|') === '112 × 112 × 32|28 × 28 × 32|7 × 7 × 1280' && s4.fmCells.join(',') === '4,4,4',
  `${s4.top1} ${s4.prob}%（ResNet50 为 ${s3.top1}）· 切换+推理 ${tBack}ms`
);

/* ---------- 英文切换 ---------- */
await page.locator('#langSwitch .lang-btn[data-lang="en"]').click();
await page.waitForTimeout(500);
const en = await snapshot();
check(
  '切英文：模型栏、标签与形状说明同步且无占位符',
  en.chipLabels.every((l) => !/[\u4e00-\u9fff]/.test(l)) && /params/.test(en.specs) && /TensorFlow\.js/.test(en.specs) && !en.placeholder && /lightweight|landmark/i.test(en.desc),
  `${en.chipLabels.join(' / ')} · ${en.top1}`
);
await page.screenshot({ path: `${OUT}/zoo-en.png` });
await page.locator('#langSwitch .lang-btn[data-lang="zh"]').click();
await page.waitForTimeout(400);
const zh = await snapshot();
check('切回中文：模型栏恢复中文', zh.chipLabels[0].includes('轻量') && /参数/.test(zh.specs) && !zh.placeholder, `${zh.chipLabels[0]} · ${zh.specs}`);

check('页面运行无报错（含资源加载）', errors.length === 0, errors.slice(0, 4).join(' | '));

const pass = results.filter((r) => r.ok).length;
console.log(`\n${pass}/${results.length} 项通过`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);
