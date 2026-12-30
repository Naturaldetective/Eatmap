/**
 * Vercel Function 上的云端同步接口（§4.6）。
 *
 * 存储用 Vercel Blob 私有 store（@vercel/blob）：在 Vercel 项目的 Storage 里创建私有 Blob store
 * 并连接项目后，平台自动注入 BLOB_STORE_ID + VERCEL_OIDC_TOKEN（外部环境用 BLOB_READ_WRITE_TOKEN）。
 * 整个空间就一个 state.json，路径前缀就是我们的「表」：spaces/<spaceId>/state.json。
 *
 * 判定全在 server/syncCore.ts（纯逻辑、可单测），本文件只做平台适配：
 * - 读一律 useCache: false：绕过 Blob 的 CDN 缓存直读源存储，保证读到刚 PUT 的最新快照，
 *   否则覆盖后最长 60s 内可能读到旧 rev，乐观并发会误判冲突；
 * - 写用 addRandomSuffix: false + allowOverwrite: true：key 固定，改名会丢失旧快照。
 *
 * 路由：本文件 → `https://<站点>/api/data`。
 * 本地调试：`vercel dev`；`npm run dev` 本机没有这个路径，同步卡片会报「同步接口回的是网页」，
 * 属预期（完整链路用 `vercel dev` 或部署后在浏览器里验）。
 */
import { del, get, put } from '@vercel/blob';
import { handleSyncRequest } from '../server/syncCore.js';
import type { SyncStore } from '../server/syncCore.js';

/** Blob → SyncStore：读必须绕过 CDN 缓存（读己之写），写必须原地覆盖 */
function blobStore(): SyncStore {
  return {
    async get(key) {
      const result = await get(key, { access: 'private', useCache: false });
      if (!result || result.statusCode !== 200) return null;
      return new Response(result.stream).text();
    },
    async set(key, value) {
      await put(key, value, {
        access: 'private',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json',
      });
    },
    async delete(key) {
      await del(key);
    },
  };
}

async function handle(request: Request): Promise<Response> {
  const body = request.method === 'PUT' ? await request.text() : undefined;
  const out = await handleSyncRequest(
    {
      method: request.method,
      url: request.url,
      body,
      origin: request.headers.get('origin') ?? undefined,
    },
    blobStore(),
    {
      allowedOrigins: process.env.SYNC_ALLOWED_ORIGINS ?? process.env.RELAY_ALLOWED_ORIGINS ?? '',
    },
  );
  return new Response(out.body || null, { status: out.status, headers: out.headers });
}

export const GET = handle;
export const PUT = handle;
export const DELETE = handle;
export const OPTIONS = handle;
