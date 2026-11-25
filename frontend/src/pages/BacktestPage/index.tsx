import { useState, useCallback, useEffect, useRef } from 'react';
import { createChart, ColorType, CrosshairMode, LineSeries } from 'lightweight-charts';
import type { BacktestResult, BacktestTrade, TBacktestResult } from '../../types';
import { apiFetch } from '../../utils/apiFetch';
import {
  BACKTEST_PRESET_STRATEGIES,
  BACKTEST_INDICATOR_OPTIONS,
  BACKTEST_OPERATORS,
  EXIT_LABELS,
  type BacktestScreenerFilter,
} from '../../configs/backtest';
import './style.less';

function getDefaultDates() {
  const end = new Date(Date.now() + 8 * 3600000 - 86400000);
  const start = new Date(end);
  start.setFullYear(start.getFullYear() - 1);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

export default function BacktestPage() {
  const defaults = getDefaultDates();
  const [symbol, setSymbol] = useState('AAPL');
  const [filters, setFilters] = useState<BacktestScreenerFilter[]>(
    BACKTEST_PRESET_STRATEGIES[0].filters,
  );
  const [startDate, setStartDate] = useState(defaults.start);
  const [endDate, setEndDate] = useState(defaults.end);
  const [initialCapital, setInitialCapital] = useState(100000);
  const [positionSize, setPositionSize] = useState(100);
  const [stopLoss, setStopLoss] = useState<number | ''>('');
  const [takeProfit, setTakeProfit] = useState<number | ''>('');
  const [holdDays, setHoldDays] = useState<number | ''>(20);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [error, setError] = useState('');
  const [activePreset, setActivePreset] = useState(BACKTEST_PRESET_STRATEGIES[0].name);
  const [exitFilters, setExitFilters] = useState<BacktestScreenerFilter[]>([]);
  const [feeBps, setFeeBps] = useState(5);
  const [slippageBps, setSlippageBps] = useState(5);
  const [lotSize, setLotSize] = useState(1);
  const [submitted, setSubmitted] = useState('');
  const [tSubmitted, setTSubmitted] = useState('');

  // 做T参数回测
  const [tSymbol, setTSymbol] = useState('159915');
  const [tStart, setTStart] = useState(defaults.start);
  const [tEnd, setTEnd] = useState(defaults.end);
  const [tPullback, setTPullback] = useState(2);
  const [tTarget, setTTarget] = useState(2);
  const [tStop, setTStop] = useState(1.5);
  const [tMaxHold, setTMaxHold] = useState(3);
  const [tShrink, setTShrink] = useState(true);
  const [tShares, setTShares] = useState(2000);
  const [tCapital, setTCapital] = useState(100000);
  const [baseShares, setBaseShares] = useState(2000);
  const [tFeeBps, setTFeeBps] = useState(5);
  const [tSlippageBps, setTSlippageBps] = useState(5);
  const [tLotSize, setTLotSize] = useState(100);
  const [tLoading, setTLoading] = useState(false);
  const [tResult, setTResult] = useState<TBacktestResult | null>(null);
  const [tError, setTError] = useState('');

  const requestBody = JSON.stringify({
    symbol: symbol.trim(),
    filters,
    exitFilters,
    startDate,
    endDate,
    initialCapital,
    positionSize,
    stopLoss: stopLoss === '' ? undefined : stopLoss,
    takeProfit: takeProfit === '' ? undefined : takeProfit,
    holdDays: holdDays === '' ? 0 : holdDays,
    feeBps,
    slippageBps,
    lotSize,
  });
  const tRequestBody = JSON.stringify({
    symbol: tSymbol.trim(),
    startDate: tStart,
    endDate: tEnd,
    pullbackPct: tPullback,
    targetPct: tTarget,
    stopPct: tStop,
    maxHoldDays: tMaxHold,
    requireShrink: tShrink,
    tShares,
    baseShares,
    initialCapital: tCapital,
    feeBps: tFeeBps,
    slippageBps: tSlippageBps,
    lotSize: tLotSize,
  });

  const runT = useCallback(async () => {
    setTLoading(true);
    setTError('');
    try {
      const res = await apiFetch('/api/backtest/t-strategy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: tRequestBody,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `回测失败 (${res.status})`);
      }
      setTResult(await res.json());
      setTSubmitted(tRequestBody);
    } catch (e: any) {
      setTError(e.message || '回测失败');
      setTResult(null);
    } finally {
      setTLoading(false);
    }
  }, [tRequestBody]);

  const loadPreset = (preset: (typeof BACKTEST_PRESET_STRATEGIES)[0]) => {
    setFilters([...preset.filters]);
    setActivePreset(preset.name);
    setExitFilters([]);
  };

  const runBacktest = useCallback(async () => {
    if (!symbol.trim() || filters.length === 0) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch('/api/backtest/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `HTTP ${res.status}`);
      }
      const data = await res.json();
      setResult(data);
      setSubmitted(requestBody);
    } catch (err: any) {
      setError(err.message || '回测失败');
      setResult(null);
    } finally {
      setLoading(false);
    }
  }, [requestBody, symbol, filters.length]);

  return (
    <div className="bt-page">
      <div className="bt-page__header">
        <h2 className="bt-page__title">策略回测</h2>
      </div>

      <div className="bt-page__body">
        <aside className="bt-page__sidebar">
          <div className="bt-sidebar">
            <h4 className="bt-sidebar__heading">预设策略</h4>
            {BACKTEST_PRESET_STRATEGIES.map((s) => (
              <button
                key={s.name}
                className={`bt-sidebar__item ${activePreset === s.name ? 'bt-sidebar__item--active' : ''}`}
                onClick={() => loadPreset(s)}
              >
                {s.name}
              </button>
            ))}
          </div>
        </aside>

        <div className="bt-page__main">
          <div className="bt-config">
            <div className="bt-config__row">
              <label className="bt-config__label">股票代码</label>
              <input
                className="bt-config__input"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                placeholder="如 AAPL, 600519.SS"
              />
            </div>
            <div className="bt-config__row">
              <label className="bt-config__label">回测区间</label>
              <input
                className="bt-config__input bt-config__input--date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
              <span className="bt-config__sep">至</span>
              <input
                className="bt-config__input bt-config__input--date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <div className="bt-config__row">
              <label className="bt-config__label">初始资金</label>
              <input
                className="bt-config__input"
                type="number"
                value={initialCapital}
                onChange={(e) => setInitialCapital(+e.target.value)}
              />
              <label className="bt-config__label">仓位%</label>
              <input
                className="bt-config__input bt-config__input--sm"
                type="number"
                value={positionSize}
                min={10}
                max={100}
                onChange={(e) => setPositionSize(+e.target.value)}
              />
            </div>
            <div className="bt-config__row">
              <label className="bt-config__label">止损%</label>
              <input
                className="bt-config__input bt-config__input--sm"
                type="number"
                value={stopLoss}
                placeholder="可选"
                onChange={(e) => setStopLoss(e.target.value ? +e.target.value : '')}
              />
              <label className="bt-config__label">止盈%</label>
              <input
                className="bt-config__input bt-config__input--sm"
                type="number"
                value={takeProfit}
                placeholder="可选"
                onChange={(e) => setTakeProfit(e.target.value ? +e.target.value : '')}
              />
              <label className="bt-config__label">最大持仓天数</label>
              <input
                className="bt-config__input bt-config__input--sm"
                type="number"
                value={holdDays}
                placeholder="可选"
                onChange={(e) => setHoldDays(e.target.value ? +e.target.value : '')}
              />
            </div>
          </div>

          <CostInputs
            fee={feeBps}
            setFee={setFeeBps}
            slip={slippageBps}
            setSlip={setSlippageBps}
            lot={lotSize}
            setLot={setLotSize}
          />
          <p className="bt-notice">
            收盘确认 →
            次日开盘执行。止盈止损也是收盘确认；最大持仓按交易日计算，0表示不限制。期末模拟清仓。默认费用与滑点仅为示例估计。
          </p>
          <FilterEditor
            title="买入条件（全部满足）"
            filters={filters}
            onChange={(next) => {
              setFilters(next);
              setActivePreset('');
            }}
          />
          <FilterEditor
            title="卖出条件（全部满足，可留空）"
            filters={exitFilters}
            onChange={setExitFilters}
          />
          <p className="bt-notice">
            卖出条件留空时，仅由止盈、止损、持仓到期或回测结束退出，不会因为买入条件消失而卖出。
          </p>

          <button
            className="bt-page__run"
            onClick={runBacktest}
            disabled={loading || !symbol.trim() || filters.length === 0}
          >
            {loading ? '回测中，请稍候...' : '开始回测'}
          </button>

          {error && <div className="bt-page__error">{error}</div>}

          {result && (
            <div className="bt-result">
              <h3 className="bt-result__title">
                {result.symbolName} ({result.symbol}) 回测结果
              </h3>

              <ResultInfo result={result} stale={submitted !== requestBody} />
              <div className="bt-stats">
                <StatCard
                  label="总收益"
                  value={`${result.stats.totalReturn >= 0 ? '+' : ''}${result.stats.totalReturn.toFixed(2)}%`}
                  trend={result.stats.totalReturn >= 0 ? 'up' : 'down'}
                />
                <StatCard
                  label="基准收益"
                  value={`${result.stats.benchmarkReturn >= 0 ? '+' : ''}${result.stats.benchmarkReturn.toFixed(2)}%`}
                  trend={result.stats.benchmarkReturn >= 0 ? 'up' : 'down'}
                />
                <StatCard
                  label="年化收益"
                  value={
                    result.stats.annualizedReturn == null
                      ? '不适用'
                      : `${result.stats.annualizedReturn.toFixed(2)}%`
                  }
                  trend={(result.stats.annualizedReturn ?? 0) >= 0 ? 'up' : 'down'}
                />
                <StatCard
                  label="最大回撤"
                  value={`-${result.stats.maxDrawdown.toFixed(2)}%`}
                  trend="down"
                />
                <StatCard label="夏普比率" value={result.stats.sharpeRatio.toFixed(2)} />
                <StatCard
                  label="胜率"
                  value={`${result.stats.winRate.toFixed(1)}%`}
                  trend={result.stats.winRate >= 50 ? 'up' : 'down'}
                />
                <StatCard
                  label="利润因子"
                  value={
                    result.stats.profitFactor == null
                      ? '无亏损样本'
                      : result.stats.profitFactor.toFixed(2)
                  }
                />
                <StatCard
                  label="平均盈亏比"
                  value={result.stats.payoffRatio?.toFixed(2) ?? '样本不足'}
                />
                <StatCard
                  label="超额收益"
                  value={`${result.stats.excessReturn.toFixed(2)}个百分点`}
                />
                <StatCard
                  label="费用合计（不含滑点）"
                  value={formatMoney(result.stats.totalFees)}
                />
                <StatCard label="交易次数" value={`${result.stats.totalTrades}`} />
                <StatCard label="平均持仓" value={`${result.stats.avgHoldDays.toFixed(1)}天`} />
                <StatCard
                  label="平均盈亏"
                  value={`${result.stats.avgPnlPercent >= 0 ? '+' : ''}${result.stats.avgPnlPercent.toFixed(2)}%`}
                  trend={result.stats.avgPnlPercent >= 0 ? 'up' : 'down'}
                />
                <StatCard
                  label="最大单笔盈利"
                  value={`+${result.stats.maxWin.toFixed(2)}%`}
                  trend="up"
                />
                <StatCard
                  label="最大单笔亏损"
                  value={`${result.stats.maxLoss.toFixed(2)}%`}
                  trend="down"
                />
              </div>

              <ResultCharts result={result} />

              {result.trades.length > 0 && (
                <div className="bt-trades">
                  <h4 className="bt-trades__title">交易明细 ({result.trades.length}笔)</h4>
                  <div className="bt-trades__table">
                    <div className="bt-trades__head">
                      <span className="bt-trades__col bt-trades__col--idx">#</span>
                      <span className="bt-trades__col bt-trades__col--date">信号 / 买入日期</span>
                      <span className="bt-trades__col bt-trades__col--price">买入价</span>
                      <span className="bt-trades__col bt-trades__col--date">卖出日期</span>
                      <span className="bt-trades__col bt-trades__col--price">卖出价</span>
                      <span className="bt-trades__col bt-trades__col--pnl">盈亏%</span>
                      <span className="bt-trades__col bt-trades__col--pnl">
                        净盈亏 / 费用 / 股数
                      </span>
                      <span className="bt-trades__col bt-trades__col--hold">持仓天</span>
                      <span className="bt-trades__col bt-trades__col--reason">退出原因</span>
                    </div>
                    {result.trades.map((t, i) => (
                      <TradeRow key={i} trade={t} index={i + 1} />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* T-Strategy Backtest */}
          <div
            className="bt-config"
            style={{
              marginTop: 24,
              borderTop: '1px solid rgba(255,255,255,0.08)',
              paddingTop: 20,
            }}
          >
            <h3 className="bt-result__title" style={{ marginBottom: 12 }}>
              底仓 + 跨日低吸回测（非日内做T）
            </h3>
            <div className="bt-config__row">
              <label className="bt-config__label">代码</label>
              <input
                className="bt-config__input"
                value={tSymbol}
                onChange={(e) => setTSymbol(e.target.value.toUpperCase())}
                placeholder="如 159915 / 00700"
              />
              <label className="bt-config__label">开始日期</label>
              <input
                className="bt-config__input"
                type="date"
                value={tStart}
                onChange={(e) => setTStart(e.target.value)}
              />
              <label className="bt-config__label">结束日期</label>
              <input
                className="bt-config__input"
                type="date"
                value={tEnd}
                onChange={(e) => setTEnd(e.target.value)}
              />
            </div>
            <div className="bt-config__row" style={{ marginTop: 10 }}>
              <label className="bt-config__label">低吸回踩%</label>
              <input
                className="bt-config__input bt-config__input--sm"
                type="number"
                value={tPullback}
                onChange={(e) => setTPullback(+e.target.value)}
              />
              <label className="bt-config__label">T目标%</label>
              <input
                className="bt-config__input bt-config__input--sm"
                type="number"
                value={tTarget}
                onChange={(e) => setTTarget(+e.target.value)}
              />
              <label className="bt-config__label">T止损%</label>
              <input
                className="bt-config__input bt-config__input--sm"
                type="number"
                value={tStop}
                onChange={(e) => setTStop(+e.target.value)}
              />
              <label className="bt-config__label">最长持有</label>
              <input
                className="bt-config__input bt-config__input--sm"
                type="number"
                value={tMaxHold}
                onChange={(e) => setTMaxHold(+e.target.value)}
              />
              <label className="bt-config__label">每笔股数</label>
              <input
                className="bt-config__input bt-config__input--sm"
                type="number"
                value={tShares}
                onChange={(e) => setTShares(+e.target.value)}
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={tShrink}
                  onChange={(e) => setTShrink(e.target.checked)}
                />
                要求缩量
              </label>
            </div>
            <div className="bt-config__row">
              <label className="bt-config__label">初始总资金</label>
              <input
                aria-label="做T初始总资金"
                className="bt-config__input"
                type="number"
                value={tCapital}
                onChange={(e) => setTCapital(+e.target.value)}
              />
              <label className="bt-config__label">底仓股数</label>
              <input
                aria-label="底仓股数"
                className="bt-config__input"
                type="number"
                value={baseShares}
                onChange={(e) => setBaseShares(+e.target.value)}
              />
            </div>
            <CostInputs
              fee={tFeeBps}
              setFee={setTFeeBps}
              slip={tSlippageBps}
              setSlip={setTSlippageBps}
              lot={tLotSize}
              setLot={setTLotSize}
            />
            <p className="bt-notice">
              底仓首次开盘建立；机动仓使用剩余现金，收盘确认低吸后次日开盘买入，至少下一交易日可卖。盘中双触发先止损，跳空止损按开盘价；基准为相同底仓与闲置现金。
            </p>
            <button
              className="bt-page__run"
              onClick={runT}
              disabled={tLoading || !tSymbol.trim()}
              style={{ marginLeft: 'auto' }}
            >
              {tLoading ? '回测中...' : '运行做T回测'}
            </button>
            {tError && <div className="bt-page__error">{tError}</div>}
          </div>

          {tResult && (
            <div className="bt-result" style={{ marginTop: 16 }}>
              <h3 className="bt-result__title">
                {tResult.symbolName} 做T结果（共 {tResult.stats.tCount} 次T）
              </h3>
              <ResultInfo result={tResult} stale={tSubmitted !== tRequestBody} />
              <ResultCharts result={tResult} />
              <div className="bt-stats">
                <StatCard label="组合扣费收益" value={`${tResult.stats.totalReturn.toFixed(2)}%`} />
                <StatCard
                  label="做T增量收益"
                  value={`${tResult.stats.excessReturn.toFixed(2)}个百分点`}
                />
                <StatCard label="费用合计（含底仓）" value={formatMoney(tResult.stats.totalFees)} />
                <StatCard label="资金不足跳过" value={`${tResult.stats.skippedSignals}次`} />
                <StatCard label="T胜率" value={`${tResult.stats.winRate.toFixed(1)}%`} />
                <StatCard
                  label="平均每次T"
                  value={`${tResult.stats.avgPnlPercent >= 0 ? '+' : ''}${tResult.stats.avgPnlPercent.toFixed(2)}%`}
                />
                <StatCard
                  label={`T累计盈亏(每笔${tResult.stats.tShares}股)`}
                  value={formatMoney(tResult.stats.totalProfit)}
                />
                <StatCard
                  label="不做T同期（底仓+现金）"
                  value={`${tResult.stats.buyHoldReturn >= 0 ? '+' : ''}${tResult.stats.buyHoldReturn.toFixed(1)}%`}
                />
                <StatCard label="组合最大回撤" value={`${tResult.stats.maxDrawdown.toFixed(1)}%`} />
                <StatCard
                  label="止损/达标/超时/期末"
                  value={`${tResult.stats.reasons.t_stop ?? 0}/${
                    tResult.stats.reasons.t_target ?? 0
                  }/${tResult.stats.reasons.t_timeout ?? 0}/${tResult.stats.reasons.end ?? 0}`}
                />
              </div>
              <p className="bt-notice">以下显示最近50笔；完整交易和逐日数据可下载报告。</p>
              {tResult.trades.length > 0 && (
                <div className="bt-trades">
                  <div className="bt-trades__head">
                    <span className="bt-trades__col bt-trades__col--idx">#</span>
                    <span className="bt-trades__col bt-trades__col--date">信号 / 买入日期</span>
                    <span className="bt-trades__col bt-trades__col--price">买入价</span>
                    <span className="bt-trades__col bt-trades__col--date">卖出日期</span>
                    <span className="bt-trades__col bt-trades__col--price">卖出价</span>
                    <span className="bt-trades__col bt-trades__col--pnl">盈亏%</span>
                    <span className="bt-trades__col bt-trades__col--pnl">净盈亏 / 费用 / 股数</span>
                    <span className="bt-trades__col bt-trades__col--hold">持有天</span>
                    <span className="bt-trades__col bt-trades__col--reason">退出原因</span>
                  </div>
                  {tResult.trades
                    .slice(-50)
                    .reverse()
                    .map((t, i) => (
                      <TradeRow key={`${t.entryDate}-${i}`} trade={t} index={i + 1} />
                    ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  trend,
}: {
  label: string;
  value: string;
  trend?: 'up' | 'down';
}) {
  return (
    <div className={`bt-stat ${trend ? `bt-stat--${trend}` : ''}`}>
      <div className="bt-stat__label">{label}</div>
      <div className="bt-stat__value">{value}</div>
    </div>
  );
}

function TradeRow({ trade, index }: { trade: BacktestTrade; index: number }) {
  const isWin = trade.pnl > 0;
  const trend = isWin ? 'up' : 'down';
  return (
    <div className={`bt-trades__row bt-trades__row--${trend}`}>
      <span className="bt-trades__col bt-trades__col--idx">{index}</span>
      <span className="bt-trades__col bt-trades__col--date">
        {trade.signalDate}
        <br />
        {trade.entryDate}
      </span>
      <span className="bt-trades__col bt-trades__col--price">{trade.entryPrice.toFixed(2)}</span>
      <span className="bt-trades__col bt-trades__col--date">{trade.exitDate}</span>
      <span className="bt-trades__col bt-trades__col--price">{trade.exitPrice.toFixed(2)}</span>
      <span className={`bt-trades__col bt-trades__col--pnl bt-trades__${trend}`}>
        {isWin ? '+' : ''}
        {trade.pnlPercent.toFixed(2)}%
      </span>
      <span className={`bt-trades__col bt-trades__col--pnl bt-trades__${trend}`}>
        {isWin ? '+' : ''}
        {formatMoney(trade.pnl)}
        <br />
        <small>
          费 {formatMoney(trade.fees)} · {trade.shares}股
        </small>
      </span>
      <span className="bt-trades__col bt-trades__col--hold">{trade.holdDays}</span>
      <span className="bt-trades__col bt-trades__col--reason">
        {EXIT_LABELS[trade.exitReason] || trade.exitReason}
      </span>
    </div>
  );
}

function CostInputs({
  fee,
  setFee,
  slip,
  setSlip,
  lot,
  setLot,
}: {
  fee: number;
  setFee: (n: number) => void;
  slip: number;
  setSlip: (n: number) => void;
  lot: number;
  setLot: (n: number) => void;
}) {
  return (
    <div className="bt-config__row">
      <label>
        每边费用(bp){' '}
        <input
          aria-label="每边费用基点"
          className="bt-config__input bt-config__input--sm"
          type="number"
          min={0}
          max={1000}
          value={fee}
          onChange={(e) => setFee(+e.target.value)}
        />
      </label>
      <label>
        每边滑点(bp){' '}
        <input
          aria-label="每边滑点基点"
          className="bt-config__input bt-config__input--sm"
          type="number"
          min={0}
          max={1000}
          value={slip}
          onChange={(e) => setSlip(+e.target.value)}
        />
      </label>
      <label>
        交易单位(股){' '}
        <input
          aria-label="交易单位股数"
          className="bt-config__input bt-config__input--sm"
          type="number"
          min={1}
          step={1}
          value={lot}
          onChange={(e) => setLot(+e.target.value)}
        />
      </label>
      <small>1bp=0.01%；费用为综合估计，滑点反映在成交价中。请按市场和品种设置。</small>
    </div>
  );
}

function FilterEditor({
  title,
  filters,
  onChange,
}: {
  title: string;
  filters: BacktestScreenerFilter[];
  onChange: (f: BacktestScreenerFilter[]) => void;
}) {
  const update = (i: number, patch: Partial<BacktestScreenerFilter>) =>
    onChange(filters.map((f, j) => (i === j ? { ...f, ...patch } : f)));
  return (
    <div className="bt-filters">
      <div className="bt-filters__head">
        <h4 className="bt-filters__title">{title}</h4>
        <button
          className="bt-filters__add"
          onClick={() => onChange([...filters, { field: 'macdHist', operator: 'lt', value: 0 }])}
        >
          + 添加指标
        </button>
      </div>
      {!filters.length && <p className="bt-notice">尚未设置条件</p>}
      {filters.map((f, i) => (
        <div key={i} className="bt-filter-row">
          <select
            aria-label={`${title}指标${i + 1}`}
            className="bt-filter-row__field"
            value={f.field}
            onChange={(e) => update(i, { field: e.target.value })}
          >
            {BACKTEST_INDICATOR_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            aria-label={`${title}比较${i + 1}`}
            className="bt-filter-row__op"
            value={f.operator}
            onChange={(e) =>
              update(i, { operator: e.target.value as BacktestScreenerFilter['operator'] })
            }
          >
            {BACKTEST_OPERATORS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
          <input
            aria-label={`${title}阈值${i + 1}`}
            className="bt-filter-row__val"
            type="number"
            value={f.value}
            onChange={(e) => update(i, { value: +e.target.value })}
          />
          {f.operator === 'between' && (
            <>
              <span>至</span>
              <input
                aria-label={`${title}上限${i + 1}`}
                className="bt-filter-row__val"
                type="number"
                value={f.value2 ?? 0}
                onChange={(e) => update(i, { value2: +e.target.value })}
              />
            </>
          )}
          <button
            aria-label={`删除${title}${i + 1}`}
            className="bt-filter-row__del"
            onClick={() => onChange(filters.filter((_, j) => i !== j))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

function ResultInfo({ result, stale }: { result: BacktestResult; stale: boolean }) {
  const m = result.metadata;
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `backtest-${result.symbol}-${m.actualStart}-${m.actualEnd}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="bt-report">
      {stale && <p className="bt-page__error">参数已修改，以下仍为上次运行结果，请重新回测。</p>}
      <p>
        请求：{m.requestedStart} 至 {m.requestedEnd} · 实际：{m.actualStart} 至 {m.actualEnd} ·{' '}
        {m.tradingDays}个交易日 · 预热{m.warmupBars}根
      </p>
      <p>
        {m.source} · {m.adjustment} · 生成于{' '}
        {new Date(m.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}（上海）
      </p>
      <p>{m.execution}</p>
      <ul>
        {m.warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
      <details>
        <summary>查看本次运行参数</summary>
        <pre>{JSON.stringify(m.parameters, null, 2)}</pre>
      </details>
      <button className="bt-filters__add" onClick={download}>
        下载完整回测报告（JSON）
      </button>
    </div>
  );
}

function ResultCharts({ result }: { result: BacktestResult }) {
  const equityRef = useRef<HTMLDivElement>(null);
  const drawdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!equityRef.current || !drawdownRef.current) return;
    const makeChart = (el: HTMLDivElement, height: number) =>
      createChart(el, {
        width: el.clientWidth,
        height,
        layout: { background: { type: ColorType.Solid, color: '#ffffff' }, textColor: '#687386' },
        grid: { vertLines: { color: '#f0f2f5' }, horzLines: { color: '#f0f2f5' } },
        crosshair: { mode: CrosshairMode.Normal },
        timeScale: { timeVisible: false },
      });
    const chart = makeChart(equityRef.current, 300);
    chart
      .addSeries(LineSeries, { color: '#5b8def', lineWidth: 2, title: '账户净值' })
      .setData(result.equity.map((p) => ({ time: p.date, value: p.value })));
    chart
      .addSeries(LineSeries, { color: '#9b9da3', lineWidth: 1, title: '基准', lineStyle: 2 })
      .setData(result.benchmark.map((p) => ({ time: p.date, value: p.value })));
    const dd = makeChart(drawdownRef.current, 150);
    dd.addSeries(LineSeries, {
      color: '#e47745',
      lineWidth: 2,
      title: '回撤%',
      priceFormat: { type: 'custom', formatter: (v: number) => `${v.toFixed(2)}%` },
    }).setData(result.drawdown.map((p) => ({ time: p.date, value: p.value })));
    chart.timeScale().fitContent();
    dd.timeScale().fitContent();
    const observer = new ResizeObserver(() => {
      if (equityRef.current) chart.applyOptions({ width: equityRef.current.clientWidth });
      if (drawdownRef.current) dd.applyOptions({ width: drawdownRef.current.clientWidth });
    });
    observer.observe(equityRef.current);
    observer.observe(drawdownRef.current);
    return () => {
      observer.disconnect();
      chart.remove();
      dd.remove();
    };
  }, [result]);
  return (
    <div className="bt-chart">
      <h4>账户净值与基准（扣费后）</h4>
      <div ref={equityRef} />
      <h4>每日回撤</h4>
      <div ref={drawdownRef} />
    </div>
  );
}

function formatMoney(value: number) {
  return value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
