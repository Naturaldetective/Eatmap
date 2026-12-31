/** 区县数据：[adcode, 全称, 经度, 纬度]，坐标取自 DataV.GeoAtlas 县级 centroid/center */
export type DistrictTuple = [code: string, name: string, lng: number, lat: number];
export type DistrictMap = Record<string, DistrictTuple[]>;

export interface DistrictRecord {
  code: string;
  name: string;
  lng: number;
  lat: number;
  cityCode: string;
}

/** 区县坐标表约 140KB，只在录入页/数据页/地图放大到区县级时动态加载 */
let mapPromise: Promise<DistrictMap> | null = null;

export function loadDistrictMap(): Promise<DistrictMap> {
  mapPromise ??= import('../data/districts.json')
    .then((m) => m.default as unknown as DistrictMap)
    .catch((err: unknown) => {
      mapPromise = null;
      throw err;
    });
  return mapPromise;
}

export async function getDistrictsOfCity(cityCode: string): Promise<DistrictRecord[]> {
  if (!cityCode) return [];
  const map = await loadDistrictMap();
  return (map[cityCode] ?? []).map(([code, name, lng, lat]) => ({ code, name, lng, lat, cityCode }));
}
