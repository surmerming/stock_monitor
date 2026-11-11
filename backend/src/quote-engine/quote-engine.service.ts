import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import { StockService, StockQuote } from '../stock/stock.service';
import { WatchlistService } from '../watchlist/watchlist.service';
import { AlertEngineService } from '../alert/alert-engine.service';
import { AlertService } from '../alert/alert.service';
import { TradeService } from '../trade/trade.service';
import { getMarketSessions, getPollingInterval, MarketSession } from './market-hours';

interface SseEvent {
  data: string | object;
  id?: string;
  type?: string;
  retry?: number;
}

@Injectable()
export class QuoteEngineService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(QuoteEngineService.name);
  private cache = new Map<string, StockQuote>();
  private readonly updateSubject = new Subject<Record<string, StockQuote>>();
  private readonly alertSubject = new Subject<any[]>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  private static readonly MARKET_INDICES = [
    // A股指数
    '000001.SS',
    '399001.SZ',
    '399006.SZ',
    '000300.SS',
    '399005.SZ',
    // 港股指数
    '^HSI',
    '^HSCE',
    'HSTECH.HK',
    '^HSCC',
    '^HSNU',
    // 美股指数
    '^GSPC',
    '^DJI',
    '^IXIC',
    // A股行业指数
    '399997.SZ',
    '399967.SZ',
    '399395.SZ',
    // 大宗商品
    'GC=F',
    'SI=F',
    'CL=F',
    'HG=F',
    'NG=F',
    // 利率债券
    '^TNX',
    '^TYX',
    '^FVX',
    '^IRX',
    // 外汇宏观
    'CNY=X',
    '^VIX',
  ];

  private static readonly INDUSTRY_ETFS = [
    // 美股
    'XLK',
    'XLF',
    'XLV',
    'XLE',
    'XLY',
    'XLP',
    'XLI',
    'XLU',
    'XLB',
    'XLRE',
    'XLC',
    'SMH',
    'XBI',
    'KRE',
    'GDX',
    'XOP',
    'ITA',
    'TAN',
    'HACK',
    'ITB',
    'IYT',
    'JETS',
    // A股
    '512000.SS',
    '512800.SS',
    '512010.SS',
    '515030.SS',
    '515790.SS',
    '512660.SS',
    '512690.SS',
    '512200.SS',
    '512400.SS',
    '512980.SS',
    '512070.SS',
    '512170.SS',
    '159869.SZ',
    '512580.SS',
    '159995.SZ',
    '515880.SS',
    '516160.SS',
    '515230.SS',
    '159870.SZ',
    '515220.SS',
    '159766.SZ',
    '512600.SS',
    '159825.SZ',
    '512480.SS',
    // 港股
    '3033.HK',
    '3143.HK',
    '3174.HK',
    '3191.HK',
    '2845.HK',
    '2826.HK',
    '3193.HK',
    '3162.HK',
    '3058.HK',
    '3173.HK',
  ];

  constructor(
    private readonly stockService: StockService,
    private readonly watchlistService: WatchlistService,
    private readonly alertEngine: AlertEngineService,
    private readonly alertService: AlertService,
    private readonly tradeService: TradeService,
  ) {}

  async onModuleInit() {
    this.running = true;
    setTimeout(() => this.tick(), 2000);
    this.logger.log('Quote engine started');
  }

  onModuleDestroy() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.updateSubject.complete();
    this.alertSubject.complete();
    this.logger.log('Quote engine stopped');
  }

  private async tick() {
    if (!this.running) return;

    try {
      const watchlistItems = await this.watchlistService.findAllSymbols();
      const watchlistSymbols = watchlistItems.map((item) => item.symbol);

      // 持仓代码也必须订阅，否则持仓表会出现现价为“-”的缺口
      let tradedSymbols: string[] = [];
      try {
        tradedSymbols = await this.tradeService.findAllTradedSymbols();
      } catch (err) {
        this.logger.warn(`加载持仓代码失败: ${err.message}`);
      }

      const allSymbols = [
        ...QuoteEngineService.MARKET_INDICES,
        ...QuoteEngineService.INDUSTRY_ETFS,
        ...watchlistSymbols,
        ...tradedSymbols,
      ];
      const uniqueSymbols = [...new Set(allSymbols)];

      this.logger.debug(`Fetching ${uniqueSymbols.length} symbols`);
      const quotes = await this.stockService.fetchQuotesBatch(uniqueSymbols);

      for (const [symbol, quote] of quotes) {
        this.cache.set(symbol, quote);
      }

      const snapshot = Object.fromEntries(this.cache);
      this.updateSubject.next(snapshot);
      this.logger.debug(`Updated ${quotes.size} quotes`);

      try {
        const alerts = await this.alertEngine.checkRules(quotes);
        if (alerts.length > 0) {
          this.alertSubject.next(alerts);
          this.logger.log(`Triggered ${alerts.length} alert(s)`);
        }
      } catch (err) {
        this.logger.error(`Alert engine error: ${err.message}`);
      }

      try {
        await this.syncPositionGuards();
      } catch (err) {
        this.logger.warn(`Position guard sync error: ${err.message}`);
      }
    } catch (err) {
      this.logger.error(`Quote engine tick error: ${err.message}`);
    }

    const interval = getPollingInterval();
    this.logger.debug(
      `Next tick in ${interval / 1000}s (${interval < 60_000 ? 'trading' : 'off-hours'})`,
    );
    this.timer = setTimeout(() => this.tick(), interval);
  }

  getSnapshot(): Record<string, StockQuote> {
    return Object.fromEntries(this.cache);
  }

  /**
   * 保证指定代码有行情：缓存缺失时按需拉取。
   * 每日复盘/持仓风控使用，避免定时器未 tick 时拿到空价格。
   */
  async ensureQuotes(symbols: string[]): Promise<Record<string, StockQuote>> {
    const snapshot = this.getSnapshot();
    const missing = symbols.filter(
      (s) => !snapshot[s.toUpperCase()] && !snapshot[s],
    );
    if (!missing.length) return snapshot;
    try {
      const fetched = await this.stockService.fetchQuotesBatch(missing);
      const merged = { ...snapshot };
      fetched.forEach((quote, symbol) => {
        merged[symbol] = quote;
      });
      return merged;
    } catch (err) {
      this.logger.warn(`按需拉取行情失败: ${err.message}`);
      return snapshot;
    }
  }

  private lastGuardSyncAt = 0;

  /**
   * 持仓守护：把每个持仓批次的止盈/止损价同步为价格告警规则。
   * 每 5 分钟一次；批次清仓或价格变更后自动增删（source=position_guard）。
   * 触发后走既有告警链路（历史记录 + SSE 推送）。
   */
  private async syncPositionGuards(): Promise<void> {
    const now = Date.now();
    if (now - this.lastGuardSyncAt < 5 * 60 * 1000) return;
    this.lastGuardSyncAt = now;

    interface DesiredGuard {
      userId: number;
      symbol: string;
      type: 'price_below' | 'price_above';
      threshold: number;
    }

    const desired: DesiredGuard[] = [];
    for (const userId of await this.tradeService.findDistinctUserIds()) {
      const positions = await this.tradeService.getPositionsWithLots(userId);
      for (const p of positions) {
        for (const lot of p.lots) {
          if (lot.remaining <= 0) continue;
          if (lot.stopLoss != null) {
            desired.push({
              userId,
              symbol: p.symbol,
              type: 'price_below',
              threshold: Number(lot.stopLoss),
            });
          }
          if (lot.takeProfit != null) {
            desired.push({
              userId,
              symbol: p.symbol,
              type: 'price_above',
              threshold: Number(lot.takeProfit),
            });
          }
        }
      }
    }

    const keyOf = (userId: number, symbol: string, type: string, threshold: number) =>
      `${userId}|${symbol}|${type}|${threshold.toFixed(4)}`;

    const uniq = new Map<string, DesiredGuard>();
    for (const d of desired) {
      uniq.set(keyOf(d.userId, d.symbol, d.type, d.threshold), d);
    }

    const existing = await this.alertService.findGuardRules();
    const desiredKeys = new Set(uniq.keys());
    const stale = existing.filter(
      (r) => !desiredKeys.has(keyOf(r.userId, r.symbol, r.type, Number(r.threshold))),
    );
    if (stale.length) {
      await this.alertService.deleteRules(stale.map((r) => r.id));
    }

    const existingKeys = new Set(
      existing.map((r) => keyOf(r.userId, r.symbol, r.type, Number(r.threshold))),
    );
    let created = 0;
    for (const [key, d] of uniq) {
      if (existingKeys.has(key)) continue;
      await this.alertService.createRule(d.userId, {
        symbol: d.symbol,
        type: d.type,
        threshold: d.threshold,
        enabled: true,
        cooldownMinutes: 240,
        source: 'position_guard',
      });
      created++;
    }

    if (created || stale.length) {
      this.logger.log(`Position guards synced: +${created} -${stale.length}`);
    }
  }

  getMarketStatus(): MarketSession[] {
    return getMarketSessions();
  }

  subscribe(): Observable<SseEvent> {
    return new Observable((subscriber) => {
      const snapshot = this.getSnapshot();
      if (Object.keys(snapshot).length > 0) {
        subscriber.next({
          data: {
            type: 'snapshot',
            quotes: snapshot,
            marketStatus: this.getMarketStatus(),
            timestamp: new Date().toISOString(),
          },
        });
      }

      const quoteSub = this.updateSubject.subscribe((quotes) => {
        subscriber.next({
          data: {
            type: 'update',
            quotes,
            marketStatus: this.getMarketStatus(),
            timestamp: new Date().toISOString(),
          },
        });
      });

      const alertSub = this.alertSubject.subscribe((alerts) => {
        subscriber.next({
          data: {
            type: 'alert',
            alerts,
            timestamp: new Date().toISOString(),
          },
        });
      });

      const heartbeat = setInterval(() => {
        subscriber.next({
          data: {
            type: 'heartbeat',
            timestamp: new Date().toISOString(),
          },
        });
      }, 30_000);

      return () => {
        quoteSub.unsubscribe();
        alertSub.unsubscribe();
        clearInterval(heartbeat);
      };
    });
  }
}
