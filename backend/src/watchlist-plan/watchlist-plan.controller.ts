import { Body, Controller, Delete, Get, Param, Post, Put, Request } from '@nestjs/common';
import { WatchlistPlanInput, WatchlistPlanService } from './watchlist-plan.service';

@Controller('watchlist-plan')
export class WatchlistPlanController {
  constructor(private readonly service: WatchlistPlanService) {}

  @Get()
  async findAll(@Request() req: any) {
    const items = await this.service.findAll(req.user.userId);
    return { items };
  }

  @Post()
  async create(@Request() req: any, @Body() body: WatchlistPlanInput) {
    return this.service.create(req.user.userId, body);
  }

  @Post('import')
  async importAll(
    @Request() req: any,
    @Body() body: { dataDate?: string; items: WatchlistPlanInput[] },
  ) {
    const items = Array.isArray(body?.items) ? body.items : [];
    const saved = await this.service.replaceAll(
      req.user.userId,
      body?.dataDate || new Date().toISOString().slice(0, 10),
      items,
    );
    return { success: true, count: saved.length, items: saved };
  }

  @Put(':id')
  async update(@Request() req: any, @Param('id') id: string, @Body() body: WatchlistPlanInput) {
    const item = await this.service.update(req.user.userId, parseInt(id, 10), body);
    if (!item) return { error: 'Not found' };
    return item;
  }

  @Delete(':id')
  async remove(@Request() req: any, @Param('id') id: string) {
    return { success: await this.service.remove(req.user.userId, parseInt(id, 10)) };
  }
}
