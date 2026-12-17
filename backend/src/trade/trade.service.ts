import { InvestmentCase } from '../investment-case/investment-case.entity';
import { facts } from '../portfolio/portfolio.math';
import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Trade } from './trade.entity';
import { calcFee, detectMarket } from './fee-calculator';
import { fetchHkdToCny, getHkdToCnySync } from './exchange-rate';

export interface HoldingSummary {
  symbol: string;
  stockName: string;
  remainingQuantity: number;
  /** 原币种平均成本（港股通为 HKD） */
  averageCost: number;
  /** 原币种持仓成本（港股通为 HKD） */
  totalCost: number;
  /** 港股通：港币兑人民币汇率（非港股通为 null） */
  hkdToCnyRate?: number | null;
  /** 人民币口径平均成本（港股通已按汇率折算） */
  averageCostCny: number;
  /** 人民币口径持仓成本（港股通已按汇率折算） */
  totalCostCny: number;
}

export interface BuyLot {
  id: number;
  symbol: string;
  stockName: string;
  price: number;
  quantity: number;
  remaining: number;
  tradeTime: string;
  takeProfit: number | null;
  stopLoss: number | null;
  notes: string;
}

export interface LotBreakdown {
  symbol: string;
  stockName: string;
  lots: BuyLot[];
}

export interface PositionLotView {
  tradeTime: string;
  price: number;
  quantity: number;
  remaining: number;
  takeProfit: number | null;
  stopLoss: number | null;
  notes: string;
}

export interface PositionView extends HoldingSummary {
  lots: PositionLotView[];
}

export interface TradeStats {
  totalTrades: number;
  winRate: number;
  avgPnlPercent: number;
  totalPnl: number;
  maxWin: number;
  maxLoss: number;
  /** 描述性统计：备注关键词与 FIFO 配对，不据此评价交易纪律 */
  buys?: number;
  noStopBuys?: number;
  momentumMentionBuys?: number;
  tTrades?: number;
  lossClosedAtOrBelowStop?: number;
  lossClosedAboveStop?: number;
  weekly?: WeeklyStat[];
  perSymbol?: PerSymbolStat[];
}

export interface PerSymbolStat {
  symbol: string;
  stockName: string;
  trades: number;
  buys: number;
  sells: number;
  closed: number;
  wins: number;
  realizedPnl: number;
  buyAmount: number;
  sellAmount: number;
  buyFee: number;
  sellFee: number;
  totalFee: number;
}

export interface WeeklyStat {
  weekStart: string;
  trades: number;
  realizedPnl: number;
  closed: number;
  wins: number;
}

export interface TradeFilter {
  keyword?: string;
  symbol?: string;
  startDate?: string;
  endDate?: string;
}

@Injectable()
export class TradeService {
  constructor(
    @InjectRepository(Trade)
    private readonly repo: Repository<Trade>,
    @InjectRepository(InvestmentCase) private readonly cases?: Repository<InvestmentCase>,
  ) {}

  async findAll(userId: number, filter?: TradeFilter): Promise<Trade[]> {
    let query = this.repo.createQueryBuilder('trade').where('trade.userId = :userId', { userId });

    if (filter?.keyword) {
      const keyword = `%${filter.keyword.toUpperCase()}%`;
      const keywordLower = `%${filter.keyword}%`;
      query = query.andWhere('(trade.symbol LIKE :keyword OR trade.stockName LIKE :keywordLower)', {
        keyword,
        keywordLower,
      });
    }

    if (filter?.symbol) {
      query = query.andWhere('trade.symbol = :symbol', { symbol: filter.symbol.toUpperCase() });
    }

    if (filter?.startDate && filter?.endDate) {
      const endDate = new Date(filter.endDate);
      endDate.setDate(endDate.getDate() + 1);
      query = query.andWhere('trade.tradeTime BETWEEN :startDate AND :endDate', {
        startDate: new Date(filter.startDate),
        endDate,
      });
    } else if (filter?.startDate) {
      query = query.andWhere('trade.tradeTime >= :startDate', {
        startDate: new Date(filter.startDate),
      });
    } else if (filter?.endDate) {
      const endDate = new Date(filter.endDate);
      endDate.setDate(endDate.getDate() + 1);
      query = query.andWhere('trade.tradeTime < :endDate', { endDate });
    }

    return query.orderBy('trade.tradeTime', 'DESC').getMany();
  }

  private async applyHkdRate(trade: Trade, manualRate: number | null | undefined) {
    if (detectMarket(trade.symbol) !== 'HK_CONNECT') {
      trade.hkdToCnyRate = null;
      trade.hkdRateSource = null;
      return null;
    }
    if (manualRate != null) {
      if (typeof manualRate !== 'number' || !Number.isFinite(manualRate) || manualRate < 0.00001 || manualRate > 999.99999) {
        throw new BadRequestException('交割单汇率须为有效正数');
      }
      trade.hkdToCnyRate = Number(manualRate.toFixed(5));
      trade.hkdRateSource = 'statement';
    } else if (!trade.hkdToCnyRate) {
      trade.hkdToCnyRate = await fetchHkdToCny().catch(() => getHkdToCnySync());
      trade.hkdRateSource = 'estimate';
    }
    return Number(trade.hkdToCnyRate);
  }

  async create(userId: number, data: Partial<Trade>): Promise<Trade> {
    const trade = this.repo.create({
      ...data,
      userId,
    });
    trade.hkdToCnyRate = null;
    trade.hkdRateSource = null;
    const market = detectMarket(trade.symbol);
    const hkdRate = await this.applyHkdRate(trade, data.hkdToCnyRate);
    // 自动计算手续费（A股本身人民币；港股通先算港币 fee 再 × rate 存人民币）
    try {
      const feeHkdOrCny = calcFee(
        trade.symbol,
        trade.direction as 'BUY' | 'SELL',
        Number(trade.price),
        Number(trade.quantity),
      );
      if (market === 'HK_CONNECT' && hkdRate) {
        trade.fee = Math.round(feeHkdOrCny * hkdRate * 100) / 100;
      } else {
        trade.fee = feeHkdOrCny;
      }
    } catch {
      trade.fee = null;
    }
    const investmentCase = await this.cases?.findOneBy({ userId, symbol: trade.symbol });
    trade.decisionSnapshot = investmentCase
      ? {
          caseVersion: investmentCase.version,
          capturedAt: new Date().toISOString(),
          caseSavedAt: new Date(investmentCase.updatedAt).toISOString(),
          existedAtTrade:
            new Date(investmentCase.updatedAt).getTime() <= new Date(trade.tradeTime).getTime(),
          data: investmentCase.data,
          tradeFacts: facts({ ...trade, tradeTime: new Date(trade.tradeTime).toISOString() }),
        }
      : null;
    return this.repo.save(trade);
  }

  async update(userId: number, id: number, data: Partial<Trade>): Promise<Trade | null> {
    const trade = await this.repo.findOneBy({ id, userId });
    if (!trade) return null;
    // Immutable decision snapshots and ownership cannot be overwritten by a trade edit.
    const fields = [
      'symbol',
      'stockName',
      'direction',
      'price',
      'quantity',
      'tradeTime',
      'notes',
      'takeProfit',
      'stopLoss',
    ] as const;
    for (const field of fields) if (data[field] !== undefined) (trade as any)[field] = data[field];
    const market = detectMarket(trade.symbol);
    const hkdRate = await this.applyHkdRate(trade, data.hkdToCnyRate);
    // 自动重算手续费
    try {
      const feeHkdOrCny = calcFee(
        trade.symbol,
        trade.direction as 'BUY' | 'SELL',
        Number(trade.price),
        Number(trade.quantity),
      );
      if (market === 'HK_CONNECT' && hkdRate) {
        trade.fee = Math.round(feeHkdOrCny * hkdRate * 100) / 100;
      } else {
        trade.fee = feeHkdOrCny;
      }
    } catch {
      trade.fee = null;
    }
    return this.repo.save(trade);
  }

  async remove(userId: number, id: number): Promise<boolean> {
    const result = await this.repo.delete({ id, userId });
    return (result.affected ?? 0) > 0;
  }

  async getStats(userId: number, filter?: TradeFilter): Promise<TradeStats> {
    let query = this.repo.createQueryBuilder('trade').where('trade.userId = :userId', { userId });

    if (filter?.keyword) {
      const keyword = `%${filter.keyword.toUpperCase()}%`;
      const keywordLower = `%${filter.keyword}%`;
      query = query.andWhere('(trade.symbol LIKE :keyword OR trade.stockName LIKE :keywordLower)', {
        keyword,
        keywordLower,
      });
    }

    if (filter?.symbol) {
      query = query.andWhere('trade.symbol = :symbol', { symbol: filter.symbol.toUpperCase() });
    }

    if (filter?.startDate && filter?.endDate) {
      const endDate = new Date(filter.endDate);
      endDate.setDate(endDate.getDate() + 1);
      query = query.andWhere('trade.tradeTime BETWEEN :startDate AND :endDate', {
        startDate: new Date(filter.startDate),
        endDate,
      });
    } else if (filter?.startDate) {
      query = query.andWhere('trade.tradeTime >= :startDate', {
        startDate: new Date(filter.startDate),
      });
    } else if (filter?.endDate) {
      const endDate = new Date(filter.endDate);
      endDate.setDate(endDate.getDate() + 1);
      query = query.andWhere('trade.tradeTime < :endDate', { endDate });
    }

    const trades = await query.orderBy('trade.tradeTime', 'ASC').getMany();

    if (trades.length === 0) {
      return { totalTrades: 0, winRate: 0, avgPnlPercent: 0, totalPnl: 0, maxWin: 0, maxLoss: 0 };
    }

    const grouped = new Map<string, Trade[]>();
    for (const t of trades) {
      const list = grouped.get(t.symbol) || [];
      list.push(t);
      grouped.set(t.symbol, list);
    }

    // per-symbol 累计器
    const perSymbolMap = new Map<
      string,
      {
        symbol: string;
        stockName: string;
        trades: number;
        buys: number;
        sells: number;
        closed: number;
        wins: number;
        realizedPnl: number;
        buyAmount: number;
        sellAmount: number;
        buyFee: number;
        sellFee: number;
        totalFee: number;
      }
    >();
    const ensurePerSymbol = (symbol: string, stockName: string) => {
      const entry = perSymbolMap.get(symbol);
      if (entry) return entry;
      const created = {
        symbol,
        stockName,
        trades: 0,
        buys: 0,
        sells: 0,
        closed: 0,
        wins: 0,
        realizedPnl: 0,
        buyAmount: 0,
        sellAmount: 0,
        buyFee: 0,
        sellFee: 0,
        totalFee: 0,
      };
      perSymbolMap.set(symbol, created);
      return created;
    };

    let wins = 0;
    let closedTrades = 0;
    let totalPnl = 0;
    let maxWin = 0;
    let maxLoss = 0;
    const pnlPercents: number[] = [];

    // 关键词只描述备注内容，不认定为追涨或违规。
    const MOMENTUM_MENTION_RE = /追高|追涨|打板|涨停|突破/;
    const T_RE = /做T|短T|T段|高抛低吸|回转|倒T|正T/;
    let buys = 0;
    let noStopBuys = 0;
    let momentumMentionBuys = 0;
    let tTrades = 0;
    let lossClosedAtOrBelowStop = 0; // 亏损平仓价 <= 买入止损价
    let lossClosedAboveStop = 0; // 亏损平仓价 > 买入止损价，不能推断曾触及止损
    const weeklyMap = new Map<string, WeeklyStat>();

    const weekStartOf = (d: Date): string => {
      const day = (d.getDay() + 6) % 7; // 周一为 0
      const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
    };

    for (const t of trades) {
      const notes = t.notes || '';
      const ps = ensurePerSymbol(t.symbol, t.stockName || t.symbol);
      // 港股通：price 是 HKD，金额需要 × 汇率转成 CNY 再累计
      const rate = t.hkdToCnyRate ? Number(t.hkdToCnyRate) : 1;
      const market = detectMarket(t.symbol);
      const effectiveRate = market === 'HK_CONNECT' ? rate : 1;
      const cnyPrice = Number(t.price) * effectiveRate;
      const amountCny = cnyPrice * Number(t.quantity);
      const feeCny = Number(t.fee) || 0;
      ps.trades++;
      if (t.direction === 'BUY') {
        buys++;
        ps.buys++;
        ps.buyAmount += amountCny;
        ps.buyFee += feeCny;
        ps.totalFee += feeCny;
        if (t.stopLoss == null) noStopBuys++;
        if (MOMENTUM_MENTION_RE.test(notes)) momentumMentionBuys++;
        if (T_RE.test(notes)) tTrades++;
      } else if (t.direction === 'SELL') {
        ps.sells++;
        ps.sellAmount += amountCny;
        ps.sellFee += feeCny;
        ps.totalFee += feeCny;
      }
      const wk = weekStartOf(t.tradeTime instanceof Date ? t.tradeTime : new Date(t.tradeTime));
      const stat = weeklyMap.get(wk) || {
        weekStart: wk,
        trades: 0,
        realizedPnl: 0,
        closed: 0,
        wins: 0,
      };
      stat.trades++;
      weeklyMap.set(wk, stat);
    }

    for (const [symbol, symbolTrades] of grouped) {
      // 按实际持仓数量做 FIFO 匹配，支持一笔卖出跨多笔买入
      const buyQueue: {
        priceCny: number;
        remaining: number;
        stopLoss: number | null;
        buyFeePerShare: number;
      }[] = [];
      for (const t of symbolTrades) {
        const rate = t.hkdToCnyRate ? Number(t.hkdToCnyRate) : 1;
        const market = detectMarket(t.symbol);
        const effectiveRate = market === 'HK_CONNECT' ? rate : 1;
        const qty = Number(t.quantity);
        const priceCny = Number(t.price) * effectiveRate;
        const feeCny = Number(t.fee) || 0;
        if (t.direction === 'BUY') {
          buyQueue.push({
            priceCny,
            remaining: qty,
            stopLoss: t.stopLoss != null ? Number(t.stopLoss) : null,
            buyFeePerShare: qty > 0 ? feeCny / qty : 0,
          });
        } else if (t.direction === 'SELL') {
          let sellQty = qty;
          const sellPriceCny = priceCny;
          const ps = perSymbolMap.get(symbol);
          // 卖出手续费 CNY（存库时已经是 CNY，这里按 sell 数量比例分摊）
          const sellFeeTotalCny = feeCny;
          while (sellQty > 0 && buyQueue.length > 0) {
            const buy = buyQueue[0];
            const matched = Math.min(sellQty, buy.remaining);
            // 买卖都用 CNY price，fee 也是 CNY
            const grossCny = (sellPriceCny - buy.priceCny) * matched;
            const buyFeePortion = buy.buyFeePerShare * matched;
            const sellFeePortion = sellFeeTotalCny * (matched / sellQty);
            const pnl = grossCny - buyFeePortion - sellFeePortion;
            const pnlPct =
              buy.priceCny > 0 ? ((sellPriceCny - buy.priceCny) / buy.priceCny) * 100 : 0;

            totalPnl += pnl;
            pnlPercents.push(pnlPct);
            closedTrades++;

            if (pnl > 0) wins++;
            if (pnl > maxWin) maxWin = pnl;
            if (pnl < maxLoss) maxLoss = pnl;

            if (ps) {
              ps.closed++;
              ps.realizedPnl += pnl;
              if (pnl > 0) ps.wins++;
            }

            // 仅比较有止损价的亏损平仓批次；缺少触价历史时不判断执行及时性
            // stopLoss 在 trade 里存的也是 HKD，转成 CNY 后比较
            if (buy.stopLoss != null && pnl < 0) {
              const stopLossCny = buy.stopLoss * effectiveRate;
              if (sellPriceCny <= stopLossCny) {
                lossClosedAtOrBelowStop++;
              } else {
                lossClosedAboveStop++;
              }
            }

            // 周度已实现盈亏记在卖出所在周
            const wk = weekStartOf(
              t.tradeTime instanceof Date ? t.tradeTime : new Date(t.tradeTime),
            );
            const wstat = weeklyMap.get(wk);
            if (wstat) {
              wstat.realizedPnl += pnl;
              wstat.closed++;
              if (pnl > 0) wstat.wins++;
            }

            sellQty -= matched;
            buy.remaining -= matched;
            if (buy.remaining === 0) {
              buyQueue.shift();
            }
          }
        }
      }
    }

    const winRate = closedTrades > 0 ? wins / closedTrades : 0;
    const avgPnlPercent =
      pnlPercents.length > 0 ? pnlPercents.reduce((s, v) => s + v, 0) / pnlPercents.length : 0;

    const weekly = [...weeklyMap.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart));

    const perSymbol: PerSymbolStat[] = [...perSymbolMap.values()]
      .map((ps) => ({ ...ps }))
      .sort((a, b) => b.realizedPnl - a.realizedPnl);

    return {
      totalTrades: trades.length,
      winRate,
      avgPnlPercent,
      totalPnl,
      maxWin,
      maxLoss,
      buys,
      noStopBuys,
      momentumMentionBuys,
      tTrades,
      lossClosedAtOrBelowStop,
      lossClosedAboveStop,
      weekly,
      perSymbol,
    };
  }

  async getHoldings(userId: number, keyword?: string): Promise<HoldingSummary[]> {
    let query = this.repo.createQueryBuilder('trade').where('trade.userId = :userId', { userId });

    if (keyword) {
      const kw = `%${keyword.toUpperCase()}%`;
      const kwLower = `%${keyword}%`;
      query = query.andWhere('(trade.symbol LIKE :kw OR trade.stockName LIKE :kwLower)', {
        kw,
        kwLower,
      });
    }

    const trades = await query.orderBy('trade.tradeTime', 'ASC').getMany();

    // 按 symbol 分组 + FIFO 精确计算持仓
    const groupedTrades = new Map<string, { trades: Trade[]; stockName: string }>();
    for (const t of trades) {
      const entry = groupedTrades.get(t.symbol) || { trades: [], stockName: t.stockName || '' };
      entry.trades.push(t);
      if (t.stockName) entry.stockName = t.stockName;
      groupedTrades.set(t.symbol, entry);
    }

    const result: HoldingSummary[] = [];

    for (const [symbol, { trades: symbolTrades, stockName }] of groupedTrades) {
      // 港股通 price 是 HKD，成本/平均成本换算成人民币；非港股通 rate 恒为 1。
      const isHk = detectMarket(symbol) === 'HK_CONNECT';
      let totalRemaining = 0;
      // 摊薄成本法：累计净买入金额 = 累计买入 − 累计卖出。只要未清仓，
      // 卖出的盈亏都沉淀进剩余持仓成本（卖亏→剩余成本升高，卖盈→剩余成本降低）；
      // 一旦持仓归零（清仓，含超卖），累计盈亏已全部实现，重置累计成本。
      let netCostCny = 0;
      let netCostHkd = 0;
      let latestRate: number | null = null;

      for (const t of symbolTrades) {
        const price = Number(t.price);
        const qty = Number(t.quantity);
        const rate = isHk ? Number(t.hkdToCnyRate) || getHkdToCnySync() : 1;
        if (isHk) latestRate = rate;
        const priceCny = price * rate;
        if (t.direction === 'BUY') {
          totalRemaining += qty;
          netCostCny += priceCny * qty;
          netCostHkd += price * qty;
        } else if (t.direction === 'SELL') {
          totalRemaining -= qty;
          netCostCny -= priceCny * qty;
          netCostHkd -= price * qty;
          if (totalRemaining <= 0) {
            // 清仓：累计重置，下一次买入重新起算
            totalRemaining = 0;
            netCostCny = 0;
            netCostHkd = 0;
          }
        }
      }

      if (totalRemaining <= 0) continue;

      const totalCostCny = netCostCny;
      const totalCostHkd = netCostHkd;
      const avgCostHkd = totalCostHkd / totalRemaining;
      const avgCostCny = totalCostCny / totalRemaining;
      result.push({
        symbol,
        stockName,
        remainingQuantity: totalRemaining,
        averageCost: avgCostHkd,
        totalCost: totalCostHkd,
        hkdToCnyRate: isHk ? (latestRate ?? getHkdToCnySync()) : null,
        averageCostCny: avgCostCny,
        totalCostCny: totalCostCny,
      });
    }

    result.sort((a, b) => b.totalCost - a.totalCost);
    return result;
  }

  /**
   * 当前持仓 + 未清仓买入批次。
   * 供每日复盘注入实盘上下文、前端持仓风控展示复用。
   */
  async getPositionsWithLots(userId: number): Promise<PositionView[]> {
    const holdings = await this.getHoldings(userId);
    const result: PositionView[] = [];
    for (const h of holdings) {
      const { lots } = await this.getLots(userId, h.symbol);
      result.push({
        ...h,
        lots: lots.map((l) => ({
          tradeTime: l.tradeTime,
          price: l.price,
          quantity: l.quantity,
          remaining: l.remaining,
          takeProfit: l.takeProfit,
          stopLoss: l.stopLoss,
          notes: l.notes,
        })),
      });
    }
    return result;
  }

  /**
   * 所有交易过的代码（用于行情引擎补充订阅）。
   * 包含已清仓标的，保证历史持仓也有价格兜底。
   */
  async findAllTradedSymbols(): Promise<string[]> {
    const rows = await this.repo
      .createQueryBuilder('trade')
      .select('DISTINCT trade.symbol', 'symbol')
      .getRawMany<{ symbol: string }>();
    return rows.map((r) => r.symbol).filter(Boolean);
  }

  /** 用户历史交易过的所有股票（去重，含 symbol + stockName） */
  async findAllTradedStocks(userId: number): Promise<{ symbol: string; stockName: string }[]> {
    const rows = await this.repo
      .createQueryBuilder('trade')
      .select('trade.symbol', 'symbol')
      .addSelect('trade.stockName', 'stockName')
      .where('trade.userId = :userId', { userId })
      .getRawMany<{ symbol: string; stockName: string }>();

    const map = new Map<string, string>();
    for (const r of rows) {
      if (!r.symbol) continue;
      const existing = map.get(r.symbol);
      if (!existing && r.stockName) {
        map.set(r.symbol, r.stockName);
      } else if (!existing && !r.stockName) {
        map.set(r.symbol, '');
      }
    }
    return [...map.entries()].map(([symbol, stockName]) => ({ symbol, stockName }));
  }

  /** 有交易记录的用户（用于持仓守护告警同步） */
  async findDistinctUserIds(): Promise<number[]> {
    const rows = await this.repo
      .createQueryBuilder('trade')
      .select('DISTINCT trade.userId', 'userId')
      .getRawMany<{ userId: number }>();
    return rows.map((r) => Number(r.userId)).filter((n) => Number.isFinite(n));
  }

  async getLots(userId: number, symbol: string): Promise<LotBreakdown> {
    const upperSymbol = symbol.toUpperCase();
    const trades = await this.repo
      .createQueryBuilder('trade')
      .where('trade.userId = :userId AND trade.symbol = :symbol', {
        userId,
        symbol: upperSymbol,
      })
      .orderBy('trade.tradeTime', 'ASC')
      .getMany();

    // FIFO: 用带 id 的买入队列追踪每笔剩余
    interface LotWithId {
      id: number;
      symbol: string;
      stockName: string;
      price: number;
      quantity: number;
      remaining: number;
      tradeTime: string;
      takeProfit: number | null;
      stopLoss: number | null;
      notes: string;
    }

    const buyLots: LotWithId[] = [];
    for (const t of trades) {
      const price = Number(t.price);
      const qty = Number(t.quantity);
      if (t.direction === 'BUY') {
        buyLots.push({
          id: t.id,
          symbol: t.symbol,
          stockName: t.stockName || '',
          price,
          quantity: qty,
          remaining: qty,
          tradeTime: t.tradeTime instanceof Date ? t.tradeTime.toISOString() : String(t.tradeTime),
          takeProfit: t.takeProfit != null ? Number(t.takeProfit) : null,
          stopLoss: t.stopLoss != null ? Number(t.stopLoss) : null,
          notes: t.notes || '',
        });
      } else if (t.direction === 'SELL') {
        let sellQty = qty;
        while (sellQty > 0 && buyLots.length > 0) {
          const head = buyLots[0];
          const matched = Math.min(sellQty, head.remaining);
          head.remaining -= matched;
          sellQty -= matched;
          if (head.remaining === 0) buyLots.shift();
        }
      }
    }

    const lots = buyLots
      .filter((l) => l.remaining > 0)
      .map((l) => ({
        id: l.id,
        symbol: l.symbol,
        stockName: l.stockName,
        price: l.price,
        quantity: l.quantity,
        remaining: l.remaining,
        tradeTime: l.tradeTime,
        takeProfit: l.takeProfit,
        stopLoss: l.stopLoss,
        notes: l.notes,
      }))
      .sort((a, b) => new Date(b.tradeTime).getTime() - new Date(a.tradeTime).getTime());

    return {
      symbol: upperSymbol,
      stockName: trades.find((t) => t.stockName)?.stockName || upperSymbol,
      lots,
    };
  }
}
