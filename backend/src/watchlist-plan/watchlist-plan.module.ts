import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WatchlistPlan } from './watchlist-plan.entity';
import { WatchlistPlanService } from './watchlist-plan.service';
import { WatchlistPlanController } from './watchlist-plan.controller';

@Module({
  imports: [TypeOrmModule.forFeature([WatchlistPlan])],
  providers: [WatchlistPlanService],
  controllers: [WatchlistPlanController],
  exports: [WatchlistPlanService],
})
export class WatchlistPlanModule {}
