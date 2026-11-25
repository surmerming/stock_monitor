// All /api calls use fixtures; this test never changes real research or account data.
const assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs');
const root = path.resolve(__dirname, '../..'),
  puppeteer = require(path.join(root, 'backend/node_modules/puppeteer'));
const base = process.env.DASHBOARD_PREVIEW_URL || 'http://127.0.0.1:3333',
  shots = path.join(root, '.screenshots');
fs.mkdirSync(shots, { recursive: true });
(async () => {
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 1100 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.evaluateOnNewDocument(() =>
      localStorage.setItem('stock_auth_token', 'research-v3-fixture'),
    );
    let card = {
      id: 1,
      symbol: 'AAPL',
      stage: 'researching',
      version: 1,
      updatedAt: new Date().toISOString(),
      data: {
        thesis: '利润率持续改善',
        horizon: '一年',
        indicators: '验证现金流',
        invalidation: '',
        entryPlan: '',
        exitPlan: '',
        evidence: '',
        nextReviewDate: '',
      },
      valuation: null,
      events: [],
      history: [],
    };
    let conflict = false;
    await page.setRequestInterception(true);
    page.on('request', async (request) => {
      const url = new URL(request.url());
      if (!url.pathname.startsWith('/api/')) return request.continue();
      let data = { items: [], patterns: [] },
        status = 200;
      if (url.pathname === '/api/auth/me')
        data = { id: 1, username: 'fixture', displayName: '第三批预览' };
      else if (url.pathname === '/api/quotes/stream')
        return request.respond({
          status: 200,
          contentType: 'text/event-stream',
          body: `data: ${JSON.stringify({ quotes: {}, marketStatus: [], timestamp: new Date().toISOString() })}\n\n`,
        });
      else if (url.pathname === '/api/investment-cases') data = { items: [card] };
      else if (url.pathname.endsWith('/history'))
        data = { items: [...card.history].reverse(), currentVersion: card.version, limit: 30 };
      else if (
        url.pathname.startsWith('/api/investment-cases/AAPL') &&
        ['PUT', 'POST'].includes(request.method())
      ) {
        const body = JSON.parse(request.postData());
        if (conflict || body.version !== card.version) {
          status = 409;
          data = { message: 'Conflict' };
        } else {
          const before = structuredClone(card);
          if (url.pathname.endsWith('/valuation')) {
            card.history.push({
              version: before.version,
              stage: before.stage,
              data: before.data,
              valuation: before.valuation,
              savedAt: before.updatedAt,
              reason: '更新估值情景',
            });
            card.valuation = body.valuation;
          } else if (url.pathname.includes('/events')) {
            const id = url.pathname.endsWith('/events')
              ? 'event-1'
              : url.pathname.split('/').at(-1);
            const old = card.events.find((e) => e.id === id);
            card.events = [
              {
                ...body.event,
                id,
                hypothesis: old?.hypothesis ?? card.data[body.event.field],
                caseVersion: old?.caseVersion ?? card.version,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              },
              ...card.events.filter((e) => e.id !== id),
            ];
          } else {
            card.history.push({
              version: before.version,
              stage: before.stage,
              data: before.data,
              valuation: before.valuation,
              savedAt: before.updatedAt,
              reason: '修改投资判断',
            });
            card.data = body.data;
            card.stage = body.stage;
          }
          card.version++;
          card.updatedAt = new Date().toISOString();
          data = card;
        }
      } else if (url.pathname === '/api/news/search/archive')
        data = {
          items: [
            {
              id: 11,
              title: '示例公司公告：利润率承压',
              url: 'https://example.com/report',
              source: '示例公告来源',
              publishTime: Math.floor(Date.now() / 1000),
            },
          ],
        };
      else if (url.pathname === '/api/watchlist') data = { items: [{ symbol: 'AAPL' }] };
      else if (url.pathname === '/api/trades/positions' || url.pathname === '/api/trades/holdings')
        data = [];
      else if (url.pathname === '/api/alerts/history/unread-count') data = 0;
      else if (url.pathname.endsWith('/financials')) data = null;
      else if (url.pathname.endsWith('/chart')) data = { quotes: [] };
      return request.respond({
        status,
        contentType: 'application/json',
        body: JSON.stringify(data),
      });
    });
    const tab = async (label) =>
      page.$$eval(
        '.research-workbench > .research-pool__tabs button',
        (buttons, label) => buttons.find((b) => b.textContent === label).click(),
        label,
      );
    const date = async (name, value) =>
      page.$eval(
        `[name="${name}"]`,
        (input, value) => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(
            input,
            value,
          );
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        },
        value,
      );
    await page.goto(base + '/stock/AAPL');
    await page.waitForSelector('.research-workbench');
    await tab('估值情景');
    await page.locator('.research-section__heading button').click();
    for (const [name, value] of Object.entries({
      valuationCurrency: 'USD',
      referencePrice: '100',
      referenceSource: '核对后的收盘价',
      valuationBasis: '目标年度稀释每股盈利；美元每股，与报价口径一致',
      'bear-eps': '4',
      'bear-multiple': '20',
      'bear-assumptions': '利润承压',
      'base-eps': '5',
      'base-multiple': '20',
      'base-assumptions': '维持现状',
      'bull-eps': '6',
      'bull-multiple': '20',
      'bull-assumptions': '业务恢复',
    }))
      await page.locator(`[name="${name}"]`).fill(value);
    await date('valuationAsOf', '2026-11-17');
    await date('valuationTargetDate', '2027-12-31');
    await date('referenceDate', '2026-11-16');
    await page.locator('.valuation-form button[type="submit"]').click();
    await page.waitForFunction(() => document.body.textContent.includes('估值情景已保存'));
    assert.equal(card.valuation.scenarios.base.eps, 5);
    assert.equal(card.history.length, 1);
    await page.reload();
    await page.waitForSelector('.research-workbench');
    await tab('估值情景');
    await page.waitForFunction(() =>
      document.querySelector('.valuation-scenarios')?.textContent.includes('80 USD'),
    );
    assert.ok(
      (await page.$eval('.valuation-scenarios', (el) => el.textContent)).includes('-20.0%'),
    );
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: path.join(shots, 'valuation-scenarios-desktop.png'),
      fullPage: true,
    });
    await page.setViewport({ width: 390, height: 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: path.join(shots, 'valuation-scenarios-mobile.png'),
      fullPage: true,
    });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await tab('事件与证据');
    await page.locator('.research-search input').fill('示例公司');
    await page.locator('.research-search button').click();
    await page.locator('.research-candidates button').click();
    assert.equal(
      await page.$eval('[name="eventSourceUrl"]', (el) => el.value),
      'https://example.com/report',
    );
    await page.locator('[name="eventObservation"]').fill('公告披露利润率下降');
    await page.locator('[name="eventInterpretation"]').fill('挑战此前利润率持续改善的假设');
    await page.locator('[name="eventAction"]').fill('重新检查成本和盈利假设');
    await page.select('[name="eventImpact"]', 'challenges');
    await page.locator('.event-form button[type="submit"]').click();
    await page.waitForFunction(() => document.body.textContent.includes('事件已保存'));
    assert.equal(card.events[0].hypothesis, '利润率持续改善');
    await page.locator('.investment-case > header .primary').click();
    await page.locator('[name="thesis"]').fill('利润率改善尚未得到验证');
    await page.locator('.investment-case > form button[type="submit"]').click();
    await page.waitForFunction(() => document.body.textContent.includes('判断卡已保存'));
    assert.equal(card.events[0].hypothesis, '利润率持续改善');
    assert.equal(card.history.length, 2);
    await page.waitForFunction(() =>
      document
        .querySelector('.research-events')
        ?.textContent.includes('当前判断：利润率改善尚未得到验证'),
    );
    await page.setViewport({ width: 1440, height: 1100 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: path.join(shots, 'research-evidence-desktop.png'),
      fullPage: true,
    });
    await page.goto(base + '/');
    await page.waitForFunction(() =>
      document.body.textContent.includes('示例公司公告：利润率承压'),
    );
    await page.goto(base + '/stock/AAPL');
    await page.waitForSelector('.research-workbench');
    await tab('判断变化历史');
    await page.waitForSelector('.research-history');
    await page.locator('.research-history summary').click();
    assert.ok(
      (await page.$eval('.research-history', (el) => el.textContent)).includes('利润率持续改善'),
    );
    await tab('估值情景');
    await page.locator('.research-section__heading button').click();
    await page.locator('[name="base-assumptions"]').fill('冲突时保留的输入');
    conflict = true;
    await page.locator('.valuation-form button[type="submit"]').click();
    await page.waitForFunction(() => document.body.textContent.includes('输入已保留'));
    assert.equal(
      await page.$eval('[name="base-assumptions"]', (el) => el.value),
      '冲突时保留的输入',
    );
    await page.locator('.valuation-form .investment-case__actions button[type="button"]').click();
    conflict = false;
    await tab('事件与证据');
    await page.locator('.research-events button').click();
    await page.select('[name="eventStatus"]', 'reviewed');
    await page.locator('.event-form button[type="submit"]').click();
    await page.waitForFunction(() =>
      document.querySelector('.research-events')?.textContent.includes('已评估'),
    );
    await page.goto(base + '/');
    await page.waitForFunction(() =>
      document.body.textContent.includes('暂无已关联的近期或逾期待评估事件'),
    );
    assert.deepEqual(errors, []);
    console.log(
      'PASS: valuation math/save/reload, archived-news association, hypothesis snapshot, history, dashboard event lifecycle, stale edit preservation, responsive layout',
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
