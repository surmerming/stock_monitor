import { eventAgenda, EVENT_KINDS } from '../../components/InvestmentCase/research-model';
import { useInvestmentCases } from '../../hooks/useInvestmentCases';
import { STAGES, isReviewDue } from '../../components/InvestmentCase/model';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuoteSSE } from '../../hooks/useQuoteSSE';
import { useWatchlist } from '../../hooks/useWatchlist';
import { apiFetch } from '../../utils/apiFetch';
import { DASHBOARD_INDICES } from '../../configs/dashboard';
import { buildDecisionView, quoteIssue, type Position } from './decision';
import './style.less';

interface Note {
  id: number;
  date: string;
  plan: string;
  content: string;
}
const money = (value: number) => value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
const stockLink = (symbol: string) => `/stock/${encodeURIComponent(symbol)}`;
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export default function DashboardPage() {
  const { quotes, marketStatus, connected, lastUpdate } = useQuoteSSE();
  const { symbols, loaded: watchlistLoaded, error: watchlistError } = useWatchlist();
  const research = useInvestmentCases();
  const [positions, setPositions] = useState<Position[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [positionError, setPositionError] = useState('');
  const [noteError, setNoteError] = useState('');
  const [reload, setReload] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const read = async (url: string) => {
      const response = await apiFetch(url, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      });
      if (!response.ok) throw new Error('加载失败');
      return response.json();
    };
    setLoading(true);
    Promise.allSettled([read('/api/trades/positions'), read('/api/review/notes')]).then(
      ([holdings, plans]) => {
        if (controller.signal.aborted) return;
        if (holdings.status === 'fulfilled' && Array.isArray(holdings.value)) {
          setPositions(holdings.value);
          setPositionError('');
        } else setPositionError('持仓加载失败，暂时无法判断持仓风险。');
        if (plans.status === 'fulfilled' && Array.isArray(plans.value.items)) {
          setNotes(plans.value.items);
          setNoteError('');
        } else setNoteError('计划加载失败，请重试后再编辑。');
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [reload]);

  const trading = useMemo(
    () =>
      Object.fromEntries(
        marketStatus.map((status) => [
          status.market,
          (status as typeof status & { isTrading?: boolean }).isTrading ?? status.isOpen,
        ]),
      ),
    [marketStatus],
  );
  const view = useMemo(
    () => buildDecisionView(positions, quotes, trading, now),
    [positions, quotes, trading, now],
  );
  const latestNote = [...notes]
    .filter((note) => note.date <= today())
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const heldSymbols = new Set(positions.map((position) => position.symbol));
  const watched = [...new Set([...symbols, ...research.items.map((item) => item.symbol)])].filter(
    (symbol) => !heldSymbols.has(symbol),
  );
  const upcomingEvents = research.items
    .flatMap((item) =>
      eventAgenda(item.events || [], today()).map((event) => ({ ...event, symbol: item.symbol })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const dueReviews = research.items.filter((item) => isReviewDue(item, today()));
  const indices = DASHBOARD_INDICES.filter((index) =>
    ['000001.SS', '^HSI', '^GSPC', '^IXIC', '^VIX', 'GC=F'].includes(index.symbol),
  );

  async function savePlan() {
    setSaving(true);
    setSaveError('');
    const date = today();
    const existing = notes.find((note) => note.date === date);
    try {
      const response = await apiFetch(
        existing ? `/api/review/notes/${existing.id}` : '/api/review/notes',
        {
          method: existing ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            existing ? { plan: draft.trim() } : { date, content: '', plan: draft.trim() },
          ),
        },
      );
      if (!response.ok) throw new Error('保存失败');
      const note: Note = await response.json();
      if (!note.id || !note.date) throw new Error('保存失败');
      setNotes((previous) => [note, ...previous.filter((item) => item.id !== note.id)]);
      setEditing(false);
      setSaved(true);
    } catch {
      setSaveError('计划未保存，请重试。输入内容已保留。');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="decision-dashboard">
      <header className="decision-hero">
        <div>
          <span className="decision-eyebrow">我的投资工作台</span>
          <h1>先看变化，再做决定。</h1>
          <p>检查持仓风险，回到原定计划，把注意力留给重要的事。</p>
        </div>
        <div className="decision-hero__actions">
          <span className={`decision-status ${connected ? 'is-connected' : ''}`}>
            {connected ? '行情连接正常' : '行情连接中断'}
          </span>
          <button
            onClick={() => {
              setReload((value) => value + 1);
              research.refresh();
            }}
            disabled={loading || saving || editing}
          >
            {loading ? '正在同步…' : '刷新持仓与计划'}
          </button>
          <Link to="/review?tab=journal">管理交易记录 →</Link>
        </div>
      </header>
      {!connected && (
        <div className="decision-notice" role="status">
          行情连接中断，下方价格条件仅供核对；请恢复连接后确认。
        </div>
      )}
      {positionError && (
        <div className="decision-notice" role="alert">
          {positionError} <button onClick={() => setReload((value) => value + 1)}>重试</button>
        </div>
      )}
      <section className="decision-panel">
        <div className="decision-heading">
          <div>
            <span className="decision-eyebrow">研究跟进</span>
            <h2>到期复查的投资判断</h2>
          </div>
          <Link to="/stocks">查看研究池 →</Link>
        </div>
        {research.error ? (
          <p role="alert">
            {research.error} <button onClick={research.refresh}>重试</button>
          </p>
        ) : research.loading ? (
          <p className="decision-caption">正在读取复查计划…</p>
        ) : dueReviews.length ? (
          <div className="decision-items">
            {dueReviews.map((item) => (
              <Link
                className="decision-item"
                key={item.symbol}
                to={`${stockLink(item.symbol)}#investment-case`}
              >
                <div>
                  <strong>
                    {quotes[item.symbol]?.name || item.symbol} · {item.data.nextReviewDate} 待复查
                  </strong>
                  <p>
                    {item.data.indicators ||
                      item.data.thesis ||
                      '回到投资判断卡，检查假设是否仍成立。'}
                  </p>
                </div>
                <span>→</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="decision-caption">暂无到期复查。可在个股投资判断卡中安排下一次检查日期。</p>
        )}
      </section>
      <section className="decision-panel">
        <div className="decision-heading">
          <div>
            <span className="decision-eyebrow">事件跟进</span>
            <h2>未来 7 天与待评估事件</h2>
          </div>
          <Link to="/stocks">研究池 →</Link>
        </div>
        {research.loading ? (
          <p className="decision-caption">正在读取关联事件…</p>
        ) : research.error ? (
          <p role="alert">{research.error}</p>
        ) : upcomingEvents.length ? (
          <>
            <div className="decision-items">
              {upcomingEvents.slice(0, 8).map((event) => (
                <Link
                  key={event.id}
                  className="decision-item"
                  to={`${stockLink(event.symbol)}#investment-case`}
                >
                  <div>
                    <strong>
                      {quotes[event.symbol]?.name || event.symbol} · {event.title}
                    </strong>
                    <p>
                      {EVENT_KINDS[event.kind]} · {event.date} ·{' '}
                      {event.date > today() ? '预计事件，待跟进' : '已到日期，待核实评估'}
                    </p>
                    <p>{event.action || '核对原文，评估是否需要更新投资假设。'}</p>
                  </div>
                  <span>→</span>
                </Link>
              ))}
            </div>
            {upcomingEvents.length > 8 && (
              <p className="decision-caption">
                另有 {upcomingEvents.length - 8} 条待跟进，请到研究池查看各股票事件。
              </p>
            )}
          </>
        ) : (
          <p className="decision-caption">
            暂无已关联的近期或逾期待评估事件。个股判断卡支持记录公告、财报与未来催化事件。
          </p>
        )}
      </section>
      <div className="decision-layout">
        <section className="decision-panel decision-priorities">
          <div className="decision-heading">
            <div>
              <span className="decision-eyebrow">01 / 优先检查</span>
              <h2>需要关注的事项</h2>
            </div>
            <span className="decision-count">
              {loading || positionError ? '—' : view.items.length}
            </span>
          </div>
          <p className="decision-caption">按批次价格条件与数据完整性排序，不代表交易指令。</p>
          {loading ? (
            <div className="decision-empty">正在核对持仓与报价…</div>
          ) : positionError ? (
            <div className="decision-empty">持仓不可用，不能确认是否有待处理事项。</div>
          ) : !positions.length ? (
            <div className="decision-empty">
              <h3>先建立你的持仓上下文</h3>
              <p>记录交易、买入理由和风险价格，工作台就能围绕你的投资提供提醒。</p>
              <Link to="/review?tab=journal">添加交易记录 →</Link>
            </div>
          ) : view.items.length ? (
            <div className="decision-items">
              {view.items.map((item) => (
                <Link
                  className={`decision-item priority-${item.priority}`}
                  key={item.key}
                  to={
                    item.key.endsWith('-missing') ? '/review?tab=journal' : stockLink(item.symbol)
                  }
                >
                  <span className="decision-item__marker" />
                  <div>
                    <div className="decision-item__title">
                      <strong>{item.title}</strong>
                      <span>{item.name}</span>
                    </div>
                    <p>{item.detail}</p>
                  </div>
                  <span aria-hidden="true">→</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="decision-empty">
              <h3>{connected ? '暂无价格条件触发' : '当前参考报价未触发价格条件'}</h3>
              <p>继续按计划观察。这里尚未覆盖公告、财报变化与盘中历史触价。</p>
            </div>
          )}
        </section>
        <section className="decision-panel decision-plan">
          <div className="decision-heading">
            <div>
              <span className="decision-eyebrow">02 / 回到计划</span>
              <h2>我的下一步</h2>
            </div>
            <button
              disabled={loading || !!noteError || saving}
              onClick={() => {
                setDraft(latestNote?.plan || '');
                setEditing(true);
                setSaved(false);
                setSaveError('');
              }}
            >
              写计划
            </button>
          </div>
          {noteError ? (
            <p className="decision-notice" role="alert">
              {noteError}
            </p>
          ) : loading ? (
            <p className="decision-empty">正在读取计划…</p>
          ) : editing ? (
            <div className="decision-editor">
              <label htmlFor="decision-plan">今日记录 · {today()}</label>
              <textarea
                id="decision-plan"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder={'关注什么变化？\n满足什么条件才行动？\n什么情况继续等待？'}
                rows={7}
                disabled={saving}
              />
              <div>
                <button
                  className="decision-primary"
                  onClick={savePlan}
                  disabled={saving || !draft.trim()}
                >
                  {saving ? '保存中…' : '保存计划'}
                </button>
                <button disabled={saving} onClick={() => setEditing(false)}>
                  取消
                </button>
              </div>
              {saveError && <p role="alert">{saveError}</p>}
            </div>
          ) : (
            <>
              <p className="decision-caption">
                {latestNote
                  ? `最近复盘记录 · ${latestNote.date}（请确认仍适用）`
                  : '把行动条件写在行情变化之前。'}
              </p>
              <div className="decision-plan__text">
                {latestNote?.plan?.trim() ||
                  '还没有行动计划。可以先写下：关注的标的、需要验证的假设，以及买入或退出的条件。'}
              </div>
              {saved && <p role="status">计划已保存到复盘记录。</p>}
              <Link to="/review?tab=calendar">查看历史复盘 →</Link>
            </>
          )}
          <div className="decision-principle">条件没有满足，继续等待也是一个决定。</div>
        </section>
      </div>
      <section className="decision-panel">
        <div className="decision-heading">
          <div>
            <span className="decision-eyebrow">03 / 我的持仓</span>
            <h2>先了解自己承担的风险</h2>
          </div>
          <Link to="/review?tab=journal">持仓与批次 →</Link>
        </div>
        <p className="decision-caption">
          按原币种展示已记录持仓，不含现金、手续费及汇率换算；浮盈亏基于剩余批次成本。
          {view.unvalued > 0 && ` ${view.unvalued} 只持仓因报价或币种缺失未计入汇总。`}
        </p>
        {!loading && !positionError && (
          <>
            <div className="decision-summary">
              {view.groups.map((group) => (
                <div className="decision-metric" key={group.currency}>
                  <span>{group.currency} · 已计价持仓市值</span>
                  <strong>{money(group.value)}</strong>
                  <span>
                    浮盈亏{' '}
                    <b className={group.pnl >= 0 ? 'price-up' : 'price-down'}>
                      {group.pnl >= 0 ? '+' : ''}
                      {money(group.pnl)}
                    </b>
                  </span>
                  <small>
                    {group.largestName} 占本币种已计价市值{' '}
                    {group.value > 0 ? ((group.largest / group.value) * 100).toFixed(1) : '0'}% ·{' '}
                    {group.count} 只
                  </small>
                </div>
              ))}
            </div>
            {positions.length ? (
              <div className="decision-table-wrap">
                <table className="decision-table">
                  <thead>
                    <tr>
                      <th>持仓 / 最近买入备注</th>
                      <th>参考报价</th>
                      <th>浮盈亏</th>
                      <th>距最高批次止损价</th>
                      <th>下一步</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.rows.map((row) => (
                      <tr key={row.symbol}>
                        <td>
                          <Link to={stockLink(row.symbol)}>{row.stockName || row.symbol}</Link>
                          <small>{row.symbol}</small>
                          <p
                            className="decision-thesis"
                            title={
                              research.items.find((item) => item.symbol === row.symbol)?.data
                                .thesis || row.latestNote
                            }
                          >
                            {research.items.find((item) => item.symbol === row.symbol)?.data
                              .thesis ||
                              row.latestNote ||
                              '尚未记录买入理由'}
                          </p>
                        </td>
                        <td>
                          {row.price == null ? '—' : money(row.price)}
                          <small>{row.quote?.currency || '币种待确认'}</small>
                          <small>
                            {row.issue ||
                              (row.quote?.timestamp
                                ? `获取于 ${new Date(row.quote.timestamp).toLocaleString('zh-CN', { hour12: false })}`
                                : '')}
                          </small>
                        </td>
                        <td
                          className={
                            row.pnl != null ? (row.pnl >= 0 ? 'price-up' : 'price-down') : ''
                          }
                        >
                          {row.pnl == null ? '—' : `${row.pnl >= 0 ? '+' : ''}${money(row.pnl)}`}
                          <small>
                            {row.pnl != null && row.totalCost > 0
                              ? `${((row.pnl / row.totalCost) * 100).toFixed(2)}%`
                              : '—'}
                          </small>
                        </td>
                        <td>
                          {row.distance == null ? '—' : `${row.distance.toFixed(1)}%`}
                          <small>
                            {row.stop == null ? '未设置参考价' : `参考价 ${money(row.stop)}`}
                          </small>
                        </td>
                        <td>
                          <Link to="/review?tab=journal">核对计划 →</Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="decision-empty">暂无已记录持仓。你仍可以在下方查看自选和市场背景。</p>
            )}
          </>
        )}
        {(loading || positionError) && (
          <p className="decision-empty">{loading ? '正在加载持仓…' : '持仓数据暂不可用'}</p>
        )}
      </section>
      <div className="decision-layout decision-secondary">
        <section className="decision-panel">
          <div className="decision-heading">
            <div>
              <span className="decision-eyebrow">04 / 继续研究</span>
              <h2>研究与等待中的标的</h2>
            </div>
            <Link to="/stocks">管理研究池 →</Link>
          </div>
          <p className="decision-caption">
            阶段来自投资判断卡；等待条件需要自行核实，系统不会自动判断文字条件已满足。
          </p>
          <div className="decision-watchlist">
            {watched.slice(0, 8).map((symbol) => {
              const investmentCase = research.items.find((item) => item.symbol === symbol);
              const quote = quotes[symbol];
              const issue = quoteIssue(quote, !!trading[quote?.market], now);
              return (
                <Link key={symbol} to={stockLink(symbol)}>
                  <div>
                    <strong>{quote?.name || symbol}</strong>
                    <small>
                      {symbol} ·{' '}
                      {research.loading || research.error || loading || positionError
                        ? '阶段待确认'
                        : STAGES[investmentCase?.stage ?? 'watching']}
                    </small>
                    <small>
                      {investmentCase?.stage === 'waiting'
                        ? investmentCase.data.entryPlan
                        : investmentCase?.data.thesis || '尚未建立投资判断'}
                    </small>
                  </div>
                  <span
                    className={
                      !issue ? (quote.change_percent >= 0 ? 'price-up' : 'price-down') : ''
                    }
                  >
                    {issue
                      ? '待更新'
                      : `${quote.change_percent >= 0 ? '+' : ''}${quote.change_percent.toFixed(2)}%`}
                  </span>
                </Link>
              );
            })}
          </div>
          {!watched.length && (
            <p className="decision-empty">
              {watchlistError ||
                (watchlistLoaded
                  ? '暂无持仓之外的自选，可到个股页添加关注标的。'
                  : '正在读取自选…')}
            </p>
          )}
          {watched.length > 8 && <Link to="/stocks">查看其余 {watched.length - 8} 只 →</Link>}
        </section>
        <section className="decision-panel">
          <div className="decision-heading">
            <div>
              <span className="decision-eyebrow">05 / 市场背景</span>
              <h2>保持必要的全局视角</h2>
            </div>
            <Link to="/market">大盘详情 →</Link>
          </div>
          <div className="decision-market">
            {indices.map((index) => {
              const quote = quotes[index.symbol];
              const issue = quoteIssue(quote, !!trading[index.market], now);
              return (
                <div key={index.symbol}>
                  <span>{index.name}</span>
                  <strong>{issue ? '—' : money(quote.current_price)}</strong>
                  <small
                    className={
                      !issue ? (quote.change_percent >= 0 ? 'price-up' : 'price-down') : ''
                    }
                  >
                    {issue ||
                      `${quote.change_percent >= 0 ? '+' : ''}${quote.change_percent.toFixed(2)}%`}
                  </small>
                </div>
              );
            })}
          </div>
          <p className="decision-caption">市场涨跌是背景信息，是否行动仍回到持仓与计划。</p>
        </section>
      </div>
      <footer className="decision-footer">
        {lastUpdate
          ? `行情流更新于 ${lastUpdate.toLocaleString('zh-CN', { hour12: false })}`
          : '等待行情快照'}{' '}
        · 报价获取时间不等于交易所成交时间
      </footer>
    </div>
  );
}
