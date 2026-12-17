import ResearchWorkbench from './ResearchWorkbench';
import { useEffect, useState } from 'react';
import { useInvestmentCases } from '../../hooks/useInvestmentCases';
import { CASE_FIELDS, STAGES, emptyCaseData, type ResearchStage } from './model';
import './style.less';

export default function InvestmentCaseCard({
  symbol,
  name = symbol,
}: {
  symbol: string;
  name?: string;
}) {
  const { items, loading, error, refresh, save, mutateResearch } = useInvestmentCases();
  const item = items.find((value) => value.symbol === symbol);
  const [researchEditing, setResearchEditing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(emptyCaseData);
  const [stage, setStage] = useState<ResearchStage>('watching');
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!editing) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [editing]);
  function edit() {
    setDraft({ ...emptyCaseData(), ...item?.data });
    setStage(item?.stage ?? 'watching');
    setVersion(item?.version ?? 0);
    setMessage('');
    setEditing(true);
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      await save(symbol, stage, draft, version);
      setEditing(false);
      setMessage('判断卡已保存。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存失败，输入已保留。');
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="investment-case" id="investment-case">
      <header>
        <div>
          <span className="investment-case__eyebrow">我的研究与行动依据</span>
          <h3>投资判断卡</h3>
        </div>
        <div className="investment-case__actions">
          {!editing && (
            <>
              <button onClick={refresh} disabled={loading || researchEditing}>
                重新加载
              </button>
              <button
                className="primary"
                onClick={edit}
                disabled={loading || !!error || researchEditing}
              >
                {item ? '编辑判断卡' : '建立判断卡'}
              </button>
            </>
          )}
        </div>
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : loading ? (
        <p>正在读取判断卡…</p>
      ) : editing ? (
        <form onSubmit={submit}>
          <div className="investment-case__controls">
            <label>
              研究阶段
              <select
                name="researchStage"
                value={stage}
                onChange={(event) => setStage(event.target.value as ResearchStage)}
                disabled={saving}
              >
                {Object.entries(STAGES).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              下次复查日期
              <input
                type="date"
                name="nextReviewDate"
                value={draft.nextReviewDate}
                onChange={(event) => setDraft({ ...draft, nextReviewDate: event.target.value })}
                disabled={saving}
              />
            </label>
          </div>
          <p className="investment-case__hint">
            持仓状态以交易记录为准；这里的阶段用于持仓之外的研究分类。复查日期用于工作台提醒。
          </p>
          <div className="investment-case__grid">
            {CASE_FIELDS.map((field) => (
              <label key={field.key}>
                {field.label}
                {field.key === 'entryPlan' && stage === 'waiting' ? '（必填）' : ''}
                <textarea
                  name={field.key}
                  rows={3}
                  maxLength={4000}
                  placeholder={field.placeholder}
                  value={draft[field.key]}
                  disabled={saving}
                  required={field.key === 'entryPlan' && stage === 'waiting'}
                  onChange={(event) => setDraft({ ...draft, [field.key]: event.target.value })}
                />
              </label>
            ))}
          </div>
          <div className="investment-case__actions">
            <button type="submit" className="primary" disabled={saving}>
              {saving ? '保存中…' : '保存判断卡'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setEditing(false);
                setMessage('');
              }}
            >
              取消编辑
            </button>
          </div>
        </form>
      ) : item ? (
        <>
          <div className="investment-case__meta">
            <span>{STAGES[item.stage]}</span>
            <span>下次复查：{item.data.nextReviewDate || '未安排'}</span>
            <span>更新于 {new Date(item.updatedAt).toLocaleString('zh-CN')}</span>
          </div>
          <div className="investment-case__grid">
            {CASE_FIELDS.map((field) => (
              <div key={field.key}>
                <h4>{field.label}</h4>
                <p>{item.data[field.key] || '尚未记录'}</p>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="investment-case__empty">
          先写下为什么关注它、什么能验证判断，以及什么情况需要改变决定。保存后可在研究池跟踪判断，并记录公司披露的经营指标。
        </div>
      )}
      {!editing && !loading && !error && item && (
        <ResearchWorkbench
          item={item}
          mutate={mutateResearch}
          onEditing={setResearchEditing}
          name={name}
        />
      )}
      {message && (
        <p className="investment-case__message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
