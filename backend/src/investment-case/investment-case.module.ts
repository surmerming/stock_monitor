import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InvestmentCase } from './investment-case.entity';
import { InvestmentCaseService } from './investment-case.service';
import { InvestmentCaseController } from './investment-case.controller';
@Module({
  imports: [TypeOrmModule.forFeature([InvestmentCase])],
  providers: [InvestmentCaseService],
  controllers: [InvestmentCaseController],
})
export class InvestmentCaseModule {}
