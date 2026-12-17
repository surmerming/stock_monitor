import type { CaseData, ResearchStage } from './model';
export const SCENARIOS = { bear: '悲观', base: '基准', bull: '乐观' } as const;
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
  scenarios: Record<keyof typeof SCENARIOS, ValuationScenario>;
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
export const EVENT_KINDS = {
  announcement: '公司公告',
  earnings: '财报 / 业绩',
  news: '新闻资讯',
  catalyst: '未来催化事件',
} as const;
export const IMPACTS = {
  pending: '待核实',
  supports: '支持假设',
  challenges: '挑战假设',
  neutral: '暂不改变判断',
} as const;
export function safeSourceUrl(url: string) {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}
export function scenarioResult(plan: ValuationPlan, key: keyof typeof SCENARIOS) {
  const row = plan.scenarios[key];
  const positive = (value: number | null) => value != null && Number.isFinite(value) && value > 0;
  const target =
    plan.method === 'pe'
      ? positive(row.eps) && positive(row.multiple)
        ? row.eps! * row.multiple!
        : null
      : positive(row.target)
        ? row.target
        : null;
  return {
    target,
    change:
      target != null && Number.isFinite(target) && positive(plan.referencePrice)
        ? (target / plan.referencePrice - 1) * 100
        : null,
  };
}
export function eventAgenda(events: ResearchEvent[], today: string) {
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 7);
  return events
    .filter((event) => event.status === 'pending' && event.date <= end.toISOString().slice(0, 10))
    .sort((a, b) => a.date.localeCompare(b.date));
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
