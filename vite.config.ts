import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
// 没有 dev server.proxy：/api/data 是 Vercel Function（根目录 api/），
// 只在 Vercel 上存在，本机 `npm run dev` 没有这个路径，同步卡片会报「同步接口回的是网页」；
// 要本机验完整链路用 `vercel dev`，要验线上就在部署后的页面测（见 README 部署说明）。
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // fake-indexeddb 在测试文件顶部注入，环境用 node 即可（无 DOM 依赖）
    environment: 'node',
  },
});
