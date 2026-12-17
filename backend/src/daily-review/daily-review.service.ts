import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { JwtService } from '@nestjs/jwt';
import { LessThan, Repository } from 'typeorm';
import { spawn } from 'child_process';
import { existsSync, mkdtempSync, writeFileSync, openSync, rmSync } from 'fs';
import { join, resolve } from 'path';
import { tmpdir } from 'os';
import { DailyReviewConfig } from './config.entity';
import { DailyReview } from './review.entity';
import { DailyReviewRun, RunStatus } from './run.entity';
import { TradeService, PositionView } from '../trade/trade.service';
import { QuoteEngineService } from '../quote-engine/quote-engine.service';
import { StockQuote } from '../stock/stock.service';
import { Trade } from '../trade/trade.entity';

export interface DailyReviewConfigDto {
  key: string;
  content: string;
  updatedAt: Date;
}

export interface DailyReviewListItem {
  id: number;
  date: string;
  title: string | null;
  updatedAt: Date;
  source: string | null;
  fileSize: number;
}

export interface RunDetail {
  id: number;
  date: string;
  status: RunStatus;
  message: string | null;
  dailyReviewId: number | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
}

@Injectable()
export class DailyReviewService {
  private readonly logger = new Logger(DailyReviewService.name);

  constructor(
    @InjectRepository(DailyReviewConfig)
    private readonly configRepo: Repository<DailyReviewConfig>,
    @InjectRepository(DailyReview)
    private readonly reviewRepo: Repository<DailyReview>,
    @InjectRepository(DailyReviewRun)
    private readonly runRepo: Repository<DailyReviewRun>,
    private readonly jwtService: JwtService,
    private readonly tradeService: TradeService,
    private readonly quoteEngineService: QuoteEngineService,
  ) {}

  // ===================== 配置（每日复盘.md / 我的持仓.md） =====================

  async listConfigs(userId: number): Promise<DailyReviewConfigDto[]> {
    const rows = await this.configRepo.find({
      where: { userId },
      order: { key: 'ASC' },
    });
    return rows.map((r) => ({
      key: r.key,
      content: r.content,
      updatedAt: r.updatedAt,
    }));
  }

  async getConfig(userId: number, key: string): Promise<DailyReviewConfigDto | null> {
    const row = await this.configRepo.findOne({ where: { userId, key } });
    if (!row) return null;
    return { key: row.key, content: row.content, updatedAt: row.updatedAt };
  }

  async upsertConfig(userId: number, key: string, content: string): Promise<DailyReviewConfigDto> {
    let row = await this.configRepo.findOne({ where: { userId, key } });
    if (row) {
      row.content = content;
      row = await this.configRepo.save(row);
    } else {
      row = this.configRepo.create({ userId, key, content });
      row = await this.configRepo.save(row);
    }
    return { key: row.key, content: row.content, updatedAt: row.updatedAt };
  }

  // ===================== HTML 报告 =====================

  async listReviews(userId: number): Promise<DailyReviewListItem[]> {
    const rows = await this.reviewRepo.find({
      where: { userId },
      order: { date: 'DESC' },
    });
    return rows.map((r) => ({
      id: r.id,
      date: r.date,
      title: r.title,
      updatedAt: r.updatedAt,
      source: r.meta?.source ?? null,
      fileSize: r.content?.length ?? 0,
    }));
  }

  async getReviewByDate(userId: number, date: string): Promise<DailyReview | null> {
    return this.reviewRepo.findOne({ where: { userId, date } });
  }

  /**
   * 上传/覆盖某日的 HTML 报告。
   * - 成功后将 dailyReviewId 回填到传入的 runId（若有）
   * - source 默认 'manual'，runner 流程可显式传 'runner'
   */
  async upsertReview(
    userId: number,
    date: string,
    body: { title?: string; content: string; meta?: any; runId?: number },
  ): Promise<DailyReview> {
    let row = await this.reviewRepo.findOne({ where: { userId, date } });
    const meta = {
      source: body.meta?.source ?? 'manual',
      runnerCommand: body.meta?.runnerCommand,
      generatedAt: body.meta?.generatedAt ?? new Date().toISOString(),
      fileSize: body.content.length,
      plan: body.meta?.plan ?? row?.meta?.plan ?? null,
      marketSnapshot: body.meta?.marketSnapshot,
    };
    if (row) {
      row.content = body.content;
      row.title = body.title ?? row.title;
      row.meta = meta;
      row = await this.reviewRepo.save(row);
    } else {
      row = this.reviewRepo.create({
        userId,
        date,
        title: body.title ?? `每日复盘-${date.replace(/-/g, '')}`,
        content: body.content,
        meta,
      });
      row = await this.reviewRepo.save(row);
    }

    if (body.runId) {
      await this.runRepo.update(
        { id: body.runId, userId },
        {
          status: 'completed',
          finishedAt: new Date(),
          dailyReviewId: row.id,
          message: 'HTML 已写入数据库',
        },
      );
    }
    return row;
  }

  async deleteReview(userId: number, id: number): Promise<boolean> {
    const result = await this.reviewRepo.delete({ id, userId });
    return (result.affected ?? 0) > 0;
  }

  // ===================== Run =====================

  async listRuns(userId: number, limit = 20): Promise<RunDetail[]> {
    const rows = await this.runRepo.find({
      where: { userId },
      order: { id: 'DESC' },
      take: limit,
    });
    return rows.map((r) => this.toRunDetail(r));
  }

  async getRun(userId: number, id: number): Promise<RunDetail | null> {
    const row = await this.runRepo.findOne({ where: { id, userId } });
    if (!row) return null;
    return this.toRunDetail(row);
  }

  /**
   * 创建一次运行。
   * - 总是返回 runId。
   * - 默认自动调用仓库内 scripts/run-daily-review.sh（可用环境变量 DAILY_REVIEW_RUNNER 覆盖），
   *   并自动签发 1 小时有效的 runner token（无需用户手动配置任何环境变量）。
   *   runner 接收参数：
   *     --run-id=<id> --date=<date> --user-id=<id>
   *     --base-url=<api> --token=<jwt>
   *     --prompt-file=<tmp> --holdings-file=<tmp>
   *   runner 自行调 PUT /api/daily-review/by-date/<date> 把 HTML 写回，
   *   或 POST /api/daily-review/runs/<id>/{start,fail} 同步状态。
   * - runner 脚本缺失时保持 pending，message 提示原因；用户可手动上传 HTML。
   */
  async triggerRun(userId: number, date: string): Promise<RunDetail> {
    const saved = await this.runRepo.save(
      this.runRepo.create({
        userId,
        date,
        status: 'pending',
        message: '已创建运行任务，等待执行',
      }),
    );

    // runner 脚本：默认仓库内 scripts/run-daily-review.sh，可用环境变量覆盖
    const defaultRunner = resolve(process.cwd(), '..', 'scripts', 'run-daily-review.sh');
    const runnerPath = process.env.DAILY_REVIEW_RUNNER || defaultRunner;
    const baseUrl =
      process.env.DAILY_REVIEW_API_BASE || `http://127.0.0.1:${process.env.PORT || 4444}`;

    if (!existsSync(runnerPath)) {
      saved.message = `runner 脚本不存在: ${runnerPath}，保持 pending；可手动上传 HTML`;
      await this.runRepo.save(saved);
      return this.toRunDetail(saved);
    }

    // 自动签发 runner token（1 小时有效，复用同一 JWT_SECRET）
    const runnerToken = this.jwtService.sign(
      { sub: userId, username: 'daily-review-runner', role: 'admin' },
      { expiresIn: '1h' },
    );

    // 准备 prompt / 自选池 / 实盘数据临时文件供 runner 读取
    let runDir: string;
    try {
      const prompt = (await this.getConfig(userId, 'daily_review_prompt'))?.content ?? '';
      const holdings = (await this.getConfig(userId, 'holdings'))?.content ?? '';
      const [trades, positions] = await Promise.all([
        this.tradeService.findAll(userId, {
          startDate: this.shiftDate(date, -14),
          endDate: date,
        }),
        this.tradeService.getPositionsWithLots(userId),
      ]);
      const quotes = await this.quoteEngineService.ensureQuotes(
        positions.map((p) => p.symbol),
      );
      const previousReview = await this.reviewRepo.findOne({
        where: { userId, date: LessThan(date) },
        order: { date: 'DESC' },
      });

      runDir = mkdtempSync(join(tmpdir(), 'dr-runner-'));
      const promptFile = join(runDir, 'prompt.md');
      const holdingsFile = join(runDir, 'holdings.md');
      const tradesFile = join(runDir, 'trades.md');
      const positionsFile = join(runDir, 'positions.md');
      const planFile = join(runDir, 'plan.md');
      const riskFile = join(runDir, 'risk.md');
      const stderrFile = join(runDir, 'stderr.log');
      writeFileSync(promptFile, prompt, 'utf8');
      writeFileSync(holdingsFile, holdings, 'utf8');
      writeFileSync(tradesFile, this.buildTradesMarkdown(trades), 'utf8');
      writeFileSync(positionsFile, this.buildPositionsMarkdown(positions, quotes), 'utf8');
      writeFileSync(planFile, this.buildPlanMarkdown(previousReview), 'utf8');
      writeFileSync(riskFile, this.buildRiskMarkdown(positions, quotes), 'utf8');

      const args = [
        `--run-id=${saved.id}`,
        `--date=${date}`,
        `--user-id=${userId}`,
        `--base-url=${baseUrl}`,
        `--token=${runnerToken}`,
        `--prompt-file=${promptFile}`,
        `--holdings-file=${holdingsFile}`,
        `--trades-file=${tradesFile}`,
        `--positions-file=${positionsFile}`,
        `--plan-file=${planFile}`,
        `--risk-file=${riskFile}`,
      ];

      const child = spawn(runnerPath, args, {
        detached: true,
        stdio: ['ignore', openSync(stderrFile, 'w'), openSync(stderrFile, 'a')],
      });
      child.unref();

      saved.message = `runner 已启动: ${runnerPath} (pid=${child.pid}, 日志: ${stderrFile})`;
      await this.runRepo.save(saved);

      // runner 进程退出后清理临时目录（5 分钟兜底）
      child.on('exit', () => {
        setTimeout(
          () => {
            try {
              rmSync(runDir, { recursive: true, force: true });
            } catch {
              /* ignore */
            }
          },
          5 * 60 * 1000,
        );
      });
    } catch (err: any) {
      this.logger.error(`triggerRun spawn failed: ${err.message}`);
      saved.status = 'failed';
      saved.finishedAt = new Date();
      saved.message = `runner spawn 失败: ${err.message}`;
      await this.runRepo.save(saved);
    }

    return this.toRunDetail(saved);
  }

  async markRunRunning(userId: number, runId: number): Promise<void> {
    await this.runRepo.update(
      { id: runId, userId },
      { status: 'running', startedAt: new Date(), message: 'runner 正在执行' },
    );
  }

  async markRunFailed(userId: number, runId: number, message: string): Promise<void> {
    await this.runRepo.update(
      { id: runId, userId },
      { status: 'failed', finishedAt: new Date(), message },
    );
  }

  private toRunDetail(r: DailyReviewRun): RunDetail {
    return {
      id: r.id,
      date: r.date,
      status: r.status,
      message: r.message,
      dailyReviewId: r.dailyReviewId,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      createdAt: r.createdAt,
    };
  }

  // ===================== 实盘上下文（注入 runner） =====================

  private shiftDate(date: string, days: number): string {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }

  private fmt(value: number | null | undefined, digits = 2): string {
    if (value == null || !Number.isFinite(Number(value))) return '-';
    const n = Number(value);
    const d = digits ?? (Math.abs(n) >= 10 ? 2 : 3);
    return n.toFixed(d);
  }

  private formatDateTime(value: string | Date): string {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  private quoteFor(
    quotes: Record<string, StockQuote>,
    symbol: string,
  ): StockQuote | null {
    return quotes[symbol.toUpperCase()] ?? quotes[symbol] ?? null;
  }

  /** 按代码类型给出分层止损上限 */
  private stopCap(symbol: string): number {
    const s = symbol.toUpperCase();
    if (/^(15|51|56|58)\d{4}$/.test(s)) return 0.03; // A股宽基/行业ETF
    if (/^\d{5}$/.test(s)) return 0.07; // 港股
    if (/^(300|688)/.test(s)) return 0.07; // A股成长/科创
    if (/^[A-Z]+$/.test(s)) return 0.07; // 美股
    return 0.05; // A股蓝筹
  }

  private buildTradesMarkdown(trades: Trade[]): string {
    if (!trades.length) return '_最近 14 天无成交记录_';
    const lines = [
      '| 时间 | 代码 | 名称 | 方向 | 价格 | 数量 | 金额 | 止盈 | 止损 | 备注 |',
      '|---|---|---|---|---|---|---|---|---|---|',
    ];
    for (const t of trades) {
      const price = Number(t.price);
      const qty = Number(t.quantity);
      lines.push(
        `| ${this.formatDateTime(t.tradeTime)} | ${t.symbol} | ${t.stockName ?? ''} | ${
          t.direction === 'BUY' ? '买入' : '卖出'
        } | ${this.fmt(price, 3)} | ${qty} | ${this.fmt(price * qty, 0)} | ${
          t.takeProfit != null ? this.fmt(Number(t.takeProfit), 3) : '-'
        } | ${t.stopLoss != null ? this.fmt(Number(t.stopLoss), 3) : '-'} | ${(t.notes ?? '')
          .replace(/\|/g, '/')
          .replace(/\s+/g, ' ')} |`,
      );
    }
    return lines.join('\n');
  }

  private buildPositionsMarkdown(
    positions: PositionView[],
    quotes: Record<string, StockQuote>,
  ): string {
    if (!positions.length) return '_当前无持仓_';
    const blocks: string[] = [];
    for (const p of positions) {
      const quote = this.quoteFor(quotes, p.symbol);
      const price =
        quote?.current_price != null && quote.current_price > 0
          ? quote.current_price
          : null;
      const marketValue = price != null ? price * p.remainingQuantity : null;
      const pnl = marketValue != null ? marketValue - p.totalCost : null;
      const pnlPct = pnl != null && p.totalCost > 0 ? (pnl / p.totalCost) * 100 : null;
      const lotsWithStop = p.lots.filter((l) => l.stopLoss != null);
      const nearestStop = lotsWithStop.length
        ? Math.max(...lotsWithStop.map((l) => Number(l.stopLoss)))
        : null;
      const distance =
        nearestStop != null && price != null ? ((price - nearestStop) / price) * 100 : null;
      const cap = this.stopCap(p.symbol);

      blocks.push(
        [
          `### ${p.symbol} ${p.stockName}`,
          `- 剩余数量: ${p.remainingQuantity}`,
          `- 平均成本: ${this.fmt(p.averageCost, 3)}`,
          `- 现价: ${price != null ? this.fmt(price, 3) : '数据缺失'}`,
          `- 市值: ${marketValue != null ? this.fmt(marketValue, 0) : '数据缺失'}`,
          `- 浮盈亏: ${
            pnl != null
              ? `${pnl >= 0 ? '+' : ''}${this.fmt(pnl, 0)} (${
                  pnlPct != null ? pnlPct.toFixed(2) : '0.00'
                }%)`
              : '数据缺失'
          }`,
          `- 当前止损参考: ${nearestStop != null ? this.fmt(nearestStop, 3) : '无'}`,
          `- 距止损: ${distance != null ? `${distance.toFixed(2)}%` : '-'}`,
          `- 无止损批次: ${p.lots.filter((l) => l.stopLoss == null).length}/${p.lots.length}`,
          `- 分层止损上限: ${(cap * 100).toFixed(0)}%`,
          '',
          '| 买入时间 | 买入价 | 剩余 | 止盈 | 止损 | 建议硬止损上限 | 备注 |',
          '|---|---|---|---|---|---|---|',
          ...p.lots.map(
            (l) =>
              `| ${this.formatDateTime(l.tradeTime)} | ${this.fmt(l.price, 3)} | ${l.remaining} | ${
                l.takeProfit != null ? this.fmt(Number(l.takeProfit), 3) : '-'
              } | ${l.stopLoss != null ? this.fmt(Number(l.stopLoss), 3) : '无'} | ${
                l.stopLoss != null ? '-' : this.fmt(l.price * (1 - cap), 3)
              } | ${(l.notes ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ')} |`,
          ),
        ].join('\n'),
      );
    }
    return blocks.join('\n\n');
  }

  private buildRiskMarkdown(
    positions: PositionView[],
    quotes: Record<string, StockQuote>,
  ): string {
    if (!positions.length) return '_当前无持仓_';
    const totalCost = positions.reduce((sum, p) => sum + p.totalCost, 0);
    let totalValue = 0;
    const missing: string[] = [];
    let noStopCost = 0;
    for (const p of positions) {
      const quote = this.quoteFor(quotes, p.symbol);
      if (quote?.current_price != null && quote.current_price > 0) {
        totalValue += quote.current_price * p.remainingQuantity;
      } else {
        totalValue += p.totalCost;
        missing.push(`${p.symbol} ${p.stockName}`);
      }
      for (const l of p.lots) {
        if (l.stopLoss == null) noStopCost += l.price * l.remaining;
      }
    }
    const totalPnl = totalValue - totalCost;
    const top =
      totalCost > 0
        ? [...positions]
            .sort((a, b) => b.totalCost - a.totalCost)
            .slice(0, 5)
            .map(
              (p) =>
                `${p.symbol} ${p.stockName} ${((p.totalCost / totalCost) * 100).toFixed(1)}%`,
            )
            .join('；')
        : '-';

    return [
      '| 指标 | 数值 |',
      '|---|---|',
      `| 持仓数量 | ${positions.length} |`,
      `| 总成本 | ${this.fmt(totalCost, 0)} |`,
      `| 总市值 | ${this.fmt(totalValue, 0)} |`,
      `| 总浮盈亏 | ${totalPnl >= 0 ? '+' : ''}${this.fmt(totalPnl, 0)} |`,
      `| 无止损成本 | ${this.fmt(noStopCost, 0)} |`,
      `| 无止损占比 | ${totalCost > 0 ? ((noStopCost / totalCost) * 100).toFixed(1) : '0.0'}% |`,
      `| 前五大集中度 | ${top} |`,
      `| 行情缺失 | ${missing.length ? missing.join('；') : '无'} |`,
      '',
      '> 市值缺失时按成本计入；无止损占比目标为 0%。',
    ].join('\n');
  }

  private buildPlanMarkdown(previousReview: DailyReview | null): string {
    if (!previousReview) return '_昨日计划缺失：没有上一份复盘_';
    const plan = previousReview.meta?.plan;
    if (plan) {
      return `来源：${previousReview.date} 报告 meta.plan\n\n\`\`\`json\n${JSON.stringify(
        plan,
        null,
        2,
      )}\n\`\`\``;
    }
    const section = this.extractPlanSection(previousReview.content);
    return `来源：${previousReview.date} 报告模块七（文本提取）\n\n${
      section || '_未能提取到模块七内容，请手工核对上一份报告_'
    }`;
  }

  private extractPlanSection(html: string): string {
    const text = this.stripHtml(html);
    const match = text.match(/七、\s*制定明日交易计划/);
    if (!match || match.index == null) return '';
    let section = text.slice(match.index);
    const next = section.slice(10).search(/\n\s*(八、|附录|免责声明)/);
    if (next >= 0) section = section.slice(0, 10 + next);
    return section.trim().slice(0, 8000);
  }

  private stripHtml(html: string): string {
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, '\n')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
}
