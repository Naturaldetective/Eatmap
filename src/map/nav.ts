export interface NavTarget {
  address?: string;
  name?: string;
  city?: string;
}

/** 高德地图搜索页：移动端会尝试唤起高德 App，失败则落网页 */
export function amapSearchUrl(target: NavTarget): string | null {
  const keyword = target.address?.trim() || target.name?.trim() || '';
  if (!keyword) return null;
  const params = new URLSearchParams({
    keyword,
    view: 'map',
    coordinate: 'gaode',
    callnative: '1',
    src: 'eatmap',
  });
  if (target.city?.trim()) params.set('city', target.city.trim());
  return `https://uri.amap.com/search?${params.toString()}`;
}
