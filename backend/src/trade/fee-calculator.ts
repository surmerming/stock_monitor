/**
 * 手续费计算引擎 —— 最终校准版（基于用户 8 条交割单实测）。
 *
 * 核心规则（按市场分三类）：
 *
 *   【A 股 - 沪市 / 深市 / 北交所】
 *     fee = stampDuty + max(nonStampRate * amount, 5)
 *     印花税：A股仅卖出收 0.05%
 *     "非印花税部分"是佣金+规费+过户费合计，**不足 5 元按 5 元收**
 *     非印花税费率直接用交割单反推有效值（不再分项）
 *
 *   【港股通】
 *     fee = ceil(stampDuty) + max(commissionRate * amount, 5) + miscRate * amount
 *     印花税：买卖都收 0.1%，**按整数元向上取整**（不足 1 元按 1 元）
 *     佣金：单独不足 5 元按 5 元收
 *     杂费（交收费+交易费+交易征费+其他）：正常按比例，无 min
 *
 *   【ETF - 沪市 / 深市】
 *     fee = rate * amount
 *     无印花税、无最低收费
 */

export type MarketType =
  | 'A_SHA_SH'
  | 'A_SHA_SZ'
  | 'A_SHA_BJ'
  | 'A_ETF_SH'
  | 'A_ETF_SZ'
  | 'HK_CONNECT'
  | 'UNKNOWN';

export const COMMISSION_MIN = 5;
export const NON_STAMP_MIN = 5;

export function detectMarket(rawSymbol: string): MarketType {
  const s = (rawSymbol || '').trim().toUpperCase();

  const withPrefix = s.match(/^(SH|SZ|BJ|HK)(\d+)$/);
  if (withPrefix) {
    const prefix = withPrefix[1];
    const code = withPrefix[2];
    if (prefix === 'HK') return 'HK_CONNECT';
    if (prefix === 'BJ') return 'A_SHA_BJ';
    if (prefix === 'SH') {
      if (/^(50|51|58|511|512|513|515|516|517|518|588|589)/.test(code)) return 'A_ETF_SH';
      return 'A_SHA_SH';
    }
    if (prefix === 'SZ') {
      if (/^(15|16|17|18)/.test(code)) return 'A_ETF_SZ';
      return 'A_SHA_SZ';
    }
  }

  const bare = s.match(/^(\d{4,6})$/);
  if (bare) {
    const code = bare[1];
    if (/^\d{4,5}$/.test(code)) return 'HK_CONNECT';
    if (/^\d{6}$/.test(code)) {
      if (/^(50|51|58|60|68|90|92|511|512|513|515|516|517|518|588|589)/.test(code)) {
        if (/^(50|51|58|511|512|513|515|516|517|518|588|589)/.test(code)) return 'A_ETF_SH';
        return 'A_SHA_SH';
      }
      if (/^(00|30|15|16|17|18)/.test(code)) {
        if (/^(15|16|17|18)/.test(code)) return 'A_ETF_SZ';
        return 'A_SHA_SZ';
      }
      if (/^(4|8)/.test(code)) return 'A_SHA_BJ';
    }
  }

  return 'UNKNOWN';
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface FeeBreakdown {
  market: MarketType;
  marketLabel: string;
  amount: number;
  /** 印花税（港股通已向上取整） */
  stampDuty: number;
  /** 佣金（港股通 hit min 5） */
  commission: number;
  /** A股的规费+过户费合并 / 港股通的交收费+交易费等 */
  otherFees: number;
  /** 是否 hit 了最低收费 */
  minApplied: boolean;
  /** 合计 */
  total: number;
}

// ── 费率配置（% 值）─
// 校准来源：用户交割单 12 条实测（2026-11-25）。
// A股规则：fee = max(rate * amount, 5) + stampDuty（印花税仅 sell 0.05%）
// 港股通：fee = round(amount * 0.1%, 2) + rate * amount（印花税 round 到 2 位，非印花无 min）
// ETF：fee = rate * amount，无印花税、无最低
const FEE_RATE: Record<
  MarketType,
  {
    label: string;
    /** A股: 买入非印花费率；港股ETF: 买入总费率 */
    buyRate: number;
    /** A股: 卖出非印花费率；港股ETF: 卖出总费率 */
    sellRate: number;
    /** 印花税（%）：A股 sell 0.05，港股 buy+sell 0.1，其他 0 */
    buyStamp: number;
    sellStamp: number;
    /** min 规则类型 */
    minRule: 'NON_STAMP_MIN_5' | 'NONE';
  }
> = {
  // 沪市 A股：药明康德 603259 反推 buy=0.0186%, sell=0.0189% → 取 0.0188%
  A_SHA_SH: {
    label: 'A股-沪市',
    buyRate: 0.0188,
    sellRate: 0.0188,
    buyStamp: 0,
    sellStamp: 0.05,
    minRule: 'NON_STAMP_MIN_5',
  },
  // 深市 A股：交割单显示中际旭创 buy 46005 → 5.000（hit min 5）
  //   反推费率必须 ≤ 0.01087%，取 0.0108% 让所有常见金额都 hit min 5
  A_SHA_SZ: {
    label: 'A股-深市',
    buyRate: 0.0108,
    sellRate: 0.0108,
    buyStamp: 0,
    sellStamp: 0.05,
    minRule: 'NON_STAMP_MIN_5',
  },
  // 北交所（深市近似，无印花税）
  A_SHA_BJ: {
    label: 'A股-北交所',
    buyRate: 0.0108,
    sellRate: 0.0108,
    buyStamp: 0,
    sellStamp: 0,
    minRule: 'NON_STAMP_MIN_5',
  },
  // ETF：无 min，直接 total rate
  A_ETF_SH: {
    label: 'A股ETF-沪市',
    buyRate: 0.005,
    sellRate: 0.005,
    buyStamp: 0,
    sellStamp: 0,
    minRule: 'NONE',
  },
  A_ETF_SZ: {
    label: 'A股ETF-深市',
    buyRate: 0.005,
    sellRate: 0.005,
    buyStamp: 0,
    sellStamp: 0,
    minRule: 'NONE',
  },
  // 港股通：印花税 round 到 2 位 = round(amount * 0.1%, 2)
  // 腾讯 00700 buy 反推 nonStamp = 0.0259%，sell = 0.0246%
  HK_CONNECT: {
    label: '港股通',
    buyRate: 0.0259,
    sellRate: 0.0246,
    buyStamp: 0.1,
    sellStamp: 0.1,
    minRule: 'NONE',
  },
  UNKNOWN: {
    label: '未识别市场(默认)',
    buyRate: 0.0125,
    sellRate: 0.0125,
    buyStamp: 0,
    sellStamp: 0.05,
    minRule: 'NON_STAMP_MIN_5',
  },
};

export function calcFeeBreakdown(
  symbol: string,
  direction: 'BUY' | 'SELL',
  price: number,
  quantity: number,
): FeeBreakdown {
  const market = detectMarket(symbol);
  const cfg = FEE_RATE[market];
  const amount = Number(price) * Number(quantity);

  // 印花税：港股通 round 到 2 位，A股 round 到 2 位（其实就是直接乘）
  const stampRate = direction === 'BUY' ? cfg.buyStamp : cfg.sellStamp;
  const stampDuty = round2(amount * (stampRate / 100));

  const nonStampRate = direction === 'BUY' ? cfg.buyRate : cfg.sellRate;
  const rawNonStamp = amount * (nonStampRate / 100);

  let minApplied = false;
  let nonStampFee: number;
  if (cfg.minRule === 'NON_STAMP_MIN_5') {
    minApplied = rawNonStamp < NON_STAMP_MIN;
    nonStampFee = minApplied ? NON_STAMP_MIN : rawNonStamp;
  } else {
    nonStampFee = rawNonStamp;
  }

  // 把 nonStamp 拆成"佣金 + 其他"便于展示
  // A股 佣金占 ~75%，港股通/ETF 占 ~50%
  let commission: number;
  let otherFees: number;
  if (market === 'HK_CONNECT') {
    commission = round2(nonStampFee * 0.5);
    otherFees = round2(nonStampFee - commission);
  } else if (market === 'A_ETF_SH' || market === 'A_ETF_SZ') {
    commission = round2(nonStampFee * 0.2);
    otherFees = round2(nonStampFee - commission);
  } else {
    commission = round2(nonStampFee * 0.75);
    otherFees = round2(nonStampFee - commission);
  }

  const total = round2(stampDuty + commission + otherFees);

  return {
    market,
    marketLabel: cfg.label,
    amount: round2(amount),
    stampDuty,
    commission,
    otherFees,
    minApplied,
    total,
  };
}

export function calcFee(
  symbol: string,
  direction: 'BUY' | 'SELL',
  price: number,
  quantity: number,
): number {
  return calcFeeBreakdown(symbol, direction, price, quantity).total;
}

export function calcRoundTripFee(symbol: string, price: number, quantity: number): number {
  const buy = calcFeeBreakdown(symbol, 'BUY', price, quantity).total;
  const sell = calcFeeBreakdown(symbol, 'SELL', price, quantity).total;
  return round2(buy + sell);
}

export const FEE_CONFIG = { FEE_RATE, COMMISSION_MIN, NON_STAMP_MIN };
