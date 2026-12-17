import axios from 'axios';

let queue: Promise<unknown> = Promise.resolve();
let nextRequest = 0;
let tickers: { expires: number; value: Promise<Map<string, number>> } | undefined;

export function secGet(url: string) {
  const contact = process.env.SEC_CONTACT?.trim();
  if (!contact || !/[^\s@]+@[^\s@]+\.[^\s@]+/.test(contact)) {
    return Promise.reject(new Error('Set SEC_CONTACT to a contact name and email'));
  }
  const next = queue.then(async () => {
    const wait = Math.max(0, nextRequest - Date.now());
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    nextRequest = Date.now() + 250;
    return axios.get(url, {
      headers: { 'User-Agent': `Stock Monitor ${contact}` },
      timeout: 7500,
    });
  });
  queue = next.catch(() => undefined);
  return next;
}

export async function secCompanyId(symbol: string) {
  const ticker = symbol.replace(/^US[.:-]/, '').replace(/\./g, '-');
  if (!tickers || tickers.expires <= Date.now()) {
    const value = secGet('https://www.sec.gov/files/company_tickers.json')
      .then(
        ({ data }) =>
          new Map(
            Object.values(data as Record<string, { ticker: string; cik_str: number }>).map(
              (row) => [row.ticker, row.cik_str],
            ),
          ),
      )
      .catch((error) => {
        tickers = undefined;
        throw error;
      });
    tickers = { expires: Date.now() + 86400_000, value };
  }
  const cik = (await tickers.value).get(ticker);
  if (!cik) throw new Error('SEC CIK not found');
  return cik;
}

export interface SecFiling {
  accession: string;
  form: string;
  date: string;
  reportDate: string | null;
  acceptedAt: string | null;
  description: string;
  url: string;
}

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

export function parseSecRecentFilings(cik: number, recent: Record<string, unknown[]>) {
  if (
    !Array.isArray(recent?.form) ||
    !Array.isArray(recent?.accessionNumber) ||
    !Array.isArray(recent?.filingDate)
  )
    throw new Error('Invalid SEC submissions');
  const seen = new Set<string>();
  return recent.form.flatMap((form, index): SecFiling[] => {
    const accession = recent.accessionNumber[index];
    const date = recent.filingDate[index];
    if (
      typeof form !== 'string' ||
      typeof accession !== 'string' ||
      !/^\d{10}-\d{2}-\d{6}$/.test(accession) ||
      seen.has(accession) ||
      typeof date !== 'string' ||
      !isoDay.test(date)
    )
      return [];
    seen.add(accession);

    const reportDate = recent.reportDate?.[index];
    const accepted = recent.acceptanceDateTime?.[index];
    const description = recent.primaryDocDescription?.[index];
    const directory = `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replace(/-/g, '')}`;
    return [
      {
        accession,
        form,
        date,
        reportDate: typeof reportDate === 'string' && isoDay.test(reportDate) ? reportDate : null,
        acceptedAt:
          typeof accepted === 'string' &&
          /Z$/.test(accepted) &&
          Number.isFinite(Date.parse(accepted))
            ? new Date(accepted).toISOString()
            : null,
        description: typeof description === 'string' ? description.trim() : '',
        url: `${directory}/${accession}-index.html`,
      },
    ];
  });
}

export async function secRecentFilings(symbol: string) {
  const cik = await secCompanyId(symbol);
  const { data } = await secGet(
    `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`,
  );
  return {
    cik,
    filings: parseSecRecentFilings(cik, data?.filings?.recent),
  };
}
