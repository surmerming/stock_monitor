import { execFile } from 'node:child_process';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import axios from 'axios';

interface MarketStats {
  turnover: number;
  volume: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  noTrade: number;
  unclassified: number;
}
type Scopes = Record<'sh' | 'sz' | 'bj' | 'etf', MarketStats>;

export interface MarketClose {
  date: string;
  collectedAt: string;
  source: 'tdx';
  scopes: Scopes;
  limits: { up: number | null; down: number | null };
}

const run = promisify(execFile);
const root = resolve(__dirname, '../../..');

export function marketDate(now: Date, timeZone = 'Asia/Shanghai') {
  return new Intl.DateTimeFormat('sv-SE', { timeZone }).format(now);
}

export function daysBefore(day: string, days: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function equityTurnover(snapshot: MarketClose) {
  const { sh, sz, bj } = snapshot.scopes;
  return sh.turnover + sz.turnover + bj.turnover;
}

@Injectable()
export class MarketCloseService implements OnModuleInit {
  private readonly logger = new Logger(MarketCloseService.name);
  private readonly directory = resolve(
    process.env.MARKET_CLOSE_DIR || resolve(root, 'outputs/market-close'),
  );
  private readonly inFlight = new Map<string, Promise<boolean | undefined>>();
  private readonly failedDates = new Set<string>();
  private backfilling = false;

  onModuleInit() {
    void this.catchUp();
    const local = new Intl.DateTimeFormat('en', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(new Date());
    const today = marketDate(new Date());
    const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
    if (+local >= 16 && weekday > 0 && weekday < 6) void this.collect(today);
  }

  @Cron('0 */30 16-23 * * 1-5', { timeZone: 'Asia/Shanghai' })
  async collectToday() {
    await this.collect(marketDate(new Date()));
  }

  // Historical startup and deployments missed during the evening schedule.
  @Cron('0 15 8 * * *', { timeZone: 'Asia/Shanghai' })
  async catchUp() {
    if (this.backfilling) return;
    this.backfilling = true;
    try {
      const today = marketDate(new Date());
      const cutoff = daysBefore(today, 40);
      for (const failedDate of this.failedDates) {
        if (failedDate < cutoff) this.failedDates.delete(failedDate);
      }
      let completed = 0;
      let failures = 0;
      for (let offset = 1; offset <= 40 && completed < 21 && failures < 3; offset++) {
        const day = daysBefore(today, offset);
        const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
        if (weekday === 0 || weekday === 6) continue;
        const available = await this.collect(day);
        if (available) {
          completed++;
          failures = 0;
        } else if (available === false) {
          failures++;
        }
      }
    } finally {
      this.backfilling = false;
    }
  }

  collect(date: string): Promise<boolean | undefined> {
    const existing = this.inFlight.get(date);
    if (existing) return existing;
    const task = this.capture(date)
      .then((result) => {
        this.failedDates.delete(date);
        return result;
      })
      .catch((error: Error) => {
        this.failedDates.add(date);
        this.logger.warn(`${date} close snapshot: ${error.message}`);
        return false;
      })
      .finally(() => this.inFlight.delete(date));
    this.inFlight.set(date, task);
    return task;
  }

  private async read(date: string): Promise<MarketClose | null> {
    try {
      return JSON.parse(await readFile(resolve(this.directory, `${date}.json`), 'utf8'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return null;
    }
  }

  private async poolCount(date: string, endpoint: string, sort: string) {
    try {
      const response = await axios.get(`https://push2ex.eastmoney.com/${endpoint}`, {
        timeout: 5000,
        headers: { Referer: 'https://quote.eastmoney.com/' },
        params: {
          ut: '7eea3edcaed734bea9cbfc24409ed989',
          dpt: 'wz.ztzt',
          Pageindex: 0,
          pagesize: 10000,
          sort,
          date: date.replace(/-/g, ''),
        },
      });
      const data = response.data?.data;
      const requestedDay = date.replace(/-/g, '');
      if (String(data?.qdate).replace(/-/g, '') !== requestedDay || !Array.isArray(data?.pool))
        return null;
      if (
        data.pool.some(
          (row: { c?: unknown }) => typeof row?.c !== 'string' || !/^\d{6}$/.test(row.c),
        )
      )
        return null;
      const symbols = new Set(data.pool.map((row: { c: string }) => row.c));
      return Number(data.tc) === symbols.size ? symbols.size : null;
    } catch {
      return null;
    }
  }

  private async capture(date: string): Promise<boolean | undefined> {
    const existing = await this.read(date);
    if (
      existing &&
      (date !== marketDate(new Date()) ||
        (existing.limits.up != null && existing.limits.down != null))
    )
      return true;
    let scopes = existing?.scopes;
    if (!scopes) {
      const { stdout } = await run(
        'python3',
        [resolve(root, 'scripts/collect-market-close.py'), date],
        {
          timeout: 35_000,
        },
      );
      scopes = JSON.parse(stdout) as Scopes | undefined;
      if (!scopes) return; // 404 can mean either session closure or a package not released yet.
    }
    const captureLimits = date >= daysBefore(marketDate(new Date()), 7);
    const up =
      existing?.limits.up ??
      (captureLimits ? await this.poolCount(date, 'getTopicZTPool', 'fbt:asc') : null);
    const down =
      existing?.limits.down ??
      (captureLimits ? await this.poolCount(date, 'getTopicDTPool', 'fund:asc') : null);
    if (existing && up === existing.limits.up && down === existing.limits.down) return true;
    const snapshot: MarketClose = {
      date,
      collectedAt: new Date().toISOString(),
      source: 'tdx',
      scopes,
      limits: { up, down },
    };
    await mkdir(this.directory, { recursive: true });
    const destination = resolve(this.directory, `${date}.json`);
    const temporary = `${destination}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(snapshot), { flag: 'wx' });
    await rename(temporary, destination);
    return true;
  }

  async get(date: string) {
    const files = await readdir(this.directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const dates = files
      .filter((file) => /^\d{4}-\d{2}-\d{2}\.json$/.test(file))
      .map((file) => file.slice(0, 10))
      .filter((day) => day <= date)
      .sort()
      .reverse();
    const [snapshot, ...previous] = await Promise.all(
      dates.slice(0, 21).map((day) => this.read(day)),
    );
    const history = previous.filter((item): item is MarketClose => item !== null);
    const turnover = snapshot ? equityTurnover(snapshot) : 0;
    const prior = history[0] ? equityTurnover(history[0]) : 0;
    const average =
      history.length === 20 ? history.reduce((sum, item) => sum + equityTurnover(item), 0) / 20 : 0;
    return {
      requestedDate: date,
      status:
        snapshot?.date === date
          ? ('ready' as const)
          : this.failedDates.has(date)
            ? ('unavailable' as const)
            : ('pending' as const),
      snapshot: snapshot ?? null,
      comparison: {
        previousDate: history[0]?.date ?? null,
        previousPercent: prior ? (turnover / prior - 1) * 100 : null,
        average20Percent: average ? (turnover / average - 1) * 100 : null,
        historyCount: history.length,
      },
    };
  }
}
