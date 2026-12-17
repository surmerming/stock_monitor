import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { marketDate } from './market-close.service';

export interface VolumeSession {
  date: string;
  points: { minute: number; cumulative: number }[];
}

const opening = 570;
const lunch = 720;
const afternoon = 780;
const close = 960;

export function parseHkVolumeSessions(input: unknown): VolumeSession[] {
  if (!Array.isArray(input)) return [];
  return input.flatMap((row) => {
    if (typeof row?.date !== 'string' || !/^\d{8}$/.test(row.date) || !Array.isArray(row.data))
      return [];
    const date = row.date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    const points: VolumeSession['points'] = [];
    for (const line of row.data) {
      if (typeof line !== 'string') return [];
      const [time, , size] = line.trim().split(/\s+/);
      if (!/^\d{4}$/.test(time) || !/^\d+(?:\.\d+)?$/.test(size)) return [];
      const hour = Number(time.slice(0, 2));
      const minutes = Number(time.slice(2));
      if (hour > 23 || minutes > 59) return [];
      const minute = hour * 60 + minutes;
      const cumulative = Number(size);
      if (!Number.isFinite(cumulative)) return [];
      if (minute < opening || (minute > lunch && minute < afternoon) || minute > close) continue;
      const previous = points[points.length - 1];
      if (previous && (minute <= previous.minute || cumulative < previous.cumulative)) return [];
      points.push({ minute, cumulative });
    }
    return points[0]?.minute <= opening + 1 ? [{ date, points }] : [];
  });
}

export function compareHkIntradayVolume(sessions: VolumeSession[], now: Date) {
  const zone = 'Asia/Hong_Kong';
  const date = marketDate(now, zone);
  const [hour, minute] = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .format(now)
    .split(':')
    .map(Number);
  const clock = hour * 60 + minute;
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay();
  if (weekday === 0 || weekday === 6 || clock <= opening || clock >= close) {
    return { status: 'outside-session' as const, historicalSessions: 0, ratio: null, asOf: null };
  }

  const endMinute = clock >= lunch && clock <= afternoon ? lunch : clock - 1;
  const current = sessions.find((session) => session.date === date);
  const progress = current?.points.filter((point) => point.minute <= endMinute).pop();
  if (!progress || endMinute - progress.minute > 5) {
    return { status: 'no-current' as const, historicalSessions: 0, ratio: null, asOf: null };
  }

  const prior = sessions
    .filter((session) => session.date < date)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);
  const baseline = prior
    .map((session) => {
      const point = session.points.find(({ minute }) => minute === progress.minute);
      return point?.cumulative ?? null;
    })
    .filter((value): value is number => value != null);
  const asOf = `${String(Math.floor(progress.minute / 60)).padStart(2, '0')}:${String(progress.minute % 60).padStart(2, '0')}`;
  const average = baseline.reduce((sum, value) => sum + value, 0) / 5;
  const historicalSessions = baseline.length;
  if (historicalSessions !== 5 || average <= 0) {
    return { status: 'insufficient-history' as const, historicalSessions, ratio: null, asOf };
  }
  return {
    status: 'ready' as const,
    historicalSessions,
    ratio: progress.cumulative / average,
    asOf,
  };
}

@Injectable()
export class IntradayVolumeService {
  private readonly directory = resolve(__dirname, '../../../outputs/intraday-volume');
  private readonly requests = new Map<
    string,
    {
      expires: number;
      value: ReturnType<IntradayVolumeService['load']>;
    }
  >();

  get(symbol: string, market: string, now = new Date()) {
    const code = /^HK(\d{4,5})$/i.exec(symbol)?.[1]?.padStart(5, '0');
    if (market !== '港股' || !code) {
      return Promise.resolve({
        status: 'unsupported' as const,
        historicalSessions: 0,
        ratio: null,
        asOf: null,
      });
    }
    const cached = this.requests.get(code);
    if (cached && cached.expires > Date.now()) return cached.value;
    if (this.requests.size >= 128) this.requests.delete(this.requests.keys().next().value);
    const value = this.load(code, now);
    this.requests.set(code, { expires: Date.now() + 60_000, value });
    return value;
  }

  private async load(code: string, now: Date) {
    const symbol = 'hk' + code;
    const key = createHash('sha256').update(symbol).digest('hex').slice(0, 20);
    const path = resolve(this.directory, key + '.json');
    const saved: VolumeSession[] = await readFile(path, 'utf8')
      .then((raw) => JSON.parse(raw) as VolumeSession[])
      .catch((): VolumeSession[] => []);
    let latest: VolumeSession[] = [];
    try {
      const { data } = await axios.get('https://web.ifzq.gtimg.cn/appstock/app/day/query', {
        params: { code: symbol },
        timeout: 4500,
      });
      latest = parseHkVolumeSessions(data?.data?.[symbol]?.data);
    } catch {
      // Keep previously collected sessions during an upstream outage.
    }
    const history = new Map<string, VolumeSession>(saved.map((session) => [session.date, session]));
    for (const session of latest) {
      const prior = history.get(session.date);
      if (!prior || session.points.length >= prior.points.length)
        history.set(session.date, session);
    }
    const sessions = [...history.values()]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 12);
    if (latest.length) {
      const temporary = path + '.' + randomUUID();
      await mkdir(this.directory, { recursive: true })
        .then(() => writeFile(temporary, JSON.stringify(sessions)))
        .then(() => rename(temporary, path))
        .catch(() => undefined);
    }
    return compareHkIntradayVolume(sessions, now);
  }
}
