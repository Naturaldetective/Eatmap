/**
 * 云端同步卡片（单租户），放在数据页。
 * 状态来自 cloud.ts 的订阅，页面自己不发请求 —— 自动同步由 App 启动时挂的钩子驱动。
 */
import { useEffect, useState } from 'react';
import { getSyncStatus, subscribeSync, syncNow } from './cloud';
import type { SyncStatus } from './cloud';

export default function SyncCard() {
  const [st, setSt] = useState<SyncStatus>(getSyncStatus);
  useEffect(() => subscribeSync(setSt), []);

  const dot = st.running ? 'bg-line-2' : st.ok ? 'bg-travel' : st.lastAt ? 'bg-danger' : 'bg-line-2';

  return (
    <div className="kd-card px-3.5 py-3 text-[12px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
        <span className="shrink-0 font-medium text-ink-2">云端同步</span>
        <span className="min-w-0 flex-1 truncate text-ink-3" title={st.detail}>
          {st.detail || '等待同步'}
        </span>
        <button
          onClick={() => void syncNow()}
          disabled={st.running}
          className="kd-btn kd-btn-ghost !px-2.5 !py-1 text-[12px]"
        >
          立即同步
        </button>
      </div>
      <p className="mt-2 leading-relaxed text-ink-3">
        单租户模式：整站共用一份云端数据，打开页面和修改后自动同步，换设备打开同一站点即可看到同一份记录。
        本地 IndexedDB 始终是主存储，同步失败不影响浏览。
      </p>
    </div>
  );
}
