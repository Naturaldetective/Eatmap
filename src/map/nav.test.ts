import { describe, expect, it } from 'vitest';
import { amapSearchUrl } from './nav';

describe('高德导航链接', () => {
  it('地址优先，带城市参数并唤起高德', () => {
    const u = new URL(amapSearchUrl({ address: '成都市武侯区玉林南路 10 号', name: '玉林串串香', city: '成都' })!);
    expect(u.origin + u.pathname).toBe('https://uri.amap.com/search');
    expect(u.searchParams.get('keyword')).toBe('成都市武侯区玉林南路 10 号');
    expect(u.searchParams.get('city')).toBe('成都');
    expect(u.searchParams.get('callnative')).toBe('1');
  });

  it('没有地址时退回餐馆名', () => {
    const u = new URL(amapSearchUrl({ name: '玉林串串香' })!);
    expect(u.searchParams.get('keyword')).toBe('玉林串串香');
    expect(u.searchParams.has('city')).toBe(false);
  });

  it('地址和名称都没有时不生成链接', () => {
    expect(amapSearchUrl({})).toBeNull();
    expect(amapSearchUrl({ address: '   ' })).toBeNull();
  });
});
