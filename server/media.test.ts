import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  blobs: new Map<string, { bytes: Uint8Array; contentType: string; access: string }>(),
  puts: [] as { key: string; access: string; contentType: string }[],
}));

vi.mock('@vercel/blob', () => ({
  put: vi.fn(async (key: string, body: File, opts: { access: string; contentType: string }) => {
    const bytes = new Uint8Array(await body.arrayBuffer());
    mocks.blobs.set(key, { bytes, contentType: opts.contentType, access: opts.access });
    mocks.puts.push({ key, access: opts.access, contentType: opts.contentType });
    return { url: `https://blob.test/${key}`, downloadUrl: '', pathname: key, contentType: opts.contentType };
  }),
  get: vi.fn(async (key: string) => {
    const b = mocks.blobs.get(key);
    if (!b) return null;
    return {
      statusCode: 200,
      stream: new Response(b.bytes).body,
      blob: { contentType: b.contentType, size: b.bytes.length },
    };
  }),
}));

import mediaFn from '../api/media';
import { MAX_IMAGE_BYTES } from './mediaCore';

function uploadForm(bytes: Uint8Array, name = 'test.jpg', type = 'image/jpeg'): FormData {
  const form = new FormData();
  form.append('file', new File([bytes], name, { type }));
  return form;
}

describe('Vercel Function：api/media.ts', () => {
  beforeEach(() => {
    mocks.blobs.clear();
    mocks.puts.length = 0;
  });

  it('POST 上传 JPG 写入私有 Blob，GET 代理能读回同样字节', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const up = await mediaFn.fetch(
      new Request('https://eatmap.vercel.app/api/media', { method: 'POST', body: uploadForm(bytes) }),
    );
    expect(up.status).toBe(200);
    const data = (await up.json()) as { ok: boolean; url: string; key: string };
    expect(data.ok).toBe(true);
    expect(data.url).toMatch(/^\/api\/media\?key=images%2F/);
    expect(mocks.puts[0]).toMatchObject({ access: 'private', contentType: 'image/jpeg' });

    const down = await mediaFn.fetch(new Request(`https://eatmap.vercel.app${data.url}`));
    expect(down.status).toBe(200);
    expect(down.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await down.arrayBuffer())).toEqual(bytes);
  });

  it('非图片类型 → 415，空文件/缺 file → 400', async () => {
    const wrong = await mediaFn.fetch(
      new Request('https://eatmap.vercel.app/api/media', {
        method: 'POST',
        body: uploadForm(new Uint8Array([1, 2, 3]), 'a.txt', 'text/plain'),
      }),
    );
    expect(wrong.status).toBe(415);

    const emptyForm = new FormData();
    const missing = await mediaFn.fetch(
      new Request('https://eatmap.vercel.app/api/media', { method: 'POST', body: emptyForm }),
    );
    expect(missing.status).toBe(400);

    const empty = await mediaFn.fetch(
      new Request('https://eatmap.vercel.app/api/media', {
        method: 'POST',
        body: uploadForm(new Uint8Array(), 'a.jpg'),
      }),
    );
    expect(empty.status).toBe(400);
  });

  it('超过 2MB → 413，不写 Blob', async () => {
    const res = await mediaFn.fetch(
      new Request('https://eatmap.vercel.app/api/media', {
        method: 'POST',
        body: uploadForm(new Uint8Array(MAX_IMAGE_BYTES + 1)),
      }),
    );
    expect(res.status).toBe(413);
    expect(mocks.puts).toHaveLength(0);
  });

  it('GET 非法/不存在的 key 分别回 400/404，其他方法回 405', async () => {
    expect((await mediaFn.fetch(new Request('https://eatmap.vercel.app/api/media?key=../secret'))).status).toBe(400);
    expect(
      (
        await mediaFn.fetch(
          new Request('https://eatmap.vercel.app/api/media?key=images%2F00000000-0000-0000-0000-000000000000.jpg'),
        )
      ).status,
    ).toBe(404);
    expect((await mediaFn.fetch(new Request('https://eatmap.vercel.app/api/media', { method: 'DELETE' }))).status).toBe(405);
  });
});
