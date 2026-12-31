# Eatmap（吃图）

把吃过的餐馆手动录入成「哪个城市有什么好吃的」地图：填城市、详细地址、餐馆名称与特色菜 → 记录落到地图对应城市并聚合成气泡 → 给出推荐榜单。主存储在各浏览器本地（IndexedDB），单租户云端自动同步（整站共用一份快照），项目本体是纯静态站。

设计与实现说明在 [DEVELOPMENT.md](./DEVELOPMENT.md)，这份 README 只讲怎么用、有哪些能力。

> **部署：Vercel**（静态站 + 根目录 `api/` 的 `/api/data` 同步函数与 `/api/media` 图片函数；同用一个 Vercel Blob 私有 store）。
> 能力依赖：SPA 回退 rewrite 排除 `/api` 与 `/assets`（`vercel.json` 已配成 `/((?!api/|assets/).*)`）。
> 部署与 Blob 开通步骤见 [DEVELOPMENT.md](./DEVELOPMENT.md) 的部署章节；判定逻辑都在 `server/`，换平台只动 `api/` 这层薄适配。

## 功能

| 页面 | 路由 | 作用 |
| --- | --- | --- |
| 地图 | `/` | 城市气泡（大小＝条目数，颜色＝吃/玩构成），放大到 10 级及以上切换为区县气泡、按区县坐标分散显示；点气泡开抽屉看该城市清单 + 未来一周天气；逐条插旗标「我去过」；条目可按地址一键跳转高德导航；每道特色菜按「菜品 / 评价 / 对应图片」展示，图片可点开大图浏览 |
| 录入 | `/import` | 手动录入餐馆：搜索/键盘选择城市与区县，填写详细地址、餐馆名称；特色菜按行填写菜品、评价与对应图片，行后可增加/删除；图片前端压缩后上传到 Vercel Blob |
| 榜单 | `/ranking` | 按城市聚合的综合得分（吃 ×权重 + 玩 ×权重）排行，点行跳地图并飞到该城市 |
| 旅记 | `/journal` | 按真实行政区划着色的中国块状地图（370 块 + 34 条省界分组线）：去过的城市浅砖粉凸出，点任意块都展开「省份 · 城市」；已点亮条目可查看地址并跳转高德导航；右下角一张战果卡（N / 370 个城市 · M / 34 个省份） |
| 数据 | `/data` | 导出 / 导入 JSON、编辑、删除，以及示例数据的灌入与清空；云端同步状态与「立即同步」也在这里 |

- 录入方式：手动录入，城市支持输入搜索与键盘上下选择（743 城词典），区县从离线区县表必选（仅一个区县的城市自动带出），详细地址、餐馆名称必填，特色菜至少填写一行菜品（评价与对应图片可选）；同城同名同地址视为同一条记录。
- 区县定位：记录保存 `district` / `districtCode`（数据页可补改）；地图初始按城市聚合，放大到 10 级后按区县坐标分散显示，未填区县的旧记录退回城市中心并标注「未分区」。
- 分类：手动录入固定为「吃」，可在数据页改为「玩 / 待定」；自动/人工来源标记保留用于展示。
- 特色菜与图片：每行是一道菜的「菜品 / 评价 / 对应图片」，可增删行；图片随菜品保存到 `dishes[].image`，地图抽屉按菜品逐条展示，点击图片打开灯箱；旧记录的整段 `desc` 与 `images` / `cover` 仍兼容显示。
- 高德导航：地图抽屉、数据页、旅记条目均提供「到这里去」，按详细地址（缺省退回餐馆名）生成高德搜索 / 唤起链接。
- 城市天气：抽屉顶部一块「未来一周」（Open-Meteo，免 key、浏览器直连），拿不到就缩成一行提示，不影响浏览。
- 数据模型：`videos` + `cities` 两张表（v2 起再加 `tombstones` / `syncMeta` 两张同步附表），派生数据实时聚合不落库。
- 旅记点亮：记录上只多一个 `visitedAt`，城市与色块的「去过」全由它派生（任一点亮就算去过、日期取最早那次）；跟随同步快照原样迁移。

## 快速开始

```bash
npm install
npm run dev        # http://localhost:5173（只跑前端）
npm test           # vitest run
npm run build      # 生产构建 → dist/
vercel --prod      # 部署到 Vercel（需 Vercel CLI；首次先 link 项目并开 Blob store）
```

本机 `npm run dev` 只跑前端：`/api/data` 与 `/api/media` 是根目录 `api/` 下的 Vercel Function，本机没有，
所以同步卡片会报「同步接口回的是网页」、图片上传会提示接口不可用——属预期，不阻塞改样式与纯文字录入。
要本机跑真函数用 `vercel dev`，要验线上就在部署后的页面里测。

## 数据怎么来

数据采集统一走手动录入（`/import`）：城市从 743 城词典搜索选择，区县从 `src/data/districts.json` 必选，详细地址、餐馆名称必填，特色菜至少一行菜品。
手动记录的 `url` 用 `manual://<城市码>/<餐馆名>/<详细地址>` 合成唯一地址，同城同名同地址重复提交会提示已存在；
`category` 固定为 `food`，可在数据页人工调整。

菜品图片为可选项（每道菜一张）：前端把图片压到最长边 1280px 的 JPEG 并尽量控制在 600KB 内，
再经 `POST /api/media` 上传到私有 Vercel Blob store；返回的 `/api/media?key=images/...` 地址写入记录的
`dishes[].image`，并随 JSON 快照同步，其他设备通过 `GET /api/media?key=...` 读取。
服务端兜底限制单张 2MB 与 JPG / PNG / WebP / GIF 类型。

导航：条目按地址拼接高德 URI 搜索链接（`https://uri.amap.com/search?...`），手机端会尝试唤起高德 App，失败则落网页地图。

## 目录

```
eat-map/
├── src/
│   ├── db/           # IndexedDB 表定义、CRUD、聚合、示例数据、同步落库（唯一的数据入口）
│   ├── sync/         # 云端同步：merge.ts（合并规则）/ cloud.ts（拉推调度）/ SyncCard.tsx
│   ├── media/        # 浏览器端图片压缩与上传
│   ├── map/          # 地图气泡、城市抽屉、高德导航链接、地图配置
│   ├── weather/      # 城市未来一周天气：Open-Meteo 请求/解析/缓存 + 抽屉面板
│   ├── journal/      # 旅记：城市 code → 色块 adcode → 所属省、着色 + 省界线、无瓦片的 GeoJSON 地图
│   ├── pages/ ui/    # 页面与通用 UI（图标、Wordmark）
│   └── data/         # cities.json（城市库）+ districts.json（区县坐标）+ chinaGeo.json（370 块）+ chinaProvinces.json（34 条省界）
├── server/           # 纯逻辑（可单测）：syncCore 同步判定、mediaCore 图片校验
├── api/              # Vercel Functions：data.ts（同步，读写 Vercel Blob）、media.ts（图片上传/代理）
├── scripts/          # 城市库采集与生成 + 旅记几何采集（build-china-geo.mjs）
└── DEVELOPMENT.md    # 数据模型、图片、同步、部署、测试与已知限制
```

服务端只有一套逻辑：`api/` 直接 import `server/` 里的纯逻辑（零副本），换平台只需要再写一个薄适配层，不用重测判定。

## 数据与隐私

主存储在浏览器 IndexedDB，绑定「域名 + 浏览器 + 浏览器用户配置」；不存视频本体，只存餐馆信息与图片地址。

单租户自动同步：

- 打开页面、切回前台/页面、修改数据后都会自动同步；流程是「拉 → 合并进本地 → 本地全量推回」，地图/榜单/离线始终读本地，同步挂了不影响浏览；
- 云上只存一份固定路径的全量快照（`state.json`，Vercel Blob 私有 store），合并规则只在前端一份；
- 多设备并发写靠 `rev` 乐观并发 + 冲突后重新合并重试收敛；
- 数据在公网上是一份**无登录保护的共享快照**：知道站点地址的人都能读写 `/api/data`，只放探店记录，别塞敏感信息；需要访问控制时请在 Vercel / Edge 层加防护。

本地兜底：导出 / 导入 JSON 仍是标配流程，清缓存或换浏览器前记得备份。

## 已知局限

- 数据采集为手动录入，不支持链接抓取。
- 部署形态：Vercel（`vercel.json` + 根目录 `api/data.ts` / `api/media.ts` 函数 + Vercel Blob 私有 store）。`vercel.json` 的 SPA 回退写成 `/((?!api/|assets/).*)`，避免把 `/api/*` 与静态资源吞成 `index.html`（资源缺失应返回 404，不能带着 immutable 缓存成 HTML）。
- 云端同步与图片上传依赖 Vercel 项目里已创建并连接的 Private Blob store（自动注入 `BLOB_STORE_ID` + `VERCEL_OIDC_TOKEN`；外部运行用 `BLOB_READ_WRITE_TOKEN`）；不建也可以部署静态站，只是 `/api/*` 会报错。
- Vercel Functions 请求体上限 4.5MB：同步快照的应用层上限收到 4MiB（按 UTF-8 字节算），超过回 413；图片在客户端先压缩，服务端再按单张 2MB 兜底拦截。
- 预览部署若开了 Deployment Protection，未登录请求可能拿到 401，需登录后测或绑自定义域名。
- 城市库来自阿里 DataV.GeoAtlas，台湾省文件 404 暂不收录。
- 旅记的边界几何是**一次性采集后入库的静态文件**（运行期不依赖外部服务），只在进旅记页才拉；边界按 1.1km 容差简化且只有地级一层（县级市并入上级市块），缩放锁到 3~8 级；点亮的日期是**你插旗那天**。
- 天气是外部依赖（Open-Meteo，免 key 但可能限流）：已用本地缓存 + stale-while-revalidate + 失败降级压到最低；日期按 `Asia/Shanghai` 切。
