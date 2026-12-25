import { $, $$ } from './utils.js';
import { initI18n, t } from './i18n.js';
import { initClassifier } from './classifier.js';
import { initConvLab } from './conv.js';
import { initNNLab } from './nn.js';
import { initQuiz } from './quiz.js';

/* ---------- 1. 页面外壳：滚动显现、导航高亮、顶栏状态 ---------- */
function initChrome() {
  const header = $('#siteHeader');
  const revealEls = $$('.reveal');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const onScroll = () => {
    header.classList.toggle('is-scrolled', window.scrollY > 14);
  };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  if ('IntersectionObserver' in window && !reduceMotion) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -6% 0px' }
    );
    revealEls.forEach((el, index) => {
      if (el.closest('.hero')) el.style.transitionDelay = Math.min(index * 70, 420) + 'ms';
      io.observe(el);
    });
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  // 导航随滚动高亮当前小节
  const navLinks = $$('.nav-link');
  const sections = navLinks
    .map((link) => document.getElementById(link.dataset.nav))
    .filter(Boolean);
  if ('IntersectionObserver' in window && sections.length) {
    const spy = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          navLinks.forEach((link) => {
            link.classList.toggle('is-active', link.dataset.nav === entry.target.id);
          });
        });
      },
      { rootMargin: '-42% 0px -52% 0px', threshold: 0 }
    );
    sections.forEach((section) => spy.observe(section));
  }
}

/* ---------- 2. 传统机器学习 vs 深度学习 切换 ---------- */
function initCompare() {
  const switcher = $('#compareSwitch');
  if (!switcher) return;
  const buttons = $$('.seg-btn', switcher);
  const panes = $$('.compare-pane');
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.compare;
      buttons.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      panes.forEach((pane) => pane.classList.toggle('is-active', pane.dataset.pane === target));
    });
  });
}

/* ---------- 3. 启动各个互动模块 ---------- */
function boot() {
  initI18n();
  initChrome();
  initCompare();

  let classifierApi = null;
  try {
    classifierApi = initClassifier();
  } catch (err) {
    console.error(t('dyn.consoleErrPrefix'), 'classifier init failed:', err);
  }

  try {
    initConvLab();
  } catch (err) {
    console.error(t('dyn.consoleErrPrefix'), 'conv lab init failed:', err);
  }

  const convCycleBtn = $('#convCycleBtn');
  if (convCycleBtn && classifierApi) {
    convCycleBtn.addEventListener('click', () => classifierApi.cycleSample());
  }

  try {
    initNNLab();
  } catch (err) {
    console.error(t('dyn.consoleErrPrefix'), 'NN lab init failed:', err);
  }

  try {
    initQuiz();
  } catch (err) {
    console.error(t('dyn.consoleErrPrefix'), 'quiz init failed:', err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
