import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { secRecentFilings, SecFiling } from '../common/sec-edgar';
import { StockService } from '../stock/stock.service';

type Row = Record<string, unknown>;

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}
function number(value: unknown) {
  if (value == null || (typeof value !== 'number' && !text(value))) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function date(value: unknown) {
  const day = text(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

export function holderPeriods(rows: Row[], floating: boolean) {
  const periods = new Map<
    string,
    {
      date: string;
      published: string | null;
      totalShares: number | null;
      holders: {
        rank: number;
        name: string;
        shares: number | null;
        percentage: number | null;
        change: string;
      }[];
    }
  >();
  for (const row of rows) {
    const day = date(row.END_DATE);
    const rank = number(row.HOLDER_RANK);
    const name = text(row.HOLDER_NAME);
    if (!day || !rank || rank < 1 || rank > 10 || !name) continue;
    const period = periods.get(day) ?? {
      date: day,
      published: floating ? date(row.NOTICE_DATE) : null,
      totalShares: floating ? null : number(row.TOTAL_SHARES_NUM),
      holders: [],
    };
    if (period.holders.some((holder) => holder.rank === rank && holder.name === name)) continue;
    period.holders.push({
      rank,
      name,
      shares: number(row.HOLD_NUM),
      percentage: number(floating ? row.FREE_HOLDNUM_RATIO : row.HOLD_NUM_RATIO),
      change: text(row.HOLD_NUM_CHANGE),
    });
    periods.set(day, period);
  }
  return [...periods.values()]
    .sort((left, right) => right.date.localeCompare(left.date))
    .map((period) => ({
      ...period,
      holders: period.holders.sort((left, right) => left.rank - right.rank),
    }));
}

export function hongKongEquityRows(rows: Row[], code: string) {
  const relevant = rows.filter((row) => row.SECUCODE === code + '.HK' && text(row.HOLDER_NAME));
  const reportDate =
    relevant
      .map((row) => date(row.REPORT_DATE))
      .filter(Boolean)
      .sort()
      .pop() ?? null;
  if (!reportDate) return { reportDate, rows: [] };
  const unique = new Map<string, ReturnType<typeof mapHongKongEquity>>();
  for (const raw of relevant) {
    if (date(raw.REPORT_DATE) !== reportDate) continue;
    const row = mapHongKongEquity(raw);
    if (!unique.has(row.id)) unique.set(row.id, row);
  }
  return { reportDate, rows: [...unique.values()] };
}

function mapHongKongEquity(raw: Row) {
  const name = text(raw.HOLDER_NAME);
  const shareClass = text(raw.SHARES_TYPE);
  const nature = text(raw.HOLD_IDENTITY);
  const category = text(raw.EQUITY_TYPE);
  const direct = raw.IS_ZJ === '1' ? '直接' : raw.IS_ZJ === '0' ? '间接' : null;
  const noticeDate = date(raw.NOTICE_DATE);
  const shares = number(raw.TOTAL_SHARES);
  const directShares = number(raw.DIRECT_SHARES);
  const percent = number(raw.TOTAL_SHARES_RATIO);
  return {
    id: JSON.stringify([
      name,
      shareClass,
      nature,
      category,
      direct,
      noticeDate,
      shares,
      directShares,
      percent,
    ]),
    name,
    shareClass,
    nature,
    category,
    direct,
    noticeDate,
    shares,
    directShares,
    percent,
  };
}

type OwnershipFiling = SecFiling & { category: 'beneficial' | 'insider' };

export function ownershipFilings(filings: SecFiling[]): OwnershipFiling[] {
  const items = filings
    .flatMap((filing): OwnershipFiling[] => {
      const form = filing.form.replace(/\s+/g, ' ').trim().toUpperCase();
      if (/^(?:SC |SCHEDULE )13[DG](?:\/A)?$/.test(form)) {
        return [{ ...filing, form, category: 'beneficial' }];
      }
      if (/^[345](?:\/A)?$/.test(form)) return [{ ...filing, form, category: 'insider' }];
      return [];
    })
    .sort(
      (left, right) =>
        right.date.localeCompare(left.date) ||
        (right.acceptedAt ?? '').localeCompare(left.acceptedAt ?? ''),
    );
  return [
    ...items.filter(({ category }) => category === 'beneficial').slice(0, 20),
    ...items.filter(({ category }) => category === 'insider').slice(0, 20),
  ];
}

@Injectable()
export class EquityOwnershipService {
  private readonly cache = new Map<
    string,
    { expires: number; value: ReturnType<EquityOwnershipService['load']> }
  >();
  constructor(private readonly stocks: StockService) {}

  get(symbol: string, reportDate?: string) {
    const { display, market } = this.stocks.normalizeSymbol(symbol);
    const period = market === '港股' ? reportDate : undefined;
    const key = period ? `${display}:${period}` : display;
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    if (this.cache.size >= 128) this.cache.delete(this.cache.keys().next().value);
    const entry = { expires: Date.now() + 600_000, value: this.load(display, market, period) };
    this.cache.set(key, entry);
    void entry.value.then((result) => {
      if (result.missing.length) entry.expires = Date.now() + 60_000;
    });
    return entry.value;
  }

  private async fetch(reportName: string, filter: string, sortColumns: string, pageSize: number) {
    const isF10 = reportName.startsWith('RPT_F10');
    const host = isF10 ? 'datacenter.eastmoney.com/securities' : 'datacenter-web.eastmoney.com';
    const { data } = await axios.get(`https://${host}/api/data/v1/get`, {
      params: {
        reportName,
        filter,
        columns: 'ALL',
        sortColumns,
        sortTypes: -1,
        pageSize,
        pageNumber: 1,
        source: 'WEB',
        client: 'WEB',
      },
      headers: { Referer: 'https://data.eastmoney.com/' },
      timeout: 7000,
    });
    if (!Array.isArray(data?.result?.data)) {
      if (data?.success && data?.result?.count === 0) return [];
      throw new Error('Ownership report unavailable');
    }
    return data.result.data as Row[];
  }

  private async hongKong(code: string, reportDate?: string) {
    const secCode = code + '.HK';
    const request = async () => {
      const { data } = await axios.get(
        'https://datacenter.eastmoney.com/securities/api/data/v1/get',
        {
          params: {
            reportName: 'RPT_HKF10_EQUITYCHG_HOLDER',
            columns:
              'SECUCODE,NOTICE_DATE,REPORT_DATE,HOLDER_NAME,TOTAL_SHARES,TOTAL_SHARES_RATIO,DIRECT_SHARES,SHARES_TYPE,EQUITY_TYPE,HOLD_IDENTITY,IS_ZJ',
            filter: reportDate
              ? `(SECUCODE="${secCode}")(REPORT_DATE='${reportDate}')`
              : `(SECUCODE="${secCode}")(@REPORT_DATE=max(SECUCODE="${secCode}"))`,
            pageNumber: 1,
            pageSize: 100,
            sortColumns: 'EQUITY_TYPE,TOTAL_SHARES',
            sortTypes: '-1,-1',
            source: 'F10',
            client: 'PC',
          },
          headers: { Referer: 'https://emweb.securities.eastmoney.com/' },
          timeout: 6000,
        },
      );
      const rows = data?.result?.data;
      if (!Array.isArray(rows)) {
        if (data?.success && data?.result?.count === 0) return { reportDate: null, rows: [] };
        throw new Error('Hong Kong ownership report unavailable');
      }
      return hongKongEquityRows(
        reportDate ? rows.filter((row) => date(row.REPORT_DATE) === reportDate) : rows,
        code,
      );
    };
    return request().catch(request);
  }

  private async hongKongReportDates(code: string) {
    const { data } = await axios.get(
      'https://datacenter.eastmoney.com/securities/api/data/v1/get',
      {
        params: {
          reportName: 'RPT_HKF10_EQUITYCHG_HOLDER',
          columns: 'SECUCODE,REPORT_DATE',
          filter: `(SECUCODE="${code}.HK")`,
          distinct: 'REPORT_DATE',
          pageNumber: 1,
          pageSize: 24,
          sortColumns: 'REPORT_DATE',
          sortTypes: '-1',
          source: 'F10',
          client: 'PC',
        },
        headers: { Referer: 'https://emweb.securities.eastmoney.com/' },
        timeout: 6000,
      },
    );
    const rows = data?.result?.data;
    if (!Array.isArray(rows)) return [];
    return [...new Set<string>(rows.map((row) => date(row.REPORT_DATE)).filter(Boolean))]
      .sort()
      .reverse();
  }

  private async load(symbol: string, market: string, reportDate?: string) {
    const match = /^(SH|SZ|BJ)(\d{6})$/.exec(symbol);
    const empty = { holders: [], floating: [], snapshots: [], events: [], missing: [] };
    const hkMatch = /^HK(\d{4,5})$/.exec(symbol);
    if (market === '港股' && hkMatch) {
      const code = hkMatch[1].padStart(5, '0');
      const sourceUrl = `https://emweb.securities.eastmoney.com/PC_HKF10/pages/home/index.html?code=${code}#/MajorShareholder`;
      const base = {
        ...empty,
        supported: false,
        pledgeSupported: false,
        searchUrl: `https://di.hkex.com.hk/di/NSSrchCorpQW.aspx?in=1&lang=EN&sc=${code}&src=MAIN`,
      };
      try {
        const [report, dates] = await Promise.all([
          this.hongKong(code, reportDate),
          reportDate ? Promise.resolve([]) : this.hongKongReportDates(code).catch(() => []),
        ]);
        const availableDates = [...new Set([report.reportDate, ...dates].filter(Boolean))]
          .sort()
          .reverse();
        return { ...base, hk: { ...report, availableDates, sourceUrl, status: 'ready' as const } };
      } catch {
        return {
          ...base,
          missing: ['港股权益快照'],
          hk: {
            reportDate: null,
            availableDates: [],
            rows: [],
            sourceUrl,
            status: 'unavailable' as const,
          },
        };
      }
    }
    if (market === '美股') {
      const base = {
        ...empty,
        supported: false,
        pledgeSupported: false,
        searchUrl: 'https://www.sec.gov/edgar/search/',
      };
      try {
        const { cik, filings } = await secRecentFilings(symbol);
        return {
          ...base,
          searchUrl: `https://www.sec.gov/edgar/browse/?CIK=${cik}&owner=include`,
          sec: { status: 'ready' as const, filings: ownershipFilings(filings) },
        };
      } catch {
        return {
          ...base,
          missing: ['SEC EDGAR'],
          sec: { status: 'unavailable' as const, filings: [] },
        };
      }
    }
    if (market !== 'A股' || !match) {
      const searchUrl = market === '港股' ? 'https://www.hkexnews.hk/' : null;
      return { ...empty, searchUrl, supported: false, pledgeSupported: false };
    }
    const [, exchange, code] = match;
    const secFilter = `(SECUCODE="${code}.${exchange}")`;
    const codeFilter = `(SECURITY_CODE="${code}")`;
    const pledgeSupported = exchange !== 'BJ';
    const query = (name: string, filter: string, order: string, count: number) => {
      const request = () => this.fetch(name, filter, order, count);
      return request().catch(request);
    };
    const [holders, floating, snapshots, events] = await Promise.allSettled([
      query('RPT_F10_EH_HOLDERS', secFilter, 'END_DATE', 60),
      query('RPT_F10_EH_FREEHOLDERS', secFilter, 'END_DATE', 60),
      pledgeSupported ? query('RPT_CSDC_LIST', codeFilter, 'TRADE_DATE', 8) : Promise.resolve([]),
      pledgeSupported
        ? query('RPTA_APP_ACCUMDETAILS', codeFilter, 'NOTICE_DATE', 12)
        : Promise.resolve([]),
    ]);
    const read = (result: PromiseSettledResult<Row[]>) =>
      result.status === 'fulfilled' ? result.value : [];
    const missing = [holders, floating, snapshots, events].flatMap((result, index) =>
      result.status === 'rejected'
        ? [['十大股东', '十大流通股东', '质押统计', '质押明细'][index]]
        : [],
    );
    return {
      supported: true,
      pledgeSupported,
      missing,
      searchUrl: `https://data.eastmoney.com/gpzy/detail/${code}.html`,
      holders: holderPeriods(read(holders), false).slice(0, 4),
      floating: holderPeriods(read(floating), true).slice(0, 4),
      snapshots: read(snapshots).flatMap((row) => {
        const day = date(row.TRADE_DATE);
        if (!day) return [];
        const balance = number(row.REPURCHASE_BALANCE);
        return [
          {
            date: day,
            percentage: number(row.PLEDGE_RATIO),
            balanceShares: balance == null ? null : Math.round(balance * 10_000),
            contracts: number(row.PLEDGE_DEAL_NUM),
          },
        ];
      }),
      events: read(events).flatMap((row) => {
        const id = text(row.MXID);
        const holder = text(row.HOLDER_NAME);
        if (!id || !holder) return [];
        return [
          {
            id,
            holder,
            controlling: row.IS_CONTROL_SHAREHOLDER === '1',
            announced: date(row.NOTICE_DATE),
            start: date(row.PF_START_DATE),
            released: date(row.ACTUAL_UNFREEZE_DATE),
            status: text(row.UNFREEZE_STATE),
            shares: number(row.PF_NUM),
            holderPercentage: number(row.PF_HOLD_RATIO),
            totalPercentage: number(row.PF_TSR),
          },
        ];
      }),
    };
  }
}
