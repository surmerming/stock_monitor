import { AkShareService, ChartQuote } from '../akshare/akshare.service';
import { StockService } from '../stock/stock.service';
import { ReviewService } from './review.service';

describe('review technical snapshots', () => {
  function bar(date: string, volume: number): ChartQuote {
    return { date, open: 10, high: 11, low: 9, close: 10, volume };
  }

  const history = [
    ...['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'].map((date) =>
      bar(date, 100),
    ),
    bar('2026-11-30', 200),
    bar('2026-12-01', 900),
  ];

  it('uses only completed bars for trade analytics and excludes the measured bar from the volume baseline', async () => {
    const akshare = new AkShareService();
    jest.spyOn(akshare, 'getTradeDailyChart').mockResolvedValue({
      quotes: history,
      adjustment: 'raw',
    });
    const stocks = new StockService(akshare);
    const review = new ReviewService(null, stocks, null, null, null, null, null, akshare);
    const intraday = await review.getTradeTechnicals('SH600519', new Date('2026-12-01T02:00:00Z'));

    expect(intraday.date).toBe('2026-11-30');
    expect(intraday.volMa5Ratio).toBe(2);
    expect(intraday.tradeDate).toBe('2026-12-01');
    expect(intraday.bars[intraday.bars.length - 1]?.date).toBe('2026-12-01');
    expect(intraday.macd.dif).toBeNull();
  });
});
