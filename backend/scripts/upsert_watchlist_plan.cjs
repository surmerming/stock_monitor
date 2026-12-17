#!/usr/bin/env node
/**
 * 盯盘清单 upsert 脚本（供 trade-decision skill 自动调用）
 *
 * 用法：
 *   node upsert_watchlist_plan.cjs <items.json>
 *   cat items.json | node upsert_watchlist_plan.cjs
 *
 * items.json 格式（数组，或包在 {"items":[...]} 里）：
 *   [
 *     {
 *       "groupKey": "buy|wait|avoid",   // 必填：可买/等回踩/不碰
 *       "name": "泡泡玛特",              // 必填
 *       "symbol": "09992.HK",           // 必填：唯一键，按它做 upsert
 *       "styleTag": "震荡反弹",
 *       "currentPrice": "139.4 / 139",
 *       "entryPoint": "134 低吸",
 *       "stopLoss": "130.6（箱底）",
 *       "takeProfit": "145.6 → 156.7",
 *       "odds": "+4.2%",
 *       "position": "200股≈2.8万HKD",
 *       "note": "补充说明"
 *     }
 *   ]
 *
 * 行为：读取现有清单 → 按 symbol 匹配（存在更新 / 不存在追加）→ 整体幂等写回 MySQL。
 * 因此同一只股票反复决策只会更新那一行，绝不会产生重复数据；dataDate 默认写当天。
 * 数据源即前端“盯盘清单”页面（/review?tab=watchlist）读取的 watchlist_plans 表。
 */
const fs = require('fs');
const jwt = require('jsonwebtoken');

const API_BASE = process.env.WATCHLIST_API || 'http://localhost:4444/api/watchlist-plan';
const JWT_SECRET = 'stock-monitor-jwt-secret-key-2024'; // 同 src/auth/auth.constants.ts
const USER = { sub: 1, username: 'admin', role: 'admin' }; // users 表当前用户

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readInput() {
  const file = process.argv[2];
  let raw;
  if (file && file !== '-') {
    raw = fs.readFileSync(file, 'utf8');
  } else {
    raw = fs.readFileSync(0, 'utf8');
  }
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : [];
}

async function main() {
  const incoming = readInput();
  if (!incoming.length) {
    console.error('[watchlist-upsert] 输入为空，未写入。');
    process.exit(1);
  }
  for (const it of incoming) {
    if (!it.name || !it.symbol || !it.groupKey) {
      console.error('[watchlist-upsert] 每条记录必须包含 name / symbol / groupKey，收到：', JSON.stringify(it));
      process.exit(1);
    }
  }

  const token = jwt.sign(USER, JWT_SECRET, { expiresIn: '30d' });
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const dataDate = incoming[0].dataDate || todayStr();

  // 1) 读现有清单
  const getRes = await fetch(API_BASE, { headers });
  if (!getRes.ok) throw new Error(`读取现有清单失败 HTTP ${getRes.status}（后端是否在 4444 运行？）`);
  const existing = (await getRes.json()).items || [];

  // 2) 按 symbol upsert
  const merged = existing.slice();
  const summary = [];
  for (const it of incoming) {
    const idx = merged.findIndex((x) => x.symbol === it.symbol);
    const payload = { ...it, dataDate };
    if (idx >= 0) {
      merged[idx] = { ...merged[idx], ...payload }; // 保留 id，更新字段
      summary.push(`更新 ${it.name}(${it.symbol}) → ${it.groupKey}`);
    } else {
      payload.sortOrder = merged.length;
      merged.push(payload);
      summary.push(`新增 ${it.name}(${it.symbol}) → ${it.groupKey}`);
    }
  }

  // 3) 整体幂等写回（import = replaceAll）
  const postRes = await fetch(`${API_BASE}/import`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ dataDate, items: merged }),
  });
  if (!postRes.ok) throw new Error(`写回清单失败 HTTP ${postRes.status}`);
  const result = await postRes.json();

  const counts = {};
  merged.forEach((i) => (counts[i.groupKey] = (counts[i.groupKey] || 0) + 1));
  console.log('[watchlist-upsert] ' + summary.join('；'));
  console.log(`[watchlist-upsert] 完成：共 ${result.count} 只（${JSON.stringify(counts)}），数据日期 ${dataDate}`);
}

main().catch((e) => {
  console.error('[watchlist-upsert] 失败：', e.message);
  process.exit(1);
});
