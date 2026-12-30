import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
// 没有 dev server.proxy：/api/fetch 与 /api/data 是 Vercel Functions（根目录 api/），
// 只在 Vercel 上存在，本机 `npm run dev` 没有这两个路径，会自动降级到 r.jina.ai / 公共代理链；
// 要本机验完整链路用 `vercel dev`，要验线上就在部署后的页面测（见 README 部署说明）。
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // fake-indexeddb 在测试文件顶部注入，环境用 node 即可（无 DOM 依赖）
    environment: 'node',
  },
});
