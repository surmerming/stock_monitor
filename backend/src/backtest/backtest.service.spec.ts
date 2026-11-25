import { BadRequestException } from '@nestjs/common';
import { BacktestService, BacktestQuery, TBacktestQuery } from './backtest.service';
import { AkShareService, ChartQuote } from '../akshare/akshare.service';
import { StockService } from '../stock/stock.service';

const bar = (
  close: number,
  open = close,
  low = Math.min(close, open),
  high = Math.max(close, open),
) => ({ open, high, low, close, volume: 1000 });

function fixture(tail = [bar(10), bar(10), bar(10), bar(10)], warmup = 130) {
  const date = new Date('2020-01-01T00:00:00Z');
  const quotes: ChartQuote[] = [...Array.from({ length: warmup }, () => bar(10)), ...tail].map(
    (b) => {
      while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
      const result = { ...b, date: date.toISOString().slice(0, 10) };
      date.setUTCDate(date.getUTCDate() + 1);
      return result;
    },
  );
  const api = {
    getBacktestChart: jest.fn().mockResolvedValue({ quotes }),
    getQuote: jest.fn().mockResolvedValue({ name: 'Test' }),
  };
  const stocks = { normalizeSymbol: () => ({ akshare: 'AAPL' }) };
  const service = new BacktestService(
    api as unknown as AkShareService,
    stocks as unknown as StockService,
  );
  const query: BacktestQuery = {
    symbol: 'AAPL',
    startDate: quotes[warmup].date!,
    endDate: quotes[quotes.length - 1].date!,
    filters: [{ field: 'price', operator: 'gt', value: 0 }],
    initialCapital: 10000,
    feeBps: 0,
    slippageBps: 0,
    holdDays: 0,
  };
  const tQuery: TBacktestQuery = {
    ...query,
    baseShares: 100,
    tShares: 200,
    requireShrink: false,
    maxHoldDays: 10,
    targetPct: 50,
    stopPct: 50,
  };
  return { service, api, query, tQuery, quotes };
}

describe('Backtest accounting and execution', () => {
  it('executes the previous close signal at the next open and retains a position after entry condition disappears', async () => {
    const f = fixture([bar(9), bar(11, 10), bar(12), bar(13)]);
    const r = await f.service.run({
      ...f.query,
      filters: [{ field: 'price', operator: 'lt', value: 10 }],
    });
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({
      signalDate: f.query.startDate,
      entryDate: f.quotes[131].date,
      entryPrice: 10,
      exitPrice: 13,
      exitReason: 'end',
      shares: 1000,
      pnl: 3000,
    });
    expect(r.equity.at(-1)!.value).toBe(13000);
    expect(r.metadata.warmupBars).toBe(130);
    expect(f.api.getBacktestChart.mock.calls[0][1] < f.query.startDate).toBe(true);
  });

  it('uses independent exit conditions at the next open', async () => {
    const f = fixture([bar(9), bar(11, 10), bar(12), bar(13)]);
    const r = await f.service.run({
      ...f.query,
      exitFilters: [{ field: 'price', operator: 'gt', value: 10 }],
    });
    expect(r.trades[0]).toMatchObject({
      exitDate: f.quotes[132].date,
      exitPrice: 12,
      exitReason: 'signal',
    });
  });

  it('confirms ordinary stop at the close and executes the following gap price', async () => {
    const f = fixture([bar(10), bar(8, 10), bar(7), bar(8)]);
    const r = await f.service.run({ ...f.query, stopLoss: 5 });
    expect(r.trades[0]).toMatchObject({ entryPrice: 10, exitPrice: 7, exitReason: 'stop_loss' });
  });

  it('deducts both-side costs, respects lot size and conserves capital', async () => {
    const f = fixture();
    const r = await f.service.run({ ...f.query, feeBps: 10, slippageBps: 10, lotSize: 100 });
    const t = r.trades[0];
    expect(t.shares).toBe(900);
    expect(t.entryPrice).toBeCloseTo(10.01);
    expect(t.exitPrice).toBeCloseTo(9.99);
    expect(t.fees).toBeCloseTo(18);
    expect(t.pnl).toBeCloseTo(-36);
    expect(r.equity.at(-1)!.value).toBeCloseTo(10000 + t.pnl);
    expect(r.stats.totalFees).toBeCloseTo(t.fees);
    expect(r.benchmark.at(-1)!.value).toBeCloseTo(r.equity.at(-1)!.value);
    expect(r.stats.maxDrawdown).toBeGreaterThan(0);
  });

  it('serializes no-loss and no-trade statistics without Infinity', async () => {
    const f = fixture([bar(10), bar(10), bar(11), bar(12)]);
    const r = await f.service.run(f.query);
    expect(JSON.parse(JSON.stringify(r)).stats.profitFactor).toBeNull();
    expect(r.stats.maxLoss).toBe(0);
    const empty = await f.service.run({
      ...f.query,
      filters: [{ field: 'price', operator: 'lt', value: 1 }],
    });
    expect(empty.stats.totalTrades).toBe(0);
    expect(empty.stats.totalReturn).toBe(0);
    expect(empty.stats.payoffRatio).toBeNull();
  });

  it('rejects insufficient warmup, unavailable coverage and malformed parameters', async () => {
    const short = fixture(undefined, 40);
    await expect(short.service.run(short.query)).rejects.toThrow('预热不足');
    const f = fixture();
    await expect(f.service.run({ ...f.query, startDate: '2010-01-01' })).rejects.toThrow(
      '覆盖不足',
    );
    for (const patch of [
      { initialCapital: 0 },
      { initialCapital: null },
      { positionSize: 101 },
      { feeBps: -1 },
      { lotSize: 0 },
      { holdDays: 0.5 },
      { endDate: '2020-02-31' },
      { filters: [{ field: 'invalid', operator: 'gt', value: 0 }] },
    ]) {
      await expect(f.service.run({ ...f.query, ...patch } as BacktestQuery)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    }
  });

  it('sorts and deduplicates bars, rejecting invalid prices', async () => {
    const f = fixture();
    f.api.getBacktestChart.mockResolvedValueOnce({
      quotes: [...f.quotes].reverse().concat(f.quotes[131]),
    });
    const r = await f.service.run(f.query);
    expect(r.equity).toHaveLength(4);
    f.api.getBacktestChart.mockResolvedValueOnce({
      quotes: f.quotes.map((q, i) => (i === 131 ? { ...q, close: -1 } : q)),
    });
    await expect(f.service.run(f.query)).rejects.toThrow('无效OHLCV');
  });
});

describe('T strategy portfolio accounting', () => {
  it('marks unrealized losses and liquidates at end; incremental account P&L equals T P&L', async () => {
    const f = fixture([bar(9), bar(8, 9), bar(8), bar(8)]);
    const r = await f.service.runTStrategy(f.tQuery);
    expect(r.trades[0]).toMatchObject({
      entryPrice: 9,
      exitPrice: 8,
      pnl: -200,
      exitReason: 'end',
    });
    // Base: 100 shares entered at 9. T: 200 shares at 9. Both mark to 8.
    expect(r.equity[1].value).toBe(9700);
    expect(r.equity.at(-1)!.value - r.benchmark.at(-1)!.value).toBeCloseTo(r.stats.totalProfit);
    expect(r.stats.maxDrawdown).toBeCloseTo(3);
    const larger = await f.service.runTStrategy({ ...f.tQuery, tShares: 400 });
    expect(larger.stats.maxDrawdown).toBeGreaterThan(r.stats.maxDrawdown);
  });

  it('fills a gap below stop at the open, and never exits on entry day', async () => {
    const f = fixture([bar(9), bar(8, 9, 6, 10), bar(6), bar(6)]);
    const r = await f.service.runTStrategy({ ...f.tQuery, stopPct: 10 });
    expect(r.trades[0]).toMatchObject({
      entryDate: f.quotes[131].date,
      exitDate: f.quotes[132].date,
      exitPrice: 6,
      exitReason: 't_stop',
    });
  });

  it('uses conservative stop-first ordering when both thresholds are touched', async () => {
    const f = fixture([bar(9), bar(9), bar(9, 9, 7, 11), bar(9)]);
    const r = await f.service.runTStrategy({ ...f.tQuery, stopPct: 10, targetPct: 10 });
    expect(r.trades[0].exitReason).toBe('t_stop');
    expect(r.trades[0].exitPrice).toBeCloseTo(8.1);
  });

  it('skips unaffordable T orders and rejects unaffordable base positions', async () => {
    const f = fixture([bar(9), bar(9), bar(9), bar(9)]);
    const r = await f.service.runTStrategy({ ...f.tQuery, initialCapital: 1000 });
    expect(r.stats.skippedSignals).toBeGreaterThan(0);
    expect(r.trades).toHaveLength(0);
    expect(r.stats.excessReturn).toBeCloseTo(0);
    await expect(f.service.runTStrategy({ ...f.tQuery, initialCapital: 100 })).rejects.toThrow(
      '不足以建立底仓',
    );
  });

  it('permits a smaller target than stop and reconciles fees with benchmark', async () => {
    const f = fixture([bar(9), bar(9), bar(9), bar(9)]);
    const r = await f.service.runTStrategy({
      ...f.tQuery,
      targetPct: 1,
      stopPct: 2,
      feeBps: 10,
      slippageBps: 10,
    });
    expect(r.stats.totalFees).toBeGreaterThan(r.trades.reduce((s, t) => s + t.fees, 0));
    expect(r.equity.at(-1)!.value - r.benchmark.at(-1)!.value).toBeCloseTo(r.stats.totalProfit);
    expect(r.stats.reasons.end).toBe(1);
  });
});
