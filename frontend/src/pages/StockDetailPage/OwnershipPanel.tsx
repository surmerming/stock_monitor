import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/apiFetch';

interface HolderPeriod {
  date: string;
  published: string | null;
  totalShares: number | null;
  holders: {
    rank: number;
    name: string;
    shares: number | null;
    percentage: number | null;
    change: string;
  }[];
}

interface SecOwnership {
  status: 'ready' | 'unavailable';
  filings: {
    accession: string;
    form: string;
    date: string;
    reportDate: string | null;
    acceptedAt: string | null;
    category: 'beneficial' | 'insider';
    url: string;
  }[];
}

interface HongKongOwnership {
  status: 'ready' | 'unavailable';
  reportDate: string | null;
  availableDates?: string[];
  sourceUrl: string;
  rows: {
    id: string;
    name: string;
    shareClass: string;
    nature: string;
    category: string;
    direct: string | null;
    noticeDate: string | null;
    shares: number | null;
    directShares: number | null;
    percent: number | null;
  }[];
}

interface Ownership {
  sec?: SecOwnership;
  hk?: HongKongOwnership;
  supported: boolean;
  pledgeSupported: boolean;
  missing: string[];
  searchUrl: string | null;
  holders: HolderPeriod[];
  floating: HolderPeriod[];
  snapshots: {
    date: string;
    percentage: number | null;
    balanceShares: number | null;
    contracts: number | null;
  }[];
  events: {
    id: string;
    holder: string;
    controlling: boolean;
    announced: string | null;
    start: string | null;
    released: string | null;
    status: string;
    shares: number | null;
    holderPercentage: number | null;
    totalPercentage: number | null;
  }[];
}

const shares = (value: number | null) => (value == null ? '—' : value.toLocaleString('zh-CN'));
const percent = (value: number | null) => (value == null ? '—' : `${value.toFixed(2)}%`);

export default function OwnershipPanel({ symbol }: { symbol: string }) {
  const [data, setData] = useState<Ownership | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'holders' | 'floating' | 'pledges'>('holders');
  const [date, setDate] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    apiFetch(`/api/stock/${encodeURIComponent(symbol)}/ownership`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (!controller.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [symbol]);

  if (!loading && data && !data.supported && !data.searchUrl) return null;
  const periods = data && tab !== 'pledges' ? data[tab] : [];
  const period = periods.find((item) => item.date === date) ?? periods[0];
  return (
    <section className="fin-panel stock-ownership">
      <div className="fin-panel__header">
        <h3 className="fin-panel__title">
          {data?.sec ? '美股权益披露' : data?.hk ? '港股董事及股东权益' : '股东与质押'}
        </h3>
        {data?.searchUrl && (
          <a className="fin-panel__source" href={data.searchUrl} target="_blank" rel="noreferrer">
            {data.hk
              ? '港交所个股查询'
              : data.sec
                ? 'SEC EDGAR'
                : data.supported
                  ? '东财质押明细'
                  : '官方披露查询'}
          </a>
        )}
      </div>
      {loading && <div className="fin-panel__empty">正在获取股东与质押数据…</div>}
      {!loading && !data && <div className="fin-panel__empty">股东与质押数据暂未获取</div>}
      {data?.sec && <SecFilings data={data.sec} />}
      {data?.hk && (
        <>
          <HongKongFilings data={data.hk} symbol={symbol} />
          <HongKongPledges key={symbol} symbol={symbol} />
        </>
      )}
      {data && !data.sec && !data.hk && !data.supported && (
        <p className="fin-panel__source">
          {symbol.toUpperCase().startsWith('HK')
            ? '港股可在披露易按股份类别查询权益披露。'
            : '美股可在 EDGAR 查询 Schedule 13D/G 等股权申报。'}
        </p>
      )}
      {data?.supported && (
        <>
          <div className="fin-panel__sheet-tabs">
            {(
              [
                ['holders', '十大股东'],
                ['floating', '十大流通股东'],
                ['pledges', '质押'],
              ] as const
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={`fin-panel__sheet-btn ${tab === key ? 'fin-panel__sheet-btn--active' : ''}`}
                onClick={() => {
                  setTab(key);
                  setDate('');
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {!!data.missing.length && (
            <p className="fin-panel__source">暂未获取 {data.missing.join('、')}</p>
          )}
          {tab === 'pledges' ? (
            <Pledges data={data} />
          ) : period ? (
            <>
              <div className="stock-ownership__period">
                <label>
                  报告期{' '}
                  <select value={period.date} onChange={(event) => setDate(event.target.value)}>
                    {periods.map((item) => (
                      <option key={item.date}>{item.date}</option>
                    ))}
                  </select>
                </label>
                <span className="fin-panel__source">
                  {tab === 'holders'
                    ? `分母为总股本${period.totalShares == null ? '' : ' ' + shares(period.totalShares) + ' 股'}`
                    : '分母为相应流通股本'}
                  {period.published && ` · 披露 ${period.published}`} · 东方财富
                </span>
              </div>
              <div className="fin-panel__table-wrap">
                <table className="fin-panel__table">
                  <thead>
                    <tr>
                      {['排名', '股东名称', '持股数（股）', '持股占比', '较上期'].map((label) => (
                        <th className="fin-panel__th" key={label}>
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {period.holders.map((holder) => (
                      <tr key={`${holder.rank}-${holder.name}`}>
                        <td className="fin-panel__td">{holder.rank}</td>
                        <td className="fin-panel__td fin-panel__td--label">{holder.name}</td>
                        <td className="fin-panel__td">{shares(holder.shares)}</td>
                        <td className="fin-panel__td">{percent(holder.percentage)}</td>
                        <td className="fin-panel__td">{holder.change || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="fin-panel__empty">暂无可显示的股东记录</div>
          )}
        </>
      )}
    </section>
  );
}

function HongKongFilings({ data, symbol }: { data: HongKongOwnership; symbol: string }) {
  const [shareClass, setShareClass] = useState('');
  const [selected, setSelected] = useState('');
  const [loaded, setLoaded] = useState<{ date: string; data: HongKongOwnership | null } | null>(
    null,
  );
  const isLatest = !selected || selected === data.reportDate;
  const report = isLatest ? data : loaded?.date === selected ? loaded.data : null;
  const loading = !isLatest && loaded?.date !== selected;
  const rows = report?.rows ?? [];
  const classes = [...new Set(rows.map((row) => row.shareClass).filter(Boolean))];
  const shown = shareClass ? rows.filter((row) => row.shareClass === shareClass) : rows;
  const periodEnd = selected || data.reportDate;
  const code = /^HK(\d{4,5})$/i.exec(symbol)?.[1].padStart(5, '0');
  let officialPeriodUrl: string | null = null;
  if (code && periodEnd) {
    const end = new Date(`${periodEnd}T00:00:00Z`);
    const start = new Date(end.getTime());
    start.setUTCDate(start.getUTCDate() - 365);
    const format = (day: Date) => day.toISOString().slice(0, 10).split('-').reverse().join('/');
    const params = new URLSearchParams({
      sa1: 'cl',
      scsd: format(start),
      sced: format(end),
      sc: code,
      src: 'MAIN',
      lang: 'EN',
      g_lang: 'en',
    });
    officialPeriodUrl = `https://di.hkex.com.hk/di/NSSrchCorpList.aspx?${params}`;
  }

  useEffect(() => {
    if (isLatest) return;
    const controller = new AbortController();
    apiFetch(
      `/api/stock/${encodeURIComponent(symbol)}/ownership?date=${encodeURIComponent(selected)}`,
      { signal: controller.signal },
    )
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (!controller.signal.aborted) setLoaded({ date: selected, data: result?.hk ?? null });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ date: selected, data: null });
      });
    return () => controller.abort();
  }, [isLatest, selected, symbol]);

  return (
    <>
      <div className="stock-ownership__period">
        <span className="fin-panel__source">
          {report?.reportDate && `截至 ${report.reportDate} · `}
          <a href={data.sourceUrl} target="_blank" rel="noreferrer">
            东方财富港股 F10
          </a>
        </span>
        {(data.availableDates?.length ?? 0) > 1 && (
          <label>
            报告期{' '}
            <select
              value={selected || data.reportDate || ''}
              onChange={(event) => {
                setShareClass('');
                setSelected(event.target.value);
              }}
            >
              {data.availableDates?.map((period) => (
                <option key={period}>{period}</option>
              ))}
            </select>
          </label>
        )}
        {classes.length > 1 && (
          <label>
            股份类别{' '}
            <select value={shareClass} onChange={(event) => setShareClass(event.target.value)}>
              <option value="">全部类别</option>
              {classes.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="fin-panel__source">
        权益比例按来源所列股份类别展示。直接与间接权益可能重复，逐条列示。
        {officialPeriodUrl && (
          <>
            {' '}
            <a href={officialPeriodUrl} target="_blank" rel="noreferrer">
              港交所申报（截至报告期的近一年）
            </a>
          </>
        )}
      </p>
      {loading ? (
        <div className="fin-panel__empty" role="status">
          正在获取所选报告期…
        </div>
      ) : !report || report.status === 'unavailable' ? (
        <div className="fin-panel__empty" role="status">
          权益快照暂未获取，可通过官方披露查询。
        </div>
      ) : !shown.length ? (
        <div className="fin-panel__empty" role="status">
          暂无权益记录
        </div>
      ) : (
        <div className="fin-panel__table-wrap">
          <table className="fin-panel__table">
            <thead>
              <tr>
                {[
                  '权益人',
                  '身份',
                  '股份类别',
                  '权益股份（股）',
                  '披露占比',
                  '直接持股（股）',
                  '权益性质',
                  '披露日期',
                ].map((label) => (
                  <th key={label} className="fin-panel__th" scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.id}>
                  <td className="fin-panel__td fin-panel__td--label">{row.name}</td>
                  <td className="fin-panel__td">
                    {[row.category, row.direct === '直接' ? '含直接持股' : row.direct]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </td>
                  <td className="fin-panel__td">{row.shareClass || '—'}</td>
                  <td className="fin-panel__td">{shares(row.shares)}</td>
                  <td className="fin-panel__td">{percent(row.percent)}</td>
                  <td className="fin-panel__td">{shares(row.directShares)}</td>
                  <td className="fin-panel__td">{row.nature || '—'}</td>
                  <td className="fin-panel__td">{row.noticeDate || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function SecFilings({ data }: { data: SecOwnership }) {
  const [category, setCategory] = useState<'beneficial' | 'insider'>('beneficial');
  const items = data.filings.filter((row) => row.category === category);
  return (
    <>
      <div className="fin-panel__sheet-tabs" role="group" aria-label="权益披露类型">
        <button
          type="button"
          aria-pressed={category === 'beneficial'}
          className={`fin-panel__sheet-btn ${category === 'beneficial' ? 'fin-panel__sheet-btn--active' : ''}`}
          onClick={() => setCategory('beneficial')}
        >
          实益持股 · 13D/G
        </button>
        <button
          type="button"
          aria-pressed={category === 'insider'}
          className={`fin-panel__sheet-btn ${category === 'insider' ? 'fin-panel__sheet-btn--active' : ''}`}
          onClick={() => setCategory('insider')}
        >
          内部人 · Forms 3/4/5
        </button>
      </div>
      <p className="fin-panel__source">
        {category === 'beneficial'
          ? '按发行人列近期实益持股申报，持股数和比例请查看原文。'
          : '列内部人持股及变动申报，交易性质和数量请查看原文。'}{' '}
        每类最多 20 条，修订表单保留原表单标识。
      </p>
      {data.status === 'unavailable' ? (
        <div className="fin-panel__empty" role="status">
          SEC 申报暂未获取，可通过上方链接查询。
        </div>
      ) : items.length === 0 ? (
        <div className="fin-panel__empty" role="status">
          近期申报中暂无此类记录
        </div>
      ) : (
        <div className="fin-panel__table-wrap">
          <table className="fin-panel__table">
            <thead>
              <tr>
                {['表单', '报告日期', '披露日期', 'SEC 接收时间（北京时间）', '原文'].map(
                  (label) => (
                    <th key={label} className="fin-panel__th" scope="col">
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.accession}>
                  <td className="fin-panel__td">{row.form}</td>
                  <td className="fin-panel__td">{row.reportDate ?? '—'}</td>
                  <td className="fin-panel__td">{row.date}</td>
                  <td className="fin-panel__td">
                    {row.acceptedAt
                      ? new Date(row.acceptedAt).toLocaleString('zh-CN', {
                          timeZone: 'Asia/Shanghai',
                          hour12: false,
                        })
                      : '—'}
                  </td>
                  <td className="fin-panel__td">
                    <a
                      href={row.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`打开 ${row.date} ${row.form} 的 SEC 原文`}
                    >
                      查看申报
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

interface HongKongPledgeReport {
  status: 'ready' | 'unavailable';
  searchUrl: string;
  nextPage?: number | null;
  scanned?: number | null;
  total?: number | null;
  events: {
    id: string;
    holder: string;
    date: string;
    reason: string;
    code: string;
    shares: number | null;
    url: string;
  }[];
}

function HongKongPledges({ symbol }: { symbol: string }) {
  const [report, setReport] = useState<HongKongPledgeReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function load(page: number) {
    setLoading(true);
    setFailed(false);
    try {
      const response = await apiFetch(
        `/api/stock/${encodeURIComponent(symbol)}/ownership/pledges?page=${page}`,
      );
      if (!response.ok) throw new Error('Pledge disclosures unavailable');
      const result: HongKongPledgeReport = await response.json();
      if (result.status !== 'ready') {
        if (page === 1) setReport(result);
        setFailed(true);
        return;
      }
      setReport((current) => ({
        ...result,
        events: [
          ...new Map(
            [...(current?.events ?? []), ...result.events].map((event) => [event.id, event]),
          ).values(),
        ],
      }));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section>
      <h4 className="stock-ownership__section">股份质押相关申报</h4>
      <p className="fin-panel__source">从港交所近一年权益申报中逐页筛选股份担保事件。</p>
      {report && (
        <a className="fin-panel__source" href={report.searchUrl} target="_blank" rel="noreferrer">
          港交所完整查询
        </a>
      )}
      {(!report || report.status === 'unavailable' || report.nextPage) && (
        <button
          type="button"
          onClick={() => void load(report?.nextPage ?? 1)}
          disabled={loading}
          className="fin-panel__sheet-btn"
        >
          {failed ? '重试' : report?.nextPage ? '继续查阅下一页' : '加载质押申报'}
        </button>
      )}
      {loading && (
        <div role="status" className="fin-panel__empty">
          正在获取港交所申报…
        </div>
      )}
      {failed && (
        <div role="status" className="fin-panel__empty">
          港交所申报暂未获取
        </div>
      )}
      {report?.scanned != null && report.total != null && (
        <p role="status" className="fin-panel__source">
          已查阅 {report.scanned} / {report.total} 份申报
        </p>
      )}
      {report?.status === 'ready' &&
        (report.events.length ? (
          <div className="fin-panel__table-wrap">
            <table className="fin-panel__table">
              <thead>
                <tr>
                  {['事件日', '申报人', '事项', '涉及股份（股）', '原文'].map((label) => (
                    <th key={label} className="fin-panel__th">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.events.map((event) => (
                  <tr key={event.id}>
                    <td className="fin-panel__td">{event.date}</td>
                    <td className="fin-panel__td fin-panel__td--label">{event.holder}</td>
                    <td className="fin-panel__td">
                      {event.reason}（{event.code}）
                    </td>
                    <td className="fin-panel__td">{shares(event.shares)}</td>
                    <td className="fin-panel__td">
                      <a href={event.url} target="_blank" rel="noreferrer">
                        查看申报
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div role="status" className="fin-panel__empty">
            已查阅的申报中暂无担保事项
          </div>
        ))}
    </section>
  );
}

function Pledges({ data }: { data: Ownership }) {
  if (!data.pledgeSupported)
    return <div className="fin-panel__empty">该市场暂无适用的质押统计</div>;
  return (
    <>
      <h4 className="stock-ownership__section">公司质押存量</h4>
      {data.snapshots.length ? (
        <div className="fin-panel__table-wrap">
          <table className="fin-panel__table">
            <thead>
              <tr>
                {['统计日', '质押余额（股）', '占公司总股本', '笔数'].map((label) => (
                  <th key={label} className="fin-panel__th">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.snapshots.map((item) => (
                <tr key={item.date}>
                  {[
                    item.date,
                    shares(item.balanceShares),
                    percent(item.percentage),
                    shares(item.contracts),
                  ].map((value, index) => (
                    <td key={index} className="fin-panel__td">
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="fin-panel__source">暂无可用存量记录</p>
      )}
      <h4 className="stock-ownership__section">重要股东质押明细</h4>
      {data.events.length ? (
        <div className="fin-panel__table-wrap">
          <table className="fin-panel__table">
            <thead>
              <tr>
                {[
                  '公告日',
                  '股东',
                  '质押股份（股）',
                  '占该股东持股',
                  '占公司总股本',
                  '质押起始',
                  '实际解押',
                  '状态',
                ].map((label) => (
                  <th key={label} className="fin-panel__th">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.events.map((item) => (
                <tr key={item.id}>
                  {[
                    item.announced,
                    item.holder + (item.controlling ? ' · 控股股东' : ''),
                    shares(item.shares),
                    percent(item.holderPercentage),
                    percent(item.totalPercentage),
                    item.start,
                    item.released,
                    item.status,
                  ].map((value, index) => (
                    <td
                      key={index}
                      className={`fin-panel__td ${index === 1 ? 'fin-panel__td--label' : ''}`}
                    >
                      {value || '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="fin-panel__source">暂无可用股东质押明细</p>
      )}
    </>
  );
}
