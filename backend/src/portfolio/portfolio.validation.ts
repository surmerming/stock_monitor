import { BadRequestException } from '@nestjs/common';
import { FlowData, SnapshotData, TradeAssessmentData } from './portfolio.entity';
const object = (value: unknown) => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('数据格式无效');
  return value as Record<string, unknown>;
};
const text = (value: unknown, label: string, max: number, required = false) => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
    throw new BadRequestException(`${label}为空或长度无效`);
  return value.trim();
};
const amount = (value: unknown, label: string, min = 0) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || Math.abs(value) > 1e15)
    throw new BadRequestException(`${label}不是有效金额`);
  return value;
};
export function version(value: unknown) {
  if (!Number.isSafeInteger(value) || (value as number) < 0)
    throw new BadRequestException('版本号无效');
  return value as number;
}
export function currency(value: unknown) {
  const result = text(value, '币种', 3, true).toUpperCase();
  if (!/^[A-Z]{3}$/.test(result)) throw new BadRequestException('请使用三位币种代码');
  return result;
}
export function validateRecord(id: string, body: unknown) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
    throw new BadRequestException('记录标识无效');
  const input = object(body),
    raw = object(input.data);
  if (!['snapshot', 'flow'].includes(input.kind as string))
    throw new BadRequestException('记录类型无效');
  const stamp = text(input.at, '时间', 40, true);
  const time = Date.parse(stamp);
  if (!/(Z|[+-]\d\d:\d\d)$/.test(stamp) || !Number.isFinite(time) || time > Date.now() + 60000)
    throw new BadRequestException('请填写包含时区的实际发生时间，不能录入未来记录');
  const source = text(raw.source, '数据来源', 1000, true);
  let data: SnapshotData | FlowData;
  if (input.kind === 'snapshot') {
    const netAssets = amount(raw.netAssets, '净资产'),
      cash = amount(raw.cash, '现金');
    if (cash > netAssets) throw new BadRequestException('本页使用无杠杆口径，现金不得超过净资产');
    const benchmarkLevel =
      raw.benchmarkLevel == null ? null : amount(raw.benchmarkLevel, '基准点位', 0.000001);
    const benchmarkName = text(raw.benchmarkName, '基准名称', 100, benchmarkLevel != null);
    data = { netAssets, cash, benchmarkName, benchmarkLevel, source };
  } else {
    const value = amount(raw.amount, '出入金', -1e15);
    if (!value) throw new BadRequestException('出入金不能为零');
    data = { amount: value, source };
  }
  return {
    currency: currency(input.currency),
    kind: input.kind as 'snapshot' | 'flow',
    at: new Date(time),
    version: version(input.version),
    data,
  };
}
export function validateReview(body: unknown) {
  const input = object(body),
    raw = object(input.data);
  if (!['yes', 'no', 'unknown'].includes(raw.followedPlan as string))
    throw new BadRequestException('执行评价无效');
  const data: TradeAssessmentData = {
    currency: currency(raw.currency),
    fees: raw.fees == null ? null : amount(raw.fees, '费用'),
    strategy: text(raw.strategy, '策略标签', 80),
    followedPlan: raw.followedPlan as TradeAssessmentData['followedPlan'],
    reason: text(raw.reason, '评价依据', 4000, raw.followedPlan !== 'unknown'),
    lesson: text(raw.lesson, '改进事项', 4000),
  };
  return { version: version(input.version), data };
}
