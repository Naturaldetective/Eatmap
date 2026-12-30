import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { addVideo, getAllCities, getVideoByUrl, seedCities } from '../db/videos';
import { compressImage, uploadRestaurantImage } from '../media/upload';
import { scheduleSync } from '../sync/cloud';
import type { CityRecord } from '../db/schema';
import Icon from '../ui/Icon';

/** 手动录入的唯一地址：同城 + 同餐馆名 + 同地址视为同一条记录 */
function manualUrl(cityCode: string, name: string, address: string): string {
  return `manual://${cityCode}/${encodeURIComponent(name)}/${encodeURIComponent(address)}`;
}

interface PickedImage {
  blob: Blob;
  preview: string;
  width: number;
  height: number;
}

function fmtKb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function ImportPage() {
  const [cities, setCities] = useState<CityRecord[]>([]);
  const [cityCode, setCityCode] = useState('');
  const [address, setAddress] = useState('');
  const [name, setName] = useState('');
  const [dish, setDish] = useState('');
  const [image, setImage] = useState<PickedImage | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState('');
  const [stage, setStage] = useState<'idle' | 'upload' | 'save'>('idle');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const saving = stage !== 'idle';

  useEffect(() => {
    seedCities()
      .catch(() => {})
      .then(getAllCities)
      .then((rows) => setCities([...rows].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))))
      .catch(() => setCities([]));
  }, []);

  useEffect(() => {
    return () => {
      if (image?.preview) URL.revokeObjectURL(image.preview);
    };
  }, [image]);

  const canSubmit = useMemo(
    () => !!cityCode && !!name.trim() && !!address.trim() && !!dish.trim() && !saving && !imageBusy,
    [cityCode, name, address, dish, saving, imageBusy],
  );

  async function onPickImage(f: File) {
    setImageError('');
    setImageBusy(true);
    try {
      const compressed = await compressImage(f);
      setImage({
        blob: compressed.blob,
        preview: URL.createObjectURL(compressed.blob),
        width: compressed.width,
        height: compressed.height,
      });
    } catch (err) {
      setImageError(err instanceof Error ? err.message : String(err));
    } finally {
      setImageBusy(false);
    }
  }

  function clearImage() {
    setImage(null);
    setImageError('');
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    const trimmedName = name.trim();
    const trimmedAddress = address.trim();
    const trimmedDish = dish.trim();
    const url = manualUrl(cityCode, trimmedName, trimmedAddress);
    setMsg(null);
    if (await getVideoByUrl(url)) {
      setMsg({ ok: false, text: `「${trimmedName}」已存在（同城市、餐馆名与地址）` });
      return;
    }
    setStage(image ? 'upload' : 'save');
    try {
      let cover: string | undefined;
      if (image) {
        cover = await uploadRestaurantImage(image.blob);
        setStage('save');
      }
      const r = await addVideo({
        url,
        platform: 'manual',
        title: trimmedName,
        address: trimmedAddress,
        desc: trimmedDish,
        cover,
        category: 'food',
        categorySource: 'manual',
        cityCode,
        geoConfidence: 1,
      });
      if (!r.ok) {
        setMsg({ ok: false, text: `「${trimmedName}」已存在（同城市、餐馆名与地址）` });
        return;
      }
      scheduleSync();
      setMsg({ ok: true, text: `已录入「${trimmedName}」` });
      setName('');
      setAddress('');
      setDish('');
      setImage(null);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setStage('idle');
    }
  }

  const submitLabel = stage === 'upload' ? '上传图片中…' : stage === 'save' ? '保存中…' : '保存记录';

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col gap-4 overflow-y-auto px-6 py-7">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <h1 className="text-[19px] font-semibold tracking-tight text-ink">手动录入</h1>
          <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-ink-3">
            填写城市、详细地址、餐馆名称与特色菜，可选上传一张餐馆图片；保存后记录会直接落到地图对应城市。
          </p>
        </div>
        <span className="kd-label shrink-0">{cities.length} 个城市词典</span>
      </div>

      <form onSubmit={(e) => void onSubmit(e)} className="kd-card flex flex-col gap-3.5 p-4">
        <label className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
            <Icon name="pin" className="h-3.5 w-3.5" />
            城市
          </span>
          <select
            value={cityCode}
            onChange={(e) => setCityCode(e.target.value)}
            className="kd-input w-full text-[13px]"
            required
          >
            <option value="">请选择城市</option>
            {cities.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}（{c.province}）
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
            <Icon name="pin" className="h-3.5 w-3.5" />
            详细地址
          </span>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="例如：成都市武侯区玉林南路 10 号"
            className="kd-input w-full text-[13px]"
            required
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
            <Icon name="bowl" className="h-3.5 w-3.5" />
            餐馆名称
          </span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：玉林串串香"
            className="kd-input w-full text-[13px]"
            required
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
            <Icon name="tag" className="h-3.5 w-3.5" />
            特色菜
          </span>
          <textarea
            value={dish}
            onChange={(e) => setDish(e.target.value)}
            rows={3}
            placeholder="例如：牛肉串串、冒脑花、冰粉"
            className="kd-input w-full resize-y text-[13px] leading-relaxed"
            required
          />
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
            <Icon name="upload" className="h-3.5 w-3.5" />
            餐馆图片（可选）
          </span>
          <div className="flex items-center gap-3">
            {image ? (
              <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-lg border border-line">
                <img src={image.preview} alt="餐馆图片预览" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={clearImage}
                  disabled={saving}
                  aria-label="移除图片"
                  title="移除图片"
                  className="absolute right-1 top-1 rounded-md border border-line bg-surface/95 p-1 text-ink-2 transition-colors hover:text-danger disabled:opacity-40"
                >
                  <Icon name="close" className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={imageBusy || saving}
                className="flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-surface-2/40 text-ink-3 transition-colors hover:border-food/50 hover:text-food disabled:opacity-50"
              >
                <Icon name="upload" className="h-5 w-5" strokeWidth={1.5} />
                <span className="text-[11px]">{imageBusy ? '压缩中…' : '选择图片'}</span>
              </button>
            )}
            <div className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-ink-3">
              {image ? (
                <>
                  <p>
                    已压缩为 <span className="tabular-nums text-ink-2">{fmtKb(image.blob.size)}</span>（
                    <span className="tabular-nums">
                      {image.width}×{image.height}
                    </span>
                    ）
                  </p>
                  <p>保存时上传到 Vercel Blob，并随记录同步。</p>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={imageBusy || saving}
                    className="mt-1 text-food underline decoration-line-2 underline-offset-2 disabled:opacity-40"
                  >
                    重新选择
                  </button>
                </>
              ) : (
                <p>支持 JPG / PNG / WebP，选择后会自动压缩再上传。</p>
              )}
              {imageError && <p className="mt-1 text-danger">{imageError}</p>}
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onPickImage(f);
              e.target.value = '';
            }}
          />
        </div>

        <div className="flex items-center gap-2">
          <button type="submit" disabled={!canSubmit} className="kd-btn kd-btn-primary">
            <Icon name="plus" className="h-3.5 w-3.5" />
            {submitLabel}
          </button>
          {msg && (
            <span className={`flex items-center gap-1.5 text-[12.5px] ${msg.ok ? 'text-travel' : 'text-danger'}`}>
              <Icon name={msg.ok ? 'check' : 'alert'} className="h-3.5 w-3.5" />
              {msg.text}
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
