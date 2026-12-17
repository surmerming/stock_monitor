import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { apiFetch } from '../../utils/apiFetch';
import './watchlist-plan.less';

interface PlanItem {
  id: number;
  groupKey: 'buy' | 'wait' | 'avoid';
  name: string;
  symbol: string;
  styleTag: string | null;
  currentPrice: string | null;
  entryPoint: string | null;
  stopLoss: string | null;
  takeProfit: string | null;
  odds: string | null;
  position: string | null;
  note: string | null;
  dataDate: string | null;
  sortOrder: number;
}

const GROUPS: { key: PlanItem['groupKey']; label: string; hint: string }[] = [
  { key: 'buy', label: '可买', hint: '结构健康，回踩低吸正期望' },
  { key: 'wait', label: '等回踩', hint: '现价追为负期望或赔率薄' },
  { key: 'avoid', label: '不碰', hint: '抛物线末端 / 与价值风格相反' },
];

/** 从赔率文本里判断正负，用于着色：期望为正标红（中国习惯：好=红） */
function oddsTone(text: string | null): 'pos' | 'neg' | 'neutral' {
  if (!text) return 'neutral';
  if (/−|-|负|不买|−\d/.test(text)) return 'neg';
  if (/\+|\d/.test(text)) return 'pos';
  return 'neutral';
}

/**
 * 买点 / 止损 / 止盈：价位数字加粗着色，便于扫读。
 * 跳过括号内的 MA 周期、日期、百分比等非价位数字。
 */
function renderLevels(text: string | null, tone: 'entry' | 'stop' | 'take'): ReactNode {
  if (!text) return '—';

  const nodes: ReactNode[] = [];
  let plain = '';
  let depth = 0;

  const flushPlain = () => {
    if (plain) {
      nodes.push(plain);
      plain = '';
    }
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (char === '（' || char === '(') {
      depth += 1;
      plain += char;
      continue;
    }
    if (char === '）' || char === ')') {
      depth = Math.max(0, depth - 1);
      plain += char;
      continue;
    }

    if (depth === 0 && /\d/.test(char) && text[i - 1] !== '/') {
      let end = i;
      while (end < text.length && /[\d.]/.test(text[end])) end += 1;
      const raw = text.slice(i, end);
      const next = text[end];
      const isLevel = /^\d+(?:\.\d+)?$/.test(raw) && next !== '%' && next !== '日' && next !== '/';

      if (isLevel) {
        flushPlain();
        nodes.push(
          <b key={`level-${nodes.length}`} className={`wl-table__level wl-table__level--${tone}`}>
            {raw}
          </b>,
        );
      } else {
        plain += raw;
      }
      i = end - 1;
      continue;
    }

    plain += char;
  }

  flushPlain();
  return nodes;
}

export default function WatchlistPlan() {
  const [items, setItems] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchItems = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiFetch('/api/watchlist-plan');
      if (!res.ok) throw new Error('加载盯盘清单失败');
      const data = await res.json();
      setItems(Array.isArray(data.items) ? data.items : []);
      setError('');
    } catch (err: any) {
      setError(err.message || '加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  const dataDate = items.find((i) => i.dataDate)?.dataDate;

  return (
    <div className="wl-plan">
      <div className="wl-plan__head">
        <div>
          <h3 className="wl-plan__title">盯盘清单</h3>
          <div className="wl-plan__sub">
            trade-decision 逐只决策汇总 · 挂单计划
            {dataDate ? ` · 数据日期 ${dataDate}` : ''}
          </div>
        </div>
        <button className="wl-plan__refresh" onClick={() => void fetchItems()} disabled={loading}>
          {loading ? '加载中…' : '刷新'}
        </button>
      </div>

      {error && <div className="wl-plan__error">{error}</div>}

      {!loading && items.length === 0 && (
        <div className="wl-plan__empty">暂无盯盘数据。运行数据导入脚本后即可在此查看。</div>
      )}

      {GROUPS.map((group) => {
        const rows = items.filter((i) => i.groupKey === group.key);
        if (rows.length === 0) return null;
        return (
          <section key={group.key} className={`wl-group wl-group--${group.key}`}>
            <div className="wl-group__head">
              <span className="wl-group__label">{group.label}</span>
              <span className="wl-group__count">{rows.length}</span>
              <span className="wl-group__hint">{group.hint}</span>
            </div>
            <div className="wl-group__scroll">
              <table className="wl-table">
                <colgroup>
                  <col style={{ width: '11%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '16%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '12%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '17%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>标的</th>
                    <th>现价/输入</th>
                    <th>触发买点</th>
                    <th>止损</th>
                    <th>止盈</th>
                    <th>赔率(期望)</th>
                    <th>仓位</th>
                    <th>说明</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="wl-table__name">
                        <div>{row.name}</div>
                        <div className="wl-table__symbol">{row.symbol}</div>
                        {row.styleTag && <span className="wl-table__tag">{row.styleTag}</span>}
                      </td>
                      <td>{row.currentPrice || '—'}</td>
                      <td>{renderLevels(row.entryPoint, 'entry')}</td>
                      <td>{renderLevels(row.stopLoss, 'stop')}</td>
                      <td>{renderLevels(row.takeProfit, 'take')}</td>
                      <td className={`wl-table__odds wl-table__odds--${oddsTone(row.odds)}`}>
                        {row.odds || '—'}
                      </td>
                      <td>{row.position || '—'}</td>
                      <td className="wl-table__note">{row.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      <div className="wl-plan__foot">
        赔率 = p×止盈幅度 − (1−p)×止损幅度，胜率为估算值。价位基于盘中快照，下单前请复核实时行情。
      </div>
    </div>
  );
}
