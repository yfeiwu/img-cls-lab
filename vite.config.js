import { defineConfig } from 'vite';

export default defineConfig({
  // 相对基路径：构建产物既可以放在域名根目录，也可以放在任意子路径（如 GitHub Pages 的 /仓库名/）
  base: './',
  // 静态资源由构建脚本在打包后复制到 dist（当前环境下 Vite 内置的 copyFileSync 会被沙箱拦截）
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
