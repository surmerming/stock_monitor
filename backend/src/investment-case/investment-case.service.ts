import { randomUUID } from 'node:crypto';
import { validateEvent, validateValuation, validateOperatingMetric } from './research.validation';
import type { ResearchEvent } from './research.types';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CASE_FIELDS, CaseData, InvestmentCase, ResearchStage } from './investment-case.entity';

export function validateCase(symbol: string, body: unknown) {
  const normalized = symbol.trim().toUpperCase();
  if (!/^[A-Z0-9.^=\-]{1,20}$/.test(normalized)) throw new BadRequestException('股票代码格式无效');
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('判断卡内容无效');
  const input = body as Record<string, unknown>;
  if (!['watching', 'researching', 'waiting'].includes(input.stage as string))
    throw new BadRequestException('研究阶段无效');
  if (!Number.isInteger(input.version) || (input.version as number) < 0)
    throw new BadRequestException('版本号无效');
  if (!input.data || typeof input.data !== 'object' || Array.isArray(input.data))
    throw new BadRequestException('判断卡字段无效');
  const source = input.data as Record<string, unknown>;
  const data = {} as CaseData;
  for (const field of CASE_FIELDS) {
    const value = source[field];
    if (typeof value !== 'string' || value.length > (field === 'nextReviewDate' ? 10 : 4000))
      throw new BadRequestException(`${field} 格式或长度无效`);
    data[field] = value.trim();
  }
  const date = data.nextReviewDate;
  if (
    date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date)
  )
    throw new BadRequestException('复查日期无效');
  if (input.stage === 'waiting' && !data.entryPlan)
    throw new BadRequestException('等待买点需要填写入场条件');
  return {
    symbol: normalized,
    stage: input.stage as ResearchStage,
    version: input.version as number,
    data,
  };
}

@Injectable()
export class InvestmentCaseService {
  constructor(
    @InjectRepository(InvestmentCase) private readonly repo: Repository<InvestmentCase>,
  ) {}

  findAll(userId: number) {
    return this.repo.find({
      where: { userId },
      select: [
        'id',
        'symbol',
        'stage',
        'data',
        'valuation',
        'events',
        'operatingMetrics',
        'version',
        'createdAt',
        'updatedAt',
      ],
      order: { updatedAt: 'DESC' },
    });
  }

  async save(userId: number, symbol: string, body: unknown) {
    const input = validateCase(symbol, body);
    // A stale tab must not overwrite a newer investment judgment.
    if (input.version === 0) {
      try {
        await this.repo.insert({
          userId,
          symbol: input.symbol,
          stage: input.stage,
          data: input.data,
          version: 1,
        });
      } catch (error) {
        if ((error as { code?: string }).code === 'ER_DUP_ENTRY')
          throw new ConflictException('判断卡已更新，请重新加载后再编辑');
        throw error;
      }
    } else {
      await this.update(
        userId,
        input.symbol,
        input.version,
        { stage: input.stage, data: input.data },
        '修改投资判断',
        true,
      );
    }
    return this.repo.findOneByOrFail({ userId, symbol: input.symbol });
  }
  private async current(userId: number, symbol: string, version?: number) {
    const row = await this.repo.findOneBy({ userId, symbol: symbol.trim().toUpperCase() });
    if (!row) throw new NotFoundException('请先建立投资判断卡');
    if (version != null && row.version !== version)
      throw new ConflictException('判断卡已更新，请重新加载后再编辑');
    return row;
  }

  private async update(
    userId: number,
    symbol: string,
    version: number,
    changes: Partial<InvestmentCase>,
    reason: string,
    archive: boolean,
    current?: InvestmentCase,
  ) {
    const row = current ?? (await this.current(userId, symbol, version));
    const history = archive
      ? [
          ...(row.history || []),
          {
            version: row.version,
            stage: row.stage,
            data: row.data,
            valuation: row.valuation || null,
            savedAt: new Date(row.updatedAt).toISOString(),
            archivedAt: new Date().toISOString(),
            reason,
          },
        ].slice(-30)
      : row.history;
    const result = await this.repo.update(
      { userId, symbol: row.symbol, version },
      { ...changes, history, version: version + 1 },
    );
    if (!result.affected) throw new ConflictException('判断卡已更新，请重新加载后再编辑');
    return this.repo.findOneByOrFail({ userId, symbol: row.symbol });
  }

  async getHistory(userId: number, symbol: string) {
    const row = await this.current(userId, symbol);
    return { items: [...(row.history || [])].reverse(), currentVersion: row.version, limit: 30 };
  }

  async saveValuation(userId: number, symbol: string, body: unknown) {
    const input = validateValuation(body);
    return this.update(
      userId,
      symbol,
      input.version,
      { valuation: input.valuation },
      '更新估值情景',
      true,
    );
  }

  async saveOperatingMetric(userId: number, symbol: string, body: unknown) {
    const { version, metric } = validateOperatingMetric(body);
    const row = await this.current(userId, symbol, version);
    const other = (row.operatingMetrics ?? []).filter(
      (item) =>
        item.name !== metric.name ||
        item.period !== metric.period ||
        item.end !== metric.end ||
        item.unit !== metric.unit,
    );
    if (other.length >= 200) throw new BadRequestException('单只股票最多记录 200 条经营指标');
    return this.update(
      userId,
      symbol,
      version,
      { operatingMetrics: [metric, ...other] },
      '更新经营指标',
      false,
      row,
    );
  }

  async saveEvent(userId: number, symbol: string, body: unknown, id?: string) {
    const input = validateEvent(body);
    const row = await this.current(userId, symbol, input.version);
    const events = row.events || [];
    const existing = id ? events.find((event) => event.id === id) : null;
    if (id && !existing) throw new NotFoundException('事件不存在');
    if (!id && events.length >= 200) throw new BadRequestException('单只股票最多记录 200 个事件');
    if (existing && existing.field !== input.event.field)
      throw new BadRequestException('已关联事件的假设字段不可更改，请新建关联');
    const now = new Date().toISOString();
    const event: ResearchEvent = {
      ...input.event,
      id: existing?.id || randomUUID(),
      hypothesis: existing?.hypothesis ?? row.data[input.event.field],
      caseVersion: existing?.caseVersion ?? row.version,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    return this.update(
      userId,
      symbol,
      input.version,
      { events: [event, ...events.filter((item) => item.id !== event.id)] },
      '更新事件',
      false,
      row,
    );
  }
}
