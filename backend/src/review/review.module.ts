import { Module } from '@nestjs/common';
import { ReviewService } from './review.service';
import { ReviewController } from './review.controller';
import { AkShareModule } from '../akshare/akshare.module';
import { StockModule } from '../stock/stock.module';
import { WatchlistModule } from '../watchlist/watchlist.module';
import { MoneyFlowModule } from '../moneyflow/moneyflow.module';
import { PatternModule } from '../pattern/pattern.module';
import { MarketCloseService } from './market-close.service';
import { SectorModule } from '../sector/sector.module';
import { DetailModule } from '../detail/detail.module';
import { TradeModule } from '../trade/trade.module';
import { IntradayVolumeService } from './intraday-volume.service';
import { DisclosuresService } from './disclosures.service';

@Module({
  imports: [
    AkShareModule,
    StockModule,
    WatchlistModule,
    MoneyFlowModule,
    PatternModule,
    SectorModule,
    DetailModule,
    TradeModule,
  ],
  providers: [ReviewService, MarketCloseService, DisclosuresService, IntradayVolumeService],
  controllers: [ReviewController],
  exports: [ReviewService],
})
export class ReviewModule {}
