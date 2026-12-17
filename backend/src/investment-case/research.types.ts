import type { CaseData, ResearchStage } from './investment-case.entity';
export const SCENARIOS = ['bear', 'base', 'bull'] as const;
export interface ValuationScenario {
  eps: number | null;
  multiple: number | null;
  target: number | null;
  assumptions: string;
}
export interface ValuationPlan {
  method: 'pe' | 'manual';
  currency: string;
  asOf: string;
  targetDate: string;
  referencePrice: number;
  referenceDate: string;
  referenceSource: string;
  basis: string;
  scenarios: Record<(typeof SCENARIOS)[number], ValuationScenario>;
}
export interface ResearchEvent {
  id: string;
  title: string;
  date: string;
  kind: 'announcement' | 'earnings' | 'news' | 'catalyst';
  sourceUrl: string;
  sourceName: string;
  field: keyof CaseData;
  impact: 'pending' | 'supports' | 'challenges' | 'neutral';
  status: 'pending' | 'reviewed';
  observation: string;
  interpretation: string;
  action: string;
  hypothesis: string;
  caseVersion: number;
  createdAt: string;
  updatedAt: string;
}
export interface CaseSnapshot {
  version: number;
  stage: ResearchStage;
  data: CaseData;
  valuation: ValuationPlan | null;
  savedAt: string;
  archivedAt: string;
  reason: string;
}

export const METRIC_STAGES = ['业务驱动', '收入与利润', '营运与现金'] as const;
export const METRIC_PERIODS = ['单季度', '半年度', '年度', '时点'] as const;

export interface OperatingMetric {
  name: string;
  stage: (typeof METRIC_STAGES)[number];
  period: (typeof METRIC_PERIODS)[number];
  end: string;
  value: number;
  unit: string;
  sourceUrl: string;
}
