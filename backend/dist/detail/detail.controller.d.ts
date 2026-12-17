import { EquityOwnershipService } from './equity-ownership.service';
import { DetailService } from './detail.service';
export declare class DetailController {
    private readonly detailService;
    private readonly ownership;
    constructor(detailService: DetailService, ownership: EquityOwnershipService);
    getOwnership(symbol: string, date?: string): Promise<{
        hk: {
            availableDates: any[];
            sourceUrl: string;
            status: "ready";
            reportDate: string;
            rows: {
                id: string;
                name: string;
                shareClass: string;
                nature: string;
                category: string;
                direct: string;
                noticeDate: string;
                shares: number;
                directShares: number;
                percent: number;
            }[];
        };
        supported: boolean;
        pledgeSupported: boolean;
        searchUrl: string;
        holders: any[];
        floating: any[];
        snapshots: any[];
        events: any[];
        missing: any[];
    } | {
        missing: string[];
        hk: {
            reportDate: any;
            availableDates: any[];
            rows: any[];
            sourceUrl: string;
            status: "unavailable";
        };
        supported: boolean;
        pledgeSupported: boolean;
        searchUrl: string;
        holders: any[];
        floating: any[];
        snapshots: any[];
        events: any[];
    } | {
        searchUrl: string;
        sec: {
            status: "ready";
            filings: (import("../common/sec-edgar").SecFiling & {
                category: "beneficial" | "insider";
            })[];
        };
        supported: boolean;
        pledgeSupported: boolean;
        holders: any[];
        floating: any[];
        snapshots: any[];
        events: any[];
        missing: any[];
    } | {
        missing: string[];
        sec: {
            status: "unavailable";
            filings: any[];
        };
        supported: boolean;
        pledgeSupported: boolean;
        searchUrl: string;
        holders: any[];
        floating: any[];
        snapshots: any[];
        events: any[];
    } | {
        searchUrl: string;
        supported: boolean;
        pledgeSupported: boolean;
        holders: any[];
        floating: any[];
        snapshots: any[];
        events: any[];
        missing: any[];
    }>;
    getHongKongPledges(symbol: string, page?: string): Promise<{
        status: "ready";
        events: {
            id: string;
            holder: string;
            date: string;
            reason: string;
            code: string;
            shares: number | null;
            url: string;
        }[];
        searchUrl: string;
        nextPage: number;
        scanned: number;
        total: number;
    } | {
        status: "unavailable";
        events: any[];
        searchUrl: string;
        nextPage?: undefined;
        scanned?: undefined;
        total?: undefined;
    }>;
    getChart(symbol: string, interval?: string, range?: string): Promise<{
        meta: {
            symbol: string;
            currency: string;
            exchangeName: string;
            longName: string;
            shortName: string;
            regularMarketPrice: number;
            chartPreviousClose: number;
            regularMarketDayHigh: number;
            regularMarketDayLow: number;
            regularMarketVolume: number;
            fiftyTwoWeekHigh: any;
            fiftyTwoWeekLow: any;
            timezone: string;
        };
        quotes: {
            date: string;
            open: number;
            high: number;
            low: number;
            close: number;
            volume: number;
            turnover?: number | null;
        }[];
    }>;
    getDetail(symbol: string): Promise<{
        price: {
            symbol: string;
            shortName: string;
            longName: string;
            currency: string;
            exchange: string;
            marketState: any;
            regularMarketPrice: number;
            regularMarketChange: number;
            regularMarketChangePercent: number;
            regularMarketDayHigh: number;
            regularMarketDayLow: number;
            regularMarketVolume: number;
            regularMarketOpen: number;
            regularMarketPreviousClose: number;
            marketCap: number;
        };
        summaryDetail: {
            trailingPE: number;
            forwardPE: any;
            priceToBook: number;
            dividendYield: number;
            dividendRate: any;
            beta: any;
            fiftyTwoWeekHigh: number;
            fiftyTwoWeekLow: number;
            fiftyDayAverage: number;
            twoHundredDayAverage: number;
            averageVolume: any;
            averageVolume10days: any;
            marketCap: number;
        };
        financialData: {
            targetHighPrice: any;
            targetLowPrice: any;
            targetMeanPrice: any;
            targetMedianPrice: any;
            recommendationKey: any;
            recommendationMean: any;
            numberOfAnalystOpinions: any;
            totalRevenue: number;
            revenueGrowth: number;
            grossMargins: number;
            operatingMargins: number;
            profitMargins: number;
            returnOnEquity: number;
            debtToEquity: any;
            earningsGrowth: number;
            roeAvg: number;
            roeDiluted: number;
            roeNet: number;
            roa: number;
            roic: number;
            ebitMargin: number;
            currentRatio: number;
            quickRatio: number;
            debtRatio: number;
            equityMultiplier: number;
            cashRatio: number;
            arTurn: number;
            arDays: number;
            invTurn: number;
            invDays: number;
            taTurn: number;
            ocfToProfit: number;
            costExpenseRatio: number;
            basicEPS: number;
            dilutedEPS: number;
            bps: number;
            ocfps: number;
            fcps: number;
            udpps: number;
            cappps: number;
            surppps: number;
            revenue: number;
            cost: number;
            netProfit: number;
            netProfitParent: number;
            netProfitDeducted: number;
            equity: number;
            totalAssets: number;
            totalLiabilities: number;
            ocf: number;
        };
        moneyflow: {
            date: string;
            netFlow: number;
            superNet: number;
            largeNet: number;
            mediumNet: number;
            smallNet: number;
        };
        shortInterest: any;
        majorHolders: any;
        recommendationTrend: any[];
        insights: any;
        news: any[];
    }>;
    getFinancials(symbol: string): Promise<{
        annual: {
            income: import("./financial-statements.service").FinancialRow[];
            balance: import("./financial-statements.service").FinancialRow[];
            cashflow: import("./financial-statements.service").FinancialRow[];
        };
        quarterly: {
            income: import("./financial-statements.service").FinancialRow[];
            balance: import("./financial-statements.service").FinancialRow[];
            cashflow: import("./financial-statements.service").FinancialRow[];
        };
        status: string;
        source: {
            name: string;
            url: string;
        };
        earningsChart: any;
        interimLabel: string;
        singleQuarter: {
            income: import("./financial-statements.service").FinancialRow[];
            balance: import("./financial-statements.service").FinancialRow[];
            cashflow: import("./financial-statements.service").FinancialRow[];
        };
        trailingYear: {
            income: import("./financial-statements.service").FinancialRow[];
            balance: import("./financial-statements.service").FinancialRow[];
            cashflow: import("./financial-statements.service").FinancialRow[];
        };
    }>;
}
