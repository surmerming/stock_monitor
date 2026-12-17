import { validateOperatingMetric } from './research.validation';

const metric = {
  name: '交付量',
  stage: '业务驱动',
  period: '单季度',
  end: '2026-09-30',
  value: 0,
  unit: '辆',
  sourceUrl: 'https://example.com/filing',
};

describe('operating metric validation', () => {
  it('keeps a reported zero and records its period and source', () => {
    expect(validateOperatingMetric({ version: 4, metric })).toEqual({ version: 4, metric });
  });

  it('rejects ambiguous period data and non-HTTP URLs', () => {
    expect(() =>
      validateOperatingMetric({ version: 4, metric: { ...metric, end: '2026-02-30' } }),
    ).toThrow();
    expect(() =>
      validateOperatingMetric({
        version: 4,
        metric: { ...metric, sourceUrl: 'javascript:alert(0)' },
      }),
    ).toThrow();
  });
});
