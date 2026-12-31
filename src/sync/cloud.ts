/**
 * 云端同步的浏览器侧（单租户）。
 *
 * 语义：IndexedDB 永远是本机主存储（地图/榜单/离线都不变），云上只是**一份带版本号的全量快照**。
 * 流程固定为「拉 → 合并进本地 → 本地全量推回去」，服务端只做 rev 比对与存储。
 */
import { listVideos } from '../db/videos';
import { applyMerge, getSyncMeta, listTombstones, pruneTombstones, setSyncMeta } from '../db/sync';
import { buildSnapshot, fingerprintOf, mergeState } from './merge';
import type { CloudSnapshot } from './merge';

const SYNC_PATH = '/api/data';
/** 409 之后的重试次数：两次都撞说明有设备在疯狂写，再撞下去只是耗流量 */
const MAX_RETRY = 2;
const PUSH_DEBOUNCE_MS = 1500;
const EMPTY_REMOTE: CloudSnapshot = {
  app: 'eatmap',
  version: 1,
  rev: 0,
  updatedAt: 0,
  videos: [],
  deleted: {},
};

export interface SyncStatus {
  running: boolean;
  rev: number;
  lastAt: number;
  ok: boolean;
  detail: string;
}

let current: SyncStatus = { running: false, rev: 0, lastAt: 0, ok: false, detail: '' };
const listeners = new Set<(s: SyncStatus) => void>();

function publish(patch: Partial<SyncStatus>): SyncStatus {
  current = { ...current, ...patch };
  for (const fn of listeners) fn(current);
  return current;
}

export function getSyncStatus(): SyncStatus {
  return current;
}

export function subscribeSync(fn: (s: SyncStatus) => void): () => void {
  listeners.add(fn);
  fn(current);
  return () => listeners.delete(fn);
}

/* ==================== 网络 ==================== */

interface SyncEnvelope {
  ok: boolean;
  error?: string;
  state?: CloudSnapshot | null;
  rev?: number;
}

async function callSync(init?: RequestInit & { query?: Record<string, string> }): Promise<SyncEnvelope> {
  const q = new URLSearchParams(init?.query ?? {}).toString();
  const res = await fetch(q ? `${SYNC_PATH}?${q}` : SYNC_PATH, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  let json: SyncEnvelope;
  try {
    json = JSON.parse(text) as SyncEnvelope;
  } catch {
    // 静态托管站没部署 /api/data 时这里会被回退成 index.html，说清楚免得又是「200 但看不懂」
    throw new Error(/^\s*</.test(text) ? '同步接口回的是网页（这个站点上没有部署 /api/data）' : '同步接口响应不是合法 JSON');
  }
  if (!res.ok && res.status !== 409) throw new Error(json.error || `同步接口 HTTP ${res.status}`);
  return json;
}

/** 拉一次、合并、必要时推回去。返回本次状态 */
export async function syncNow(opts: { pull?: boolean } = {}): Promise<SyncStatus> {
  if (current.running) return current;
  publish({ running: true, detail: '同步中…' });
  const wantPull = opts.pull !== false;

  try {
    let remote: CloudSnapshot | null = null;
    if (wantPull) {
      const got = await callSync();
      remote = got.state ?? null;
      const merged = mergeState({ local: await listVideos(), remote, localDeleted: await listTombstones() });
      await applyMerge(merged);
      await pruneTombstones();
      await setSyncMeta({ rev: remote?.rev ?? 0, updatedAt: remote?.updatedAt ?? 0, lastPulledAt: Date.now() });
    }

    const { rev, written } = await pushSnapshot(remote);
    const detail = written
      ? `已同步 · ${new Date().toLocaleTimeString('zh-CN')} · rev ${rev}`
      : `已是最新 · rev ${rev}`;
    return publish({ running: false, ok: true, rev, lastAt: Date.now(), detail });
  } catch (e) {
    return publish({
      running: false,
      ok: false,
      lastAt: Date.now(),
      detail: '同步失败：' + (e instanceof Error ? e.message : String(e)),
    });
  }
}

/**
 * 把本地全量推上去。rev 冲突就重新拉一次、合并、再推（最多 MAX_RETRY 次）。
 * 指纹一致时直接跳过，省掉一次 4MiB 上限的 PUT。
 */
async function pushSnapshot(remote: CloudSnapshot | null): Promise<{ rev: number; written: boolean }> {
  let serverState = remote;
  for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
    const videos = await listVideos();
    const tombstones = await listTombstones();
    const fp = fingerprintOf(videos, tombstones);
    const meta = await getSyncMeta();
    const baseRev = serverState?.rev ?? meta.rev ?? 0;
    if (fp === meta.fingerprint && (serverState ? serverState.rev === meta.rev : baseRev === 0)) {
      return { rev: baseRev, written: false };
    }
    if (!videos.length && !tombstones.length) return { rev: baseRev, written: false };
    const body = JSON.stringify(buildSnapshot(videos, tombstones));
    const res = await callSync({ method: 'PUT', query: { baseRev: String(baseRev) }, body });
    if (res.ok && typeof res.rev === 'number') {
      await setSyncMeta({ rev: res.rev, fingerprint: fp, lastPushedAt: Date.now() });
      return { rev: res.rev, written: true };
    }
    // 409：拿服务端当前快照重新合并再来一遍
    serverState = res.state ?? EMPTY_REMOTE;
    await applyMerge(mergeState({ local: await listVideos(), remote: serverState, localDeleted: await listTombstones() }));
  }
  throw new Error(`连续 ${MAX_RETRY} 次版本冲突，稍后再试（可能有另一台设备在同时写）`);
}

/* ==================== 触发 ==================== */

let timer: ReturnType<typeof setTimeout> | null = null;

/** 页面改完数据调这个：防抖一次，避免批量操作时每条都推一趟 */
export function scheduleSync(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void syncNow({ pull: false });
  }, PUSH_DEBOUNCE_MS);
}

/** App 启动时挂一次：进页面拉平、离开前推平 */
export function startAutoSync(): () => void {
  const run = () => void syncNow();
  const onVisibility = () => {
    // 切到后台/关页面前把本地推完，不然最后一条改动要等下次打开才上去
    if (document.visibilityState === 'hidden') void syncNow({ pull: false });
  };
  run();
  window.addEventListener('focus', run);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('focus', run);
    document.removeEventListener('visibilitychange', onVisibility);
    if (timer) clearTimeout(timer);
  };
}
