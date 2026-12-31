import { describe, expect, it } from 'vitest';
import { GET, PUT } from '../api/data';

/** 只测平台适配层（Web 标准 Request/Response 接线）；命中 Blob / 网络的路径不在这里测 */
describe('Vercel Function 适配：api/data.ts', () => {
  it('快照超过 4MiB → 413（在接触 Blob 之前拦下）', async () => {
    const big = 'x'.repeat(4 * 1024 * 1024 + 1);
    const res = await PUT(
      new Request('https://eatmap.vercel.app/api/data?baseRev=0', { method: 'PUT', body: big }),
    );
    expect(res.status).toBe(413);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ ok: false });
  });

  it('PUT 正文不是 JSON → 400（在接触 Blob 之前拦下）', async () => {
    const res = await PUT(
      new Request('https://eatmap.vercel.app/api/data?baseRev=0', { method: 'PUT', body: '<html>' }),
    );
    expect(res.status).toBe(400);
  });

  it('不支持的方法 → 405 JSON 信封，不碰 Blob', async () => {
    const res = await GET(new Request('https://eatmap.vercel.app/api/data', { method: 'DELETE' }));
    expect(res.status).toBe(405);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toMatchObject({ ok: false });
  });
});
