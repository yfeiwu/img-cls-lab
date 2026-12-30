/* --------------------------------------------------------------------------
 * labs.js · AI 视觉三站（分类 / 检测 / 分割）跨站跳转与「同图接力」
 *
 * 三个实验室是三个独立仓库、独立部署的站点，同在一个域名下：
 *   01 分类  识相实验室  https://yfeiwu.github.io/img-cls-lab/
 *   02 检测  识物实验室  https://yfeiwu.github.io/obj-det-lab/
 *   03 分割  像素实验室  https://yfeiwu.github.io/seg-lab/
 *
 * 联动方式：
 *   1) 顶部「AI 视觉三站」条：任意页面一键跳到另外两站；
 *   2) 结果区「同一张图，换个实验室接着看」：
 *      · 示例图 / 来自网址的图片 → ?img=<绝对地址>，目标页 fetch 后加载；
 *      · 本地上传的图片 → 压缩成 JPEG data URL，写入 localStorage（同一浏览器、
 *        同一域名下三站共享），目标页读取后立即删除。全程不经过服务器，
 *        与「图片只在浏览器里处理」的承诺一致。
 *   3) 语言随链接传递：?lang=en 时目标页直接用英文打开。
 *
 * 每个仓库各存一份，只有 SELF 常量不同。
 * -------------------------------------------------------------------------- */
import { $, $$, toast, loadImage } from './utils.js';
import { t, getLang } from './i18n.js';

const SELF = 'cls';

export const LABS = [
  { id: 'cls', base: 'https://yfeiwu.github.io/img-cls-lab/' },
  { id: 'det', base: 'https://yfeiwu.github.io/obj-det-lab/' },
  { id: 'seg', base: 'https://yfeiwu.github.io/seg-lab/' },
];

const HANDOFF_KEY = 'vision-labs:handoff';
const HANDOFF_TTL = 5 * 60 * 1000;
const MAX_DATA_URL_CHARS = 3.8 * 1024 * 1024;

let hooks = { getShare: () => null, getDefault: null };
let currentFrom = null; // 跨站带入的来源实验室 id

function validFrom(id) {
  return id && id !== SELF && LABS.some((l) => l.id === id) ? id : null;
}

function isImageDataUrl(v) {
  return typeof v === 'string' && /^data:image\/[a-z0-9.+-]+(;[^,]*)?,/i.test(v);
}

/** 实验室名称（随当前语言） */
export function labLabel(id) {
  const lab = LABS.find((l) => l.id === id);
  return lab ? t(`labs.${lab.id}Name`) : '';
}

/**
 * 读取并消费「跨站带入」的图片：优先 ?img=，其次 localStorage 里的上传图交接。
 * 返回 { kind: 'url' | 'data', url, from } 或 null。
 */
export function takeArrival() {
  const params = new URLSearchParams(location.search);
  const fromParam = validFrom(params.get('from'));

  // 1) 网址里带来的图片地址
  const img = params.get('img');
  if (img) {
    try {
      const u = new URL(img, location.href);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return { kind: 'url', url: u.href, from: fromParam };
      }
    } catch {
      /* 非法地址，忽略 */
    }
  }

  // 2) 本地上传图：从 localStorage 交接记录里取
  try {
    const raw = localStorage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    const item = JSON.parse(raw);
    const fresh = item && typeof item.ts === 'number' && Date.now() - item.ts < HANDOFF_TTL;
    if (!fresh) {
      localStorage.removeItem(HANDOFF_KEY);
      return null;
    }
    if (item.to === SELF && isImageDataUrl(item.dataUrl)) {
      localStorage.removeItem(HANDOFF_KEY);
      return { kind: 'data', url: item.dataUrl, from: validFrom(item.from) || fromParam };
    }
  } catch {
    /* 损坏的记录或禁用存储，忽略 */
  }
  return null;
}

/** 把交接负载加载成 HTMLImageElement（远程地址先 fetch 成 blob，避免画布被跨域污染） */
export async function fetchArrivalImage(arrival) {
  if (arrival.kind === 'data') return loadImage(arrival.url);
  const res = await fetch(arrival.url, { mode: 'cors', credentials: 'omit', cache: 'force-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  if (!/^image\//.test(blob.type || '')) throw new Error('Not an image');
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await loadImage(objectUrl);
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
  }
}

/** 把当前图片压成适合放进 localStorage 的 JPEG data URL（长边 ≤ 1280） */
export function makeShareDataUrl(source, width, height, maxSide = 1280) {
  try {
    const w = width || source.naturalWidth || source.width;
    const h = height || source.naturalHeight || source.height;
    if (!w || !h) return null;
    const k = Math.min(1, maxSide / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * k));
    const ch = Math.max(1, Math.round(h * k));
    const cv = document.createElement('canvas');
    cv.width = cw;
    cv.height = ch;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(source, 0, 0, cw, ch);
    const url = cv.toDataURL('image/jpeg', 0.82);
    if (!isImageDataUrl(url) || url.length > MAX_DATA_URL_CHARS) return null;
    return url;
  } catch (err) {
    console.warn('[labs] share image encode failed:', err);
    return null;
  }
}

/** 去掉地址栏里的接力参数（「换回默认示例」时调用） */
export function clearArrivalUrl() {
  try {
    const u = new URL(location.href);
    ['img', 'from', 'lang'].forEach((k) => u.searchParams.delete(k));
    history.replaceState(null, '', u.pathname + (u.search || '') + (u.hash || ''));
  } catch {
    /* ignore */
  }
}

/**
 * 初始化跨站联动。
 * @param {object} options
 * @param {() => ({kind:'url', url:string}|{kind:'data', dataUrl:string}|null)} options.getShare
 *        当前图片的分享形态；图片未就绪时返回 null
 * @param {() => void} options.getDefault   「换回默认示例」时调用
 */
export function initLabs(options = {}) {
  hooks = { ...hooks, ...options };

  // 顶部系列条：兜底标出当前站（index.html 里已静态写好）
  $$('.lab-series-link').forEach((a) => {
    const cur = a.dataset.lab === SELF;
    a.classList.toggle('is-current', cur);
    if (cur) a.setAttribute('aria-current', 'page');
  });

  // 点击「同图接力」链接：上传图先把 data URL 写进 localStorage，再照常跳转
  document.addEventListener('click', (e) => {
    const link = e.target.closest ? e.target.closest('a[data-lab-link]') : null;
    if (!link) return;
    const target = link.dataset.labLink;
    if (!target || target === SELF) return;
    if (link.dataset.handoff !== '1') return;
    const cur = hooks.getShare && hooks.getShare();
    if (!cur || cur.kind !== 'data' || !cur.dataUrl) return;
    try {
      localStorage.setItem(
        HANDOFF_KEY,
        JSON.stringify({ to: target, from: SELF, dataUrl: cur.dataUrl, ts: Date.now() })
      );
    } catch (err) {
      e.preventDefault();
      console.warn('[labs] handoff failed:', err);
      toast(t('labs.handoffFail'));
    }
  });

  // 到达横幅：「换回默认示例」
  const resetBtn = $('#labArriveReset');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      hideArrival();
      clearArrivalUrl();
      if (typeof hooks.getDefault === 'function') hooks.getDefault();
    });
  }

  refresh();

  return {
    refresh,
    arriveFrom(from) {
      currentFrom = validFrom(from);
      if (!currentFrom) return;
      const box = $('#labArrive');
      const fromEl = $('#labArriveFrom');
      if (fromEl) fromEl.textContent = labLabel(currentFrom);
      if (box) box.hidden = false;
    },
    hideArrival,
  };
}

function hideArrival() {
  currentFrom = null;
  const box = $('#labArrive');
  if (box) box.hidden = true;
}

/** 按当前图片与语言，刷新结果区里两条「接力」链接 */
function refresh() {
  const cur = (hooks.getShare && hooks.getShare()) || null;
  const nextBox = $('#labNext');
  if (nextBox) nextBox.hidden = !cur;

  // 顶部系列条：普通跳转也带上当前语言
  $$('.lab-series-link').forEach((a) => {
    const lab = LABS.find((l) => l.id === a.dataset.lab);
    if (!lab || lab.id === SELF) return;
    const u = new URL(lab.base);
    if (getLang() === 'en') u.searchParams.set('lang', 'en');
    a.href = u.href;
  });

  $$('a[data-lab-link]').forEach((a) => {
    const target = a.dataset.labLink;
    if (!target || target === SELF) return;
    const lab = LABS.find((l) => l.id === target);
    if (!lab) return;
    const u = new URL(lab.base);
    if (getLang() === 'en') u.searchParams.set('lang', 'en');
    u.hash = 'demo';
    if (cur && cur.kind === 'url' && cur.url) {
      u.searchParams.set('img', cur.url);
      u.searchParams.set('from', SELF);
    } else if (cur && cur.kind === 'data' && cur.dataUrl) {
      u.searchParams.set('from', SELF);
    }
    a.href = u.href;
    a.dataset.handoff = cur && cur.kind === 'data' && cur.dataUrl ? '1' : '0';
  });

  const fromEl = $('#labArriveFrom');
  if (fromEl && currentFrom) fromEl.textContent = labLabel(currentFrom);
}
