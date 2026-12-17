import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../utils/apiFetch';

interface Disclosure {
  id: string;
  date: string;
  title: string;
  url: string;
  source: string;
  category: string;
  symbol?: string;
  name?: string;
  held?: boolean;
}

interface Feed {
  items: Disclosure[];
  status?: 'ready' | 'unavailable' | 'manual' | 'unsupported';
  searchUrl?: string;
  checked?: number;
  total?: number;
  limit?: number;
  manual?: string[];
  unavailable?: string[];
}

export default function Disclosures({
  symbol,
  refresh = 0,
}: {
  symbol?: string;
  refresh?: number;
}) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;
    const endpoint = '/api/review/disclosures' + (symbol ? '/' + encodeURIComponent(symbol) : '');
    apiFetch(endpoint)
      .then((response) => {
        if (!response.ok) throw new Error('Disclosure feed unavailable');
        return response.json();
      })
      .then((result) => {
        if (cancelled) return;
        setFeed(result);
        setState('ready');
      })
      .catch(() => {
        if (!cancelled) setState('error');
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, refresh]);

  return (
    <section className="rv-market__card rv-disclosures">
      <h4 className="rv-market__card-title">{symbol ? '近期重点披露' : '持仓与自选重点披露'}</h4>
      {state === 'loading' && <p className="rv-sub">正在查询公告…</p>}
      {state === 'error' && <p className="rv-sub">披露暂不可用，可刷新重试。</p>}
      {state === 'ready' && feed && (
        <>
          {!symbol && (
            <p className="rv-sub">
              近 14 日 · 成功获取 {feed.checked ?? 0} 只 · 持仓与自选共 {feed.total ?? 0} 只
              {feed.limit && ` · 每次最多查询 ${feed.limit} 只`}
              {!!feed.unavailable?.length && ` · ${feed.unavailable.length} 只暂未获取`}
            </p>
          )}
          {feed.searchUrl && (
            <p className="rv-sub">
              港股请按代码查询{' '}
              <a href={feed.searchUrl} target="_blank" rel="noreferrer">
                港交所披露易
              </a>
            </p>
          )}
          {!!feed.manual?.length && (
            <p className="rv-sub">
              港股 {feed.manual.length} 只 ·{' '}
              <a href="https://www.hkexnews.hk/" target="_blank" rel="noreferrer">
                披露易查询
              </a>
            </p>
          )}
          {feed.status === 'unavailable' && <p className="rv-sub">该标的披露暂未获取。</p>}
          {feed.status === 'unsupported' && <p className="rv-sub">该标的暂无适用公告来源。</p>}
          {!feed.items.length && (feed.status === 'ready' || !!feed.checked) && (
            <p className="rv-sub">近 14 日未获取到符合条件的重点披露。</p>
          )}
          <ul className="rv-disclosures__list">
            {feed.items.map((item) => (
              <li key={item.id}>
                <a
                  className="rv-disclosures__title"
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {item.title}
                </a>
                <div className="rv-disclosures__meta">
                  <time dateTime={item.date}>{item.date}</time>
                  <span>
                    {item.source} · {item.category}
                  </span>
                  {item.symbol && (
                    <Link to={`/stock/${encodeURIComponent(item.symbol)}`}>
                      {item.name} · {item.held ? '持仓' : '自选'}
                    </Link>
                  )}
                  <span>影响待评估</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
