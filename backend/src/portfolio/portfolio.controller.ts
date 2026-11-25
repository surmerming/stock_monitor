import { Body, Controller, Delete, Get, Param, ParseIntPipe, Put, Request } from '@nestjs/common';
import { PortfolioService } from './portfolio.service';
type UserRequest = { user: { userId: number } };
@Controller('portfolio')
export class PortfolioController {
  constructor(private readonly service: PortfolioService) {}
  @Get('report') report(@Request() req: UserRequest) {
    return this.service.report(req.user.userId);
  }
  @Put('records/:id') saveRecord(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.service.saveRecord(req.user.userId, id, body);
  }
  @Delete('records/:id') deleteRecord(
    @Request() req: UserRequest,
    @Param('id') id: string,
    @Body() body: { version?: number },
  ) {
    return this.service.deleteRecord(req.user.userId, id, body?.version);
  }
  @Put('trades/:id/review') review(
    @Request() req: UserRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.service.saveReview(req.user.userId, id, body);
  }
}
