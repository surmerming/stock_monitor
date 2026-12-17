import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Request,
} from '@nestjs/common';
import { TradeService } from './trade.service';

@Controller('trades')
export class TradeController {
  constructor(private readonly tradeService: TradeService) {}

  @Get()
  async findAll(
    @Request() req: any,
    @Query('keyword') keyword?: string,
    @Query('symbol') symbol?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    const items = await this.tradeService.findAll(req.user.userId, {
      keyword,
      symbol,
      startDate,
      endDate,
    });
    return { items };
  }

  @Get('symbols')
  async getSymbols(@Request() req: any) {
    return this.tradeService.findAllTradedStocks(req.user.userId);
  }

  @Get('stats')
  async getStats(
    @Request() req: any,
    @Query('keyword') keyword?: string,
    @Query('symbol') symbol?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.tradeService.getStats(req.user.userId, {
      keyword,
      symbol,
      startDate,
      endDate,
    });
  }

  @Get('holdings')
  async getHoldings(@Request() req: any, @Query('keyword') keyword?: string) {
    return this.tradeService.getHoldings(req.user.userId, keyword);
  }

  @Get('positions')
  async getPositions(@Request() req: any) {
    return this.tradeService.getPositionsWithLots(req.user.userId);
  }

  @Get('lots')
  async getLots(@Request() req: any, @Query('symbol') symbol?: string) {
    if (!symbol) return { lots: [] };
    return this.tradeService.getLots(req.user.userId, symbol);
  }

  @Post()
  async create(
    @Request() req: any,
    @Body()
    body: {
      symbol: string;
      stockName: string;
      direction: string;
      price: number;
      quantity: number;
      tradeTime: string;
      notes?: string;
      takeProfit?: number;
      stopLoss?: number;
      hkdToCnyRate?: number;
    },
  ) {
    // 买入时止盈止损必填
    if (body.direction === 'BUY') {
      if (body.takeProfit == null || body.stopLoss == null) {
        throw new BadRequestException('买入时必须填写止盈价和止损价');
      }
      if (body.takeProfit <= body.price) {
        throw new BadRequestException('止盈价必须大于买入价');
      }
      if (body.stopLoss >= body.price) {
        throw new BadRequestException('止损价必须小于买入价');
      }
    }

    const trade = await this.tradeService.create(req.user.userId, {
      symbol: body.symbol.toUpperCase(),
      stockName: body.stockName,
      direction: body.direction,
      price: body.price,
      quantity: body.quantity,
      tradeTime: new Date(body.tradeTime),
      notes: body.notes || '',
      hkdToCnyRate: body.hkdToCnyRate,
      takeProfit: body.direction === 'BUY' ? body.takeProfit : null,
      stopLoss: body.direction === 'BUY' ? body.stopLoss : null,
    });
    return trade;
  }

  @Put(':id')
  async update(
    @Request() req: any,
    @Param('id') id: string,
    @Body()
    body: Partial<{
      symbol: string;
      stockName: string;
      direction: string;
      price: number;
      quantity: number;
      tradeTime: string;
      notes: string;
      takeProfit: number | null;
      stopLoss: number | null;
      hkdToCnyRate: number;
    }>,
  ) {
    const data: any = { ...body };
    if (body.symbol) data.symbol = body.symbol.toUpperCase();
    if (body.tradeTime) data.tradeTime = new Date(body.tradeTime);
    const trade = await this.tradeService.update(req.user.userId, parseInt(id), data);
    if (!trade) return { error: 'Not found' };
    return trade;
  }

  @Delete(':id')
  async remove(@Request() req: any, @Param('id') id: string) {
    const ok = await this.tradeService.remove(req.user.userId, parseInt(id));
    return { success: ok };
  }
}
