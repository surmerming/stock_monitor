import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { InvestmentCaseService } from './investment-case.service';
import { InvestmentCase } from './investment-case.entity';
import { validateEvent, validateValuation } from './research.validation';
const scenario = (eps: number) => ({
  eps,
  multiple: 20,
  target: null,
  assumptions: '年度利润假设',
});
const valuation = {
  method: 'pe',
  currency: 'HKD',
  asOf: '2026-11-17',
  targetDate: '2027-12-31',
  referenceDate: '2026-11-16',
  referencePrice: 100,
  referenceSource: '收盘价',
  basis: '2027 年稀释 EPS，港币每股口径',
  scenarios: { bear: scenario(4), base: scenario(5), bull: scenario(6) },
};
const event = {
  title: '财报发布',
  date: '2026-11-17',
  kind: 'earnings',
  sourceUrl: 'https://example.com/report',
  sourceName: '公司',
  field: 'thesis',
  impact: 'pending',
  status: 'pending',
  observation: '',
  interpretation: '',
  action: '',
};
const data = {
  thesis: '原来的判断',
  horizon: '一年',
  indicators: '现金流',
  invalidation: '',
  entryPlan: '',
  exitPlan: '',
  evidence: '',
  nextReviewDate: '',
};

describe('research validation', () => {
  it('requires positive PE earnings and a complete, ordered set of scenarios', () => {
    expect(validateValuation({ version: 1, valuation }).valuation.scenarios.base.eps).toBe(5);
    for (const eps of [0, -1, Infinity, NaN])
      expect(() =>
        validateValuation({
          version: 1,
          valuation: { ...valuation, scenarios: { ...valuation.scenarios, base: scenario(eps) } },
        }),
      ).toThrow(BadRequestException);
    expect(() =>
      validateValuation({
        version: 1,
        valuation: { ...valuation, scenarios: { ...valuation.scenarios, bear: scenario(10) } },
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateValuation({ version: 1, valuation: { ...valuation, referencePrice: 0 } }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateValuation({ version: 1, valuation: { ...valuation, targetDate: '2026-11-16' } }),
    ).toThrow(BadRequestException);
  });
  it('does not use PE inputs in direct-price mode', () => {
    const result = validateValuation({
      version: 1,
      valuation: {
        ...valuation,
        method: 'manual',
        scenarios: {
          bear: { ...scenario(-1), target: 80 },
          base: { ...scenario(-1), target: 100 },
          bull: { ...scenario(-1), target: 120 },
        },
      },
    });
    expect(result.valuation.scenarios.base).toMatchObject({
      eps: null,
      multiple: null,
      target: 100,
    });
  });
  it('keeps future pending events and rejects unsupported or unsafe evidence', () => {
    expect(
      validateEvent({ version: 1, event: { ...event, date: '2027-02-01' } }).event.status,
    ).toBe('pending');
    expect(() => validateEvent({ version: 1, event: { ...event, date: '2026-02-30' } })).toThrow(
      BadRequestException,
    );
    for (const sourceUrl of [
      'javascript:alert(1)',
      'file:///etc/passwd',
      'https://user:pass@example.com',
    ])
      expect(() => validateEvent({ version: 1, event: { ...event, sourceUrl } })).toThrow(
        BadRequestException,
      );
    expect(() => validateEvent({ version: 1, event: { ...event, status: 'reviewed' } })).toThrow(
      BadRequestException,
    );
    expect(
      validateEvent({
        version: 1,
        event: {
          ...event,
          status: 'reviewed',
          impact: 'challenges',
          observation: '收入低于原假设',
          interpretation: '增长假设需下调',
        },
      }).event.impact,
    ).toBe('challenges');
  });
});

describe('research persistence boundaries', () => {
  function fixture() {
    const row = {
      userId: 7,
      symbol: 'AAPL',
      stage: 'researching',
      version: 2,
      data,
      updatedAt: new Date('2026-11-01'),
      history: [],
      events: [],
      valuation: null,
    };
    const repo = {
      findOneBy: jest.fn().mockResolvedValue(row),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      findOneByOrFail: jest.fn().mockResolvedValue({ ...row, version: 3 }),
    };
    return {
      row,
      repo,
      service: new InvestmentCaseService(repo as unknown as Repository<InvestmentCase>),
    };
  }
  it('archives the old assumptions and valuation in the same guarded update', async () => {
    const { repo, service } = fixture();
    await service.saveValuation(7, 'AAPL', { version: 2, valuation });
    expect(repo.update).toHaveBeenCalledWith(
      { userId: 7, symbol: 'AAPL', version: 2 },
      expect.objectContaining({
        version: 3,
        history: [
          expect.objectContaining({ version: 2, data, valuation: null, reason: '更新估值情景' }),
        ],
      }),
    );
  });
  it('snapshots a linked hypothesis on creation and preserves it on later reviews', async () => {
    const { row, repo, service } = fixture();
    await service.saveEvent(7, 'AAPL', { version: 2, event });
    const saved = repo.update.mock.calls[0][1].events[0];
    expect(saved.hypothesis).toBe('原来的判断');
    row.events = [saved];
    row.data = { ...data, thesis: '新的判断' };
    await service.saveEvent(
      7,
      'AAPL',
      {
        version: 2,
        event: {
          ...event,
          status: 'reviewed',
          impact: 'supports',
          observation: '现金流提升',
          interpretation: '符合原假设',
        },
      },
      saved.id,
    );
    expect(repo.update.mock.calls[1][1].events[0].hypothesis).toBe('原来的判断');
    expect(repo.update.mock.calls[1][1]).not.toHaveProperty('data');
  });
  it('does not allow stale edits, another owner or another stock’s event ID', async () => {
    const { repo, service } = fixture();
    await expect(service.saveValuation(7, 'AAPL', { version: 1, valuation })).rejects.toThrow(
      ConflictException,
    );
    expect(repo.update).not.toHaveBeenCalled();
    await expect(service.saveEvent(7, 'AAPL', { version: 2, event }, 'foreign-id')).rejects.toThrow(
      NotFoundException,
    );
    repo.findOneBy.mockResolvedValue(null);
    await expect(service.saveEvent(8, 'AAPL', { version: 2, event })).rejects.toThrow(
      NotFoundException,
    );
    expect(repo.findOneBy).toHaveBeenLastCalledWith({ userId: 8, symbol: 'AAPL' });
  });
});
