import axios from 'axios';
import { StockService } from '../stock/stock.service';
import { DisclosuresService } from './disclosures.service';
import { marketDate } from './market-close.service';

describe('review disclosures', () => {
  afterEach(() => jest.restoreAllMocks());

  it('filters unrelated rows and keeps public filing identifiers and URLs', async () => {
    const now = Date.now();
    jest.spyOn(axios, 'get').mockResolvedValue({
      data: { stockList: [{ code: '300750', orgId: 'issuer' }] },
    });
    jest.spyOn(axios, 'post').mockResolvedValue({
      data: {
        announcements: [
          {
            secCode: '300750',
            announcementId: '123',
            announcementTime: now,
            announcementTitle: '回购进展公告',
          },
          {
            secCode: '300750',
            announcementId: '124',
            announcementTime: now,
            announcementTitle: '董事会会议通知',
          },
          {
            secCode: '600519',
            announcementId: '125',
            announcementTime: now,
            announcementTitle: '回购进展公告',
          },
        ],
      },
    });
    const service = new DisclosuresService(new StockService(null), null, null);
    const result = await service.forStock('SZ300750');
    expect(result).toEqual({
      status: 'ready',
      items: [
        {
          id: 'cninfo:123',
          date: marketDate(new Date(now)),
          title: '回购进展公告',
          category: '回购',
          source: '巨潮资讯',
          url: 'https://www.cninfo.com.cn/new/disclosure/detail?annoId=123',
        },
      ],
    });
  });

  it('provides the official search link for Hong Kong without requesting external data', async () => {
    const get = jest.spyOn(axios, 'get');
    const service = new DisclosuresService(new StockService(null), null, null);
    await expect(service.forStock('HK00700')).resolves.toMatchObject({
      status: 'manual',
      searchUrl: 'https://www.hkexnews.hk/',
    });
    expect(get).not.toHaveBeenCalled();
  });
});
