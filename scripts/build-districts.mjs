// 生成 src/data/districts.json：城市 code → 下辖区县 [adcode, 全称, lng, lat]
// 数据源与城市库同源（阿里 DataV.GeoAtlas）：
//   https://geo.datav.aliyun.com/areas_v3/bound/{adcode}_full.json  返回该单位的县级下级
//
// 口径：
//  - 地级市 / 自治州 / 直辖市 / 港澳：取 _full 的县级单位（properties.centroid 优先，退回 center）
//  - 县级市（本身已在城市库中且父级也是城市库里的城市）：自身就是县级单位，不再请求，直接以自己为「区县」
//  - 东莞 / 中山 / 儋州 / 嘉峪关等不设区县的直筒子市、港澳外无下级或接口 404 的：退回自身
//
// 原始响应（只保留县级属性，不存几何）缓存到 scripts/.districts_raw/，重跑不再打网络。
// 用法：node scripts/build-districts.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const R = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(R, 'src', 'data', 'districts.json');
const RAW_DIR = join(R, 'scripts', '.districts_raw');
const BASE = 'https://geo.datav.aliyun.com/areas_v3/bound';

const cities = JSON.parse(readFileSync(join(R, 'src', 'data', 'cities.json'), 'utf8'));
const rawRows = JSON.parse(readFileSync(join(R, 'scripts', '.cities_raw.json'), 'utf8')).rows;
const rawByCode = new Map(rawRows.map(([code, full, , , parent]) => [code, { full, parent }]));
const cityCodes = new Set(cities.map((c) => c.code));

mkdirSync(RAW_DIR, { recursive: true });

const round = (n) => Math.round(n * 10000) / 10000;

async function fetchDistricts(code) {
  const cache = join(RAW_DIR, `${code}.json`);
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));

  let res;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      res = await fetch(`${BASE}/${code}_full.json`);
      if (res.ok || res.status === 404) break;
      throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (attempt === 3) throw new Error(`${code} 请求失败：${err instanceof Error ? err.message : String(err)}`);
      await new Promise((r) => setTimeout(r, attempt * 600));
    }
  }

  let rows = null;
  if (res.ok) {
    const json = await res.json();
    rows = (json.features ?? [])
      .map((f) => {
        const p = f.properties ?? {};
        const pt = p.centroid ?? p.center;
        if (!/^\d{6}$/.test(String(p.adcode)) || !p.name || !Array.isArray(pt)) return null;
        return [String(p.adcode), String(p.name), round(Number(pt[0])), round(Number(pt[1]))];
      })
      .filter(Boolean);
    if (!rows.length) rows = null;
  }
  writeFileSync(cache, JSON.stringify(rows));
  return rows;
}

const selfRow = (c) => {
  const full = rawByCode.get(c.code)?.full ?? c.name;
  return [[c.code, full, round(c.lng), round(c.lat)]];
};

const out = {};
const fallbacks = [];
const queue = [];

for (const c of cities) {
  const parent = rawByCode.get(c.code)?.parent ?? '';
  if (parent && cityCodes.has(parent)) {
    // 县级市：父级也在城市库里，自己就是县级单位
    out[c.code] = selfRow(c);
  } else {
    queue.push(c);
  }
}

async function worker() {
  while (queue.length) {
    const c = queue.shift();
    const rows = await fetchDistricts(c.code);
    if (rows?.length) out[c.code] = rows;
    else {
      out[c.code] = selfRow(c);
      fallbacks.push(`${c.name}(${c.code})`);
    }
    if (Object.keys(out).length % 50 === 0) {
      console.log(`已处理 ${Object.keys(out).length}/${cities.length}`);
    }
  }
}

await Promise.all(Array.from({ length: 5 }, worker));

const ordered = {};
for (const c of cities) ordered[c.code] = out[c.code];

const text = `{\n${Object.entries(ordered)
  .map(([code, rows]) => `  ${JSON.stringify(code)}: ${JSON.stringify(rows)}`)
  .join(',\n')}\n}\n`;
writeFileSync(OUT, text);

const total = Object.values(ordered).reduce((n, rows) => n + rows.length, 0);
console.log(`城市 ${Object.keys(ordered).length} 个 · 区县 ${total} 条`);
console.log(`无下级、以自身兜底的城市 ${fallbacks.length} 个：${fallbacks.slice(0, 30).join('、')}${fallbacks.length > 30 ? ' …' : ''}`);
console.log(`${OUT}  ${(Buffer.byteLength(text) / 1024).toFixed(0)}KB`);
