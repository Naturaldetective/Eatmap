import { addVideo, deleteVideo, listVideos } from './videos';
import type { Category, DishItem, VideoRecord } from './schema';

/**
 * 演示数据：不依赖真实链接抓取即可端到端验证地图/抽屉/榜单（M5）。
 * url 统一带 demo 标记，便于「清空示例数据」按前缀删除，绝不混入真实导入数据。
 */
const DEMO_URL_PREFIX = 'demo://eatmap/';
/** 导出给测试断言「示例数据不得混进真实导入的数据」 */
export { DEMO_URL_PREFIX as DEMO_PREFIX };

interface DemoSpec {
  cityCode: string;
  category: Category;
  title: string;
  dishes: DishItem[];
  address: string;
  district: string;
  districtCode: string;
}

/** 5 条广州示例，按手动录入新格式（含区县、地址、特色菜），覆盖 5 个不同区县 */
const SPECS: DemoSpec[] = [
  {
    cityCode: '440100',
    category: 'food',
    title: '广州酒家（文昌总店）',
    dishes: [
      { name: '文昌鸡', review: '皮爽肉滑，蘸料很香' },
      { name: '虾饺', review: '皮薄馅足，早茶必点' },
      { name: '叉烧包', review: '松软微甜，叉烧不腻' },
    ],
    address: '荔湾区文昌南路2号',
    district: '荔湾区',
    districtCode: '440103',
  },
  {
    cityCode: '440100',
    category: 'food',
    title: '点都德（北京路店）',
    dishes: [
      { name: '金沙红米肠', review: '外软里脆，蘸酱好吃' },
      { name: '虾饺皇', review: '个头饱满，鲜味足' },
      { name: '豉汁凤爪', review: '软糯入味，一抿脱骨' },
    ],
    address: '越秀区北京路238号',
    district: '越秀区',
    districtCode: '440104',
  },
  {
    cityCode: '440100',
    category: 'food',
    title: '炳胜品味（珠江新城店）',
    dishes: [
      { name: '脆皮叉烧', review: '外脆内嫩，甜咸平衡' },
      { name: '冷水猪肚', review: '爽脆弹牙，越吃越香' },
      { name: '菠萝包', review: '酥皮掉渣，餐后刚好' },
    ],
    address: '天河区花城大道68号',
    district: '天河区',
    districtCode: '440106',
  },
  {
    cityCode: '440100',
    category: 'food',
    title: '芬芳甜品（同福路店）',
    dishes: [
      { name: '糖不甩', review: '软糯香甜，花生碎很足' },
      { name: '杨枝甘露', review: '芒果浓郁，清爽解腻' },
      { name: '芝麻糊', review: '细滑浓稠，不太甜' },
    ],
    address: '海珠区同福东路619号',
    district: '海珠区',
    districtCode: '440105',
  },
  {
    cityCode: '440100',
    category: 'food',
    title: '沙湾姜埋奶老店',
    dishes: [
      { name: '姜埋奶', review: '姜味温和，奶香顺滑' },
      { name: '双皮奶', review: '奶皮厚，入口即化' },
      { name: '牛乳饼', review: '咸香耐嚼，适合带走' },
    ],
    address: '番禺区沙湾街道大巷涌路64号',
    district: '番禺区',
    districtCode: '440113',
  },
];

function build(spec: DemoSpec, i: number): Parameters<typeof addVideo>[0] {
  return {
    url: `${DEMO_URL_PREFIX}${spec.category}-${i}-${spec.cityCode}`,
    title: spec.title,
    dishes: spec.dishes,
    address: spec.address,
    district: spec.district,
    districtCode: spec.districtCode,
    category: spec.category,
    categorySource: 'manual',
    cityCode: spec.cityCode,
    geoConfidence: 1,
  };
}

/** 载入示例数据（幂等：url 已存在则跳过），返回新增条数 */
export async function loadDemoData(): Promise<number> {
  let added = 0;
  for (let i = 0; i < SPECS.length; i++) {
    const r = await addVideo(build(SPECS[i], i));
    if (r.ok) added++;
  }
  return added;
}

/** 清空示例数据（按 demo url 前缀），返回删除条数。真实导入数据不受影响 */
export async function clearDemoData(): Promise<number> {
  const all = await listVideos();
  const demos = all.filter((v: VideoRecord) => v.url.startsWith(DEMO_URL_PREFIX));
  for (const v of demos) await deleteVideo(v.id);
  return demos.length;
}
