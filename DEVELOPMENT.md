# Eatmap 开发说明

> 手动录入餐馆（城市 + 区县）→ 按城市聚合到地图气泡、放大后按区县分散 → 推荐榜单 / 旅记点亮；本地 IndexedDB 为主存储，单租户云端快照自动同步。

## 1. 页面与路由

| 路由 | 页面 | 说明 |
| --- | --- | --- |
| `/` | 地图 | 城市气泡、放大后区县气泡、筛选/搜索、城市抽屉（天气 + 条目列表 + 菜品/评价/图片展示 + 图片灯箱 + 高德导航 + 点亮） |
| `/import` | 手动录入 | 城市（可搜索）、区县、详细地址、餐馆名称、特色菜行（菜品 / 评价 / 对应图片，可增删行） |
| `/ranking` | 榜单 | 按城市聚合得分排行，点击跳地图并定位 |
| `/journal` | 旅记 | 行政区划色块地图，点亮过的城市高亮，右侧面板列出已点亮条目 |
| `/data` | 数据管理 | 同步状态卡片、JSON 导入导出、示例数据、条目编辑/删除 |

## 2. 数据层（`src/db/`）

IndexedDB `eatmap`，当前 `DB_VERSION = 2`：

| 表 | key | 说明 |
| --- | --- | --- |
| `videos` | `id` | 餐馆记录；唯一索引 `by-url`，另有 `by-city` / `by-category` / `by-parsedAt` |
| `cities` | `code` | 743 城词典，启动时从 `src/data/cities.json` 幂等灌入 |
| `tombstones` | `id` | 删除标记，防止云上旧快照把已删记录复活，90 天过期清理 |
| `syncMeta` | `id` (`'state'`) | 同步游标：`rev` / 时间戳 / 最近推送指纹 |

`VideoRecord` 核心字段：

```ts
id, url, title, desc?, address?,
dishes?: { name, review?, image? }[],  // 特色菜明细：菜品 / 评价 / 对应图片（手动录入新格式）
cover?, images?,            // 旧版餐馆图片兼容字段；新记录图片挂在 dishes[].image
category, categorySource, cityCode, geoConfidence?,
district?, districtCode?,  // 区县全称 / adcode；手动录入必填，旧记录可为空
parsedAt, updatedAt?, note?, visitedAt?
```

- 所有 IndexedDB 访问经 `src/db/`；跨表事务集中在 `sync.ts`。
- 手动录入地址为 `manual://<cityCode>/<encodeURIComponent(name)>/<encodeURIComponent(address)>`，用于同城同名同地址查重。
- 派生数据不落库：`countByCity`、`countByDistrict`、`getRanking`（`food*3 + travel*1`）、`visitedCitiesOf`（`visitedAt` 派生城市去过）。
- `imagesOf(v)` 读取旧版餐馆图片（`images` 优先，否则退回 `[cover]`）；`dishImagesOf(v)` 读取 `dishes[].image`。
- 导出/导入 JSON：`exportVideos` / `importVideos(strategy: 'skip' | 'overwrite')`。

## 3. 菜品图片上传（`src/media/` + `api/media.ts` + `server/mediaCore.ts`）

1. 特色菜每行配一个图片选择按钮；图片经 `compressImage` 转为最长边 1280px 的 JPEG（目标 ≤ 600KB），可在提交前更换或移除。
2. 提交时逐行上传有图的菜品：`uploadRestaurantImage` → `POST /api/media` multipart 字段 `file`。
3. 服务端校验类型（JPG/PNG/WebP/GIF）、非空、单张 ≤ 2MB，写入私有 Blob `images/<uuid>.<ext>`，返回 `/api/media?key=images%2F...`。
4. 记录保存 `dishes` 数组（`{ name, review?, image? }`），随同步快照原样往返；旧记录的 `images` / `cover` 保留兼容读取。
5. 读取走 `GET /api/media?key=...` 代理私有 Blob，返回长缓存 + `nosniff`。

图片 URL 本身只是本站代理路径，不包含 Blob 凭据。

## 4. 导航（`src/map/nav.ts`）

`amapSearchUrl({ address, name, city })`：优先用详细地址（没有地址退回餐馆名）拼接

```
https://uri.amap.com/search?keyword=...&city=...&view=map&coordinate=gaode&callnative=1&src=eatmap
```

移动端尝试唤起高德 App，否则打开高德网页搜索。地图抽屉、数据页操作区、旅记已点亮条目均复用此函数。

## 5. 云端同步（单租户）

- 服务端纯逻辑：`server/syncCore.ts`；Vercel 适配：`api/data.ts`（Vercel Blob 私有读写，固定 key `state.json`）。
- 快照格式：`{ app:'eatmap', version:1, rev, updatedAt, videos, deleted }`。
- 接口：
  - `GET /api/data` → `{ ok:true, state }`，`state` 为 `null` 表示云端还没有快照。
  - `PUT /api/data?baseRev=<n>` → 服务端校验体大小（默认 4MiB）与快照结构；`rev === baseRev` 才写入并 `rev+1`，否则 409 返回当前快照供客户端合并重试。
- 浏览器侧：`src/sync/cloud.ts`
  - `syncNow`：拉取 → `mergeState` 合并 → 落库 → 清理过期 tombstone → 必要时全量推回；`scheduleSync` 防抖 1.5s 推送；`startAutoSync` 在 App 启动、窗口 focus、页面隐藏时触发。
  - 本地指纹 `条数:tombstone数:最大时间戳` 一致则跳过 PUT。
- 合并规则（`src/sync/merge.ts`）：按 `id` 取时间新者，按 `url` 再去重；同 `url` 的落败 id 落 tombstone；删除标记按 `deletedAt >= 记录时间` 压制；`visitedAt` 作为记录字段随记录走，不单开同步通道。
- 单租户没有口令/空间概念：整站共用一个固定云端快照，无 CORS/跨域、无 DELETE/迁移接口。

## 6. 页面要点

- 地图：Leaflet 气泡聚类（大小按条数，颜色按吃/玩比例）；缩放 < 10 按城市聚合，达到 `DISTRICT_ZOOM = 10` 后切换为区县气泡（坐标来自 `src/data/districts.json`，同区县合并、未填/未匹配区县退回城市中心并标「未分区」）；底部筛选与搜索；选中城市打开 `CityDrawer`。
- 区县数据：`scripts/build-districts.mjs` 从 DataV.GeoAtlas 拉取县级 centroid/center 生成 `districts.json`（743 城 / 3248 条，仅一个下级区县的城市用自身兜底）；`src/db/districts.ts` 动态加载。
- 城市抽屉：顶部城市信息与筛选；天气条；条目卡（名称、分类/日期/点亮日期、地址 + 「到这里去」、右上角旗帜点亮）；新记录按行展示菜品、评价与对应图片，点击图片打开灯箱（多图支持箭头、缩略图、Esc）；旧记录兼容显示顶部缩略图与 `特色菜：desc`。
- 旅记：`src/journal/adcode.ts` 将城市 code 映射到 GeoJSON 色块 adcode，`JournalMap` 渲染 370 块 + 34 条省界；点亮集合由 `visitedAt` 派生；抽屉列出已点亮条目与导航入口。
- 天气：`src/weather/` 调 Open-Meteo，点击城市懒加载 + 本地缓存 + 失败降级。

## 7. 目录

```
src/
├── db/         # schema / videos / districts / sync / demo
├── sync/       # merge / cloud / SyncCard
├── media/      # compress + upload
├── map/        # MapPage 子组件、BubbleMarker、ZoomListener、CityDrawer、nav、mapConfig
├── journal/    # adcode / palette / JournalMap / geoBounds
├── weather/    # forecast / wmo / CityWeather
├── pages/      # MapPage / ImportPage / RankingPage / JournalPage / DataPage
├── ui/         # Icon / Wordmark / CityPicker / DistrictPicker
└── data/       # cities.json / districts.json / chinaGeo.json / chinaProvinces.json
server/         # syncCore.ts / mediaCore.ts（纯逻辑 + 单测）
api/            # Vercel Functions：data.ts / media.ts
scripts/        # 城市与行政区划几何数据生成脚本
```

## 8. 部署（Vercel）

1. 导入仓库，框架 Vite，构建命令 `npm run build`，输出 `dist`（`vercel.json` 已配好 SPA rewrite 排除 `/api` 与 `/assets`）。
2. Vercel 项目里创建 Private Blob store 并连接项目，平台注入 `BLOB_STORE_ID` / `BLOB_READ_WRITE_TOKEN`（或其他 OIDC 变量）；重新部署生效。
3. `api/*.ts` 为 Node ESM Function，相对导入 `server/*.js` 必须带 `.js` 后缀（线上入口是编译后的 `api/*.js`）。
4. 本地：`npm run dev` 只跑前端（无 `/api`）；要跑函数用 `vercel dev`（需 link 项目与 Blob 环境）或直接部署后验证。
5. 无额外 CORS 配置项；接口同源使用。

## 9. 测试

```bash
npm test       # vitest run（db / sync / server / map / weather / journal）
npm run build  # tsc -b + vite build
```

测试覆盖：IndexedDB CRUD 与聚合、同步合并规则与 tombstone、单租户 syncCore 接口（GET/PUT/409/校验/上限）、Vercel Function 适配层、图片上传/读取与校验、高德链接、天气与旅记几何辅助。

## 10. 已知限制与注意

- 单租户 `/api/data` 无鉴权：知道站点地址即可读写共享快照；如需私密使用请在平台层加访问控制。
- 快照上限 4MiB，记录数上限 50,000；图片单张服务端上限 2MB（前端已压缩）。
- 图片 Blob 为私有，读取必须经 `/api/media?key=...`；删除记录不会自动删除 Blob 图片对象，长期使用可在 Blob 控制台清理孤儿文件。
- 城市库来自阿里 DataV.GeoAtlas，台湾省文件 404 未收录；旅记几何为静态简化数据（地级一层）。
- 示例数据 URL 以 `demo://eatmap/` 开头，仅用于演示布局/榜单，不混入真实录入数据。
