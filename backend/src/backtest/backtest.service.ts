import { BadRequestException, Injectable } from '@nestjs/common';
import { AkShareService } from '../akshare/akshare.service';
import { StockService } from '../stock/stock.service';
import { getCnName } from '../common/cn-names';
import { OHLCV, computeIndicators, TECHNICAL_FIELDS } from '../screener/technical.util';

export interface BacktestFilter {
  field: string;
  operator: 'gt' | 'lt' | 'gte' | 'lte' | 'between';
  value: number;
  value2?: number;
}
interface CommonQuery {
  symbol: string;
  startDate: string;
  endDate: string;
  initialCapital?: number;
  feeBps?: number;
  slippageBps?: number;
  lotSize?: number;
}
export interface BacktestQuery extends CommonQuery {
  filters: BacktestFilter[];
  exitFilters?: BacktestFilter[];
  positionSize?: number;
  stopLoss?: number;
  takeProfit?: number;
  holdDays?: number;
}
export interface TBacktestQuery extends CommonQuery {
  pullbackPct?: number;
  targetPct?: number;
  stopPct?: number;
  maxHoldDays?: number;
  requireShrink?: boolean;
  tShares?: number;
  baseShares?: number;
}
interface DayBar extends OHLCV {
  date: string;
}
export interface Trade {
  signalDate: string;
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  shares: number;
  fees: number;
  pnl: number;
  pnlPercent: number;
  holdDays: number;
  exitReason:
    | 'signal'
    | 'stop_loss'
    | 'take_profit'
    | 'max_hold'
    | 'end'
    | 't_target'
    | 't_stop'
    | 't_timeout';
}
type Point = { date: string; value: number };
interface Lot {
  entryIdx: number;
  entryPrice: number;
  shares: number;
  fee: number;
  signalDate: string;
}
interface Metadata {
  requestedStart: string;
  requestedEnd: string;
  actualStart: string;
  actualEnd: string;
  warmupBars: number;
  tradingDays: number;
  source: string;
  adjustment: string;
  generatedAt: string;
  warnings: string[];
  parameters: Record<string, unknown>;
  execution: string;
}
export interface BacktestResult {
  symbol: string;
  symbolName: string;
  trades: Trade[];
  equity: Point[];
  benchmark: Point[];
  drawdown: Point[];
  metadata: Metadata;
  stats: ReturnType<typeof statistics>;
}
export interface TBacktestResult extends Omit<BacktestResult, 'stats'> {
  stats: ReturnType<typeof statistics> & {
    tCount: number;
    totalProfit: number;
    cumTPct: number;
    buyHoldReturn: number;
    reasons: Record<string, number>;
    tShares: number;
    baseShares: number;
    skippedSignals: number;
  };
}
export type TTrade = Trade;

function statistics(
  equity: Point[],
  benchmark: Point[],
  trades: Trade[],
  capital: number,
  totalFees: number,
) {
  let peak = capital;
  let maxDrawdown = 0;
  // Include the first day's return against initial cash, including entry costs.
  let previous = capital;
  const returns = equity.map(({ value }) => {
    peak = Math.max(peak, value);
    maxDrawdown = Math.max(maxDrawdown, ((peak - value) / peak) * 100);
    const r = value / previous - 1;
    previous = value;
    return r;
  });
  const final = equity[equity.length - 1].value;
  const totalReturn = (final / capital - 1) * 100;
  const benchmarkReturn = (benchmark[benchmark.length - 1].value / capital - 1) * 100;
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);
  const profit = wins.reduce((s, t) => s + t.pnl, 0);
  const loss = -losses.reduce((s, t) => s + t.pnl, 0);
  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance =
    returns.length > 1
      ? returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1)
      : 0;
  const annualized = (Math.pow(final / capital, 252 / equity.length) - 1) * 100;
  return {
    totalReturn,
    benchmarkReturn,
    excessReturn: totalReturn - benchmarkReturn,
    annualizedReturn: Number.isFinite(annualized) ? annualized : null,
    maxDrawdown,
    sharpeRatio: variance > 0 ? (mean / Math.sqrt(variance)) * Math.sqrt(252) : 0,
    profitFactor: loss > 0 ? profit / loss : null,
    payoffRatio:
      wins.length && losses.length ? profit / wins.length / (loss / losses.length) : null,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    totalTrades: trades.length,
    avgHoldDays: trades.length ? trades.reduce((s, t) => s + t.holdDays, 0) / trades.length : 0,
    avgPnlPercent: trades.length ? trades.reduce((s, t) => s + t.pnlPercent, 0) / trades.length : 0,
    maxWin: Math.max(0, ...trades.map((t) => t.pnlPercent)),
    maxLoss: Math.min(0, ...trades.map((t) => t.pnlPercent)),
    totalFees,
  };
}

@Injectable()
export class BacktestService {
  constructor(
    private readonly akShareService: AkShareService,
    private readonly stockService: StockService,
  ) {}

  private number(
    value: unknown,
    name: string,
    min: number,
    max: number,
    integer = false,
  ): asserts value is number {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (integer && !Number.isInteger(value))
    ) {
      throw new BadRequestException(
        `${name}必须为${min}至${max}之间的${integer ? '整数' : '有效数值'}`,
      );
    }
  }

  private common(query: CommonQuery) {
    if (!query || typeof query.symbol !== 'string' || !/^[a-zA-Z0-9.^-]{1,24}$/.test(query.symbol))
      throw new BadRequestException('股票代码格式无效');
    for (const date of [query.startDate, query.endDate]) {
      if (
        typeof date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date
      ) {
        throw new BadRequestException('日期格式无效');
      }
    }
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    if (query.startDate >= query.endDate || query.endDate >= today)
      throw new BadRequestException(
        '开始日期须早于结束日期，结束日期最晚为上海时区昨日（仅使用已完成日线）',
      );
    const numericFields = new Set([
      'initialCapital',
      'feeBps',
      'slippageBps',
      'lotSize',
      'positionSize',
      'stopLoss',
      'takeProfit',
      'holdDays',
      'pullbackPct',
      'targetPct',
      'stopPct',
      'maxHoldDays',
      'tShares',
      'baseShares',
    ]);
    for (const [key, value] of Object.entries(query)) {
      if (numericFields.has(key) && value === null) {
        throw new BadRequestException(`${key}不能为null，请提供有效数值或省略该参数`);
      }
    }
    const capital = query.initialCapital ?? 100000;
    const feeBps = query.feeBps ?? 5;
    const slippageBps = query.slippageBps ?? 5;
    const lotSize = query.lotSize ?? 1;
    this.number(capital, '初始资金', 1, 1e12);
    this.number(feeBps, '每边费用基点', 0, 1000);
    this.number(slippageBps, '每边滑点基点', 0, 1000);
    this.number(lotSize, '交易单位', 1, 100000, true);
    return {
      capital,
      feeBps,
      slippageBps,
      lotSize,
      fee: feeBps / 10000,
      slip: slippageBps / 10000,
    };
  }

  private validateFilters(filters: BacktestFilter[], required: boolean) {
    const fields = new Set([...TECHNICAL_FIELDS, 'price', 'changePercent', 'volume', 'amplitude']);
    if (!Array.isArray(filters) || filters.length > 30 || (required && !filters.length))
      throw new BadRequestException('策略条件必须为数组，买入至少一项，每组最多30项');
    for (const f of filters) {
      if (!f || !fields.has(f.field) || !['gt', 'lt', 'gte', 'lte', 'between'].includes(f.operator))
        throw new BadRequestException('未知指标或比较操作符');
      this.number(f.value, '指标阈值', -1e12, 1e12);
      if (f.operator === 'between') this.number(f.value2, '区间上限', f.value, 1e12);
    }
  }

  private checkSignal(bars: DayBar[], index: number, filters: BacktestFilter[]) {
    if (!filters.length) return false;
    const window = bars.slice(Math.max(0, index - 299), index + 1);
    const bar = bars[index];
    const prev = bars[index - 1]?.close ?? bar.close;
    const values = {
      ...computeIndicators(window),
      price: bar.close,
      volume: bar.volume,
      changePercent: (bar.close / prev - 1) * 100,
      amplitude: ((bar.high - bar.low) / prev) * 100,
    };
    return filters.every((f) => {
      const v = values[f.field];
      if (v == null || !Number.isFinite(v)) return false;
      switch (f.operator) {
        case 'gt':
          return v > f.value;
        case 'gte':
          return v >= f.value;
        case 'lt':
          return v < f.value;
        case 'lte':
          return v <= f.value;
        case 'between':
          return v >= f.value && v <= f.value2!;
        default:
          return false;
      }
    });
  }

  private async data(query: CommonQuery, warmup: number) {
    const warm = new Date(query.startDate);
    warm.setUTCDate(warm.getUTCDate() - Math.ceil(warmup * 2.2));
    const { akshare: symbol } = this.stockService.normalizeSymbol(query.symbol);
    const chart = await this.akShareService.getBacktestChart(
      symbol,
      warm.toISOString().slice(0, 10),
      query.endDate,
    );
    const unique = new Map<string, DayBar>();
    for (const q of chart.quotes ?? []) {
      if (!q.date) throw new BadRequestException('行情存在缺失日期，无法可靠回测');
      if (q.date > query.endDate) continue;
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(q.date) ||
        !Number.isFinite(Date.parse(q.date)) ||
        new Date(q.date).toISOString().slice(0, 10) !== q.date ||
        ![q.open, q.high, q.low, q.close, q.volume].every(Number.isFinite) ||
        Math.min(q.open, q.high, q.low, q.close) <= 0 ||
        q.volume < 0 ||
        q.high < Math.max(q.open, q.close, q.low) ||
        q.low > Math.min(q.open, q.close)
      ) {
        throw new BadRequestException(`行情存在无效OHLCV：${q.date}，无法可靠回测`);
      }
      unique.set(q.date, {
        date: q.date,
        open: q.open,
        high: q.high,
        low: q.low,
        close: q.close,
        volume: q.volume,
      });
    }
    const bars = [...unique.values()].sort((a, b) => a.date.localeCompare(b.date));
    const start = bars.findIndex((b) => b.date >= query.startDate);
    if (start < 0 || bars.length - start < 2)
      throw new BadRequestException('所选区间历史行情不足，至少需要两个交易日');
    const day = 86400000;
    if (
      (Date.parse(bars[start].date) - Date.parse(query.startDate)) / day > 14 ||
      (Date.parse(query.endDate) - Date.parse(bars[bars.length - 1].date)) / day > 14
    ) {
      throw new BadRequestException(
        `历史行情覆盖不足：实际 ${bars[start].date} 至 ${bars[bars.length - 1].date}，请调整日期或补充数据`,
      );
    }
    if (start < warmup)
      throw new BadRequestException(
        `指标预热不足：需要${warmup}根起始日期前K线，实际${start}根，请缩短回测范围或补充历史数据`,
      );
    return { bars, start };
  }

  private close(
    lot: Lot,
    bars: DayBar[],
    index: number,
    rawPrice: number,
    reason: Trade['exitReason'],
    fee: number,
    slip: number,
  ): Trade {
    const exitPrice = rawPrice * (1 - slip);
    const fees = lot.fee + exitPrice * lot.shares * fee;
    const pnl = (exitPrice - lot.entryPrice) * lot.shares - fees;
    return {
      signalDate: lot.signalDate,
      entryDate: bars[lot.entryIdx].date,
      entryPrice: lot.entryPrice,
      exitDate: bars[index].date,
      exitPrice,
      shares: lot.shares,
      fees,
      pnl,
      pnlPercent: (pnl / (lot.entryPrice * lot.shares + lot.fee)) * 100,
      holdDays: index - lot.entryIdx,
      exitReason: reason,
    };
  }

  private benchmark(
    bars: DayBar[],
    start: number,
    capital: number,
    fee: number,
    slip: number,
    lotSize: number,
    fixedShares?: number,
  ) {
    const price = bars[start].open * (1 + slip);
    const shares = fixedShares ?? Math.floor(capital / (price * (1 + fee)) / lotSize) * lotSize;
    const cash = capital - shares * price * (1 + fee);
    return bars.slice(start).map((b, j) => ({
      date: b.date,
      value: cash + shares * b.close * (j === bars.length - start - 1 ? (1 - slip) * (1 - fee) : 1),
    }));
  }

  private async result(
    query: CommonQuery,
    bars: DayBar[],
    start: number,
    trades: Trade[],
    equity: Point[],
    benchmark: Point[],
    totalFees: number,
    parameters: Record<string, unknown>,
    execution: string,
  ): Promise<BacktestResult> {
    let symbolName = query.symbol;
    try {
      const { akshare: symbol } = this.stockService.normalizeSymbol(query.symbol);
      const quote = await this.akShareService.getQuote(symbol);
      symbolName = getCnName(symbol, quote?.name || symbol);
    } catch {
      /* Name lookup must not affect the simulation. */
    }
    let peak = query.initialCapital ?? 100000;
    const drawdown = equity.map((p) => {
      peak = Math.max(peak, p.value);
      return { date: p.date, value: (p.value / peak - 1) * 100 };
    });
    const warnings = [
      '前复权价格下的模拟股数及金额；未独立核算分红、拆股及真实交割价格。',
      '未模拟涨跌停排队、停牌、成交量约束及市场特定税费；费用与交易单位需按品种自行设置。',
      '日线模拟不代表实盘可成交；期末按收盘价清仓并扣费。夏普无风险利率假设为0，年化按252交易日。',
    ];
    if (trades.length < 30)
      warnings.push(`仅${trades.length}笔已平仓交易，样本较少，不能据此判断策略稳定有效。`);
    if (!trades.length)
      warnings.push('没有完成交易：检查条件是否触发、可用资金与交易单位；最后一日不新开仓。');
    return {
      symbol: query.symbol,
      symbolName,
      trades,
      equity,
      benchmark,
      drawdown,
      stats: statistics(equity, benchmark, trades, query.initialCapital ?? 100000, totalFees),
      metadata: {
        requestedStart: query.startDate,
        requestedEnd: query.endDate,
        actualStart: bars[start].date,
        actualEnd: bars[bars.length - 1].date,
        warmupBars: start,
        tradingDays: equity.length,
        source: '腾讯历史日线（按日期请求；美股最多640根，其他最多2000根）',
        adjustment: '前复权',
        generatedAt: new Date().toISOString(),
        warnings,
        parameters,
        execution,
      },
    };
  }

  async run(query: BacktestQuery): Promise<BacktestResult> {
    const c = this.common(query);
    const {
      filters,
      exitFilters = [],
      positionSize = 100,
      stopLoss,
      takeProfit,
      holdDays = 20,
    } = query;
    this.validateFilters(filters, true);
    this.validateFilters(exitFilters, false);
    this.number(positionSize, '仓位百分比', 0.01, 100);
    this.number(holdDays, '最大持仓交易日（0不限制）', 0, 10000, true);
    if (stopLoss !== undefined) this.number(stopLoss, '止损百分比', 0.001, 99.99);
    if (takeProfit !== undefined) this.number(takeProfit, '止盈百分比', 0.001, 10000);
    const warmup = [...filters, ...exitFilters].some((f) => f.field === 'ma250Bias') ? 250 : 120;
    const { bars, start } = await this.data(query, warmup);
    let cash = c.capital;
    let lot: Lot | null = null;
    let totalFees = 0;
    let pendingBuy = false;
    let pendingExit: Trade['exitReason'] | null = null;
    const equity: Point[] = [];
    const trades: Trade[] = [];
    for (let i = start; i < bars.length; i++) {
      const bar = bars[i];
      const last = i === bars.length - 1;
      if (lot && (pendingExit || (holdDays > 0 && i - lot.entryIdx >= holdDays))) {
        const t = this.close(lot, bars, i, bar.open, pendingExit ?? 'max_hold', c.fee, c.slip);
        cash += t.exitPrice * lot.shares * (1 - c.fee);
        totalFees += t.exitPrice * lot.shares * c.fee;
        trades.push(t);
        lot = null;
      } else if (!lot && pendingBuy && !last) {
        const price = bar.open * (1 + c.slip);
        const shares =
          Math.floor((cash * positionSize) / 100 / (price * (1 + c.fee)) / c.lotSize) * c.lotSize;
        if (shares > 0) {
          const fee = shares * price * c.fee;
          lot = { entryIdx: i, entryPrice: price, shares, fee, signalDate: bars[i - 1].date };
          cash -= shares * price + fee;
          totalFees += fee;
        }
      }
      pendingBuy = false;
      pendingExit = null;
      if (last && lot) {
        const t = this.close(lot, bars, i, bar.close, 'end', c.fee, c.slip);
        cash += t.exitPrice * lot.shares * (1 - c.fee);
        totalFees += t.exitPrice * lot.shares * c.fee;
        trades.push(t);
        lot = null;
      }
      equity.push({ date: bar.date, value: cash + (lot ? lot.shares * bar.close : 0) });
      if (!last) {
        if (lot) {
          const pct = (bar.close / lot.entryPrice - 1) * 100;
          if (stopLoss !== undefined && pct <= -stopLoss) pendingExit = 'stop_loss';
          else if (takeProfit !== undefined && pct >= takeProfit) pendingExit = 'take_profit';
          else if (this.checkSignal(bars, i, exitFilters)) pendingExit = 'signal';
        } else pendingBuy = this.checkSignal(bars, i, filters);
      }
    }
    return this.result(
      query,
      bars,
      start,
      trades,
      equity,
      this.benchmark(bars, start, c.capital, c.fee, c.slip, c.lotSize),
      totalFees,
      {
        ...query,
        exitFilters,
        initialCapital: c.capital,
        feeBps: c.feeBps,
        slippageBps: c.slippageBps,
        lotSize: c.lotSize,
        positionSize,
        holdDays,
      },
      '收盘确认入场/独立出场/止盈止损，次一交易日开盘执行；持仓到期于开盘退出，期末收盘清仓。未配置卖出条件不因买入信号消失退出。',
    );
  }

  async runTStrategy(query: TBacktestQuery): Promise<TBacktestResult> {
    const c = this.common(query);
    const {
      pullbackPct = 2,
      targetPct = 2,
      stopPct = 1.5,
      maxHoldDays = 3,
      requireShrink = true,
      tShares = 2000,
      baseShares = 2000,
    } = query;
    this.number(pullbackPct, '低吸回撤百分比', 0.001, 99.99);
    this.number(targetPct, '目标百分比', 0.001, 10000);
    this.number(stopPct, '止损百分比', 0.001, 99.99);
    this.number(maxHoldDays, '最长持仓交易日', 1, 10000, true);
    this.number(tShares, '机动股数', 1, 1e9, true);
    this.number(baseShares, '底仓股数', 1, 1e9, true);
    if (typeof requireShrink !== 'boolean' || tShares % c.lotSize || baseShares % c.lotSize)
      throw new BadRequestException('缩量开关必须为布尔值，底仓及机动股数必须是交易单位的整数倍');
    const { bars, start } = await this.data(query, 60);
    const basePrice = bars[start].open * (1 + c.slip);
    let totalFees = baseShares * basePrice * c.fee;
    let cash = c.capital - baseShares * basePrice - totalFees;
    if (cash < 0) throw new BadRequestException('初始资金不足以建立底仓（含费用与滑点）');
    let lot: Lot | null = null;
    let pendingBuy = false;
    let skippedSignals = 0;
    const trades: Trade[] = [];
    const equity: Point[] = [];
    const reasons: Record<string, number> = { t_target: 0, t_stop: 0, t_timeout: 0, end: 0 };
    for (let i = start; i < bars.length; i++) {
      const bar = bars[i];
      const last = i === bars.length - 1;
      if (lot && i > lot.entryIdx) {
        const stop = lot.entryPrice * (1 - stopPct / 100);
        const target = lot.entryPrice * (1 + targetPct / 100);
        let raw: number | null = null;
        let reason: Trade['exitReason'] = 't_stop';
        if (bar.open <= stop) raw = bar.open;
        else if (i - lot.entryIdx >= maxHoldDays) {
          raw = bar.open;
          reason = 't_timeout';
        } else if (bar.low <= stop) raw = stop;
        else if (bar.high >= target) {
          raw = target;
          reason = 't_target';
        }
        if (raw !== null) {
          const t = this.close(lot, bars, i, raw, reason, c.fee, c.slip);
          cash += t.exitPrice * lot.shares * (1 - c.fee);
          totalFees += t.exitPrice * lot.shares * c.fee;
          trades.push(t);
          reasons[reason]++;
          lot = null;
        }
      }
      if (!lot && pendingBuy && !last) {
        const price = bar.open * (1 + c.slip);
        const fee = price * tShares * c.fee;
        if (price * tShares + fee <= cash) {
          lot = {
            entryIdx: i,
            entryPrice: price,
            shares: tShares,
            fee,
            signalDate: bars[i - 1].date,
          };
          cash -= price * tShares + fee;
          totalFees += fee;
        } else skippedSignals++;
      }
      pendingBuy = false;
      if (last) {
        if (lot) {
          const t = this.close(lot, bars, i, bar.close, 'end', c.fee, c.slip);
          cash += t.exitPrice * lot.shares * (1 - c.fee);
          totalFees += t.exitPrice * lot.shares * c.fee;
          trades.push(t);
          reasons.end++;
          lot = null;
        }
        const baseExit = bar.close * (1 - c.slip);
        cash += baseShares * baseExit * (1 - c.fee);
        totalFees += baseShares * baseExit * c.fee;
      }
      equity.push({
        date: bar.date,
        value: cash + (last ? 0 : baseShares * bar.close) + (lot ? lot.shares * bar.close : 0),
      });
      if (!lot && !last) {
        const ma = bars.slice(i - 19, i + 1).reduce((s, b) => s + b.close, 0) / 20;
        const vol = bars.slice(i - 4, i + 1).reduce((s, b) => s + b.volume, 0) / 5;
        pendingBuy =
          bar.close <= ma * (1 - pullbackPct / 100) && (!requireShrink || bar.volume < vol * 0.8);
      }
    }
    const result = await this.result(
      query,
      bars,
      start,
      trades,
      equity,
      this.benchmark(bars, start, c.capital, c.fee, c.slip, c.lotSize, baseShares),
      totalFees,
      {
        ...query,
        initialCapital: c.capital,
        feeBps: c.feeBps,
        slippageBps: c.slippageBps,
        lotSize: c.lotSize,
        pullbackPct,
        targetPct,
        stopPct,
        maxHoldDays,
        requireShrink,
        tShares,
        baseShares,
      },
      '底仓+跨日低吸：收盘确认，次日开盘买入；机动仓至少次日可卖；盘中双触发先止损，跳空止损按开盘价；到期在开盘退出，期末全部清仓。基准为相同底仓+闲置现金，不做T。',
    );
    if (skippedSignals)
      result.metadata.warnings.push(`${skippedSignals}个买入信号因可用现金不足跳过。`);
    return {
      ...result,
      stats: {
        ...result.stats,
        tCount: trades.length,
        totalProfit: trades.reduce((s, t) => s + t.pnl, 0),
        cumTPct: trades.reduce((s, t) => s + t.pnlPercent, 0),
        buyHoldReturn: result.stats.benchmarkReturn,
        reasons,
        tShares,
        baseShares,
        skippedSignals,
      },
    };
  }
}
