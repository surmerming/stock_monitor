import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useInvestmentCases } from '../../hooks/useInvestmentCases';
import { useQuoteSSE } from '../../hooks/useQuoteSSE';
import { apiFetch } from '../../utils/apiFetch';
import { STAGES, isReviewDue, shanghaiDate, stageFor } from './model';
import './style.less';

export default function ResearchPool({
  symbols,
  watchlistError,
}: {
  symbols: string[];
  watchlistError: string;
}) {
  const { items, loading, error, refresh } = useInvestmentCases();
  const { quotes } = useQuoteSSE();
  const [holdings, setHoldings] = useState<{ symbol: string; stockName: string }[]>([]);
  const [holdingsError, setHoldingsError] = useState('');
  const [holdingsLoading, setHoldingsLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState('all');
  useEffect(() => {
    const controller = new AbortController();
    setHoldingsLoading(true);
    apiFetch('/api/trades/holdings', {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error();
        return data;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setHoldings(data);
          setHoldingsError('');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setHoldingsError('持仓读取失败，暂时无法准确分层。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setHoldingsLoading(false);
      });
    return () => controller.abort();
  }, [revision]);
  const held = new Set(holdings.map((item) => item.symbol));
  const allSymbols = [
    ...new Set([
      ...holdings.map((item) => item.symbol),
      ...items.map((item) => item.symbol),
      ...symbols,
    ]),
  ];
  const rows = allSymbols.map((symbol) => {
    const item = items.find((value) => value.symbol === symbol);
    return { symbol, item, stage: stageFor(symbol, held, item) };
  });
  const tabs = {
    all: '全部',
    holding: '持仓中',
    researching: '重点研究',
    waiting: '等待买点',
    watching: '一般关注',
  };
  const shown = rows.filter((row) => filter === 'all' || row.stage === filter);
  return (
    <section className="investment-case research-pool">
      <header>
        <div>
          <span className="investment-case__eyebrow">让每只关注的股票都有目的</span>
          <h3>我的研究池</h3>
        </div>
        <button
          onClick={() => {
            refresh();
            setRevision((value) => value + 1);
          }}
          disabled={loading || holdingsLoading}
        >
          刷新研究与持仓
        </button>
      </header>
      <p className="investment-case__hint">
        持仓由交易记录识别；其他标的在投资判断卡中设置阶段。取消行情监控后，研究内容仍保留。
      </p>
      {error || holdingsError || watchlistError ? (
        <p role="alert">{error || holdingsError || watchlistError}</p>
      ) : loading || holdingsLoading ? (
        <p>正在整理研究池…</p>
      ) : (
        <>
          <div className="research-pool__tabs">
            {Object.entries(tabs).map(([key, label]) => (
              <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {label} ·{' '}
                {key === 'all' ? rows.length : rows.filter((row) => row.stage === key).length}
              </button>
            ))}
          </div>
          <div className="research-pool__grid">
            {shown.map(({ symbol, item, stage }) => (
              <Link
                key={symbol}
                className="research-pool__card"
                to={`/stock/${encodeURIComponent(symbol)}#investment-case`}
              >
                <header>
                  <strong>
                    {quotes[symbol]?.name ||
                      holdings.find((value) => value.symbol === symbol)?.stockName ||
                      symbol}
                  </strong>
                  <span>{tabs[stage]}</span>
                </header>
                <small>
                  {symbol}
                  {!symbols.includes(symbol) ? ' · 未加入行情监控' : ''}
                </small>
                <p>
                  <b>投资逻辑</b>
                  {item?.data.thesis || '尚未记录，点击建立判断卡'}
                </p>
                <p>
                  <b>{stage === 'waiting' ? '等待条件' : '下一步验证'}</b>
                  {(stage === 'waiting' ? item?.data.entryPlan : item?.data.indicators) ||
                    '尚未记录'}
                </p>
                <p>
                  <b>事件跟进</b>
                  {item?.events?.filter((event) => event.status === 'pending').length || 0} 条待评估
                </p>
                <footer>
                  {item?.data.nextReviewDate
                    ? `${isReviewDue(item, shanghaiDate()) ? '待复查' : '下次复查'} · ${item.data.nextReviewDate}`
                    : '未安排复查'}
                  <span>查看判断卡 →</span>
                </footer>
              </Link>
            ))}
          </div>
          {!shown.length && (
            <p className="investment-case__empty">
              此分层暂无标的。打开个股页，建立判断卡并设置研究阶段。
            </p>
          )}
        </>
      )}
    </section>
  );
}
