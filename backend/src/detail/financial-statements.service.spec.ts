import {
  cashflowValues,
  deriveChinaQuarters,
  deriveTrailingYears,
  type Period,
} from './financial-statements.service';

describe('statement cash flow', () => {
  it('normalizes capital expenditure outflows and retains disclosed zeroes', () => {
    expect(cashflowValues({ operatingCashFlow: 100, capitalExpenditure: -30 })).toEqual({
      operatingCashFlow: 100,
      capitalExpenditure: 30,
      freeCashFlow: 70,
    });
    expect(cashflowValues({ operatingCashFlow: 100, capitalExpenditure: 0 }).freeCashFlow).toBe(
      100,
    );
  });

  it('leaves derived cash flow blank if a required item is missing', () => {
    expect(
      cashflowValues({ operatingCashFlow: 100, capitalExpenditure: null }).freeCashFlow,
    ).toBeNull();
    expect(
      cashflowValues({ operatingCashFlow: null, capitalExpenditure: 30 }).freeCashFlow,
    ).toBeNull();
  });
});

describe('single-quarter A-share statements', () => {
  const period = (date: string, amount: number, capex: number, currency = 'CNY'): Period => ({
    date,
    annual: date.endsWith('12-31'),
    filed: '2026-11-01',
    currency,
    income: { totalRevenue: amount * 2, basicEPS: 1 },
    cashflow: cashflowValues({ operatingCashFlow: amount, capitalExpenditure: capex }),
    balance: { totalAssets: amount * 10 },
  });

  it('keeps Q1, derives Q2 and Q4 from adjacent cumulative statements, and preserves balance sheet levels', () => {
    const [q1, q2, , q4] = deriveChinaQuarters([
      period('2026-03-31', 100, 20),
      period('2026-06-30', 200, 35),
      period('2026-09-30', 350, 80),
      period('2026-12-31', 500, 100),
    ]);
    expect(q1.income.basicEPS).toBe(1);
    expect(q2.income).toEqual({ totalRevenue: 200, basicEPS: null });
    expect(q2.cashflow.freeCashFlow).toBe(85);
    expect(q4.cashflow.freeCashFlow).toBe(130);
    expect(q4.balance.totalAssets).toBe(5000);
  });

  it('omits unmatched flow data and does not convert a negative expenditure difference into an outflow', () => {
    const [, q2, , q4] = deriveChinaQuarters([
      period('2026-03-31', 100, 20),
      period('2026-06-30', 200, 10),
      period('2026-09-30', 350, 80),
      period('2026-12-31', 500, 100, 'USD'),
    ]);
    expect(q2.cashflow.freeCashFlow).toBeNull();
    expect(q4.cashflow).toBeUndefined();
    const [unmatched] = deriveChinaQuarters([period('2026-12-31', 500, 100)]);
    expect(unmatched.income).toBeUndefined();
    expect(unmatched.balance.totalAssets).toBe(5000);
  });
});

describe('four-quarter trailing statements', () => {
  const quarters: Period[] = ['2025-12-31', '2026-03-31', '2026-06-30', '2026-09-30'].map(
    (date, index) => ({
      date,
      annual: false,
      currency: 'CNY',
      filed: date,
      income: { totalRevenue: 100 + index, basicEPS: 8 },
      balance: { totalAssets: 1000 + index },
      cashflow: cashflowValues({ operatingCashFlow: 60, capitalExpenditure: index }),
    }),
  );

  it('crosses calendar years and retains the ending balance', () => {
    expect(deriveTrailingYears(quarters)).toMatchObject([
      {
        date: '2026-09-30',
        income: { totalRevenue: 406, basicEPS: null },
        cashflow: { operatingCashFlow: 240, capitalExpenditure: 6, freeCashFlow: 234 },
        balance: { totalAssets: 1003 },
      },
    ]);
  });

  it('rejects gaps and mixed currencies and keeps incomplete line items blank', () => {
    expect(deriveTrailingYears(quarters.filter((_, index) => index !== 1))).toEqual([]);
    expect(
      deriveTrailingYears([{ ...quarters[0], currency: 'USD' }, ...quarters.slice(1)]),
    ).toEqual([]);
    const incomplete = {
      ...quarters[0],
      cashflow: { operatingCashFlow: 60, capitalExpenditure: null },
    };
    expect(
      deriveTrailingYears([incomplete, ...quarters.slice(1)])[0].cashflow.freeCashFlow,
    ).toBeNull();
  });
});
