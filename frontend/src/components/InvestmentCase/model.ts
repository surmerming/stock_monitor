import type { ValuationPlan, ResearchEvent, CaseSnapshot, OperatingMetric } from './research-model';
export type ResearchStage = 'watching' | 'researching' | 'waiting';
export const STAGES: Record<ResearchStage, string> = {
  watching: '一般关注',
  researching: '重点研究',
  waiting: '等待买点',
};
export const CASE_FIELDS = [
  { key: 'thesis', label: '投资逻辑', placeholder: '准备赚什么钱？为什么认为机会存在？' },
  { key: 'horizon', label: '持有期限', placeholder: '预计多久兑现？短线波段还是中长期持有？' },
  { key: 'indicators', label: '关键验证指标', placeholder: '哪两三个指标及其变化能验证判断？' },
  { key: 'invalidation', label: '反证条件', placeholder: '出现什么事实时，需要承认判断有误？' },
  {
    key: 'entryPlan',
    label: '入场 / 加仓条件',
    placeholder: '价格、估值或业务条件满足什么要求才考虑行动？',
  },
  {
    key: 'exitPlan',
    label: '减仓 / 退出条件',
    placeholder: '逻辑失效、风险上限或兑现目标是什么？',
  },
  {
    key: 'evidence',
    label: '依据与待核实问题',
    placeholder: '记录公告日期、来源链接、已知事实和仍待验证的假设。',
  },
] as const;
export type CaseField = (typeof CASE_FIELDS)[number]['key'] | 'nextReviewDate';
export type CaseData = Record<CaseField, string>;
export interface InvestmentCase {
  id: number;
  symbol: string;
  stage: ResearchStage;
  data: CaseData;
  valuation?: ValuationPlan | null;
  events?: ResearchEvent[] | null;
  operatingMetrics?: OperatingMetric[] | null;
  history?: CaseSnapshot[] | null;
  version: number;
  updatedAt: string;
}
export const emptyCaseData = (): CaseData => ({
  thesis: '',
  horizon: '',
  indicators: '',
  invalidation: '',
  entryPlan: '',
  exitPlan: '',
  evidence: '',
  nextReviewDate: '',
});
export function shanghaiDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
export function stageFor(
  symbol: string,
  held: Set<string>,
  item?: InvestmentCase,
): ResearchStage | 'holding' {
  return held.has(symbol) ? 'holding' : (item?.stage ?? 'watching');
}
export function isReviewDue(item: InvestmentCase, today: string) {
  return !!item.data.nextReviewDate && item.data.nextReviewDate <= today;
}
