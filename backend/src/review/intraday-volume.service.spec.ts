import {
  compareHkIntradayVolume,
  parseHkVolumeSessions,
  type VolumeSession,
} from './intraday-volume.service';

const session = (date: string, cumulative: number, minute = 629): VolumeSession => ({
  date,
  points: [
    { minute: 570, cumulative: 0 },
    { minute, cumulative },
  ],
});

describe('same-progress volume ratio', () => {
  const history = ['2026-11-27', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'].map(
    (day) => session(day, 200),
  );
  const now = new Date('2026-12-04T02:30:00Z');

  it('uses the same completed minute and exactly five prior sessions', () => {
    const today = session('2026-12-04', 400);
    today.points.push({ minute: 630, cumulative: 900 });
    expect(compareHkIntradayVolume([today, ...history], now)).toMatchObject({
      ratio: 2,
      asOf: '10:29',
      historicalSessions: 5,
    });
    expect(compareHkIntradayVolume([today, ...history.slice(1)], now)).toMatchObject({
      ratio: null,
      historicalSessions: 4,
      status: 'insufficient-history',
    });
    expect(
      compareHkIntradayVolume([today, ...history], new Date('2026-12-04T08:00:00Z')).status,
    ).toBe('outside-session');
  });

  it('rejects volume resets and skips the midday break', () => {
    const records = [
      { date: '20261204', data: ['0930 10 10', '1200 10 100', '1230 10 100', '1300 10 120'] },
      { date: '20261203', data: ['0930 10 10', '0931 10 5'] },
    ];
    expect(parseHkVolumeSessions(records)).toEqual([
      {
        date: '2026-12-04',
        points: [
          { minute: 570, cumulative: 10 },
          { minute: 720, cumulative: 100 },
          { minute: 780, cumulative: 120 },
        ],
      },
    ]);
  });
});
