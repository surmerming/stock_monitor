import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { secRecentFilings } from '../common/sec-edgar';
import { StockService } from '../stock/stock.service';
import { TradeService } from '../trade/trade.service';
import { WatchlistService } from '../watchlist/watchlist.service';
import { daysBefore, marketDate } from './market-close.service';

export interface Disclosure {
  id: string;
  date: string;
  title: string;
  url: string;
  source: '巨潮资讯' | 'SEC EDGAR';
  category: string;
}

export type DisclosureStatus = 'ready' | 'unavailable' | 'manual' | 'unsupported';
export interface DisclosureResult {
  items: Disclosure[];
  status: DisclosureStatus;
  searchUrl?: string;
}

const LOOKBACK_DAYS = 14;
const OVERVIEW_LIMIT = 12;
const SEC_FORMS = new Set(['8-K', '10-K', '10-Q', '20-F', '6-K', '40-F', 'SC 13D', 'SCHEDULE 13D']);

const categories: [string, RegExp][] = [
  ['业绩与财报', /业绩(?:预告|快报|修正)|(?:年度|半年度|季度)报告/],
  ['回购', /回购/],
  ['融资与发行', /配股|配售|定向增发|向特定对象发行|公开发行/],
  ['股东与质押', /增持|减持|权益变动|质押/],
  ['监管与诉讼', /立案|行政处罚|诉讼|仲裁|退市|风险警示/],
  ['重大经营事项', /重大合同|重大资产|重大交易/],
];

export function disclosureCategory(title: string) {
  return categories.find(([, pattern]) => pattern.test(title))?.[0];
}

interface Timed<T> {
  expires: number;
  value: Promise<T>;
}

@Injectable()
export class DisclosuresService {
  private orgs?: Timed<Map<string, string>>;
  private readonly cache = new Map<string, Timed<DisclosureResult>>();
  private readonly cnHeaders = {
    Referer: 'https://www.cninfo.com.cn/new/disclosure',
    Origin: 'https://www.cninfo.com.cn',
  };

  constructor(
    private readonly stocks: StockService,
    private readonly trades: TradeService,
    private readonly watchlist: WatchlistService,
  ) {}

  async forUser(userId: number) {
    const [holdings, watchlist] = await Promise.all([
      this.trades.getHoldings(userId),
      this.watchlist.findAll(userId),
    ]);
    const securities = new Map<string, { name: string; held: boolean }>();
    for (const holding of holdings) {
      const { display } = this.stocks.normalizeSymbol(holding.symbol);
      securities.set(display, { name: holding.stockName || display, held: true });
    }
    for (const item of watchlist) {
      const { display } = this.stocks.normalizeSymbol(item.symbol);
      if (!securities.has(display))
        securities.set(display, { name: item.name || display, held: false });
    }
    const entries = [...securities]
      .sort(([left], [right]) => {
        const automatic = (symbol: string) =>
          ['A股', '美股'].includes(this.stocks.normalizeSymbol(symbol).market);
        return Number(automatic(right)) - Number(automatic(left));
      })
      .slice(0, OVERVIEW_LIMIT);
    const results = [];
    for (let offset = 0; offset < entries.length; offset += 4) {
      results.push(
        ...(await Promise.all(
          entries.slice(offset, offset + 4).map(async ([symbol, info]) => ({
            symbol,
            ...info,
            ...(await this.forStock(symbol)),
          })),
        )),
      );
    }
    const items = results
      .flatMap(({ symbol, name, held, items }) =>
        items.map((item) => ({ ...item, symbol, name, held })),
      )
      .sort(
        (left, right) =>
          Number(right.held) - Number(left.held) || right.date.localeCompare(left.date),
      );
    const unique = new Map<string, (typeof items)[number]>();
    for (const item of items) if (!unique.has(item.id)) unique.set(item.id, item);
    return {
      items: [...unique.values()].slice(0, 5),
      checked: results.filter((entry) => entry.status === 'ready').length,
      unavailable: results
        .filter((entry) => entry.status === 'unavailable')
        .map((entry) => entry.symbol),
      manual: [...securities.keys()].filter(
        (symbol) => this.stocks.normalizeSymbol(symbol).market === '港股',
      ),
      total: securities.size,
      limit: OVERVIEW_LIMIT,
    };
  }

  forStock(rawSymbol: string): Promise<DisclosureResult> {
    const { market, display } = this.stocks.normalizeSymbol(rawSymbol);
    if (market === '港股')
      return Promise.resolve({
        items: [],
        status: 'manual',
        searchUrl: 'https://www.hkexnews.hk/',
      });
    if (market !== 'A股' && market !== '美股')
      return Promise.resolve({ items: [], status: 'unsupported' });
    const cached = this.cache.get(display);
    if (cached && cached.expires > Date.now()) return cached.value;
    if (this.cache.size >= 256) this.cache.delete(this.cache.keys().next().value);
    const entry: Timed<DisclosureResult> = {
      expires: Date.now() + 10 * 60_000,
      value: (market === 'A股' ? this.cninfo(display) : this.edgar(display))
        .then(
          (items): DisclosureResult => ({
            items: [...new Map(items.map((item) => [item.id, item])).values()].sort((left, right) =>
              right.date.localeCompare(left.date),
            ),
            status: 'ready',
          }),
        )
        .catch((): DisclosureResult => {
          entry.expires = Date.now() + 60_000;
          return { items: [], status: 'unavailable' };
        }),
    };
    this.cache.set(display, entry);
    return entry.value;
  }

  private async cninfo(symbol: string): Promise<Disclosure[]> {
    const code = symbol.replace(/^(SH|SZ|BJ)/, '');
    if (!/^\d{6}$/.test(code)) throw new Error('Invalid CNINFO ticker');
    if (!this.orgs || this.orgs.expires <= Date.now()) {
      this.orgs = {
        expires: Date.now() + 86400_000,
        value: axios
          .get('https://www.cninfo.com.cn/new/data/szse_stock.json', {
            headers: this.cnHeaders,
            timeout: 6000,
          })
          .then(
            ({ data }) =>
              new Map<string, string>(
                data.stockList.map((row: { code: string; orgId: string }) => [row.code, row.orgId]),
              ),
          )
          .catch((error) => {
            this.orgs = undefined;
            throw error;
          }),
      };
    }
    const org = (await this.orgs.value).get(code);
    if (!org) throw new Error('CNINFO organization ID not found');
    const today = marketDate(new Date());
    const { data } = await axios.post(
      'https://www.cninfo.com.cn/new/hisAnnouncement/query',
      new URLSearchParams({
        stock: `${code},${org}`,
        tabName: 'fulltext',
        pageSize: '30',
        pageNum: '1',
        seDate: `${daysBefore(today, LOOKBACK_DAYS - 1)}~${today}`,
        isHLtitle: 'false',
      }),
      { headers: this.cnHeaders, timeout: 6000 },
    );
    if (!Array.isArray(data?.announcements) && data?.totalAnnouncement !== 0) {
      throw new Error('Invalid CNINFO response');
    }
    const items: Disclosure[] = [];
    for (const row of data.announcements ?? []) {
      if (
        String(row.secCode) !== code ||
        !/^\d+$/.test(String(row.announcementId)) ||
        !Number.isFinite(row.announcementTime)
      )
        continue;
      const title = String(row.announcementTitle ?? '')
        .replace(/<[^>]*>/g, '')
        .trim();
      const category = disclosureCategory(title);
      const date = marketDate(new Date(row.announcementTime));
      if (!category || date > today || date < daysBefore(today, LOOKBACK_DAYS - 1)) continue;
      items.push({
        id: `cninfo:${row.announcementId}`,
        date,
        title,
        source: '巨潮资讯',
        category,
        url: `https://www.cninfo.com.cn/new/disclosure/detail?annoId=${row.announcementId}`,
      });
    }
    return items;
  }

  private async edgar(symbol: string): Promise<Disclosure[]> {
    const { filings } = await secRecentFilings(symbol);
    const today = marketDate(new Date(), 'America/New_York');
    const since = daysBefore(today, LOOKBACK_DAYS - 1);
    return filings
      .filter(
        ({ form, date }) =>
          SEC_FORMS.has(form.replace(/\/A$/, '')) && date >= since && date <= today,
      )
      .map((filing) => ({
        id: `sec:${filing.accession}`,
        date: filing.date,
        title: filing.description ? `${filing.form} · ${filing.description}` : filing.form,
        source: 'SEC EDGAR',
        category: filing.form,
        url: filing.url,
      }));
  }
}
