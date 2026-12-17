import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { secCompanyId, secGet } from '../common/sec-edgar';

type Values = Record<string, number | null>;
export interface Period {
  date: string;
  filed: string | null;
  currency: string | null;
  annual: boolean;
  sourceUrl?: string;
  filedBySheet?: Partial<Record<Sheet, string | null>>;
  income?: Values;
  balance?: Values;
  cashflow?: Values;
}

const china = {
  income: {
    totalRevenue: 'BIZINCO',
    grossProfit: '',
    operatingIncome: 'PERPROFIT',
    netIncome: 'PARENETP',
    costOfRevenue: 'BIZCOST',
    basicEPS: 'BASICEPS',
    dilutedEPS: 'DILUTEDEPS',
    researchAndDevelopment: 'RDEXPENSE',
    ebit: '',
    ebitda: '',
    sellingGeneralAndAdministration: '',
  },
  balance: {
    totalAssets: 'TOTASSET',
    totalLiabilitiesNetMinorityInterest: 'TOTLIAB',
    stockholdersEquity: 'PARESHARRIGH',
    cashAndCashEquivalents: 'FINALCASHBALA',
    totalDebt: '',
    currentAssets: 'TOTCURRASSET',
    currentLiabilities: 'TOTALCURRLIAB',
    inventory: 'INVE',
    receivables: 'ACCORECE',
  },
  cashflow: {
    operatingCashFlow: 'MANANETR',
    capitalExpenditure: 'ACQUASSETCASH',
    investingCashFlow: 'INVNETCASHFLOW',
    financingCashFlow: 'FINNETCFLOW',
  },
};
const hongKong = {
  income: {
    totalRevenue: '004001999',
    grossProfit: '004007999',
    operatingIncome: '004010999',
    netIncome: '004025002',
    costOfRevenue: '',
    basicEPS: '004027002',
    dilutedEPS: '004027003',
    researchAndDevelopment: '',
    ebit: '',
    ebitda: '',
    sellingGeneralAndAdministration: '',
  },
  balance: {
    totalAssets: '004009999',
    totalLiabilitiesNetMinorityInterest: '004025999',
    stockholdersEquity: '004030999',
    cashAndCashEquivalents: '004002010',
    totalDebt: '',
    currentAssets: '004002999',
    currentLiabilities: '004011999',
    inventory: '004002001',
    receivables: '004002003',
  },
  cashflow: {
    operatingCashFlow: '003999',
    capitalExpenditure: '005005',
    investingCashFlow: '005999',
    financingCashFlow: '007999',
  },
};
const secFields = {
  income: {
    totalRevenue: [
      'RevenueFromContractWithCustomerExcludingAssessedTax',
      'Revenues',
      'SalesRevenueNet',
    ],
    grossProfit: ['GrossProfit'],
    operatingIncome: ['OperatingIncomeLoss'],
    netIncome: ['NetIncomeLoss'],
    costOfRevenue: ['CostOfRevenue', 'CostOfGoodsAndServicesSold'],
    basicEPS: ['EarningsPerShareBasic'],
    dilutedEPS: ['EarningsPerShareDiluted'],
    researchAndDevelopment: ['ResearchAndDevelopmentExpense'],
    sellingGeneralAndAdministration: ['SellingGeneralAndAdministrativeExpense'],
  },
  balance: {
    totalAssets: ['Assets'],
    totalLiabilitiesNetMinorityInterest: ['Liabilities'],
    stockholdersEquity: ['StockholdersEquity'],
    cashAndCashEquivalents: ['CashAndCashEquivalentsAtCarryingValue'],
    currentAssets: ['AssetsCurrent'],
    currentLiabilities: ['LiabilitiesCurrent'],
    inventory: ['InventoryNet'],
    receivables: ['AccountsReceivableNetCurrent'],
  },
  cashflow: {
    operatingCashFlow: ['NetCashProvidedByUsedInOperatingActivities'],
    capitalExpenditure: ['PaymentsToAcquirePropertyPlantAndEquipment'],
    investingCashFlow: ['NetCashProvidedByUsedInInvestingActivities'],
    financingCashFlow: ['NetCashProvidedByUsedInFinancingActivities'],
  },
};
interface SecFact {
  start?: string;
  end: string;
  filed: string;
  accn: string;
  form: string;
  val: number;
}
type SecFacts = Record<string, { units: Record<string, SecFact[]> }>;
type Sheet = keyof typeof china;
const sheets: Sheet[] = ['income', 'balance', 'cashflow'];

function numeric(value: unknown) {
  if (
    value == null ||
    (typeof value !== 'number' && typeof value !== 'string') ||
    String(value).trim() === ''
  )
    return null;
  const number = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(number) ? number : null;
}

function dateString(input: unknown) {
  const date = String(input ?? '')
    .slice(0, 10)
    .replace(/-/g, '');
  return /^\d{8}$/.test(date) ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}` : null;
}

function mapValues(fields: Record<string, string>, read: (key: string) => number | null): Values {
  return Object.fromEntries(
    Object.entries(fields).map(([field, key]) => [field, key ? read(key) : null]),
  );
}

export function cashflowValues(values: Values): Values {
  const { operatingCashFlow, capitalExpenditure } = values;
  const capex = capitalExpenditure == null ? null : Math.abs(capitalExpenditure);
  return {
    ...values,
    capitalExpenditure: capex,
    freeCashFlow: operatingCashFlow == null || capex == null ? null : operatingCashFlow - capex,
  };
}

const previousQuarterEnd: Record<string, string | null> = {
  '03-31': null,
  '06-30': '03-31',
  '09-30': '06-30',
  '12-31': '09-30',
};

export function deriveChinaQuarters(periods: Period[]): Period[] {
  const byDate = new Map(periods.map((period) => [period.date, period]));
  return periods.flatMap((current): Period[] => {
    const end = current.date.slice(5);
    if (!(end in previousQuarterEnd)) return [];
    const previousEnd = previousQuarterEnd[end];
    const previous = previousEnd ? byDate.get(current.date.slice(0, 5) + previousEnd) : undefined;
    const quarter: Period = {
      ...current,
      annual: false,
      income: undefined,
      cashflow: undefined,
      filedBySheet: { ...current.filedBySheet },
    };
    for (const sheet of ['income', 'cashflow'] as const) {
      const currentValues = current[sheet];
      if (!currentValues) continue;
      if (!previousEnd) {
        quarter[sheet] = currentValues;
        continue;
      }
      const earlierValues = previous?.[sheet];
      if (!earlierValues || !current.currency || current.currency !== previous.currency) continue;
      const values: Values = Object.fromEntries(
        Object.entries(currentValues).map(([field, amount]) => {
          const before = earlierValues[field];
          // EPS is based on weighted shares and cannot be reconstructed by subtraction.
          const difference =
            !['basicEPS', 'dilutedEPS', 'freeCashFlow'].includes(field) &&
            amount != null &&
            before != null
              ? amount - before
              : null;
          return [field, field === 'capitalExpenditure' && difference < 0 ? null : difference];
        }),
      );
      quarter[sheet] = sheet === 'cashflow' ? cashflowValues(values) : values;
      const filed = [
        current.filedBySheet ? current.filedBySheet[sheet] : current.filed,
        previous.filedBySheet ? previous.filedBySheet[sheet] : previous.filed,
      ]
        .filter(Boolean)
        .sort();
      quarter.filedBySheet[sheet] = filed[filed.length - 1] ?? null;
    }
    return quarter.income || quarter.cashflow || quarter.balance ? [quarter] : [];
  });
}

export function deriveTrailingYears(quarterly: Period[]): Period[] {
  const byDate = new Map(quarterly.map((quarter) => [quarter.date, quarter]));
  const dates = [...byDate.keys()].sort().reverse();
  return dates.flatMap((end): Period[] => {
    const latest = byDate.get(end);
    if (!latest.currency || !(end.slice(5) in previousQuarterEnd)) return [];
    const window: Period[] = [];
    let date = end;
    for (let index = 0; index < 4; index++) {
      const quarter = byDate.get(date);
      if (!quarter || quarter.currency !== latest.currency) return [];
      window.push(quarter);
      const year = Number(date.slice(0, 4));
      const previous = previousQuarterEnd[date.slice(5)];
      date = previous ? `${year}-${previous}` : `${year - 1}-12-31`;
    }

    const result: Period = {
      date: end,
      currency: latest.currency,
      annual: false,
      filed: null,
      filedBySheet: {},
      balance: latest.balance,
    };
    result.filedBySheet.balance = latest.filedBySheet ? latest.filedBySheet.balance : latest.filed;
    for (const sheet of ['income', 'cashflow'] as const) {
      const first = latest[sheet];
      if (!first || !window.every((quarter) => quarter[sheet])) continue;
      const values: Values = Object.fromEntries(
        Object.keys(first).map((field) => {
          const amounts = window.map((quarter) => quarter[sheet][field]);
          const additive = !['basicEPS', 'dilutedEPS', 'freeCashFlow'].includes(field);
          return [
            field,
            additive && amounts.every((amount) => Number.isFinite(amount))
              ? amounts.reduce((sum, amount) => sum + amount, 0)
              : null,
          ];
        }),
      );
      if (!Object.values(values).some((value) => value != null)) continue;
      result[sheet] = sheet === 'cashflow' ? cashflowValues(values) : values;
      result.filedBySheet[sheet] =
        window
          .map((quarter) => (quarter.filedBySheet ? quarter.filedBySheet[sheet] : quarter.filed))
          .filter(Boolean)
          .sort()
          .pop() ?? null;
    }
    return result.income || result.cashflow ? [result] : [];
  });
}

export interface FinancialRow {
  [key: string]: string | number | null | undefined;
  date: string;
  filed: string | null;
  currency: string | null;
  sourceUrl?: string;
}

function toSheets(periods: Period[]) {
  const rows = (sheet: Sheet): FinancialRow[] =>
    periods
      .filter((period) => period[sheet])
      .map((period) => ({
        ...period[sheet],
        date: period.date,
        filed: period.filedBySheet ? (period.filedBySheet[sheet] ?? null) : period.filed,
        currency: period.currency,
        sourceUrl: period.sourceUrl,
      }));
  return { income: rows('income'), balance: rows('balance'), cashflow: rows('cashflow') };
}

@Injectable()
export class FinancialStatementsService {
  private readonly cache = new Map<
    string,
    { expires: number; value: ReturnType<FinancialStatementsService['load']> }
  >();

  get(market: string, symbol: string) {
    const key = market + ':' + symbol;
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value);
    const entry = { expires: Date.now() + 900_000, value: this.load(market, symbol) };
    this.cache.set(key, entry);
    void entry.value.then((data) => {
      if (data.status !== 'ready') entry.expires = Date.now() + 60_000;
    });
    return entry.value;
  }

  private async load(market: string, symbol: string) {
    const source =
      market === 'A股'
        ? { name: '新浪财经', url: 'https://finance.sina.com.cn/' }
        : market === '港股'
          ? { name: '东方财富港股财报', url: 'https://www.hkexnews.hk/' }
          : market === '美股'
            ? { name: 'SEC EDGAR XBRL', url: 'https://www.sec.gov/edgar/search/' }
            : null;
    const periods: Period[] = [];
    let failed = 0;
    if (market === '美股') {
      try {
        periods.push(...(await this.sec(symbol)));
      } catch {
        failed = 3;
      }
    } else if (source) {
      const results = await Promise.allSettled(
        sheets.map((sheet) => {
          const fetch = () =>
            market === 'A股'
              ? this.sina(symbol.toLowerCase(), sheet)
              : this.hk(symbol.replace(/^HK/i, ''), sheet);
          return fetch().catch(fetch);
        }),
      );
      const combined = new Map<string, Period>();
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          failed++;
          return;
        }
        const sheet = sheets[index];
        for (const row of result.value) {
          const existing = combined.get(row.date);
          if (!existing) {
            combined.set(row.date, { ...row, filedBySheet: { [sheet]: row.filed } });
            continue;
          }
          if (existing.currency && row.currency && existing.currency !== row.currency) continue;
          existing[sheet] = row[sheet];
          existing.currency ??= row.currency;
          existing.filedBySheet[sheet] = row.filed;
        }
      });
      periods.push(...[...combined.values()].sort((a, b) => b.date.localeCompare(a.date)));
    }
    const quarters = market === 'A股' ? deriveChinaQuarters(periods) : null;
    return {
      annual: toSheets(periods.filter((period) => period.annual).slice(0, 4)),
      quarterly: toSheets(periods.filter((period) => !period.annual).slice(0, 8)),
      status: !source ? 'unsupported' : failed === 3 ? 'unavailable' : failed ? 'partial' : 'ready',
      source,
      earningsChart: null,
      interimLabel: '中期累计',
      singleQuarter: quarters ? toSheets(quarters.slice(0, 8)) : null,
      trailingYear: quarters ? toSheets(deriveTrailingYears(quarters).slice(0, 8)) : null,
    };
  }

  private async sec(symbol: string): Promise<Period[]> {
    const cik = await secCompanyId(symbol);
    const { data } = await secGet(
      `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`,
    );
    const facts: SecFacts | undefined = data?.facts?.['us-gaap'];
    if (!facts) return [];
    const annual = (fact: SecFact) => {
      if (!['10-K', '10-K/A'].includes(fact.form) || !fact.start || !Number.isFinite(fact.val))
        return false;
      const days = (Date.parse(fact.end) - Date.parse(fact.start)) / 86_400_000;
      return days >= 335 && days <= 395 && /^\d{10}-\d{2}-\d{6}$/.test(fact.accn);
    };
    const revenues = secFields.income.totalRevenue
      .flatMap((tag) => facts[tag]?.units?.USD ?? [])
      .filter(annual)
      .sort((left, right) => left.filed.localeCompare(right.filed));
    const periods = new Map<string, SecFact>();
    for (const fact of revenues) if (!periods.has(fact.end)) periods.set(fact.end, fact);
    return [...periods.values()]
      .sort((a, b) => b.end.localeCompare(a.end))
      .slice(0, 4)
      .map((reference) => {
        const read = (sheet: Sheet): Values =>
          Object.fromEntries(
            Object.entries(secFields[sheet]).map(([field, tags]) => {
              const unit = field.endsWith('EPS') ? 'USD/shares' : 'USD';
              for (const tag of tags) {
                const item = facts[tag]?.units?.[unit]?.find(
                  (fact) =>
                    fact.accn === reference.accn &&
                    fact.end === reference.end &&
                    (sheet === 'balance' ? !fact.start : fact.start === reference.start),
                );
                if (item && Number.isFinite(item.val)) return [field, item.val];
              }
              return [field, null];
            }),
          );
        const accn = reference.accn;
        return {
          date: reference.end,
          filed: reference.filed,
          annual: true,
          currency: 'USD',
          sourceUrl: `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replace(/-/g, '')}/${accn}-index.html`,
          income: read('income'),
          balance: read('balance'),
          cashflow: cashflowValues(read('cashflow')),
        };
      });
  }

  private async sina(symbol: string, sheet: Sheet): Promise<Period[]> {
    const source = { income: 'lrb', balance: 'fzb', cashflow: 'llb' }[sheet];
    const { data } = await axios.get(
      'https://quotes.sina.cn/cn/api/openapi.php/CompanyFinanceService.getFinanceReport2022',
      {
        params: { paperCode: symbol, source, type: 0, page: 1, num: 20 },
        headers: { Referer: 'https://finance.sina.com.cn/' },
        timeout: 7500,
      },
    );
    const list = data?.result?.data?.report_list;
    if (!list || typeof list !== 'object') return [];
    return Object.entries(list).flatMap(([key, report]: [string, any]) => {
      const date = dateString(key);
      if (!date || !Array.isArray(report?.data) || report.rType === '母公司期末') return [];
      const items = new Map<string, number | null>(
        report.data.map((row) => [row.item_field, numeric(row.item_value)]),
      );
      let values = mapValues(china[sheet], (field) => items.get(field) ?? null);
      if (sheet === 'income') {
        const sales = items.get('BIZINCO');
        if (sales != null && values.costOfRevenue != null)
          values.grossProfit = sales - values.costOfRevenue;
      }
      if (sheet === 'cashflow') values = cashflowValues(values);
      return [
        {
          date,
          filed: dateString(report.publish_date),
          currency: report.rCurrency || null,
          annual: date.endsWith('-12-31'),
          [sheet]: values,
        },
      ];
    });
  }

  private async hk(code: string, sheet: Sheet): Promise<Period[]> {
    if (!/^\d{5}$/.test(code)) return [];
    const reportName = 'RPT_HKF10_FN_' + sheet.toUpperCase() + '_PC';
    const { data } = await axios.get(
      'https://datacenter.eastmoney.com/securities/api/data/v1/get',
      {
        params: {
          reportName,
          columns: 'ALL',
          sortColumns: 'REPORT_DATE',
          sortTypes: -1,
          pageSize: 500,
          pageNumber: 1,
          filter: `(SECURITY_CODE="${code}")`,
          source: 'WEB',
          client: 'WEB',
        },
        headers: { Referer: 'https://hkf10.eastmoney.com/' },
        timeout: 9000,
      },
    );
    const rows = data?.result?.data;
    if (!Array.isArray(rows)) throw new Error('HK statement response unavailable');
    const grouped = new Map<
      string,
      { annual: boolean; start: string | null; items: Map<string, number | null> }
    >();
    for (const row of rows) {
      const date = dateString(row.REPORT_DATE);
      if (!date || !['001', '002', '003', '004'].includes(row.DATE_TYPE_CODE)) continue;
      const start = dateString(row.START_DATE);
      const existing = grouped.get(date);
      if (existing && existing.start !== start) continue;
      const group = existing ?? { annual: row.DATE_TYPE_CODE === '001', start, items: new Map() };
      const value = numeric(row.AMOUNT);
      if (value != null && !group.items.has(row.STD_ITEM_CODE))
        group.items.set(row.STD_ITEM_CODE, value);
      grouped.set(date, group);
    }
    return [...grouped].map(([date, { annual, items }]) => {
      let values = mapValues(hongKong[sheet], (field) => items.get(field) ?? null);
      if (sheet === 'cashflow') {
        const intangible = items.get('005007');
        if (values.capitalExpenditure != null && intangible != null) {
          values.capitalExpenditure = Math.abs(values.capitalExpenditure) + Math.abs(intangible);
        }
        values = cashflowValues(values);
      }
      return { date, filed: null, currency: null, annual, [sheet]: values };
    });
  }
}
