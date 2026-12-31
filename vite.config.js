import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDirPath = fileURLToPath(new URL('./public', import.meta.url));
const DEV_MIME = {
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.mjs': 'text/javascript; charset=utf-8',
};

// publicDir: false 时 Vite 开发服务器不会托管 public/，这里在开发模式下按原路径提供只读静态文件
function servePublicInDev() {
  return {
    name: 'serve-public-in-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        let relPath;
        try {
          relPath = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\/+/, '');
        } catch {
          return next();
        }
        if (!relPath || relPath.split(/[\\/]/).includes('..')) return next();
        const filePath = path.resolve(publicDirPath, relPath);
        if (!filePath.startsWith(publicDirPath + path.sep)) return next();
        if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return next();

        res.statusCode = 200;
        res.setHeader('Content-Type', DEV_MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-cache');
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

// onnxruntime-web 的 wasm 胶水代码里写了 new URL('ort-wasm-simd-threaded.wasm', import.meta.url)，构建时会被当成资源再输出一份；
// 运行时我们从 public/vendor/ort/ 加载（见 src/classifier.js 的 configureOrt），这份带 hash 的副本没有用处，直接从产物里删掉
function dropBundledOrtWasm() {
  return {
    name: 'drop-bundled-ort-wasm',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const key of Object.keys(bundle)) {
        if (/ort-wasm.*\.wasm$/i.test(key)) delete bundle[key];
      }
    },
  };
}

export default defineConfig({
  plugins: [servePublicInDev(), dropBundledOrtWasm()],
  // 相对基路径：构建产物既可以放在域名根目录，也可以放在任意子路径（如 GitHub Pages 的 /仓库名/）
  base: './',
  // 静态资源由构建脚本在打包后复制到 dist（当前环境下 Vite 内置的 copyFileSync 会被沙箱拦截）；开发模式由 servePublicInDev 托管
  publicDir: false,
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 2500,
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
