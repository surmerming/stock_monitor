import { Controller, Post, Body } from '@nestjs/common';
import {
  BacktestService,
  BacktestQuery,
  TBacktestQuery,
} from './backtest.service';

@Controller('backtest')
export class BacktestController {
  constructor(private readonly backtestService: BacktestService) {}

  @Post('run')
  async run(@Body() query: BacktestQuery) {
    return this.backtestService.run(query);
  }

  @Post('t-strategy')
  async runT(@Body() query: TBacktestQuery) {
    return this.backtestService.runTStrategy(query);
  }
}
