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
