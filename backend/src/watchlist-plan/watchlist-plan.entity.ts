import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * 盯盘清单：来自 trade-decision 逐只决策的挂单计划。
 * 按用户隔离，按 groupKey 分组（buy / wait / avoid）。
 */
@Entity('watchlist_plans')
@Index('IDX_watchlist_plans_user_group', ['userId', 'groupKey'])
export class WatchlistPlan {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  /** 分组：buy=可买 / wait=等回踩 / avoid=不碰 */
  @Column({ length: 20, default: 'wait' })
  groupKey: string;

  /** 标的名称 */
  @Column({ length: 80 })
  name: string;

  /** 证券代码，如 600036 / 00700.HK */
  @Column({ length: 30 })
  symbol: string;

  /** 风格标签，如 低波动红利 / 放量突破 / AI次新·投机 */
  @Column({ length: 40, nullable: true })
  styleTag: string;

  /** 现价/输入价 */
  @Column({ length: 80, nullable: true })
  currentPrice: string;

  /** 触发买点 */
  @Column({ type: 'text', nullable: true })
  entryPoint: string;

  /** 止损 */
  @Column({ length: 120, nullable: true })
  stopLoss: string;

  /** 止盈 */
  @Column({ length: 120, nullable: true })
  takeProfit: string;

  /** 赔率(期望) */
  @Column({ length: 120, nullable: true })
  odds: string;

  /** 仓位建议 */
  @Column({ length: 160, nullable: true })
  position: string;

  /** 备注 */
  @Column({ type: 'text', nullable: true })
  note: string;

  /** 数据日期，如 2026-12-17 */
  @Column({ length: 10, nullable: true })
  dataDate: string;

  /** 排序权重，越小越靠前 */
  @Column({ type: 'int', default: 0 })
  sortOrder: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
