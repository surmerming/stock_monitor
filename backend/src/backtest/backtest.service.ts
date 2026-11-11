import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { AkShareService, ChartQuote } from '../akshare/akshare.service';
import { StockService } from '../stock/stock.service';
import { getCnName } from '../common/cn-names';
import { OHLCV, computeIndicators } from '../screener/technical.util';

export interface BacktestFilter {
  field: string;
  operator: 'gt' | 'lt' | 'gte' | 'lte' | 'between';
  value: number;
  value2?: number;
}

export interface BacktestQuery {
  symbol: string;
  filters: BacktestFilter[];
  startDate: string;
  endDate: string;
  initialCapital?: number;
  positionSize?: number;
  stopLoss?: number;
  takeProfit?: number;
  holdDays?: number;
}

interface DayBar extends OHLCV {
  date: string;
}

interface Trade {
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  pnl: number;
  pnlPercent: number;
  holdDays: number;
  exitReason: 'signal' | 'stop_loss' | 'take_profit' | 'max_hold' | 'end';
}

export interface BacktestResult {
  symbol: string;
  symbolName: string;
  trades: Trade[];
  equity: { date: string; value: number }[];
  benchmark: { date: string; value: number }[];
  stats: {
    totalReturn: number;
    benchmarkReturn: number;
    annualizedReturn: number;
    maxDrawdown: number;
    sharpeRatio: number;
    winRate: number;
    profitFactor: number;
    totalTrades: number;
    avgHoldDays: number;
    avgPnlPercent: number;
    maxWin: number;
    maxLoss: number;
  };
}

@Injectable()
export class BacktestService {
  private readonly logger = new Logger(BacktestService.name);

  constructor(
    private readonly akShareService: AkShareService,
    private readonly stockService: StockService,
  ) {}

  private async fetchBars(symbol: string, startDate: string, endDate: string): Promise<DayBar[]> {
    const { akshare: akSymbol } = this.stockService.normalizeSymbol(symbol);
    const chart = await this.akShareService.getChart(akSymbol, 'daily');

    if (!chart?.quotes) return [];

    return chart.quotes
      .filter((q: ChartQuote) => q.close != null)
      .map((q: ChartQuote) => ({
        date: q.date || '',
        open: q.open ?? q.close,
        high: q.high ?? q.close,
        low: q.low ?? q.close,
        close: q.close,
        volume: q.volume ?? 0,
      }))
      .filter((bar) => bar.date >= startDate && bar.date <= endDate);
  }

  private matchFilter(val: number | null, filter: BacktestFilter): boolean {
    if (val == null) return false;
    switch (filter.operator) {
      case 'gt':
        return val > filter.value;
      case 'lt':
        return val < filter.value;
      case 'gte':
        return val >= filter.value;
      case 'lte':
        return val <= filter.value;
      case 'between':
        return val >= filter.value && val <= (filter.value2 ?? Infinity);
      default:
        return true;
    }
  }

  private computeRollingIndicators(
    bars: OHLCV[],
    windowSize: number,
  ): Record<string, number | null> {
    if (bars.length < windowSize) {
      return computeIndicators(bars);
    }
    return computeIndicators(bars.slice(-windowSize));
  }

  private checkSignal(bars: DayBar[], endIdx: number, filters: BacktestFilter[]): boolean {
    const window = bars.slice(0, endIdx + 1);
    const indicators = this.computeRollingIndicators(window, 300);

    const price = window[window.length - 1].close;
    const prevClose = window.length >= 2 ? window[window.length - 2].close : price;
    const changePercent = prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0;
    const vol = window[window.length - 1].volume;
    const high = window[window.length - 1].high;
    const low = window[window.length - 1].low;

    const fieldValues: Record<string, number | null> = {
      ...indicators,
      price,
      changePercent,
      volume: vol,
      amplitude: prevClose > 0 ? ((high - low) / prevClose) * 100 : null,
      turnover: vol * price,
    };

    return filters.every((f) => this.matchFilter(fieldValues[f.field] ?? null, f));
  }

  async run(query: BacktestQuery): Promise<BacktestResult> {
    const {
      symbol,
      filters,
      startDate,
      endDate,
      initialCapital = 100000,
      positionSize = 100,
      stopLoss,
      takeProfit,
      holdDays = 0,
    } = query;

    const allBars = await this.fetchBars(symbol, startDate, endDate);
    if (allBars.length === 0) {
      throw new BadRequestException(`未找到 ${symbol} 在所选时间范围内的历史行情`);
    }

    const startIdx = allBars.findIndex((b) => b.date >= startDate);
    if (startIdx < 0) throw new BadRequestException('起始日期不在可用历史行情范围内');

    let symbolName = symbol;
    try {
      const { akshare: akSymbol } = this.stockService.normalizeSymbol(symbol);
      const q = await this.akShareService.getQuote(akSymbol);
      symbolName = getCnName(akSymbol, q?.name || symbol);
    } catch {}

    const trades: Trade[] = [];
    const equity: { date: string; value: number }[] = [];
    const benchmark: { date: string; value: number }[] = [];

    let cash = initialCapital;
    let position = 0;
    let entryPrice = 0;
    let entryDate = '';
    let entryIdx = 0;

    const benchStartPrice = allBars[startIdx].close;
    const sizeRatio = positionSize / 100;

    for (let i = startIdx; i < allBars.length; i++) {
      const bar = allBars[i];
      const currentValue = position > 0 ? cash + position * bar.close : cash;

      equity.push({ date: bar.date, value: currentValue });
      benchmark.push({
        date: bar.date,
        value: initialCapital * (bar.close / benchStartPrice),
      });

      if (position > 0) {
        const pnlPct = ((bar.close - entryPrice) / entryPrice) * 100;
        const daysHeld = i - entryIdx;
        let exitReason: Trade['exitReason'] | null = null;

        if (stopLoss && pnlPct <= -stopLoss) {
          exitReason = 'stop_loss';
        } else if (takeProfit && pnlPct >= takeProfit) {
          exitReason = 'take_profit';
        } else if (holdDays > 0 && daysHeld >= holdDays) {
          exitReason = 'max_hold';
        } else if (i === allBars.length - 1) {
          exitReason = 'end';
        } else if (!this.checkSignal(allBars, i, filters) && daysHeld >= 1) {
          exitReason = 'signal';
        }

        if (exitReason) {
          const exitPrice = bar.close;
          const pnl = position * (exitPrice - entryPrice);
          trades.push({
            entryDate,
            entryPrice,
            exitDate: bar.date,
            exitPrice,
            pnl,
            pnlPercent: pnlPct,
            holdDays: daysHeld,
            exitReason,
          });
          cash += position * exitPrice;
          position = 0;
        }
      } else {
        if (i < allBars.length - 1 && this.checkSignal(allBars, i, filters)) {
          const investAmount = cash * sizeRatio;
          const shares = Math.floor(investAmount / bar.close);
          if (shares > 0) {
            position = shares;
            entryPrice = bar.close;
            entryDate = bar.date;
            entryIdx = i;
            cash -= shares * bar.close;
          }
        }
      }
    }

    const finalValue = equity.length > 0 ? equity[equity.length - 1].value : initialCapital;
    const totalReturn = ((finalValue - initialCapital) / initialCapital) * 100;
    const benchFinal =
      benchmark.length > 0 ? benchmark[benchmark.length - 1].value : initialCapital;
    const benchmarkReturn = ((benchFinal - initialCapital) / initialCapital) * 100;

    const dayCount = equity.length;
    const years = dayCount / 252;
    const annualizedReturn =
      years > 0 ? (Math.pow(finalValue / initialCapital, 1 / years) - 1) * 100 : 0;

    let peak = initialCapital;
    let maxDrawdown = 0;
    for (const e of equity) {
      if (e.value > peak) peak = e.value;
      const dd = ((peak - e.value) / peak) * 100;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }

    const wins = trades.filter((t) => t.pnl > 0);
    const losses = trades.filter((t) => t.pnl <= 0);
    const winRate = trades.length > 0 ? (wins.length / trades.length) * 100 : 0;

    const totalWin = wins.reduce((s, t) => s + t.pnl, 0);
    const totalLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
    const profitFactor = totalLoss > 0 ? totalWin / totalLoss : totalWin > 0 ? Infinity : 0;

    const dailyReturns: number[] = [];
    for (let i = 1; i < equity.length; i++) {
      dailyReturns.push((equity[i].value - equity[i - 1].value) / equity[i - 1].value);
    }
    const avgDailyReturn =
      dailyReturns.length > 0 ? dailyReturns.reduce((s, r) => s + r, 0) / dailyReturns.length : 0;
    const stdDailyReturn =
      dailyReturns.length > 1
        ? Math.sqrt(
            dailyReturns.reduce((s, r) => s + (r - avgDailyReturn) ** 2, 0) /
              (dailyReturns.length - 1),
          )
        : 0;
    const sharpeRatio = stdDailyReturn > 0 ? (avgDailyReturn / stdDailyReturn) * Math.sqrt(252) : 0;

    const avgHoldDays =
      trades.length > 0 ? trades.reduce((s, t) => s + t.holdDays, 0) / trades.length : 0;
    const avgPnlPercent =
      trades.length > 0 ? trades.reduce((s, t) => s + t.pnlPercent, 0) / trades.length : 0;
    const maxWin = trades.length > 0 ? Math.max(...trades.map((t) => t.pnlPercent)) : 0;
    const maxLoss = trades.length > 0 ? Math.min(...trades.map((t) => t.pnlPercent)) : 0;

    return {
      symbol,
      symbolName,
      trades,
      equity: this.samplePoints(equity, 500),
      benchmark: this.samplePoints(benchmark, 500),
      stats: {
        totalReturn,
        benchmarkReturn,
        annualizedReturn,
        maxDrawdown,
        sharpeRatio,
        winRate,
        profitFactor,
        totalTrades: trades.length,
        avgHoldDays,
        avgPnlPercent,
        maxWin,
        maxLoss,
      },
    };
  }

  private samplePoints(
    arr: { date: string; value: number }[],
    maxPoints: number,
  ): { date: string; value: number }[] {
    if (arr.length <= maxPoints) return arr;
    const step = arr.length / maxPoints;
    const result: { date: string; value: number }[] = [];
    for (let i = 0; i < maxPoints; i++) {
      result.push(arr[Math.floor(i * step)]);
    }
    if (result[result.length - 1] !== arr[arr.length - 1]) {
      result.push(arr[arr.length - 1]);
    }
    return result;
  }

  // ===================== 做T参数回测 =====================

  async runTStrategy(query: TBacktestQuery): Promise<TBacktestResult> {
    const {
      symbol,
      startDate,
      endDate,
      pullbackPct = 2,
      targetPct = 2,
      stopPct = 1.5,
      maxHoldDays = 3,
      requireShrink = true,
      tShares = 2000,
    } = query;

    if (targetPct <= 0 || stopPct <= 0 || pullbackPct <= 0) {
      throw new BadRequestException('回撤/目标/止损参数必须大于0');
    }
    if (targetPct <= stopPct) {
      throw new BadRequestException('T目标应大于T止损，否则期望收益为负');
    }

    // 多取 120 天做 MA20 预热
    const warm = new Date(`${startDate}T00:00:00Z`);
    warm.setUTCDate(warm.getUTCDate() - 120);
    const warmStart = warm.toISOString().slice(0, 10);

    const allBars = await this.fetchBars(symbol, warmStart, endDate);
    if (allBars.length < 25) {
      throw new BadRequestException(
        `未找到 ${symbol} 足够的历史行情（仅 ${allBars.length} 根K线）`,
      );
    }

    const startIdx = allBars.findIndex((b) => b.date >= startDate);
    if (startIdx < 0) {
      throw new BadRequestException('起始日期不在可用历史行情范围内');
    }

    let symbolName = symbol;
    try {
      const { akshare: akSymbol } = this.stockService.normalizeSymbol(symbol);
      const q = await this.akShareService.getQuote(akSymbol);
      symbolName = getCnName(akSymbol, q?.name || symbol);
    } catch {}

    // 均线数组
    const ma20: (number | null)[] = new Array(allBars.length).fill(null);
    const volMa5: (number | null)[] = new Array(allBars.length).fill(null);
    for (let i = 0; i < allBars.length; i++) {
      if (i >= 19) {
        let s = 0;
        for (let j = i - 19; j <= i; j++) s += allBars[j].close;
        ma20[i] = s / 20;
      }
      if (i >= 4) {
        let s = 0;
        for (let j = i - 4; j <= i; j++) s += allBars[j].volume;
        volMa5[i] = s / 5;
      }
    }

    const trades: TTrade[] = [];
    let tLot: { entryIdx: number; entryPrice: number } | null = null;
    let cumTPct = 0; // 每次 T 的收益率累加（按机动仓口径）
    const baseEntry = allBars[startIdx].close;
    const equityCurve: number[] = []; // 底仓净值 + 累计T收益（%口径）
    let peak = -Infinity;
    let maxDrawdown = 0;
    const reasons: Record<string, number> = { t_target: 0, t_stop: 0, t_timeout: 0 };

    for (let i = startIdx; i < allBars.length; i++) {
      const bar = allBars[i];

      // 先处理卖出（T+1：买入次日才可卖；同日触线保守起见先看止损）
      if (tLot && i > tLot.entryIdx) {
        const targetPrice = tLot.entryPrice * (1 + targetPct / 100);
        const stopPrice = tLot.entryPrice * (1 - stopPct / 100);
        let exitPrice: number | null = null;
        let reason: TTrade['exitReason'] | null = null;

        if (bar.low <= stopPrice) {
          exitPrice = stopPrice;
          reason = 't_stop';
        } else if (bar.high >= targetPrice) {
          exitPrice = targetPrice;
          reason = 't_target';
        } else if (i - tLot.entryIdx >= maxHoldDays) {
          exitPrice = bar.close;
          reason = 't_timeout';
        }

        if (exitPrice != null && reason) {
          const pnlPercent = ((exitPrice - tLot.entryPrice) / tLot.entryPrice) * 100;
          trades.push({
            entryDate: allBars[tLot.entryIdx].date,
            entryPrice: Number(tLot.entryPrice.toFixed(4)),
            exitDate: bar.date,
            exitPrice: Number(exitPrice.toFixed(4)),
            pnl: Number((pnlPercent / 100 * tLot.entryPrice * tShares).toFixed(2)),
            pnlPercent: Number(pnlPercent.toFixed(2)),
            holdDays: i - tLot.entryIdx,
            exitReason: reason,
          });
          cumTPct += pnlPercent;
          reasons[reason] = (reasons[reason] ?? 0) + 1;
          tLot = null;
        }
      }

      // 低吸条件：收盘跌破 MA20 一定幅度 +（可选）缩量（量 < 0.8 × 5日均量）
      if (!tLot) {
        const ma = ma20[i];
        const vma = volMa5[i];
        const belowSupport = ma != null && bar.close <= ma * (1 - pullbackPct / 100);
        const shrunk = !requireShrink || vma == null || bar.volume < vma * 0.8;
        if (belowSupport && shrunk) {
          tLot = { entryIdx: i, entryPrice: bar.close };
        }
      }

      const basePct = (bar.close / baseEntry) * 100;
      const totalPct = basePct + cumTPct;
      equityCurve.push(totalPct);
      if (totalPct > peak) peak = totalPct;
      const dd = peak > 0 ? ((peak - totalPct) / peak) * 100 : 0;
      if (dd > maxDrawdown) maxDrawdown = dd;
    }

    const buyHoldReturn = (allBars[allBars.length - 1].close / baseEntry - 1) * 100;
    const wins = trades.filter((t) => t.pnlPercent > 0);
    const winRate = trades.length > 0 ? (wins.length / trades.length) * 100 : 0;
    const avgPnlPercent =
      trades.length > 0
        ? trades.reduce((s, t) => s + t.pnlPercent, 0) / trades.length
        : 0;
    const totalProfit = trades.reduce((s, t) => s + t.pnl, 0);

    return {
      symbol,
      symbolName,
      trades,
      stats: {
        tCount: trades.length,
        winRate,
        avgPnlPercent,
        totalProfit,
        cumTPct,
        buyHoldReturn,
        maxDrawdown,
        reasons,
        tShares,
      },
    };
  }
}

export interface TBacktestQuery {
  symbol: string;
  startDate: string;
  endDate: string;
  /** 低吸：收盘低于 MA20 的幅度%（默认2） */
  pullbackPct?: number;
  /** T目标%（默认2） */
  targetPct?: number;
  /** T止损%（默认1.5） */
  stopPct?: number;
  /** T 最长持有天数（默认3） */
  maxHoldDays?: number;
  /** 是否要求缩量（量<0.8×5日均量，默认true） */
  requireShrink?: boolean;
  /** 每笔T股数（用于计算盈亏额，默认2000） */
  tShares?: number;
}

export interface TTrade {
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  pnl: number;
  pnlPercent: number;
  holdDays: number;
  exitReason: 't_target' | 't_stop' | 't_timeout';
}

export interface TBacktestResult {
  symbol: string;
  symbolName: string;
  trades: TTrade[];
  stats: {
    tCount: number;
    winRate: number;
    avgPnlPercent: number;
    totalProfit: number;
    cumTPct: number;
    buyHoldReturn: number;
    maxDrawdown: number;
    reasons: Record<string, number>;
    tShares: number;
  };
}
