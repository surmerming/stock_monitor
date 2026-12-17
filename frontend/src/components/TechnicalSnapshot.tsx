import { useEffect, useState } from 'react';
import type { ChartQuote, MaStatus, TechnicalSignals } from '../types';
import { apiFetch } from '../utils/apiFetch';

export interface TechnicalSnapshot {
  date: string | null;
  market?: string;
  maStatus: MaStatus;
  macd: TechnicalSignals['macd'];
  volMa5Ratio: number | null;
}

export interface TradeTechnicalSnapshot extends TechnicalSnapshot {
  tradeDate: string;
  adjustment: 'raw' | 'qfq' | null;
  bars: ChartQuote[];
}

function display(value: number | null, suffix = '') {
  return value == null ? '—' : value.toFixed(2) + suffix;
}

export function TechnicalValues({ snapshot }: { snapshot: TechnicalSnapshot }) {
  const { date, maStatus, macd, volMa5Ratio } = snapshot;
  if (!date) return <p className="rv-sub">暂无可用收盘日线</p>;
  return (
    <div className="rv-detail__tech-grid">
      <div className="rv-detail__tech-card">
        <div className="rv-detail__tech-name">日线 · {date}</div>
        <div className="rv-detail__tech-detail">
          MA5 {display(maStatus.ma5)} · MA10 {display(maStatus.ma10)} · MA20{' '}
          {display(maStatus.ma20)} · MA60 {display(maStatus.ma60)}
        </div>
        <div className="rv-detail__tech-detail">
          收盘价距 MA20 {display(maStatus.distanceToMa20, '%')}
        </div>
      </div>
      <div className="rv-detail__tech-card">
        <div className="rv-detail__tech-name">
          MACD（12, 26, 9） · {macd.dif == null ? '—' : macd.signal}
        </div>
        <div className="rv-detail__tech-detail">
          DIF {display(macd.dif)} · DEA {display(macd.dea)} · 柱值 {display(macd.hist)}
        </div>
      </div>
      <div className="rv-detail__tech-card">
        <div className="rv-detail__tech-name">收盘较前 5 日均量</div>
        <div className="rv-detail__tech-detail">{display(volMa5Ratio, ' 倍')}</div>
      </div>
    </div>
  );
}

type IntradayVolume = {
  status: 'ready' | 'outside-session' | 'no-current' | 'insufficient-history' | 'unsupported';
  ratio: number | null;
  historicalSessions: number;
  asOf: string | null;
};

export function IntradayVolumeCard({ symbol, market }: { symbol: string; market?: string }) {
  const [result, setResult] = useState<IntradayVolume | null>(null);
  useEffect(() => {
    if (market !== '港股') return;
    const controller = new AbortController();
    const refresh = () => {
      apiFetch('/api/review/intraday-volume/' + encodeURIComponent(symbol), {
        signal: controller.signal,
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!controller.signal.aborted) setResult(data);
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult(null);
        });
    };
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [symbol, market]);

  if (market !== '港股') return null;
  const notes = {
    ready: '前 5 个交易日同一时刻累计量均值',
    'outside-session': '常规交易时段显示',
    'no-current': '当日分时暂未获取',
    'insufficient-history': `历史分时不足（${result?.historicalSessions ?? 0}/5 个交易日）`,
    unsupported: '暂无可用分钟历史',
  };
  return (
    <div className="rv-detail__tech-card">
      <div className="rv-detail__tech-name">盘中同进度量比</div>
      <div className="rv-detail__tech-detail">
        {result?.ratio != null && <strong>{display(result.ratio, ' 倍')} · </strong>}
        {result?.asOf && `${result.asOf} · `}
        <span>{result ? notes[result.status] : '分时数据暂未获取'}</span>
      </div>
    </div>
  );
}

export function StockTechnicalSnapshot({ symbol }: { symbol: string }) {
  const [snapshot, setSnapshot] = useState<TechnicalSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/review/stock-technicals/' + encodeURIComponent(symbol))
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled) setSnapshot(data);
      })
      .catch(() => {
        if (!cancelled) setSnapshot(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol]);

  return (
    <section className="stock-detail__chart-section">
      {loading ? (
        <p className="rv-sub">加载收盘技术指标…</p>
      ) : snapshot ? (
        <>
          <TechnicalValues snapshot={snapshot} />
          <IntradayVolumeCard symbol={symbol} market={snapshot.market} />
        </>
      ) : (
        <p className="rv-sub">收盘技术指标暂不可用</p>
      )}
    </section>
  );
}
