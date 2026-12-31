import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { clearDemoData, loadDemoData, DEMO_PREFIX } from './demo';
import { getRanking, listVideos } from './videos';

describe('示例数据（5 条广州手动录入记录）', () => {
  it('载入幂等：重复载入不新增；清空后归零', async () => {
    const n1 = await loadDemoData();
    expect(n1).toBe(5);
    const n2 = await loadDemoData();
    expect(n2).toBe(0); // url 已存在全部跳过

    const cleared = await clearDemoData();
    expect(cleared).toBe(5);
    expect((await listVideos()).length).toBe(0);
  });

  it('新格式：全部在广州、带区县/地址/特色菜，榜单只有广州', async () => {
    await loadDemoData();
    const all = await listVideos();
    expect(all).toHaveLength(5);
    for (const v of all) {
      expect(v.cityCode).toBe('440100');
      expect(v.category).toBe('food');
      expect(v.categorySource).toBe('manual');
      expect(v.title).toBeTruthy();
      expect(v.dishes?.length).toBeGreaterThan(0);
      for (const d of v.dishes ?? []) {
        expect(d.name).toBeTruthy();
        expect(d.review).toBeTruthy();
      }
      expect(v.address).toBeTruthy();
      expect(v.district).toBeTruthy();
      expect(v.districtCode).toMatch(/^4401\d{2}$/);
    }
    // 覆盖 5 个不同区县，地图放大后可分散显示
    expect(new Set(all.map((v) => v.districtCode)).size).toBe(5);

    const ranking = await getRanking();
    expect(ranking).toHaveLength(1);
    expect(ranking[0]).toMatchObject({
      cityCode: '440100',
      foodCount: 5,
      travelCount: 0,
      total: 5,
      score: 15,
    });
    await clearDemoData();
  });

  it('示例 url 均带 demo 前缀，不会混入真实数据', async () => {
    await loadDemoData();
    const all = await listVideos();
    expect(all.every((v) => v.url.startsWith(DEMO_PREFIX))).toBe(true);
    await clearDemoData();
  });
});
