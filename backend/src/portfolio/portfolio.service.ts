import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Trade } from '../trade/trade.entity';
import { QuoteEngineService } from '../quote-engine/quote-engine.service';
import { PortfolioRecord, PortfolioTradeReview } from './portfolio.entity';
import { attribution, facts, matchesFacts, performance } from './portfolio.math';
import { validateRecord, validateReview, version } from './portfolio.validation';
@Injectable()
export class PortfolioService {
  constructor(
    @InjectRepository(PortfolioRecord) private readonly records: Repository<PortfolioRecord>,
    @InjectRepository(PortfolioTradeReview)
    private readonly reviews: Repository<PortfolioTradeReview>,
    @InjectRepository(Trade) private readonly trades: Repository<Trade>,
    private readonly engine: QuoteEngineService,
  ) {}
  async report(userId: number) {
    const [records, trades, reviews] = await Promise.all([
      this.records.find({ where: { userId }, order: { at: 'ASC' } }),
      this.trades.find({ where: { userId }, order: { tradeTime: 'ASC', id: 'ASC' } }),
      this.reviews.find({ where: { userId } }),
    ]);
    const mapped = trades.map((trade) => {
      const review = reviews.find((row) => row.tradeId === trade.id) || null;
      return {
        ...trade,
        tradeTime: trade.tradeTime.toISOString(),
        review,
        reviewStale:
          !!review &&
          !matchesFacts({ ...trade, tradeTime: trade.tradeTime.toISOString() }, review.tradeFacts),
      };
    });
    const report = attribution(
      mapped,
      this.engine.getSnapshot(),
      Date.now(),
      Object.fromEntries(this.engine.getMarketStatus().map((row) => [row.market, row.isTrading])),
    );
    return {
      records,
      trades: mapped,
      performance: [...new Set(records.map((row) => row.currency))]
        .sort()
        .map((currency) => performance(records, currency)),
      attribution: report,
      asOf: new Date().toISOString(),
    };
  }
  private conflict(error: unknown) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY')
      throw new ConflictException('记录已存在或同币种、类型和时点已有记录，请刷新核对后编辑');
    throw error;
  }
  async saveRecord(userId: number, id: string, body: unknown) {
    const input = validateRecord(id, body);
    try {
      if (input.version === 0) await this.records.insert({ id, userId, ...input, version: 1 });
      else {
        const result = await this.records.update(
          { id, userId, version: input.version },
          { ...input, version: input.version + 1 },
        );
        if (!result.affected) throw new ConflictException('记录已更新或不存在，请重新加载');
      }
    } catch (error) {
      this.conflict(error);
    }
    return this.records.findOneByOrFail({ id, userId });
  }
  async deleteRecord(userId: number, id: string, rawVersion: unknown) {
    const expected = version(rawVersion);
    if (!expected) throw new BadRequestException('删除记录须提供当前版本');
    const result = await this.records.delete({ id, userId, version: expected });
    if (!result.affected) throw new ConflictException('记录已更新或不存在，请重新加载');
    return { success: true };
  }
  async saveReview(userId: number, tradeId: number, body: unknown) {
    const input = validateReview(body);
    if (!Number.isSafeInteger(tradeId) || tradeId < 1)
      throw new BadRequestException('交易标识无效');
    const trade = await this.trades.findOneBy({ id: tradeId, userId });
    if (!trade) throw new NotFoundException('交易不存在');
    const tradeFacts = facts({ ...trade, tradeTime: trade.tradeTime.toISOString() });
    try {
      if (input.version === 0)
        await this.reviews.insert({ userId, tradeId, data: input.data, tradeFacts, version: 1 });
      else {
        const result = await this.reviews.update(
          { userId, tradeId, version: input.version },
          { data: input.data, tradeFacts, version: input.version + 1 },
        );
        if (!result.affected) throw new ConflictException('复盘已更新，请重新加载');
      }
    } catch (error) {
      this.conflict(error);
    }
    return this.reviews.findOneByOrFail({ userId, tradeId });
  }
}
