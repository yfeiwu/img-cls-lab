import { $, $$, clamp } from './utils.js';
import { t } from './i18n.js';

const MAX_EPOCHS = 700;
const N_PER_CLASS = 110;
const BOUND = 1.18;
const COLOR_A = '#FF5B2E';
const COLOR_B = '#0C8F7B';

/* ---------- 可复现的随机数 ---------- */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randn(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/* ---------- 三个二维数据集 ---------- */
function normalizePoints(raw) {
  let maxAbs = 0;
  for (const p of raw) maxAbs = Math.max(maxAbs, Math.abs(p.x), Math.abs(p.y));
  const k = 0.96 / (maxAbs || 1);
  return raw.map((p) => ({ x: p.x * k, y: p.y * k, label: p.label }));
}

function makeDataset(name) {
  const raw = [];
  if (name === 'moons') {
    const rng = mulberry32(17);
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < N_PER_CLASS; i++) {
        const t = Math.PI * (0.06 + 0.88 * rng());
        const up = c === 0;
        const x = (up ? Math.cos(t) : 1 - Math.cos(t)) - 0.5;
        const y = (up ? Math.sin(t) - 0.05 : 0.5 - Math.sin(t)) - 0.24;
        raw.push({
          x: x + randn(rng) * 0.085,
          y: y + randn(rng) * 0.085,
          label: up ? 1 : 0,
        });
      }
    }
  } else if (name === 'circles') {
    const rng = mulberry32(29);
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < N_PER_CLASS; i++) {
        const r = c === 0 ? 0.1 + 0.34 * Math.sqrt(rng()) : 0.7 + 0.3 * Math.sqrt(rng());
        const t = rng() * Math.PI * 2;
        raw.push({
          x: Math.cos(t) * r + randn(rng) * 0.025,
          y: Math.sin(t) * r + randn(rng) * 0.025,
          label: c === 0 ? 1 : 0,
        });
      }
    }
  } else {
    const rng = mulberry32(41);
    const centers = [
      [0.55, 0.55, 1],
      [-0.55, -0.55, 1],
      [0.55, -0.55, 0],
      [-0.55, 0.55, 0],
    ];
    for (const [cx, cy, label] of centers) {
      for (let i = 0; i < N_PER_CLASS; i++) {
        raw.push({
          x: cx + randn(rng) * 0.125,
          y: cy + randn(rng) * 0.125,
          label,
        });
      }
    }
  }
  return normalizePoints(raw);
}

/* ---------- 小型全连接网络 ---------- */
class MLP {
  constructor(sizes, seed) {
    this.sizes = sizes;
    this.W = [];
    this.b = [];
    this.vW = [];
    this.vb = [];
    const rng = mulberry32(seed);
    for (let l = 0; l < sizes.length - 1; l++) {
      const fanIn = sizes[l];
      const fanOut = sizes[l + 1];
      const limit = Math.sqrt(6 / (fanIn + fanOut));
      const w = new Float64Array(fanIn * fanOut);
      for (let i = 0; i < w.length; i++) w[i] = (rng() * 2 - 1) * limit;
      this.W.push(w);
      this.b.push(new Float64Array(fanOut));
      this.vW.push(new Float64Array(fanIn * fanOut));
      this.vb.push(new Float64Array(fanOut));
    }
  }

  paramCount() {
    let n = 0;
    for (let l = 0; l < this.W.length; l++) n += this.W[l].length + this.b[l].length;
    return n;
  }

  forward(x) {
    const activations = [x];
    const zs = [];
    const L = this.W.length;
    for (let l = 0; l < L; l++) {
      const prev = activations[l];
      const fanIn = this.sizes[l];
      const fanOut = this.sizes[l + 1];
      const W = this.W[l];
      const b = this.b[l];
      const z = new Float64Array(fanOut);
      const a = new Float64Array(fanOut);
      for (let o = 0; o < fanOut; o++) {
        let s = b[o];
        const base = o * fanIn;
        for (let i = 0; i < fanIn; i++) s += W[base + i] * prev[i];
        z[o] = s;
        a[o] = l === L - 1 ? 1 / (1 + Math.exp(-clamp(s, -30, 30))) : Math.tanh(s);
      }
      zs.push(z);
      activations.push(a);
    }
    return { activations, zs };
  }

  predict(x) {
    const { activations } = this.forward(x);
    return activations[activations.length - 1][0];
  }

  evaluate(data) {
    let loss = 0;
    let correct = 0;
    for (const p of data) {
      const pred = clamp(this.predict([p.x, p.y]), 1e-7, 1 - 1e-7);
      loss += -(p.label * Math.log(pred) + (1 - p.label) * Math.log(1 - pred));
      if ((pred >= 0.5 ? 1 : 0) === p.label) correct++;
    }
    return { loss: loss / data.length, acc: correct / data.length };
  }

  /** 全批量梯度下降 + 动量，返回这一轮的平均二元交叉熵损失 */
  trainStep(data, lr, momentum = 0.9) {
    const L = this.W.length;
    const gW = this.W.map((w) => new Float64Array(w.length));
    const gb = this.b.map((b) => new Float64Array(b.length));
    const n = data.length;

    for (const p of data) {
      const { activations } = this.forward([p.x, p.y]);
      const out = clamp(activations[L][0], 1e-7, 1 - 1e-7);
      let dz = new Float64Array(1);
      dz[0] = out - p.label;

      for (let l = L - 1; l >= 0; l--) {
        const aPrev = activations[l];
        const fanIn = this.sizes[l];
        const fanOut = this.sizes[l + 1];
        const gwl = gW[l];
        const gbl = gb[l];
        const W = this.W[l];
        for (let o = 0; o < fanOut; o++) {
          const d = dz[o];
          gbl[o] += d;
          const base = o * fanIn;
          for (let i = 0; i < fanIn; i++) gwl[base + i] += d * aPrev[i];
        }
        if (l > 0) {
          const prevSize = this.sizes[l];
          const nextDz = new Float64Array(prevSize);
          for (let i = 0; i < prevSize; i++) {
            let s = 0;
            for (let o = 0; o < fanOut; o++) s += W[o * fanIn + i] * dz[o];
            nextDz[i] = s * (1 - aPrev[i] * aPrev[i]);
          }
          dz = nextDz;
        }
      }
    }

    for (let l = 0; l < L; l++) {
      const W = this.W[l];
      const b = this.b[l];
      const vW = this.vW[l];
      const vb = this.vb[l];
      const gw = gW[l];
      const gbias = gb[l];
      for (let i = 0; i < W.length; i++) {
        vW[i] = momentum * vW[i] - (lr * gw[i]) / n;
        W[i] += vW[i];
      }
      for (let i = 0; i < b.length; i++) {
        vb[i] = momentum * vb[i] - (lr * gbias[i]) / n;
        b[i] += vb[i];
      }
    }

    let loss = 0;
    for (const p of data) {
      const pred = clamp(this.predict([p.x, p.y]), 1e-7, 1 - 1e-7);
      loss += -(p.label * Math.log(pred) + (1 - p.label) * Math.log(1 - pred));
    }
    return loss / n;
  }
}

/* ---------- 颜色工具 ---------- */
function lerp(a, b, t) {
  return a + (b - a) * t;
}
function boundaryColor(p) {
  // 0 → 青色类，0.5 → 中性米色，1 → 橙色类
  const t = clamp(p, 0, 1);
  if (t < 0.5) {
    const k = t / 0.5;
    return [lerp(203, 247, k), lerp(235, 243, k), lerp(228, 234, k)];
  }
  const k = (t - 0.5) / 0.5;
  return [lerp(247, 255, k), lerp(243, 220, k), lerp(234, 205, k)];
}
function alphaColor(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

export function initNNLab() {
  const canvas = $('#nnCanvas');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const tooltip = $('#nnTooltip');
  const insightText = $('#nnInsightText');
  const hoverInfo = $('#nnHoverInfo');
  const datasetCtrl = $('#nnDataset');
  const layersCtrl = $('#nnLayers');
  const widthCtrl = $('#nnWidth');
  const lrInput = $('#nnLr');
  const lrValue = $('#nnLrValue');
  const trainBtn = $('#nnTrainBtn');
  const trainLabel = $('#nnTrainLabel');
  const trainIcon = $('#nnTrainIcon');
  const stepBtn = $('#nnStepBtn');
  const resetBtn = $('#nnResetBtn');
  const epochEl = $('#nnEpoch');
  const lossEl = $('#nnLoss');
  const accEl = $('#nnAcc');
  const progressBar = $('#nnProgressBar');
  const lossCanvas = $('#nnLossChart');
  const lossCtx = lossCanvas.getContext('2d');
  const netCanvas = $('#nnNetCanvas');
  const netCtx = netCanvas.getContext('2d');
  const paramChip = $('#nnParamCount');
  let insightKey = 'train.insightIdle';
  let insightVars = null;

  const grid = document.createElement('canvas');
  grid.width = 72;
  grid.height = 72;
  const gridCtx = grid.getContext('2d');

  const cfg = { dataset: 'moons', layers: 2, width: 8, lr: 0.15 };
  const state = {
    data: [],
    net: null,
    epoch: 0,
    loss: 0.693,
    acc: 0.5,
    losses: [],
    running: false,
    done: false,
    raf: 0,
    hover: -1,
    started: false,
  };

  const icons = {
    play: '<path d="M4.5 2.8v10.4c0 .5.6.8 1 .5l7.6-5.2a.6.6 0 0 0 0-1L5.5 2.3c-.4-.3-1 0-1 .5Z" fill="currentColor"/>',
    pause:
      '<rect x="3.4" y="2.8" width="3.2" height="10.4" rx="1" fill="currentColor"/><rect x="9.4" y="2.8" width="3.2" height="10.4" rx="1" fill="currentColor"/>',
    replay:
      '<path d="M13.2 8a5.2 5.2 0 1 1-1.5-3.7M13.2 2.8v3.1h-3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  };

  /* ---------- 坐标映射 ---------- */
  const toPxX = (x) => ((x + BOUND) / (2 * BOUND)) * W;
  const toPxY = (y) => ((BOUND - y) / (2 * BOUND)) * H;

  /* ---------- 数据 ---------- */
  function resetData() {
    state.data = makeDataset(cfg.dataset);
  }

  function buildNet() {
    const sizes = [2, ...Array(cfg.layers).fill(cfg.width), 1];
    state.net = new MLP(sizes, 2026 + cfg.width * 13 + cfg.layers * 7 + cfg.dataset.length * 3);
    paramChip.textContent = t('train.paramCount', { n: state.net.paramCount() });
  }

  /* ---------- 绘制主画布 ---------- */
  function drawDecisionBoundary() {
    const G = grid.width;
    const img = gridCtx.createImageData(G, G);
    for (let gy = 0; gy < G; gy++) {
      const y = BOUND - ((gy + 0.5) / G) * 2 * BOUND;
      for (let gx = 0; gx < G; gx++) {
        const x = -BOUND + ((gx + 0.5) / G) * 2 * BOUND;
        const p = state.net.predict([x, y]);
        const [r, g, b] = boundaryColor(p);
        const o = (gy * G + gx) * 4;
        img.data[o] = r;
        img.data[o + 1] = g;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    }
    gridCtx.putImageData(img, 0, 0);

    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(grid, 0, 0, W, H);

    // 50% 概率等高线附近加一层很淡的虚线网格感（仅装饰）
    ctx.save();
    ctx.strokeStyle = 'rgba(19,33,31,0.05)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo((W / 4) * i, 0);
      ctx.lineTo((W / 4) * i, H);
      ctx.moveTo(0, (H / 4) * i);
      ctx.lineTo(W, (H / 4) * i);
      ctx.stroke();
    }
    ctx.restore();

    // 数据点
    for (let i = 0; i < state.data.length; i++) {
      const p = state.data[i];
      const cx = toPxX(p.x);
      const cy = toPxY(p.y);
      ctx.beginPath();
      ctx.arc(cx, cy, 5.6, 0, Math.PI * 2);
      ctx.fillStyle = p.label === 1 ? COLOR_A : COLOR_B;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(255,253,247,0.95)';
      ctx.stroke();
    }

    // 悬停高亮
    if (state.hover >= 0) {
      const p = state.data[state.hover];
      const cx = toPxX(p.x);
      const cy = toPxY(p.y);
      ctx.beginPath();
      ctx.arc(cx, cy, 11.5, 0, Math.PI * 2);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#13211F';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 14.6, 0, Math.PI * 2);
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = 'rgba(255,253,247,0.9)';
      ctx.stroke();
    }
  }

  /* ---------- 绘制 loss 曲线 ---------- */
  function drawLossChart() {
    const w = lossCanvas.width;
    const h = lossCanvas.height;
    lossCtx.clearRect(0, 0, w, h);
    const padL = 52;
    const padR = 26;
    const padT = 26;
    const padB = 24;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const losses = state.losses;
    const maxLoss = Math.max(0.8, ...losses) * 1.08;
    const minLoss = 0;
    const xOf = (i) => (losses.length <= 1 ? padL : padL + (i / (MAX_EPOCHS - 1)) * plotW);
    const yOf = (v) => padT + (1 - (v - minLoss) / (maxLoss - minLoss)) * plotH;

    // 背景网格线
    lossCtx.save();
    lossCtx.strokeStyle = 'rgba(19,33,31,0.09)';
    lossCtx.lineWidth = 1.5;
    for (let i = 0; i <= 2; i++) {
      const y = padT + (plotH / 2) * i;
      lossCtx.beginPath();
      lossCtx.moveTo(padL, y);
      lossCtx.lineTo(w - padR, y);
      lossCtx.stroke();
    }
    lossCtx.fillStyle = '#7c8983';
    lossCtx.font = '500 20px "Space Grotesk", sans-serif';
    lossCtx.textAlign = 'right';
    lossCtx.textBaseline = 'middle';
    lossCtx.fillText(maxLoss.toFixed(1), padL - 8, padT);
    lossCtx.fillText('0', padL - 8, padT + plotH);
    lossCtx.textAlign = 'left';
    lossCtx.textBaseline = 'alphabetic';
    lossCtx.fillText('epoch 0', padL, h - 4);
    lossCtx.textAlign = 'right';
    lossCtx.fillText(`epoch ${MAX_EPOCHS}`, w - padR, h - 4);
    lossCtx.restore();

    if (!losses.length) return;

    // 面积填充
    lossCtx.beginPath();
    for (let i = 0; i < losses.length; i++) {
      const x = xOf(i);
      const y = yOf(losses[i]);
      if (i === 0) lossCtx.moveTo(x, y);
      else lossCtx.lineTo(x, y);
    }
    const lastX = xOf(losses.length - 1);
    lossCtx.lineTo(lastX, padT + plotH);
    lossCtx.lineTo(padL, padT + plotH);
    lossCtx.closePath();
    const grad = lossCtx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, 'rgba(255,91,46,0.28)');
    grad.addColorStop(1, 'rgba(255,91,46,0.02)');
    lossCtx.fillStyle = grad;
    lossCtx.fill();

    // 曲线
    lossCtx.beginPath();
    for (let i = 0; i < losses.length; i++) {
      const x = xOf(i);
      const y = yOf(losses[i]);
      if (i === 0) lossCtx.moveTo(x, y);
      else lossCtx.lineTo(x, y);
    }
    lossCtx.strokeStyle = '#FF5B2E';
    lossCtx.lineWidth = 4;
    lossCtx.lineJoin = 'round';
    lossCtx.lineCap = 'round';
    lossCtx.stroke();

    // 当前点
    const lastY = yOf(losses[losses.length - 1]);
    lossCtx.beginPath();
    lossCtx.arc(lastX, lastY, 8, 0, Math.PI * 2);
    lossCtx.fillStyle = '#FF5B2E';
    lossCtx.fill();
    lossCtx.lineWidth = 3;
    lossCtx.strokeStyle = '#FFFCF5';
    lossCtx.stroke();
  }

  /* ---------- 绘制网络结构 ---------- */
  function drawNetwork() {
    const w = netCanvas.width;
    const h = netCanvas.height;
    netCtx.clearRect(0, 0, w, h);
    const net = state.net;
    const sizes = net.sizes;
    const L = sizes.length;
    const marginX = 112;
    const xOf = (l) => (L === 1 ? w / 2 : marginX + (l / (L - 1)) * (w - marginX * 2));
    // 画布在小屏上会被等比缩小，字号与纵向空间按显示比例补偿，保证标签清晰
    const scale = w / Math.max(1, netCanvas.clientWidth || w);
    const compact = scale > 2.2;
    const labelFont = Math.round(22 * Math.max(1, scale / 1.7));
    const smallFont = Math.round(21 * Math.max(1, scale / 1.7));
    const topY = compact ? 72 : 100;
    const bottomY = compact ? 286 : 246;
    const centerY = (topY + bottomY) / 2;

    const hoverPoint = state.hover >= 0 ? state.data[state.hover] : null;
    const fwd = hoverPoint ? net.forward([hoverPoint.x, hoverPoint.y]) : null;

    function nodePos(l, i) {
      const n = sizes[l];
      const gap = n <= 1 ? 0 : Math.min(34, (bottomY - topY) / (n - 1));
      return {
        x: xOf(l),
        y: centerY + (i - (n - 1) / 2) * gap,
        gap,
      };
    }

    // 连线（权重）
    let maxAbs = 1e-6;
    for (const wl of net.W) for (let i = 0; i < wl.length; i++) maxAbs = Math.max(maxAbs, Math.abs(wl[i]));

    for (let l = 0; l < L - 1; l++) {
      const fanIn = sizes[l];
      const fanOut = sizes[l + 1];
      const wl = net.W[l];
      for (let o = 0; o < fanOut; o++) {
        const p2 = nodePos(l + 1, o);
        for (let i = 0; i < fanIn; i++) {
          const p1 = nodePos(l, i);
          const weight = wl[o * fanIn + i];
          const ratio = Math.abs(weight) / maxAbs;
          netCtx.beginPath();
          netCtx.moveTo(p1.x, p1.y);
          netCtx.lineTo(p2.x, p2.y);
          netCtx.lineWidth = 1 + 3.6 * ratio;
          netCtx.strokeStyle =
            weight >= 0 ? `rgba(255,91,46,${0.14 + 0.5 * ratio})` : `rgba(12,143,123,${0.14 + 0.5 * ratio})`;
          netCtx.stroke();
        }
      }
    }

    // 节点
    for (let l = 0; l < L; l++) {
      const n = sizes[l];
      for (let i = 0; i < n; i++) {
        const { x, y, gap } = nodePos(l, i);
        const r = n <= 2 ? 13 : Math.max(6.8, Math.min(11.5, gap * 0.42));
        let fill = '#FFFDF8';
        let stroke = '#13211F';

        if (fwd) {
          if (l === 0) {
            const v = clamp(fwd.activations[0][i], -1, 1);
            fill = v >= 0 ? alphaColor(COLOR_A, 0.18 + 0.72 * v) : alphaColor(COLOR_B, 0.18 + 0.72 * -v);
            stroke = v >= 0 ? '#B43D16' : '#086353';
          } else if (l === L - 1) {
            const a = fwd.activations[l][i];
            fill = alphaColor(COLOR_A, 0.16 + 0.8 * a);
            stroke = '#13211F';
          } else {
            const a = clamp(fwd.activations[l][i], -1, 1);
            fill = a >= 0 ? alphaColor(COLOR_A, 0.16 + 0.76 * a) : alphaColor(COLOR_B, 0.16 + 0.76 * -a);
            stroke = a >= 0 ? '#B43D16' : '#086353';
          }
        }

        netCtx.beginPath();
        netCtx.arc(x, y, r, 0, Math.PI * 2);
        netCtx.fillStyle = fill;
        netCtx.fill();
        netCtx.lineWidth = 2.4;
        netCtx.strokeStyle = stroke;
        netCtx.stroke();
      }
    }

    // 标签
    netCtx.save();
    netCtx.fillStyle = '#6d7b75';
    netCtx.font = `600 ${labelFont}px "Space Grotesk", "Noto Sans SC Variable", sans-serif`;
    netCtx.textAlign = 'center';
    netCtx.textBaseline = 'middle';
    for (let l = 0; l < L; l++) {
      let label = '';
      if (l === 0) label = t('train.canvasInput');
      else if (l === L - 1) label = t('train.canvasOutput');
      else label = cfg.layers === 1 ? t('train.canvasHidden') : t('train.canvasHiddenN', { n: l });
      netCtx.fillText(label, xOf(l), 36);
    }
    netCtx.font = `500 ${smallFont}px "Space Grotesk", sans-serif`;
    netCtx.fillStyle = '#4d5b55';
    const pIn = nodePos(0, 0);
    const pIn2 = nodePos(0, 1);
    const inGap = compact ? 30 : 24;
    netCtx.textAlign = 'right';
    netCtx.fillText('x₁', pIn.x - inGap, pIn.y);
    netCtx.fillText('x₂', pIn2.x - inGap, pIn2.y);
    const pOut = nodePos(L - 1, 0);
    netCtx.textAlign = 'left';
    netCtx.fillStyle = '#B43D16';
    netCtx.fillText(t('train.canvasProb'), pOut.x + inGap, pOut.y);
    netCtx.restore();
  }

  /* ---------- HUD & 文案 ---------- */
  function insightTextForIdle() {
    return t('train.insightIdle');
  }

  function updateButtons() {
    if (state.running) {
      trainLabel.textContent = t('train.pause');
      trainIcon.innerHTML = icons.pause;
      trainBtn.classList.add('is-running');
    } else if (state.done) {
      trainLabel.textContent = t('train.retrain');
      trainIcon.innerHTML = icons.replay;
      trainBtn.classList.remove('is-running');
    } else if (state.epoch > 0) {
      trainLabel.textContent = t('train.resume');
      trainIcon.innerHTML = icons.play;
      trainBtn.classList.remove('is-running');
    } else {
      trainLabel.textContent = t('train.start');
      trainIcon.innerHTML = icons.play;
      trainBtn.classList.remove('is-running');
    }
    stepBtn.disabled = state.running || state.done;
  }

  function updateHUD() {
    epochEl.textContent = String(state.epoch);
    lossEl.textContent = state.loss.toFixed(3);
    accEl.textContent = (state.acc * 100).toFixed(1);
    progressBar.style.width = Math.min(100, (state.epoch / MAX_EPOCHS) * 100) + '%';
    updateButtons();
  }

  function setInsight(key, vars) {
    insightKey = key;
    insightVars = vars || null;
    insightText.textContent = t(key, insightVars);
  }

  function refreshAll() {
    drawDecisionBoundary();
    drawLossChart();
    drawNetwork();
    updateHUD();
  }

  /* ---------- 训练控制 ---------- */
  function resetAll({ newData = false } = {}) {
    cancelAnimationFrame(state.raf);
    state.running = false;
    state.done = false;
    state.epoch = 0;
    state.hover = -1;
    state.started = false;
    tooltip.hidden = true;
    hoverInfo.textContent = t('train.hoverHint');
    if (newData || !state.data.length) resetData();
    buildNet();
    const ev = state.net.evaluate(state.data);
    state.loss = ev.loss;
    state.acc = ev.acc;
    state.losses = [ev.loss];
    setInsight('train.insightIdle');
    refreshAll();
  }

  function trainOne() {
    const loss = state.net.trainStep(state.data, cfg.lr, 0.95);
    state.epoch += 1;
    const ev = state.net.evaluate(state.data);
    state.loss = loss;
    state.acc = ev.acc;
    state.losses.push(loss);
  }

  function finish() {
    state.running = false;
    state.done = true;
    cancelAnimationFrame(state.raf);
    updateHUD();
    const accPct = (state.acc * 100).toFixed(1);
    if (state.acc >= 0.98) {
      setInsight('train.insightDoneHigh', {
        epoch: state.epoch, loss: state.loss.toFixed(3), acc: accPct, params: state.net.paramCount(),
      });
    } else if (state.acc >= 0.85) {
      setInsight('train.insightDoneMid', {
        epoch: state.epoch, acc: accPct, loss: state.loss.toFixed(3),
      });
    } else {
      setInsight('train.insightDoneLow', { epoch: state.epoch, acc: accPct });
    }
  }

  function checkDone() {
    if (state.epoch >= MAX_EPOCHS) return true;
    return state.epoch >= 45 && state.acc >= 0.995 && state.loss < 0.08;
  }

  function loop() {
    if (!state.running) return;
    const t0 = performance.now();
    do {
      trainOne();
      if (checkDone()) break;
    } while (performance.now() - t0 < 11);

    state.started = true;
    drawDecisionBoundary();
    drawLossChart();
    drawNetwork();
    updateHUD();
    if (state.epoch % 3 === 0 || checkDone()) {
      setInsight('train.insightRunning', { epoch: state.epoch, params: state.net.paramCount() });
    }

    if (checkDone()) {
      finish();
    } else if (state.running) {
      state.raf = requestAnimationFrame(loop);
    }
  }

  function startTraining() {
    if (state.running) return;
    if (state.done) {
      resetAll({ newData: false });
    }
    state.running = true;
    state.started = true;
    updateButtons();
    cancelAnimationFrame(state.raf);
    state.raf = requestAnimationFrame(loop);
  }

  function pauseTraining() {
    if (!state.running) return;
    state.running = false;
    cancelAnimationFrame(state.raf);
    updateButtons();
    setInsight('train.insightPaused', { epoch: state.epoch });
  }

  trainBtn.addEventListener('click', () => {
    if (state.running) pauseTraining();
    else startTraining();
  });

  stepBtn.addEventListener('click', () => {
    if (state.running) pauseTraining();
    if (state.done) return;
    trainOne();
    state.started = true;
    refreshAll();
    if (checkDone()) {
      finish();
    } else {
      setInsight('train.insightStep', {
        epoch: state.epoch, loss: state.loss.toFixed(3), acc: (state.acc * 100).toFixed(1),
      });
    }
  });

  resetBtn.addEventListener('click', () => resetAll({ newData: false }));

  /* ---------- 控件 ---------- */
  function bindSeg(ctrl, key, parse, onChange) {
    ctrl.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      const value = parse(btn.dataset.value);
      if (cfg[key] === value) return;
      cfg[key] = value;
      $$('.seg-btn', ctrl).forEach((b) => b.classList.toggle('is-active', b === btn));
      onChange();
    });
  }

  bindSeg(datasetCtrl, 'dataset', (v) => v, () => resetAll({ newData: true }));
  bindSeg(layersCtrl, 'layers', (v) => parseInt(v, 10), () => resetAll({ newData: false }));
  bindSeg(widthCtrl, 'width', (v) => parseInt(v, 10), () => resetAll({ newData: false }));

  function syncLr() {
    const raw = parseFloat(lrInput.value);
    cfg.lr = Math.pow(10, raw);
    lrValue.textContent = cfg.lr >= 0.1 ? cfg.lr.toFixed(2) : cfg.lr.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    const pct = ((raw - parseFloat(lrInput.min)) / (parseFloat(lrInput.max) - parseFloat(lrInput.min))) * 100;
    lrInput.style.setProperty('--fill', pct.toFixed(1) + '%');
  }
  lrInput.addEventListener('input', syncLr);

  /* ---------- 悬停查看单个点 ---------- */
  function pointFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return null;
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const py = ((e.clientY - rect.top) / rect.height) * H;
    const x = (px / W) * 2 * BOUND - BOUND;
    const y = BOUND - (py / H) * 2 * BOUND;
    let best = -1;
    let bestD = 0.085;
    for (let i = 0; i < state.data.length; i++) {
      const p = state.data[i];
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  function updateHover(index) {
    if (index === state.hover) return;
    state.hover = index;
    if (index < 0) {
      tooltip.hidden = true;
      hoverInfo.textContent = t('train.hoverHint');
    } else {
      const p = state.data[index];
      const probA = state.net.predict([p.x, p.y]);
      const predA = probA >= 0.5;
      const conf = predA ? probA : 1 - probA;
      const trueLabel = t(p.label === 1 ? 'train.hoverClassA' : 'train.hoverClassB');
      const predLabel = t(predA ? 'train.hoverClassA' : 'train.hoverClassB');
      const ok = (predA ? 1 : 0) === p.label;
      tooltip.innerHTML = t('train.tooltipHtml', {
        trueLabel,
        predLabel,
        conf: (conf * 100).toFixed(1),
        wrong: ok ? '' : t('train.hoverWrong'),
      });
      tooltip.classList.toggle('is-below', toPxY(p.y) < 130);
      const leftPct = clamp((toPxX(p.x) / W) * 100, 23, 77);
      tooltip.style.left = leftPct + '%';
      tooltip.style.top = (toPxY(p.y) / H) * 100 + '%';
      tooltip.hidden = false;
      hoverInfo.textContent = t('train.hoverInfoHtml', {
        trueLabel, predLabel, conf: (conf * 100).toFixed(1),
      });
    }
    drawDecisionBoundary();
    drawNetwork();
  }

  canvas.addEventListener('pointermove', (e) => updateHover(pointFromEvent(e)));
  canvas.addEventListener('pointerdown', (e) => updateHover(pointFromEvent(e)));
  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') updateHover(-1);
  });
  canvas.addEventListener('pointercancel', () => updateHover(-1));

  // 窗口尺寸变化（如手机横竖屏切换）后，按新的显示宽度重绘网络图
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawNetwork, 150);
  });

  window.addEventListener('img-cls-lab:lang', () => {
    const idx = state.hover;
    state.hover = -1;
    if (idx >= 0) updateHover(idx);
    else hoverInfo.textContent = t('train.hoverHint');
    setInsight(insightKey, insightVars);
    if (state.net) paramChip.textContent = t('train.paramCount', { n: state.net.paramCount() });
    updateHUD();
    drawNetwork();
  });

  /* ---------- 初始化 ---------- */
  syncLr();
  resetAll({ newData: true });

  // 用户第一次滚动到训练场附近时，若还没开始，给出一点提示（不改状态）
  const card = $('#nnCard');
  if (card && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((en) => en.isIntersecting) && !state.started && !state.done) {
          trainBtn.animate(
            [
              { boxShadow: '0 0 0 0 rgba(255,91,46,.45)' },
              { boxShadow: '0 0 0 14px rgba(255,91,46,0)' },
            ],
            { duration: 1200, iterations: 2, easing: 'ease-out' }
          );
          io.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    io.observe(card);
  }
}
