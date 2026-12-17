import { Module } from '@nestjs/common';
import { StockModule } from '../stock/stock.module';
import { AkShareModule } from '../akshare/akshare.module';
import { DetailService } from './detail.service';
import { FinancialStatementsService } from './financial-statements.service';
import { EquityOwnershipService } from './equity-ownership.service';
import { DetailController } from './detail.controller';

@Module({
  imports: [StockModule, AkShareModule],
  providers: [DetailService, FinancialStatementsService, EquityOwnershipService],
  controllers: [DetailController],
  exports: [DetailService],
})
export class DetailModule {}
