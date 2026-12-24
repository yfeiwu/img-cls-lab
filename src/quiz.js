import { $, $$ } from './utils.js';

const QUESTIONS = [
  {
    tag: '演示回顾',
    q: '图像分类模型最终输出的是什么？',
    options: ['图片里每个物体的位置框', '一段对图片的详细描述', '每个候选类别的概率', '一张更清晰的图片'],
    answer: 2,
    explain:
      '分类回答的是“这张图是什么”。模型通常输出每个类别的概率，加起来等于 100%（或 1）。位置框属于目标检测，文字描述更接近图像描述任务。',
  },
  {
    tag: '核心概念',
    q: '与传统机器学习相比，深度学习在图像任务上最大的不同是什么？',
    options: ['不需要任何训练数据', '特征由网络自动逐层学习', '只能处理黑白图片', '不需要计算，靠人写规则'],
    answer: 1,
    explain:
      '传统方法常靠人设计 HOG、颜色直方图等特征；深度学习把特征提取和分类器放进同一个网络，用数据一起训练，特征由网络逐层自动学出来。',
  },
  {
    tag: '卷积实验室',
    q: '一个 3 × 3 的卷积核在图上滑动时，它一次“看”多大范围？',
    options: ['整张图', '只有一个像素', '3 × 3 的局部区域', '1000 个类别'],
    answer: 2,
    explain:
      '卷积核每次只和一个 3 × 3 的小邻域做乘加。局部连接 + 权值共享让它能高效地扫描全图，发现边缘、纹理等局部模式，再靠多层堆叠拼出更大的结构。',
  },
  {
    tag: '演示回顾',
    q: '模型对一张图给出“猫 96%”，这说明什么？',
    options: [
      '一定是猫，不可能错',
      '模型在 1000 个类别中最倾向于猫，但仍可能出错',
      '图里有 96 只猫',
      '模型已经超过了人类识别能力',
    ],
    answer: 1,
    explain:
      '置信度是模型对自己的把握，不是正确率保证。训练数据里没见过的场景、严重模糊的图片，或者不在 1000 类里的物体，都可能让模型“很自信地答错”。',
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
      resultTitle.textContent = '满分！你已经抓住了图像分类的核心直觉';
      resultText.textContent = '你能分清「领域、方法、任务」和模型输出的含义，也理解了卷积与置信度。现在再回去玩一遍演示和训练场，看到的东西会不一样。';
    } else if (correct === 3) {
      resultTitle.textContent = '很不错，只差一个小细节';
      resultText.textContent = '你已经理解了大框架。看看错题下面的解释，再回到对应小节看一眼，就补齐了。';
    } else {
      resultTitle.textContent = '别急，这正是初学者的正常起点';
      resultText.textContent = '图像分类涉及好几个容易混淆的概念。把上面的演示、卷积实验室和训练场再玩一遍，然后回来重测，你会有明显不同的感觉。';
    }
    resultEl.hidden = false;
  }

  function render() {
    grid.innerHTML = '';
    answers = new Array(QUESTIONS.length).fill(null);
    QUESTIONS.forEach((question, qi) => {
      const card = document.createElement('article');
      card.className = 'quiz-card';
      card.dataset.q = String(qi);
      card.innerHTML = `
        <div class="quiz-num">
          <span>QUESTION ${String(qi + 1).padStart(2, '0')}</span>
          <span class="quiz-tag">${question.tag}</span>
        </div>
        <h3 class="quiz-q">${question.q}</h3>
        <div class="quiz-options">
          ${question.options
            .map(
              (opt, oi) => `
            <button type="button" class="quiz-opt" data-opt="${oi}">
              <span class="opt-key">${KEYS[oi]}</span>
              <span class="opt-text">${opt}</span>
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
        explain.innerHTML = `<b>${isCorrect ? '答对了！' : '再想想：'}</b>${question.explain}`;
        card.appendChild(explain);

        updateScore();
        showResult();
      });

      grid.appendChild(card);
    });
    updateScore();
    resultEl.hidden = true;
  }

  resetBtn.addEventListener('click', render);
  againBtn.addEventListener('click', () => {
    render();
    grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  render();
}
