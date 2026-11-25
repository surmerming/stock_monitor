import type { FlowData, SnapshotData, TradeAssessmentData, TradeFacts } from './portfolio.entity';
export interface RecordInput {
  id: string;
  currency: string;
  kind: 'snapshot' | 'flow';
  at: Date | string;
  data: SnapshotData | FlowData;
}
const time = (value: Date | string) => new Date(value).getTime();
export function performance(records: RecordInput[], currency: string) {
  const all = records.filter((row) => row.currency === currency);
  const snapshots = all
    .filter((row) => row.kind === 'snapshot')
    .sort((a, b) => time(a.at) - time(b.at));
  const flows = all.filter((row) => row.kind === 'flow');
  const intervals: {
    from: string;
    to: string;
    netFlow: number;
    profit: number;
    returnPercent: number | null;
    issue: string | null;
  }[] = [];
  const series: {
    at: string;
    netAssets: number;
    index: number | null;
    benchmarkIndex: number | null;
  }[] = [];
  let wealth = 1,
    peak = 1,
    drawdown = 0,
    profit = 0,
    netFlow = 0,
    valid = true;
  const first = snapshots[0]?.data as SnapshotData | undefined;
  const last = snapshots.at(-1)?.data as SnapshotData | undefined;
  const benchmarkComplete =
    !!first?.benchmarkName &&
    snapshots.every((row) => {
      const data = row.data as SnapshotData;
      return (
        data.benchmarkName === first.benchmarkName &&
        data.benchmarkLevel != null &&
        data.benchmarkLevel > 0
      );
    });
  for (let i = 0; i < snapshots.length; i++) {
    const row = snapshots[i],
      data = row.data as SnapshotData;
    let issue: string | null = null;
    if (i > 0) {
      const previous = snapshots[i - 1];
      const start = (previous.data as SnapshotData).netAssets;
      const duration = time(row.at) - time(previous.at);
      const between = flows.filter(
        (flow) => time(flow.at) > time(previous.at) && time(flow.at) <= time(row.at),
      );
      const cf = between.reduce((sum, flow) => sum + (flow.data as FlowData).amount, 0);
      const weighted = between.reduce(
        (sum, flow) =>
          sum + ((flow.data as FlowData).amount * (time(row.at) - time(flow.at))) / duration,
        0,
      );
      const gain = data.netAssets - start - cf,
        denominator = start + weighted;
      let result: number | null = null;
      if (duration <= 0) issue = '快照时间重复';
      else if (denominator <= 0) issue = '加权投入资本非正，无法计算收益';
      else {
        result = gain / denominator;
        if (!Number.isFinite(result) || result < -1) {
          issue = '收益超出有效范围，请核对出入金和快照';
          result = null;
        } else if (wealth === 0) {
          issue = '此前调整净值归零，需重新建立统计区间';
          result = null;
        }
      }
      if (issue) valid = false;
      if (valid && result != null) {
        wealth *= 1 + result;
        peak = Math.max(peak, wealth);
        drawdown = Math.max(drawdown, 1 - wealth / peak);
      }
      profit += gain;
      netFlow += cf;
      intervals.push({
        from: new Date(previous.at).toISOString(),
        to: new Date(row.at).toISOString(),
        netFlow: cf,
        profit: gain,
        returnPercent: result == null ? null : result * 100,
        issue,
      });
    }
    series.push({
      at: new Date(row.at).toISOString(),
      netAssets: data.netAssets,
      index: valid ? wealth : null,
      benchmarkIndex: benchmarkComplete ? data.benchmarkLevel / first.benchmarkLevel : null,
    });
  }
  const enough = snapshots.length >= 2;
  const benchmarkReturn =
    enough && benchmarkComplete ? (last.benchmarkLevel / first.benchmarkLevel - 1) * 100 : null;
  const returnPercent = enough && valid ? (wealth - 1) * 100 : null;
  return {
    currency,
    snapshotCount: snapshots.length,
    firstAt: snapshots[0]?.at ?? null,
    lastAt: snapshots.at(-1)?.at ?? null,
    latestAssets: last?.netAssets ?? null,
    latestCash: last?.cash ?? null,
    cashPercent: last?.netAssets > 0 ? (last.cash / last.netAssets) * 100 : null,
    profit: enough ? profit : null,
    netFlow: enough ? netFlow : null,
    returnPercent,
    maxDrawdown: enough && valid ? drawdown * 100 : null,
    benchmarkName: benchmarkComplete ? first.benchmarkName : null,
    benchmarkReturn,
    excessPercentagePoints:
      returnPercent != null && benchmarkReturn != null ? returnPercent - benchmarkReturn : null,
    series,
    intervals,
    unmatchedFlows: flows.filter(
      (flow) =>
        !snapshots.length ||
        time(flow.at) <= time(snapshots[0].at) ||
        time(flow.at) > time(snapshots.at(-1).at),
    ).length,
  };
}
export interface TradeInput extends TradeFacts {
  id: number;
  stockName?: string;
  review?: { data: TradeAssessmentData; tradeFacts: TradeFacts } | null;
}
export interface QuoteInput {
  current_price: number;
  currency: string;
  timestamp: string;
  market: string;
  fetchError?: string | null;
}
export function facts(trade: TradeFacts): TradeFacts {
  return {
    symbol: trade.symbol,
    direction: trade.direction,
    price: Number(trade.price),
    quantity: Number(trade.quantity),
    tradeTime: new Date(trade.tradeTime).toISOString(),
  };
}
export function matchesFacts(trade: TradeFacts, snapshot: TradeFacts) {
  return JSON.stringify(facts(trade)) === JSON.stringify(facts(snapshot));
}
export function attribution(
  trades: TradeInput[],
  quotes: Record<string, QuoteInput>,
  now: number,
  trading: Record<string, boolean>,
) {
  const grouped = new Map<string, TradeInput[]>();
  for (const trade of trades) {
    const group = grouped.get(trade.symbol) || [];
    group.push(trade);
    grouped.set(trade.symbol, group);
  }
  const symbols: {
    symbol: string;
    name: string;
    currency: string;
    realizedGross: number;
    realizedNet: number | null;
    unrealizedGross: number | null;
    unrealizedAfterEntryFees: number | null;
    marketValue: number | null;
    remaining: number;
    price: number | null;
    quoteTime: string | null;
    quoteIssue: string | null;
    feesKnown: boolean;
  }[] = [];
  const exclusions: { symbol: string; reason: string }[] = [];
  const strategy = new Map<
    string,
    {
      currency: string;
      strategy: string;
      closedLots: number;
      gross: number;
      net: number;
      known: boolean;
      wins: number;
      knownNetLots: number;
      planYes: number;
      planNo: number;
      planUnknown: number;
    }
  >();
  const openRows: { symbol: string; currency: string; marketValue: number; name: string }[] = [];
  for (const [symbol, input] of grouped) {
    const ordered = [...input].sort((a, b) => time(a.tradeTime) - time(b.tradeTime) || a.id - b.id);
    const validReview = (t: TradeInput) =>
      t.review && matchesFacts(t, t.review.tradeFacts) ? t.review.data : null;
    if (
      ordered.some(
        (t) =>
          !Number.isFinite(Number(t.price)) ||
          Number(t.price) <= 0 ||
          !Number.isFinite(Number(t.quantity)) ||
          Number(t.quantity) <= 0 ||
          !['BUY', 'SELL'].includes(t.direction),
      )
    ) {
      exclusions.push({ symbol, reason: '交易价格、数量或方向无效' });
      continue;
    }
    if (ordered.some((t) => !validReview(t)?.currency)) {
      exclusions.push({ symbol, reason: '存在未补全币种或交易已修改的复盘记录' });
      continue;
    }
    const currencies = new Set(ordered.map((t) => validReview(t).currency));
    if (currencies.size !== 1) {
      exclusions.push({ symbol, reason: '同一标的交易币种冲突，请核对' });
      continue;
    }
    const currency = [...currencies][0];
    const queue: {
      price: number;
      remaining: number;
      feePerShare: number | null;
      strategy: string;
      plan: string;
    }[] = [];
    const matched: { strategy: string; gross: number; net: number | null; plan: string }[] = [];
    let gross = 0,
      net = 0,
      known = true,
      invalid = false;
    for (const t of ordered) {
      const review = validReview(t),
        price = Number(t.price),
        quantity = Number(t.quantity);
      const fee = review.fees == null ? null : Number(review.fees) / quantity;
      if (t.direction === 'BUY')
        queue.push({
          price,
          remaining: quantity,
          feePerShare: fee,
          strategy: review.strategy || '未分类',
          plan: review.followedPlan,
        });
      else {
        let qty = quantity;
        while (qty > 1e-8 && queue.length) {
          const buy = queue[0],
            amount = Math.min(qty, buy.remaining),
            pnl = (price - buy.price) * amount;
          const pnlNet =
            fee == null || buy.feePerShare == null ? null : pnl - (fee + buy.feePerShare) * amount;
          gross += pnl;
          if (pnlNet == null) known = false;
          else net += pnlNet;
          matched.push({ strategy: buy.strategy, gross: pnl, net: pnlNet, plan: buy.plan });
          qty -= amount;
          buy.remaining -= amount;
          if (buy.remaining < 1e-8) queue.shift();
        }
        if (qty > 1e-8) {
          invalid = true;
          break;
        }
      }
    }
    if (invalid) {
      exclusions.push({ symbol, reason: '卖出数量超过已录买入，无法完整进行 FIFO 归因' });
      continue;
    }
    const remaining = queue.reduce((s, l) => s + l.remaining, 0);
    const quote = quotes[symbol];
    let quoteIssue: string | null = null;
    if (remaining > 0) {
      if (!quote || !Number.isFinite(quote.current_price) || quote.current_price <= 0)
        quoteIssue = '报价缺失';
      else if (quote.currency !== currency) quoteIssue = '报价币种与交易币种不一致';
      else if (quote.fetchError) quoteIssue = '报价获取失败';
      else {
        const age = now - time(quote.timestamp);
        if (
          !Number.isFinite(age) ||
          age < -60000 ||
          age > (trading[quote.market] ? 300000 : 345600000)
        )
          quoteIssue = '报价时间无效或已过期';
      }
    }
    const price = remaining > 0 && !quoteIssue ? quote.current_price : null;
    const cost = queue.reduce((s, l) => s + l.price * l.remaining, 0);
    const entryFeesKnown = queue.every((l) => l.feePerShare != null);
    const value = remaining === 0 ? 0 : price == null ? null : price * remaining;
    const floating = value == null ? null : value - cost;
    const name = ordered.find((t) => t.stockName)?.stockName || symbol;
    symbols.push({
      symbol,
      name,
      currency,
      realizedGross: gross,
      realizedNet: known ? net : null,
      unrealizedGross: floating,
      unrealizedAfterEntryFees:
        floating != null && entryFeesKnown
          ? floating - queue.reduce((s, l) => s + l.feePerShare * l.remaining, 0)
          : null,
      marketValue: value,
      remaining,
      price,
      quoteTime: quote?.timestamp || null,
      quoteIssue,
      feesKnown: known && entryFeesKnown,
    });
    if (value != null && value > 0) openRows.push({ symbol, currency, marketValue: value, name });
    for (const lot of matched) {
      const key = `${currency}:${lot.strategy}`;
      const group = strategy.get(key) || {
        currency,
        strategy: lot.strategy,
        closedLots: 0,
        gross: 0,
        net: 0,
        known: true,
        wins: 0,
        knownNetLots: 0,
        planYes: 0,
        planNo: 0,
        planUnknown: 0,
      };
      group.closedLots++;
      group.gross += lot.gross;
      if (lot.net == null) group.known = false;
      else {
        group.net += lot.net;
        group.knownNetLots++;
        if (lot.net > 0) group.wins++;
      }
      if (lot.plan === 'yes') group.planYes++;
      else if (lot.plan === 'no') group.planNo++;
      else group.planUnknown++;
      strategy.set(key, group);
    }
  }
  const risks = [...new Set(openRows.map((r) => r.currency))].map((currency) => {
    const rows = openRows
      .filter((r) => r.currency === currency)
      .sort((a, b) => b.marketValue - a.marketValue);
    const value = rows.reduce((s, r) => s + r.marketValue, 0);
    return {
      currency,
      value,
      largest: rows[0]?.name,
      largestWeight: (rows[0].marketValue / value) * 100,
      topThreeWeight: (rows.slice(0, 3).reduce((s, r) => s + r.marketValue, 0) / value) * 100,
      shock10Loss: value * 0.1,
      unpriced: symbols.filter(
        (r) => r.currency === currency && r.remaining > 0 && r.marketValue == null,
      ).length,
      positions: rows.map((r) => ({ ...r, weight: (r.marketValue / value) * 100 })),
    };
  });
  return {
    symbols,
    exclusions,
    strategies: [...strategy.values()].map((g) => ({
      ...g,
      net: g.known ? g.net : null,
      winRate: g.knownNetLots ? (g.wins / g.knownNetLots) * 100 : null,
    })),
    risks,
  };
}
