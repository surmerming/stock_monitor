import { BadRequestException, Controller, Get, Param, Query, Request } from '@nestjs/common';
import { ReviewService } from './review.service';
import { StockService } from '../stock/stock.service';
import { IntradayVolumeService } from './intraday-volume.service';
import { DisclosuresService } from './disclosures.service';
import { readdirSync, existsSync } from 'fs';
import { resolve } from 'path';

// process.cwd() 是 backend/ 目录，回退 1 级到项目根
const DAILY_REVIEW_DIR = resolve(process.cwd(), '..', 'daily_review');

@Controller('review')
export class ReviewController {
  constructor(
    private readonly reviewService: ReviewService,
    private readonly disclosures: DisclosuresService,
    private readonly stocks: StockService,
    private readonly volumes: IntradayVolumeService,
  ) {}

  // 每日复盘文件列表
  @Get('daily-files')
  getDailyFiles() {
    if (!existsSync(DAILY_REVIEW_DIR)) return { files: [] };
    const files = readdirSync(DAILY_REVIEW_DIR)
      .filter((f) => f.startsWith('每日复盘-') && f.endsWith('.html'))
      .map((f) => {
        const match = f.match(/每日复盘-(\d{4})(\d{2})(\d{2})\.html$/);
        const date = match ? `${match[1]}-${match[2]}-${match[3]}` : null;
        return { fileName: f, date };
      })
      .filter((f) => f.date !== null);
    return { files };
  }

  @Get('watchlist-summary')
  async getWatchlistSummary(@Request() req: any) {
    const items = await this.reviewService.getWatchlistSummary(req.user.userId);
    return { items };
  }

  @Get('market-overview')
  async getMarketOverview() {
    return this.reviewService.getMarketOverview();
  }

  @Get('market-snapshot')
  getMarketSnapshot(@Query('date') date?: string) {
    if (
      date &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date)
    ) {
      throw new BadRequestException('date must be YYYY-MM-DD');
    }
    return this.reviewService.getMarketSnapshot(date);
  }

  @Get('sector-ranking')
  async getSectorRanking(@Query('market') market?: string) {
    return this.reviewService.getSectorRanking(market || 'us');
  }

  @Get('disclosures')
  getDisclosures(@Request() request: any) {
    return this.disclosures.forUser(request.user.userId);
  }

  @Get('disclosures/:symbol')
  getStockDisclosures(@Param('symbol') symbol: string) {
    return this.disclosures.forStock(symbol);
  }

  @Get('intraday-volume/:symbol')
  getIntradayVolume(@Param('symbol') symbol: string) {
    const { display, market } = this.stocks.normalizeSymbol(symbol);
    return this.volumes.get(display, market);
  }

  @Get('stock-technicals/:symbol')
  getStockTechnicals(@Param('symbol') symbol: string) {
    return this.reviewService.getStockTechnicals(symbol);
  }

  @Get('trade-technicals/:symbol')
  getTradeTechnicals(@Param('symbol') symbol: string, @Query('time') time: string) {
    const instant = new Date(time);
    if (typeof time !== 'string' || !/Z$/.test(time) || !Number.isFinite(instant.getTime())) {
      throw new BadRequestException('time must be an ISO UTC timestamp');
    }
    return this.reviewService.getTradeTechnicals(symbol, instant);
  }

  @Get('stock/:symbol')
  async getStockReview(@Param('symbol') symbol: string) {
    const detail = await this.reviewService.getStockReview(symbol);
    if (!detail) return { error: 'Not found' };
    return detail;
  }
}
