/**
 * Vercel Function 上的云端同步接口（单租户）。
 *
 * 存储用 Vercel Blob 私有 store：整站只有一份固定的 state.json。
 * 判定全在 server/syncCore.ts（纯逻辑、可单测），本文件只做平台适配：
 * - 读一律 useCache: false：绕过 CDN 缓存直读源存储，保证读到刚 PUT 的最新快照；
 * - 写用 addRandomSuffix: false + allowOverwrite: true：key 固定，原地覆盖。
 */
import { get, put } from '@vercel/blob';
import { handleSyncRequest } from '../server/syncCore.js';
import type { SyncStore } from '../server/syncCore.js';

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
  };
}

async function handle(request: Request): Promise<Response> {
  const body = request.method === 'PUT' ? await request.text() : undefined;
  const out = await handleSyncRequest(
    { method: request.method, url: request.url, body },
    blobStore(),
  );
  return new Response(out.body || null, { status: out.status, headers: out.headers });
}

export const GET = handle;
export const PUT = handle;
