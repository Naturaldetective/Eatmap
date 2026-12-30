import { describe, expect, it } from 'vitest';
import dataFn from '../api/data';
import fetchFn from '../api/fetch';
import { spaceIdOf } from './syncCore';

/** 只测平台适配层（Web 标准 Request/Response 接线）；命中 Blob / 网络的路径不在这里测 */
describe('Vercel Function 适配：api/fetch.ts', () => {
  it('缺 url → 400 JSON 信封，不碰网络', async () => {
    const res = await fetchFn.fetch(new Request('https://eatmap.vercel.app/api/fetch'));
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toMatchObject({ ok: false });
  });

  it('OPTIONS 预检 → 204 + 只放开 GET', async () => {
    const res = await fetchFn.fetch(new Request('https://eatmap.vercel.app/api/fetch', { method: 'OPTIONS' }));
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, OPTIONS');
  });

  it('白名单外的域名 → 400，不发请求', async () => {
    const res = await fetchFn.fetch(
      new Request('https://eatmap.vercel.app/api/fetch?url=https%3A%2F%2Fexample.com%2F'),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false });
  });
});

describe('Vercel Function 适配：api/data.ts', () => {
  it('缺 space → 400 JSON 信封，不碰 Blob', async () => {
    const res = await dataFn.fetch(new Request('https://eatmap.vercel.app/api/data'));
    expect(res.status).toBe(400);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ ok: false });
  });

  it('OPTIONS 预检 → 204，放开 PUT / DELETE', async () => {
    const res = await dataFn.fetch(new Request('https://eatmap.vercel.app/api/data', { method: 'OPTIONS' }));
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-methods')).toContain('PUT');
  });

  it('快照超过 4MiB → 413（在接触 Blob 之前拦下）', async () => {
    const space = spaceIdOf('eatmap-demo');
    const big = 'x'.repeat(4 * 1024 * 1024 + 1);
    const res = await dataFn.fetch(
      new Request(`https://eatmap.vercel.app/api/data?space=${space}&baseRev=0`, { method: 'PUT', body: big }),
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ ok: false });
  });

  it('PUT 正文不是 JSON → 400（在接触 Blob 之前拦下）', async () => {
    const space = spaceIdOf('eatmap-demo');
    const res = await dataFn.fetch(
      new Request(`https://eatmap.vercel.app/api/data?space=${space}&baseRev=0`, { method: 'PUT', body: '<html>' }),
    );
    expect(res.status).toBe(400);
  });
});
