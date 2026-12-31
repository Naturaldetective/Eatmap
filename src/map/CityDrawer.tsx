import { useEffect, useMemo, useState } from 'react';
import { dishImagesOf, imagesOf, isVisited, listVideos, setVideoVisited, visitedCitiesOf } from '../db/videos';
import type { VideoRecord } from '../db/schema';
import type { CityRecord } from '../db/schema';
import type { Category } from '../db/schema';
import { scheduleSync } from '../sync/cloud';
import CityWeather from '../weather/CityWeather';
import Icon from '../ui/Icon';
import { amapSearchUrl } from './nav';

interface Props {
  city: CityRecord;
  /** 当前地图筛选分类：抽屉列表与之保持一致 */
  category: Category | 'all';
  onClose: () => void;
}

interface GalleryState {
  title: string;
  urls: string[];
  index: number;
}

const CAT_LABEL: Record<Category, string> = { food: '吃', travel: '玩', unknown: '待定' };
const CAT_DOT: Record<Category, string> = {
  food: 'bg-food',
  travel: 'bg-travel',
  unknown: 'bg-ink-3/40',
};

const fmtDay = (ts: number) => new Date(ts).toLocaleDateString('zh-CN');

export default function CityDrawer({ city, category, onClose }: Props) {
  /** 存的是该城全量记录：城市「去过」按所有记录派生，不能跟着筛选走 */
  const [all, setAll] = useState<VideoRecord[] | null>(null);
  /** 正在写库的那条 id：只禁用它自己的按钮，不让整列卡住 */
  const [pending, setPending] = useState('');
  const [gallery, setGallery] = useState<GalleryState | null>(null);

  useEffect(() => {
    setAll(null);
    listVideos({ cityCode: city.code }).then(setAll);
  }, [city.code]);

  useEffect(() => {
    if (!gallery) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGallery(null);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        setGallery((g) => {
          if (!g) return g;
          const step = e.key === 'ArrowRight' ? 1 : -1;
          return { ...g, index: (g.index + step + g.urls.length) % g.urls.length };
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gallery]);

  const videos = all && category !== 'all' ? all.filter((r) => r.category === category) : all;

  async function toggle(v: VideoRecord) {
    if (pending) return;
    setPending(v.id);
    try {
      const next = await setVideoVisited(v.id, !v.visitedAt);
      // 就地改这一行，不重拉：重拉会把列表滚回顶部，点亮第三条就丢视位置
      setAll((rows) => (rows ? rows.map((r) => (r.id === v.id ? next : r)) : rows));
      scheduleSync();
    } finally {
      setPending('');
    }
  }

  /** 城市级「去过」由记录派生（§3.3）：抽屉里只有一个城，所以取唯一那一项 */
  const visited = useMemo(
    () => (all ? (visitedCitiesOf(all.filter(isVisited))[0] ?? null) : null),
    [all],
  );

  function stepGallery(step: number) {
    setGallery((g) =>
      g ? { ...g, index: (g.index + step + g.urls.length) % g.urls.length } : g,
    );
  }

  return (
    <>
      <aside className="absolute right-0 top-0 z-[1000] flex h-full w-[340px] max-w-[85vw] flex-col border-l border-line bg-canvas shadow-float">
        <header className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-4 py-3">
          <h2 className="text-[15px] font-semibold text-ink">{city.name}</h2>
          <span className="text-[11px] text-ink-3">{city.province}</span>
          <span className="kd-label ml-auto">
            {category === 'food' ? '只看吃' : category === 'travel' ? '只看玩' : '全部'}
          </span>
          <button
            onClick={onClose}
            aria-label="关闭"
            className="-mr-1 rounded-md p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </header>

        {/* 城市级点亮提示：只要有一条记录亮着就在顶栏下挂一条，日期取最早那次 */}
        {visited && (
          <div className="flex shrink-0 items-center gap-1.5 border-b border-line bg-food/[0.06] px-4 py-1.5 text-[11px] text-food">
            <Icon name="flag" className="h-3 w-3" />
            <span>已点亮 · {fmtDay(visited.firstAt)} 起</span>
            <span className="ml-auto tabular-nums">{visited.count} 条</span>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
          {/* 天气跟着列表一起滚：列表一长就不该让它常驻占掉一百像素 */}
          <CityWeather city={city} />
          {videos === null && <p className="p-6 text-center text-[13px] text-ink-3">加载中…</p>}
          {videos?.length === 0 && (
            <p className="p-6 text-center text-[13px] text-ink-3">该筛选下暂无记录</p>
          )}
          {videos?.map((v) => {
            const legacyImgs = imagesOf(v);
            const hasDishes = !!v.dishes?.length;
            const dishImgs = dishImagesOf(v);
            const navUrl = amapSearchUrl({ address: v.address, name: v.title, city: city.name });
            return (
              <div
                key={v.id}
                className={`relative mb-2 rounded-xl border p-2.5 last:mb-0 ${
                  v.visitedAt ? 'border-food/35 bg-food/[0.04]' : 'border-line bg-surface'
                }`}
              >
                <div className="flex gap-2.5">
                  {legacyImgs.length ? (
                    <button
                      type="button"
                      onClick={() =>
                        setGallery({ title: v.title || '(无标题)', urls: legacyImgs, index: 0 })
                      }
                      title={legacyImgs.length > 1 ? `查看全部 ${legacyImgs.length} 张图片` : '查看图片'}
                      className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg"
                    >
                      <img
                        src={legacyImgs[0]}
                        alt={v.title}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                      {legacyImgs.length > 1 && (
                        <span className="absolute bottom-0 right-0 rounded-tl bg-ink/75 px-1 py-0.5 text-[9px] leading-none text-white">
                          {legacyImgs.length} 张
                        </span>
                      )}
                    </button>
                  ) : !hasDishes ? (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-3">
                      <Icon
                        name={v.category === 'travel' ? 'mountain' : 'bowl'}
                        className="h-5 w-5"
                        strokeWidth={1.5}
                      />
                    </div>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    {/* pr-16 是给右上角的旗帜按钮让位，不然长标题会钻到按钮底下 */}
                    <p className="truncate pr-16 text-[13px] font-medium text-ink">
                      {v.title || '(无标题)'}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2.5 text-[11px] text-ink-3">
                      <span className="inline-flex items-center gap-1">
                        <i className={`kd-dot ${CAT_DOT[v.category]}`} />
                        {CAT_LABEL[v.category]}
                      </span>
                      {v.district && <span className="truncate text-ink-2">{v.district}</span>}
                      <span className="tabular-nums">{new Date(v.parsedAt).toLocaleDateString('zh-CN')}</span>
                      {v.visitedAt && (
                        <span className="ml-auto inline-flex items-center gap-1 text-food">
                          <Icon name="flag" className="h-3 w-3" />
                          <span className="tabular-nums">{fmtDay(v.visitedAt)}</span>
                        </span>
                      )}
                    </div>
                    {!hasDishes && v.desc && (
                      <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-ink-2">特色菜：{v.desc}</p>
                    )}
                    {v.address && (
                      <p className="mt-0.5 flex items-start gap-1 text-[11px] leading-snug text-ink-3">
                        <Icon name="pin" className="mt-px h-3 w-3 shrink-0" />
                        <span className="min-w-0 flex-1 break-words">{v.address}</span>
                        {navUrl && (
                          <a
                            href={navUrl}
                            target="_blank"
                            rel="noreferrer"
                            title="在高德地图中打开并导航"
                            className="ml-1 inline-flex shrink-0 items-center gap-0.5 text-food underline decoration-line-2 underline-offset-2 hover:decoration-food"
                          >
                            <Icon name="map" className="h-3 w-3" />
                            到这里去
                          </a>
                        )}
                      </p>
                    )}
                  </div>
                </div>
                {hasDishes && (
                  <div className="mt-2 flex flex-col gap-1.5">
                    {v.dishes!.map((d, i) => {
                      const imgIndex = d.image ? dishImgs.indexOf(d.image) : -1;
                      return (
                        <div
                          key={`${d.name}-${i}`}
                          className="flex items-start gap-2 rounded-lg border border-line/70 bg-surface-2/50 p-1.5"
                        >
                          {d.image ? (
                            <button
                              type="button"
                              onClick={() =>
                                setGallery({
                                  title: v.title || '(无标题)',
                                  urls: dishImgs,
                                  index: imgIndex >= 0 ? imgIndex : 0,
                                })
                              }
                              title="查看菜品图片"
                              className="h-11 w-11 shrink-0 overflow-hidden rounded-md"
                            >
                              <img
                                src={d.image}
                                alt={d.name}
                                className="h-full w-full object-cover"
                                loading="lazy"
                              />
                            </button>
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-surface-2 text-ink-3">
                              <Icon
                                name={v.category === 'travel' ? 'mountain' : 'bowl'}
                                className="h-4 w-4"
                                strokeWidth={1.5}
                              />
                            </div>
                          )}
                          <div className="min-w-0 flex-1 py-0.5">
                            <p className="break-words text-[12px] font-medium leading-snug text-ink">{d.name}</p>
                            {d.review && (
                              <p className="mt-0.5 break-words text-[11px] leading-snug text-ink-2">{d.review}</p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <button
                  onClick={() => void toggle(v)}
                  disabled={pending === v.id}
                  aria-pressed={!!v.visitedAt}
                  aria-label={v.visitedAt ? '取消点亮' : '点亮「我去过这里」'}
                  title={v.visitedAt ? `已点亮 · ${fmtDay(v.visitedAt)}（再点取消）` : '点亮「我去过这里」'}
                  className={`absolute right-1.5 top-1.5 z-[1] rounded-md border p-1 transition-colors disabled:opacity-40 ${
                    v.visitedAt
                      ? 'border-food/40 bg-food/10 text-food'
                      : 'border-line bg-surface text-ink-3 hover:border-food/40 hover:text-food'
                  }`}
                >
                  <Icon name="flag" className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <footer className="flex shrink-0 items-center justify-center gap-1 border-t border-line bg-surface px-4 py-2 text-[11px] text-ink-3">
          右上角旗帜标记「去过」· 点击图片可查看大图
        </footer>
      </aside>

      {gallery && (
        <div
          className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={gallery.title}
          onClick={() => setGallery(null)}
        >
          <div className="flex max-h-full w-full max-w-2xl flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center gap-2 text-white">
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{gallery.title}</span>
              <span className="shrink-0 text-[11px] tabular-nums text-white/70">
                {gallery.index + 1}/{gallery.urls.length}
              </span>
              <button
                type="button"
                onClick={() => setGallery(null)}
                aria-label="关闭图片"
                title="关闭"
                className="rounded-md p-1 text-white/80 transition-colors hover:bg-white/10 hover:text-white"
              >
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-0 items-center justify-center gap-2">
              {gallery.urls.length > 1 && (
                <button
                  type="button"
                  onClick={() => stepGallery(-1)}
                  aria-label="上一张"
                  className="shrink-0 rounded-full bg-white/10 p-2 text-white transition-colors hover:bg-white/20"
                >
                  <Icon name="chevronRight" className="h-5 w-5 rotate-180" />
                </button>
              )}
              <img
                src={gallery.urls[gallery.index]}
                alt={`${gallery.title} 图片 ${gallery.index + 1}`}
                className="max-h-[72vh] min-w-0 flex-1 rounded-lg object-contain"
              />
              {gallery.urls.length > 1 && (
                <button
                  type="button"
                  onClick={() => stepGallery(1)}
                  aria-label="下一张"
                  className="shrink-0 rounded-full bg-white/10 p-2 text-white transition-colors hover:bg-white/20"
                >
                  <Icon name="chevronRight" className="h-5 w-5" />
                </button>
              )}
            </div>
            {gallery.urls.length > 1 && (
              <div className="mt-2.5 flex justify-center gap-1.5 overflow-x-auto">
                {gallery.urls.map((url, i) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => setGallery((g) => (g ? { ...g, index: i } : g))}
                    aria-label={`第 ${i + 1} 张`}
                    className={`h-11 w-11 shrink-0 overflow-hidden rounded-md border-2 transition-opacity ${
                      i === gallery.index ? 'border-white' : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img src={url} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
