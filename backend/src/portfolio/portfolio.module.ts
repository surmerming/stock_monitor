import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Trade } from '../trade/trade.entity';
import { QuoteEngineModule } from '../quote-engine/quote-engine.module';
import { PortfolioRecord, PortfolioTradeReview } from './portfolio.entity';
import { PortfolioService } from './portfolio.service';
import { PortfolioController } from './portfolio.controller';
@Module({
  imports: [
    TypeOrmModule.forFeature([PortfolioRecord, PortfolioTradeReview, Trade]),
    QuoteEngineModule,
  ],
  providers: [PortfolioService],
  controllers: [PortfolioController],
})
export class PortfolioModule {}
