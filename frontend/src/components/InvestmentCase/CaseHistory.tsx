import { useEffect, useState } from 'react';
import { apiFetch } from '../../utils/apiFetch';
import { CASE_FIELDS, STAGES, type InvestmentCase } from './model';
import { SCENARIOS, scenarioResult, type CaseSnapshot } from './research-model';
export default function CaseHistory({ item }: { item: InvestmentCase }) {
  const [history, setHistory] = useState<CaseSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    apiFetch(`/api/investment-cases/${encodeURIComponent(item.symbol)}/history`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.items)) throw new Error();
        return data.items;
      })
      .then((data) => {
        if (!controller.signal.aborted) {
          setHistory(data);
          setError('');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('历史判断加载失败。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [item.symbol, item.version, revision]);
  return (
    <div className="research-section">
      <h4>判断如何变化</h4>
      <p className="investment-case__hint">
        保留最近 30 次判断卡或估值变更前的快照；与当前 v{item.version}{' '}
        对照。启用此功能之前被覆盖的内容无法恢复。
      </p>
      {loading ? (
        <p>正在读取历史…</p>
      ) : error ? (
        <p role="alert">
          {error}
          <button onClick={() => setRevision((value) => value + 1)}>重试</button>
        </p>
      ) : history.length ? (
        history.map((snapshot) => (
          <details key={snapshot.version} className="research-history">
            <summary>
              v{snapshot.version} · {new Date(snapshot.savedAt).toLocaleString('zh-CN')} · 后续
              {snapshot.reason}
            </summary>
            <p>
              阶段：{STAGES[snapshot.stage]} → 当前 {STAGES[item.stage]}
            </p>
            {[...CASE_FIELDS, { key: 'nextReviewDate' as const, label: '下次复查日期' }].map(
              (field) => (
                <div key={field.key}>
                  <h4>
                    {field.label}
                    {snapshot.data[field.key] !== item.data[field.key]
                      ? ' · 已变化'
                      : ' · 与当前相同'}
                  </h4>
                  <div className="investment-case__grid">
                    <div>
                      <small>当时</small>
                      <p>{snapshot.data[field.key] || '未填写'}</p>
                    </div>
                    <div>
                      <small>当前</small>
                      <p>{item.data[field.key] || '未填写'}</p>
                    </div>
                  </div>
                </div>
              ),
            )}
            <h4>当时的估值情景</h4>
            {snapshot.valuation ? (
              <>
                <p>
                  {snapshot.valuation.asOf} · 目标日期 {snapshot.valuation.targetDate} · 参考价{' '}
                  {snapshot.valuation.referencePrice} {snapshot.valuation.currency}
                </p>
                <p>口径：{snapshot.valuation.basis}</p>
                {(Object.keys(SCENARIOS) as (keyof typeof SCENARIOS)[]).map((key) => (
                  <p key={key}>
                    {SCENARIOS[key]}：
                    {scenarioResult(snapshot.valuation!, key).target?.toFixed(2) || '—'}{' '}
                    {snapshot.valuation!.currency} ·{' '}
                    {snapshot.valuation!.scenarios[key].assumptions}
                  </p>
                ))}
              </>
            ) : (
              <p>当时未建立估值情景</p>
            )}
          </details>
        ))
      ) : (
        <p className="investment-case__empty">
          暂无历史变更。下次修改投资判断或估值情景时，会保存当前版本。
        </p>
      )}
    </div>
  );
}
