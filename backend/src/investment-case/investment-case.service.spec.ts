import { BadRequestException, ConflictException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { InvestmentCase, CaseData } from './investment-case.entity';
import { InvestmentCaseService, validateCase } from './investment-case.service';

const data: CaseData = {
  thesis: '收入持续增长',
  horizon: '一年',
  indicators: '',
  invalidation: '',
  entryPlan: '',
  exitPlan: '',
  evidence: '',
  nextReviewDate: '',
};
const body = { stage: 'researching', version: 0, data };

describe('investment cases', () => {
  it('normalizes symbols and rejects waiting without a real entry condition', () => {
    expect(validateCase(' aapl ', body).symbol).toBe('AAPL');
    expect(() =>
      validateCase('AAPL', { ...body, stage: 'waiting', data: { ...data, entryPlan: '  ' } }),
    ).toThrow(BadRequestException);
    expect(
      validateCase('AAPL', {
        ...body,
        stage: 'waiting',
        data: { ...data, entryPlan: '盈利验证后再考虑' },
      }).stage,
    ).toBe('waiting');
  });
  it('rejects impossible dates, oversized fields and client-assigned holding status', () => {
    for (const date of ['2026-02-30', '2026-13-01', 'yesterday'])
      expect(() =>
        validateCase('AAPL', { ...body, data: { ...data, nextReviewDate: date } }),
      ).toThrow(BadRequestException);
    expect(() => validateCase('AAPL', { ...body, stage: 'holding' })).toThrow(BadRequestException);
    expect(() =>
      validateCase('AAPL', { ...body, data: { ...data, thesis: 'x'.repeat(4001) } }),
    ).toThrow(BadRequestException);
    expect(
      validateCase('AAPL', { ...body, data: { ...data, nextReviewDate: '2028-02-29' } }).data
        .nextReviewDate,
    ).toBe('2028-02-29');
  });
  it('creates with the authenticated owner and ignores spoofed IDs', async () => {
    const repo = {
      insert: jest.fn().mockResolvedValue({}),
      findOneByOrFail: jest.fn().mockResolvedValue({ version: 1 }),
    };
    await new InvestmentCaseService(repo as unknown as Repository<InvestmentCase>).save(7, 'aapl', {
      ...body,
      userId: 99,
    });
    expect(repo.insert).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, symbol: 'AAPL', version: 1 }),
    );
    expect(repo.findOneByOrFail).toHaveBeenCalledWith({ userId: 7, symbol: 'AAPL' });
  });
  it('uses owner and version in atomic update and refuses stale or foreign records', async () => {
    const repo = {
      findOneBy: jest
        .fn()
        .mockResolvedValue({
          userId: 7,
          symbol: 'AAPL',
          version: 3,
          data,
          stage: 'researching',
          updatedAt: new Date(),
          history: [],
        }),
      update: jest.fn().mockResolvedValue({ affected: 0 }),
    };
    const service = new InvestmentCaseService(repo as unknown as Repository<InvestmentCase>);
    await expect(service.save(7, 'AAPL', { ...body, version: 3 })).rejects.toThrow(
      ConflictException,
    );
    expect(repo.update).toHaveBeenCalledWith(
      { userId: 7, symbol: 'AAPL', version: 3 },
      expect.objectContaining({ version: 4 }),
    );
  });
  it('treats concurrent first saves as a conflict, not silent overwrite', async () => {
    const repo = { insert: jest.fn().mockRejectedValue({ code: 'ER_DUP_ENTRY' }) };
    await expect(
      new InvestmentCaseService(repo as unknown as Repository<InvestmentCase>).save(
        7,
        'AAPL',
        body,
      ),
    ).rejects.toThrow(ConflictException);
  });
  it('lists only the authenticated user’s research', async () => {
    const repo = { find: jest.fn().mockResolvedValue([]) };
    await new InvestmentCaseService(repo as unknown as Repository<InvestmentCase>).findAll(7);
    expect(repo.find).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 7 }, order: { updatedAt: 'DESC' } }),
    );
  });
});
