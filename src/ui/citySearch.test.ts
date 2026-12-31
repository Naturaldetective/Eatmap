import { describe, expect, it } from 'vitest';
import type { CityRecord } from '../db/schema';
import { filterCities } from './citySearch';

const cities: CityRecord[] = [
  { code: '110000', name: '北京', province: '北京市', lng: 0, lat: 0, aliases: ['帝都', '京城'] },
  { code: '510100', name: '成都', province: '四川省', lng: 0, lat: 0, aliases: ['蓉城', '天府'] },
  { code: '510700', name: '绵阳', province: '四川省', lng: 0, lat: 0, aliases: ['科技城'] },
  { code: '330100', name: '杭州', province: '浙江省', lng: 0, lat: 0, aliases: ['杭城'] },
];

describe('filterCities', () => {
  it('空查询返回全部城市并保持原顺序', () => {
    expect(filterCities(cities, '  ').map((c) => c.name)).toEqual(['北京', '成都', '绵阳', '杭州']);
  });

  it('按城市名精确/前缀命中并优先排序', () => {
    expect(filterCities(cities, '成').map((c) => c.name)).toEqual(['成都']);
    expect(filterCities(cities, '成都').map((c) => c.name)).toEqual(['成都']);
    expect(filterCities(cities, '成都市').map((c) => c.name)).toEqual(['成都']);
  });

  it('支持省份过滤', () => {
    expect(filterCities(cities, '四川').map((c) => c.name)).toEqual(['成都', '绵阳']);
    expect(filterCities(cities, '四川省').map((c) => c.name)).toEqual(['成都', '绵阳']);
  });

  it('支持别名过滤', () => {
    expect(filterCities(cities, '蓉城').map((c) => c.name)).toEqual(['成都']);
    expect(filterCities(cities, '帝都').map((c) => c.name)).toEqual(['北京']);
  });

  it('无匹配时返回空数组', () => {
    expect(filterCities(cities, '不存在的地方')).toEqual([]);
  });
});
