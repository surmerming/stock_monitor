import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../utils/apiFetch';
import type { CaseData, InvestmentCase, ResearchStage } from '../components/InvestmentCase/model';

export function useInvestmentCases() {
  const [items, setItems] = useState<InvestmentCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    apiFetch('/api/investment-cases', {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!Array.isArray(result.items)) throw new Error();
        return result.items as InvestmentCase[];
      })
      .then((result) => {
        if (!controller.signal.aborted) {
          setItems(result);
          setError('');
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('投资判断卡加载失败，请重试。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision]);
  const save = useCallback(
    async (symbol: string, stage: ResearchStage, data: CaseData, version: number) => {
      const response = await apiFetch(`/api/investment-cases/${encodeURIComponent(symbol)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage, data, version }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        if (response.status === 409)
          throw new Error('其他页面已更新这张卡。请保留你的输入，取消编辑并重新加载后合并。');
        const result = await response.json().catch(() => null);
        throw new Error(
          typeof result?.message === 'string' ? result.message : '保存失败，请重试。',
        );
      }
      const result: InvestmentCase = await response.json();
      setItems((previous) => [result, ...previous.filter((item) => item.symbol !== result.symbol)]);
      return result;
    },
    [],
  );
  const mutateResearch = useCallback(
    async (symbol: string, path: string, body: unknown, method = 'PUT') => {
      const response = await apiFetch(
        `/api/investment-cases/${encodeURIComponent(symbol)}/${path}`,
        {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!response.ok) {
        if (response.status === 409)
          throw new Error('判断卡已在其他页面更新。输入已保留，请取消后重新加载再合并。');
        const result = await response.json().catch(() => null);
        throw new Error(
          typeof result?.message === 'string' ? result.message : '保存失败，输入已保留。',
        );
      }
      const result: InvestmentCase = await response.json();
      setItems((previous) => [result, ...previous.filter((item) => item.symbol !== result.symbol)]);
      return result;
    },
    [],
  );
  return { items, loading, error, refresh, save, mutateResearch };
}
