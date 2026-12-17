#!/usr/bin/env node
/**
 * 盯盘清单 · 行情与指标刷新脚本（供工作日 8:30 定时任务调用）
 *
 * 用法：node refresh_watchlist_metrics.cjs [输出路径]
 *   默认输出：/tmp/watchlist_metrics.json
 *
 * 行为：
 *   1) 从 /api/watchlist-plan 读取当前清单所有标的（JWT 现场生成，admin id=1）
 *   2) 对每只标的拉最新行情快照 + 日K，计算 trade-decision 需要的全套指标
 *   3) 输出结构化 JSON（每只：现价、MA、MACD、KDJ、RSI、BOLL、箱体高低、量比、BIAS，
 *      以及客观的支撑/压力参考位），供 agent 逐只重跑决策
 *
 * 注意：
 *   - 盘前（8:30）A股/港股当日 K 线尚未生成，K线末点为昨收；快照 [3]/[6] 即昨收价。
 *     脚本会把快照价作为「最新价」单列，并标注 dataBasis=昨收，指标基于昨收 K 线。
 *   - 单只标的拉取/解析失败不影响整体，error 字段记录原因，继续处理其余标的。
 *   - A股代码直接用于新浪（sh/sz 由数字前缀推断）；港股 00100.HK → hk00100。
 */
const fs = require('fs');
const jwt = require('jsonwebtoken');

const API_BASE = process.env.WATCHLIST_API || 'http://localhost:4444/api/watchlist-plan';
const JWT_SECRET = 'stock-monitor-jwt-secret-key-2024';
const USER = { sub: 1, username: 'admin', role: 'admin' };
const OUT = process.argv[2] || '/tmp/watchlist_metrics.json';

function token() {
  return jwt.sign(USER, JWT_SECRET, { expiresIn: '1d' });
}

// 代码映射：返回 { sina, market, name }
function mapSymbol(symbol) {
  const s = String(symbol).trim().toUpperCase();
  if (s.endsWith('.HK')) {
    const num = s.replace('.HK', '').padStart(5, '0');
    return { sina: `hk${num}`, market: 'HK', key: `hk${num}` };
  }
  // A股：6 开头 sh，其余（0/3）sz
  const prefix = /^6/.test(s) ? 'sh' : 'sz';
  return { sina: `${prefix}${s}`, market: 'CN', key: `${prefix}${s}` };
}

async function fetchSnapshot(sina) {
  const url = `https://hq.sinajs.cn/list=${sina}`;
  const res = await fetch(url, {
    headers: {
      Referer: 'https://finance.sina.com.cn/',
      'User-Agent': 'Mozilla/5.0',
    },
    signal: AbortSignal.timeout(20000),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  // 新浪快照 GBK
  const iconv = require('iconv-lite');
  const text = iconv.decode(buf, 'gbk');
  const m = text.match(/="([^"]*)"/);
  if (!m) return null;
  const f = m[1].split(',');
  return { fields: f, date: f[30], time: f[31] };
}

async function fetchKline(sina, market) {
  let url;
  if (market === 'HK') {
    url = `https://web.ifzq.gtimg.cn/appstock/app/hkfqkline/get?param=${sina},day,,,80,qfq`;
  } else {
    url = `https://quotes.sina.cn/cn/api/jsonp_v2.php/var%20_k=/CN_MarketDataService.getKLineData?symbol=${sina}&scale=240&ma=no&datalen=80`;
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  let text = await res.text();
  if (market === 'HK') {
    const j = JSON.parse(text);
    const d = j.data && j.data[sina];
    const arr = (d && (d.qfqday || d.day)) || [];
    return arr.map((r) => ({ day: r[0], open: +r[1], close: +r[2], high: +r[3], low: +r[4], volume: +r[5] }));
  }
  // 新浪 JSONP
  const i = text.indexOf('=(');
  if (i < 0) return [];
  text = text.slice(i + 2).trim();
  if (text.endsWith(');')) text = text.slice(0, -2);
  else if (text.endsWith(')')) text = text.slice(0, -1);
  const arr = JSON.parse(text);
  return arr.map((r) => ({ day: r.day, open: +r.open, close: +r.close, high: +r.high, low: +r.low, volume: +r.volume }));
}

function calcIndicators(bars) {
  const n = bars.length;
  const c = bars.map((b) => b.close);
  const h = bars.map((b) => b.high);
  const l = bars.map((b) => b.low);
  const v = bars.map((b) => b.volume);
  const ma = (p) => (n >= p ? c.slice(-p).reduce((a, b) => a + b, 0) / p : null);
  const ma5 = ma(5), ma10 = ma(10), ma20 = ma(20), ma60 = ma(60);

  // MACD (12,26,9)
  const ema = (arr, p) => {
    const k = 2 / (p + 1);
    let e = arr[0];
    for (let i = 1; i < arr.length; i++) e = arr[i] * k + e * (1 - k);
    return e;
  };
  const dif = ema(c, 12) - ema(c, 26);
  const deaSeries = (() => {
    const k = 2 / 10;
    let e = c[0] - c[0]; // dif[0] 近似
    const difs = [];
    let e12 = c[0], e26 = c[0];
    for (let i = 0; i < n; i++) {
      e12 = i === 0 ? c[0] : c[i] * (2 / 13) + e12 * (11 / 13);
      e26 = i === 0 ? c[0] : c[i] * (2 / 27) + e26 * (25 / 27);
      difs.push(e12 - e26);
    }
    e = difs[0];
    for (let i = 1; i < n; i++) e = difs[i] * k + e * (1 - k);
    return { dea: e, dif: difs[n - 1] };
  })();
  const difV = deaSeries.dif, deaV = deaSeries.dea, hist = (difV - deaV) * 2;

  // KDJ (9,3,3)
  let K = 50, D = 50;
  for (let i = 0; i < n; i++) {
    const lo = Math.min(...l.slice(Math.max(0, i - 8), i + 1));
    const hi = Math.max(...h.slice(Math.max(0, i - 8), i + 1));
    const rsv = hi > lo ? ((c[i] - lo) / (hi - lo)) * 100 : 50;
    K = (2 * K + rsv) / 3;
    D = (2 * D + K) / 3;
  }
  const J = 3 * K - 2 * D;

  // RSI(14)
  let ag = 0, al = 0;
  const start = Math.max(1, n - 14);
  for (let i = start; i < n; i++) {
    const ch = c[i] - c[i - 1];
    ag += Math.max(ch, 0);
    al += Math.max(-ch, 0);
  }
  const cnt = n - start;
  ag /= cnt || 1; al /= cnt || 1;
  const rsi = al > 0 ? 100 - 100 / (1 + ag / al) : 100;

  // BOLL(20,2)
  const mean = ma20;
  let sd = 0;
  if (mean != null) {
    const sl = c.slice(-20);
    sd = Math.sqrt(sl.reduce((a, b) => a + (b - mean) ** 2, 0) / 20);
  }
  const bollUp = mean != null ? mean + 2 * sd : null;
  const bollLow = mean != null ? mean - 2 * sd : null;

  const high = (p) => (n >= p ? Math.max(...h.slice(-p)) : null);
  const low = (p) => (n >= p ? Math.min(...l.slice(-p)) : null);

  // 量比：最新 bar 量 / 前 5 日均量（盘前为半日/昨收量，标注参考）
  const v5 = n >= 6 ? v.slice(-6, -1).reduce((a, b) => a + b, 0) / 5 : null;
  const volRatio = v5 && v[n - 1] ? v[n - 1] / v5 : null;

  const last = c[n - 1];
  return {
    lastClose: +last.toFixed(3),
    ma5: ma5 && +ma5.toFixed(2), ma10: ma10 && +ma10.toFixed(2), ma20: ma20 && +ma20.toFixed(2), ma60: ma60 && +ma60.toFixed(2),
    bias20: ma20 ? +(((last - ma20) / ma20) * 100).toFixed(2) : null,
    bias60: ma60 ? +(((last - ma60) / ma60) * 100).toFixed(2) : null,
    dif: +difV.toFixed(2), dea: +deaV.toFixed(2), macdHist: +hist.toFixed(2),
    k: +K.toFixed(1), d: +D.toFixed(1), j: +J.toFixed(1), rsi: +rsi.toFixed(1),
    bollUp: bollUp && +bollUp.toFixed(2), bollMid: mean && +mean.toFixed(2), bollLow: bollLow && +bollLow.toFixed(2),
    high20: high(20), low20: low(20), high60: high(60), low60: low(60),
    volRatio: volRatio && +volRatio.toFixed(2),
  };
}

async function processItem(item) {
  const { sina, market } = mapSymbol(item.symbol);
  const snap = await fetchSnapshot(sina);
  if (!snap) throw new Error('快照解析失败');
  const f = snap.fields;
  // A股字段：[3]现价/收盘；港股字段：[6]现价
  const price = market === 'HK' ? +f[6] : +f[3];
  const prevClose = market === 'HK' ? +f[3] : +f[2];
  const open = market === 'HK' ? +f[2] : +f[1];
  const dayHigh = market === 'HK' ? +f[4] : +f[4];
  const dayLow = market === 'HK' ? +f[5] : +f[5];

  let bars = await fetchKline(sina, market);
  if (!bars || bars.length < 20) throw new Error(`K线不足(${bars ? bars.length : 0}根)`);

  const lastBarDay = String(bars[bars.length - 1].day).slice(0, 10);
  const snapDay = snap.date; // 2026-12-17
  // 盘前：快照日期晚于K线末点，补一根 bar（用快照价作收盘）
  let dataBasis = 'K线末点昨收';
  if (snapDay && snapDay > lastBarDay && price > 0) {
    bars = bars.concat([{ day: snapDay, open: open || price, high: dayHigh || price, low: dayLow || price, close: price, volume: 0 }]);
    dataBasis = '快照价补当日bar(盘前/盘中)';
  }

  const ind = calcIndicators(bars);
  return {
    symbol: item.symbol,
    name: item.name,
    groupKey: item.groupKey,
    market,
    latest: { price, prevClose, open, dayHigh, dayLow, snapshotDate: snap.date, snapshotTime: snap.time, dataBasis },
    indicators: ind,
    existingPlan: {
      entryPoint: item.entryPoint, stopLoss: item.stopLoss, takeProfit: item.takeProfit,
      odds: item.odds, position: item.position, note: item.note, styleTag: item.styleTag,
      dataDate: item.dataDate,
    },
    ok: true,
  };
}

async function main() {
  const tk = token();
  const res = await fetch(API_BASE, { headers: { Authorization: `Bearer ${tk}` }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`读取清单失败 HTTP ${res.status}（后端 4444 是否运行？）`);
  const items = (await res.json()).items || [];
  if (!items.length) throw new Error('清单为空，无标的可刷新');

  const results = [];
  for (const item of items) {
    try {
      const r = await processItem(item);
      results.push(r);
      console.log(`[OK ] ${item.symbol} ${item.name} price=${r.latest.price} basis=${r.latest.dataBasis}`);
    } catch (e) {
      results.push({ symbol: item.symbol, name: item.name, groupKey: item.groupKey, ok: false, error: e.message });
      console.log(`[ERR] ${item.symbol} ${item.name} ${e.message}`);
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    note: '盘前8:30运行：当日K线未生成，指标基于昨收，latest.price 为快照昨收价；STOP/TP 需按 trade-decision 结构位重算。',
    count: results.length,
    okCount: results.filter((r) => r.ok).length,
    items: results,
  };
  fs.writeFileSync(OUT, JSON.stringify(payload, null, 2), 'utf8');
  console.log(`\n完成：${payload.okCount}/${payload.count} 成功 → ${OUT}`);
}

main().catch((e) => {
  console.error('[refresh] 失败：', e.message);
  process.exit(1);
});
