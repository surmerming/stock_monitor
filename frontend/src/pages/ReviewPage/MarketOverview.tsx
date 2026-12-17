import type { SectorRotationItem } from '../../types';
import { formatVolume, formatTurnover } from '../../utils/format';

interface Scope {
  turnover: number;
  volume: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  noTrade: number;
  unclassified: number;
}

export interface MarketOverviewData {
  markets: {
    name: string;
    state: string;
    indices: {
      symbol: string;
      name: string;
      price: number | null;
      changePercent: number | null;
      date: string | null;
      time: string | null;
    }[];
  }[];
  snapshot: {
    requestedDate: string;
    status: 'ready' | 'pending' | 'unavailable';
    snapshot: {
      date: string;
      collectedAt: string;
      scopes: Record<'sh' | 'sz' | 'bj' | 'etf', Scope>;
      limits: { up: number | null; down: number | null };
    } | null;
    comparison: {
      previousDate: string | null;
      previousPercent: number | null;
      average20Percent: number | null;
      historyCount: number;
    };
  };
  sectorRanking: { gainers: SectorRotationItem[]; losers: SectorRotationItem[] };
  moneyFlow: {
    time: string;
    mainNetFlow: number;
    smallNetFlow: number;
    mediumNetFlow: number;
    largeNetFlow: number;
    superNetFlow: number;
  } | null;
  hsgtFlow: {
    north: { dealAmt: number; netDealAmt: number | null; date: string } | null;
    south: { dealAmt: number; netDealAmt: number | null; date: string } | null;
  } | null;
}

const number = (value: number) => value.toLocaleString('zh-CN');
const percent = (value: number | null) =>
  value === null ? '—' : `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;

export default function MarketOverview({
  data,
  loading,
}: {
  data: MarketOverviewData | null;
  loading: boolean;
}) {
  if (loading && !data) return <div className="rv-market rv-skeleton">加载市场数据中...</div>;
  if (!data) return <div className="rv-market rv-empty">暂无市场数据</div>;

  const { snapshot, status, comparison, requestedDate } = data.snapshot;
  const scopeList = snapshot ? [snapshot.scopes.sh, snapshot.scopes.sz, snapshot.scopes.bj] : [];
  const total = (key: keyof Scope) => scopeList.reduce((sum, scope) => sum + scope[key], 0);

  return (
    <div className="rv-market">
      <h3 className="rv-section-title">市场总览</h3>
      <div className="rv-market__market-grid">
        {data.markets.map((market) => (
          <div className="rv-market__card" key={market.name}>
            <div className="rv-market__card-heading">
              <h4 className="rv-market__card-title">{market.name}</h4>
              <span className="rv-market__meta">{market.state}</span>
            </div>
            <div className="rv-market__indices">
              {market.indices.map((index) => (
                <div
                  key={index.symbol}
                  className={`rv-market__index rv-market__index--${(index.changePercent ?? 0) >= 0 ? 'up' : 'down'}`}
                >
                  <span className="rv-market__index-name">{index.name}</span>
                  <span className="rv-market__index-price">{index.price?.toFixed(2) ?? '—'}</span>
                  <span className="rv-market__index-change">{percent(index.changePercent)}</span>
                  <small className="rv-market__index-asof">
                    <span>{index.date ?? '日期未获取'}</span>
                    {index.time && <span>{index.time}</span>}
                  </small>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="rv-market__card rv-market__snapshot">
        <div className="rv-market__card-heading">
          <h4 className="rv-market__card-title">A 股盘后快照</h4>
          {snapshot && <span className="rv-market__meta">{snapshot.date} · 通达信盘后包</span>}
        </div>
        {status !== 'ready' && (
          <p className="rv-market__meta">
            {requestedDate}{' '}
            {status === 'unavailable' ? '盘后数据采集失败。' : '盘后包待更新或当日休市。'}
            {snapshot && `最近快照 ${snapshot.date}。`}
          </p>
        )}
        {snapshot && (
          <>
            <p className="rv-market__meta rv-market__snapshot-note">
              普通股按代码范围统计 · 采集于{' '}
              {new Date(snapshot.collectedAt).toLocaleString('zh-CN', {
                timeZone: 'Asia/Shanghai',
              })}
              （北京时间）
            </p>
            <div className="rv-market__market-grid rv-market__metrics">
              <div>
                <h4>普通股成交</h4>
                <div className="rv-market__volume-main">
                  <strong className="rv-market__volume-val">
                    {formatTurnover(total('turnover'))}
                  </strong>
                  <span className="rv-market__meta">元</span>
                </div>
                <p>{formatVolume(total('volume'))} 股</p>
                <p>
                  较上一快照{comparison.previousDate ? `（${comparison.previousDate}）` : ''}{' '}
                  {percent(comparison.previousPercent)}
                </p>
                <p>
                  较前 20 份快照均值 {percent(comparison.average20Percent)}
                  {comparison.historyCount < 20 && `（已有 ${comparison.historyCount} 份）`}
                </p>
              </div>
              <div>
                <h4>普通股涨跌分布</h4>
                <p className="rv-market__breadth-stats">
                  <span className="rv-market__breadth-up">上涨 {number(total('advancers'))}</span>
                  <span className="rv-market__breadth-down">下跌 {number(total('decliners'))}</span>
                  <span>平盘 {number(total('unchanged'))}</span>
                </p>
                <p>
                  有记录{' '}
                  {number(
                    total('advancers') +
                      total('decliners') +
                      total('unchanged') +
                      total('noTrade') +
                      total('unclassified'),
                  )}{' '}
                  · 无成交 {number(total('noTrade'))} · 价格缺失 {number(total('unclassified'))}
                </p>
                <p>
                  东财池 · 涨停 {snapshot.limits.up ?? '未获取'} · 跌停{' '}
                  {snapshot.limits.down ?? '未获取'}
                </p>
              </div>
              <div>
                <h4>分市场成交额</h4>
                <dl className="rv-market__market-values">
                  <dt>沪市普通股</dt>
                  <dd>{formatTurnover(snapshot.scopes.sh.turnover)} 元</dd>
                  <dt>深市普通股</dt>
                  <dd>{formatTurnover(snapshot.scopes.sz.turnover)} 元</dd>
                  <dt>北交所普通股</dt>
                  <dd>{formatTurnover(snapshot.scopes.bj.turnover)} 元</dd>
                  <dt>沪深 ETF</dt>
                  <dd>
                    <span>{formatTurnover(snapshot.scopes.etf.turnover)} 元</span>
                    {' · '}
                    <span>{formatVolume(snapshot.scopes.etf.volume)} 份</span>
                  </dd>
                </dl>
              </div>
            </div>
          </>
        )}
      </div>

      <div className="rv-market__grid rv-market__grid--funds">
        {/* 资金流向 */}
        {data.moneyFlow && (
          <div className="rv-market__card">
            <h4 className="rv-market__card-title">资金流向</h4>
            <div className="rv-market__volume">
              <div className="rv-market__volume-main">
                <span
                  className={`rv-market__volume-val ${data.moneyFlow.mainNetFlow >= 0 ? 'up' : 'down'}`}
                >
                  {formatTurnover(data.moneyFlow.mainNetFlow)}
                </span>
                <span className="rv-market__volume-level">主力净流入</span>
              </div>
              <div className="rv-market__volume-avg">
                超大单{' '}
                <span className={data.moneyFlow.superNetFlow >= 0 ? 'up' : 'down'}>
                  {formatTurnover(data.moneyFlow.superNetFlow)}
                </span>{' '}
                · 大单{' '}
                <span className={data.moneyFlow.largeNetFlow >= 0 ? 'up' : 'down'}>
                  {formatTurnover(data.moneyFlow.largeNetFlow)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* 北向资金 */}
        {data.hsgtFlow?.north && (
          <div className="rv-market__card">
            <h4 className="rv-market__card-title">北向资金</h4>
            <div className="rv-market__volume">
              <div className="rv-market__volume-main">
                <span className="rv-market__volume-val">
                  {formatTurnover(data.hsgtFlow.north.dealAmt)}
                </span>
                <span className="rv-market__volume-level">当日成交额</span>
              </div>
              <div className="rv-market__volume-avg">
                净买入已停止披露
                {data.hsgtFlow.north.date ? `（${data.hsgtFlow.north.date}）` : ''}
              </div>
            </div>
          </div>
        )}

        {/* 南向资金 */}
        {data.hsgtFlow?.south && (
          <div className="rv-market__card">
            <h4 className="rv-market__card-title">南向资金</h4>
            <div className="rv-market__volume">
              <div className="rv-market__volume-main">
                <span
                  className={`rv-market__volume-val ${
                    (data.hsgtFlow.south.netDealAmt ?? 0) >= 0 ? 'up' : 'down'
                  }`}
                >
                  {formatTurnover(data.hsgtFlow.south.netDealAmt)}
                </span>
                <span className="rv-market__volume-level">净买入</span>
              </div>
              <div className="rv-market__volume-avg">
                成交额 {formatTurnover(data.hsgtFlow.south.dealAmt)}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
