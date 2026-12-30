/**
 * 抓取通道配置（§4.3）：可增删排序，fetch.ts 按顺序降级尝试。
 * to(target) 统一抽象「怎么把目标地址变成可请求的地址」；
 * 部分通道要额外请求头（r.jina.ai 要 x-return-format）与更长超时。
 */
export interface CorsProxy {
  name: string;
  to: (target: string) => string;
  headers?: Record<string, string>;
  /** 单跳超时；不给则用 FETCH_TIMEOUT */
  timeoutMs?: number;
}

export const CORS_PROXIES: CorsProxy[] = [
  {
    name: 'r.jina.ai',
    // 无头浏览器渲染后回传 DOM（含 #detail-title / #detail-desc），CORS 开放，境内可达（实测 1~3s）
    to: (t) => `https://r.jina.ai/${t}`,
    headers: { 'x-return-format': 'html' },
    timeoutMs: 15000,
  },
  {
    name: 'allorigins',
    // raw 端点返回原始字节流，跟随重定向 → 短链也能拿到最终页面
    to: (t) => `https://api.allorigins.win/raw?url=${encodeURIComponent(t)}`,
  },
  {
    name: 'codetabs',
    to: (t) => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(t)}`,
  },
];

// 通道现状：r.jina.ai → 公共代理；全挂时 UI 引导「分享文案 / 取词脚本 / 手动录入」。
// 公共代理大多死在小红书的反脚本判定：allorigins 对小红书直接 408、codetabs 境内不可达
// （两条保留作公众号兜底）；r.jina.ai 可用但是第三方额度（匿名约 20 次/分钟）。

/** 单跳超时（ms），超时即切换下一个通道 */
export const FETCH_TIMEOUT = 8000;

/**
 * 批量导入节流（§10）。降级到 r.jina.ai 时被限流会直接失败并落到下一条通道，不在这里重试；
 * 1.2s 只为了不把目标站打出风控。
 */
export const RATE_LIMIT_MS = 1200;
