import { Body, Controller, Get, Param, Put, Post, Request } from '@nestjs/common';
import { InvestmentCaseService } from './investment-case.service';

@Controller('investment-cases')
export class InvestmentCaseController {
  constructor(private readonly service: InvestmentCaseService) {}
  @Get()
  async findAll(@Request() req: { user: { userId: number } }) {
    return { items: await this.service.findAll(req.user.userId) };
  }
  @Put(':symbol')
  save(
    @Request() req: { user: { userId: number } },
    @Param('symbol') symbol: string,
    @Body() body: unknown,
  ) {
    return this.service.save(req.user.userId, symbol, body);
  }
  @Get(':symbol/history')
  history(@Request() req: { user: { userId: number } }, @Param('symbol') symbol: string) {
    return this.service.getHistory(req.user.userId, symbol);
  }
  @Put(':symbol/valuation')
  valuation(
    @Request() req: { user: { userId: number } },
    @Param('symbol') symbol: string,
    @Body() body: unknown,
  ) {
    return this.service.saveValuation(req.user.userId, symbol, body);
  }
  @Put(':symbol/operating-metrics')
  operatingMetric(
    @Request() req: { user: { userId: number } },
    @Param('symbol') symbol: string,
    @Body() body: unknown,
  ) {
    return this.service.saveOperatingMetric(req.user.userId, symbol, body);
  }

  @Post(':symbol/events')
  createEvent(
    @Request() req: { user: { userId: number } },
    @Param('symbol') symbol: string,
    @Body() body: unknown,
  ) {
    return this.service.saveEvent(req.user.userId, symbol, body);
  }
  @Put(':symbol/events/:id')
  updateEvent(
    @Request() req: { user: { userId: number } },
    @Param('symbol') symbol: string,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.saveEvent(req.user.userId, symbol, body, id);
  }
}
