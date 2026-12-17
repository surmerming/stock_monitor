import axios from 'axios';

const origin = 'https://di.hkex.com.hk';
const reasons: Readonly<Record<string, string>> = {
  '1004': '取得股份担保权益',
  '1104': '取得股份担保权益',
  '1205': '终止股份担保权益',
  '1305': '提供股份担保',
  '1306': '解除股份担保',
  '1007': '执行股份担保',
  '1107': '执行股份担保',
  '1307': '执行股份担保',
  '1308': '股份担保被执行',
};
const decode = (value: string) =>
  value.replace(
    /&(amp|nbsp|quot|apos|lt|gt|#39);/g,
    (_, entity: string) =>
      ({ amp: '&', nbsp: ' ', quot: '"', apos: "'", lt: '<', gt: '>', '#39': "'" })[entity] ?? '',
  );
const plain = (value: string) => decode(value.replace(/<[^>]+>/g, '')).trim();

export function parseHongKongPledges(html: string) {
  const events = new Map<
    string,
    {
      id: string;
      holder: string;
      date: string;
      reason: string;
      code: string;
      shares: number | null;
      url: string;
    }
  >();
  for (const row of html.matchAll(/<tr\b[^>]*>((?:(?!<tr\b)[\s\S])*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => cell[1]);
    const path = cells[0]?.match(/href=["']((?:\.\/)?NSForm(?:1|2|3A)\.aspx\?[^"']+)["']/i)?.[1];
    const day = cells[7] && plain(cells[7]).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!path || !day) continue;
    const url = new URL(decode(path), origin + '/di/');
    const filing = url.searchParams.get('fn');
    if (!filing) continue;
    const quantities = plain(cells[3].replace(/<br\s*\/?\s*>/gi, ' '));
    const codes = [
      ...plain(cells[2].replace(/<br\s*\/?\s*>/gi, ' ')).matchAll(
        /(?:^|\s)(\d{4,5})\s*\(([LSP])\)/g,
      ),
    ];
    for (const match of codes) {
      const [, code, position] = match;
      if (!reasons[code]) continue;
      const amounts = [...quantities.matchAll(/([\d,]+)\s*\(([LSP])\)/g)].filter(
        (amount) => amount[2] === position,
      );
      const id = `${filing}-${code}-${position}`;
      events.set(id, {
        id,
        holder: plain(cells[1]),
        date: `${day[3]}-${day[2]}-${day[1]}`,
        reason: reasons[code],
        code,
        shares:
          amounts.length === 1 && codes.filter((item) => item[2] === position).length === 1
            ? Number(amounts[0][1].replace(/,/g, ''))
            : null,
        url: url.href,
      });
    }
  }
  return [...events.values()];
}

export async function loadHongKongPledges(code: string, page = 1) {
  const now = new Date(Date.now() + 8 * 3_600_000);
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const start = new Date(end.getTime() - 365 * 86_400_000);
  const format = (day: Date) => day.toISOString().slice(0, 10).split('-').reverse().join('/');
  const params = new URLSearchParams({
    sa1: 'cl',
    scsd: format(start),
    sced: format(end),
    sc: code,
    src: 'MAIN',
    lang: 'EN',
    g_lang: 'en',
  });
  const searchUrl = `${origin}/di/NSSrchCorpList.aspx?${params}`;
  const fetchHtml = async (url: string) =>
    (
      await axios.get<string>(url, {
        timeout: 5000,
        maxContentLength: 4_000_000,
        maxRedirects: 0,
      })
    ).data;
  try {
    const search = await fetchHtml(searchUrl);
    const link = search.match(/href=["']((?:\.\/)?NSAllFormList\.aspx\?[^"']+)["']/i)?.[1];
    if (!link) throw new Error('Official filings list unavailable');
    const listUrl = new URL(decode(link), searchUrl).href;
    const pageUrl = new URL(listUrl);
    if (page > 1) pageUrl.searchParams.set('pg', String(page));
    const list = await fetchHtml(pageUrl.href);
    if (!list.includes('lblSCStockCode') || !list.includes('lblSearch')) {
      throw new Error('Unexpected official filings page');
    }
    const range = plain(list.replace(/<[^>]+>/g, ' ')).match(
      /Displayed:\s*([\d,]+)\s*-\s*([\d,]+)\s*Total records:\s*([\d,]+)/i,
    );
    const [first, last, total] = (range?.slice(1) ?? []).map((value) =>
      Number(value.replace(/,/g, '')),
    );
    if (page > 1 && first !== (page - 1) * 50 + 1) throw new Error('Unexpected official page');
    return {
      status: 'ready' as const,
      events: parseHongKongPledges(list),
      searchUrl: listUrl,
      nextPage: last < total ? page + 1 : null,
      scanned: range ? last : null,
      total: range ? total : null,
    };
  } catch {
    return { status: 'unavailable' as const, events: [], searchUrl };
  }
}
