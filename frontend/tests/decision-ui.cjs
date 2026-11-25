// Isolated browser fixtures: every /api request is intercepted; no real account is used.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const screenshotDir = path.join(root, '.screenshots');
fs.mkdirSync(screenshotDir, { recursive: true });
const baseURL = process.env.DASHBOARD_PREVIEW_URL || 'http://127.0.0.1:5179';
const puppeteer = require(path.join(root, 'backend/node_modules/puppeteer'));
(async () => {
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 1 });
    let mode = 'normal';
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    let notes = [
      {
        id: 1,
        date: day,
        content: '保留的复盘正文',
        plan: '关注利润率是否持续改善。\n价格条件未满足前，不追加仓位。',
      },
    ];
    let savedPayload;
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const q = (symbol, name, price, currency, market) => ({
      symbol,
      name,
      current_price: price,
      currency,
      market,
      change_percent: 1.25,
      change: 1,
      timestamp: new Date().toISOString(),
    });
    const quotes = {
      '0700.HK': q('0700.HK', '示例港股', 300, 'HKD', '港股'),
      AAPL: q('AAPL', '示例美股', 200, 'USD', '美股'),
      '600000.SS': q('600000.SS', '待研究标的', 10, 'CNY', 'A股'),
    };
    for (const [s, n] of [
      ['000001.SS', '上证'],
      ['^HSI', '恒生'],
      ['^GSPC', '标普'],
      ['^IXIC', '纳指'],
      ['^VIX', '波动率'],
      ['GC=F', '黄金'],
    ])
      quotes[s] = q(s, n, 1200, 'USD', '美股');
    const positions = [
      {
        symbol: '0700.HK',
        stockName: '示例港股',
        remainingQuantity: 100,
        averageCost: 280,
        totalCost: 28000,
        lots: [
          {
            remaining: 100,
            stopLoss: 305,
            takeProfit: 350,
            notes: '利润率改善，下一季验证现金流',
            tradeTime: day,
          },
        ],
      },
      {
        symbol: 'AAPL',
        stockName: '示例美股',
        remainingQuantity: 20,
        averageCost: 180,
        totalCost: 3600,
        lots: [
          {
            remaining: 20,
            stopLoss: null,
            takeProfit: 230,
            notes: '等待新产品兑现收入',
            tradeTime: day,
          },
        ],
      },
    ];
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('stock_auth_token', 'preview-fixture');
    });
    await page.setRequestInterception(true);
    page.on('request', async (request) => {
      const url = new URL(request.url());
      if (!url.pathname.startsWith('/api/')) return request.continue();
      let data = {};
      let status = 200;
      if (url.pathname === '/api/auth/me')
        data = { id: 1, username: 'preview', displayName: '预览数据' };
      else if (url.pathname === '/api/quotes/stream')
        return request.respond({
          status: 200,
          contentType: 'text/event-stream',
          body: `data: ${JSON.stringify({
            quotes: mode === 'empty' ? {} : quotes,
            marketStatus: [
              { market: '港股', isTrading: true },
              { market: '美股', isTrading: true },
            ],
            timestamp: new Date().toISOString(),
          })}\n\n`,
        });
      else if (url.pathname === '/api/trades/positions') {
        data = mode === 'empty' ? [] : positions;
        if (mode === 'error') status = 500;
      } else if (url.pathname === '/api/watchlist')
        data = { items: [{ symbol: '600000.SS' }, { symbol: '0700.HK' }] };
      else if (url.pathname === '/api/review/notes' && request.method() === 'GET')
        data = { items: mode === 'empty' ? [] : notes };
      else if (url.pathname === '/api/review/notes/1' && request.method() === 'PUT') {
        savedPayload = JSON.parse(request.postData());
        notes = [{ ...notes[0], ...savedPayload }];
        data = notes[0];
      } else if (url.pathname === '/api/alerts/history/unread-count') data = 0;
      else if (url.pathname === '/api/trades') data = { items: [] };
      else data = { items: [], lots: [], gainers: [], losers: [] };
      return request.respond({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data),
      });
    });
    await page.goto(baseURL + '/');
    await page.waitForSelector('.decision-item');
    await page.screenshot({
      path: path.join(screenshotDir, 'decision-desktop.png'),
      fullPage: true,
    });
    assert.ok((await page.$eval('.decision-summary', (el) => el.textContent)).includes('HKD'));
    await page.locator('.decision-plan .decision-heading button').click();
    await page.locator('#decision-plan').fill('测试保存：等待条件满足');
    await page.locator('.decision-editor .decision-primary').click();
    await page.waitForFunction(() => document.body.textContent.includes('计划已保存到复盘记录'));
    assert.deepEqual(savedPayload, { plan: '测试保存：等待条件满足' });
    assert.equal(notes[0].content, '保留的复盘正文');
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
    await page.screenshot({
      path: path.join(screenshotDir, 'decision-mobile.png'),
      fullPage: true,
    });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflow, false, 'mobile should not overflow horizontally');
    mode = 'empty';
    await page.reload();
    await page.waitForFunction(() => document.body.textContent.includes('先建立你的持仓上下文'));
    mode = 'error';
    await page.reload();
    await page.waitForFunction(() => document.body.textContent.includes('持仓不可用，不能确认'));
    assert.ok(!(await page.$eval('body', (el) => el.textContent)).includes('暂无价格条件触发'));
    mode = 'normal';
    await page.goto(baseURL + '/review?tab=journal');
    await page.waitForSelector('.rv-journal');
    assert.ok(
      (await page.$eval('.rv-tabs__item--active', (el) => el.textContent)).includes('交易日志'),
    );
    assert.deepEqual(errors, []);
    console.log(
      'PASS: desktop/mobile layout, existing-plan save preserves notes, empty state, failure state, deep link, no runtime errors',
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
