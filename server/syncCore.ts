/**
 * 云端同步的服务端逻辑（单租户：整站共用一份 state.json）。
 *
 * 纯逻辑、不感知运行时：存储通过 SyncStore 注入 —— 云上是 Vercel Blob 私有（api/data.ts），
 * 单测注入内存实现，两边跑的是同一份判定代码。
 *
 * 版本号乐观并发：服务端存一份带 rev 的全量快照，客户端推时带上自己拉到的 baseRev，
 * 不一致就 409 回服务端当前快照，由客户端合并后重试（无锁）。
 */
export interface SyncEnv {
  /** 单份快照的体积上限（字节），不配用 DEFAULT_MAX_BODY_BYTES */
  maxBytes?: number;
}

export interface SyncHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export const SYNC_STATE_VERSION = 1;
export const SYNC_STATE_KEY = 'state.json';
const DEFAULT_MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_VIDEOS = 50_000;

/** 注入的存储：云上 Blob 实现这两个方法即可（单测用内存 map） */
export interface SyncStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export interface SyncRequestInput {
  method: string;
  /** 完整请求 URL（含 query） */
  url: string;
  body?: string;
}

/** 云端快照：全量 videos + 删除标记（tombstone 不带就「删了又复活」） */
export interface SyncDish {
  name: string;
  review?: string;
  image?: string;
}

export interface SyncVideo {
  id: string;
  url: string;
  title: string;
  desc?: string;
  dishes?: SyncDish[];
  address?: string;
  district?: string;
  districtCode?: string;
  cover?: string;
  images?: string[];
  category: string;
  categorySource: string;
  cityCode: string;
  geoConfidence?: number;
  parsedAt: number;
  updatedAt?: number;
  note?: string;
  visitedAt?: number;
}

export interface CloudState {
  app: 'eatmap';
  version: number;
  /** 服务端写入时自增，客户端只读不回填 */
  rev: number;
  updatedAt: number;
  videos: SyncVideo[];
  /** 已删记录 id → 删除时间戳，用于跨设备压制复活 */
  deleted: Record<string, number>;
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = 'SyncError';
  }
}

/** 只挡垃圾与滥用，不做业务校验：字段不齐的记录在客户端合并时也会被自然丢弃 */
export function validateState(raw: unknown): CloudState {
  const o = raw as Partial<CloudState> | null;
  if (!o || typeof o !== 'object') throw new SyncError('快照不是对象');
  if (o.app !== 'eatmap') throw new SyncError('不是 EatMap 的快照');
  if (o.version !== SYNC_STATE_VERSION) throw new SyncError(`快照版本不支持：${String(o.version)}`);
  if (!Array.isArray(o.videos)) throw new SyncError('videos 不是数组');
  if (o.videos.length > MAX_VIDEOS) throw new SyncError(`记录数超过上限 ${MAX_VIDEOS}`);
  for (const v of o.videos) {
    if (!v || typeof v.id !== 'string' || !v.id || typeof v.url !== 'string' || !v.url) {
      throw new SyncError('记录缺少 id 或 url');
    }
    if (typeof v.parsedAt !== 'number' || !Number.isFinite(v.parsedAt)) {
      throw new SyncError(`记录 ${v.id} 的 parsedAt 非法`);
    }
  }
  const deleted: Record<string, number> = {};
  if (o.deleted && typeof o.deleted === 'object') {
    for (const [k, val] of Object.entries(o.deleted)) {
      if (typeof val === 'number' && Number.isFinite(val)) deleted[k] = val;
    }
  }
  return {
    app: 'eatmap',
    version: SYNC_STATE_VERSION,
    rev: Number.isFinite(o.rev) ? Number(o.rev) : 0,
    updatedAt: Number.isFinite(o.updatedAt) ? Number(o.updatedAt) : 0,
    videos: o.videos,
    deleted,
  };
}

/** 读快照：损坏的存量文件当没有（否则一次写坏就永远同步不了） */
async function readState(store: SyncStore): Promise<CloudState | null> {
  const text = await store.get(SYNC_STATE_KEY);
  if (!text) return null;
  try {
    return validateState(JSON.parse(text));
  } catch {
    return null;
  }
}

function envelope(status: number, payload: unknown): SyncHttpResponse {
  return {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // 快照是可变状态，任何中间层都不许缓存
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(payload),
  };
}

/**
 * 同步接口的主入口。
 * GET                   → { ok, state }        state 为 null 表示云端还没有快照
 * PUT ?baseRev=<n>      → { ok, rev }          版本冲突 409 且带回服务端当前快照
 */
export async function handleSyncRequest(
  input: SyncRequestInput,
  store: SyncStore,
  env: SyncEnv = {},
): Promise<SyncHttpResponse> {
  const json = (status: number, payload: unknown) => envelope(status, payload);
  const method = (input.method || 'GET').toUpperCase();

  let baseRev = 0;
  try {
    const u = new URL(input.url, 'http://sync.local');
    baseRev = Number(u.searchParams.get('baseRev') ?? '0');
  } catch {
    return json(400, { ok: false, error: '地址无法解析' });
  }

  try {
    if (method === 'GET') {
      return json(200, { ok: true, state: await readState(store) });
    }

    if (method === 'PUT') {
      const body = input.body ?? '';
      const limit = env.maxBytes ?? DEFAULT_MAX_BODY_BYTES;
      if (Buffer.byteLength(body, 'utf8') > limit) {
        return json(413, { ok: false, error: `快照超过体积上限 ${Math.round(limit / 1024 / 1024)}MB` });
      }
      if (!Number.isFinite(baseRev) || baseRev < 0) {
        return json(400, { ok: false, error: 'baseRev 非法' });
      }
      let incoming: CloudState;
      try {
        incoming = validateState(JSON.parse(body));
      } catch (e) {
        return json(400, { ok: false, error: e instanceof Error ? e.message : String(e) });
      }
      const current = await readState(store);
      const currentRev = current?.rev ?? 0;
      if (currentRev !== baseRev) {
        // 带回服务端快照让客户端自己合并后重试，不在服务端做合并
        return json(409, { ok: false, error: 'rev-conflict', state: current });
      }
      const next: CloudState = {
        ...incoming,
        rev: baseRev + 1,
        updatedAt: Date.now(),
      };
      await store.set(SYNC_STATE_KEY, JSON.stringify(next));
      return json(200, { ok: true, rev: next.rev, updatedAt: next.updatedAt });
    }

    return json(405, { ok: false, error: `不支持的方法 ${method}` });
  } catch (e) {
    if (e instanceof SyncError) return json(e.status, { ok: false, error: e.message });
    return json(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}
