import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { addVideo, getAllCities, getVideoByUrl, seedCities } from '../db/videos';
import { compressImage, uploadRestaurantImage } from '../media/upload';
import { scheduleSync } from '../sync/cloud';
import type { CityRecord } from '../db/schema';
import { getDistrictsOfCity } from '../db/districts';
import type { DistrictRecord } from '../db/districts';
import Icon from '../ui/Icon';
import CityPicker from '../ui/CityPicker';
import DistrictPicker from '../ui/DistrictPicker';

/** 手动录入的唯一地址：同城 + 同餐馆名 + 同地址视为同一条记录 */
function manualUrl(cityCode: string, name: string, address: string): string {
  return `manual://${cityCode}/${encodeURIComponent(name)}/${encodeURIComponent(address)}`;
}

interface PickedImage {
  id: string;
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
  const [districts, setDistricts] = useState<DistrictRecord[]>([]);
  const [districtCode, setDistrictCode] = useState('');
  const [districtLoading, setDistrictLoading] = useState(false);
  const [address, setAddress] = useState('');
  const [name, setName] = useState('');
  const [dish, setDish] = useState('');
  const [images, setImages] = useState<PickedImage[]>([]);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState('');
  const [stage, setStage] = useState<'idle' | 'upload' | 'save'>('idle');
  const [uploadDone, setUploadDone] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imagesRef = useRef(images);

  const saving = stage !== 'idle';

  useEffect(() => {
    seedCities()
      .catch(() => {})
      .then(getAllCities)
      .then((rows) => setCities([...rows].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))))
      .catch(() => setCities([]));
  }, []);

  useEffect(() => {
    let alive = true;
    if (!cityCode) {
      setDistricts([]);
      setDistrictCode('');
      setDistrictLoading(false);
      return;
    }
    setDistrictLoading(true);
    setDistricts([]);
    getDistrictsOfCity(cityCode)
      .then((list) => {
        if (!alive) return;
        setDistricts(list);
        if (list.length === 1) setDistrictCode(list[0].code);
      })
      .catch(() => {
        if (alive) setDistricts([]);
      })
      .finally(() => {
        if (alive) setDistrictLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [cityCode]);

  useEffect(() => {
    imagesRef.current = images;
  }, [images]);

  useEffect(() => {
    return () => {
      for (const img of imagesRef.current) URL.revokeObjectURL(img.preview);
    };
  }, []);

  const totalBytes = useMemo(() => images.reduce((sum, img) => sum + img.blob.size, 0), [images]);
  const selectedDistrict = useMemo(
    () => districts.find((d) => d.code === districtCode) ?? null,
    [districts, districtCode],
  );
  const canSubmit = useMemo(
    () =>
      !!cityCode &&
      !!selectedDistrict &&
      !!name.trim() &&
      !!address.trim() &&
      !!dish.trim() &&
      !saving &&
      !imageBusy,
    [cityCode, selectedDistrict, name, address, dish, saving, imageBusy],
  );

  async function onPickImages(files: File[]) {
    if (!files.length) return;
    setImageError('');
    setImageBusy(true);
    const added: PickedImage[] = [];
    const errors: string[] = [];
    try {
      for (const f of files) {
        try {
          const compressed = await compressImage(f);
          added.push({
            id: crypto.randomUUID(),
            blob: compressed.blob,
            preview: URL.createObjectURL(compressed.blob),
            width: compressed.width,
            height: compressed.height,
          });
        } catch (err) {
          errors.push(`${f.name}：${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (added.length) setImages((prev) => [...prev, ...added]);
      if (errors.length) setImageError(errors.join('；'));
    } finally {
      setImageBusy(false);
    }
  }

  function removeImage(id: string) {
    setImages((prev) => {
      const target = prev.find((img) => img.id === id);
      if (target) URL.revokeObjectURL(target.preview);
      return prev.filter((img) => img.id !== id);
    });
    setImageError('');
  }

  function clearImages() {
    for (const img of images) URL.revokeObjectURL(img.preview);
    setImages([]);
    setImageError('');
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit || !selectedDistrict) return;
    const trimmedName = name.trim();
    const trimmedAddress = address.trim();
    const trimmedDish = dish.trim();
    const url = manualUrl(cityCode, trimmedName, trimmedAddress);
    setMsg(null);
    if (await getVideoByUrl(url)) {
      setMsg({ ok: false, text: `「${trimmedName}」已存在（同城市、餐馆名与地址）` });
      return;
    }
    setStage(images.length ? 'upload' : 'save');
    try {
      const urls: string[] = [];
      if (images.length) {
        setUploadDone(0);
        for (const img of images) {
          urls.push(await uploadRestaurantImage(img.blob));
          setUploadDone((n) => n + 1);
        }
        setStage('save');
      }
      const r = await addVideo({
        url,
        title: trimmedName,
        address: trimmedAddress,
        desc: trimmedDish,
        cover: urls[0],
        images: urls.length ? urls : undefined,
        district: selectedDistrict.name,
        districtCode: selectedDistrict.code,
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
      setMsg({ ok: true, text: `已录入「${trimmedName}」${urls.length ? `（${urls.length} 张图片）` : ''}` });
      setName('');
      setAddress('');
      setDish('');
      clearImages();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setStage('idle');
      setUploadDone(0);
    }
  }

  const submitLabel =
    stage === 'upload'
      ? `上传图片 ${uploadDone}/${images.length}…`
      : stage === 'save'
        ? '保存中…'
        : '保存记录';

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col gap-4 overflow-y-auto px-6 py-7">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <h1 className="text-[19px] font-semibold tracking-tight text-ink">手动录入</h1>
          <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-ink-3">
            填写城市、区县、详细地址、餐馆名称与特色菜，可选上传多张餐馆图片；保存后记录会直接落到地图对应城市，放大后按区县分散显示。
          </p>
        </div>
        <span className="kd-label shrink-0">{cities.length} 个城市词典</span>
      </div>

      <form onSubmit={(e) => void onSubmit(e)} className="kd-card flex flex-col gap-3.5 p-4">
        <CityPicker
          cities={cities}
          value={cityCode}
          onChange={(code) => {
            setCityCode(code);
            setDistrictCode('');
          }}
          disabled={saving}
        />

        <DistrictPicker
          key={cityCode}
          districts={districts}
          value={districtCode}
          onChange={setDistrictCode}
          citySelected={!!cityCode}
          loading={districtLoading}
          disabled={saving}
        />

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
            餐馆图片（可选，支持多张）
          </span>
          <div className="flex flex-wrap items-start gap-2">
            {images.map((img, i) => (
              <div
                key={img.id}
                className="relative h-24 w-24 shrink-0 overflow-hidden rounded-lg border border-line"
                title={`${img.width}×${img.height} · ${fmtKb(img.blob.size)}`}
              >
                <img src={img.preview} alt={`餐馆图片 ${i + 1}`} className="h-full w-full object-cover" />
                {i === 0 && (
                  <span className="absolute bottom-1 left-1 rounded bg-ink/70 px-1.5 py-0.5 text-[10px] text-white">
                    封面
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removeImage(img.id)}
                  disabled={saving}
                  aria-label="移除图片"
                  title="移除图片"
                  className="absolute right-1 top-1 rounded-md border border-line bg-surface/95 p-1 text-ink-2 transition-colors hover:text-danger disabled:opacity-40"
                >
                  <Icon name="close" className="h-3 w-3" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={imageBusy || saving}
              className="flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-surface-2/40 text-ink-3 transition-colors hover:border-food/50 hover:text-food disabled:opacity-50"
            >
              <Icon name="upload" className="h-5 w-5" strokeWidth={1.5} />
              <span className="text-[11px]">
                {imageBusy ? '压缩中…' : images.length ? '继续添加' : '选择图片'}
              </span>
            </button>
          </div>
          <div className="text-[11.5px] leading-relaxed text-ink-3">
            {images.length ? (
              <>
                <p>
                  已选 <span className="tabular-nums text-ink-2">{images.length}</span> 张，压缩后共{' '}
                  <span className="tabular-nums text-ink-2">{fmtKb(totalBytes)}</span>，第一张作为封面。
                </p>
                <p>保存时逐张上传到 Vercel Blob，并随记录同步。</p>
                <button
                  type="button"
                  onClick={clearImages}
                  disabled={saving}
                  className="mt-1 text-danger underline decoration-line-2 underline-offset-2 disabled:opacity-40"
                >
                  清空全部图片
                </button>
              </>
            ) : (
              <p>支持 JPG / PNG / WebP，可一次多选或分批添加；选择后会自动压缩再上传。</p>
            )}
            {imageError && <p className="mt-1 text-danger">{imageError}</p>}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) void onPickImages(files);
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
