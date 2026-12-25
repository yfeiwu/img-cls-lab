import { $, $$, clamp, loadImage } from './utils.js';

const N = 420;

const FILTERS = {
  'edge-v': {
    tag: '边缘检测 · 垂直方向',
    kernel: [-1, 0, 1, -2, 0, 2, -1, 0, 1],
    divisor: 1,
    bias: 128,
    formula: '输出 = clamp( Σ 像素 × 权重 + 128 )',
    desc: '左右亮度差得越多，响应越强。它擅长找出竖直方向的轮廓，比如猫耳朵的边缘、桌角或门框。',
  },
  'edge-h': {
    tag: '边缘检测 · 水平方向',
    kernel: [-1, -2, -1, 0, 0, 0, 1, 2, 1],
    divisor: 1,
    bias: 128,
    formula: '输出 = clamp( Σ 像素 × 权重 + 128 )',
    desc: '上下亮度差得越多，响应越强。横线、地平线、屋顶边缘这类水平轮廓会在结果里亮起来。',
  },
  sharpen: {
    tag: '锐化 · 突出细节',
    kernel: [0, -1, 0, -1, 5, -1, 0, -1, 0],
    divisor: 1,
    bias: 0,
    formula: '输出 = clamp( Σ 像素 × 权重 )',
    desc: '中间像素拿 5 份，再减去上、下、左、右各 1 份。边缘两侧的反差被拉大，细节看起来更“脆”。',
  },
  blur: {
    tag: '模糊 · 加权平均',
    kernel: [1, 2, 1, 2, 4, 2, 1, 2, 1],
    divisor: 16,
    bias: 0,
    formula: '输出 = ( Σ 像素 × 权重 ) ÷ 16',
    desc: '周围 9 个像素按距离加权平均，越靠中心权重越大。细节被抹平，就像近视眼看东西。',
  },
  emboss: {
    tag: '浮雕 · 明暗塑形',
    kernel: [-2, -1, 0, -1, 1, 1, 0, 1, 2],
    divisor: 1,
    bias: 128,
    formula: '输出 = clamp( Σ 像素 × 权重 + 128 )',
    desc: '左上角减、右下角加，把亮度的变化变成类似浮雕的明暗效果，看起来像被一束斜光照亮。',
  },
};

const HINT = '把鼠标移到右边的结果图上（或轻点一下），看看某个输出像素是怎么算出来的。图像外圈按 0 处理。';

export function initConvLab() {
  const originalCanvas = $('#convOriginal');
  const outputCanvas = $('#convOutput');
  if (!originalCanvas || !outputCanvas) return;

  const originalCtx = originalCanvas.getContext('2d');
  const outputCtx = outputCanvas.getContext('2d');
  const kernelGrid = $('#kernelGrid');
  const kernelFormula = $('#kernelFormula');
  const filterTag = $('#filterTag');
  const filterDesc = $('#filterDesc');
  const filterTabs = $('#filterTabs');
  const readoutText = $('#convReadoutText');
  const winHighlight = $('#convWindow');
  const sourceName = $('#convSourceName');

  const gray = new Float32Array(N * N);
  const out = new Float32Array(N * N);
  let filterKey = 'edge-v';
  let hasImage = false;

  function drawGrayscaleToCanvases() {
    const imgData = originalCtx.createImageData(N, N);
    const outData = outputCtx.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const g = Math.round(gray[i]);
      const o = i * 4;
      imgData.data[o] = imgData.data[o + 1] = imgData.data[o + 2] = g;
      imgData.data[o + 3] = 255;
    }
    originalCtx.putImageData(imgData, 0, 0);
    originalCanvas.dataset.ready = '1';
    void outData;
  }

  function loadSource(canvas) {
    if (!canvas) return;
    const tmp = document.createElement('canvas');
    tmp.width = N;
    tmp.height = N;
    const tctx = tmp.getContext('2d', { willReadFrequently: true });
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(canvas, 0, 0, N, N);
    const data = tctx.getImageData(0, 0, N, N).data;
    for (let i = 0; i < N * N; i++) {
      const o = i * 4;
      gray[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    }
    hasImage = true;
    drawGrayscaleToCanvases();
    convolve();
    hideInspect();
  }

  function convolve() {
    if (!hasImage) return;
    const f = FILTERS[filterKey];
    const { kernel, divisor, bias } = f;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        let sum = 0;
        for (let ky = -1; ky <= 1; ky++) {
          const yy = y + ky;
          if (yy < 0 || yy >= N) continue;
          const rowBase = yy * N;
          for (let kx = -1; kx <= 1; kx++) {
            const xx = x + kx;
            if (xx < 0 || xx >= N) continue;
            sum += gray[rowBase + xx] * kernel[(ky + 1) * 3 + (kx + 1)];
          }
        }
        let v = sum / divisor + bias;
        if (v < 0) v = 0;
        else if (255 < v) v = 255;
        out[y * N + x] = v;
      }
    }
    const imgData = outputCtx.createImageData(N, N);
    for (let i = 0; i < N * N; i++) {
      const v = Math.round(out[i]);
      const o = i * 4;
      imgData.data[o] = imgData.data[o + 1] = imgData.data[o + 2] = v;
      imgData.data[o + 3] = 255;
    }
    outputCtx.putImageData(imgData, 0, 0);
  }

  function renderKernel() {
    const f = FILTERS[filterKey];
    kernelGrid.innerHTML = f.kernel
      .map((v) => {
        const cls = v > 0 ? 'pos' : v < 0 ? 'neg' : 'zero';
        return `<div class="kernel-cell ${cls}">${v}</div>`;
      })
      .join('');
    kernelFormula.textContent = f.formula;
    filterTag.textContent = f.tag;
    filterDesc.textContent = f.desc;
    $$('.filter-btn', filterTabs).forEach((btn) => {
      const active = btn.dataset.filter === filterKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function setFilter(key) {
    if (!FILTERS[key] || key === filterKey) return;
    filterKey = key;
    renderKernel();
    convolve();
    hideInspect();
  }

  function hideInspect() {
    winHighlight.style.opacity = '0';
    readoutText.textContent = HINT;
  }

  function inspectAt(clientX, clientY) {
    if (!hasImage) return;
    const rect = outputCanvas.getBoundingClientRect();
    if (rect.width === 0) return;
    const px = clamp(Math.floor(((clientX - rect.left) / rect.width) * N), 0, N - 1);
    const py = clamp(Math.floor(((clientY - rect.top) / rect.height) * N), 0, N - 1);

    // 在原图上用高亮框标出 3×3 窗口
    winHighlight.style.left = ((px - 1) / N) * 100 + '%';
    winHighlight.style.top = ((py - 1) / N) * 100 + '%';
    winHighlight.style.opacity = '1';

    const f = FILTERS[filterKey];
    const terms = [];
    let sum = 0;
    for (let ky = -1; ky <= 1; ky++) {
      for (let kx = -1; kx <= 1; kx++) {
        const yy = py + ky;
        const xx = px + kx;
        const val = yy < 0 || yy >= N || xx < 0 || xx >= N ? 0 : gray[yy * N + xx];
        const roundedVal = Math.round(val);
        const w = f.kernel[(ky + 1) * 3 + (kx + 1)];
        sum += val * w;
        terms.push(`(${w})×${roundedVal}`);
      }
    }
    const scaled = sum / f.divisor;
    const withBias = scaled + f.bias;
    const finalValue = Math.round(clamp(withBias, 0, 255));
    const divText = f.divisor !== 1 ? ` ÷ ${f.divisor}` : '';
    const biasText = f.bias ? ` + ${f.bias}` : '';
    const rawText = Number.isInteger(withBias) ? String(withBias) : withBias.toFixed(1);

    readoutText.innerHTML = `<b>窗口中心 (${px + 1}, ${py + 1})</b>：<code>${terms.join(' + ')}</code>${divText}${biasText} = <b>${rawText}</b>，截断到 0–255 后是 <b>${finalValue}</b> —— 这就是右图同一位置的像素值。`;
  }

  filterTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.filter-btn');
    if (btn) setFilter(btn.dataset.filter);
  });

  outputCanvas.addEventListener('pointermove', (e) => inspectAt(e.clientX, e.clientY));
  outputCanvas.addEventListener('pointerdown', (e) => inspectAt(e.clientX, e.clientY));
  outputCanvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') hideInspect();
  });
  outputCanvas.addEventListener('pointercancel', hideInspect);

  window.addEventListener('img-cls-lab:image', (e) => {
    const detail = e.detail || {};
    if (detail.canvas) {
      if (detail.name) sourceName.textContent = detail.name;
      loadSource(detail.canvas);
    }
  });

  renderKernel();
  hideInspect();

  // 在演示区图片同步过来之前，先用示例猫图占位
  loadImage('samples/cat.jpg')
    .then((img) => {
      if (hasImage) return;
      const c = document.createElement('canvas');
      c.width = N;
      c.height = N;
      c.getContext('2d').drawImage(img, 0, 0, N, N);
      loadSource(c);
    })
    .catch(() => {});
}
