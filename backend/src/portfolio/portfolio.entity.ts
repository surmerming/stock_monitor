import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
export interface SnapshotData {
  netAssets: number;
  cash: number;
  benchmarkName: string;
  benchmarkLevel: number | null;
  source: string;
}
export interface FlowData {
  amount: number;
  source: string;
}
@Entity('portfolio_records')
@Index('IDX_portfolio_user_time', ['userId', 'currency', 'at'])
@Index('IDX_portfolio_unique_point', ['userId', 'currency', 'kind', 'at'], { unique: true })
export class PortfolioRecord {
  @PrimaryColumn({ length: 36 }) id: string;
  @Column() userId: number;
  @Column({ length: 3 }) currency: string;
  @Column({ length: 12 }) kind: 'snapshot' | 'flow';
  @Column({ type: 'datetime', precision: 3 }) at: Date;
  @Column({ type: 'json' }) data: SnapshotData | FlowData;
  @Column({ default: 1 }) version: number;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
export interface TradeFacts {
  symbol: string;
  direction: string;
  price: number;
  quantity: number;
  tradeTime: string;
}
export interface TradeAssessmentData {
  currency: string;
  fees: number | null;
  strategy: string;
  followedPlan: 'yes' | 'no' | 'unknown';
  reason: string;
  lesson: string;
}
@Entity('portfolio_trade_reviews')
@Index('IDX_portfolio_review_trade', ['userId', 'tradeId'], { unique: true })
export class PortfolioTradeReview {
  @PrimaryGeneratedColumn() id: number;
  @Column() userId: number;
  @Column() tradeId: number;
  @Column({ type: 'json' }) data: TradeAssessmentData;
  @Column({ type: 'json' }) tradeFacts: TradeFacts;
  @Column({ default: 1 }) version: number;
  @UpdateDateColumn() updatedAt: Date;
}
