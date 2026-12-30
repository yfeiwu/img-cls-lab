# img-cls-lab · 图像分类互动课

[中文](#中文) · [English](#english)

一个写给初学者的单页互动教学网站：既用真实模型演示图像分类，也把 **计算机视觉、机器学习、深度学习、图像分类** 这四个容易混淆的概念和它们背后的原理讲清楚。支持**中英双语**切换，语言选择保存在本地浏览器。

所有推理都在浏览器本地完成（TensorFlow.js + MobileNetV2），图片不会上传到任何服务器。

## 中文

### 快速开始

```bash
npm install
npm run dev        # 本地开发，默认 http://127.0.0.1:5173
npm run build      # 构建到 dist/（含离线模型、字体、示例图）
npm run preview    # 预览构建产物 http://127.0.0.1:4173
```

> 构建脚本采用 `vite build && node scripts/copy-public.mjs`，因为 `vite.config.js` 中设置了 `publicDir: false`，静态资源在构建后由跨平台 Node 脚本复制进 `dist/`，不依赖 POSIX `cp`；开发模式下由 `vite.config.js` 内置的 `servePublicInDev` 中间件提供 `public/` 下的模型、字体与示例图访问。站点内所有资源（模型、字体、示例图、脚本）都使用相对路径，`base` 为 `'./'`，因此 `dist/` 既可以放在域名根目录，也可以直接放在任意子路径下。

### 在线演示（GitHub Pages）

仓库已配置 `.github/workflows/deploy.yml`：推送到 `main` 分支后，GitHub Actions 会自动执行 `npm ci && npm run build`，并把 `dist/` 发布到 GitHub Pages。

- 首次使用前，在仓库 **Settings → Pages → Build and deployment** 中把 **Source** 设为 **GitHub Actions**（如果通过 API 或工作流已开启则可跳过）。
- 发布完成后，演示地址为：`https://yfeiwu.github.io/img-cls-lab/`
- 也可以在 Actions 页面手动触发 `workflow_dispatch` 重新部署。

本地验证子路径部署效果的方法：把 `dist/` 复制到某个目录下的 `img-cls-lab/` 子文件夹，用任意静态服务器托管该父目录，然后访问 `http://127.0.0.1:8000/img-cls-lab/`。

### 页面上有什么

| 小节 | 内容 |
| --- | --- |
| 语言切换 | 顶栏「中 / EN」按钮，整站静态文案与交互反馈即时切换，并记忆到 `localStorage` |
| 首屏 | 标题、主行动按钮、相机取景框式的预测浮卡（埃及猫 50%）与四项关键数字（1000 类、3.5M 参数、150,528 个输入数值、0 张图上传） |
| 01 识别演示 | 上传照片或点选 8 张离线示例 → 真实 MobileNetV2 推理，展示 Top-1 置信度、Top-5 概率、其余 995 类合计，以及 224×224 输入预览和像素网格；**“模型的视力测试”** 可切换 原图 / 马赛克 32×32 / 黑白 / 模糊，重跑推理并对比变化；下方把一次前向传播拆成“读像素 → 提特征 → 打分数 → 变概率”四步 |
| 真实特征图 | 直接从模型内部取出浅层（112×112×32）、中层（28×28×32）、深层（7×7×1280）三个阶段的真实激活，每个阶段按方差挑 4 个通道渲染成热力图 |
| 02 核心概念 | 维恩图 + 常见任务 + “AI 是一个学生”类比 + 四张定义卡；可切换「传统机器学习 vs 深度学习」对照特征工程与自动特征学习两条路线 |
| 03 卷积实验室 | 5 种 3×3 卷积核（垂直边缘、水平边缘、锐化、模糊、浮雕）实时卷积；鼠标悬停或轻点结果图的任一像素，显示完整的乘加算式，并高亮对应的 3×3 输入窗口 |
| 04 神经网络训练场 | 纯 JavaScript 实现的小型 MLP（tanh + sigmoid + 二元交叉熵 + 全批量动量梯度下降）：三种二维数据集（双月、同心圆、异或）、隐藏层数/每层神经元/学习率可调，实时绘制决策边界、loss 曲线与带权重的网络结构；悬停数据点可看信号如何流过网络 |
| 05 小测 | 4 道选择题，作答即给出解释，统计得分并给出分档反馈 |
| 术语表 | 8 条初学者常见术语的可折叠解释 |

### 跨站联动 · AI 视觉三站

本页与另外两个实验室同属「AI 视觉三站」，页面最上方的深色系列条可随时互相跳转：

| 站点 | 实验室 | 回答的问题 |
| --- | --- | --- |
| [img-cls-lab](https://yfeiwu.github.io/img-cls-lab/) | 识相实验室（分类） | 它是什么 |
| [obj-det-lab](https://yfeiwu.github.io/obj-det-lab/) | 识物实验室（检测） | 它在哪里 |
| [seg-lab](https://yfeiwu.github.io/seg-lab/) | 像素实验室（分割） | 精确到像素 |

结果区底部的「同一张图，换个实验室接着看」会把当前图片一起带到目标站，并用那一站的模型重新处理：

- 示例图或已经存在于网址里的图片：通过 `?img=<绝对地址>&from=<来源站>` 传递，目标页 `fetch` 成 blob 后加载；
- 本地上传的图片：压缩为长边 ≤ 1280 的 JPEG data URL，写入 `localStorage`（键 `vision-labs:handoff`，同一浏览器、同一域名下三站共享），目标页读取后立即删除——全程不经过服务器；
- 当前语言用 `?lang=en` 随链接传递；到达后演示区上方会出现“这张图片来自 ×× 实验室”的横幅，可一键换回默认示例。

实现集中在各仓库的 `src/labs.js`（系列条高亮、接力链接拼装、上传图交接、到达横幅），`index.html` 只增加顶部系列条、到达横幅与结果区的两个接力链接。

### 目录结构

```
index.html                    单页结构（含内联 SVG 图示与 data-i18n 标注）
.github/workflows/deploy.yml  GitHub Pages 自动构建与部署
src/
  i18n.js                     中英双语词典与运行时（localStorage 记忆、语言切换事件）
  main.js                     页面装饰、对比切换与各模块启动
  labs.js                     跨站联动（系列条高亮、同图接力链接、上传图 localStorage 交接、到达横幅）
  classifier.js               模型加载、推理、特征图提取、结果渲染、示例切换、上传
  conv.js                     卷积实验室
  nn.js                       神经网络训练场（数据生成、MLP、训练循环、绘制）
  quiz.js                     小测
  utils.js                    通用工具（softmax、百分比格式化、toast 等）
  data/imagenet-zh.js         1000 个 ImageNet 类别的中文名
  data/imagenet-en.js         1000 个类别的英文名（由模型包内类别表生成）
  style.css                   全套样式（含响应式断点 1180 / 1040 / 980 / 860 / 760 / 560 与英文排版适配）
public/
  model/                      MobileNetV2 的 model.json 与 4 个权重分片（离线加载）
  samples/                    8 张示例照片（已裁切压缩）
  fonts/                      得意黑、思源黑体可变字体、Space Grotesk、Instrument Serif（全部本地化）
    fonts.css                 得意黑 / Space Grotesk / Instrument Serif 的 @font-face（相对路径）
    noto-sans-sc/             思源黑体可变字体及其样式表
  favicon.svg
scripts/
  copy-public.mjs             跨平台静态资源复制脚本（构建时调用）
  qa-*.mjs                    Playwright 实测脚本（桌面流程、移动端布局与触摸、性能计时）
```

字体说明：`@fontsource/*` 仅用于获取 woff2 文件，运行时全部从 `public/fonts/` 离线加载，所以没有保留为 npm 依赖。

### 模型与实现说明

- 分类模型：MobileNetV2 1.0 / 224 / ImageNet-1K（`@tensorflow/tfjs` 的 `loadGraphModel` 加载）。
- 输入：`224 × 224 × 3`，像素先做 `toFloat().div(127.5).sub(1)` 归一化到 `[-1, 1]`。
- 输出：1001 维（第 0 位是背景类），舍去后用 `softmax` 得到 1000 类概率。
- 后端：优先 WebGL，失败自动降级到 CPU，并会在单次推理出错时切到 CPU 重试。
- 特征图：用 `model.execute(input, nodeNames)` 提取三个中间节点，浅层 112×112×32、中层 28×28×32、深层 7×7×1280；若当前环境无法提取，则隐藏该模块而不影响主流程。
- 双语机制：`src/i18n.js` 维护 `zh` / `en` 两套完整文案；`index.html` 通过 `data-i18n`、`data-i18n-html`、`data-i18n-attr` 标注静态节点；各互动模块监听 `img-cls-lab:lang` 事件即时重渲染动态文案，无需重新加载模型。识别结果按语言切换主/副类别名，保留中英对照。

### 素材与致谢

- 模型权重：TensorFlow.js 官方发布的 MobileNetV2 SavedModel。
- 示例照片：Unsplash（仅作教学演示）。
- 字体：得意黑 Smiley Sans（SIL OFL）、Noto Sans SC Variable、Space Grotesk、Instrument Serif（SIL OFL）。

### 说明

- 演示的目的是帮助理解原理，不追求“识别得最准”：示例图出现识别偏差时（例如把披萨认成别的类别），页面也会如实展示，这本身也是关于模型局限性的教材。
- 首次打开需要读取约 14 MB 的本地模型文件；没有 GPU 加速的环境（或 headless 测试）首屏可能等待十余秒，之后每次切换图片的推理约 1 秒内完成。

---

## English

A single-page interactive teaching site for beginners: it demonstrates real image classification in the browser and untangles four often-confused concepts — **computer vision, machine learning, deep learning, and image classification**. The entire site supports **Chinese / English** switching, remembered locally in the browser.

All inference runs locally in your browser (TensorFlow.js + MobileNetV2); images are never uploaded to any server.

### Quick start

```bash
npm install
npm run dev        # local dev server at http://127.0.0.1:5173
npm run build      # build to dist/ (offline model, fonts, sample images)
npm run preview    # preview the build at http://127.0.0.1:4173
```

> The build script is `vite build && node scripts/copy-public.mjs`. Because `vite.config.js` sets `publicDir: false`, static assets are copied into `dist/` by a cross-platform Node script rather than POSIX `cp`; in development, the built-in `servePublicInDev` middleware in `vite.config.js` serves `public/` assets (model, fonts, samples). All resources (model, fonts, samples, scripts) use relative paths with `base: './'`, so `dist/` works both at a domain root and under any subpath.

### Live demo (GitHub Pages)

`.github/workflows/deploy.yml` builds and publishes `dist/` on every push to `main` via `npm ci && npm run build`.

- Demo URL: `https://yfeiwu.github.io/img-cls-lab/`
- If needed, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**.
- You can also trigger `workflow_dispatch` manually in the Actions tab.

To test subpath deployment locally, copy `dist/` into an `img-cls-lab/` subfolder, serve the parent directory with any static server, and open `http://127.0.0.1:8000/img-cls-lab/`.

### What is on the page

| Section | Content |
| --- | --- |
| Language switch | 「中 / EN」 in the header toggles all UI copy and interaction feedback instantly, persisted in `localStorage` |
| Hero | Title, primary CTA, viewfinder-style prediction card (Egyptian cat 50%), and four key numbers (1,000 classes, 3.5M parameters, 150,528 input values, 0 images uploaded) |
| 01 Live Demo | Upload a photo or pick one of 8 offline samples → real MobileNetV2 inference with Top-1 confidence, Top-5 probabilities, the remaining 995 classes combined, a 224×224 input preview and pixel grid; **Model Vision Test** switches between original / 32×32 mosaic / grayscale / blur and reruns inference; a four-step breakdown of one forward pass |
| Feature Maps | Real intermediate activations from shallow (112×112×32), middle (28×28×32) and deep (7×7×1280) layers, rendering the top-4 channels per stage by variance as heatmaps |
| 02 Concepts | Venn diagram + common tasks + “AI as a student” analogy + four definition cards; a switchable comparison of classic ML vs deep learning |
| 03 Convolution Lab | Five 3×3 kernels (vertical/horizontal edges, sharpen, blur, emboss) applied in real time; hover or tap any output pixel to see the full multiply-add expression and the highlighted 3×3 input window |
| 04 Playground | A small MLP written in pure JavaScript (tanh + sigmoid + binary cross-entropy + full-batch momentum gradient descent): three 2D datasets (two moons, concentric circles, XOR), adjustable hidden layers / width / learning rate, live decision boundary, loss curve and weighted network graph; hover a point to watch signals propagate |
| 05 Quiz | Four multiple-choice questions with instant explanations, score tracking and tiered feedback |
| Glossary | Eight collapsible plain-language explanations of beginner terms |

### Cross-lab bridge · AI Vision Labs

This page is part of a three-lab computer-vision series; the dark strip at the very top links to the other two at any time:

| Site | Lab | Question |
| --- | --- | --- |
| [img-cls-lab](https://yfeiwu.github.io/img-cls-lab/) | Image classification | What is it? |
| [obj-det-lab](https://yfeiwu.github.io/obj-det-lab/) | Object detection | Where is it? |
| [seg-lab](https://yfeiwu.github.io/seg-lab/) | Instance segmentation | Which pixels? |

The "same image, another lab" links at the bottom of the result pane carry the current image across and re-run it with that lab's model:

- Sample images, or images already reachable by URL, are passed as `?img=<absolute-url>&from=<lab>`; the target page fetches them as a blob before loading.
- Locally uploaded images are compressed to a JPEG data URL (long side ≤ 1280) and written to `localStorage` (key `vision-labs:handoff`, shared by the three sites on the same origin); the target page consumes and removes it immediately — nothing is sent to a server.
- The language follows via `?lang=en`; on arrival a banner above the demo names the source lab and offers a one-click reset to the default sample.

The logic lives in each repo's `src/labs.js`; the page HTML only adds the top series strip, the arrival banner and the two bridge links.

### Project structure

```
index.html                    Single-page markup (inline SVG diagrams + data-i18n annotations)
.github/workflows/deploy.yml  GitHub Pages build & deploy workflow
src/
  i18n.js                     zh/en dictionaries and runtime (localStorage + language-change event)
  main.js                     Page chrome, comparison toggle, module bootstrap
  labs.js                     Cross-lab bridge (series strip, same-image links, localStorage handoff, arrival banner)
  classifier.js               Model loading, inference, feature maps, results, samples, upload
  conv.js                     Convolution lab
  nn.js                       Neural network playground (dataset, MLP, training loop, rendering)
  quiz.js                     Quiz
  utils.js                    Utilities (softmax, percentage formatting, toast, etc.)
  data/imagenet-zh.js         Chinese names for 1,000 ImageNet classes
  data/imagenet-en.js         English names for 1,000 ImageNet classes
  style.css                   Full stylesheet (responsive breakpoints + English typography)
public/
  model/                      MobileNetV2 model.json and 4 weight shards (offline)
  samples/                    8 sample photos (cropped and compressed)
  fonts/                      Smiley Sans, Noto Sans SC Variable, Space Grotesk, Instrument Serif
  favicon.svg
scripts/
  copy-public.mjs             Cross-platform static asset copy used by build
  qa-*.mjs                    Playwright QA scripts (desktop, mobile layout/touch, performance)
```

Fonts: `@fontsource/*` is used only to obtain woff2 files; everything is loaded offline from `public/fonts/` at runtime, so these packages are not kept as npm dependencies.

### Model & implementation notes

- Classifier: MobileNetV2 1.0 / 224 / ImageNet-1K, loaded with `@tensorflow/tfjs` `loadGraphModel`.
- Input: `224 × 224 × 3`, normalized via `toFloat().div(127.5).sub(1)` to `[-1, 1]`.
- Output: 1,001 logits (index 0 is background); dropped before `softmax` over 1,000 classes.
- Backend: WebGL preferred, automatic CPU fallback, plus a CPU retry if a single inference fails.
- Feature maps: `model.execute(input, nodeNames)` extracts three intermediate nodes (112×112×32, 28×28×32, 7×7×1280); if extraction fails, the module is hidden without affecting the main flow.
- i18n: `src/i18n.js` holds complete `zh` / `en` dictionaries. `index.html` marks static nodes with `data-i18n`, `data-i18n-html` and `data-i18n-attr`; interactive modules listen for `img-cls-lab:lang` to re-render dynamic copy without reloading the model. Classification results swap primary and secondary class names by language, preserving bilingual labels.

### Credits

- Model weights: official TensorFlow.js MobileNetV2 SavedModel.
- Sample photos: Unsplash, for teaching purposes only.
- Fonts: Smiley Sans (SIL OFL), Noto Sans SC Variable, Space Grotesk, Instrument Serif (SIL OFL).

### Note

- This demo is built for understanding, not for maximum accuracy: when a sample is misclassified (e.g. pizza recognized as something else), the result is shown as-is — a useful lesson about model limitations.
- First load reads about 14 MB of local model files; without GPU acceleration (or in headless tests) the first result may take over ten seconds, after which each switch completes in about a second.
