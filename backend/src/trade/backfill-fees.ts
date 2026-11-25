import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { Trade } from './trade.entity';
import { calcFee, detectMarket } from './fee-calculator';
import { fetchHkdToCny, getHkdToCnySync } from './exchange-rate';

async function main() {
  const ds = new DataSource({
    type: 'mysql',
    host: 'localhost',
    port: 3306,
    username: 'root',
    password: '123456',
    database: 'stock_monitor',
    entities: [Trade],
    synchronize: false,
  });
  await ds.initialize();
  const repo = ds.getRepository(Trade);
  const all = await repo.find({});

  // 拉最新汇率（失败用 fallback 0.855）
  const rate = await fetchHkdToCny();
  console.log(`港币兑人民币汇率：${rate}（${rate === getHkdToCnySync() ? 'fallback' : '在线拉取'}）`);

  console.log(`共 ${all.length} 条交易记录`);

  const marketCounts: Record<string, number> = {};
  let totalFee = 0;
  let ok = 0;
  let hkTrades = 0;
  const samples: any[] = [];
  for (const t of all) {
    const m = detectMarket(t.symbol);
    marketCounts[m] = (marketCounts[m] || 0) + 1;
    const rawFee = calcFee(
      t.symbol,
      t.direction as 'BUY' | 'SELL',
      Number(t.price),
      Number(t.quantity),
    );
    let feeCny: number;
    const updates: any = { fee: rawFee };
    if (m === 'HK_CONNECT') {
      feeCny = Math.round(rawFee * rate * 100) / 100;
      updates.fee = feeCny;
      updates.hkdToCnyRate = rate;
      hkTrades++;
    } else {
      feeCny = rawFee;
    }
    totalFee += feeCny;
    await repo.createQueryBuilder().update(Trade).set(updates).where('id = :id', { id: t.id }).execute();
    ok++;
    if (samples.length < 20) {
      samples.push({
        symbol: t.symbol,
        direction: t.direction,
        price: Number(t.price),
        quantity: Number(t.quantity),
        amount: (Number(t.price) * Number(t.quantity)).toFixed(2),
        market: m,
        feeRaw: rawFee.toFixed(2),
        feeCny: feeCny.toFixed(2),
        rate: m === 'HK_CONNECT' ? rate : '',
      });
    }
  }

  console.log('市场类型分布:', marketCounts);
  console.log(`已全部重算完毕（${ok} 条），其中港股通 ${hkTrades} 条已补汇率。`);
  console.log(`累计手续费（CNY）：${totalFee.toFixed(2)} 元`);
  console.log('--- 样例（前 20 条，港股通带 rate 列） ---');
  console.table(samples);

  await ds.destroy();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
