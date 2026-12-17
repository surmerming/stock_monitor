import { useState, useEffect, useCallback } from 'react';
import { apiFetch } from '../../utils/apiFetch';
import { formatTurnover, formatPrice, formatDateTime } from '../../utils/format';
import StockChart from '../../components/StockChart';
import { TechnicalValues, type TradeTechnicalSnapshot } from '../../components/TechnicalSnapshot';
import { useQuoteSSE } from '../../hooks/useQuoteSSE';

function formatLocalDateTime(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

interface Trade {
  id: number;
  symbol: string;
  stockName: string;
  direction: 'BUY' | 'SELL';
  price: number;
  quantity: number;
  tradeTime: string;
  notes: string;
  takeProfit: number | null;
  stopLoss: number | null;
  fee: number | null;
  /** 港股通：港币兑人民币汇率（price 是 HKD × rate = CNY） */
  hkdToCnyRate?: number | null;
  hkdRateSource?: 'statement' | 'estimate' | null;
}

// 港股通 symbol 识别：4-5 位纯数字
function isHkConnect(symbol: string): boolean {
  return /^(?:HK\d+|\d{4,5})$/i.test(symbol.trim());
}

// trade 的金额折算成 CNY（A股/ETF 直接用，港股通 × rate）
function getCnyAmount(t: Trade): number {
  const amt = Number(t.price) * Number(t.quantity);
  if (isHkConnect(t.symbol) && t.hkdToCnyRate) {
    return amt * Number(t.hkdToCnyRate);
  }
  return amt;
}

interface HoldingSummary {
  symbol: string;
  stockName: string;
  remainingQuantity: number;
  /** 原币种平均成本（港股通为 HKD） */
  averageCost: number;
  /** 原币种持仓成本（港股通为 HKD） */
  totalCost: number;
  /** 港股通：港币兑人民币汇率（非港股通为 null） */
  hkdToCnyRate?: number | null;
  /** 人民币口径平均成本（港股通已按汇率折算） */
  averageCostCny: number;
  /** 人民币口径持仓成本（港股通已按汇率折算） */
  totalCostCny: number;
}

interface BuyLot {
  id: number;
  symbol: string;
  stockName: string;
  price: number;
  quantity: number;
  remaining: number;
  tradeTime: string;
  takeProfit: number | null;
  stopLoss: number | null;
  notes: string;
}

interface TradeStats {
  totalTrades: number;
  winRate: number;
  avgPnlPercent: number;
  totalPnl: number;
  maxWin: number;
  maxLoss: number;
  buys?: number;
  noStopBuys?: number;
  momentumMentionBuys?: number;
  tTrades?: number;
  lossClosedAtOrBelowStop?: number;
  lossClosedAboveStop?: number;
  weekly?: WeeklyStat[];
  perSymbol?: PerSymbolStat[];
}

interface PerSymbolStat {
  symbol: string;
  stockName: string;
  trades: number;
  buys: number;
  sells: number;
  closed: number;
  wins: number;
  realizedPnl: number;
  buyAmount: number;
  sellAmount: number;
  buyFee: number;
  sellFee: number;
  totalFee: number;
}

interface WeeklyStat {
  weekStart: string;
  trades: number;
  realizedPnl: number;
  closed: number;
  wins: number;
}

interface PositionLotView {
  tradeTime: string;
  price: number;
  quantity: number;
  remaining: number;
  takeProfit: number | null;
  stopLoss: number | null;
  notes: string;
}

interface PositionView extends HoldingSummary {
  lots: PositionLotView[];
}

// 持仓折算汇率：港股通取接口返回的 hkdToCnyRate，其他为 1
function holdingRate(h: { hkdToCnyRate?: number | null }): number {
  return h.hkdToCnyRate ? Number(h.hkdToCnyRate) : 1;
}

// 持仓市值（人民币）：港股通现价是 HKD，需 × 汇率
function holdingMarketValue(
  h: { remainingQuantity: number; hkdToCnyRate?: number | null },
  currentPrice: number | null | undefined,
): number | null {
  if (currentPrice == null) return null;
  return currentPrice * h.remainingQuantity * holdingRate(h);
}

interface TradeFilter {
  keyword: string;
  symbol: string;
  startDate: string;
  endDate: string;
}

interface StockOption {
  symbol: string;
  stockName: string;
}

function TradeReplay({ trade, onClose }: { trade: Trade; onClose: () => void }) {
  const [snapshot, setSnapshot] = useState<TradeTechnicalSnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const time = new Date(trade.tradeTime).toISOString();
    apiFetch(`/api/review/trade-technicals/${encodeURIComponent(trade.symbol)}?time=${encodeURIComponent(time)}`)
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (!cancelled) setSnapshot(data); })
      .catch(() => { if (!cancelled) setSnapshot(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [trade]);

  return (
    <div className="rv-modal" onClick={onClose}>
      <section className="rv-modal__content rv-modal__content--xl" role="dialog" aria-modal="true"
        aria-label="成交回看" onClick={(event) => event.stopPropagation()}>
        <div className="rv-modal__header">
          <h4 className="rv-modal__title">成交回看 · {trade.stockName || trade.symbol}</h4>
          <button className="rv-modal__close" aria-label="关闭" onClick={onClose}>×</button>
        </div>
        <p>{formatDateTime(trade.tradeTime)} · {trade.direction === 'BUY' ? '买入' : '卖出'} · 成交价 {formatPrice(trade.price)}</p>
        {loading && <p>加载历史日线…</p>}
        {!loading && !snapshot && <p>历史日线暂不可用</p>}
        {snapshot && <>
          <p className="rv-sub">技术指标按成交前已完成的日线回算，图表含已发布的成交日日线。
            {snapshot.adjustment === 'raw' && ' 图表使用未复权价格。'}
            {snapshot.adjustment === 'qfq' && ' 图表使用当前前复权日线，除权后回算结果可能变化，成交价见上方记录。'}</p>
          <TechnicalValues snapshot={snapshot} />
          {snapshot.bars.length > 0 && <StockChart quotes={snapshot.bars} type="candle" height={300}
            tradeMarker={{ date: snapshot.tradeDate, price: Number(trade.price), direction: trade.direction, showPriceLine: snapshot.adjustment === 'raw' }} />}
        </>}
      </section>
    </div>
  );
}

export default function TradeJournal() {
  const [replayTrade, setReplayTrade] = useState<Trade | null>(null);
  const { quotes } = useQuoteSSE();
  const [trades, setTrades] = useState<Trade[]>([]);
  const [stats, setStats] = useState<TradeStats | null>(null);
  const [holdings, setHoldings] = useState<PositionView[]>([]);
  const [showHoldingsModal, setShowHoldingsModal] = useState(false);
  const [showStatsModal, setShowStatsModal] = useState(false);
  const [selectedHolding, setSelectedHolding] = useState<HoldingSummary | null>(null);
  const [lots, setLots] = useState<BuyLot[]>([]);
  const [symbolTrades, setSymbolTrades] = useState<Trade[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({
    stockName: '',
    symbol: '',
    direction: 'BUY' as 'BUY' | 'SELL',
    price: '',
    quantity: '',
    tradeTime: formatLocalDateTime(new Date()),
    notes: '',
    takeProfit: '',
    stopLoss: '',
  });
  const today = new Date();
  const currentYear = today.getFullYear();
  const [filter, setFilter] = useState<TradeFilter>({
    keyword: '',
    symbol: '',
    startDate: `${currentYear}-01-01`,
    endDate: `${currentYear}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
  });

  // 股票下拉相关状态
  const [stockOptions, setStockOptions] = useState<StockOption[]>([]);
  const [showStockDropdown, setShowStockDropdown] = useState(false);
  const [stockSearch, setStockSearch] = useState('');
  const stockDropdownRef = { current: null as HTMLDivElement | null };

  const fetchTrades = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (filter.keyword) params.set('keyword', filter.keyword);
      if (filter.symbol) params.set('symbol', filter.symbol);
      if (filter.startDate) params.set('startDate', filter.startDate);
      if (filter.endDate) params.set('endDate', filter.endDate);

      const queryString = params.toString();
      const [tradesRes, statsRes, holdingsRes] = await Promise.all([
        apiFetch(`/api/trades${queryString ? '?' + queryString : ''}`),
        apiFetch(`/api/trades/stats${queryString ? '?' + queryString : ''}`),
        apiFetch('/api/trades/positions'),
      ]);
      if (tradesRes.ok) {
        const data = await tradesRes.json();
        setTrades(data.items || []);
      }
      if (statsRes.ok) {
        setStats(await statsRes.json());
      }
      if (holdingsRes.ok) {
        const data = await holdingsRes.json();
        setHoldings(Array.isArray(data) ? data : []);
      }
    } catch {
      // API may not exist yet
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    fetchTrades();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 获取历史交易股票列表
  const fetchStockOptions = useCallback(async () => {
    try {
      const res = await apiFetch('/api/trades/symbols');
      if (res.ok) {
        const data = await res.json();
        setStockOptions(Array.isArray(data) ? data : []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchStockOptions();
  }, [fetchStockOptions]);

  // 点击外部关闭下拉
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        stockDropdownRef.current &&
        !stockDropdownRef.current.contains(e.target as Node)
      ) {
        setShowStockDropdown(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleSubmit = async () => {
    if (!form.symbol || !form.price || !form.quantity) return;

    // 买入时止盈止损必填
    if (form.direction === 'BUY') {
      if (!form.takeProfit || !form.stopLoss) {
        alert('买入时必须填写止盈价和止损价');
        return;
      }
      const price = parseFloat(form.price);
      const tp = parseFloat(form.takeProfit);
      const sl = parseFloat(form.stopLoss);
      if (tp <= price) {
        alert('止盈价必须大于买入价');
        return;
      }
      if (sl >= price) {
        alert('止损价必须小于买入价');
        return;
      }
    }

    try {
      const isEdit = editingId !== null;
      const url = isEdit ? `/api/trades/${editingId}` : '/api/trades';
      const body: any = {
        stockName: form.stockName,
        symbol: form.symbol.toUpperCase(),
        direction: form.direction,
        price: parseFloat(form.price),
        quantity: parseInt(form.quantity),
        tradeTime: form.tradeTime,
        notes: form.notes,
      };
      if (form.direction === 'BUY') {
        body.takeProfit = parseFloat(form.takeProfit);
        body.stopLoss = parseFloat(form.stopLoss);
      } else {
        body.takeProfit = null;
        body.stopLoss = null;
      }

      const res = await apiFetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        alert(err.message || '保存失败');
        return;
      }
      setShowForm(false);
      setEditingId(null);
      setForm({
        stockName: '',
        symbol: '',
        direction: 'BUY',
        price: '',
        quantity: '',
        tradeTime: formatLocalDateTime(new Date()),
        notes: '',
        takeProfit: '',
        stopLoss: '',
      });
      fetchTrades();
    } catch {
      alert('保存失败，请重试');
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await apiFetch(`/api/trades/${id}`, { method: 'DELETE' });
      if (res.ok) fetchTrades();
    } catch {
      // handle error
    }
  };

  const handleEdit = (trade: Trade) => {
    setEditingId(trade.id);
    const fmt = (v: number | string | null) => {
      if (v == null) return '';
      const n = typeof v === 'string' ? parseFloat(v) : v;
      return n.toFixed(3);
    };
    setForm({
      stockName: trade.stockName || '',
      symbol: trade.symbol,
      direction: trade.direction,
      price: fmt(trade.price),
      quantity: String(trade.quantity),
      tradeTime: formatLocalDateTime(new Date(trade.tradeTime)),
      notes: trade.notes,
      takeProfit: fmt(trade.takeProfit),
      stopLoss: fmt(trade.stopLoss),
    });
    setShowForm(true);
  };

  const resetForm = () => {
    setEditingId(null);
    setForm({
      stockName: '',
      symbol: '',
      direction: 'BUY',
      price: '',
      quantity: '',
      tradeTime: formatLocalDateTime(new Date()),
      notes: '',
      takeProfit: '',
      stopLoss: '',
    });
    setShowForm(false);
  };

  const handleFilterChange = (key: keyof TradeFilter, value: string) => {
    setFilter((prev) => ({ ...prev, [key]: value }));
  };

  const clearFilter = () => {
    setFilter({
      keyword: '',
      symbol: '',
      startDate: '',
      endDate: '',
    });
  };

  const kwTrimmed = filter.keyword.trim();
  const kwUpper = kwTrimmed.toUpperCase();
  const visiblePositions = kwUpper
    ? holdings.filter(
        (p) => p.symbol.toUpperCase().includes(kwUpper) || (p.stockName || '').includes(kwTrimmed),
      )
    : holdings;

  const nearestStopOf = (p: PositionView): number | null => {
    const stops = p.lots
      .filter((l) => l.stopLoss != null && l.remaining > 0)
      .map((l) => Number(l.stopLoss));
    return stops.length ? Math.max(...stops) : null;
  };

  const noStopLotsOf = (p: PositionView): number =>
    p.lots.filter((l) => l.stopLoss == null && l.remaining > 0).length;

  const openHoldingDetail = async (h: HoldingSummary) => {
    setSelectedHolding(h);
    setLots([]);
    setSymbolTrades([]);
    const [lotsRes, tradesRes] = await Promise.all([
      apiFetch(`/api/trades/lots?symbol=${encodeURIComponent(h.symbol)}`),
      apiFetch(`/api/trades?keyword=${encodeURIComponent(h.symbol)}`),
    ]);
    if (lotsRes.ok) {
      const data = await lotsRes.json();
      setLots(data.lots || []);
    }
    if (tradesRes.ok) {
      const data = await tradesRes.json();
      setSymbolTrades(data.items || []);
    }
  };

  return (
    <div className="rv-journal">
      <div className="rv-journal__header">
        <h3 className="rv-section-title">交易日志</h3>
        <div className="rv-journal__header-actions">
          <button
            className="rv-btn rv-btn--ghost rv-btn--with-badge"
            onClick={() => setShowHoldingsModal(true)}
          >
            我的持仓
            {holdings.length > 0 && <span className="rv-btn__badge">{holdings.length}</span>}
          </button>
          <button className="rv-btn rv-btn--ghost" onClick={() => setShowStatsModal(true)}>
            交易统计
          </button>
          <button
            className="rv-btn rv-btn--primary"
            onClick={() => (showForm ? resetForm() : setShowForm(true))}
          >
            {showForm ? '取消' : '+ 记录交易'}
          </button>
        </div>
      </div>

      {/* Stats Summary */}
      {stats && stats.totalTrades > 0 && (
        <div className="rv-journal__stats">
          <div className="rv-journal__stat">
            <span className="rv-journal__stat-label">总交易</span>
            <span className="rv-journal__stat-val">{stats.totalTrades}</span>
          </div>
          <div className="rv-journal__stat">
            <span className="rv-journal__stat-label">胜率</span>
            <span className="rv-journal__stat-val">{(stats.winRate * 100).toFixed(1)}%</span>
          </div>
          <div className="rv-journal__stat">
            <span className="rv-journal__stat-label">总盈亏</span>
            <span className={`rv-journal__stat-val ${stats.totalPnl >= 0 ? 'up' : 'down'}`}>
              {formatTurnover(stats.totalPnl)}
            </span>
          </div>
          <div className="rv-journal__stat">
            <span className="rv-journal__stat-label">平均收益</span>
            <span className="rv-journal__stat-val">{stats.avgPnlPercent.toFixed(2)}%</span>
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="rv-journal__filter">
        <div className="rv-journal__filter-row">
          {/* 股票下拉选择器 */}
          <div
            className="rv-stock-select"
            ref={(el) => { stockDropdownRef.current = el; }}
          >
            <div
              className="rv-stock-select__trigger"
              onClick={() => {
                setShowStockDropdown((v) => !v);
                setStockSearch('');
              }}
            >
              {filter.symbol ? (
                <span className="rv-stock-select__selected">
                  <span className="rv-stock-select__code">{filter.symbol}</span>
                  {stockOptions.find((s) => s.symbol === filter.symbol)?.stockName && (
                    <span className="rv-stock-select__name">
                      {stockOptions.find((s) => s.symbol === filter.symbol)?.stockName}
                    </span>
                  )}
                </span>
              ) : (
                <span className="rv-stock-select__placeholder">全部股票</span>
              )}
              <svg
                className={`rv-stock-select__arrow ${showStockDropdown ? 'rv-stock-select__arrow--open' : ''}`}
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </div>
            {showStockDropdown && (
              <div className="rv-stock-select__dropdown">
                <input
                  className="rv-stock-select__search"
                  placeholder="搜索代码或名称..."
                  value={stockSearch}
                  autoFocus
                  onChange={(e) => setStockSearch(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                />
                <div className="rv-stock-select__list">
                  <div
                    className={`rv-stock-select__item ${!filter.symbol ? 'rv-stock-select__item--active' : ''}`}
                    onClick={() => {
                      handleFilterChange('symbol', '');
                      setShowStockDropdown(false);
                    }}
                  >
                    <span className="rv-stock-select__item-code">全部股票</span>
                  </div>
                  {(() => {
                    const search = stockSearch.trim().toUpperCase();
                    const filtered = stockOptions.filter((s) => {
                      if (!search) return true;
                      return (
                        s.symbol.toUpperCase().includes(search) ||
                        (s.stockName || '').includes(stockSearch.trim())
                      );
                    });
                    if (filtered.length === 0) {
                      return (
                        <div className="rv-stock-select__empty">无匹配股票</div>
                      );
                    }
                    return filtered.map((s) => (
                      <div
                        key={s.symbol}
                        className={`rv-stock-select__item ${filter.symbol === s.symbol ? 'rv-stock-select__item--active' : ''}`}
                        onClick={() => {
                          handleFilterChange('symbol', s.symbol);
                          setShowStockDropdown(false);
                        }}
                      >
                        <span className="rv-stock-select__item-code">{s.symbol}</span>
                        {s.stockName && (
                          <span className="rv-stock-select__item-name">{s.stockName}</span>
                        )}
                      </div>
                    ));
                  })()}
                </div>
              </div>
            )}
          </div>

          <span className="rv-journal__filter-separator">—</span>
          <input
            className="rv-input"
            type="date"
            value={filter.startDate}
            onChange={(e) => handleFilterChange('startDate', e.target.value)}
          />
          <span className="rv-journal__filter-separator">至</span>
          <input
            className="rv-input"
            type="date"
            value={filter.endDate}
            onChange={(e) => handleFilterChange('endDate', e.target.value)}
          />
          <button className="rv-btn rv-btn--sm rv-btn--primary" onClick={fetchTrades}>
            搜索
          </button>
          {(filter.keyword || filter.symbol || filter.startDate || filter.endDate) && (
            <button className="rv-btn rv-btn--sm" onClick={clearFilter}>
              清除筛选
            </button>
          )}
        </div>
      </div>

      {/* Add Trade Modal */}
      {showForm && (
        <div className="rv-modal" onClick={resetForm}>
          <div className="rv-modal__content" onClick={(e) => e.stopPropagation()}>
            <div className="rv-modal__header">
              <h4 className="rv-modal__title">{editingId ? '编辑交易记录' : '新建交易记录'}</h4>
              <button className="rv-modal__close" onClick={resetForm}>
                ×
              </button>
            </div>
            <div className="rv-journal__form">
              <div className="rv-journal__form-row">
                <input
                  className="rv-input"
                  placeholder="股票名称"
                  value={form.stockName}
                  onChange={(e) => setForm({ ...form, stockName: e.target.value })}
                />
                <input
                  className="rv-input"
                  placeholder="股票代码"
                  value={form.symbol}
                  onChange={(e) => setForm({ ...form, symbol: e.target.value })}
                />
                <select
                  className="rv-select"
                  value={form.direction}
                  onChange={(e) =>
                    setForm({ ...form, direction: e.target.value as 'BUY' | 'SELL' })
                  }
                >
                  <option value="BUY">买入</option>
                  <option value="SELL">卖出</option>
                </select>
              </div>
              <div className="rv-journal__form-row">
                <input
                  className="rv-input"
                  type="number"
                  placeholder="价格"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                />
                <input
                  className="rv-input"
                  type="number"
                  placeholder="数量"
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                />
                <input
                  className="rv-input"
                  type="datetime-local"
                  value={form.tradeTime}
                  onChange={(e) => setForm({ ...form, tradeTime: e.target.value })}
                />
              </div>
              {form.direction === 'BUY' && (
                <div className="rv-journal__form-row rv-journal__form-row--tp-sl">
                  <input
                    className="rv-input rv-input--tp"
                    type="number"
                    step="0.01"
                    placeholder="止盈价 *"
                    value={form.takeProfit}
                    onChange={(e) => setForm({ ...form, takeProfit: e.target.value })}
                  />
                  <input
                    className="rv-input rv-input--sl"
                    type="number"
                    step="0.01"
                    placeholder="止损价 *"
                    value={form.stopLoss}
                    onChange={(e) => setForm({ ...form, stopLoss: e.target.value })}
                  />
                  <span className="rv-journal__form-hint">买入必须填写止盈止损</span>
                </div>
              )}
              <textarea
                className="rv-textarea"
                rows={3}
                placeholder="备注（支持多行文本）"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
              <div className="rv-journal__form-row">
                <button className="rv-btn rv-btn--primary" onClick={handleSubmit}>
                  保存
                </button>
                <button className="rv-btn" onClick={resetForm}>
                  取消
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 我的持仓 Modal */}
      {showHoldingsModal && (
        <div className="rv-modal" onClick={() => setShowHoldingsModal(false)}>
          <div
            className="rv-modal__content rv-modal__content--lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="rv-modal__header">
              <h4 className="rv-modal__title">
                我的持仓
                {filter.keyword && (
                  <span className="rv-modal__title-sub">（"{filter.keyword}" 匹配）</span>
                )}
              </h4>
              <button className="rv-modal__close" onClick={() => setShowHoldingsModal(false)}>
                ×
              </button>
            </div>
            <div className="rv-journal__holdings-body">
              {visiblePositions.length === 0 ? (
                <div className="rv-empty">
                  {filter.keyword
                    ? `没有找到包含 "${filter.keyword}" 的持仓`
                    : '当前没有持仓，买入股票后会自动显示在这里'}
                </div>
              ) : (
                <>
                  <div className="rv-journal__holdings-summary">
                    <div className="rv-journal__holdings-sum-item">
                      <span className="rv-journal__holdings-sum-label">持仓个数</span>
                      <span className="rv-journal__holdings-sum-value">
                        {visiblePositions.length}
                      </span>
                    </div>
                    <div className="rv-journal__holdings-sum-item">
                      <span className="rv-journal__holdings-sum-label">总市值（人民币）</span>
                      <span className="rv-journal__holdings-sum-value">
                        {formatTurnover(
                          visiblePositions.reduce((s, h) => {
                            const q = quotes[h.symbol.toUpperCase()];
                            const mv = holdingMarketValue(h, q?.current_price);
                            return s + (mv ?? h.totalCostCny); // 没取到实时价时 fallback 到成本
                          }, 0),
                        )}
                      </span>
                    </div>
                    <div className="rv-journal__holdings-sum-item">
                      <span className="rv-journal__holdings-sum-label">总盈亏（人民币）</span>
                      <span
                        className={`rv-journal__holdings-sum-value ${
                          visiblePositions.reduce((s, h) => {
                            const q = quotes[h.symbol.toUpperCase()];
                            const mv = holdingMarketValue(h, q?.current_price);
                            return s + ((mv ?? h.totalCostCny) - h.totalCostCny);
                          }, 0) >= 0
                            ? 'up'
                            : 'down'
                        }`}
                      >
                        {formatTurnover(
                          visiblePositions.reduce((s, h) => {
                            const q = quotes[h.symbol.toUpperCase()];
                            const mv = holdingMarketValue(h, q?.current_price);
                            return s + ((mv ?? h.totalCostCny) - h.totalCostCny);
                          }, 0),
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="rv-journal__holdings-table-wrap">
                    <table className="rv-table__el">
                      <thead>
                        <tr>
                          <th className="rv-table__th">股票</th>
                          <th className="rv-table__th">剩余股数</th>
                          <th className="rv-table__th">平均成本</th>
                          <th className="rv-table__th">现价</th>
                          <th className="rv-table__th">市值</th>
                          <th className="rv-table__th">盈亏</th>
                          <th className="rv-table__th">止损价</th>
                          <th className="rv-table__th">距止损</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visiblePositions.map((h) => {
                          const q = quotes[h.symbol.toUpperCase()];
                          const currentPrice = q?.current_price;
                          const rate = holdingRate(h);
                          const marketValue = holdingMarketValue(h, currentPrice);
                          const pnl = marketValue != null ? marketValue - h.totalCostCny : null;
                          const stop = nearestStopOf(h);
                          const stopDist =
                            stop != null && currentPrice != null && currentPrice > 0
                              ? ((currentPrice - stop) / currentPrice) * 100
                              : null;
                          const noStopLots = noStopLotsOf(h);
                          return (
                            <tr
                              key={h.symbol}
                              className="rv-table__row rv-journal__holding-row"
                              onClick={() => openHoldingDetail(h)}
                            >
                              <td className="rv-table__td">
                                <div className="rv-table__stock-info">
                                  <span className="rv-table__stock-name">
                                    {h.stockName || h.symbol}
                                    {isHkConnect(h.symbol) && (
                                      <span className="rv-tag rv-tag--hk">HKD</span>
                                    )}
                                  </span>
                                  <span className="rv-table__stock-code">{h.symbol}</span>
                                  {noStopLots > 0 && (
                                    <span className="rv-journal__partial-tag">
                                      {noStopLots} 批未设止损
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="rv-table__td rv-table__td--num">
                                {h.remainingQuantity.toLocaleString()}
                              </td>
                              <td className="rv-table__td rv-table__td--num">
                                {formatPrice(h.averageCostCny)}
                                {rate !== 1 && (
                                  <span className="rv-sub">
                                    HKD {formatPrice(h.averageCost)} × {rate.toFixed(4)}
                                  </span>
                                )}
                              </td>
                              <td className="rv-table__td rv-table__td--num">
                                {currentPrice != null ? formatPrice(currentPrice) : '-'}
                                {currentPrice != null && rate !== 1 && (
                                  <span className="rv-sub">¥{formatPrice(currentPrice * rate)}</span>
                                )}
                              </td>
                              <td className="rv-table__td rv-table__td--num">
                                {marketValue != null ? formatTurnover(marketValue) : '-'}
                              </td>
                              <td
                                className={`rv-table__td rv-table__td--num ${
                                  pnl != null
                                    ? pnl >= 0
                                      ? 'rv-table__val--up'
                                      : 'rv-table__val--down'
                                    : ''
                                }`}
                              >
                                {pnl != null ? `${pnl >= 0 ? '+' : ''}${formatTurnover(pnl)}` : '-'}
                              </td>
                              <td className="rv-table__td rv-table__td--num">
                                {stop != null ? (
                                  formatPrice(stop)
                                ) : (
                                  <span
                                    className="rv-journal__partial-tag"
                                    style={{ color: 'var(--down, #e05252)' }}
                                  >
                                    无止损
                                  </span>
                                )}
                              </td>
                              <td
                                className={`rv-table__td rv-table__td--num ${
                                  stopDist != null && stopDist < 3 ? 'rv-table__val--down' : ''
                                }`}
                              >
                                {stopDist != null ? `${stopDist.toFixed(1)}%` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 股票盈亏统计 Modal */}
      {showStatsModal && stats && (
        <div className="rv-modal" onClick={() => setShowStatsModal(false)}>
          <div
            className="rv-modal__content rv-modal__content--lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="rv-modal__header">
              <h4 className="rv-modal__title">
                股票盈亏统计
                {filter.startDate || filter.endDate ? (
                  <span className="rv-modal__title-sub">
                    {filter.startDate || '不限'} 至 {filter.endDate || '不限'}
                  </span>
                ) : null}
              </h4>
              <button className="rv-modal__close" onClick={() => setShowStatsModal(false)}>
                ×
              </button>
            </div>
            <div className="rv-journal__holdings-body">
              {(stats.perSymbol?.length ?? 0) === 0 ? (
                <div className="rv-empty">当前筛选范围内无交易记录</div>
              ) : (
                <>
                  <div className="rv-journal__stats">
                    <div className="rv-journal__stat">
                      <span className="rv-journal__stat-label">股票数量</span>
                      <span className="rv-journal__stat-val">
                        {stats.perSymbol?.length ?? 0}
                      </span>
                    </div>
                    <div className="rv-journal__stat">
                      <span className="rv-journal__stat-label">总交易笔数</span>
                      <span className="rv-journal__stat-val">{stats.totalTrades}</span>
                    </div>
                    <div className="rv-journal__stat">
                      <span className="rv-journal__stat-label">总已实现盈亏（扣手续费后）</span>
                      <span className={`rv-journal__stat-val ${stats.totalPnl >= 0 ? 'up' : 'down'}`}>
                        {stats.totalPnl >= 0 ? '+' : ''}
                        {formatTurnover(stats.totalPnl)}
                      </span>
                    </div>
                    <div className="rv-journal__stat">
                      <span className="rv-journal__stat-label">整体胜率</span>
                      <span className="rv-journal__stat-val">
                        {(stats.winRate * 100).toFixed(1)}%
                      </span>
                    </div>
                    <div className="rv-journal__stat">
                      <span className="rv-journal__stat-label">累计手续费</span>
                      <span className="rv-journal__stat-val down">
                        -
                        {formatTurnover(
                          (stats.perSymbol ?? []).reduce((s, p) => s + (p.totalFee || 0), 0),
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="rv-journal__table-wrapper">
                    <table className="rv-table__el">
                      <thead>
                        <tr>
                          <th className="rv-table__th">股票</th>
                          <th className="rv-table__th">笔数</th>
                          <th className="rv-table__th">买入</th>
                          <th className="rv-table__th">卖出</th>
                          <th className="rv-table__th">买入金额</th>
                          <th className="rv-table__th">卖出金额</th>
                          <th className="rv-table__th">总手续费</th>
                          <th className="rv-table__th">胜率</th>
                          <th className="rv-table__th">已实现盈亏（净）</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stats.perSymbol!.map((ps) => (
                          <tr key={ps.symbol} className="rv-table__row">
                            <td className="rv-table__td">
                              <div className="rv-table__stock-info">
                                <span className="rv-table__stock-name">
                                  {ps.stockName || ps.symbol}
                                </span>
                                <span className="rv-table__stock-code">{ps.symbol}</span>
                              </div>
                            </td>
                            <td className="rv-table__td rv-table__td--num">{ps.trades}</td>
                            <td className="rv-table__td rv-table__td--num rv-table__val--up">
                              {ps.buys}
                            </td>
                            <td className="rv-table__td rv-table__td--num rv-table__val--down">
                              {ps.sells}
                            </td>
                            <td className="rv-table__td rv-table__td--num">
                              {formatTurnover(ps.buyAmount)}
                            </td>
                            <td className="rv-table__td rv-table__td--num">
                              {formatTurnover(ps.sellAmount)}
                            </td>
                            <td className="rv-table__td rv-table__td--num rv-table__val--down">
                              -{formatTurnover(ps.totalFee)}
                            </td>
                            <td className="rv-table__td rv-table__td--num">
                              {ps.closed > 0
                                ? `${((ps.wins / ps.closed) * 100).toFixed(0)}%`
                                : '—'}
                            </td>
                            <td
                              className={`rv-table__td rv-table__td--num ${
                                ps.realizedPnl >= 0 ? 'rv-table__val--up' : 'rv-table__val--down'
                              }`}
                            >
                              {ps.realizedPnl >= 0 ? '+' : ''}
                              {formatTurnover(ps.realizedPnl)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p
                    className="rv-journal__detail-section-title"
                    style={{ opacity: 0.65, fontSize: 12 }}
                  >
                    口径：盈亏按 FIFO 配对卖出与买入计算，已扣除买入手续费分摊与卖出手续费（按用户自定费率）。
                    胜率为平仓批次中盈利批次的占比。
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 持仓明细 Modal */}
      {selectedHolding && (
        <div className="rv-modal" onClick={() => setSelectedHolding(null)}>
          <div
            className="rv-modal__content rv-modal__content--xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="rv-modal__header">
              <h4 className="rv-modal__title">
                <span
                  className="rv-modal__back"
                  onClick={() => setSelectedHolding(null)}
                  role="button"
                  aria-label="返回"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="15 18 9 12 15 6" />
                  </svg>
                </span>
                {selectedHolding.stockName || selectedHolding.symbol}
                <span className="rv-modal__title-sub">{selectedHolding.symbol}</span>
              </h4>
              <button className="rv-modal__close" onClick={() => setSelectedHolding(null)}>
                ×
              </button>
            </div>
            <div className="rv-journal__holdings-body">
              {/* 买入批次 */}
              <div className="rv-journal__detail-section">
                <div className="rv-journal__detail-section-title">
                  未清仓买入批次
                  <span className="rv-journal__detail-section-sub">
                    共 {lots.length} 笔，合计剩余{' '}
                    {lots.reduce((s, l) => s + l.remaining, 0).toLocaleString()} 股
                  </span>
                </div>
                {selectedHolding &&
                  (() => {
                    const rate = holdingRate(selectedHolding);
                    const labelStyle = { fontSize: 12, color: 'var(--text-dim, #999)' } as const;
                    const valueStyle = { fontSize: 20, fontWeight: 600, marginTop: 4 } as const;
                    return (
                      <div
                        style={{
                          display: 'flex',
                          gap: 28,
                          flexWrap: 'wrap',
                          alignItems: 'flex-end',
                          padding: '12px 16px',
                          marginBottom: 10,
                          background: 'var(--bg-soft, #f6f7f9)',
                          border: '1px solid var(--border, #ececec)',
                          borderRadius: 10,
                        }}
                      >
                        <div>
                          <div style={labelStyle}>摊薄持仓均价</div>
                          <div style={valueStyle}>
                            ¥{formatPrice(selectedHolding.averageCostCny)}
                            {rate !== 1 && (
                              <span style={{ fontSize: 12, color: 'var(--text-dim, #999)', marginLeft: 8 }}>
                                HKD {formatPrice(selectedHolding.averageCost)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <div style={labelStyle}>摊薄总成本</div>
                          <div style={valueStyle}>{formatTurnover(selectedHolding.totalCostCny)}</div>
                        </div>
                        <div>
                          <div style={labelStyle}>剩余股数</div>
                          <div style={valueStyle}>
                            {selectedHolding.remainingQuantity.toLocaleString()}
                          </div>
                        </div>
                        <div style={{ flex: 1, minWidth: 220 }}>
                          <span style={{ fontSize: 12, color: 'var(--text-dim, #999)', lineHeight: 1.6 }}>
                            未清仓卖出的盈亏已计入剩余持仓成本（卖亏抬升、卖盈摊低）；清仓（持仓归零）后累计重置，下次买入重新起算。
                          </span>
                        </div>
                      </div>
                    );
                  })()}
                <div className="rv-journal__holdings-table-wrap">
                  <table className="rv-table__el">
                    <thead>
                      <tr>
                        <th className="rv-table__th">买入时间</th>
                        <th className="rv-table__th">买入价</th>
                        <th className="rv-table__th">买入数量</th>
                        <th className="rv-table__th">剩余数量</th>
                        <th className="rv-table__th">止盈价</th>
                        <th className="rv-table__th">止损价</th>
                        <th className="rv-table__th">备注</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lots.map((l) => {
                        const rate = holdingRate(selectedHolding);
                        return (
                          <tr key={l.id} className="rv-table__row">
                            <td className="rv-table__td">{formatDateTime(l.tradeTime)}</td>
                            <td className="rv-table__td rv-table__td--num">
                              {formatPrice(l.price)}
                              {rate !== 1 && (
                                <span className="rv-sub">¥{formatPrice(l.price * rate)}</span>
                              )}
                            </td>
                            <td className="rv-table__td rv-table__td--num">
                              {l.quantity.toLocaleString()}
                            </td>
                            <td className="rv-table__td rv-table__td--num">
                              {l.remaining.toLocaleString()}
                              {l.remaining < l.quantity && (
                                <span className="rv-journal__partial-tag">
                                  （已卖出 {l.quantity - l.remaining}）
                                </span>
                              )}
                            </td>
                            <td className="rv-table__td rv-table__td--num">
                              {l.takeProfit != null ? formatPrice(l.takeProfit) : '-'}
                            </td>
                            <td className="rv-table__td rv-table__td--num">
                              {l.stopLoss != null ? formatPrice(l.stopLoss) : '-'}
                            </td>
                            <td className="rv-table__td rv-table__td--notes">{l.notes || '—'}</td>
                          </tr>
                        );
                      })}
                      {lots.length === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="rv-table__td"
                            style={{ textAlign: 'center', color: 'var(--text-dim, #999)' }}
                          >
                            该股票已全部清仓
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 交易记录 */}
              <div className="rv-journal__detail-section">
                <div className="rv-journal__detail-section-title">交易记录</div>
                <div className="rv-journal__holdings-table-wrap">
                  <table className="rv-table__el">
                    <thead>
                      <tr>
                        <th className="rv-table__th">时间</th>
                        <th className="rv-table__th">方向</th>
                        <th className="rv-table__th">价格</th>
                        <th className="rv-table__th">数量</th>
                        <th className="rv-table__th">金额</th>
                        <th className="rv-table__th">止盈价</th>
                        <th className="rv-table__th">止损价</th>
                        <th className="rv-table__th">备注</th>
                      </tr>
                    </thead>
                    <tbody>
                      {symbolTrades.map((t) => (
                        <tr key={t.id} className="rv-table__row">
                          <td className="rv-table__td">{formatDateTime(t.tradeTime)}</td>
                          <td
                            className={`rv-table__td ${
                              t.direction === 'BUY' ? 'rv-table__val--up' : 'rv-table__val--down'
                            }`}
                          >
                            {t.direction === 'BUY' ? '买入' : '卖出'}
                          </td>
                          <td className="rv-table__td rv-table__td--num">
                            {formatPrice(t.price)}
                            {isHkConnect(t.symbol) && t.hkdToCnyRate && (
                              <span className="rv-sub">
                                ¥{formatPrice(Number(t.price) * Number(t.hkdToCnyRate))}
                              </span>
                            )}
                          </td>
                          <td className="rv-table__td rv-table__td--num">
                            {t.quantity.toLocaleString()}
                          </td>
                          <td className="rv-table__td rv-table__td--num">
                            {formatTurnover(getCnyAmount(t))}
                            {isHkConnect(t.symbol) && t.hkdToCnyRate && (
                              <span className="rv-sub">
                                HKD {formatTurnover(Number(t.price) * t.quantity)} ×{' '}
                                {Number(t.hkdToCnyRate).toFixed(4)}
                              </span>
                            )}
                          </td>
                          <td className="rv-table__td rv-table__td--num">
                            {t.takeProfit != null ? formatPrice(t.takeProfit) : '-'}
                          </td>
                          <td className="rv-table__td rv-table__td--num">
                            {t.stopLoss != null ? formatPrice(t.stopLoss) : '-'}
                          </td>
                          <td className="rv-table__td rv-table__td--notes">{t.notes || '—'}</td>
                        </tr>
                      ))}
                      {symbolTrades.length === 0 && (
                        <tr>
                          <td
                            colSpan={8}
                            className="rv-table__td"
                            style={{ textAlign: 'center', color: 'var(--text-dim, #999)' }}
                          >
                            暂无交易记录
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Trade List */}
      {loading ? (
        <div className="rv-skeleton">加载交易记录中...</div>
      ) : trades.length === 0 ? (
        <div className="rv-empty">暂无交易记录，点击上方按钮添加</div>
      ) : (
        <div className="rv-journal__table-wrapper">
          <table className="rv-table__el">
            <thead>
              <tr>
                <th className="rv-table__th">时间</th>
                <th className="rv-table__th">股票</th>
                <th className="rv-table__th">方向</th>
                <th className="rv-table__th">价格</th>
                <th className="rv-table__th">数量</th>
                <th className="rv-table__th">金额</th>
                <th className="rv-table__th">手续费</th>
                <th className="rv-table__th">止盈价</th>
                <th className="rv-table__th">止损价</th>
                <th className="rv-table__th">备注</th>
                <th className="rv-table__th">操作</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => (
                <tr key={t.id} className="rv-table__row">
                  <td className="rv-table__td">{formatDateTime(t.tradeTime)}</td>
                  <td className="rv-table__td">
                    <div className="rv-table__stock-info">
                      <span className="rv-table__stock-name">
                        {t.stockName || t.symbol}
                        {isHkConnect(t.symbol) && (
                          <span className="rv-tag rv-tag--hk">HKD</span>
                        )}
                      </span>
                      <span className="rv-table__stock-code">{t.symbol}</span>
                    </div>
                  </td>
                  <td
                    className={`rv-table__td ${t.direction === 'BUY' ? 'rv-table__val--up' : 'rv-table__val--down'}`}
                  >
                    {t.direction === 'BUY' ? '买入' : '卖出'}
                  </td>
                  <td className="rv-table__td">
                    {formatPrice(t.price)}
                    {isHkConnect(t.symbol) && t.hkdToCnyRate && (
                      <span className="rv-sub">
                        ({formatPrice(t.price * Number(t.hkdToCnyRate))}¥)
                      </span>
                    )}
                  </td>
                  <td className="rv-table__td">{t.quantity}</td>
                  <td className="rv-table__td">
                    {formatTurnover(getCnyAmount(t))}
                    {isHkConnect(t.symbol) && t.hkdToCnyRate && (
                      <span className="rv-sub">
                        HKD {formatTurnover(Number(t.price) * t.quantity)} × {Number(t.hkdToCnyRate).toFixed(4)}{' '}
                        {t.hkdRateSource === 'statement' ? '交割单' : t.hkdRateSource === 'estimate' ? '估算' : '历史记录'}
                      </span>
                    )}
                  </td>
                  <td className="rv-table__td rv-table__td--fee">
                    {t.fee != null ? formatTurnover(t.fee) : '-'}
                    {isHkConnect(t.symbol) && t.hkdToCnyRate && (
                      <span className="rv-sub">(HKD × {Number(t.hkdToCnyRate).toFixed(4)})</span>
                    )}
                  </td>
                  <td className="rv-table__td rv-table__td--tp">
                    {t.takeProfit != null ? formatPrice(t.takeProfit) : '-'}
                  </td>
                  <td className="rv-table__td rv-table__td--sl">
                    {t.stopLoss != null ? formatPrice(t.stopLoss) : '-'}
                  </td>
                  <td className="rv-table__td rv-table__td--notes">{t.notes || '—'}</td>
                  <td className="rv-table__td">
                    <button className="rv-btn rv-btn--sm" onClick={() => setReplayTrade(t)}>回看</button>
                    <button
                      className="rv-btn rv-btn--sm rv-btn--primary"
                      onClick={() => handleEdit(t)}
                    >
                      编辑
                    </button>
                    <button
                      className="rv-btn rv-btn--sm rv-btn--danger"
                      onClick={() => handleDelete(t.id)}
                      style={{ marginLeft: '6px' }}
                    >
                      删除
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {replayTrade && <TradeReplay key={replayTrade.id} trade={replayTrade} onClose={() => setReplayTrade(null)} />}
    </div>
  );
}
