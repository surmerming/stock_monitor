import { parseSecRecentFilings } from '../common/sec-edgar';
import { holderPeriods, hongKongEquityRows, ownershipFilings } from './equity-ownership.service';

describe('ownership percentages', () => {
  it('selects the ratio for the corresponding denominator and preserves missing ratios', () => {
    const row = {
      END_DATE: '2026-09-30 00:00:00',
      HOLDER_RANK: 1,
      HOLDER_NAME: '股东',
      HOLD_NUM: 100,
      TOTAL_SHARES_NUM: 1000,
      HOLD_NUM_RATIO: 10,
      FREE_HOLDNUM_RATIO: 25,
    };
    expect(holderPeriods([row], false)[0]).toMatchObject({
      totalShares: 1000,
      holders: [{ percentage: 10 }],
    });
    expect(holderPeriods([row], true)[0]).toMatchObject({
      totalShares: null,
      holders: [{ percentage: 25 }],
    });
    expect(
      holderPeriods([{ ...row, FREE_HOLDNUM_RATIO: null }], true)[0].holders[0].percentage,
    ).toBeNull();
  });
});

describe('issuer SEC filings', () => {
  it('recognizes modern and legacy forms, preserves amendments and separates filing and report dates', () => {
    const filings = parseSecRecentFilings(320193, {
      accessionNumber: ['0000320193-26-000002', '0000320193-26-000001', '0000320193-26-000003'],
      form: ['SC 13G/A', '4', '13F-HR'],
      filingDate: ['2026-11-29', '2026-11-25', '2026-11-20'],
      reportDate: ['', '2026-11-24', '2026-09-30'],
      acceptanceDateTime: ['', '2026-11-25T22:30:15Z', ''],
    });
    expect(ownershipFilings(filings)).toMatchObject([
      { category: 'beneficial', form: 'SC 13G/A', date: '2026-11-29', reportDate: null },
      {
        category: 'insider',
        form: '4',
        date: '2026-11-25',
        reportDate: '2026-11-24',
        acceptedAt: '2026-11-25T22:30:15.000Z',
        url: 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000001/0000320193-26-000001-index.html',
      },
    ]);
  });
});

describe('Hong Kong equity snapshots', () => {
  it('keeps distinct interests, deduplicates identical rows and discards prior periods', () => {
    const row = {
      SECUCODE: '09988.HK',
      REPORT_DATE: '2026-09-30 00:00:00',
      NOTICE_DATE: '2026-12-01 00:00:00',
      HOLDER_NAME: '样本股东',
      HOLD_IDENTITY: '实益拥有人',
      EQUITY_TYPE: '董事',
      SHARES_TYPE: '普通股',
      TOTAL_SHARES: 100,
      DIRECT_SHARES: 10,
      TOTAL_SHARES_RATIO: 1.25,
      IS_ZJ: '1',
    };
    const result = hongKongEquityRows(
      [
        row,
        row,
        { ...row, IS_ZJ: '0', DIRECT_SHARES: null },
        { ...row, REPORT_DATE: '2026-06-30' },
        { ...row, SECUCODE: '00700.HK' },
      ],
      '09988',
    );
    expect(result.reportDate).toBe('2026-09-30');
    expect(result.rows).toHaveLength(2);
    expect(result.rows).toMatchObject([
      { direct: '直接', directShares: 10, percent: 1.25, noticeDate: '2026-12-01' },
      { direct: '间接', directShares: null, percent: 1.25 },
    ]);
  });
});
