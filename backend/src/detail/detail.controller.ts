import { BadRequestException, Controller, Get, Param, Query } from '@nestjs/common';
import { Public } from '../auth/public.decorator';
import { EquityOwnershipService } from './equity-ownership.service';
import { loadHongKongPledges } from './hk-pledges';
import { DetailService } from './detail.service';

@Public()
@Controller('stock')
export class DetailController {
  constructor(
    private readonly detailService: DetailService,
    private readonly ownership: EquityOwnershipService,
  ) {}

  @Get(':symbol/ownership')
  getOwnership(@Param('symbol') symbol: string, @Query('date') date?: string) {
    if (
      date !== undefined &&
      (typeof date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date)
    ) {
      throw new BadRequestException('date must be YYYY-MM-DD');
    }
    return this.ownership.get(symbol, date);
  }

  @Get(':symbol/ownership/pledges')
  getHongKongPledges(@Param('symbol') symbol: string, @Query('page') page = '1') {
    const code = /^HK(\d{4,5})$/i.exec(symbol)?.[1];
    if (!code) throw new BadRequestException('Hong Kong stock code required');
    if (typeof page !== 'string' || !/^[1-9]\d{0,4}$/.test(page)) {
      throw new BadRequestException('page must be a positive integer');
    }
    return loadHongKongPledges(code.padStart(5, '0'), Number(page));
  }

  @Get(':symbol/chart')
  getChart(
    @Param('symbol') symbol: string,
    @Query('interval') interval?: string,
    @Query('range') range?: string,
  ) {
    const validIntervals = ['1m', '5m', '15m', '1d', '1wk', '1mo', '3mo', '1y'] as const;
    const iv = validIntervals.includes(interval as any)
      ? (interval as (typeof validIntervals)[number])
      : '1m';
    return this.detailService.getChart(symbol, iv, range || '1d');
  }

  @Get(':symbol/detail')
  getDetail(@Param('symbol') symbol: string) {
    return this.detailService.getDetail(symbol);
  }

  @Get(':symbol/financials')
  getFinancials(@Param('symbol') symbol: string) {
    return this.detailService.getFinancials(symbol);
  }
}
