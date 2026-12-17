import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WatchlistPlan } from './watchlist-plan.entity';

export type WatchlistPlanInput = Partial<Omit<WatchlistPlan, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>;

@Injectable()
export class WatchlistPlanService {
  constructor(
    @InjectRepository(WatchlistPlan)
    private readonly repo: Repository<WatchlistPlan>,
  ) {}

  async findAll(userId: number): Promise<WatchlistPlan[]> {
    return this.repo.find({
      where: { userId },
      order: { groupKey: 'ASC', sortOrder: 'ASC', id: 'ASC' },
    });
  }

  async create(userId: number, data: WatchlistPlanInput): Promise<WatchlistPlan> {
    const item = this.repo.create({ ...data, userId });
    return this.repo.save(item);
  }

  async update(userId: number, id: number, data: WatchlistPlanInput): Promise<WatchlistPlan | null> {
    const item = await this.repo.findOneBy({ id, userId });
    if (!item) return null;
    Object.assign(item, data);
    return this.repo.save(item);
  }

  async remove(userId: number, id: number): Promise<boolean> {
    const result = await this.repo.delete({ id, userId });
    return (result.affected ?? 0) > 0;
  }

  /**
   * 批量替换：按 dataDate 删除该用户旧数据后写入新数据。
   * 用于从盯单清单 HTML 导入，保证幂等（重复导入不产生重复行）。
   */
  async replaceAll(userId: number, dataDate: string, items: WatchlistPlanInput[]): Promise<WatchlistPlan[]> {
    await this.repo.delete({ userId });
    const rows = items.map((item, index) =>
      this.repo.create({
        ...item,
        userId,
        dataDate: item.dataDate || dataDate,
        sortOrder: item.sortOrder ?? index,
      }),
    );
    return this.repo.save(rows);
  }
}
