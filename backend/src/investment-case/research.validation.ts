import { BadRequestException } from '@nestjs/common';
import { CASE_FIELDS } from './investment-case.entity';
import {
  ResearchEvent,
  SCENARIOS,
  ValuationPlan,
  ValuationScenario,
  METRIC_STAGES,
  METRIC_PERIODS,
  OperatingMetric,
} from './research.types';
export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('内容格式无效');
  return value as Record<string, unknown>;
}
export function textField(value: unknown, label: string, max = 4000, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
    throw new BadRequestException(`${label}为空或长度无效`);
  return value.trim();
}
export function dateField(value: unknown, label: string) {
  const date = textField(value, label, 10, true);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    throw new BadRequestException(`${label}无效`);
  return date;
}
export function versionField(value: unknown) {
  if (!Number.isSafeInteger(value) || (value as number) < 1)
    throw new BadRequestException('请先保存投资判断卡');
  return value as number;
}
function positive(value: unknown, label: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > 1e9)
    throw new BadRequestException(`${label}须为有效正数`);
  return value;
}
export function validateValuation(body: unknown) {
  const input = record(body);
  const value = record(input.valuation);
  if (!['pe', 'manual'].includes(value.method as string))
    throw new BadRequestException('估值方法无效');
  const currency = textField(value.currency, '币种', 3, true).toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency))
    throw new BadRequestException('币种使用三位代码，如 CNY/HKD/USD');
  const asOf = dateField(value.asOf, '估值日期');
  const targetDate = dateField(value.targetDate, '目标日期');
  const referenceDate = dateField(value.referenceDate, '参考价格日期');
  if (targetDate <= asOf || referenceDate > asOf)
    throw new BadRequestException('目标日期须晚于估值日期，参考价格日期不能晚于估值日期');
  const scenarios = {} as ValuationPlan['scenarios'];
  const raw = record(value.scenarios);
  for (const key of SCENARIOS) {
    const row = record(raw[key]);
    const scenario: ValuationScenario = {
      eps: null,
      multiple: null,
      target: null,
      assumptions: textField(row.assumptions, '情景假设', 4000, true),
    };
    if (value.method === 'pe') {
      scenario.eps = positive(row.eps, '每股盈利');
      scenario.multiple = positive(row.multiple, '市盈率');
    } else scenario.target = positive(row.target, '情景价格');
    scenarios[key] = scenario;
  }
  const price = (key: (typeof SCENARIOS)[number]) =>
    value.method === 'pe' ? scenarios[key].eps * scenarios[key].multiple : scenarios[key].target;
  if (price('bear') > price('base') || price('base') > price('bull'))
    throw new BadRequestException('情景价格应满足：悲观 ≤ 基准 ≤ 乐观');
  const valuation: ValuationPlan = {
    method: value.method as ValuationPlan['method'],
    currency,
    asOf,
    targetDate,
    referenceDate,
    referencePrice: positive(value.referencePrice, '参考价格'),
    referenceSource: textField(value.referenceSource, '价格来源', 500, true),
    basis: textField(value.basis, '计算口径', 1000, true),
    scenarios,
  };
  return { version: versionField(input.version), valuation };
}
export function validateEvent(body: unknown) {
  const input = record(body);
  const raw = record(input.event);
  const sourceUrl = textField(raw.sourceUrl, '来源链接', 2000);
  if (sourceUrl) {
    try {
      const url = new URL(sourceUrl);
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        throw new Error();
    } catch {
      throw new BadRequestException('来源链接须为有效 HTTP/HTTPS 地址');
    }
  }
  if (
    !['announcement', 'earnings', 'news', 'catalyst'].includes(raw.kind as string) ||
    !CASE_FIELDS.includes(raw.field as (typeof CASE_FIELDS)[number]) ||
    !['pending', 'supports', 'challenges', 'neutral'].includes(raw.impact as string) ||
    !['pending', 'reviewed'].includes(raw.status as string)
  )
    throw new BadRequestException('事件分类或状态无效');
  const event: Omit<
    ResearchEvent,
    'id' | 'hypothesis' | 'caseVersion' | 'createdAt' | 'updatedAt'
  > = {
    title: textField(raw.title, '事件标题', 500, true),
    date: dateField(raw.date, '事件日期'),
    kind: raw.kind as ResearchEvent['kind'],
    sourceUrl,
    sourceName: textField(raw.sourceName, '来源名称', 200),
    field: raw.field as ResearchEvent['field'],
    impact: raw.impact as ResearchEvent['impact'],
    status: raw.status as ResearchEvent['status'],
    observation: textField(raw.observation, '已知事实'),
    interpretation: textField(raw.interpretation, '对假设的影响'),
    action: textField(raw.action, '下一步'),
  };
  if (
    event.status === 'reviewed' &&
    (!event.observation || !event.interpretation || event.impact === 'pending')
  )
    throw new BadRequestException('完成评估须填写事实、影响判断并选择影响方向');
  return { version: versionField(input.version), event };
}

export function validateOperatingMetric(body: unknown) {
  const input = record(body);
  const row = record(input.metric);
  const sourceUrl = textField(row.sourceUrl, '披露链接', 2000, true);
  try {
    const url = new URL(sourceUrl);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      throw new Error();
  } catch {
    throw new BadRequestException('请填写有效的 HTTP/HTTPS 披露链接');
  }

  const stage = METRIC_STAGES.find((stage) => stage === row.stage);
  const period = METRIC_PERIODS.find((period) => period === row.period);
  if (!stage || !period) throw new BadRequestException('经营指标阶段或期间无效');
  if (typeof row.value !== 'number' || !Number.isFinite(row.value) || Math.abs(row.value) > 1e15) {
    throw new BadRequestException('指标数值无效');
  }

  const metric: OperatingMetric = {
    name: textField(row.name, '指标名称', 80, true),
    stage,
    period,
    end: dateField(row.end, '截止日'),
    value: row.value,
    unit: textField(row.unit, '单位', 24, true),
    sourceUrl,
  };
  return { version: versionField(input.version), metric };
}
