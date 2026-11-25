import { useState } from 'react';
import type { QuoteData } from '../../types';
import { shanghaiDate, type InvestmentCase } from './model';
import { SCENARIOS, scenarioResult, type ValuationPlan } from './research-model';

export interface ResearchPanelProps {
  item: InvestmentCase;
  mutate: (symbol: string, path: string, body: unknown, method?: string) => Promise<InvestmentCase>;
  onEditing: (editing: boolean) => void;
}
const fmt = (value: number | null) =>
  value == null || !Number.isFinite(value)
    ? '—'
    : value.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
function emptyPlan(): ValuationPlan {
  const row = () => ({ eps: null, multiple: null, target: null, assumptions: '' });
  return {
    method: 'pe',
    currency: '',
    asOf: shanghaiDate(),
    targetDate: '',
    referencePrice: 0,
    referenceDate: shanghaiDate(),
    referenceSource: '',
    basis: '',
    scenarios: { bear: row(), base: row(), bull: row() },
  };
}
export default function ValuationPanel({
  item,
  mutate,
  onEditing,
  quote,
  quoteIssue,
}: ResearchPanelProps & { quote?: QuoteData; quoteIssue: string | null }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(emptyPlan);
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const plan = editing ? draft : item.valuation;
  const currencyMismatch =
    !!draft.currency && !!quote?.currency && draft.currency !== quote.currency;
  function edit() {
    setDraft(item.valuation ? structuredClone(item.valuation) : emptyPlan());
    setVersion(item.version);
    setEditing(true);
    onEditing(true);
    setMessage('');
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      await mutate(item.symbol, 'valuation', { version, valuation: draft });
      setEditing(false);
      onEditing(false);
      setMessage('估值情景已保存，上一版假设可在历史中查看。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }
  const rows = Object.entries(SCENARIOS) as [keyof typeof SCENARIOS, string][];
  return (
    <div className="research-section">
      <div className="research-section__heading">
        <h4>我的估值情景</h4>
        {!editing && <button onClick={edit}>{plan ? '编辑估值情景' : '建立估值情景'}</button>}
      </div>
      <p className="investment-case__hint">
        估值来自你填写的假设。PE
        法仅适用于正盈利；亏损企业或其他估值方法可使用“直接输入情景价格”。情景涨跌空间不含分红、费用和汇率变化，不是收益预测。
      </p>
      {editing && (
        <form onSubmit={submit} className="valuation-form">
          <fieldset disabled={saving}>
            <div className="investment-case__controls">
              <label>
                估值方法
                <select
                  name="valuationMethod"
                  value={draft.method}
                  onChange={(e) =>
                    setDraft({ ...draft, method: e.target.value as ValuationPlan['method'] })
                  }
                >
                  <option value="pe">每股盈利 × 目标 PE</option>
                  <option value="manual">直接输入情景价格</option>
                </select>
              </label>
              <label>
                交易币种
                <input
                  name="valuationCurrency"
                  required
                  maxLength={3}
                  pattern="[A-Za-z]{3}"
                  placeholder="CNY / HKD / USD"
                  value={draft.currency}
                  onChange={(e) => setDraft({ ...draft, currency: e.target.value.toUpperCase() })}
                />
              </label>
              <label>
                估值日期
                <input
                  name="valuationAsOf"
                  required
                  type="date"
                  value={draft.asOf}
                  onChange={(e) => setDraft({ ...draft, asOf: e.target.value })}
                />
              </label>
              <label>
                共同目标日期
                <input
                  name="valuationTargetDate"
                  required
                  type="date"
                  value={draft.targetDate}
                  onChange={(e) => setDraft({ ...draft, targetDate: e.target.value })}
                />
              </label>
              <label>
                参考价格
                <input
                  name="referencePrice"
                  required
                  type="number"
                  min="0.000001"
                  step="any"
                  value={draft.referencePrice || ''}
                  onChange={(e) => setDraft({ ...draft, referencePrice: Number(e.target.value) })}
                />
              </label>
              <label>
                参考价格日期
                <input
                  name="referenceDate"
                  required
                  type="date"
                  value={draft.referenceDate}
                  onChange={(e) => setDraft({ ...draft, referenceDate: e.target.value })}
                />
              </label>
            </div>
            <button
              type="button"
              disabled={!!quoteIssue || !quote?.currency || currencyMismatch}
              onClick={() => {
                if (quote)
                  setDraft({
                    ...draft,
                    referencePrice: quote.current_price,
                    currency: quote.currency,
                    referenceDate: shanghaiDate(new Date(quote.timestamp)),
                    referenceSource: `行情快照；获取于 ${quote.timestamp}（获取时间非成交时间）`,
                  });
              }}
            >
              采用当前有效行情快照
            </button>
            {currencyMismatch && (
              <p className="investment-case__hint">
                行情币种与当前估值币种不同。请先核对并换算全部每股假设，再引用行情；系统不自动换汇。
              </p>
            )}
            {quoteIssue && (
              <p className="investment-case__hint">{quoteIssue}，可手动填写并注明来源。</p>
            )}
            <label>
              参考价格来源
              <input
                name="referenceSource"
                required
                maxLength={500}
                value={draft.referenceSource}
                onChange={(e) => setDraft({ ...draft, referenceSource: e.target.value })}
              />
            </label>
            <label>
              计算口径与周期
              <textarea
                name="valuationBasis"
                required
                maxLength={1000}
                rows={2}
                placeholder="例如：目标年度稀释 EPS，已换算为交易币种，与报价的每股 / ADR 口径一致；或说明直接价格的推导方法。"
                value={draft.basis}
                onChange={(e) => setDraft({ ...draft, basis: e.target.value })}
              />
            </label>
            <div className="valuation-scenarios">
              {rows.map(([key, label]) => (
                <div key={key}>
                  <h4>{label}</h4>
                  {(draft.method === 'pe'
                    ? (['eps', 'multiple'] as const)
                    : (['target'] as const)
                  ).map((field) => (
                    <label key={field}>
                      {field === 'eps'
                        ? `预计每股盈利（${draft.currency || '交易币种'}）`
                        : field === 'multiple'
                          ? '目标 PE（倍）'
                          : `情景价格（${draft.currency || '交易币种'}）`}
                      <input
                        name={`${key}-${field}`}
                        type="number"
                        required
                        min="0.000001"
                        step="any"
                        value={draft.scenarios[key][field] ?? ''}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            scenarios: {
                              ...draft.scenarios,
                              [key]: {
                                ...draft.scenarios[key],
                                [field]: e.target.value === '' ? null : Number(e.target.value),
                              },
                            },
                          })
                        }
                      />
                    </label>
                  ))}
                  <label>
                    经营 / 估值假设
                    <textarea
                      name={`${key}-assumptions`}
                      required
                      maxLength={4000}
                      rows={3}
                      value={draft.scenarios[key].assumptions}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          scenarios: {
                            ...draft.scenarios,
                            [key]: { ...draft.scenarios[key], assumptions: e.target.value },
                          },
                        })
                      }
                    />
                  </label>
                </div>
              ))}
            </div>
            <div className="investment-case__actions">
              <button className="primary" type="submit">
                {saving ? '保存中…' : '保存估值情景'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  onEditing(false);
                  setMessage('');
                }}
              >
                取消估值编辑
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {plan ? (
        <>
          <p className="investment-case__hint">
            {editing ? '输入预览' : `保存于估值日期 ${plan.asOf}`} · 目标日期{' '}
            {plan.targetDate || '待填'} · 参考价格 {fmt(plan.referencePrice)} {plan.currency}（
            {plan.referenceDate}）。参考价格为保存快照，不随行情自动变化。
          </p>
          <div className="valuation-scenarios">
            {rows.map(([key, label]) => {
              const result = scenarioResult(plan, key);
              return (
                <div key={key}>
                  <h4>{label}</h4>
                  <strong>
                    {fmt(result.target)} {plan.currency}
                  </strong>
                  <p>
                    相对参考价{' '}
                    {result.change == null
                      ? '—'
                      : `${result.change >= 0 ? '+' : ''}${result.change.toFixed(1)}%`}
                  </p>
                  {plan.method === 'pe' && (
                    <small>
                      {fmt(plan.scenarios[key].eps)} × {fmt(plan.scenarios[key].multiple)} 倍
                    </small>
                  )}
                  <p>{plan.scenarios[key].assumptions || '尚未填写假设'}</p>
                </div>
              );
            })}
          </div>
          {!editing && (
            <p className="investment-case__hint">
              口径：{plan.basis}
              <br />
              价格来源：{plan.referenceSource}
            </p>
          )}
        </>
      ) : (
        <p className="investment-case__empty">
          还没有估值情景。先确定盈利或价格假设，再比较潜在下行与上行空间。
        </p>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
