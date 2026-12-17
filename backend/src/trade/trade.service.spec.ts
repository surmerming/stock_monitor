import { Repository } from 'typeorm';
import { TradeService } from './trade.service';
import { Trade } from './trade.entity';

function statsFor(sellPrice: number, notes = '按计划突破买入') {
  const trades = [
    {
      symbol: 'TEST',
      direction: 'BUY',
      price: 100,
      quantity: 10,
      stopLoss: 90,
      notes,
      tradeTime: new Date('2026-11-01'),
    },
    {
      symbol: 'TEST',
      direction: 'SELL',
      price: sellPrice,
      quantity: 10,
      notes: '',
      tradeTime: new Date('2026-11-02'),
    },
  ];
  const query = {
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(trades),
  };
  const repo = { createQueryBuilder: () => query } as unknown as Repository<Trade>;
  return new TradeService(repo).getStats(1);
}

describe('trade statistics use descriptive facts rather than discipline judgments', () => {
  it('does not label an early loss exit above the stop as late', async () => {
    const stats = await statsFor(95);
    expect(stats.lossClosedAboveStop).toBe(1);
    expect(stats.lossClosedAtOrBelowStop).toBe(0);
    expect(stats).not.toHaveProperty('stopLossLate');
    expect(stats).not.toHaveProperty('stopLossTriggered');
    expect(stats.totalPnl).toBe(-50);
  });
  it('counts a loss at the stop without claiming timely execution', async () => {
    const stats = await statsFor(90);
    expect(stats.lossClosedAtOrBelowStop).toBe(1);
    expect(stats.lossClosedAboveStop).toBe(0);
  });
  it('describes keyword mentions without claiming the trade violated a plan', async () => {
    const stats = await statsFor(110, '不追高，等待突破确认');
    expect(stats.momentumMentionBuys).toBe(1);
    expect(stats).not.toHaveProperty('chaseBuys');
    expect(stats.lossClosedAboveStop).toBe(0);
    expect(stats.lossClosedAtOrBelowStop).toBe(0);
  });
});

function holdingsFor(trades: any[]) {
  const query = {
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue(trades),
  };
  const repo = { createQueryBuilder: () => query } as unknown as Repository<Trade>;
  return new TradeService(repo).getHoldings(1);
}

describe('holding cost uses diluted average with reset on close', () => {
  it('rolls a loss on a partial sell into the remaining position', async () => {
    // 中际旭创场景：200→卖100（亏损），亏损应沉淀进剩余100股，而非回到最近买入价
    const trades = [
      { symbol: '300308', direction: 'BUY', price: 460, quantity: 100, tradeTime: new Date('2026-11-24') },
      { symbol: '300308', direction: 'BUY', price: 508, quantity: 100, tradeTime: new Date('2026-11-30') },
      { symbol: '300308', direction: 'SELL', price: 510, quantity: 100, tradeTime: new Date('2026-12-02') },
      { symbol: '300308', direction: 'BUY', price: 410, quantity: 100, tradeTime: new Date('2026-12-10') },
      { symbol: '300308', direction: 'SELL', price: 400, quantity: 100, tradeTime: new Date('2026-12-11') },
    ];
    const holdings = await holdingsFor(trades);
    expect(holdings).toHaveLength(1);
    expect(holdings[0].remainingQuantity).toBe(100);
    // 净成本 = 46000+50800-51000+41000-40000 = 46800
    expect(holdings[0].totalCostCny).toBeCloseTo(46800, 2);
    expect(holdings[0].averageCostCny).toBeCloseTo(468, 2);
  });

  it('resets accumulated cost when fully closed, then restarts on the next buy', async () => {
    const trades = [
      { symbol: 'A', direction: 'BUY', price: 100, quantity: 10, tradeTime: new Date('2026-01-01') },
      { symbol: 'A', direction: 'SELL', price: 100, quantity: 10, tradeTime: new Date('2026-01-02') },
      { symbol: 'A', direction: 'BUY', price: 200, quantity: 10, tradeTime: new Date('2026-01-03') },
    ];
    const holdings = await holdingsFor(trades);
    expect(holdings).toHaveLength(1);
    expect(holdings[0].remainingQuantity).toBe(10);
    expect(holdings[0].averageCostCny).toBeCloseTo(200, 2);
  });

  it('dilutes remaining cost down when selling at a profit without closing', async () => {
    const trades = [
      { symbol: 'B', direction: 'BUY', price: 100, quantity: 10, tradeTime: new Date('2026-01-01') },
      { symbol: 'B', direction: 'SELL', price: 120, quantity: 5, tradeTime: new Date('2026-01-02') },
    ];
    const holdings = await holdingsFor(trades);
    expect(holdings[0].remainingQuantity).toBe(5);
    expect(holdings[0].totalCostCny).toBeCloseTo(400, 2); // 1000 - 600
    expect(holdings[0].averageCostCny).toBeCloseTo(80, 2);
  });
});

describe('Hong Kong Connect settlement rate', () => {
  it('stores a manual statement rate and keeps it through a later ordinary edit', async () => {
    const trade = {
      id: 1,
      userId: 1,
      symbol: 'HK00700',
      direction: 'SELL',
      price: 500,
      quantity: 100,
      hkdToCnyRate: 0.855,
      hkdRateSource: 'estimate',
    } as Trade;
    const repo = {
      findOneBy: jest.fn().mockResolvedValue(trade),
      save: jest.fn().mockImplementation(async (item) => item),
    } as unknown as Repository<Trade>;
    const service = new TradeService(repo);
    await expect(service.update(1, 1, { hkdToCnyRate: 0.91234 })).resolves.toMatchObject({
      hkdToCnyRate: 0.91234,
      hkdRateSource: 'statement',
    });
    await expect(service.update(1, 1, { notes: '对账' })).resolves.toMatchObject({
      hkdToCnyRate: 0.91234,
      hkdRateSource: 'statement',
    });
  });
});
