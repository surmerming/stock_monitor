import { useState } from 'react';
import { apiFetch } from '../../utils/apiFetch';
import { CASE_FIELDS, shanghaiDate } from './model';
import { EVENT_KINDS, IMPACTS, safeSourceUrl, type ResearchEvent } from './research-model';
import type { ResearchPanelProps } from './ValuationPanel';
interface NewsCandidate {
  id: number;
  title: string;
  url: string;
  source: string;
  publishTime: number | string;
  summary?: string;
}
interface DisclosureCandidate {
  id: string;
  title: string;
  date: string;
  url: string;
  source: string;
  category: string;
}
type EventDraft = Pick<
  ResearchEvent,
  | 'title'
  | 'date'
  | 'kind'
  | 'sourceUrl'
  | 'sourceName'
  | 'field'
  | 'impact'
  | 'status'
  | 'observation'
  | 'interpretation'
  | 'action'
>;
const blankEvent = (): EventDraft => ({
  title: '',
  date: shanghaiDate(),
  kind: 'announcement',
  sourceUrl: '',
  sourceName: '',
  field: 'thesis',
  impact: 'pending',
  status: 'pending',
  observation: '',
  interpretation: '',
  action: '',
});
export default function EventPanel({
  item,
  mutate,
  onEditing,
  name,
}: ResearchPanelProps & { name: string }) {
  const [draft, setDraft] = useState(blankEvent);
  const [editing, setEditing] = useState(false);
  const [id, setId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState(name || item.symbol);
  const [candidates, setCandidates] = useState<NewsCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [disclosures, setDisclosures] = useState<DisclosureCandidate[]>([]);
  const [disclosureMessage, setDisclosureMessage] = useState('');
  const [loadingDisclosures, setLoadingDisclosures] = useState(false);

  async function loadDisclosures() {
    setLoadingDisclosures(true);
    setDisclosureMessage('');
    setDisclosures([]);
    try {
      const response = await apiFetch(`/api/review/disclosures/${encodeURIComponent(item.symbol)}`);
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (result.status !== 'ready') throw new Error();
      setDisclosures(result.items);
      if (!result.items.length) setDisclosureMessage('近期暂无匹配的重点披露。');
    } catch {
      setDisclosureMessage('公告暂未获取，可在记录事件时填写原文链接。');
    } finally {
      setLoadingDisclosures(false);
    }
  }

  function useDisclosure(candidate: DisclosureCandidate) {
    setDraft({
      ...blankEvent(),
      title: candidate.title.slice(0, 500),
      date: candidate.date,
      sourceUrl: safeSourceUrl(candidate.url) || '',
      sourceName: candidate.source,
      kind: candidate.category === '业绩与财报' ? 'earnings' : 'announcement',
    });
    setId(null);
    setVersion(item.version);
    setMessage('');
    setEditing(true);
    onEditing(true);
  }

  function edit(event?: ResearchEvent, candidate?: NewsCandidate) {
    const next = event ? { ...event } : blankEvent();
    if (candidate) {
      next.title = candidate.title;
      next.sourceUrl = safeSourceUrl(candidate.url) || '';
      next.sourceName = candidate.source || '归档资讯';
      next.kind = 'news';
      const timestamp = Number(candidate.publishTime) * 1000;
      next.date =
        timestamp > 0 && Number.isFinite(timestamp)
          ? shanghaiDate(new Date(timestamp))
          : shanghaiDate();
      next.observation = '';
    }
    setDraft(next);
    setId(event?.id || null);
    setVersion(item.version);
    setMessage('');
    setEditing(true);
    onEditing(true);
  }
  async function search(event: React.FormEvent) {
    event.preventDefault();
    setSearching(true);
    setSearchError('');
    setSearched(false);
    setCandidates([]);
    try {
      const response = await apiFetch(
        `/api/news/search/archive?q=${encodeURIComponent(query.trim())}`,
        { signal: AbortSignal.timeout(15000) },
      );
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!Array.isArray(result.items)) throw new Error();
      setCandidates(result.items);
      setSearched(true);
    } catch {
      setSearchError('归档资讯搜索失败，请重试或手动录入来源链接。');
    } finally {
      setSearching(false);
    }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage('');
    try {
      await mutate(
        item.symbol,
        id ? `events/${encodeURIComponent(id)}` : 'events',
        { version, event: draft },
        id ? 'PUT' : 'POST',
      );
      setEditing(false);
      onEditing(false);
      setMessage('事件已保存。评估结果不会自动改写你的投资逻辑。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }
  const events = [...(item.events || [])].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="research-section">
      <div className="research-section__heading">
        <h4>公告、事件与假设验证</h4>
        {!editing && <button onClick={() => edit()}>记录公告 / 事件</button>}
      </div>
      {!editing && (
        <>
          <button onClick={loadDisclosures} disabled={loadingDisclosures}>
            {loadingDisclosures ? '加载中…' : '查看近期公司披露'}
          </button>
          {disclosureMessage && <p className="investment-case__hint">{disclosureMessage}</p>}
          <div className="research-candidates">
            {disclosures.map((candidate) => (
              <div key={candidate.id}>
                <div>
                  <strong>{candidate.title}</strong>
                  <small>
                    {candidate.date} · {candidate.source}
                  </small>
                </div>
                <button
                  disabled={item.events?.some((record) => record.sourceUrl === candidate.url)}
                  onClick={() => useDisclosure(candidate)}
                >
                  {item.events?.some((record) => record.sourceUrl === candidate.url)
                    ? '已关联'
                    : '关联到假设'}
                </button>
              </div>
            ))}
          </div>
          <form onSubmit={search} className="research-search">
            <label>
              搜索已归档资讯
              <input
                name="newsQuery"
                minLength={2}
                maxLength={80}
                required
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="公司简称或关键词"
              />
            </label>
            <button disabled={searching}>{searching ? '搜索中…' : '搜索候选资讯'}</button>
          </form>
          <p className="investment-case__hint">
            关键词匹配仅供你确认相关性，最多展示最近 20
            条。当前来源为系统已归档资讯；可手动关联公司公告原文或录入未来催化事件。
          </p>
          {searchError && <p role="alert">{searchError}</p>}
          {searched && !candidates.length && <p>归档中暂无匹配结果，可调整关键词或手动记录。</p>}
          <div className="research-candidates">
            {candidates.map((candidate) => (
              <div key={candidate.id}>
                <div>
                  <strong>{candidate.title}</strong>
                  <small>
                    {candidate.source || '来源未标注'} ·{' '}
                    {Number(candidate.publishTime) > 0
                      ? shanghaiDate(new Date(Number(candidate.publishTime) * 1000))
                      : '日期未标注'}
                  </small>
                  {safeSourceUrl(candidate.url) && (
                    <a
                      href={safeSourceUrl(candidate.url)!}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      核对原文 ↗
                    </a>
                  )}
                </div>
                <button onClick={() => edit(undefined, candidate)}>关联到判断</button>
              </div>
            ))}
          </div>
        </>
      )}
      {editing && (
        <form onSubmit={submit} className="event-form">
          <fieldset disabled={saving}>
            <div className="investment-case__controls">
              <label>
                事件标题
                <input
                  name="eventTitle"
                  required
                  maxLength={500}
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                />
              </label>
              <label>
                发生 / 预计日期
                <input
                  name="eventDate"
                  type="date"
                  required
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
              </label>
              <label>
                事件类别
                <select
                  name="eventKind"
                  value={draft.kind}
                  onChange={(e) =>
                    setDraft({ ...draft, kind: e.target.value as EventDraft['kind'] })
                  }
                >
                  {Object.entries(EVENT_KINDS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                关联哪条判断
                <select
                  name="eventField"
                  value={draft.field}
                  disabled={!!id}
                  onChange={(e) =>
                    setDraft({ ...draft, field: e.target.value as EventDraft['field'] })
                  }
                >
                  {CASE_FIELDS.map((field) => (
                    <option key={field.key} value={field.key}>
                      {field.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                来源名称
                <input
                  name="eventSourceName"
                  maxLength={200}
                  value={draft.sourceName}
                  onChange={(e) => setDraft({ ...draft, sourceName: e.target.value })}
                />
              </label>
              <label>
                原文链接
                <input
                  name="eventSourceUrl"
                  type="url"
                  maxLength={2000}
                  placeholder="https://…"
                  value={draft.sourceUrl}
                  onChange={(e) => setDraft({ ...draft, sourceUrl: e.target.value })}
                />
              </label>
            </div>
            <p className="research-hypothesis">
              {id ? '关联时的判断' : '将关联当前判断'}：
              {id
                ? events.find((event) => event.id === id)?.hypothesis || '当时尚未填写'
                : item.data[draft.field] || '尚未填写'}
            </p>
            <div className="investment-case__grid">
              <label>
                已核对的事实
                <textarea
                  name="eventObservation"
                  maxLength={4000}
                  rows={3}
                  required={draft.status === 'reviewed'}
                  placeholder="记录公告原文中的数据、日期；尚未发生的事项注明预计。"
                  value={draft.observation}
                  onChange={(e) => setDraft({ ...draft, observation: e.target.value })}
                />
              </label>
              <label>
                我的解释：对假设有什么影响
                <textarea
                  name="eventInterpretation"
                  maxLength={4000}
                  rows={3}
                  required={draft.status === 'reviewed'}
                  value={draft.interpretation}
                  onChange={(e) => setDraft({ ...draft, interpretation: e.target.value })}
                />
              </label>
              <label>
                影响方向
                <select
                  name="eventImpact"
                  value={draft.impact}
                  onChange={(e) =>
                    setDraft({ ...draft, impact: e.target.value as EventDraft['impact'] })
                  }
                >
                  {Object.entries(IMPACTS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                评估状态
                <select
                  name="eventStatus"
                  value={draft.status}
                  onChange={(e) =>
                    setDraft({ ...draft, status: e.target.value as EventDraft['status'] })
                  }
                >
                  <option value="pending">待跟进</option>
                  <option value="reviewed">已评估</option>
                </select>
              </label>
              <label>
                下一步行动
                <textarea
                  name="eventAction"
                  maxLength={4000}
                  rows={2}
                  value={draft.action}
                  onChange={(e) => setDraft({ ...draft, action: e.target.value })}
                />
              </label>
            </div>
            <div className="investment-case__actions">
              <button type="submit" className="primary">
                {saving ? '保存中…' : '保存事件评估'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  onEditing(false);
                  setMessage('');
                }}
              >
                取消事件编辑
              </button>
            </div>
          </fieldset>
        </form>
      )}
      {message && <p role="status">{message}</p>}
      <div className="research-events">
        {events.map((event) => (
          <article key={event.id}>
            <header>
              <div>
                <span>
                  {EVENT_KINDS[event.kind]} · {event.date}
                </span>
                <h4>{event.title}</h4>
              </div>
              <span className={`research-impact impact-${event.impact}`}>
                {IMPACTS[event.impact]} · {event.status === 'reviewed' ? '已评估' : '待跟进'}
              </span>
            </header>
            <p className="research-hypothesis">
              关联时（v{event.caseVersion}）：{event.hypothesis || '尚未填写'}
              {item.data[event.field] !== event.hypothesis && (
                <>
                  <br />
                  当前判断：{item.data[event.field] || '已清空'}
                </>
              )}
            </p>
            <div className="investment-case__grid">
              <div>
                <h4>事实记录</h4>
                <p>{event.observation || '尚待核实'}</p>
              </div>
              <div>
                <h4>对假设的影响 · 我的判断</h4>
                <p>{event.interpretation || '尚未评估'}</p>
              </div>
            </div>
            <p>下一步：{event.action || '尚未记录'}</p>
            <footer>
              <span>
                {event.sourceName || '来源未注明'}{' '}
                {safeSourceUrl(event.sourceUrl) && (
                  <a
                    href={safeSourceUrl(event.sourceUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    查看原文 ↗
                  </a>
                )}
              </span>
              <button disabled={editing} onClick={() => edit(event)}>
                更新评估
              </button>
            </footer>
          </article>
        ))}
      </div>
      {!events.length && !editing && (
        <p className="investment-case__empty">
          还没有关联事件。记录事实，再判断它支持还是挑战原来的假设。
        </p>
      )}
    </div>
  );
}
