import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { addVideo, getAllCities, getVideoByUrl, seedCities } from '../db/videos';
import { compressImage, uploadRestaurantImage } from '../media/upload';
import { scheduleSync } from '../sync/cloud';
import type { CityRecord, DishItem } from '../db/schema';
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

interface DishRow {
  id: string;
  name: string;
  review: string;
  image: PickedImage | null;
}

function emptyDish(): DishRow {
  return { id: crypto.randomUUID(), name: '', review: '', image: null };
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
  const [dishes, setDishes] = useState<DishRow[]>(() => [emptyDish()]);
  const [imageBusyRow, setImageBusyRow] = useState('');
  const [imageError, setImageError] = useState('');
  const [stage, setStage] = useState<'idle' | 'upload' | 'save'>('idle');
  const [uploadDone, setUploadDone] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<string | null>(null);
  const dishesRef = useRef(dishes);

  const saving = stage !== 'idle';
  const imageBusy = imageBusyRow !== '';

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
    dishesRef.current = dishes;
  }, [dishes]);

  useEffect(() => {
    return () => {
      for (const row of dishesRef.current) {
        if (row.image) URL.revokeObjectURL(row.image.preview);
      }
    };
  }, []);

  const selectedDistrict = useMemo(
    () => districts.find((d) => d.code === districtCode) ?? null,
    [districts, districtCode],
  );
  const validDishRows = useMemo(() => dishes.filter((d) => d.name.trim()), [dishes]);
  const pendingImageCount = useMemo(
    () => validDishRows.filter((d) => d.image).length,
    [validDishRows],
  );
  const canSubmit = useMemo(
    () =>
      !!cityCode &&
      !!selectedDistrict &&
      !!name.trim() &&
      !!address.trim() &&
      validDishRows.length > 0 &&
      !saving &&
      !imageBusy,
    [cityCode, selectedDistrict, name, address, validDishRows.length, saving, imageBusy],
  );

  function updateDish(id: string, patch: Partial<Pick<DishRow, 'name' | 'review'>>) {
    setDishes((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  }

  function addDish() {
    setDishes((prev) => [...prev, emptyDish()]);
  }

  function removeDish(id: string) {
    if (dishesRef.current.length <= 1) return;
    const target = dishesRef.current.find((d) => d.id === id);
    setDishes((prev) => (prev.length <= 1 ? prev : prev.filter((d) => d.id !== id)));
    if (target?.image) URL.revokeObjectURL(target.image.preview);
  }

  function setDishImage(id: string, image: PickedImage | null) {
    if (!dishesRef.current.some((d) => d.id === id)) {
      if (image) URL.revokeObjectURL(image.preview);
      return;
    }
    const old = dishesRef.current.find((d) => d.id === id)?.image;
    setDishes((prev) => prev.map((d) => (d.id === id ? { ...d, image } : d)));
    if (old && old.id !== image?.id) URL.revokeObjectURL(old.preview);
  }

  function clearDishImage(id: string) {
    setDishImage(id, null);
    setImageError('');
  }

  function pickDishImage(id: string) {
    if (saving || imageBusy) return;
    uploadTargetRef.current = id;
    fileRef.current?.click();
  }

  async function onPickDishImage(file: File) {
    const rowId = uploadTargetRef.current;
    uploadTargetRef.current = null;
    if (!rowId) return;
    setImageError('');
    setImageBusyRow(rowId);
    try {
      const compressed = await compressImage(file);
      setDishImage(rowId, {
        id: crypto.randomUUID(),
        blob: compressed.blob,
        preview: URL.createObjectURL(compressed.blob),
        width: compressed.width,
        height: compressed.height,
      });
    } catch (err) {
      setImageError(err instanceof Error ? err.message : String(err));
    } finally {
      setImageBusyRow('');
    }
  }

  function clearDishRows() {
    for (const row of dishesRef.current) {
      if (row.image) URL.revokeObjectURL(row.image.preview);
    }
    setDishes([emptyDish()]);
    setImageError('');
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit || !selectedDistrict) return;
    const trimmedName = name.trim();
    const trimmedAddress = address.trim();
    const rows = dishes
      .filter((d) => d.name.trim())
      .map((d) => ({ ...d, name: d.name.trim(), review: d.review.trim() }));
    const url = manualUrl(cityCode, trimmedName, trimmedAddress);
    setMsg(null);
    if (await getVideoByUrl(url)) {
      setMsg({ ok: false, text: `「${trimmedName}」已存在（同城市、餐馆名与地址）` });
      return;
    }
    setStage(rows.some((r) => r.image) ? 'upload' : 'save');
    try {
      const dishesOut: DishItem[] = [];
      let imageCount = 0;
      if (rows.some((r) => r.image)) {
        setUploadDone(0);
        for (const row of rows) {
          let image: string | undefined;
          if (row.image) {
            image = await uploadRestaurantImage(row.image.blob);
            imageCount++;
            setUploadDone((n) => n + 1);
          }
          dishesOut.push({ name: row.name, review: row.review || undefined, image });
        }
        setStage('save');
      } else {
        for (const row of rows) {
          dishesOut.push({ name: row.name, review: row.review || undefined });
        }
      }
      const r = await addVideo({
        url,
        title: trimmedName,
        address: trimmedAddress,
        dishes: dishesOut,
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
      setMsg({
        ok: true,
        text: `已录入「${trimmedName}」（${dishesOut.length} 道菜${imageCount ? `、${imageCount} 张图` : ''}）`,
      });
      setName('');
      setAddress('');
      clearDishRows();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setStage('idle');
      setUploadDone(0);
    }
  }

  const submitLabel =
    stage === 'upload'
      ? `上传图片 ${uploadDone}/${pendingImageCount}…`
      : stage === 'save'
        ? '保存中…'
        : '保存记录';

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col gap-4 overflow-y-auto px-6 py-7">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <h1 className="text-[19px] font-semibold tracking-tight text-ink">手动录入</h1>
          <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-ink-3">
            填写城市、区县、详细地址与餐馆名称；特色菜按「菜品 / 评价 / 对应图片」逐行添加，保存后直接落到地图对应城市，放大后按区县分散显示。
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
            disabled={saving}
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
            disabled={saving}
            required
          />
        </label>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
              <Icon name="tag" className="h-3.5 w-3.5" />
              特色菜
            </span>
            <span className="text-[11px] text-ink-3">每行一道菜：菜品 / 评价 / 对应图片</span>
          </div>

          <div className="flex flex-col gap-2">
            {dishes.map((row, i) => (
              <div key={row.id} className="flex items-center gap-2">
                <input
                  value={row.name}
                  onChange={(e) => updateDish(row.id, { name: e.target.value })}
                  placeholder={`菜品 ${i + 1}，如：虾饺`}
                  aria-label={`第 ${i + 1} 行菜品`}
                  aria-required={i === 0}
                  className="kd-input min-w-0 flex-1 text-[12.5px]"
                  disabled={saving}
                />
                <input
                  value={row.review}
                  onChange={(e) => updateDish(row.id, { review: e.target.value })}
                  placeholder="评价，如：皮薄馅足"
                  aria-label={`第 ${i + 1} 行评价`}
                  className="kd-input min-w-0 flex-1 text-[12.5px]"
                  disabled={saving}
                />
                {row.image ? (
                  <div
                    className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-line"
                    title={`${row.image.width}×${row.image.height} · ${fmtKb(row.image.blob.size)}`}
                  >
                    <button
                      type="button"
                      onClick={() => pickDishImage(row.id)}
                      disabled={saving || imageBusy}
                      aria-label={`更换第 ${i + 1} 行菜品图片`}
                      title="点击更换图片"
                      className="h-full w-full disabled:opacity-50"
                    >
                      <img src={row.image.preview} alt={row.name || `菜品 ${i + 1} 图片`} className="h-full w-full object-cover" />
                    </button>
                    <button
                      type="button"
                      onClick={() => clearDishImage(row.id)}
                      disabled={saving}
                      aria-label={`移除第 ${i + 1} 行菜品图片`}
                      title="移除图片"
                      className="absolute right-0 top-0 rounded-bl bg-surface/90 p-0.5 text-ink-2 transition-colors hover:text-danger disabled:opacity-40"
                    >
                      <Icon name="close" className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => pickDishImage(row.id)}
                    disabled={saving || imageBusy}
                    aria-label={`添加第 ${i + 1} 行菜品图片`}
                    title="添加对应图片"
                    className="flex h-9 w-12 shrink-0 items-center justify-center gap-0.5 rounded-lg border border-dashed border-line bg-surface-2/40 text-[10px] text-ink-3 transition-colors hover:border-food/50 hover:text-food disabled:opacity-50"
                  >
                    {imageBusyRow === row.id ? (
                      <span>压缩中</span>
                    ) : (
                      <>
                        <Icon name="upload" className="h-3.5 w-3.5" strokeWidth={1.6} />
                        <span>图片</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => removeDish(row.id)}
                  disabled={saving || dishes.length <= 1}
                  aria-label={`删除第 ${i + 1} 行`}
                  title="删除这一行"
                  className="shrink-0 rounded-md p-1.5 text-ink-3 transition-colors hover:bg-surface-2 hover:text-danger disabled:opacity-30"
                >
                  <Icon name="close" className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div>
            <button
              type="button"
              onClick={addDish}
              disabled={saving}
              className="flex items-center gap-1 rounded-lg border border-dashed border-line-2 px-2.5 py-1.5 text-[12px] text-ink-2 transition-colors hover:border-food/50 hover:text-food disabled:opacity-40"
            >
              <Icon name="plus" className="h-3.5 w-3.5" />
              增加一行
            </button>
          </div>
          <div className="text-[11.5px] leading-relaxed text-ink-3">
            <p>菜品必填，评价与图片可留空；图片支持 JPG / PNG / WebP，选择后自动压缩并在保存时上传。</p>
            {imageError && <p className="mt-1 text-danger">{imageError}</p>}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void onPickDishImage(file);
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
