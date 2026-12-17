import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MarketCloseService, marketDate } from './market-close.service';

describe('MarketCloseService', () => {
  let directory: string;
  let service: MarketCloseService;
  const originalDirectory = process.env.MARKET_CLOSE_DIR;
  const scope = {
    turnover: 0,
    volume: 0,
    advancers: 0,
    decliners: 0,
    unchanged: 0,
    noTrade: 0,
    unclassified: 0,
  };

  async function writeSnapshot(date: string, turnover: number) {
    const snapshot = {
      date,
      collectedAt: date + 'T12:00:00Z',
      source: 'tdx',
      scopes: {
        sh: { ...scope, turnover },
        sz: scope,
        bj: scope,
        etf: { ...scope, turnover: 999 },
      },
      limits: { up: null, down: null },
    };
    await writeFile(join(directory, date + '.json'), JSON.stringify(snapshot));
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'market-close-test-'));
    process.env.MARKET_CLOSE_DIR = directory;
    service = new MarketCloseService();
  });

  afterEach(async () => {
    if (originalDirectory === undefined) delete process.env.MARKET_CLOSE_DIR;
    else process.env.MARKET_CLOSE_DIR = originalDirectory;
    await rm(directory, { recursive: true, force: true });
  });

  it('shows unavailable sessions without substituting a later session', async () => {
    await writeSnapshot('2026-12-03', 120);
    expect(await service.get('2026-12-02')).toMatchObject({ status: 'pending', snapshot: null });
    expect(await service.get('2026-12-04')).toMatchObject({
      status: 'pending',
      snapshot: { date: '2026-12-03' },
    });
  });

  it('compares stock turnover to available prior sessions and excludes ETF turnover', async () => {
    await writeSnapshot('2026-12-03', 120);
    await writeSnapshot('2026-12-02', 100);
    const result = await service.get('2026-12-03');
    expect(result.status).toBe('ready');
    expect(result.comparison.previousPercent).toBeCloseTo(20);
    expect(result.comparison.average20Percent).toBeNull();
    expect(result.comparison.previousDate).toBe('2026-12-02');
  });

  it('reports market-local rather than host-local dates', () => {
    const now = new Date('2026-12-03T01:00:00Z');
    expect(marketDate(now)).toBe('2026-12-03');
    expect(marketDate(now, 'America/New_York')).toBe('2026-12-02');
  });
});
