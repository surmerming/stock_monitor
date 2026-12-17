import { useState, type FormEvent } from 'react';
import { shanghaiDate } from './model';
import {
  METRIC_PERIODS,
  METRIC_STAGES,
  safeSourceUrl,
  type OperatingMetric,
} from './research-model';
import type { ResearchPanelProps } from './ValuationPanel';

const emptyMetric = () => ({
  name: '',
  stage: METRIC_STAGES[0] as OperatingMetric['stage'],
  period: METRIC_PERIODS[0] as OperatingMetric['period'],
  end: shanghaiDate(),
  value: '',
  unit: '',
  sourceUrl: '',
});

export default function OperatingMetrics({ item, mutate, onEditing }: ResearchPanelProps) {
  const [draft, setDraft] = useState<ReturnType<typeof emptyMetric> | null>(null);
  const [editingExisting, setEditingExisting] = useState(false);
  const [version, setVersion] = useState(item.version);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const data = item.operatingMetrics ?? [];

  function edit(record?: OperatingMetric) {
    setDraft(record ? { ...record, value: String(record.value) } : emptyMetric());
    setError('');
    setEditingExisting(Boolean(record));
    setVersion(item.version);
    onEditing(true);
  }

  function close() {
    setDraft(null);
    onEditing(false);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || !draft.value.trim()) return;
    setSaving(true);
    setError('');
    try {
      await mutate(item.symbol, 'operating-metrics', {
        version,
        metric: { ...draft, value: Number(draft.value) },
      });
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="research-section">
      <div className="research-section__heading">
        <h4>经营指标</h4>
        {!draft && <button onClick={() => edit()}>记录披露指标</button>}
      </div>
      {draft && (
        <form onSubmit={save} className="research-section operating-metrics__form">
          <label>
            指标名称
            <input
              required
              maxLength={80}
              readOnly={editingExisting}
              value={draft.name}
              placeholder="例如季度交付量"
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
          <label>
            经营阶段
            <select
              value={draft.stage}
              onChange={(event) =>
                setDraft({ ...draft, stage: event.target.value as OperatingMetric['stage'] })
              }
            >
              {METRIC_STAGES.map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>
          </label>
          <label>
            报告期间
            <select
              disabled={editingExisting}
              value={draft.period}
              onChange={(event) =>
                setDraft({ ...draft, period: event.target.value as OperatingMetric['period'] })
              }
            >
              {METRIC_PERIODS.map((period) => (
                <option key={period}>{period}</option>
              ))}
            </select>
          </label>
          <label>
            截止日
            <input
              type="date"
              readOnly={editingExisting}
              required
              value={draft.end}
              onChange={(event) => setDraft({ ...draft, end: event.target.value })}
            />
          </label>
          <label>
            数值
            <input
              type="number"
              step="any"
              required
              value={draft.value}
              onChange={(event) => setDraft({ ...draft, value: event.target.value })}
            />
          </label>
          <label>
            单位
            <input
              required
              maxLength={24}
              readOnly={editingExisting}
              value={draft.unit}
              placeholder="辆、万人、CNY 万元"
              onChange={(event) => setDraft({ ...draft, unit: event.target.value })}
            />
          </label>
          <label className="operating-metrics__source">
            披露原文链接
            <input
              type="url"
              required
              value={draft.sourceUrl}
              onChange={(event) => setDraft({ ...draft, sourceUrl: event.target.value })}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="operating-metrics__actions">
            <button disabled={saving}>保存指标</button>
            <button type="button" disabled={saving} onClick={close}>
              取消
            </button>
          </div>
        </form>
      )}
      {!data.length && !draft && (
        <p className="investment-case__hint">
          记录公司披露的订单、交付量或付费用户等指标，保留报告期和来源。
        </p>
      )}
      {METRIC_STAGES.map((stage) => {
        const rows = data
          .filter((row) => row.stage === stage)
          .sort(
            (left, right) =>
              left.name.localeCompare(right.name) || right.end.localeCompare(left.end),
          );
        return (
          rows.length > 0 && (
            <div className="research-candidates" key={stage}>
              <h5>{stage}</h5>
              {rows.map((row) => (
                <div key={JSON.stringify([row.name, row.period, row.end, row.unit])}>
                  <div>
                    <strong>
                      {row.name} · {row.value.toLocaleString('zh-CN', { maximumFractionDigits: 8 })}{' '}
                      {row.unit}
                    </strong>
                    <small>
                      {row.period} · {row.end}
                    </small>
                    <a
                      href={safeSourceUrl(row.sourceUrl) ?? undefined}
                      target="_blank"
                      rel="noreferrer"
                    >
                      披露原文
                    </a>
                  </div>
                  <button disabled={!!draft} onClick={() => edit(row)}>
                    编辑
                  </button>
                </div>
              ))}
            </div>
          )
        );
      })}
    </section>
  );
}
