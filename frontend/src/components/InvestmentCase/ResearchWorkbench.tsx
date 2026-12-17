import { useEffect, useState } from 'react';
import { useQuoteSSE } from '../../hooks/useQuoteSSE';
import { quoteIssue } from '../../pages/DashboardPage/decision';
import EventPanel from './EventPanel';
import ValuationPanel, { type ResearchPanelProps } from './ValuationPanel';
import CaseHistory from './CaseHistory';
import OperatingMetrics from './OperatingMetrics';
export default function ResearchWorkbench({
  item,
  mutate,
  onEditing,
  name,
}: { name: string } & ResearchPanelProps) {
  const [tab, setTab] = useState('events');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const { quotes, connected, marketStatus } = useQuoteSSE();
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);
  const quote = quotes[item.symbol];
  const market = marketStatus.find((status) => status.market === quote?.market);
  const trading = market
    ? ((market as typeof market & { isTrading?: boolean }).isTrading ?? market.isOpen)
    : false;
  const issue = !connected ? '行情连接中断' : quoteIssue(quote, trading, now);
  function editing(value: boolean) {
    setBusy(value);
    onEditing(value);
  }
  return (
    <div className="research-workbench">
      <div className="research-pool__tabs">
        {Object.entries({
          events: '事件与证据',
          metrics: '经营指标',
          valuation: '估值情景',
          history: '判断变化历史',
        }).map(([key, label]) => (
          <button key={key} disabled={busy} aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'events' ? (
        <EventPanel item={item} mutate={mutate} onEditing={editing} name={name} />
      ) : tab === 'metrics' ? (
        <OperatingMetrics item={item} mutate={mutate} onEditing={editing} />
      ) : tab === 'valuation' ? (
        <ValuationPanel
          item={item}
          mutate={mutate}
          onEditing={editing}
          quote={quote}
          quoteIssue={issue}
        />
      ) : (
        <CaseHistory item={item} />
      )}
    </div>
  );
}
