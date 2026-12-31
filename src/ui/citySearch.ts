import type { CityRecord } from '../db/schema';

/** 按城市名、省份、别名过滤，名称命中优先于省份/别名，同级保持原有顺序 */
export function filterCities(cities: CityRecord[], rawQuery: string): CityRecord[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return cities;
  const nameQ = q.length > 1 && (q.endsWith('市') || q.endsWith('省')) ? q.slice(0, -1) : q;
  const hits: { city: CityRecord; rank: number; order: number }[] = [];

  cities.forEach((city, order) => {
    const name = city.name.toLowerCase();
    const province = city.province.toLowerCase();
    const aliases = (city.aliases ?? []).map((a) => a.toLowerCase());
    let rank = -1;
    if (name === q || name === nameQ) rank = 0;
    else if (name.startsWith(q) || name.startsWith(nameQ)) rank = 1;
    else if (name.includes(q) || name.includes(nameQ)) rank = 2;
    else if (province.includes(q) || province.includes(nameQ)) rank = 3;
    else if (aliases.some((a) => a.includes(q) || a.includes(nameQ))) rank = 4;
    if (rank >= 0) hits.push({ city, rank, order });
  });

  hits.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return hits.map((h) => h.city);
}
