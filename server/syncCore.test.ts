import { describe, expect, it } from 'vitest';
import {
  SYNC_STATE_KEY,
  handleSyncRequest,
  validateState,
  type CloudState,
  type SyncStore,
} from './syncCore';

/** 内存版存储：只验 syncCore 的判定，不碰 Blob / 文件系统 */
function memStore(): SyncStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
  };
}

function snapshot(over: Partial<CloudState> = {}): CloudState {
  return {
    app: 'eatmap',
    version: 1,
    rev: 0,
    updatedAt: 0,
    videos: [
      {
        id: 'v1',
        url: 'manual://510100/%E7%8E%89%E6%9E%97%E4%B8%B2%E4%B8%B2%E9%A6%99/%E6%88%90%E9%83%BD',
        title: '成都探店',
        category: 'food',
        categorySource: 'manual',
        cityCode: '510100',
        parsedAt: 1_700_000_000_000,
      },
    ],
    deleted: {},
    ...over,
  };
}

async function req(
  store: SyncStore,
  method: string,
  query: Record<string, string> = {},
  body?: string,
) {
  const q = new URLSearchParams(query).toString();
  const out = await handleSyncRequest(
    { method, url: `/api/data${q ? '?' + q : ''}`, body },
    store,
  );
  return { ...out, json: () => JSON.parse(out.body) as CloudState & { ok: boolean; error?: string; rev?: number } };
}

describe('快照校验', () => {
  it('认自家快照，缺 deleted 当空表', () => {
    const s = validateState(snapshot({ deleted: undefined as unknown as Record<string, number> }));
    expect(s.deleted).toEqual({});
    expect(s.videos).toHaveLength(1);
  });

  it('不是 EatMap / 版本不对 / videos 不是数组都拒', () => {
    expect(() => validateState({ ...snapshot(), app: 'other' })).toThrow(/不是 EatMap/);
    expect(() => validateState({ ...snapshot(), version: 99 })).toThrow(/版本不支持/);
    expect(() => validateState({ ...snapshot(), videos: 'x' })).toThrow(/videos 不是数组/);
    expect(() => validateState({ ...snapshot(), videos: [{ id: 'a' }] })).toThrow(/缺少 id 或 url/);
    expect(() => validateState(null)).toThrow(/不是对象/);
  });

  it('deleted 里的非数字项丢掉而不是整份拒掉（云端标记不该因一条脏数据不可用）', () => {
    const s = validateState(snapshot({ deleted: { a: 1, b: 'x' as unknown as number, c: NaN } }));
    expect(s.deleted).toEqual({ a: 1 });
  });
});

describe('同步接口：拉 / 推 / 版本冲突', () => {
  it('空云端 GET 回 state:null，不报错', async () => {
    const r = await req(memStore(), 'GET');
    expect(r.status).toBe(200);
    expect(r.json()).toEqual({ ok: true, state: null });
  });

  it('首次 PUT baseRev=0 → rev 1，写入固定 state.json，GET 能拉回来', async () => {
    const store = memStore();
    const put = await req(store, 'PUT', { baseRev: '0' }, JSON.stringify(snapshot()));
    expect(put.status).toBe(200);
    expect(put.json().rev).toBe(1);
    expect([...store.map.keys()]).toEqual([SYNC_STATE_KEY]);
    const got = await req(store, 'GET');
    const state = (got.json() as unknown as { state: CloudState }).state;
    expect(state.rev).toBe(1);
    expect(state.videos[0].title).toBe('成都探店');
  });

  it('多图 images 与旧单图 cover 都随快照原样往返', async () => {
    const store = memStore();
    const images = [
      '/api/media?key=images%2F00000000-0000-0000-0000-000000000001.jpg',
      '/api/media?key=images%2F00000000-0000-0000-0000-000000000002.png',
    ];
    const s = snapshot({
      videos: [
        {
          ...snapshot().videos[0],
          address: '成都市武侯区玉林南路 10 号',
          cover: images[0],
          images,
          visitedAt: 1_700_000_000_001,
        },
      ],
    });
    const put = await req(store, 'PUT', { baseRev: '0' }, JSON.stringify(s));
    expect(put.status).toBe(200);
    const got = await req(store, 'GET');
    const state = (got.json() as unknown as { state: CloudState }).state;
    expect(state.videos[0].cover).toBe(images[0]);
    expect(state.videos[0].images).toEqual(images);
    expect(state.videos[0].address).toBe('成都市武侯区玉林南路 10 号');
    expect(state.videos[0].visitedAt).toBe(1_700_000_000_001);
  });

  it('dishes（菜品/评价/对应图片）随快照原样往返', async () => {
    const store = memStore();
    const dishes = [
      { name: '虾饺', review: '皮薄馅足', image: '/api/media?key=images%2Fdish-1.jpg' },
      { name: '叉烧包', review: '松软微甜' },
    ];
    const s = snapshot({ videos: [{ ...snapshot().videos[0], dishes }] });
    const put = await req(store, 'PUT', { baseRev: '0' }, JSON.stringify(s));
    expect(put.status).toBe(200);
    const got = await req(store, 'GET');
    const state = (got.json() as unknown as { state: CloudState }).state;
    expect(state.videos[0].dishes).toEqual(dishes);
  });

  it('服务端自己定 rev 与 updatedAt，不采信客户端带来的值', async () => {
    const store = memStore();
    await req(store, 'PUT', { baseRev: '0' }, JSON.stringify(snapshot({ rev: 999, updatedAt: 1 })));
    const state = (
      (await req(store, 'GET')).json() as unknown as { state: CloudState }
    ).state;
    expect(state.rev).toBe(1);
    expect(state.updatedAt).toBeGreaterThan(Date.now() - 60_000);
  });

  it('rev 不匹配 → 409 且带回服务端当前快照（客户端据此合并重试）', async () => {
    const store = memStore();
    await req(store, 'PUT', { baseRev: '0' }, JSON.stringify(snapshot()));
    await req(store, 'PUT', { baseRev: '1' }, JSON.stringify(snapshot({ updatedAt: 2 })));
    const stale = await req(store, 'PUT', { baseRev: '1' }, JSON.stringify(snapshot()));
    expect(stale.status).toBe(409);
    const body = stale.json() as unknown as { error: string; state: CloudState };
    expect(body.error).toBe('rev-conflict');
    expect(body.state.rev).toBe(2);
  });

  it('空云端上 baseRev 给非 0 → 409（客户端本地游标与云端不一致）', async () => {
    const r = await req(memStore(), 'PUT', { baseRev: '7' }, JSON.stringify(snapshot()));
    expect(r.status).toBe(409);
  });

  it('baseRev 非法 → 400', async () => {
    expect((await req(memStore(), 'PUT', { baseRev: '-1' }, JSON.stringify(snapshot()))).status).toBe(400);
    expect((await req(memStore(), 'PUT', { baseRev: 'abc' }, JSON.stringify(snapshot()))).status).toBe(400);
  });

  it('PUT 正文不是 JSON / 不是合法快照 → 400，不落库', async () => {
    const store = memStore();
    expect((await req(store, 'PUT', { baseRev: '0' }, '<html>')).status).toBe(400);
    expect((await req(store, 'PUT', { baseRev: '0' }, '{"app":"other"}')).status).toBe(400);
    expect(store.map.size).toBe(0);
  });

  it('超过体积上限 → 413（防被灌爆 Blob）', async () => {
    const big = JSON.stringify(snapshot()) + 'x'.repeat(2048);
    const r = await handleSyncRequest(
      { method: 'PUT', url: '/api/data?baseRev=0', body: big },
      memStore(),
      { maxBytes: 64 },
    );
    expect(r.status).toBe(413);
  });

  it('快照一律 no-store：中间层缓存会让 rev 判定用到旧值', async () => {
    const r = await req(memStore(), 'GET');
    expect(r.headers['Cache-Control']).toBe('no-store');
  });

  it('不支持的方法 → 405', async () => {
    expect((await req(memStore(), 'PATCH')).status).toBe(405);
    expect((await req(memStore(), 'DELETE')).status).toBe(405);
  });
});
