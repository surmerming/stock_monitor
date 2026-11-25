import type { QuoteData, QuoteMap } from '../../types';

export interface Position {
  symbol: string;
  stockName: string;
  remainingQuantity: number;
  averageCost: number;
  totalCost: number;
  lots: {
    remaining: number;
    stopLoss: number | null;
    takeProfit: number | null;
    notes: string;
    tradeTime: string;
  }[];
}

export interface DecisionItem {
  key: string;
  symbol: string;
  name: string;
  priority: number;
  title: string;
  detail: string;
}

// Freshness describes acquisition time, not the exchange's last trade time.
export function quoteIssue(
  quote: QuoteData | undefined,
  trading: boolean,
  now: number,
): string | null {
  if (!quote || !Number.isFinite(quote.current_price) || quote.current_price <= 0)
    return '暂无有效报价';
  if (quote.fetchError) return '行情获取失败';
  const age = now - Date.parse(quote.timestamp);
  if (!Number.isFinite(age) || age < -60_000) return '报价时间不可确认';
  if (age > (trading ? 5 * 60_000 : 4 * 24 * 60 * 60_000)) return '报价已过期';
  return null;
}

export function buildDecisionView(
  positions: Position[],
  quotes: QuoteMap,
  trading: Record<string, boolean>,
  now: number,
) {
  const items: DecisionItem[] = [];
  const rows = positions.map((position) => {
    const quote = quotes[position.symbol];
    const issue = quoteIssue(quote, !!trading[quote?.market], now);
    const price = issue ? null : quote.current_price;
    const lots = position.lots.filter((lot) => lot.remaining > 0);
    const stops = lots
      .map((lot) => Number(lot.stopLoss))
      .filter((value) => Number.isFinite(value) && value > 0);
    const targets = lots
      .map((lot) => Number(lot.takeProfit))
      .filter((value) => Number.isFinite(value) && value > 0);
    const stop = stops.length ? Math.max(...stops) : null;
    const target = targets.length ? Math.min(...targets) : null;
    const missingStops = lots.filter((lot) => !(Number(lot.stopLoss) > 0)).length;
    const distance = price != null && stop != null ? (price / stop - 1) * 100 : null;
    const add = (key: string, priority: number, title: string, detail: string) =>
      items.push({
        key: `${position.symbol}-${key}`,
        symbol: position.symbol,
        name: position.stockName || position.symbol,
        priority,
        title,
        detail,
      });
    if (issue) add('quote', 1, issue, '价格条件暂不判断，请先核对行情。');
    if (distance != null && distance <= 0)
      add(
        'stop',
        0,
        '已到止损参考价',
        `参考报价 ${price!.toFixed(2)}，最高批次止损价 ${stop!.toFixed(2)}。核对对应批次与原计划。`,
      );
    else if (distance != null && price! <= stop! * 1.03)
      add(
        'near',
        2,
        '接近止损参考价',
        `高于最高批次止损价 ${distance.toFixed(1)}%，进入 3% 关注区间。`,
      );
    if (price != null && target != null && price >= target)
      add(
        'target',
        3,
        '已到止盈参考价',
        `参考报价 ${price.toFixed(2)}，最低批次止盈价 ${target.toFixed(2)}。检查原定兑现条件。`,
      );
    if (missingStops || !lots.length)
      add(
        'missing',
        2,
        '补充风险计划',
        lots.length
          ? `${missingStops} 个未清仓批次没有有效止损参考价。`
          : '持仓批次信息缺失，请核对交易记录。',
      );
    const latestNote = [...lots]
      .sort((a, b) => b.tradeTime.localeCompare(a.tradeTime))
      .find((lot) => lot.notes?.trim());
    const value = price == null ? null : price * position.remainingQuantity;
    return {
      ...position,
      quote,
      issue,
      price,
      stop,
      target,
      distance,
      value,
      pnl: value == null ? null : value - position.totalCost,
      latestNote: latestNote?.notes || '',
    };
  });
  items.sort((a, b) => a.priority - b.priority || a.symbol.localeCompare(b.symbol));
  rows.sort((a, b) => {
    const priority = (symbol: string) =>
      items.find((item) => item.symbol === symbol)?.priority ?? 9;
    return priority(a.symbol) - priority(b.symbol) || a.symbol.localeCompare(b.symbol);
  });
  const groups = new Map<
    string,
    {
      currency: string;
      value: number;
      pnl: number;
      count: number;
      largest: number;
      largestName: string;
    }
  >();
  for (const row of rows) {
    if (row.value == null || !row.quote?.currency) continue;
    const currency = row.quote.currency;
    const group = groups.get(currency) || {
      currency,
      value: 0,
      pnl: 0,
      count: 0,
      largest: 0,
      largestName: '',
    };
    group.value += row.value;
    group.pnl += row.pnl!;
    group.count++;
    if (row.value > group.largest) {
      group.largest = row.value;
      group.largestName = row.stockName || row.symbol;
    }
    groups.set(currency, group);
  }
  return {
    items,
    rows,
    groups: [...groups.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    unvalued: rows.filter((row) => row.value == null || !row.quote?.currency).length,
  };
}
