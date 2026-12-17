import type { ValuationPlan, ResearchEvent, CaseSnapshot, OperatingMetric } from './research.types';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const CASE_FIELDS = [
  'thesis',
  'horizon',
  'indicators',
  'invalidation',
  'entryPlan',
  'exitPlan',
  'evidence',
  'nextReviewDate',
] as const;
export type CaseField = (typeof CASE_FIELDS)[number];
export type CaseData = Record<CaseField, string>;
export type ResearchStage = 'watching' | 'researching' | 'waiting';

@Entity('investment_cases')
@Index('IDX_investment_cases_user_symbol', ['userId', 'symbol'], { unique: true })
export class InvestmentCase {
  @PrimaryGeneratedColumn() id: number;
  @Column() userId: number;
  @Column({ length: 20 }) symbol: string;
  @Column({ length: 20, default: 'watching' }) stage: ResearchStage;
  @Column({ type: 'json' }) data: CaseData;
  @Column({ type: 'json', nullable: true }) valuation: ValuationPlan | null;
  @Column({ type: 'json', nullable: true }) events: ResearchEvent[] | null;
  @Column({ type: 'json', nullable: true }) operatingMetrics: OperatingMetric[] | null;
  @Column({ type: 'json', nullable: true }) history: CaseSnapshot[] | null;
  @Column({ default: 1 }) version: number;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
