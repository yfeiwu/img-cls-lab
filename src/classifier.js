import * as ort from 'onnxruntime-web/wasm';
import { IMAGENET_ZH } from './data/imagenet-zh.js';
import { IMAGENET_EN } from './data/imagenet-en.js';
import { $, $$, softmax, formatPct, toast, loadImage } from './utils.js';
import { t, getLang } from './i18n.js';
import { initLabs, takeArrival, fetchArrivalImage, makeShareDataUrl, labLabel, clearArrivalUrl } from './labs.js';
import { CLS_MODELS, DEFAULT_CLS_MODEL_ID, getClsModel } from './models.js';

const MODEL_URL = 'model/model.json';
const INPUT_SIZE = 224;
const SOURCE_SIZE = 420;
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 52;

// ImageNet 归一化（TorchVision 分类模型的标准预处理）
const IMAGENET_MEAN = [0.485, 0.456, 0.406];
const IMAGENET_STD = [0.229, 0.224, 0.225];

const SAMPLES = [
  { id: 'cat', nameKey: 'dyn.sampleCat', file: 'samples/cat.jpg' },
  { id: 'dog', nameKey: 'dyn.sampleDog', file: 'samples/dog.jpg' },
  { id: 'panda', nameKey: 'dyn.samplePanda', file: 'samples/panda.jpg' },
  { id: 'coffee', nameKey: 'dyn.sampleCoffee', file: 'samples/coffee.jpg' },
  { id: 'pizza', nameKey: 'dyn.samplePizza', file: 'samples/pizza.jpg' },
  { id: 'strawberry', nameKey: 'dyn.sampleStrawberry', file: 'samples/strawberry.jpg' },
  { id: 'car', nameKey: 'dyn.sampleCar', file: 'samples/car.jpg' },
  { id: 'guitar', nameKey: 'dyn.sampleGuitar', file: 'samples/guitar.jpg' },
];

const MODES = {
  normal: {
    descKey: 'dyn.modeDescNormal',
  },
  pixel: {
    descKey: 'dyn.modeDescPixel',
  },
  gray: {
    descKey: 'dyn.modeDescGray',
  },
  blur: {
    descKey: 'dyn.modeDescBlur',
  },
};

const BAR_COLORS = ['#FF6B3D', '#F4C55B', '#46D3B8', '#7FA7E8', '#C2A8F0'];

export function initClassifier() {
  /* ---------- DOM ---------- */
  const dropzone = $('#dropzone');
  const sourcePreview = $('#sourcePreview');
  const dropPlaceholder = $('#dropPlaceholder');
  const stageTag = $('#stageTag');
  const inputMeta = $('#inputMeta');
  const seenCanvas = $('#seenCanvas');
  const seenCtx = seenCanvas.getContext('2d');
  const pixelGrid = $('#pixelGrid');
  const gridToggle = $('#gridToggle');
  const uploadBtn = $('#uploadBtn');
  const heroUploadBtn = $('#heroUploadBtn');
  const fileInput = $('#fileInput');
  const sampleStrip = $('#sampleStrip');
  let labsCtl = null; // 跨站联动控制器（在启动前赋值）
  const resultLoading = $('#resultLoading');
  const resultLive = $('#resultLive');
  const resultError = $('#resultError');
  const loadingTitle = $('#loadingTitle');
  const loadingSub = $('#loadingSub');
  const errorText = $('#errorText');
  const retryBtn = $('#retryBtn');
  const top1Zh = $('#top1Zh');
  const top1En = $('#top1En');
  const top1Prob = $('#top1Prob');
  const gaugeCircle = $('#gaugeCircle');
  const confNote = $('#confNote');
  const probList = $('#probList');
  const restProb = $('#restProb');
  const modeDelta = $('#modeDelta');
  const modeDesc = $('#modeDesc');
  const modeControl = $('#modeControl');
  const featureMapsEl = $('#featureMaps');
  const modelBadge = $('#modelBadge');
  const modelStatusText = $('#modelStatusText');
  const navModelPill = $('#navModelPill');
  const navModelText = $('#navModelText');
  const modelChips = $('#modelChips');
  const modelTag = $('#modelTag');
  const modelDesc = $('#modelDesc');
  const modelSpecs = $('#modelSpecs');
  const fmShapeEls = $$('.fm-shape');
  const heroTopZh = $('#heroTopZh');
  const heroTopProb = $('#heroTopProb');
  const heroTopEn = $('#heroTopEn');
  const heroBars = $$('.fc-bars b');

  /* ---------- state ---------- */
  let tf = null;
  let tfModel = null;
  let modelId = DEFAULT_CLS_MODEL_ID;
  let model = getClsModel(modelId);
  const ortSessions = new Map(); // 已加载的 ONNX 会话：模型 id → { session, inputName }
  let ortConfigured = false;
  let modelState = 'idle';
  let modelPromise = null;
  let fmEnabled = true;
  let fmWarned = false;

  let current = null; // { key, label, shortName, sourceCanvas, previewUrl, sampleId, isUpload }
  let currentMode = 'normal';
  let baseline = null; // { key, prob, zh }
  let runToken = 0;
  let selectToken = 0; // 图片选择序号：防止慢速解码的旧图覆盖后选的新图
  let initialised = false;
  let modelStatusKey = 'dyn.modelLoading';
  let modelStatusShortKey = 'dyn.modelLoadingShort';
  let lastTop5 = null;
  let lastMode = 'normal';
  let lastErrorKey = null;

  /* ---------- status ---------- */
  function setModelStatus(state, textKey, shortKey) {
    modelState = state;
    modelStatusKey = textKey;
    modelStatusShortKey = shortKey || textKey;
    modelBadge.dataset.state = state;
    modelStatusText.textContent = t(textKey);
    navModelPill.dataset.state = state;
    navModelText.textContent = t(modelStatusShortKey);
  }

  function showState(name) {
    resultLoading.hidden = name !== 'loading';
    resultLive.hidden = name !== 'live';
    resultError.hidden = name !== 'error';
  }

  /* ---------- image preparation ---------- */
  function buildSquareSource(drawable, w, h, name) {
    const canvas = document.createElement('canvas');
    canvas.width = SOURCE_SIZE;
    canvas.height = SOURCE_SIZE;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0f1e1c';
    ctx.fillRect(0, 0, SOURCE_SIZE, SOURCE_SIZE);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const side = Math.min(w, h);
    const sx = (w - side) / 2;
    const sy = (h - side) / 2;
    ctx.drawImage(drawable, sx, sy, side, side, 0, 0, SOURCE_SIZE, SOURCE_SIZE);
    return canvas;
  }

  function makeSeenImage(mode) {
    const src = current.sourceCanvas;
    seenCtx.save();
    seenCtx.setTransform(1, 0, 0, 1, 0, 0);
    seenCtx.clearRect(0, 0, INPUT_SIZE, INPUT_SIZE);
    seenCtx.fillStyle = '#0f1e1c';
    seenCtx.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
    seenCtx.imageSmoothingEnabled = true;
    seenCtx.imageSmoothingQuality = 'high';

    if (mode === 'pixel') {
      const tmp = document.createElement('canvas');
      tmp.width = 32;
      tmp.height = 32;
      const tctx = tmp.getContext('2d');
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(src, 0, 0, 32, 32);
      seenCtx.imageSmoothingEnabled = false;
      seenCtx.drawImage(tmp, 0, 0, INPUT_SIZE, INPUT_SIZE);
      seenCtx.imageSmoothingEnabled = true;
    } else if (mode === 'gray') {
      if ('filter' in seenCtx) {
        seenCtx.filter = 'grayscale(1)';
        seenCtx.drawImage(src, 0, 0, INPUT_SIZE, INPUT_SIZE);
        seenCtx.filter = 'none';
      } else {
        seenCtx.drawImage(src, 0, 0, INPUT_SIZE, INPUT_SIZE);
        const imgData = seenCtx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          d[i] = d[i + 1] = d[i + 2] = y;
        }
        seenCtx.putImageData(imgData, 0, 0);
      }
    } else if (mode === 'blur') {
      if ('filter' in seenCtx) {
        // 稍微放大并出血，避免模糊后边缘发黑
        const bleed = 14;
        seenCtx.filter = 'blur(5px)';
        seenCtx.drawImage(src, -bleed, -bleed, INPUT_SIZE + bleed * 2, INPUT_SIZE + bleed * 2);
        seenCtx.filter = 'none';
      } else {
        seenCtx.drawImage(src, 0, 0, INPUT_SIZE, INPUT_SIZE);
      }
    } else {
      seenCtx.drawImage(src, 0, 0, INPUT_SIZE, INPUT_SIZE);
    }
    seenCtx.restore();
  }

  /* ---------- model ---------- */
  function configureOrt() {
    if (ortConfigured) return;
    ortConfigured = true;
    ort.env.logLevel = 'error';
    ort.env.wasm.numThreads = 1; // 单线程：无需跨源隔离头（GitHub Pages 默认没有 COOP/COEP）
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = new URL('vendor/ort/', document.baseURI).href;
  }

  async function fetchOrtSession(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`model fetch failed: ${url} HTTP ${res.status}`);
    const buf = await res.arrayBuffer();
    return ort.InferenceSession.create(buf, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    });
  }

  function cachedRuntime(m) {
    if (m.kind === 'tfjs') return tfModel;
    return ortSessions.get(m.id) || null;
  }

  async function loadModelRuntime(m) {
    if (m.kind === 'tfjs') {
      const mod = await import('@tensorflow/tfjs');
      tf = mod;
      try {
        await tf.setBackend('webgl');
        await tf.ready();
      } catch (err) {
        console.warn(t('dyn.consoleErrPrefix'), 'WebGL unavailable, falling back to CPU', err);
        await tf.setBackend('cpu');
        await tf.ready();
      }
      const graph = await tf.loadGraphModel(MODEL_URL);
      tfModel = graph;
      // 预热：提前编译着色器 / 分配显存，避免第一次推理特别慢
      const warm = tf.zeros([1, INPUT_SIZE, INPUT_SIZE, 3]);
      const out = graph.predict(warm);
      await out.data();
      out.dispose();
      warm.dispose();
      return graph;
    }
    configureOrt();
    const session = await fetchOrtSession(m.url);
    // 预热：第一次 run 会编译 wasm 算子，先空跑一次全零输入
    const warm = new ort.Tensor('float32', new Float32Array(3 * INPUT_SIZE * INPUT_SIZE), [1, 3, INPUT_SIZE, INPUT_SIZE]);
    await session.run({ [session.inputNames[0]]: warm });
    const rt = { kind: 'ort', session, inputName: session.inputNames[0] };
    ortSessions.set(m.id, rt);
    return rt;
  }

  async function ensureModel() {
    const m = model;
    const cached = cachedRuntime(m);
    if (cached) {
      if (modelState !== 'ready') setModelStatus('ready', 'dyn.modelReady', 'nav.modelReady');
      return cached;
    }
    if (modelPromise) return modelPromise;
    setModelStatus('loading', 'dyn.modelLoading', 'dyn.modelLoadingShort');
    const p = loadModelRuntime(m);
    modelPromise = p;
    try {
      const rt = await p;
      if (model.id === m.id) setModelStatus('ready', 'dyn.modelReady', 'nav.modelReady');
      return rt;
    } catch (err) {
      if (model.id === m.id) {
        modelPromise = null;
        setModelStatus('error', 'dyn.modelFailed', 'nav.modelError');
      }
      throw err;
    }
  }

  async function runGraph(fn) {
    try {
      return await fn();
    } catch (err) {
      if (tf && tf.getBackend() !== 'cpu') {
        console.warn(t('dyn.consoleErrPrefix'), 'Inference error, retrying on CPU', err);
        try {
          await tf.setBackend('cpu');
          return await fn();
        } catch (err2) {
          throw err2;
        }
      }
      throw err;
    }
  }

  async function predictProbs(input) {
    return runGraph(async () => {
      const logitsTensor = tfModel.predict(input);
      let data;
      try {
        data = await logitsTensor.data();
      } finally {
        logitsTensor.dispose();
      }
      // 输出长度 1001，第 0 位是背景类，舍去后对 1000 个类别做 softmax
      const logits = data.slice(1, 1001);
      return softmax(logits);
    });
  }

  async function computeFeatureMaps(input) {
    if (!fmEnabled) return null;
    const nodes = model.fmNodes || [];
    try {
      return await runGraph(async () => {
        const outputs = tfModel.execute(input, nodes);
        const tensors = Array.isArray(outputs) ? outputs : [outputs];
        const stages = [];
        try {
          for (const tensor of tensors) {
            const shape = tensor.shape;
            if (shape.length !== 4) continue;
            const [, h, w, c] = shape;
            const data = await tensor.data();
            const picks = pickChannels(data, h, w, c, 4);
            stages.push({ h, w, c, data, picks });
          }
        } finally {
          tensors.forEach((t) => t.dispose());
        }
        return stages.length === nodes.length ? stages : null;
      });
    } catch (err) {
      fmEnabled = false;
      if (!fmWarned) {
        fmWarned = true;
        console.warn(t('dyn.consoleErrPrefix'), 'Feature maps unavailable in this environment', err);
      }
      return null;
    }
  }

  // ONNX 模型：seenCanvas 224×224 → NCHW Float32（ImageNet 均值 / 标准差归一化）
  function prepareOrtInput() {
    const img = seenCtx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE);
    const d = img.data;
    const px = INPUT_SIZE * INPUT_SIZE;
    const out = new Float32Array(3 * px);
    for (let p = 0; p < px; p++) {
      const o = p * 4;
      out[p] = (d[o] / 255 - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
      out[px + p] = (d[o + 1] / 255 - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
      out[2 * px + p] = (d[o + 2] / 255 - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
    }
    return out;
  }

  // 特征图是 NCHW，界面里的 pickChannels / renderFeatureMaps 按 NHWC 读取
  function nchwToNhwc(src, c, h, w) {
    const px = h * w;
    const out = new Float32Array(px * c);
    for (let ch = 0; ch < c; ch++) {
      const base = ch * px;
      for (let p = 0; p < px; p++) out[p * c + ch] = src[base + p];
    }
    return out;
  }

  async function runOrt(rt) {
    const tensor = new ort.Tensor('float32', prepareOrtInput(), [1, 3, INPUT_SIZE, INPUT_SIZE]);
    const outputs = await rt.session.run({ [rt.inputName]: tensor });
    const logits = outputs.logits;
    if (!logits) throw new Error('logits output missing');
    const probs = softmax(logits.data);
    let stages = null;
    if (fmEnabled) {
      const list = [];
      for (const name of ['feat0', 'feat1', 'feat2']) {
        const out = outputs[name];
        if (!out || out.dims.length !== 4) continue;
        const [, c, h, w] = out.dims;
        const data = nchwToNhwc(out.data, c, h, w);
        list.push({ h, w, c, data, picks: pickChannels(data, h, w, c, 4) });
      }
      if (list.length === 3) stages = list;
    }
    return { probs, stages };
  }

  function pickChannels(data, h, w, c, count) {
    const pixels = h * w;
    const stats = [];
    for (let ch = 0; ch < c; ch++) {
      let sum = 0;
      let sum2 = 0;
      let max = 0;
      for (let p = 0; p < pixels; p++) {
        const v = data[p * c + ch];
        sum += v;
        sum2 += v * v;
        if (v > max) max = v;
      }
      const mean = sum / pixels;
      const variance = sum2 / pixels - mean * mean;
      stats.push({ ch, max, score: variance + mean * mean * 0.15 });
    }
    stats.sort((a, b) => b.score - a.score);
    return stats.slice(0, Math.min(count, c));
  }

  const HEAT_STOPS = [
    [0.0, [9, 20, 24]],
    [0.26, [13, 76, 94]],
    [0.5, [18, 148, 130]],
    [0.74, [242, 193, 86]],
    [1.0, [255, 247, 224]],
  ];

  function heatColor(t) {
    const x = Math.min(1, Math.max(0, t));
    for (let i = 1; i < HEAT_STOPS.length; i++) {
      if (x <= HEAT_STOPS[i][0]) {
        const [p0, c0] = HEAT_STOPS[i - 1];
        const [p1, c1] = HEAT_STOPS[i];
        const k = (x - p0) / (p1 - p0 || 1);
        return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
      }
    }
    return HEAT_STOPS[HEAT_STOPS.length - 1][1];
  }

  function renderFeatureMaps(stages) {
    featureMapsEl.hidden = false;
    stages.forEach((stage, si) => {
      const holder = document.getElementById('fmStage' + si);
      if (!holder) return;
      holder.innerHTML = '';
      const { h, w, c, data, picks } = stage;
      picks.forEach((pick) => {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        const img = ctx.createImageData(w, h);
        const ch = pick.ch;
        let min = Infinity;
        let max = -Infinity;
        for (let p = 0; p < h * w; p++) {
          const v = data[p * c + ch];
          if (v < min) min = v;
          if (v > max) max = v;
        }
        const range = max - min || 1;
        for (let p = 0; p < h * w; p++) {
          const norm = (data[p * c + ch] - min) / range;
          const [r, g, b] = heatColor(Math.pow(norm, 0.62));
          const o = p * 4;
          img.data[o] = r;
          img.data[o + 1] = g;
          img.data[o + 2] = b;
          img.data[o + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
        const cell = document.createElement('div');
        cell.className = 'fm-cell';
        const label = document.createElement('span');
        label.textContent = '#' + ch;
        cell.append(canvas, label);
        holder.appendChild(cell);
      });
    });
  }

  /* ---------- rendering ---------- */
  function topKFromProbs(probs, k) {
    const pairs = new Array(probs.length);
    for (let i = 0; i < probs.length; i++) pairs[i] = i;
    pairs.sort((a, b) => probs[b] - probs[a]);
    return pairs.slice(0, k).map((idx) => ({
      index: idx,
      prob: probs[idx],
      zh: IMAGENET_ZH[idx] || t('dyn.classFallback', { n: idx }),
      en: IMAGENET_EN[idx] || t('dyn.classFallback', { n: idx }),
    }));
  }

  function renderResult(top5, mode) {
    showState('live');
    const top = top5[0];
    const pct = top.prob * 100;

    const isEn = getLang() === 'en';
    const primary = isEn ? top.en : top.zh;
    const secondary = isEn ? top.zh : top.en;
    top1Zh.textContent = primary;
    top1En.textContent = secondary;
    top1Prob.textContent = pct >= 10 ? Math.round(pct).toString() : pct.toFixed(1);
    gaugeCircle.style.strokeDashoffset = String(GAUGE_CIRCUMFERENCE * (1 - Math.min(1, Math.max(0, top.prob))));
    gaugeCircle.style.stroke = top.prob >= 0.6 ? 'var(--orange)' : top.prob >= 0.35 ? '#F4C55B' : '#7FA7E8';

    if (top.prob >= 0.7) {
      confNote.textContent = t('dyn.confHigh', { name: primary });
    } else if (top.prob >= 0.4) {
      confNote.textContent = t('dyn.confMid', { name: primary });
    } else {
      confNote.textContent = t('dyn.confLow');
    }

    probList.innerHTML = top5
      .map((item, i) => {
        const pctText = formatPct(item.prob);
        const bar = BAR_COLORS[i] || BAR_COLORS[4];
        const p1 = isEn ? item.en : item.zh;
        const p2 = isEn ? item.zh : item.en;
        return `
          <li class="prob-row${i === 0 ? ' is-top' : ''}">
            <span class="prob-rank">${String(i + 1).padStart(2, '0')}</span>
            <div class="prob-main">
              <div class="prob-names">
                <span class="prob-zh">${p1}</span>
                <span class="prob-en">${p2}</span>
              </div>
              <div class="prob-track"><div class="prob-fill" style="--bar:${bar}"></div></div>
            </div>
            <span class="prob-pct">${pctText}</span>
          </li>`;
      })
      .join('');

    const sumTop = top5.reduce((acc, item) => acc + item.prob, 0);
    restProb.textContent = formatPct(Math.max(0, 1 - sumTop));

    // 下一帧再设置宽度，保证过渡动画生效
    requestAnimationFrame(() => {
      $$('.prob-fill', probList).forEach((el, i) => {
        el.style.width = Math.max(1.2, top5[i].prob * 100).toFixed(2) + '%';
      });
    });

    updateModeDelta(top5, mode);
    updateHeroCard(top5);
  }

  function updateModeDelta(top5, mode) {
    if (mode === 'normal') {
      if (current) baseline = { key: current.key, prob: top5[0].prob, index: top5[0].index, zh: top5[0].zh, en: top5[0].en };
      modeDelta.hidden = true;
      return;
    }
    if (!baseline || !current || baseline.key !== current.key) {
      modeDelta.hidden = true;
      return;
    }
    const diff = (top5[0].prob - baseline.prob) * 100;
    const isEn = getLang() === 'en';
    const trend = Math.abs(diff) < 0.05
      ? t('dyn.deltaNoChange')
      : t(diff > 0 ? 'dyn.deltaUp' : 'dyn.deltaDown', { diff: Math.abs(diff).toFixed(1) });
    const changed = baseline.index !== top5[0].index;
    const tail = changed
      ? t('dyn.deltaChanged', {
          from: isEn ? baseline.en : baseline.zh,
          to: isEn ? top5[0].en : top5[0].zh,
        })
      : t('dyn.deltaSame');
    modeDelta.innerHTML = t('dyn.deltaHtml', {
      fromProb: (baseline.prob * 100).toFixed(1) + '%',
      toProb: (top5[0].prob * 100).toFixed(1) + '%',
      trend,
      tail,
    });
    modeDelta.hidden = false;
  }

  function updateHeroCard(top5) {
    if (!top5 || !top5.length) return;
    const isEn = getLang() === 'en';
    heroTopZh.textContent = isEn ? top5[0].en : top5[0].zh;
    heroTopProb.textContent = Math.round(top5[0].prob * 100) + '%';
    heroTopEn.textContent = isEn ? top5[0].zh : top5[0].en;
    top5.slice(0, 3).forEach((item, i) => {
      if (heroBars[i]) heroBars[i].style.width = Math.max(2, Math.min(100, item.prob * 100)).toFixed(1) + '%';
    });
  }

  /* ---------- inference flow ---------- */
  function setMode(mode, { silent = false } = {}) {
    currentMode = mode;
    $$('.seg-btn', modeControl).forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    modeDesc.textContent = t(MODES[mode].descKey);
    if (!silent && current) analyze();
  }

  /* ---------- model zoo UI ---------- */
  function setLoadingTexts() {
    if (modelState === 'ready') {
      loadingTitle.textContent = t('dyn.inferTitle');
      loadingSub.textContent = t('dyn.inferSub');
    } else {
      loadingTitle.textContent = t('model.loadingTitle', { name: model.name });
      loadingSub.textContent = t('model.loadingSub', { size: model.size });
    }
  }

  function buildModelChips() {
    if (!modelChips) return;
    modelChips.innerHTML = '';
    CLS_MODELS.forEach((m) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'model-chip';
      btn.dataset.model = m.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.tabIndex = -1;
      const name = document.createElement('b');
      name.textContent = m.name;
      const sub = document.createElement('small');
      sub.textContent = t(m.chipKey);
      btn.append(name, sub);
      btn.addEventListener('click', () => selectModel(m.id));
      modelChips.appendChild(btn);
    });
  }

  function updateModelUI() {
    if (modelChips) {
      $$('.model-chip', modelChips).forEach((btn) => {
        const on = btn.dataset.model === model.id;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-checked', on ? 'true' : 'false');
        btn.tabIndex = on ? 0 : -1;
      });
    }
    if (modelTag) modelTag.textContent = t(model.tagKey);
    if (modelDesc) modelDesc.textContent = t(model.descKey);
    if (modelSpecs) {
      modelSpecs.textContent = [
        `${t('model.specParams')} ${model.params}`,
        `${t('model.specAcc')} ${model.acc}%`,
        `${t('model.specSize')} ${model.size}`,
        `${t('model.specEngine')} ${model.engine}`,
      ].join(' · ');
    }
    fmShapeEls.forEach((el, i) => {
      if (model.fmShapes[i]) el.textContent = model.fmShapes[i];
    });
  }

  function resetPerModelOutput() {
    baseline = null;
    lastTop5 = null;
    lastErrorKey = null;
    modeDelta.hidden = true;
  }

  async function selectModel(id) {
    const next = getClsModel(id);
    if (next.id !== id) return;
    if (id === modelId && (modelState === 'ready' || modelState === 'loading')) return;
    modelId = id;
    model = next;
    modelPromise = null;
    resetPerModelOutput();
    setMode('normal', { silent: true });
    updateModelUI();
    const cached = cachedRuntime(next);
    if (cached) {
      setModelStatus('ready', 'dyn.modelReady', 'nav.modelReady');
    } else {
      modelState = 'idle';
      setModelStatus('loading', 'dyn.modelLoading', 'dyn.modelLoadingShort');
    }
    if (!current) return;
    // 清掉旧模型的概率条，避免加载期间把上一个模型的答案当成新模型的结果
    probList.innerHTML = '';
    restProb.textContent = '—';
    top1Zh.textContent = '—';
    top1En.textContent = '—';
    top1Prob.textContent = '0';
    featureMapsEl.hidden = true;
    await analyze();
  }

  async function analyze() {
    if (!current) return;
    const token = ++runToken;
    const mode = currentMode;
    const activeModel = model;

    makeSeenImage(mode);
    dropzone.classList.add('is-scanning');
    showState('loading');
    setLoadingTexts();

    try {
      const rt = await ensureModel();
      if (token !== runToken) return;

      if (activeModel.kind === 'tfjs') {
        const input = tf.tidy(() => {
          // 模型输入：像素缩放到 [-1, 1]，并增加 batch 维度
          return tf.browser.fromPixels(seenCanvas).toFloat().div(127.5).sub(1).expandDims(0);
        });
        let stages = null;
        try {
          const probs = await predictProbs(input);
          if (token !== runToken) return;
          // 先呈现分类结果，再提取中间层特征图：不让特征图渲染拖慢主结果的显示
          lastTop5 = topKFromProbs(probs, 5);
          lastMode = mode;
          renderResult(lastTop5, mode);
          stages = await computeFeatureMaps(input);
        } finally {
          input.dispose();
        }
        if (token !== runToken) return;
        if (stages) renderFeatureMaps(stages);
        else featureMapsEl.hidden = true;
      } else {
        const { probs, stages } = await runOrt(rt);
        if (token !== runToken) return;
        lastTop5 = topKFromProbs(probs, 5);
        lastMode = mode;
        renderResult(lastTop5, mode);
        if (stages) renderFeatureMaps(stages);
        else featureMapsEl.hidden = true;
      }
    } catch (err) {
      if (token !== runToken) return;
      console.error(t('dyn.consoleErrPrefix'), 'Recognition failed:', err);
      lastErrorKey = modelState === 'error' ? 'dyn.errModel' : 'dyn.errImage';
      errorText.textContent = t(lastErrorKey);
      showState('error');
      featureMapsEl.hidden = true;
    } finally {
      if (token === runToken) dropzone.classList.remove('is-scanning');
    }
  }

  function resolveVars(vars) {
    if (!vars) return undefined;
    const out = { ...vars };
    if (out.nameKey) out.name = t(out.nameKey);
    return out;
  }

  function syncConvSource() {
    if (!current) return;
    window.dispatchEvent(
      new CustomEvent('img-cls-lab:image', {
        detail: {
          canvas: current.sourceCanvas,
          name: current.convNameKey ? t(current.convNameKey, resolveVars(current.convNameVars)) : '',
          nameKey: current.convNameKey || null,
          nameVars: resolveVars(current.convNameVars) || null,
        },
      })
    );
  }

  function attachCurrent(next, { sampleId = null, metaKey, metaVars, tagKey, tagVars, convNameKey, convNameVars }) {
    // 清理上一张上传图的 object URL
    if (current && current.previewUrl && current.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(current.previewUrl);
    }
    current = { ...next, sampleId, metaKey, metaVars, tagKey, tagVars, convNameKey, convNameVars };
    baseline = null;
    lastTop5 = null;
    modeDelta.hidden = true;

    if (next.previewUrl) {
      sourcePreview.src = next.previewUrl;
      sourcePreview.hidden = false;
      dropPlaceholder.hidden = true;
    }
    stageTag.textContent = t(tagKey, resolveVars(tagVars));
    inputMeta.textContent = t(metaKey, metaVars);

    $$('.sample-btn', sampleStrip).forEach((btn) => {
      const active = btn.dataset.id === sampleId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    syncConvSource();
    if (labsCtl) {
      if (next.fromId) labsCtl.arriveFrom(next.fromId);
      else labsCtl.hideArrival();
      labsCtl.refresh();
    }
  }

  /* ---------- sample images ---------- */
  function buildSampleStrip() {
    sampleStrip.innerHTML = SAMPLES.map((s) => {
      const name = t(s.nameKey);
      return `<button type="button" class="sample-btn" data-id="${s.id}" aria-pressed="false" title="${t('dyn.sampleTitle', { name })}">
          <img src="${s.file}" alt="${t('dyn.sampleAlt', { name })}" loading="lazy" width="96" height="96" />
          <span>${name}</span>
        </button>`;
    }).join('');
    $$('.sample-btn', sampleStrip).forEach((btn) => {
      const active = btn.dataset.id === (current && current.sampleId);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  async function selectSample(id) {
    const token = ++selectToken;
    const sample = SAMPLES.find((s) => s.id === id) || SAMPLES[0];
    setMode('normal', { silent: true });
    // 先同步选中态，再加载图片
    $$('.sample-btn', sampleStrip).forEach((btn) => {
      const active = btn.dataset.id === sample.id;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    showState('loading');
    dropzone.classList.add('is-scanning');
    try {
      const img = await loadImage(sample.file);
      if (token !== selectToken) return;
      const sampleName = t(sample.nameKey);
      const sourceCanvas = buildSquareSource(img, img.naturalWidth, img.naturalHeight, sampleName);
      attachCurrent(
        {
          key: 'sample:' + sample.id,
          label: t('conv.syncSample', { name: sampleName }),
          shortName: sampleName,
          sourceCanvas,
          previewUrl: sample.file,
          isUpload: false,
          share: { kind: 'url', url: new URL(sample.file, location.href).href },
        },
        {
          metaKey: 'dyn.sampleMeta',
          metaVars: { w: img.naturalWidth, h: img.naturalHeight },
          tagKey: 'dyn.sampleTag',
          tagVars: { nameKey: sample.nameKey },
          convNameKey: 'conv.syncSample',
          convNameVars: { nameKey: sample.nameKey },
          sampleId: sample.id,
        }
      );
      await analyze();
    } catch (err) {
      if (token !== selectToken) return;
      console.error(t('dyn.consoleErrPrefix'), 'Sample image load failed:', err);
      lastErrorKey = 'dyn.errSample';
      errorText.textContent = t(lastErrorKey);
      showState('error');
      dropzone.classList.remove('is-scanning');
    }
  }

  function cycleSample() {
    const idx = current && current.sampleId ? SAMPLES.findIndex((s) => s.id === current.sampleId) : -1;
    const next = SAMPLES[(idx + 1) % SAMPLES.length];
    selectSample(next.id);
  }

  /* ---------- upload ---------- */
  function openFilePicker() {
    fileInput.click();
  }

  async function handleFile(file) {
    if (!file) return;
    const looksLikeImage = file.type ? file.type.startsWith('image/') : /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(file.name || '');
    if (!looksLikeImage) {
      toast(t('dyn.toastNotImage'));
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      toast(t('dyn.toastTooLarge'));
      return;
    }

    const token = ++selectToken;
    const url = URL.createObjectURL(file);
    let drawable = null;
    let width = 0;
    let height = 0;
    try {
      if ('createImageBitmap' in window) {
        try {
          const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
          drawable = bmp;
          width = bmp.width;
          height = bmp.height;
        } catch (err) {
          drawable = null;
        }
      }
      if (!drawable) {
        const img = await loadImage(url);
        drawable = img;
        width = img.naturalWidth;
        height = img.naturalHeight;
      }
      if (!width || !height) throw new Error('图片尺寸无效');
    } catch (err) {
      URL.revokeObjectURL(url);
      if (token !== selectToken) return;
      toast(t('dyn.toastUnreadable'));
      return;
    }

    if (token !== selectToken) {
      URL.revokeObjectURL(url);
      if (drawable && typeof drawable.close === 'function') drawable.close();
      return;
    }

    const sourceCanvas = buildSquareSource(drawable, width, height);
    const shared = makeShareDataUrl(drawable, width, height);
    if (drawable && typeof drawable.close === 'function') drawable.close();

    setMode('normal', { silent: true });
    const uploadLabel = t('dyn.uploadLabel');
    attachCurrent(
      {
        key: 'upload:' + Date.now(),
        label: uploadLabel,
        shortName: uploadLabel,
        sourceCanvas,
        previewUrl: url,
        isUpload: true,
        share: shared ? { kind: 'data', dataUrl: shared } : null,
      },
      {
        metaKey: 'dyn.uploadMeta',
        metaVars: { w: width, h: height },
        tagKey: 'dyn.uploadTag',
        convNameKey: 'conv.syncUpload',
        sampleId: null,
      }
    );
    await analyze();
  }

  /* ---------- 跨站接力：加载从另外两个实验室带过来的同一张图片 ---------- */
  async function loadBridge(arrival) {
    const token = ++selectToken;
    setMode('normal', { silent: true });
    showState('loading');
    dropzone.classList.add('is-scanning');
    try {
      const img = await fetchArrivalImage(arrival);
      if (token !== selectToken) return false;
      const fromName = labLabel(arrival.from);
      const sourceCanvas = buildSquareSource(img, img.naturalWidth, img.naturalHeight, fromName);
      const share =
        arrival.kind === 'url' ? { kind: 'url', url: arrival.url } : { kind: 'data', dataUrl: arrival.url };
      attachCurrent(
        {
          key: 'bridge:' + Date.now(),
          label: t('dyn.bridgeTag', { from: fromName }),
          shortName: fromName,
          sourceCanvas,
          previewUrl: arrival.url,
          isUpload: false,
          share,
          fromId: arrival.from || null,
        },
        {
          metaKey: 'dyn.bridgeMeta',
          metaVars: { w: img.naturalWidth, h: img.naturalHeight },
          tagKey: 'dyn.bridgeTag',
          tagVars: { from: fromName },
          convNameKey: 'conv.syncBridge',
          convNameVars: null,
          sampleId: null,
        }
      );
      await analyze();
      return true;
    } catch (err) {
      if (token === selectToken) console.warn('[img-cls-lab] shared image failed:', err);
      return false;
    }
  }

  /* ---------- events ---------- */
  // 事件委托只绑定一次；语言切换重建按钮 DOM 时不会重复叠加监听器
  sampleStrip.addEventListener('click', (e) => {
    const btn = e.target.closest('.sample-btn');
    if (!btn) return;
    selectSample(btn.dataset.id);
  });
  uploadBtn.addEventListener('click', openFilePicker);
  heroUploadBtn.addEventListener('click', () => {
    const demo = $('#demo');
    if (demo) demo.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(openFilePicker, 420);
  });
  fileInput.addEventListener('change', () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    handleFile(file);
  });

  dropzone.addEventListener('click', (e) => {
    if (e.target.closest('.seen-card')) return;
    openFilePicker();
  });
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openFilePicker();
    }
  });
  ['dragenter', 'dragover'].forEach((type) => {
    dropzone.addEventListener(type, (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    });
  });
  dropzone.addEventListener('dragleave', (e) => {
    if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('is-dragover');
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    handleFile(file);
  });
  // 防止文件被拖到页面其他位置时浏览器直接打开它
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
  });

  gridToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const show = pixelGrid.hidden;
    pixelGrid.hidden = !show;
    gridToggle.setAttribute('aria-pressed', show ? 'true' : 'false');
    gridToggle.textContent = show ? t('demo.gridOn') : t('demo.gridOff');
  });

  modeControl.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    setMode(btn.dataset.mode);
  });

  retryBtn.addEventListener('click', () => {
    if (modelState === 'error') {
      modelPromise = null;
      modelState = 'idle';
      if (model.kind === 'ort') ortSessions.delete(model.id);
      else tfModel = null;
    }
    analyze();
  });

  // 模型选择器：方向键在四个模型间移动并立即切换
  if (modelChips) {
    modelChips.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const idx = CLS_MODELS.findIndex((m) => m.id === modelId);
      const next = CLS_MODELS[(idx + step + CLS_MODELS.length) % CLS_MODELS.length];
      selectModel(next.id);
      const btn = modelChips.querySelector(`[data-model="${next.id}"]`);
      if (btn) btn.focus();
    });
  }

  // 初始状态
  setModelStatus('loading', 'dyn.modelLoading', 'dyn.modelLoadingShort');
  buildModelChips();
  updateModelUI();
  buildSampleStrip();
  setMode('normal', { silent: true });
  showState('loading');

  // 跨站联动：顶部系列条、结果区「同图接力」与到达横幅
  labsCtl = initLabs({
    getShare: () => (current && current.share ? current.share : null),
    getDefault: () => selectSample('cat'),
  });

  // 稍等首屏绘制完成后再开始加载示例与模型
  const start = async () => {
    if (initialised) return;
    initialised = true;
    const arrival = takeArrival();
    let arrived = false;
    if (arrival) arrived = await loadBridge(arrival);
    if (arrived) return;
    if (arrival) {
      toast(t('labs.loadFail'));
      clearArrivalUrl();
    }
    selectSample('cat');
  };
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(start, { timeout: 450 });
  } else {
    setTimeout(start, 120);
  }

  window.addEventListener('img-cls-lab:lang', () => {
    setModelStatus(modelState, modelStatusKey, modelStatusShortKey);
    modeDesc.textContent = t(MODES[currentMode].descKey);
    gridToggle.textContent = pixelGrid.hidden ? t('demo.gridOff') : t('demo.gridOn');
    buildModelChips();
    updateModelUI();
    buildSampleStrip();
    if (labsCtl) labsCtl.refresh();
    if (current) {
      if (current.fromId) {
        current.tagVars = { from: labLabel(current.fromId) };
        current.label = t('dyn.bridgeTag', { from: labLabel(current.fromId) });
      }
      stageTag.textContent = t(current.tagKey, resolveVars(current.tagVars));
      inputMeta.textContent = t(current.metaKey, current.metaVars);
      syncConvSource();
    }
    if (lastTop5 && !resultLive.hidden) renderResult(lastTop5, lastMode);
    if (!resultError.hidden && lastErrorKey) errorText.textContent = t(lastErrorKey);
    if (!resultLoading.hidden) setLoadingTexts();
  });

  return {
    upload: openFilePicker,
    cycleSample,
    selectSample,
    isReady: () => modelState === 'ready',
  };
}
