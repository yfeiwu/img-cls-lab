import { $, $$ } from './utils.js';
import { t } from './i18n.js';

const QUESTIONS = [
  {
    tagKey: 'quiz.q1Tag',
    qKey: 'quiz.q1',
    optKeys: ['quiz.q1o1', 'quiz.q1o2', 'quiz.q1o3', 'quiz.q1o4'],
    answer: 2,
    explainKey: 'quiz.q1Explain',
  },
  {
    tagKey: 'quiz.q2Tag',
    qKey: 'quiz.q2',
    optKeys: ['quiz.q2o1', 'quiz.q2o2', 'quiz.q2o3', 'quiz.q2o4'],
    answer: 1,
    explainKey: 'quiz.q2Explain',
  },
  {
    tagKey: 'quiz.q3Tag',
    qKey: 'quiz.q3',
    optKeys: ['quiz.q3o1', 'quiz.q3o2', 'quiz.q3o3', 'quiz.q3o4'],
    answer: 2,
    explainKey: 'quiz.q3Explain',
  },
  {
    tagKey: 'quiz.q4Tag',
    qKey: 'quiz.q4',
    optKeys: ['quiz.q4o1', 'quiz.q4o2', 'quiz.q4o3', 'quiz.q4o4'],
    answer: 1,
    explainKey: 'quiz.q4Explain',
  },
];

const KEYS = ['A', 'B', 'C', 'D'];

export function initQuiz() {
  const grid = $('#quizGrid');
  if (!grid) return;
  const answeredEl = $('#quizAnswered');
  const correctEl = $('#quizCorrect');
  const resultEl = $('#quizResult');
  const resultScore = $('#quizResultScore');
  const resultTitle = $('#quizResultTitle');
  const resultText = $('#quizResultText');
  const resetBtn = $('#quizReset');
  const againBtn = $('#quizAgainBtn');

  let answers = new Array(QUESTIONS.length).fill(null);

  function updateScore() {
    const answered = answers.filter((a) => a !== null).length;
    const correct = answers.filter((a, i) => a === QUESTIONS[i].answer).length;
    answeredEl.textContent = String(answered);
    correctEl.textContent = String(correct);
    return { answered, correct };
  }

  function showResult() {
    const { answered, correct } = updateScore();
    if (answered < QUESTIONS.length) {
      resultEl.hidden = true;
      return;
    }
    resultScore.textContent = String(correct);
    if (correct === 4) {
      resultTitle.textContent = t('quiz.perfectTitle');
      resultText.textContent = t('quiz.perfectText');
    } else if (correct === 3) {
      resultTitle.textContent = t('quiz.goodTitle');
      resultText.textContent = t('quiz.goodText');
    } else {
      resultTitle.textContent = t('quiz.startTitle');
      resultText.textContent = t('quiz.startText');
    }
    resultEl.hidden = false;
  }

  function revealAnswer(card, question, chosen) {
    const isCorrect = chosen === question.answer;
    $$('.quiz-opt', card).forEach((b, oi) => {
      b.disabled = true;
      const mark = $('.opt-mark', b);
      if (oi === question.answer) {
        b.classList.add('is-correct');
        mark.textContent = '✓';
      } else if (oi === chosen) {
        b.classList.add('is-wrong');
        mark.textContent = '✕';
      } else {
        b.classList.add('is-dim');
      }
    });
    card.classList.add(isCorrect ? 'is-correct' : 'is-wrong');
    const explain = document.createElement('div');
    explain.className = 'quiz-explain';
    explain.innerHTML = `<b>${t(isCorrect ? 'quiz.correctPrefix' : 'quiz.wrongPrefix')}</b>${t(question.explainKey)}`;
    card.appendChild(explain);
  }

  function render({ reset = false } = {}) {
    if (reset) answers = new Array(QUESTIONS.length).fill(null);
    grid.innerHTML = '';
    QUESTIONS.forEach((question, qi) => {
      const card = document.createElement('article');
      card.className = 'quiz-card';
      card.dataset.q = String(qi);
      card.innerHTML = `
        <div class="quiz-num">
          <span>QUESTION ${String(qi + 1).padStart(2, '0')}</span>
          <span class="quiz-tag">${t(question.tagKey)}</span>
        </div>
        <h3 class="quiz-q">${t(question.qKey)}</h3>
        <div class="quiz-options">
          ${question.optKeys
            .map(
              (optKey, oi) => `
            <button type="button" class="quiz-opt" data-opt="${oi}">
              <span class="opt-key">${KEYS[oi]}</span>
              <span class="opt-text">${t(optKey)}</span>
              <span class="opt-mark" aria-hidden="true"></span>
            </button>`
            )
            .join('')}
        </div>
      `;

      card.addEventListener('click', (e) => {
        const btn = e.target.closest('.quiz-opt');
        if (!btn || card.dataset.answered === '1') return;
        const chosen = parseInt(btn.dataset.opt, 10);
        card.dataset.answered = '1';
        answers[qi] = chosen;
        revealAnswer(card, question, chosen);
        updateScore();
        showResult();
      });

      if (answers[qi] !== null) {
        card.dataset.answered = '1';
        revealAnswer(card, question, answers[qi]);
      }
      grid.appendChild(card);
    });
    updateScore();
    showResult();
  }

  resetBtn.addEventListener('click', () => render({ reset: true }));
  againBtn.addEventListener('click', () => {
    render({ reset: true });
    grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  window.addEventListener('img-cls-lab:lang', () => render());

  render();
}
