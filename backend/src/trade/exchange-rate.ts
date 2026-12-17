/**
 * 港币(HKD) 兑 人民币(CNY) 汇率获取。
 *
 * 汇率来源优先级：
 *   1. 在线接口：exchangerate-api.com / api.frankfurter.app（免 key）
 *   2. 常量兜底：0.855（中国银行中间价常用近似值）
 *
 * 本项目里这个汇率只用于把港股通交易的"港币金额"折算成人民币，
 * 不追求秒级精度，粗略即可。
 */

export const HKD_TO_CNY_FALLBACK = 0.855;
export const HKD_TO_CNY_FLOOR = 0.8;
export const HKD_TO_CNY_CEIL = 0.95;

/**
 * 同步的兜底值（不需要网络时直接用）。
 */
export function getHkdToCnySync(): number {
  return HKD_TO_CNY_FALLBACK;
}

/**
 * 异步拉最新汇率。失败返回 fallback。
 */
export async function fetchHkdToCny(): Promise<number> {
  const urls = [
    // frankfurter.app —— 欧盟央行数据，免 key，当前可用
    'https://api.frankfurter.app/latest?from=HKD&to=CNY',
    // exchangerate.host —— 免 key（部分地区可能要求 access key，失败自动回退下一个）
    'https://api.exchangerate.host/convert?from=HKD&to=CNY',
  ];

  for (const url of urls) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const data = await resp.json();

      // exchangerate.host: {"result": 0.85539}
      if (typeof data?.result === 'number') {
        const r = Number(data.result);
        if (r >= HKD_TO_CNY_FLOOR && r <= HKD_TO_CNY_CEIL) return r;
      }
      // frankfurter: {"rates": {"CNY": 0.855}}
      if (typeof data?.rates?.CNY === 'number') {
        const r = Number(data.rates.CNY);
        if (r >= HKD_TO_CNY_FLOOR && r <= HKD_TO_CNY_CEIL) return r;
      }
    } catch {
      // 试下一个
    }
  }
  return HKD_TO_CNY_FALLBACK;
}
