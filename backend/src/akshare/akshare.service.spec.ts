import axios from 'axios';
import { AkShareService } from './akshare.service';

describe('AkShareService Tencent quote parsing', () => {
  it('infers the correct exchange for bare six-digit A-share codes', () => {
    const service = new AkShareService();

    expect((service as any).normalizeSymbol('300750')).toMatchObject({
      prefix: 'sz',
      code: '300750',
    });
    expect((service as any).normalizeSymbol('600519')).toMatchObject({
      prefix: 'sh',
      code: '600519',
    });
    expect((service as any).normalizeSymbol('830799')).toMatchObject({
      prefix: 'bj',
      code: '830799',
    });
  });

  it('uses the documented amount, turnover-rate, and PE fields without mislabeling them as volume ratio', () => {
    const fields = Array.from({ length: 50 }, () => '');
    fields[1] = '测试股票';
    fields[2] = '600000';
    fields[3] = '10.50';
    fields[4] = '10.00';
    fields[5] = '10.10';
    fields[6] = '123456';
    fields[30] = '20261203161427';
    fields[31] = '0.50';
    fields[32] = '5.00';
    fields[33] = '10.80';
    fields[34] = '10.00';
    fields[35] = '10.50/123456/129629380';
    fields[37] = '12962.94'; // 腾讯标准字段：万元
    fields[38] = '1.23';
    fields[39] = '15.67';
    fields[45] = '1234.56';
    fields[46] = '2.34'; // 市净率等其它估值字段，不能当作 PE

    const service = new AkShareService();
    const quote = (service as any).parseGtimgData(`v_sh600000="${fields.join('~')}";`);

    expect(quote.quote_date).toBe('2026-12-03');
    expect(quote.quote_time).toBe('16:14:27');
    expect(quote.turnover).toBe(129629400);
    expect(quote.turnover_rate).toBe(1.23);
    expect(quote.pe_ratio).toBe(15.67);
    expect(quote.volume_ratio).toBeUndefined();
  });
});

describe('AkShareService backtest history', () => {
  it('passes a bounded date range for backtests without changing ordinary chart requests', async () => {
    const service = new AkShareService();
    const fetch = jest
      .spyOn(service as any, 'fetchChartFromTencent')
      .mockResolvedValue([
        { date: '2020-01-02', open: 10, high: 10, low: 10, close: 10, volume: 100 },
      ]);
    await service.getBacktestChart('159915', '2019-01-01', '2020-01-03');
    expect(fetch).toHaveBeenCalledWith('sz159915', 'a_share', 'daily', {
      start: '2019-01-01',
      end: '2020-01-03',
    });
    fetch.mockClear();
    await service.getChart('159915');
    expect(fetch).toHaveBeenCalledWith('sz159915', 'a_share', 'daily');
  });
});

describe('Backtest US history limit regression', () => {
  it('requests 640 US bars while ordinary charts retain 320', async () => {
    const get = jest.spyOn(axios, 'get').mockResolvedValue({
      data: {
        data: {
          'usAAPL.OQ': {
            qfqday: [
              ['2024-01-02', '10', '11', '12', '9', '1000'],
              ['2024-01-03', '11', '12', '13', '10', '1000'],
            ],
          },
        },
      },
    });
    try {
      const service = new AkShareService();
      const history = await service.getBacktestChart('AAPL', '2023-01-01', '2024-12-31');
      expect(history.quotes).toHaveLength(2);
      expect(get).toHaveBeenLastCalledWith(
        expect.stringContaining('2023-01-01,2024-12-31,640,qfq'),
        expect.any(Object),
      );
      await service.getChart('AAPL');
      expect(get).toHaveBeenLastCalledWith(
        expect.stringContaining('day,,,320,qfq'),
        expect.any(Object),
      );
      get.mockResolvedValueOnce({
        data: {
          data: {
            'usAAPL.OQ': {
              qfqday: [
                ['2024-01-02', 'bad', '11', '12', '9', '1000'],
                ['2024-01-03', '11', '12', '13', '10', '1000'],
              ],
            },
          },
        },
      });
      const invalid = await service.getBacktestChart('AAPL', '2023-01-01', '2024-12-31');
      expect(invalid.quotes).toHaveLength(2);
      expect(invalid.quotes[0].open).toBeNaN(); // Engine must reject, never silently skip this day.
    } finally {
      get.mockRestore();
    }
  });
});
