import type { CaseData } from '../investment-case/investment-case.entity';
import type { TradeFacts } from '../portfolio/portfolio.entity';
export interface DecisionSnapshot {
  caseVersion: number;
  capturedAt: string;
  caseSavedAt: string;
  existedAtTrade: boolean;
  data: CaseData;
  tradeFacts: TradeFacts;
}
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('trades')
@Index('IDX_trades_user', ['userId'])
@Index('IDX_trades_user_symbol', ['userId', 'symbol'])
export class Trade {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  userId: number;

  @Column({ length: 20 })
  symbol: string;

  @Column({ length: 50, nullable: true })
  stockName: string;

  @Column({ length: 10 })
  direction: string;

  @Column('decimal', { precision: 12, scale: 4 })
  price: number;

  @Column()
  quantity: number;

  @Column({ type: 'datetime' })
  tradeTime: Date;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column('decimal', { precision: 12, scale: 4, nullable: true })
  takeProfit: number | null;

  @Column('decimal', { precision: 12, scale: 4, nullable: true })
  stopLoss: number | null;

  @Column('decimal', { precision: 12, scale: 2, nullable: true })
  fee: number | null;

  /** 港股通交易用的港币兑人民币汇率（price/quantity/fee 都是港币，折算人民币用） */
  @Column('decimal', { precision: 8, scale: 5, nullable: true })
  hkdToCnyRate: number | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  hkdRateSource: 'statement' | 'estimate' | null;

  @Column({ type: 'json', nullable: true })
  decisionSnapshot: DecisionSnapshot | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
