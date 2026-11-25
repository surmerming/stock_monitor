// All API requests are fixtures. No real user account or research is changed.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '../..');
const puppeteer = require(path.join(root, 'backend/node_modules/puppeteer'));
const base = process.env.DASHBOARD_PREVIEW_URL || 'http://127.0.0.1:3333';
const screenshots = path.join(root, '.screenshots');
fs.mkdirSync(screenshots, { recursive: true });
(async () => {
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 1100 });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.evaluateOnNewDocument(() =>
      localStorage.setItem('stock_auth_token', 'research-fixture'),
    );
    let items = [];
    let conflict = false;
    let unavailable = false;
    await page.setRequestInterception(true);
    page.on('request', async (request) => {
      const url = new URL(request.url());
      if (!url.pathname.startsWith('/api/')) return request.continue();
      let data = { items: [], patterns: [] };
      let status = 200;
      if (url.pathname === '/api/auth/me')
        data = { id: 1, username: 'fixture', displayName: '研究预览' };
      else if (url.pathname === '/api/quotes/stream')
        return request.respond({
          status: 200,
          contentType: 'text/event-stream',
          body: `data: ${JSON.stringify({ quotes: {}, marketStatus: [], timestamp: new Date().toISOString() })}\n\n`,
        });
      else if (url.pathname === '/api/investment-cases') {
        data = { items };
        if (unavailable) status = 500;
      } else if (url.pathname.startsWith('/api/investment-cases/') && request.method() === 'PUT') {
        const body = JSON.parse(request.postData());
        if (conflict) {
          status = 409;
          data = { message: 'Conflict' };
        } else {
          const symbol = decodeURIComponent(url.pathname.split('/').at(-1));
          data = {
            ...body,
            symbol,
            id: 1,
            version: body.version + 1,
            updatedAt: new Date().toISOString(),
          };
          items = [data, ...items.filter((item) => item.symbol !== symbol)];
        }
      } else if (url.pathname === '/api/watchlist')
        data = { items: [{ symbol: 'AAPL' }, { symbol: 'MSFT' }, { symbol: 'GOOG' }] };
      else if (url.pathname === '/api/trades/holdings')
        data = [{ symbol: 'MSFT', stockName: '持仓示例' }];
      else if (url.pathname === '/api/trades/positions') data = [];
      else if (url.pathname === '/api/alerts/history/unread-count') data = 0;
      else if (url.pathname.endsWith('/financials')) data = null;
      else if (url.pathname.endsWith('/chart')) data = { quotes: [] };
      return request.respond({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data),
      });
    });
    await page.goto(base + '/stock/AAPL');
    await page.locator('.investment-case > header .primary').click();
    await page.select('select[name="researchStage"]', 'waiting');
    await page.locator('textarea[name="thesis"]').fill('利润率改善带动自由现金流增长');
    await page.locator('textarea[name="indicators"]').fill('验证下一季现金流和毛利率');
    await page.locator('.investment-case button[type="submit"]').click();
    assert.equal(items.length, 0, 'waiting cannot be saved without entry conditions');
    await page.locator('textarea[name="entryPlan"]').fill('估值回落且现金流验证后再考虑');
    await page.$eval('input[name="nextReviewDate"]', (input) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(
        input,
        '2026-01-01',
      );
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.locator('.investment-case button[type="submit"]').click();
    await page.waitForFunction(() => document.body.textContent.includes('判断卡已保存'));
    assert.equal(items[0].data.nextReviewDate, '2026-01-01');
    await page.reload();
    await page.waitForFunction(() =>
      document
        .querySelector('.investment-case')
        ?.textContent.includes('利润率改善带动自由现金流增长'),
    );
    await page.screenshot({
      path: path.join(screenshots, 'investment-case-desktop.png'),
      fullPage: true,
    });
    await page.locator('.investment-case > header .primary').click();
    await page.locator('textarea[name="thesis"]').fill('不应丢失的未保存输入');
    conflict = true;
    await page.locator('.investment-case button[type="submit"]').click();
    await page.waitForFunction(() => document.body.textContent.includes('其他页面已更新'));
    assert.equal(
      await page.$eval('textarea[name="thesis"]', (el) => el.value),
      '不应丢失的未保存输入',
    );
    assert.equal(items[0].data.thesis, '利润率改善带动自由现金流增长');
    await page.locator('.investment-case form button[type="button"]').click();
    conflict = false;
    items.push({
      id: 2,
      symbol: 'MSFT',
      stage: 'waiting',
      version: 1,
      updatedAt: new Date().toISOString(),
      data: { ...items[0].data, thesis: '已有持仓逻辑' },
    });
    await page.goto(base + '/stocks');
    await page.waitForSelector('.research-pool__card');
    assert.equal(await page.$$eval('.research-pool__card', (els) => els.length), 3);
    const cardText = await page.$$eval('.research-pool__card', (els) =>
      els.map((el) => el.textContent),
    );
    assert.ok(cardText.find((text) => text.includes('MSFT')).includes('持仓中'));
    await page.$$eval('.research-pool__tabs button', (buttons) =>
      buttons.find((button) => button.textContent.includes('等待买点')).click(),
    );
    assert.equal(await page.$$eval('.research-pool__card', (els) => els.length), 1);
    assert.ok((await page.$eval('.research-pool__card', (el) => el.textContent)).includes('AAPL'));
    await page.screenshot({
      path: path.join(screenshots, 'research-pool-desktop.png'),
      fullPage: true,
    });
    await page.setViewport({ width: 390, height: 844 });
    await page.screenshot({
      path: path.join(screenshots, 'research-pool-mobile.png'),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await page.goto(base + '/');
    await page.waitForFunction(() => document.body.textContent.includes('2026-01-01 待复查'));
    await page.goto(base + '/stock/AAPL');
    await page.waitForFunction(() =>
      document.querySelector('.investment-case')?.textContent.includes('利润率改善'),
    );
    await page.locator('.investment-case > header .primary').click();
    await page.screenshot({
      path: path.join(screenshots, 'investment-case-mobile.png'),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(
        () =>
          document.querySelector('.investment-case').getBoundingClientRect().right <= innerWidth,
      ),
      true,
    );
    await page.locator('.investment-case form button[type="button"]').click();
    unavailable = true;
    await page.reload();
    await page.waitForFunction(() =>
      document.querySelector('.investment-case')?.textContent.includes('加载失败'),
    );
    assert.equal(await page.$eval('.investment-case > header .primary', (el) => el.disabled), true);
    assert.deepEqual(errors, []);
    console.log(
      'PASS: create, validation, reload, conflict preserves draft, holding precedence, stage filters, review reminders, mobile, load failure',
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
