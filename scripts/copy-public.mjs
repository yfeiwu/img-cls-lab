import { cpSync } from 'node:fs';

// 跨平台复制 public/ 到 dist/，替代依赖 POSIX cp 的构建命令
cpSync('public', 'dist', { recursive: true });
